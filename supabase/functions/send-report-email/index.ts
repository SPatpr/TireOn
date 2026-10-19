// send-report-email – egy elkészült jelentés kiküldése e-mailben a vezetőnek.
//
// Három hívási út, KÜLÖNBÖZŐ jogosultság-ellenőrzéssel:
//
//   1) KÉZI (mobil/web app): a felhasználó saját JWT-jével. A jogosultságot
//      NEM külön szabály dönti el, hanem maga az RLS: a hívó tokenjével
//      próbáljuk kiolvasni a jelentést, és ha nem látja, nem is küldheti el.
//      Így a jogosultság egyetlen helyen, a reports_select_management
//      policy-ban van definiálva.
//
//   2) SZERVER-OLDALI (service_role kulcs): korlátozás nélkül.
//
//   3) ÜTEMEZETT, anon kulccsal (pg_cron → run_scheduled_reports).
//      Az anon kulcs a mobilappban is benne van, ezért ezt az utat
//      SZŰKRE szabjuk – csak olyan jelentés küldhető vele, amely
//        • ütemezetten készült (source = 'scheduled'), ÉS
//        • még nem ment ki (emailed_at IS NULL) → egyszer használatos,
//      a címzettek pedig KIZÁRÓLAG a report_schedules-ből jönnek (a
//      kérésben megadott címzettlistát ilyenkor figyelmen kívül hagyjuk).
//      Így a legrosszabb eset is az, hogy egy amúgy is kimenő jelentés
//      korábban érkezik meg a cég SAJÁT címzettjeihez.
//
// Küldés: Resend (RESEND_API_KEY). Ha nincs beállítva, 503-mal és magyar
// üzenettel térünk vissza – a jelentés ettől még elkészült és látszik az
// appban, csak e-mail nem megy ki.
import { createClient } from "jsr:@supabase/supabase-js@2";

const RESEND_URL = "https://api.resend.com/emails";

const CADENCE_LABEL: Record<string, string> = {
  daily: "Napi",
  weekly: "Heti",
  monthly: "Havi",
};

const POSITION_LABELS: Record<string, string> = {
  FL: "Bal első", FR: "Jobb első",
  RL1: "Bal hátsó 1", RL2: "Bal hátsó 2",
  RR1: "Jobb hátsó 1", RR2: "Jobb hátsó 2",
};

const ROLE_LABELS: Record<string, string> = {
  owner: "Tulajdonos",
  admin: "Adminisztrátor",
  manager: "Telephelyvezető",
  driver: "Sofőr",
};

// Az e-mail HTML felhasználói adatokat jelenít meg (rendszám, név), ezért
// minden beszúrt érték escape-elve megy be.
const esc = (v: unknown): string =>
  String(v ?? "")
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");

const fmtDate = (iso: string | null): string => {
  if (!iso) return "—";
  const d = new Date(iso);
  return Number.isNaN(d.getTime())
    ? "—"
    : d.toLocaleDateString("hu-HU", { year: "numeric", month: "2-digit", day: "2-digit" });
};

// A levél MOBILRA IS OLVASHATÓ.
//
// E-mail kliensben az oldalra görgetés nem megbízható (a Gmail app és az
// Outlook is levágja a túllógó tartalmat), ezért a széles táblázatokat
// keskeny kijelzőn KÁRTYÁKRA tördeljük: a fejléc eltűnik, és minden cella
// a saját feliratát viszi magával.
//
// Miért <span class="m-label"> és nem ::before? Sok kliens (köztük a Gmail)
// eldobja a generált tartalmat, a rejtett-majd-megjelenített elemet viszont
// megtartja. A médialekérdezéses <style> blokkot a Gmail, az Apple Mail és
// az Outlook mobil is támogatja; az Outlook asztali verziója figyelmen kívül
// hagyja, de ott úgyis van hely a teljes táblázatnak.
const EMAIL_CSS = `
  <style>
    body { margin:0; padding:0; background:#f1f5f9; -webkit-text-size-adjust:100%; }
    img { border:0; outline:none; }
    .stack { border-collapse:collapse; }
    .m-label { display:none; }

    @media only screen and (max-width:600px) {
      .outer      { padding:10px !important; }
      .pad        { padding:16px !important; }
      .title      { font-size:17px !important; }

      /* KPI-k: egymás alatt, kompakt egysoros formában */
      .kpi-tbl, .kpi-tbl tbody, .kpi-tbl tr { display:block !important; width:100% !important; }
      .kpi { display:block !important; width:100% !important; box-sizing:border-box;
             text-align:left !important; margin:0 0 8px 0 !important; padding:10px 14px !important; }
      .kpi-v { display:inline-block !important; font-size:20px !important; margin-right:8px; }
      .kpi-l { display:inline-block !important; margin-top:0 !important; font-size:12px !important; }

      /* Táblázatok → kártyák; a fejlécsor helyett cellánkénti felirat */
      .stack, .stack tbody { display:block !important; width:100% !important; }
      .stack thead { display:none !important; }
      .stack tr { display:block !important; border:1px solid #e2e8f0; border-radius:10px;
                  margin:0 0 10px 0; padding:8px 12px; }
      .stack td { display:block !important; width:100% !important;
                  border:0 !important; padding:3px 0 !important; text-align:left !important; }
      .m-label { display:inline-block !important; min-width:104px; color:#64748b;
                 font-weight:600; font-size:12px; }
    }
  </style>
`;

