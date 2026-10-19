// =============================================================
// Hibaüzenetek – a technikai hibákból érthető, magyar szöveg
//
// A PROBLÉMA: az API-rétegből nyers Supabase/Postgres/hálózati hibák
// jutottak a felhasználó elé, pl.
//   "new row violates row-level security policy for table "vehicles""
//   "Edge Function returned a non-2xx status code"
//   "Network request failed"
//
// A MEGOLDÁS: egyetlen fordító, amit a MEGJELENÍTÉS helyén hívunk
// (Alert / toast / hibaállapot), a művelet nevével együtt:
//
//   toast.error(friendlyMessage(err, "vehicle.create"));
//
// Miért a megjelenítésnél, és nem ott, ahol a hiba keletkezik? Mert csak
// ott tudjuk, MIT akart a felhasználó csinálni. Egy jogosultsági hibánál
// ez a különbség a "Nincs jogosultságod" és a "Járművet csak adminisztrátor
// vagy tulajdonos vehet fel" között.
//
// ALAPELV – ami már érthető, azt NEM írjuk felül:
//   • az adatbázis saját üzenetei (RAISE EXCEPTION → P0001) magyarul,
//     a felhasználónak íródtak (pl. "A kilométeróra nem lehet kevesebb…")
//   • az API-rétegben dobott saját hibáink ("Nem vagy bejelentkezve!")
// Csak a felismerhetően technikai, angol szövegeket fordítjuk le.
//
// A technikai eredeti a fejlesztői naplóban (console) továbbra is megmarad –
// a hibakereséshez az kell, a felhasználónak ez.
// =============================================================

export const GENERIC_ERROR = "Váratlan hiba történt. Kérjük, próbáld újra.";
const NETWORK_ERROR =
  "Nincs internetkapcsolat, vagy a szerver nem érhető el. Ellenőrizd a hálózatot, és próbáld újra.";
const SESSION_ERROR = "A munkameneted lejárt. Kérjük, jelentkezz be újra.";

// ─────────────────────────────────────────────────────────────
// Művelet-specifikus szövegek
// ─────────────────────────────────────────────────────────────

// Jogosultsági hiba (RLS) – a szerepkör-rétegekhez igazítva
const PERMISSION = {
  "vehicle.create": "Járművet csak adminisztrátor vagy tulajdonos vehet fel.",
  "vehicle.update": "Ezt a járművet nem szerkesztheted – csak a hozzád rendelt járműveket módosíthatod.",
  "vehicle.delete": "Járművet csak adminisztrátor vagy tulajdonos törölhet.",
  "tire.create": "Ennek a járműnek az abroncsait nem módosíthatod.",
  "tire.update": "Ennek a járműnek az abroncsait nem módosíthatod.",
  "tire.mount": "Ennek a járműnek az abroncsait nem módosíthatod.",
  "tire.rotate": "Ennek a járműnek az abroncsait nem módosíthatod.",
  "tire.unmount": "Ennek a járműnek az abroncsait nem módosíthatod.",
  "tire.delete": "Abroncsot csak adminisztrátor vagy tulajdonos törölhet.",
  "warehouse.save": "A raktárkészletet csak a cégvezetés kezelheti.",
  "inspection.save": "Ehhez a járműhöz nem rögzíthetsz mérést – csak a hozzád rendelt járművekhez.",
  "odometer.save": "Ennek a járműnek a kilométeróra-állását nem módosíthatod.",
  "employee.invite": "Csak a sajátodnál alacsonyabb szerepkörű munkatársat vehetsz fel.",
  "employee.update": "Csak a sajátodnál alacsonyabb szerepkörű munkatársat módosíthatod.",
  "employee.delete": "Csak a sajátodnál alacsonyabb szerepkörű munkatársat törölhetsz.",
  "settings.update": "A cég beállításait csak a tulajdonos módosíthatja.",
  "report.schedule": "A jelentések ütemezését csak a tulajdonos módosíthatja.",
  "report.create": "Jelentést csak a cégvezetés készíthet.",
  "report.load": "A jelentésekhez csak a cégvezetés fér hozzá.",
  "report.email": "Ezt a jelentést nem küldheted el.",
  "compliance.load": "Ez a kimutatás csak a cégvezetés számára érhető el.",
};
const PERMISSION_DEFAULT = "Ehhez a művelethez nincs jogosultságod.";

