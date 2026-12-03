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
//
// Kézbesíthetőség (FIX-84): HTML mellett szöveges változat is megy, és a
// válaszcím (reply_to) a cég tulajdonosa. Időszak (FIX-85): a záró nap a
// period_to előtti nap, budapesti naptár szerint. Pozíciók (FIX-83): a
// pótkocsi-kódok is magyar felirattal.
import { createClient, type SupabaseClient } from "jsr:@supabase/supabase-js@2";
import { esc, normLang, positionLabel, reportPeriodText, type Lang } from "../_shared/text.ts";

// A termék neve egy helyen. A kettőspont miatt a From fejlécben idézőjelben áll.
const APP_NAME = "TireOn:Fleet";

const RESEND_URL = "https://api.resend.com/emails";

// A levél szövegei nyelvenként (FIX-67): kézi küldésnél a küldő app-nyelve,
// ütemezettnél az ütemezést utoljára mentő nyelve (report_schedules.language).
const RT = {
  hu: {
    cadence: { daily: "Napi", weekly: "Heti", monthly: "Havi" } as Record<string, string>,
    periodic: "Időszaki",
    title: (c: string) => `${c} flottajelentés`,
    roles: { owner: "Tulajdonos", admin: "Adminisztrátor", manager: "Telephelyvezető", driver: "Sofőr" } as Record<string, string>,
    reasons: {} as Record<string, string>, // a DB magyar okai változatlanul
    countReport: "Bejelentés", countMeasure: "Mérés",
    staffDriver: "sofőr", staffMember: "munkatárs",
    health: "Flotta-egészség", critical: "Kritikus abroncs", warning: "Korrigálandó",
    inPeriod: (w: string) => `${w} az időszakban`,
    noteEnd: "A flotta-állapot az időszak végén érvényes állapotot mutatja (az addigi utolsó mérésekből), az aktivitás és az adatfeltöltés a fenti időszakra vonatkozik.",
    noteManager: " A jelentés a hozzád rendelt járművekre szól.",
    noteNow: "A flotta-állapot a jelentés készítésének pillanatában érvényes állapotot mutatja, az aktivitás és az adatfeltöltés a fenti időszakra vonatkozik.",
    mounted: "Felszerelt abroncs", unmeasured: "Nem mért", vehicles: "Jármű",
    damage: "Sérülés-jelentés", reminders: "Kiküldött emlékeztető",
    critTitle: "Beavatkozást igénylő abroncsok",
    plate: "Rendszám", position: "Pozíció", tread: "Profil", pressure: "Nyomás", reason: "Ok",
    noCrit: "Nincs beavatkozást igénylő abroncs. 👍",
    compTitle: "Adatfeltöltési fegyelem",
    uploaded: (a: unknown, b: unknown, w: string) => `${a} / ${b} ${w} töltött fel`,
    name: "Név", role: "Szerepkör", vehicle: "Jármű", lastUpload: "Utolsó feltöltés",
    never: "soha", daysAgo: (n: unknown) => `${n} napja`, noData: "Nincs adat.",
    footer: "automatikusan generált jelentés",
    none: "Nincs.",
    neverUploaded: "még sosem töltött fel", lastDays: (n: unknown) => `utoljára ${n} napja`,
    htmlLang: "hu",
  },
  en: {
    cadence: { daily: "Daily", weekly: "Weekly", monthly: "Monthly" } as Record<string, string>,
    periodic: "Periodic",
    title: (c: string) => `${c} fleet report`,
    roles: { owner: "Owner", admin: "Administrator", manager: "Site manager", driver: "Driver" } as Record<string, string>,
    reasons: {
      "Sérült abroncs": "Damaged tire",
      "Alacsony nyomás": "Low pressure",
      "Kritikus profilmélység": "Critical tread depth",
    } as Record<string, string>,
    countReport: "Reports", countMeasure: "Inspections",
    staffDriver: "drivers", staffMember: "colleagues",
    health: "Fleet health", critical: "Critical tires", warning: "Needs attention",
    inPeriod: (w: string) => `${w} in period`,
    noteEnd: "Fleet condition shows the state at the end of the period (from the latest measurements up to then); activity and data uploads refer to the period above.",
    noteManager: " The report covers the vehicles assigned to you.",
    noteNow: "Fleet condition shows the state at the time the report was created; activity and data uploads refer to the period above.",
    mounted: "Mounted tires", unmeasured: "Not measured", vehicles: "Vehicles",
    damage: "Damage reports", reminders: "Reminders sent",
    critTitle: "Tires requiring action",
    plate: "Plate", position: "Position", tread: "Tread", pressure: "Pressure", reason: "Reason",
    noCrit: "No tires require action. 👍",
    compTitle: "Data upload discipline",
    uploaded: (a: unknown, b: unknown, w: string) => `${a} / ${b} ${w} uploaded`,
    name: "Name", role: "Role", vehicle: "Vehicle", lastUpload: "Last upload",
    never: "never", daysAgo: (n: unknown) => `${n} days ago`, noData: "No data.",
    footer: "automatically generated report",
    none: "None.",
    neverUploaded: "never uploaded", lastDays: (n: unknown) => `last ${n} days ago`,
    htmlLang: "en",
  },
};
const reasonText = (reason: unknown, lang: Lang) => {
  const r = String(reason ?? "");
  return RT[lang].reasons[r] ?? r;
};