function buildHtml(payload: Record<string, any>): string {
  const fleet = payload?.fleet ?? {};
  const status = fleet?.status ?? {};
  const activity = payload?.activity ?? {};
  const compliance = payload?.compliance ?? {};
  const criticals: any[] = fleet?.critical_list ?? [];
  const rows: any[] = compliance?.rows ?? [];

  const cadence = CADENCE_LABEL[payload?.cadence] ?? "Időszaki";
  const period = `${fmtDate(payload?.period?.from)} – ${fmtDate(payload?.period?.to)}`;
  const health = Number(fleet?.health_score ?? 0);
  const healthColor = health >= 80 ? "#0f766e" : health >= 50 ? "#b45309" : "#dc2626";

  const kpi = (value: string, label: string, color = "#0A2342") => `
    <td class="kpi" width="25%" style="padding:14px 10px;background:#f8fafc;border:1px solid #e2e8f0;border-radius:10px;text-align:center;vertical-align:top;">
      <div class="kpi-v" style="font-size:24px;font-weight:800;color:${color};">${esc(value)}</div>
      <div class="kpi-l" style="font-size:11px;color:#64748b;margin-top:4px;">${esc(label)}</div>
    </td>`;

  const cell = (label: string, content: string, extra = "") =>
    `<td style="padding:8px 10px;border-bottom:1px solid #eef2f7;${extra}">` +
    `<span class="m-label">${esc(label)}</span>${content}</td>`;

  const criticalRows = criticals.length
    ? criticals
        .map(
          (c) => `
      <tr>
        ${cell("Rendszám", esc(c.plate), "font-weight:700;")}
        ${cell("Pozíció", esc(POSITION_LABELS[c.position] ?? c.position))}
        ${cell("Profil", c.mm != null ? esc(c.mm) + " mm" : "—")}
        ${cell("Nyomás", c.bar != null ? esc(c.bar) + " bar" : "—")}
        ${cell("Ok", esc(c.reason), "color:#dc2626;")}
      </tr>`,
        )
        .join("")
    : `<tr><td colspan="5" style="padding:14px 10px;color:#64748b;">Nincs beavatkozást igénylő abroncs. 👍</td></tr>`;

  const complianceRows = rows.length
    ? rows
        .map(
          (r) => `
      <tr>
        ${cell("Név", esc(r.full_name), "font-weight:700;")}
        ${cell("Szerepkör", esc(ROLE_LABELS[r.role] ?? r.role))}
        ${cell("Jármű", esc(r.plate ?? "—"))}
        ${cell(
          "Mérés",
          esc(r.inspection_count),
          "text-align:right;" +
            (Number(r.inspection_count) === 0 ? "color:#dc2626;font-weight:700;" : ""),
        )}
        ${cell(
          "Utolsó feltöltés",
          r.days_since_last == null ? "soha" : esc(r.days_since_last) + " napja",
        )}
      </tr>`,
        )
        .join("")
    : `<tr><td colspan="5" style="padding:14px 10px;color:#64748b;">Nincs adat.</td></tr>`;

  const th =
    "padding:8px 10px;text-align:left;font-size:11px;text-transform:uppercase;letter-spacing:0.6px;color:#64748b;border-bottom:2px solid #e2e8f0;";

  return `<!doctype html>
<html lang="hu">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  ${EMAIL_CSS}
</head>
<body style="margin:0;padding:0;background:#f1f5f9;font-family:-apple-system,Segoe UI,Roboto,Arial,sans-serif;color:#0f172a;">
  <div class="outer" style="padding:24px;">
    <div style="max-width:680px;margin:0 auto;background:#ffffff;border-radius:16px;overflow:hidden;border:1px solid #e2e8f0;">

      <div class="pad" style="background:#0A2342;padding:22px 24px;">
        <div class="title" style="color:#ffffff;font-size:20px;font-weight:800;">${esc(cadence)} flottajelentés</div>
        <div style="color:#94a3b8;font-size:13px;margin-top:4px;">
          ${esc(payload?.company?.name ?? "")} · ${esc(period)}
        </div>
      </div>

      <div class="pad" style="padding:20px 24px;">
        <table role="presentation" class="kpi-tbl" width="100%" style="border-collapse:separate;border-spacing:8px 0;">
          <tr>
            ${kpi(String(health) + "%", "Flotta-egészség", healthColor)}
            ${kpi(String(status.critical ?? 0), "Kritikus abroncs", "#dc2626")}
            ${kpi(String(status.warning ?? 0), "Korrigálandó", "#b45309")}
            ${kpi(String(activity.inspections ?? 0), "Mérés az időszakban")}
          </tr>
        </table>

        <p style="font-size:12px;color:#64748b;line-height:18px;margin:16px 2px 22px;">
          A flotta-állapot a jelentés készítésének pillanatában érvényes állapotot mutatja,
          az aktivitás és az adatfeltöltés a fenti időszakra vonatkozik.
          Felszerelt abroncs: <b>${esc(fleet.mounted_tires ?? 0)}</b> ·
          Jármű: <b>${esc(fleet.vehicles ?? 0)}</b> ·
          Sérülés-jelentés: <b>${esc(activity.damage_events ?? 0)}</b> ·
          Kiküldött emlékeztető: <b>${esc(activity.reminders_sent ?? 0)}</b>
        </p>

        <div style="font-size:15px;font-weight:800;margin:0 2px 10px;">Beavatkozást igénylő abroncsok</div>
        <table role="presentation" class="stack" width="100%" style="font-size:13px;">
          <thead>
            <tr><th style="${th}">Rendszám</th><th style="${th}">Pozíció</th><th style="${th}">Profil</th><th style="${th}">Nyomás</th><th style="${th}">Ok</th></tr>
          </thead>
          <tbody>${criticalRows}</tbody>
        </table>

        <div style="font-size:15px;font-weight:800;margin:26px 2px 10px;">
          Adatfeltöltési fegyelem
          <span style="font-weight:500;color:#64748b;font-size:13px;">
            (${esc(compliance.active_staff ?? 0)} / ${esc(compliance.staff ?? 0)} munkatárs töltött fel)
          </span>
        </div>
        <table role="presentation" class="stack" width="100%" style="font-size:13px;">
          <thead>
            <tr><th style="${th}">Név</th><th style="${th}">Szerepkör</th><th style="${th}">Jármű</th><th style="${th}text-align:right;">Mérés</th><th style="${th}">Utolsó feltöltés</th></tr>
          </thead>
          <tbody>${complianceRows}</tbody>
        </table>
      </div>

      <div class="pad" style="padding:16px 24px;background:#f8fafc;border-top:1px solid #e2e8f0;font-size:11px;color:#94a3b8;">
        TireOn Fleet · automatikusan generált jelentés
      </div>
    </div>
  </div>
</body></html>`;
}