// Ha semmi konkrétat nem tudunk, legalább azt mondjuk meg, MI nem sikerült
const ACTION_FAILED = {
  "auth.signIn": "Nem sikerült bejelentkezni.",
  "auth.signUp": "Nem sikerült a regisztráció.",
  "auth.resetPassword": "Nem sikerült elküldeni a jelszó-visszaállító e-mailt.",
  "auth.changePassword": "Nem sikerült módosítani a jelszót.",
  "auth.signOut": "Nem sikerült kijelentkezni.",
  "vehicle.create": "Nem sikerült felvenni a járművet.",
  "vehicle.update": "Nem sikerült menteni a jármű adatait.",
  "vehicle.delete": "Nem sikerült törölni a járművet.",
  "tire.create": "Nem sikerült menteni az abroncsot.",
  "tire.update": "Nem sikerült menteni a kerék adatait.",
  "tire.mount": "Nem sikerült felszerelni az abroncsot.",
  "tire.rotate": "Nem sikerült a kerékforgatás.",
  "tire.unmount": "Nem sikerült leszerelni az abroncsot.",
  "warehouse.save": "Nem sikerült menteni a raktári abroncsot.",
  "inspection.save": "Nem sikerült menteni a mérést.",
  "odometer.save": "Nem sikerült menteni a kilométeróra-állást.",
  "employee.invite": "Nem sikerült felvenni a munkatársat.",
  "employee.update": "Nem sikerült menteni a munkatárs adatait.",
  "employee.delete": "Nem sikerült törölni a munkatársat.",
  "profile.update": "Nem sikerült menteni a profilodat.",
  "settings.update": "Nem sikerült menteni a beállítást.",
  "report.load": "Nem sikerült betölteni a jelentéseket.",
  "report.create": "Nem sikerült elkészíteni a jelentést.",
  "report.email": "Nem sikerült elküldeni a jelentést e-mailben.",
  "report.schedule": "Nem sikerült menteni az ütemezést.",
  "compliance.load": "Nem sikerült betölteni a kimutatást.",
  "dashboard.load": "Nem sikerült betölteni az adatokat.",
  "driver.start": "Nem sikerült elindítani a bejelentést.",
};

// Egyedi kulcs megsértése (23505) – a megszorítás neve alapján
const UNIQUE = {
  tires_vehicle_id_position_key: "Erre a pozícióra már van felszerelt abroncs.",
  companies_tax_id_key: "Ezzel az adószámmal már regisztráltak céget.",
  unique_driver_vehicle: "Ez a munkatárs már hozzá van rendelve ehhez a járműhöz.",
  uniq_company_owner: "Egy cégnek csak egy tulajdonosa lehet.",
};
const UNIQUE_DEFAULT = "Ez az adat már szerepel a rendszerben.";

// Ellenőrző megszorítás (23514) – a megszorítás neve alapján
const CHECK = {
  vehicles_axle_count_check: "A tengelyek száma 1 és 5 között lehet.",
  vehicles_year_check: "Az évjárat 1950 és 2100 között lehet.",
  company_settings_reminder_days_chk: "A türelmi idő 1 és 30 nap között lehet.",
  report_schedules_cadence_check: "Érvénytelen ütemezés – napi, heti vagy havi lehet.",
  reports_cadence_check: "Érvénytelen ütemezés – napi, heti vagy havi lehet.",
};
const CHECK_DEFAULT = "Érvénytelen érték. Ellenőrizd a megadott adatokat.";

// Kötelező mező hiányzik (23502) – oszlopnév → magyar mezőnév
const FIELD_NAMES = {
  plate_number: "rendszám",
  official_name: "cégnév",
  tax_id: "adószám",
  email: "e-mail cím",
  full_name: "név",
  role: "szerepkör",
  position: "pozíció",
  company_id: "cég",
  vehicle_id: "jármű",
  profile_id: "munkatárs",
};

// Supabase Auth – kódok (újabb verziók) és szövegek (régebbiek) szerint
const AUTH = [
  { code: "invalid_credentials", re: /invalid login credentials/i,
    text: "Hibás e-mail cím vagy jelszó." },
  { code: "email_not_confirmed", re: /email not confirmed/i,
    text: "Az e-mail címed még nincs megerősítve. Nézd meg a postafiókodat." },
  { code: "user_already_exists", re: /already (been )?registered|user already exists|already exists/i,
    text: "Ezzel az e-mail címmel már van fiók." },
  { code: "weak_password", re: /password should be at least|password is too weak|weak password/i,
    text: "A jelszó túl gyenge – legalább 6 karakter legyen." },
  { code: "same_password", re: /new password should be different/i,
    text: "Az új jelszó nem egyezhet meg a régivel." },
  { code: "email_address_invalid", re: /unable to validate email|invalid format|email address .* is invalid/i,
    text: "Érvénytelen e-mail cím." },
  { code: "over_email_send_rate_limit", re: /rate limit|for security purposes|too many requests/i,
    text: "Túl sok próbálkozás. Várj egy kicsit, és próbáld újra." },
];

// ─────────────────────────────────────────────────────────────
// Felismerők
// ─────────────────────────────────────────────────────────────

const HUNGARIAN_CHARS = /[áéíóöőúüűÁÉÍÓÖŐÚÜŰ]/;

// Felismerhetően technikai, angol szöveg – ezt SOHA nem mutatjuk nyersen
const ENGLISH_TECHNICAL =
  /\b(violates|violation|constraint|relation|column|null value|duplicate key|syntax|invalid input|failed|error|denied|not found|unexpected|undefined|cannot|is not a function|timeout|non-2xx|status code|fetch|exception|permission|unauthorized|forbidden)\b/i;

