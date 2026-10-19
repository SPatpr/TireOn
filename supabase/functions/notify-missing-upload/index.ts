// notify-missing-upload – emlékeztető push a SOFŐRÖKNEK az elmaradt
// adatfeltöltésről.
//
// Hívó: a pg_cron által naponta futtatott public.notify_missing_uploads()
// SQL-függvény (pg_net HTTP POST-tal). A "kit kell értesíteni?" döntés
// SZÁNDÉKOSAN az adatbázisban születik (get_overdue_uploaders), itt már
// csak a kiküldés és a naplózás történik.
//
// Bemenet:
//   { "recipients": [ { profile_id, company_id, full_name, plate,
//                       last_upload, days_since_last, grace_days }, ... ] }
//
// Kimenet: { sent, recipients, notified, skipped_no_token }
//
// A naplózás (notification_log) service_role kulccsal megy, RLS-t
// megkerülve – a táblán szándékosan nincs INSERT policy, hogy kliensről
// ne lehessen hamis "kiküldve" bejegyzést létrehozni. A napló egyben a
// duplikáció-védelem alapja is: az SQL 20 órán belül nem küld újat.
import { createClient } from "jsr:@supabase/supabase-js@2";

const EXPO_PUSH_URL = "https://exp.host/--/api/v2/push/send";

interface Recipient {
  profile_id: string;
  company_id: number | null;
  full_name: string | null;
  plate: string | null;
  last_upload: string | null;
  days_since_last: number | null;
  grace_days: number | null;
}

// A push szövege – a sofőr a rendszámát látja először, abból tudja,
// melyik járműre vonatkozik a kérés.
function buildBody(r: Recipient): string {
  const prefix = r.plate ? `${r.plate} – ` : "";
  if (r.days_since_last == null) {
    return `${prefix}még nem rögzítettél mérést. Kérlek végezd el az ellenőrzést!`;
  }
  if (r.days_since_last <= 1) {
    return `${prefix}tegnap óta nem érkezett mérés. Kérlek végezd el az ellenőrzést!`;
  }
  return `${prefix}${r.days_since_last} napja nem rögzítettél mérést. Kérlek végezd el az ellenőrzést!`;
}

Deno.serve(async (req: Request) => {
  try {
    const body = await req.json();
    const recipients: Recipient[] = Array.isArray(body?.recipients) ? body.recipients : [];

    if (recipients.length === 0) {
      return new Response(JSON.stringify({ sent: 0, recipients: 0, reason: "üres címzettlista" }), {
        headers: { "Content-Type": "application/json" },
      });
    }

    const supabase = createClient(
      Deno.env.get("SUPABASE_URL")!,
      Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!,
    );

    const ids = recipients.map((r) => r.profile_id).filter(Boolean);

    const { data: tokenRows, error: tErr } = await supabase
      .from("push_tokens")
      .select("profile_id, token")
      .in("profile_id", ids);
    if (tErr) throw tErr;

    // profil → eszköz-tokenek (egy sofőrnek több eszköze is lehet)
    const tokensByProfile = new Map<string, string[]>();
    for (const row of (tokenRows ?? []) as { profile_id: string; token: string }[]) {
      const list = tokensByProfile.get(row.profile_id) ?? [];
      if (!list.includes(row.token)) list.push(row.token);
      tokensByProfile.set(row.profile_id, list);
    }

    // Üzenetek – tokenenként egy, de megjegyezzük, melyik profilhoz tartozik,
    // hogy a naplóba csak a TÉNYLEGESEN kiment értesítés kerüljön be.
    type Msg = { profile: Recipient; body: Record<string, unknown> };
    const messages: Msg[] = [];
    let skippedNoToken = 0;

    for (const r of recipients) {
      const tokens = tokensByProfile.get(r.profile_id) ?? [];
      if (tokens.length === 0) {
        // Nincs regisztrált eszköz – nem naplózzuk, hogy amint bejelentkezik
        // egy eszközön, a következő futás már elérje.
        skippedNoToken++;
        continue;
      }
      for (const to of tokens) {
        messages.push({
          profile: r,
          body: {
            to,
            sound: "default",
            title: "🛞 Elmaradt adatfeltöltés",
            body: buildBody(r),
            priority: "high",
            channelId: "upload-reminders",
            data: { type: "missing_upload", plate: r.plate },
          },
        });
      }
    }

    if (messages.length === 0) {
      return new Response(
        JSON.stringify({ sent: 0, recipients: recipients.length, skipped_no_token: skippedNoToken }),
        { headers: { "Content-Type": "application/json" } },
      );
    }

    // Expo push – 100-as kötegekben
    let sent = 0;
    const notified = new Map<string, Recipient>();

    for (let i = 0; i < messages.length; i += 100) {
      const chunk = messages.slice(i, i + 100);
      const res = await fetch(EXPO_PUSH_URL, {
        method: "POST",
        headers: { "Content-Type": "application/json", "Accept": "application/json" },
        body: JSON.stringify(chunk.map((m) => m.body)),
      });
      if (res.ok) {
        sent += chunk.length;
        for (const m of chunk) notified.set(m.profile.profile_id, m.profile);
      } else {
        console.error("Expo push hiba:", await res.text());
      }
    }

    // Napló – csak a sikeresen kiküldött értesítésekről
    if (notified.size > 0) {
      const rows = [...notified.values()].map((r) => ({
        company_id: r.company_id,
        profile_id: r.profile_id,
        kind: "missing_upload",
        channel: "push",
        meta: {
          plate: r.plate,
          days_since_last: r.days_since_last,
          grace_days: r.grace_days,
          last_upload: r.last_upload,
        },
      }));
      const { error: logErr } = await supabase.from("notification_log").insert(rows);
      // A napló hibája nem buktatja a kiküldést, de tudni kell róla:
      // enélkül a duplikáció-védelem nem működik.
      if (logErr) console.error("notification_log írás hiba:", logErr.message);
    }

    return new Response(
      JSON.stringify({
        sent,
        recipients: recipients.length,
        notified: notified.size,
        skipped_no_token: skippedNoToken,
      }),
      { headers: { "Content-Type": "application/json" } },
    );
  } catch (e) {
    console.error("notify-missing-upload error:", e);
    return new Response(JSON.stringify({ error: String((e as Error)?.message ?? e) }), {
      status: 500,
      headers: { "Content-Type": "application/json" },
    });
  }
});
