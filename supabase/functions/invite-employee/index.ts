// invite-employee – új munkatárs felvétele: auth-fiók + profil + e-mail.
//
// A folyamat generál egy ideiglenes jelszót, és azt e-mailben (Resend)
// elküldi az új munkatársnak.
//
// JOGOSULTSÁG (szerepkör-rétegek):
//   • a cég a HÍVÓ profiljából jön – a kérés törzsében küldött company_id-t
//     SZÁNDÉKOSAN figyelmen kívül hagyjuk (korábban bárki felvehetett volna
//     magának fiókot egy idegen cégbe),
//   • meghívni csak manager rangtól lehet,
//   • és kizárólag a sajátodnál SZIGORÚAN alacsonyabb szerepkörre.
//   Ugyanez a szabály él az adatbázisban is (prevent_profile_priv_escalation),
//   ez itt a felület felé adott korai, beszédes visszajelzés.
//
// FOGLALT E-MAIL (FIX-49, user döntése 2026-11-26): egy e-mail = egy fiók =
// egy cég. Ha a fiók a korábbi cégénél INAKTÍV (vagy nincs cége), az új cég
// átveheti: új ideiglenes jelszó, a tiltás feloldása, a profil az új céghez
// kerül (a régi cég mérései ott maradnak). Aktív fióknál 409.
//
// FONTOS – két korábbi hiba javítva:
//   1) A függvény NEM adta vissza a generált jelszót, miközben a mobilapp
//      a vágólapra másolta volna (response.password → undefined). Így a
//      "jelszó a vágólapra másolva" üzenet valótlan volt.
//   2) A Resend válaszát figyelmen kívül hagyta: ha az e-mail NEM ment ki,
//      a felület akkor is sikert jelzett. Mostantól a válasz tartalmazza az
//      emailSent jelzőt – a fiók ilyenkor is létrejön (ez már nem
//      visszavonható), de a felület figyelmeztetni tud, hogy a jelszót
//      kézzel kell átadni.
//
// A LEVÉL (FIX-81, FIX-84 – user döntése 2026-11-28):
//   • mi ez az app, honnan tölthető le (APP_DOWNLOAD_URL titok – a végleges
//     EAS build linkje; amíg nincs beállítva, a levél azt írja, hogy a linket
//     a cégvezetés küldi), hogyan kell belépni, és kihez lehet fordulni
//     (a meghívó neve és e-mail címe – ez a válaszcím is);
//   • minden felhasználói adat (név, cégnév, e-mail) escape-elve kerül a HTML-be;
//   • HTML mellett szöveges változat is megy (kézbesíthetőség).
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
import { esc, huArticle, normLang, type Lang } from "../_shared/text.ts";

// A termék neve egy helyen. A kettőspont miatt a From fejlécben idézőjelben áll.
const APP_NAME = "TireOn:Fleet";

const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "POST",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
};

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json", ...CORS },
  });

const ROLE_WORD: Record<string, string> = {
  driver: "sofőrként",
  manager: "telephelyvezetőként",
  admin: "adminisztrátorként",
};

// A letöltési link csak https lehet (titokból jön, de ellenőrizzük)
const downloadUrl = (): string | null => {
  const raw = (Deno.env.get("APP_DOWNLOAD_URL") ?? "").trim();
  return /^https:\/\/\S+$/i.test(raw) ? raw : null;
};

type InviteMail = {
  fullName: string; companyName: string | null; email: string; password: string;
  role: string; inviterName: string; inviterEmail: string | null;
  lang: Lang; // a meghívó app-nyelve (az app küldi; alapból magyar)
};

const ROLE_WORD_EN: Record<string, string> = {
  driver: "as a driver",
  manager: "as a site manager",
  admin: "as an administrator",
};

// Lépés-sor a levélben (közös a két nyelvhez)
const stepRow = (n: number, body: string) => `
    <tr>
      <td style="vertical-align:top;padding:8px 12px 8px 0;">
        <div style="width:26px;height:26px;border-radius:13px;background:#0A2342;color:#fff;font-weight:800;font-size:13px;line-height:26px;text-align:center;">${n}</div>
      </td>
      <td style="vertical-align:top;padding:8px 0;">${body}</td>
    </tr>`;

