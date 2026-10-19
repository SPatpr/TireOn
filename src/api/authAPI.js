import { unregisterPushToken } from "../lib/pushNotifications";
import { supabase } from "../lib/supabase";

export const signUpNewCompany = async ({
  email,
  password,
  fullName,
  companyName,
  taxId,
}) => {
  // 1. Felhasználó létrehozása a Supabase Auth-ban
  const { data: authData, error: authError } = await supabase.auth.signUp({
    email,
    password,
    options: {
      data: { full_name: fullName },
    },
  });

  if (authError) throw authError;
  if (!authData.user) throw new Error("A felhasználó létrehozása sikertelen.");

  // 2. Cég létrehozása (a plan_id már nem itt van, hanem a subscriptions-ben)
  const { data: companyData, error: companyError } = await supabase
    .from("companies")
    .insert([
      {
        official_name: companyName,
        tax_id: taxId,
      },
    ])
    .select()
    .single();

  if (companyError) throw companyError;

  // 3. Előfizetés létrehozása (Mivel külön táblába raktuk)
  const { error: subError } = await supabase.from("subscriptions").insert([
    {
      company_id: companyData.id,
      plan_id: "free",
      status: "active",
      current_period_end: new Date(Date.now() + 30 * 24 * 60 * 60 * 1000), // +30 nap
    },
  ]);

  if (subError) throw subError;

  // 4. Profil frissítése (Az SQL Trigger már létrehozta az alap profil sort,
  // nekünk csak össze kell kötnünk a céggel)

  const { error: profileError } = await supabase.from("profiles").upsert(
    {
      id: authData.user.id, // Kulcsfontosságú!
      company_id: companyData.id,
      // A cégalapító a TULAJDONOS: nála van az előfizetés, a jogosultsági
      // mátrix és a jelentés-ütemezés. (Korábban 'admin' lett, ezért ezek
      // a felületek egy új cégben elérhetetlenek voltak.)
      role: "owner",
      full_name: fullName,
    },
    { onConflict: "id" },
  ); // Ha az ID ütközik, frissítsen

  if (profileError) throw profileError;

  return authData.user;
};

export const SignIn = async ({ email, password }) => {
  const { data, error } = await supabase.auth.signInWithPassword({
    email,
    password,
  });

  if (error) throw new Error(error.message);

  return data.user;
};

// Jelszó-visszaállító email küldése. A felhasználó az emailben kapott
// linkről állíthat új jelszót. (Deep-link a mobil app-ba: későbbi lépés.)
export const resetPassword = async (email) => {
  const { error } = await supabase.auth.resetPasswordForEmail(email);
  if (error) throw new Error(error.message);
};

export const signOut = async () => {
  // Az eszköz push tokenjének eltávolítása MÉG bejelentkezve (utána az
  // RLS tiltaná a törlést). Hibatűrő – nem akadályozza a kijelentkezést.
  await unregisterPushToken();

  // Először globális kijelentkezés (szerver-oldali token visszavonása).
  // Ha ez hibázik (offline vagy már lejárt/hiányzó session), NEM állunk le:
  // 'local' scope-pal garantáltan töröljük az eszköz munkamenetét az
  // AsyncStorage-ból, így az onAuthStateChange biztosan SIGNED_OUT-ot kap
  // és az App átirányít a bejelentkezéshez.
  try {
    const { error } = await supabase.auth.signOut();
    if (error) throw error;
  } catch {
    await supabase.auth.signOut({ scope: "local" });
  }
};