Deno.serve(async (req: Request) => {
  try {
    const { report_id, recipients: overrideRecipients } = await req.json();
    if (!report_id) {
      return new Response(JSON.stringify({ error: "report_id kötelező" }), {
        status: 400,
        headers: { "Content-Type": "application/json" },
      });
    }

    const url = Deno.env.get("SUPABASE_URL")!;
    const authHeader = req.headers.get("Authorization") ?? "";
    const jwt = authHeader.replace(/^Bearer\s+/i, "");

    // A hívó szerepe a JWT 'role' claimjéből (a payload base64url szegmense)
    let callerRole = "anon";
    try {
      const claims = JSON.parse(atob(jwt.split(".")[1].replace(/-/g, "+").replace(/_/g, "/")));
      callerRole = claims?.role ?? "anon";
    } catch {
      // hibás/hiányzó token → marad az anon, azaz jogosulatlan
    }

    const admin = createClient(url, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);

    // ── A JELENTÉS ──
    const { data: report, error: repErr } = await admin
      .from("reports")
      .select("id, company_id, cadence, period_from, period_to, payload, source, emailed_at")
      .eq("id", report_id)
      .maybeSingle();
    if (repErr) throw repErr;
    if (!report) {
      return new Response(JSON.stringify({ error: "A jelentés nem található." }), {
        status: 404,
        headers: { "Content-Type": "application/json" },
      });
    }

    // ── JOGOSULTSÁG ──
    const isScheduledCall = callerRole === "anon";

    if (callerRole === "authenticated") {
      // Felhasználói út: RLS döntsön a hívó saját tokenjével
      const asUser = createClient(url, Deno.env.get("SUPABASE_ANON_KEY")!, {
        global: { headers: { Authorization: authHeader } },
      });
      const { data: visible, error: visErr } = await asUser
        .from("reports")
        .select("id")
        .eq("id", report_id)
        .maybeSingle();
      if (visErr) throw visErr;
      if (!visible) {
        return new Response(
          JSON.stringify({ error: "Nincs jogosultságod ehhez a jelentéshez." }),
          { status: 403, headers: { "Content-Type": "application/json" } },
        );
      }
    } else if (isScheduledCall) {
      // Anon (cron) út: csak ütemezett, még ki nem küldött jelentés
      if (report.source !== "scheduled" || report.emailed_at) {
        return new Response(
          JSON.stringify({ error: "Ez a jelentés így nem küldhető ki." }),
          { status: 403, headers: { "Content-Type": "application/json" } },
        );
      }
    } else if (callerRole !== "service_role") {
      return new Response(JSON.stringify({ error: "Érvénytelen hitelesítés." }), {
        status: 401,
        headers: { "Content-Type": "application/json" },
      });
    }

    // ── CÍMZETTEK ──
    // Anon (cron) hívásnál a kérésben megadott címzettet SZÁNDÉKOSAN
    // figyelmen kívül hagyjuk – csak a cég beállított címzettjei jöhetnek szóba.
    let recipients: string[] =
      !isScheduledCall && Array.isArray(overrideRecipients) ? overrideRecipients : [];
    if (recipients.length === 0) {
      const { data: sched } = await admin
        .from("report_schedules")
        .select("email_recipients")
        .eq("company_id", report.company_id)
        .maybeSingle();
      recipients = sched?.email_recipients ?? [];
    }
    recipients = [...new Set(recipients.map((r) => String(r).trim()).filter(Boolean))];

    if (recipients.length === 0) {
      return new Response(
        JSON.stringify({ sent: false, error: "Nincs megadva e-mail címzett." }),
        { status: 400, headers: { "Content-Type": "application/json" } },
      );
    }

    const apiKey = Deno.env.get("RESEND_API_KEY");
    if (!apiKey) {
      // A jelentés elkészült és látszik az appban – csak a kiküldés hiányzik.
      return new Response(
        JSON.stringify({
          sent: false,
          error: "Az e-mail küldés nincs beállítva (hiányzó RESEND_API_KEY).",
        }),
        { status: 503, headers: { "Content-Type": "application/json" } },
      );
    }

    const payload = report.payload as Record<string, any>;
    const cadence = CADENCE_LABEL[report.cadence] ?? "Időszaki";
    const subject = `${cadence} flottajelentés – ${payload?.company?.name ?? "TireOn Fleet"} (${fmtDate(report.period_from)} – ${fmtDate(report.period_to)})`;

    const res = await fetch(RESEND_URL, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${apiKey}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        from: Deno.env.get("REPORT_FROM_EMAIL") ?? "TireOn Fleet <onboarding@resend.dev>",
        to: recipients,
        subject,
        html: buildHtml(payload),
      }),
    });

    if (!res.ok) {
      const detail = await res.text();
      console.error("Resend hiba:", detail);
      return new Response(
        JSON.stringify({ sent: false, error: "Az e-mail szolgáltató elutasította a küldést.", detail }),
        { status: 502, headers: { "Content-Type": "application/json" } },
      );
    }

    await admin
      .from("reports")
      .update({ emailed_at: new Date().toISOString(), emailed_to: recipients })
      .eq("id", report.id);

    return new Response(JSON.stringify({ sent: true, recipients }), {
      headers: { "Content-Type": "application/json" },
    });
  } catch (e) {
    console.error("send-report-email error:", e);
    return new Response(JSON.stringify({ error: String((e as Error)?.message ?? e) }), {
      status: 500,
      headers: { "Content-Type": "application/json" },
    });
  }
});