function inviteHtmlEn(m: InviteMail): string {
  const link = downloadUrl();
  const company = m.companyName ? `the <strong>${esc(m.companyName)}</strong> team` : "the team";
  const contact = m.inviterEmail
    ? `${esc(m.inviterName)} (<a href="mailto:${esc(m.inviterEmail)}" style="color:#0A2342;">${esc(m.inviterEmail)}</a>)`
    : esc(m.inviterName);
  return `
<meta name="viewport" content="width=device-width, initial-scale=1">
<div style="font-family:-apple-system,Segoe UI,Roboto,Arial,sans-serif;color:#0f172a;max-width:560px;width:100%;box-sizing:border-box;padding:12px;line-height:1.5;">
  <h2 style="color:#0A2342;margin:0 0 12px;">Hi ${esc(m.fullName)}!</h2>
  <p style="margin:0 0 12px;"><strong>${esc(m.inviterName)}</strong> has invited you to join ${company}
     ${esc(ROLE_WORD_EN[m.role] ?? "as a colleague")} in the <strong>${esc(APP_NAME)}</strong> app.</p>
  <p style="margin:0 0 16px;color:#475569;">${esc(APP_NAME)} tracks the condition of the fleet's tires:
     drivers record tire pressure and tread depth on their phones, and management sees in time
     where action is needed.</p>
  <table role="presentation" style="border-collapse:collapse;width:100%;margin:0 0 16px;">
    ${stepRow(1, link
      ? `Download the app to your phone:<br><a href="${esc(link)}" style="display:inline-block;margin-top:6px;padding:10px 16px;background:#0A2342;color:#ffffff;text-decoration:none;border-radius:10px;font-weight:700;">Download the app</a>`
      : "Your management will send you the app download link.")}
    ${stepRow(2, `Open the app and sign in with these details:
      <table role="presentation" style="margin:8px 0 0;border-collapse:collapse;">
        <tr><td style="padding:4px 12px 4px 0;color:#64748b;">E-mail</td>
            <td style="padding:4px 0;font-weight:700;">${esc(m.email)}</td></tr>
        <tr><td style="padding:4px 12px 4px 0;color:#64748b;">Temporary password</td>
            <td style="padding:4px 0;font-weight:700;font-family:monospace;font-size:16px;">${esc(m.password)}</td></tr>
      </table>`)}
    ${stepRow(3, `<strong style="color:#b45309;">Change your password after your first sign-in</strong>
      (Profile → Change password).`)}
  </table>
  <p style="margin:0 0 16px;">Questions? Contact ${contact} – or simply reply to this e-mail.</p>
  <p style="font-size:12px;color:#94a3b8;margin:0;">${esc(APP_NAME)} · automated message. If you weren't expecting this e-mail, you can ignore it.</p>
</div>`;
}

function inviteTextEn(m: InviteMail): string {
  const link = downloadUrl();
  const company = m.companyName ? `the ${m.companyName} team` : "the team";
  return [
    `Hi ${m.fullName}!`,
    "",
    `${m.inviterName} has invited you to join ${company} ${ROLE_WORD_EN[m.role] ?? "as a colleague"} in the ${APP_NAME} app.`,
    `${APP_NAME} tracks the condition of the fleet's tires: drivers record tire pressure and tread depth on their phones, and management sees in time where action is needed.`,
    "",
    link ? `1. Download the app: ${link}` : "1. Your management will send you the app download link.",
    "2. Open it and sign in with these details:",
    `   E-mail: ${m.email}`,
    `   Temporary password: ${m.password}`,
    "3. Change your password after your first sign-in (Profile → Change password).",
    "",
    `Questions? Contact ${m.inviterName}${m.inviterEmail ? ` (${m.inviterEmail})` : ""} – or reply to this e-mail.`,
    "",
    `${APP_NAME} · automated message. If you weren't expecting this e-mail, you can ignore it.`,
  ].join("\n");
}

