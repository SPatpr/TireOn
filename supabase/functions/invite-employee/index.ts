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
// FONTOS – két korábbi hiba javítva:
//   1) A függvény NEM adta vissza a generált jelszót, miközben a mobilapp
//      a vágólapra másolta volna (response.password → undefined). Így a
//      "jelszó a vágólapra másolva" üzenet valótlan volt.
//   2) A Resend válaszát figyelmen kívül hagyta: ha az e-mail NEM ment ki,
//      a felület akkor is sikert jelzett. Mostantól a válasz tartalmazza az
//      emailSent jelzőt – a fiók ilyenkor is létrejön (ez már nem
//      visszavonható), de a felület figyelmeztetni tud, hogy a jelszót
//      kézzel kell átadni.
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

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
    const { email, role, fullName } = await req.json();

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
      .select("company_id, role")
      .eq("id", caller.id)
      .single();

    if (!me?.company_id) {
      return json({ error: "Nincs cég rendelve a fiókodhoz." }, 403);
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
    const { data: userData, error: authError } = await supabaseAdmin.auth.admin.createUser({
      email,
      password: generatedPassword,
      email_confirm: true,
      user_metadata: { full_name: fullName },
    });
    if (authError) throw authError;

    // 2) PROFIL a céghez kötve
    const { error: profileError } = await supabaseAdmin.from("profiles").upsert([
      { id: userData.user.id, company_id, role, full_name: fullName },
    ]);
    if (profileError) throw profileError;

    const { data: companyData } = await supabaseAdmin
      .from("companies")
      .select("official_name")
      .eq("id", company_id)
      .single();
    const companyName = companyData?.official_name || "a csapatunk";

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
            from: Deno.env.get("REPORT_FROM_EMAIL") ?? "TireOn Fleet <onboarding@resend.dev>",
            to: [email],
            subject: "Üdvözlünk a TireOn Fleet rendszerében!",
            html: `
              <meta name="viewport" content="width=device-width, initial-scale=1">
              <div style="font-family:-apple-system,Segoe UI,Roboto,Arial,sans-serif;color:#0f172a;max-width:560px;width:100%;box-sizing:border-box;padding:12px;">
                <h2 style="color:#0A2342;">Szia ${fullName ?? ""}!</h2>
                <p>A(z) <strong>${companyName}</strong> munkatársaként létrehoztuk a fiókodat
                   a TireOn Fleet alkalmazásban.</p>
                <table style="margin:18px 0;border-collapse:collapse;width:100%;max-width:100%;">
                  <tr><td style="padding:6px 12px 6px 0;color:#64748b;">Belépési e-mail</td>
                      <td style="padding:6px 0;font-weight:700;">${email}</td></tr>
                  <tr><td style="padding:6px 12px 6px 0;color:#64748b;">Ideiglenes jelszó</td>
                      <td style="padding:6px 0;font-weight:700;font-family:monospace;font-size:16px;">${generatedPassword}</td></tr>
                </table>
                <p style="color:#b45309;"><strong>Az első belépés után kérjük, változtasd meg a jelszavadat!</strong></p>
                <p style="font-size:12px;color:#94a3b8;">TireOn Fleet · automatikus üzenet</p>
              </div>
            `,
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
      user_id: userData.user.id,
      password: generatedPassword,
      emailSent,
      emailError,
    });
  } catch (error) {
    return json({ error: (error as Error)?.message ?? String(error) }, 400);
  }
});