const NETWORK_RE =
  /network request failed|failed to fetch|networkerror|fetch failed|AuthRetryableFetchError|timed? ?out|ECONNREFUSED|ENOTFOUND|ECONNRESET|Load failed/i;

const SESSION_RE =
  /jwt expired|invalid jwt|jwt malformed|auth session missing|refresh_token_not_found|invalid refresh token/i;

const RLS_RE = /row-level security|permission denied|insufficient privilege/i;

const constraintName = (msg) => (msg.match(/constraint "([^"]+)"/) || [])[1] ?? null;

// ─────────────────────────────────────────────────────────────
// A FORDÍTÓ
// ─────────────────────────────────────────────────────────────

/**
 * Egy tetszőleges hibából érthető, magyar üzenetet ad.
 *
 * @param {unknown} error   – Error, PostgrestError, AuthError, szöveg…
 * @param {string} [action] – a művelet kulcsa (pl. "vehicle.create"),
 *                             a pontosabb szöveghez
 * @returns {string}
 */
export function friendlyMessage(error, action) {
  const failed = (action && ACTION_FAILED[action]) || null;
  if (error == null) return failed ?? GENERIC_ERROR;

  const msg = String(typeof error === "string" ? error : error?.message ?? "").trim();
  const code = typeof error === "object" ? error?.code ?? error?.cause?.code : undefined;

  // 1) Az adatbázis SAJÁT üzenetei (RAISE EXCEPTION) – ezek már a
  //    felhasználónak íródtak, változatlanul továbbadjuk
  if (code === "P0001" && msg) return msg;

  // 2) Hálózat
  if (NETWORK_RE.test(msg)) return NETWORK_ERROR;

  // 3) Lejárt munkamenet
  if (code === "PGRST301" || code === "PGRST302" || SESSION_RE.test(msg)) return SESSION_ERROR;

  // 4) Jogosultság (RLS)
  if (code === "42501" || RLS_RE.test(msg)) {
    return (action && PERMISSION[action]) || PERMISSION_DEFAULT;
  }

  // 5) Egyedi kulcs
  if (code === "23505" || /duplicate key/i.test(msg)) {
    return UNIQUE[constraintName(msg)] ?? UNIQUE_DEFAULT;
  }

  // 6) Ellenőrző megszorítás – de a saját (magyar) trigger-üzeneteinket
  //    ugyanezzel a kóddal dobjuk, azokat továbbadjuk
  if (code === "23514" || /violates check constraint/i.test(msg)) {
    if (HUNGARIAN_CHARS.test(msg)) return msg;
    return CHECK[constraintName(msg)] ?? CHECK_DEFAULT;
  }

  // 7) Hiányzó kötelező mező
  if (code === "23502" || /violates not-null constraint/i.test(msg)) {
    const col = (msg.match(/column "([^"]+)"/) || [])[1];
    const field = col && FIELD_NAMES[col];
    return field
      ? `Hiányzó kötelező adat: ${field}.`
      : "Hiányzik egy kötelező adat. Tölts ki minden kötelező mezőt.";
  }

  // 8) Idegen kulcs – más adat hivatkozik rá / nem létező elemre hivatkozik
  if (code === "23503") {
    return /still referenced|is still referenced/i.test(msg)
      ? "Nem törölhető, mert más adatok még kapcsolódnak hozzá."
      : "A hivatkozott elem nem létezik (lehet, hogy közben törölték).";
  }

  // 9) Formátum / tartomány
  if (code === "22P02") return "Érvénytelen formátumú adat. Ellenőrizd a megadott értékeket.";
  if (code === "22003") return "A megadott szám túl nagy.";
  if (code === "22001") return "A megadott szöveg túl hosszú.";

  // 10) Nincs ilyen sor (.single() üres eredménnyel)
  if (code === "PGRST116") return "A keresett adat nem található (lehet, hogy közben törölték).";

  // 11) Bejelentkezés / regisztráció
  for (const a of AUTH) {
    if ((code && code === a.code) || a.re.test(msg)) return a.text;
  }

  // 12) Saját, már érthető hibaszövegünk → változatlanul
  if (msg && (HUNGARIAN_CHARS.test(msg) || !ENGLISH_TECHNICAL.test(msg))) return msg;

  // 13) Felismerhetetlen technikai hiba → legalább azt mondjuk meg, mi nem sikerült
  return failed ? `${failed} Kérjük, próbáld újra.` : GENERIC_ERROR;
}

// ─────────────────────────────────────────────────────────────
// Edge Function hibák kibontása
//
// A supabase-js a functions.invoke hibájánál csak annyit ad, hogy
// "Edge Function returned a non-2xx status code" – a függvény MAGYAR
// hibaüzenete a válasz törzsében van. Ez kiveszi onnan.
// ─────────────────────────────────────────────────────────────
export async function edgeFunctionError(error, fallback) {
  try {
    const body = await error?.context?.json?.();
    if (body?.error) return new Error(body.error);
  } catch {
    // a törzs nem JSON – marad az eredeti
  }
  return error instanceof Error ? error : new Error(error?.message || fallback || GENERIC_ERROR);
}