function inviteHtml(m: InviteMail): string {
  if (m.lang === "en") return inviteHtmlEn(m);
  const link = downloadUrl();
  const company = m.companyName
    ? `${huArticle(m.companyName)} <strong>${esc(m.companyName)}</strong> csapatába`
    : "a csapatába";
  const contact = m.inviterEmail
    ? `${esc(m.inviterName)} (<a href="mailto:${esc(m.inviterEmail)}" style="color:#0A2342;">${esc(m.inviterEmail)}</a>)`
    : esc(m.inviterName);
  const step = (n: number, body: string) => `
    <tr>
      <td style="vertical-align:top;padding:8px 12px 8px 0;">
        <div style="width:26px;height:26px;border-radius:13px;background:#0A2342;color:#fff;font-weight:800;font-size:13px;line-height:26px;text-align:center;">${n}</div>
      </td>
      <td style="vertical-align:top;padding:8px 0;">${body}</td>
    </tr>`;
  return `
<meta name="viewport" content="width=device-width, initial-scale=1">
<div style="font-family:-apple-system,Segoe UI,Roboto,Arial,sans-serif;color:#0f172a;max-width:560px;width:100%;box-sizing:border-box;padding:12px;line-height:1.5;">
  <h2 style="color:#0A2342;margin:0 0 12px;">Szia ${esc(m.fullName)}!</h2>
  <p style="margin:0 0 12px;"><strong>${esc(m.inviterName)}</strong> meghívott ${company}
     ${esc(ROLE_WORD[m.role] ?? "munkatársként")} a <strong>${esc(APP_NAME)}</strong> alkalmazásba.</p>
  <p style="margin:0 0 16px;color:#475569;">A ${esc(APP_NAME)} a flotta gumiabroncsainak állapotát követi:
     a sofőrök a telefonjukon rögzítik a kerekek nyomását és profilmélységét, a cégvezetés pedig
     időben látja, hol kell beavatkozni.</p>
  <table role="presentation" style="border-collapse:collapse;width:100%;margin:0 0 16px;">
    ${step(1, link
      ? `Töltsd le az alkalmazást a telefonodra:<br><a href="${esc(link)}" style="display:inline-block;margin-top:6px;padding:10px 16px;background:#0A2342;color:#ffffff;text-decoration:none;border-radius:10px;font-weight:700;">Alkalmazás letöltése</a>`
      : "Az alkalmazás letöltési linkjét a cégvezetésed küldi el.")}
    ${step(2, `Nyisd meg az alkalmazást, és lépj be ezekkel az adatokkal:
      <table role="presentation" style="margin:8px 0 0;border-collapse:collapse;">
        <tr><td style="padding:4px 12px 4px 0;color:#64748b;">E-mail</td>
            <td style="padding:4px 0;font-weight:700;">${esc(m.email)}</td></tr>
        <tr><td style="padding:4px 12px 4px 0;color:#64748b;">Ideiglenes jelszó</td>
            <td style="padding:4px 0;font-weight:700;font-family:monospace;font-size:16px;">${esc(m.password)}</td></tr>
      </table>`)}
    ${step(3, `<strong style="color:#b45309;">Az első belépés után változtasd meg a jelszavadat</strong>
      (Profil → Jelszó módosítása).`)}
  </table>
  <p style="margin:0 0 16px;">Kérdésed van? Fordulj hozzá: ${contact} – vagy egyszerűen válaszolj erre a levélre.</p>
  <p style="font-size:12px;color:#94a3b8;margin:0;">${esc(APP_NAME)} · automatikus üzenet. Ha nem vártad ezt a levelet, hagyd figyelmen kívül.</p>
</div>`;
}

function inviteText(m: InviteMail): string {
  if (m.lang === "en") return inviteTextEn(m);
  const link = downloadUrl();
  const company = m.companyName ? `${huArticle(m.companyName)} ${m.companyName} csapatába` : "a csapatába";
  return [
    `Szia ${m.fullName}!`,
    "",
    `${m.inviterName} meghívott ${company} ${ROLE_WORD[m.role] ?? "munkatársként"} a ${APP_NAME} alkalmazásba.`,
    `A ${APP_NAME} a flotta gumiabroncsainak állapotát követi: a sofőrök a telefonjukon rögzítik a kerekek nyomását és profilmélységét, a cégvezetés pedig időben látja, hol kell beavatkozni.`,
    "",
    link ? `1. Töltsd le az alkalmazást: ${link}` : "1. Az alkalmazás letöltési linkjét a cégvezetésed küldi el.",
    "2. Nyisd meg, és lépj be ezekkel az adatokkal:",
    `   E-mail: ${m.email}`,
    `   Ideiglenes jelszó: ${m.password}`,
    "3. Az első belépés után változtasd meg a jelszavadat (Profil → Jelszó módosítása).",
    "",
    `Kérdésed van? Fordulj hozzá: ${m.inviterName}${m.inviterEmail ? ` (${m.inviterEmail})` : ""} – vagy válaszolj erre a levélre.`,
    "",
    `${APP_NAME} · automatikus üzenet. Ha nem vártad ezt a levelet, hagyd figyelmen kívül.`,
  ].join("\n");
}

