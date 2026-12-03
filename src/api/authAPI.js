import { unregisterPushToken } from "../lib/pushNotifications";
import { clearVehicleCache } from "../lib/vehicleCache";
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

  // 2. Cég + free előfizetés + TULAJDONOS profil egyetlen szerveroldali
  // tranzakcióban. Biztonsági okból a kliens már nem szúrhat be céget /
  // előfizetést, és nem kötheti magát céghez (RLS + trigger tiltja).
  if (!authData.session) {
    throw new Error("A regisztráció befejezéséhez erősítsd meg az e-mail címedet, majd jelentkezz be.");
  }
  const { error: companyError } = await supabase.rpc("signup_create_company", {
    p_company_name: companyName,
    p_tax_id: taxId,
    p_full_name: fullName,
  });

  if (companyError) throw companyError;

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
  await clearVehicleCache(); // a jármű helyi másolata ne maradjon közös készüléken

  // Csak EZ az eszköz lép ki (FIX-80, user döntése 2026-11-30): a 'local'
  // scope a szerveren is visszavonja ennek a munkamenetnek a tokenjét, de a
  // felhasználó többi eszköze bejelentkezve marad (a 'global' mindenhonnan
  // kiléptetett). Ha a hívás hibázik (offline, lejárt session), másodszor is
  // megpróbáljuk – a helyi munkamenet így is törlődik, az App a bejelentkezéshez
  // irányít.
  try {
    const { error } = await supabase.auth.signOut({ scope: "local" });
    if (error) throw error;
  } catch {
    await supabase.auth.signOut({ scope: "local" });
  }
};
