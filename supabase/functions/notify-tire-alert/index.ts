// notify-tire-alert – tire-riasztás → Expo push a cégvezetésnek.
// A tires-trigger (pg_net) hívja meg, amikor egy gumi ÁTLÉPI a kritikus
// küszöböt vagy sérülést jelentenek. A cég owner/admin/manager tagjainak
// regisztrált Expo push-tokenjeire küld értesítést.
import { createClient } from "jsr:@supabase/supabase-js@2";

const EXPO_PUSH_URL = "https://exp.host/--/api/v2/push/send";

const POSITION_LABELS: Record<string, string> = {
  FL: "Bal első", FR: "Jobb első",
  RL1: "Bal hátsó 1", RL2: "Bal hátsó 2",
  RR1: "Jobb hátsó 1", RR2: "Jobb hátsó 2",
};

Deno.serve(async (req: Request) => {
  try {
    const body = await req.json();
    const { company_id, plate, position, reason, current_mm, current_bar } = body ?? {};

    if (!company_id) {
      return new Response(JSON.stringify({ error: "company_id kötelező" }), {
        status: 400, headers: { "Content-Type": "application/json" },
      });
    }

    const supabase = createClient(
      Deno.env.get("SUPABASE_URL")!,
      Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!,
    );

    // A cég vezetése (értesítendők)
    const { data: managers, error: mErr } = await supabase
      .from("profiles")
      .select("id")
      .eq("company_id", company_id)
      .in("role", ["owner", "admin", "manager"]);
    if (mErr) throw mErr;

    const ids = (managers ?? []).map((m: { id: string }) => m.id);
    if (ids.length === 0) {
      return new Response(JSON.stringify({ sent: 0, reason: "nincs értesítendő vezető" }), {
        headers: { "Content-Type": "application/json" },
      });
    }

    const { data: tokenRows, error: tErr } = await supabase
      .from("push_tokens")
      .select("token")
      .in("profile_id", ids);
    if (tErr) throw tErr;

    const tokens = [...new Set((tokenRows ?? []).map((t: { token: string }) => t.token))];
    if (tokens.length === 0) {
      return new Response(JSON.stringify({ sent: 0, reason: "nincs regisztrált eszköz" }), {
        headers: { "Content-Type": "application/json" },
      });
    }

    const posLabel = POSITION_LABELS[position] ?? position ?? "ismeretlen pozíció";
    let title: string;
    let text: string;
    if (reason === "damage") {
      title = `🛑 Sérült abroncs – ${plate ?? "?"}`;
      text = `${posLabel}: sérülést jelentettek. Ellenőrzés szükséges.`;
    } else {
      const detail = current_bar != null && Number(current_bar) <= 6
        ? `${current_bar} bar (alacsony nyomás)`
        : current_mm != null
        ? `${current_mm} mm profilmélység`
        : "kritikus érték";
      title = `⚠️ Kritikus abroncs – ${plate ?? "?"}`;
      text = `${posLabel}: ${detail}. Azonnali beavatkozás ajánlott.`;
    }

    // Expo push – 100-as kötegekben
    const messages = tokens.map((to) => ({
      to,
      sound: "default",
      title,
      body: text,
      priority: "high",
      channelId: "tire-alerts",
      data: { type: "tire_alert", plate, position, reason },
    }));

    let sent = 0;
    for (let i = 0; i < messages.length; i += 100) {
      const chunk = messages.slice(i, i + 100);
      const res = await fetch(EXPO_PUSH_URL, {
        method: "POST",
        headers: { "Content-Type": "application/json", "Accept": "application/json" },
        body: JSON.stringify(chunk),
      });
      if (res.ok) sent += chunk.length;
      else console.error("Expo push hiba:", await res.text());
    }

    return new Response(JSON.stringify({ sent, recipients: tokens.length }), {
      headers: { "Content-Type": "application/json" },
    });
  } catch (e) {
    console.error("notify-tire-alert error:", e);
    return new Response(JSON.stringify({ error: String(e?.message ?? e) }), {
      status: 500, headers: { "Content-Type": "application/json" },
    });
  }
});