// Ideiglenes jelszó – kriptográfiailag biztonságos forrásból (a korábbi
// Math.random() kiszámítható, ezért nem alkalmas jelszó-generálásra).
function generatePassword(): string {
  const alphabet = "abcdefghijkmnpqrstuvwxyzABCDEFGHJKLMNPQRSTUVWXYZ23456789";
  const bytes = new Uint8Array(12);
  crypto.getRandomValues(bytes);
  const body = Array.from(bytes, (b) => alphabet[b % alphabet.length]).join("");
  // Legyen benne biztosan speciális karakter és szám is
  return `${body}!${(bytes[0] % 90) + 10}`;
}

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: CORS });

  try {
    const { email, role, fullName, lang } = await req.json();

    if (!email) {
      return json({ error: "Az e-mail cím megadása kötelező." }, 400);
    }

    const url = Deno.env.get("SUPABASE_URL") ?? "";
    const supabaseAdmin = createClient(
      url,
      Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? "",
    );

    // ── A HÍVÓ AZONOSÍTÁSA ──
    const authHeader = req.headers.get("Authorization") ?? "";
    const asUser = createClient(url, Deno.env.get("SUPABASE_ANON_KEY") ?? "", {
      global: { headers: { Authorization: authHeader } },
    });
    const { data: { user: caller } } = await asUser.auth.getUser();
    if (!caller) {
      return json({ error: "Nem vagy bejelentkezve." }, 401);
    }

    const { data: me } = await supabaseAdmin
      .from("profiles")
      .select("company_id, role, status, full_name")
      .eq("id", caller.id)
      .single();

    if (!me?.company_id) {
      return json({ error: "Nincs cég rendelve a fiókodhoz." }, 403);
    }
    if (me.status !== "active") {
      return json({ error: "Munkatársat csak a cégvezetés vehet fel." }, 403);
    }

    // ── RANG-ELLENŐRZÉS ──
    const RANK: Record<string, number> = { owner: 4, admin: 3, manager: 2, driver: 1 };
    const myRank = RANK[me.role] ?? 0;
    const targetRank = RANK[role] ?? 0;

    if (myRank < 2) {
      return json({ error: "Munkatársat csak a cégvezetés vehet fel." }, 403);
    }
    if (targetRank === 0) {
      return json({ error: `Ismeretlen szerepkör: ${role}` }, 400);
    }
    if (targetRank >= myRank) {
      return json(
        { error: "Nem hozhatsz létre a sajátoddal azonos vagy magasabb szerepkörű fiókot." },
        403,
      );
    }

    // A cég MINDIG a hívó profiljából – soha nem a kérés törzséből
    const company_id = me.company_id;

    const generatedPassword = generatePassword();

    // 1) AUTH-FIÓK (e-mail megerősítés nélkül – a jelszót mi küldjük el)
    let userId: string;
    let transferred = false;
    const { data: userData, error: authError } = await supabaseAdmin.auth.admin.createUser({
      email,
      password: generatedPassword,
      email_confirm: true,
      user_metadata: { full_name: fullName },
    });
    if (authError) {
      const code = (authError as { code?: string }).code;
      const exists = code === "email_exists" || code === "user_already_exists" ||
        /already (been )?registered/i.test(authError.message);
      if (!exists) throw authError;

      // FOGLALT E-MAIL (FIX-49): egy e-mail = egy fiók = egy cég. A fiók
      // átvehető, ha a korábbi cégénél INAKTÍV, vagy nincs (befejezett) cége.
      // Aktív fióknál 409 – hogy melyik cégnél aktív, azt nem áruljuk el.
      const { data: found, error: findError } = await supabaseAdmin
        .rpc("admin_find_user_by_email", { p_email: email });
      if (findError) throw findError;
      const row = Array.isArray(found) ? found[0] : found;

      if (row?.has_profile && row.status === "inactive" && row.company_id === company_id) {
        return json({
          error: "Ez a munkatárs már szerepel a cégednél inaktívként – a szerkesztőjében újraaktiválhatod.",
          code: "inactive_in_company",
        }, 409);
      }
      const takeable = row && (!row.has_profile || row.status === "inactive" || row.company_id == null);
      if (!takeable) {
        return json({ error: "Ezzel az e-mail címmel már van aktív fiók.", code: "user_already_exists" }, 409);
      }

      userId = row.user_id;
      const { error: updError } = await supabaseAdmin.auth.admin.updateUserById(userId, {
        password: generatedPassword,
        email_confirm: true,
        ban_duration: "none",
        user_metadata: { full_name: fullName },
      });
      if (updError) throw updError;

      // A korábbi cég kapcsolatai nem jönnek át (a mérései ott maradnak)
      await supabaseAdmin.from("driver_vehicles").delete().eq("profile_id", userId);
      await supabaseAdmin.from("push_tokens").delete().eq("profile_id", userId);
      transferred = true;
    } else {
      userId = userData.user.id;
    }

    // 2) PROFIL a céghez kötve (átvételnél a régi telefon és kép nem jön át)
    const profileRow: Record<string, unknown> = {
      id: userId, company_id, role, full_name: fullName, status: "active",
    };
    if (transferred) Object.assign(profileRow, { phone_number: null, avatar_url: null });
    const { error: profileError } = await supabaseAdmin.from("profiles").upsert([profileRow]);
    if (profileError) throw profileError;

    const { data: companyData } = await supabaseAdmin
      .from("companies")
      .select("official_name")
      .eq("id", company_id)
      .single();
    const companyName: string | null = companyData?.official_name?.trim() || null;
    const mail: InviteMail = {
      fullName: String(fullName ?? "").trim() || (normLang(lang) === "en" ? "Colleague" : "Kolléga"),
      companyName,
      email: String(email),
      password: generatedPassword,
      role: String(role),
      inviterName: String(me.full_name ?? "").trim() || (normLang(lang) === "en" ? "Your management" : "A cégvezetésed"),
      inviterEmail: caller.email ?? null,
      lang: normLang(lang),
    };

    // 3) E-MAIL a belépési adatokkal (Resend)
    let emailSent = false;
    let emailError: string | null = null;

    const apiKey = Deno.env.get("RESEND_API_KEY");
    if (!apiKey) {
      emailError = "Az e-mail küldés nincs beállítva (hiányzó RESEND_API_KEY).";
    } else {
      try {
        const res = await fetch("https://api.resend.com/emails", {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            Authorization: `Bearer ${apiKey}`,
          },
          body: JSON.stringify({
            from: Deno.env.get("REPORT_FROM_EMAIL") ?? `"${APP_NAME}" <onboarding@resend.dev>`,
            to: [email],
            subject: mail.lang === "en"
              ? `Invitation to the ${APP_NAME} app${companyName ? ` – ${companyName}` : ""}`
              : `Meghívó a ${APP_NAME} alkalmazásba${companyName ? ` – ${companyName}` : ""}`,
            html: inviteHtml(mail),
            text: inviteText(mail),
            ...(mail.inviterEmail ? { reply_to: mail.inviterEmail } : {}),
          }),
        });

        if (res.ok) {
          emailSent = true;
        } else {
          emailError = await res.text();
          console.error("Resend hiba:", emailError);
        }
      } catch (e) {
        emailError = String((e as Error)?.message ?? e);
        console.error("Resend kivétel:", emailError);
      }
    }

    // A fiók MINDENKÉPP létrejött – a jelszót visszaadjuk, hogy a felület
    // a vágólapra tudja másolni (különösen fontos, ha az e-mail elakadt).
    return json({
      message: "Sikeres!",
      user_id: userId,
      transferred,
      password: generatedPassword,
      emailSent,
      emailError,
    });
  } catch (error) {
    // Váratlan hiba → 500, hogy a kliens valódi hibaként (Sentry) jelentse
    return json({ error: (error as Error)?.message ?? String(error) }, 500);
  }
});