// Az e-mail HTML felhasználói adatokat jelenít meg (rendszám, név), ezért
// minden beszúrt érték escape-elve megy be (esc – _shared/text.ts).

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

function buildHtml(payload: Record<string, any>, lang: Lang = "hu"): string {
  const T = RT[lang];
  const fleet = payload?.fleet ?? {};
  const status = fleet?.status ?? {};
  const activity = payload?.activity ?? {};
  const compliance = payload?.compliance ?? {};
  const criticals: any[] = fleet?.critical_list ?? [];
  const rows: any[] = compliance?.rows ?? [];

  const cadence = T.cadence[payload?.cadence] ?? T.periodic;
  const period = reportPeriodText(payload?.period?.from, payload?.period?.to, lang);
  const health = Number(fleet?.health_score ?? 0);
  // Új jelentés (FIX-55): időszak végi állapot, „nem mért” csoport, bejelentés-számok;
  // a régi jelentések a régi szöveggel mennek ki.
  const periodEnd = fleet?.as_of === "period_end";
  const countWord = periodEnd ? T.countReport : T.countMeasure;
  const staffWord = periodEnd ? T.staffDriver : T.staffMember;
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
        ${cell(T.plate, esc(c.plate), "font-weight:700;")}
        ${cell(T.position, esc(positionLabel(c.position, lang)))}
        ${cell(T.tread, c.mm != null ? esc(c.mm) + " mm" : "—")}
        ${cell(T.pressure, c.bar != null ? esc(c.bar) + " bar" : "—")}
        ${cell(T.reason, esc(reasonText(c.reason, lang)), "color:#dc2626;")}
      </tr>`,
        )
        .join("")
    : `<tr><td colspan="5" style="padding:14px 10px;color:#64748b;">${esc(T.noCrit)}</td></tr>`;

  const complianceRows = rows.length
    ? rows
        .map(
          (r) => `
      <tr>
        ${cell(T.name, esc(r.full_name), "font-weight:700;")}
        ${cell(T.role, esc(T.roles[r.role] ?? r.role))}
        ${cell(T.vehicle, esc(r.plate ?? "—"))}
        ${cell(
          countWord,
          esc(r.inspection_count),
          "text-align:right;" +
            (Number(r.inspection_count) === 0 ? "color:#dc2626;font-weight:700;" : ""),
        )}
        ${cell(
          T.lastUpload,
          r.days_since_last == null ? esc(T.never) : esc(T.daysAgo(r.days_since_last)),
        )}
      </tr>`,
        )
        .join("")
    : `<tr><td colspan="5" style="padding:14px 10px;color:#64748b;">${esc(T.noData)}</td></tr>`;

  const th =
    "padding:8px 10px;text-align:left;font-size:11px;text-transform:uppercase;letter-spacing:0.6px;color:#64748b;border-bottom:2px solid #e2e8f0;";

  return `<!doctype html>
<html lang="${T.htmlLang}">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  ${EMAIL_CSS}
</head>
<body style="margin:0;padding:0;background:#f1f5f9;font-family:-apple-system,Segoe UI,Roboto,Arial,sans-serif;color:#0f172a;">
  <div class="outer" style="padding:24px;">
    <div style="max-width:680px;margin:0 auto;background:#ffffff;border-radius:16px;overflow:hidden;border:1px solid #e2e8f0;">

      <div class="pad" style="background:#0A2342;padding:22px 24px;">
        <div class="title" style="color:#ffffff;font-size:20px;font-weight:800;">${esc(T.title(cadence))}</div>
        <div style="color:#94a3b8;font-size:13px;margin-top:4px;">
          ${esc(payload?.company?.name ?? "")} · ${esc(period)}
        </div>
      </div>

      <div class="pad" style="padding:20px 24px;">
        <table role="presentation" class="kpi-tbl" width="100%" style="border-collapse:separate;border-spacing:8px 0;">
          <tr>
            ${kpi(String(health) + "%", T.health, healthColor)}
            ${kpi(String(status.critical ?? 0), T.critical, "#dc2626")}
            ${kpi(String(status.warning ?? 0), T.warning, "#b45309")}
            ${kpi(String(activity.inspections ?? 0), T.inPeriod(countWord))}
          </tr>
        </table>

        <p style="font-size:12px;color:#64748b;line-height:18px;margin:16px 2px 22px;">
          ${
            periodEnd
              ? T.noteEnd + (payload?.scope?.type === "manager" ? T.noteManager : "")
              : T.noteNow
          }
          ${esc(T.mounted)}: <b>${esc(fleet.mounted_tires ?? 0)}</b> ·${
            status.unmeasured != null ? ` ${esc(T.unmeasured)}: <b>${esc(status.unmeasured)}</b> ·` : ""
          }
          ${esc(T.vehicles)}: <b>${esc(fleet.vehicles ?? 0)}</b> ·
          ${esc(T.damage)}: <b>${esc(activity.damage_events ?? 0)}</b> ·
          ${esc(T.reminders)}: <b>${esc(activity.reminders_sent ?? 0)}</b>
        </p>

        <div style="font-size:15px;font-weight:800;margin:0 2px 10px;">${esc(T.critTitle)}</div>
        <table role="presentation" class="stack" width="100%" style="font-size:13px;">
          <thead>
            <tr><th style="${th}">${esc(T.plate)}</th><th style="${th}">${esc(T.position)}</th><th style="${th}">${esc(T.tread)}</th><th style="${th}">${esc(T.pressure)}</th><th style="${th}">${esc(T.reason)}</th></tr>
          </thead>
          <tbody>${criticalRows}</tbody>
        </table>

        <div style="font-size:15px;font-weight:800;margin:26px 2px 10px;">
          ${esc(T.compTitle)}
          <span style="font-weight:500;color:#64748b;font-size:13px;">
            (${esc(T.uploaded(compliance.active_staff ?? 0, compliance.staff ?? 0, staffWord))})
          </span>
        </div>
        <table role="presentation" class="stack" width="100%" style="font-size:13px;">
          <thead>
            <tr><th style="${th}">${esc(T.name)}</th><th style="${th}">${esc(T.role)}</th><th style="${th}">${esc(T.vehicle)}</th><th style="${th}text-align:right;">${esc(countWord)}</th><th style="${th}">${esc(T.lastUpload)}</th></tr>
          </thead>
          <tbody>${complianceRows}</tbody>
        </table>
      </div>

      <div class="pad" style="padding:16px 24px;background:#f8fafc;border-top:1px solid #e2e8f0;font-size:11px;color:#94a3b8;">
        ${esc(APP_NAME)} · ${esc(T.footer)}
      </div>
    </div>
  </div>
</body></html>`;
}

// Szöveges változat (FIX-84): a csak-HTML levelet a levelezők gyanúsabbnak tartják
function buildText(payload: Record<string, any>, lang: Lang = "hu"): string {
  const T = RT[lang];
  const fleet = payload?.fleet ?? {};
  const status = fleet?.status ?? {};
  const activity = payload?.activity ?? {};
  const compliance = payload?.compliance ?? {};
  const periodEnd = fleet?.as_of === "period_end";
  const countWord = periodEnd ? T.countReport : T.countMeasure;
  const cadence = T.cadence[payload?.cadence] ?? T.periodic;
  const lines: string[] = [
    `${T.title(cadence)} – ${payload?.company?.name ?? ""}`,
    reportPeriodText(payload?.period?.from, payload?.period?.to, lang),
    "",
    `${T.health}: ${fleet?.health_score ?? 0}%`,
    `${T.critical}: ${status.critical ?? 0} · ${T.warning}: ${status.warning ?? 0}` +
      (status.unmeasured != null ? ` · ${T.unmeasured}: ${status.unmeasured}` : ""),
    `${T.inPeriod(countWord)}: ${activity.inspections ?? 0}`,
    "",
    `${T.critTitle}:`,
  ];
  const criticals: any[] = fleet?.critical_list ?? [];
  if (criticals.length === 0) lines.push(`  ${T.none}`);
  for (const c of criticals) {
    lines.push(
      `  ${c.plate ?? "—"} · ${positionLabel(c.position, lang)}: ` +
        `${c.mm != null ? c.mm + " mm" : "—"}, ${c.bar != null ? c.bar + " bar" : "—"} – ${reasonText(c.reason, lang)}`,
    );
  }
  lines.push("", `${T.compTitle} (${compliance.active_staff ?? 0} / ${compliance.staff ?? 0}):`);
  for (const r of (compliance?.rows ?? []) as any[]) {
    lines.push(
      `  ${r.full_name ?? "—"} (${r.plate ?? "—"}): ${r.inspection_count ?? 0} ${countWord.toLowerCase()}, ` +
        (r.days_since_last == null ? T.neverUploaded : T.lastDays(r.days_since_last)),
    );
  }
  lines.push("", `${APP_NAME} · ${T.footer}`);
  return lines.join("\n");
}

// Válaszcím (FIX-84): a cég tulajdonosának e-mail címe (ha van)
async function ownerEmail(admin: SupabaseClient, companyId: number): Promise<string | null> {
  const { data: owner } = await admin
    .from("profiles")
    .select("id")
    .eq("company_id", companyId)
    .eq("role", "owner")
    .eq("status", "active")
    .limit(1)
    .maybeSingle();
  if (!owner?.id) return null;
  const { data } = await admin.auth.admin.getUserById(owner.id);
  return data?.user?.email ?? null;
}

Deno.serve(async (req: Request) => {
  try {
    const { report_id, recipients: overrideRecipients, lang: requestLang } = await req.json();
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

    // Az ütemezés (címzettek + nyelv). A language oszlop a migráció előtt még
    // hiányozhat → akkor nélküle olvassuk, és magyar marad.
    let schedRes = await admin
      .from("report_schedules")
      .select("email_recipients, language")
      .eq("company_id", report.company_id)
      .maybeSingle();
    if (schedRes.error && /language/i.test(schedRes.error.message ?? "")) {
      schedRes = await admin
        .from("report_schedules")
        .select("email_recipients")
        .eq("company_id", report.company_id)
        .maybeSingle();
    }
    const sched = schedRes.data as { email_recipients?: string[]; language?: string } | null;
    if (recipients.length === 0) recipients = sched?.email_recipients ?? [];

    // Nyelv (FIX-67): kézi küldésnél a küldő app-nyelve, ütemezettnél az ütemezést
    // utoljára mentő nyelve; egyébként magyar
    const lang: Lang = !isScheduledCall && requestLang ? normLang(requestLang) : normLang(sched?.language);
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
    const cadence = RT[lang].cadence[report.cadence] ?? RT[lang].periodic;
    const subject = `${RT[lang].title(cadence)} – ${payload?.company?.name ?? APP_NAME} (${reportPeriodText(report.period_from, report.period_to, lang)})`;
    const replyTo = await ownerEmail(admin, report.company_id);

    const res = await fetch(RESEND_URL, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${apiKey}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        from: Deno.env.get("REPORT_FROM_EMAIL") ?? `"${APP_NAME}" <onboarding@resend.dev>`,
        to: recipients,
        subject,
        html: buildHtml(payload, lang),
        text: buildText(payload, lang),
        ...(replyTo ? { reply_to: replyTo } : {}),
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
