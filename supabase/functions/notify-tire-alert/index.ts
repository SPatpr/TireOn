// notify-tire-alert – abroncs-riasztás → Expo push a cégvezetésnek.
//
// A tires-trigger (notify_tire_threshold, pg_net) hívja, amikor egy gumi
// ÁTLÉPI a kritikus küszöböt (profil / nyomás), vagy sérülést jelentenek rá.
//
// BIZTONSÁG (FIX-70, 2026-11-28):
//   • csak belső hívást fogad el: az x-internal-secret fejlécet a
//     verify_internal_hook() RPC ellenőrzi (a titok a Vaultban van, az app
//     anon kulcsa ehhez kevés);
//   • a hívótól csak a gumi azonosítóját és az okot veszi át – a cég, a
//     rendszám, a pozíció, az értékek és a címzettek az adatbázisból jönnek
//     (get_tire_alert_context).
// Címzettek: AKTÍV owner/admin, és AKTÍV manager (ha van jármű-hozzárendelése,
// csak a saját járműveiről) – user döntése 2026-11-28.
// NAPLÓ (FIX-72): minden címzett kap egy notification_log sort (kind='tire_alert').
import { createClient } from "jsr:@supabase/supabase-js@2";
// Pozíció-felirat a pótkocsi-kódokra is (FIX-83): T2_LI → „Bal 2. tengely · belső”
import { positionLabel, type Lang } from "../_shared/text.ts";
import { tokensWithLanguage } from "../_shared/pushTokens.ts";

const EXPO_PUSH_URL = "https://exp.host/--/api/v2/push/send";

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });

type AlertContext = {
  tire_id: number;
  company_id: number;
  vehicle_id: number;
  plate: string | null;
  vehicle_type: string | null;
  position: string | null;
  current_mm: number | null;
  current_bar: number | null;
  has_damage: boolean;
  recipients: string[];
};

Deno.serve(async (req: Request) => {
  try {
    const supabase = createClient(
      Deno.env.get("SUPABASE_URL")!,
      Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!,
    );

    // ── Csak belső hívás ──
    const { data: ok, error: vErr } = await supabase.rpc("verify_internal_hook", {
      p_secret: req.headers.get("x-internal-secret") ?? "",
    });
    if (vErr) throw vErr;
    if (ok !== true) return json({ error: "Nem engedélyezett hívás." }, 403);

    const { tire_id, reason } = (await req.json().catch(() => ({}))) ?? {};
    const tireId = Number(tire_id);
    if (!Number.isInteger(tireId) || tireId <= 0) return json({ error: "tire_id kötelező" }, 400);
    if (reason !== "critical" && reason !== "damage") return json({ error: "Ismeretlen ok" }, 400);

    // ── Adatok és címzettek az adatbázisból ──
    const { data: ctx, error: cErr } = await supabase.rpc("get_tire_alert_context", {
      p_tire_id: tireId,
    });
    if (cErr) throw cErr;
    const c = ctx as AlertContext | null;
    if (!c) return json({ sent: 0, reason: "a gumi nincs járművön" });

    const recipients = c.recipients ?? [];
    if (recipients.length === 0) return json({ sent: 0, reason: "nincs értesítendő vezető" });

    // Tokenek a címzett eszköz nyelvével (push_tokens.language)
    const tokenRows = await tokensWithLanguage(supabase, recipients);

    // A szöveg nyelvenként (a címzett eszközén beállított app-nyelv)
    const plate = c.plate ?? "?";
    const lowBar = c.current_bar != null &&
      Number(c.current_bar) <= (c.vehicle_type === "car" ? 1.8 : 6);
    const message = (lang: Lang): { title: string; text: string } => {
      const posLabel = positionLabel(c.position, lang);
      if (lang === "en") {
        if (reason === "damage") {
          return { title: `🛑 Damaged tire – ${plate}`, text: `${posLabel}: damage reported. Inspection required.` };
        }
        const detail = lowBar
          ? `${c.current_bar} bar (low pressure)`
          : c.current_mm != null
          ? `${c.current_mm} mm tread depth`
          : "critical value";
        return { title: `⚠️ Critical tire – ${plate}`, text: `${posLabel}: ${detail}. Immediate action recommended.` };
      }
      if (reason === "damage") {
        return { title: `🛑 Sérült abroncs – ${plate}`, text: `${posLabel}: sérülést jelentettek. Ellenőrzés szükséges.` };
      }
      const detail = lowBar
        ? `${c.current_bar} bar (alacsony nyomás)`
        : c.current_mm != null
        ? `${c.current_mm} mm profilmélység`
        : "kritikus érték";
      return { title: `⚠️ Kritikus abroncs – ${plate}`, text: `${posLabel}: ${detail}. Azonnali beavatkozás ajánlott.` };
    };
    // A naplóba a magyar változat kerül (egységes, kereshető)
    const { title, text } = message("hu");

    // Tokenenként egy üzenet; a sikert címzettenként gyűjtjük a naplóhoz
    const rows = tokenRows;
    const unique = [...new Map(rows.map((r) => [r.token, r] as const)).values()];
    const delivered = new Set<string>();
    for (let i = 0; i < unique.length; i += 100) {
      const chunk = unique.slice(i, i + 100);
      const res = await fetch(EXPO_PUSH_URL, {
        method: "POST",
        headers: { "Content-Type": "application/json", "Accept": "application/json" },
        body: JSON.stringify(chunk.map((r) => ({
          to: r.token,
          sound: "default",
          title: message(r.language).title,
          body: message(r.language).text,
          priority: "high",
          channelId: "tire-alerts",
          data: { type: "tire_alert", plate: c.plate, position: c.position, reason, vehicle_id: c.vehicle_id },
        }))),
      });
      if (res.ok) chunk.forEach((r) => delivered.add(r.profile_id));
      else console.error("Expo push hiba:", await res.text());
    }

    // ── Napló (FIX-72): minden címzett, akkor is, ha nincs eszköze ──
    const withDevice = new Set(rows.map((r) => r.profile_id));
    const { error: lErr } = await supabase.from("notification_log").insert(
      recipients.map((pid) => ({
        company_id: c.company_id,
        profile_id: pid,
        kind: "tire_alert",
        channel: "push",
        meta: {
          tire_id: c.tire_id,
          vehicle_id: c.vehicle_id,
          plate: c.plate,
          position: c.position,
          reason,
          current_mm: c.current_mm,
          current_bar: c.current_bar,
          title,
          body: text,
          delivered: delivered.has(pid),
          ...(withDevice.has(pid) ? {} : { skipped: "nincs regisztrált eszköz" }),
        },
      })),
    );
    if (lErr) console.error("notification_log hiba:", lErr);

    return json({ sent: delivered.size, recipients: recipients.length, devices: unique.length });
  } catch (e) {
    console.error("notify-tire-alert error:", e);
    return json({ error: String((e as Error)?.message ?? e) }, 500);
  }
});
