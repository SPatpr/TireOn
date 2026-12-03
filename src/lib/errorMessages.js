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

import i18next from "i18next";

// A szövegek a pillanatnyi nyelven (magyar alapértelmezés, angol: FIX-67).
// Az adatbázis SAJÁT üzenetei (RAISE EXCEPTION) szerveroldaliak – magyarok maradnak.
const TEXT = {
  hu: {
    generic: "Váratlan hiba történt. Kérjük, próbáld újra.",
    network: "Nincs internetkapcsolat, vagy a szerver nem érhető el. Ellenőrizd a hálózatot, és próbáld újra.",
    session: "A munkameneted lejárt. Kérjük, jelentkezz be újra.",
    // Jogosultsági hiba (RLS) – a szerepkör-rétegekhez igazítva
    permission: {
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
      "employee.status": "Csak a sajátodnál alacsonyabb szerepkörű munkatárs státuszát módosíthatod.",
      "settings.update": "A cég beállításait csak a tulajdonos módosíthatja.",
      "report.schedule": "A jelentések ütemezését csak a tulajdonos módosíthatja.",
      "report.create": "Jelentést csak a cégvezetés készíthet.",
      "report.load": "A jelentésekhez csak a cégvezetés fér hozzá.",
      "report.email": "Ezt a jelentést nem küldheted el.",
      "compliance.load": "Ez a kimutatás csak a cégvezetés számára érhető el.",
    },
    permissionDefault: "Ehhez a művelethez nincs jogosultságod.",
    // Ha semmi konkrétat nem tudunk, legalább azt mondjuk meg, MI nem sikerült
    failed: {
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
      "tire.scan": "A gyári szám automatikus beolvasása most nem érhető el – add meg kézzel.",
      "warehouse.save": "Nem sikerült menteni a raktári abroncsot.",
      "inspection.save": "Nem sikerült menteni a mérést.",
      "odometer.save": "Nem sikerült menteni a kilométeróra-állást.",
      "employee.invite": "Nem sikerült felvenni a munkatársat.",
      "employee.update": "Nem sikerült menteni a munkatárs adatait.",
      "employee.delete": "Nem sikerült törölni a munkatársat.",
      "employee.status": "Nem sikerült módosítani a munkatárs státuszát.",
      "profile.update": "Nem sikerült menteni a profilodat.",
      "settings.update": "Nem sikerült menteni a beállítást.",
      "report.load": "Nem sikerült betölteni a jelentéseket.",
      "report.create": "Nem sikerült elkészíteni a jelentést.",
      "report.email": "Nem sikerült elküldeni a jelentést e-mailben.",
      "report.schedule": "Nem sikerült menteni az ütemezést.",
      "compliance.load": "Nem sikerült betölteni a kimutatást.",
      "dashboard.load": "Nem sikerült betölteni az adatokat.",
      "driver.start": "Nem sikerült elindítani a bejelentést.",
    },
    tryAgain: "Kérjük, próbáld újra.",
    // Egyedi kulcs megsértése (23505) – a megszorítás neve alapján
    unique: {
      tires_vehicle_id_position_key: "Erre a pozícióra már van felszerelt abroncs.",
      companies_tax_id_key: "Ezzel az adószámmal már regisztráltak céget.",
      unique_driver_vehicle: "Ez a munkatárs már hozzá van rendelve ehhez a járműhöz.",
      uniq_company_owner: "Egy cégnek csak egy tulajdonosa lehet.",
      vehicles_company_plate_uniq: "Ezzel a rendszámmal már van jármű a cégednél.",
      tires_company_serial_uniq: "Ezzel a sorozatszámmal már van abroncs a cégednél.",
    },
    uniqueDefault: "Ez az adat már szerepel a rendszerben.",
    // Ellenőrző megszorítás (23514) – a megszorítás neve alapján
    check: {
      vehicles_axle_count_check: "A tengelyek száma 1 és 5 között lehet.",
      vehicles_year_check: "Az évjárat 1950 és 2100 között lehet.",
      company_settings_reminder_days_chk: "A türelmi idő 1 és 30 nap között lehet.",
      report_schedules_cadence_check: "Érvénytelen ütemezés – napi, heti vagy havi lehet.",
      reports_cadence_check: "Érvénytelen ütemezés – napi, heti vagy havi lehet.",
    },
    checkDefault: "Érvénytelen érték. Ellenőrizd a megadott adatokat.",
    // Kötelező mező hiányzik (23502) – oszlopnév → mezőnév
    fields: {
      plate_number: "rendszám", official_name: "cégnév", tax_id: "adószám", email: "e-mail cím",
      full_name: "név", role: "szerepkör", position: "pozíció", company_id: "cég",
      vehicle_id: "jármű", profile_id: "munkatárs",
    },
    missingField: (field) => `Hiányzó kötelező adat: ${field}.`,
    missingFieldGeneric: "Hiányzik egy kötelező adat. Tölts ki minden kötelező mezőt.",
    fkReferenced: "Nem törölhető, mert más adatok még kapcsolódnak hozzá.",
    fkMissing: "A hivatkozott elem nem létezik (lehet, hogy közben törölték).",
    badFormat: "Érvénytelen formátumú adat. Ellenőrizd a megadott értékeket.",
    numberTooBig: "A megadott szám túl nagy.",
    textTooLong: "A megadott szöveg túl hosszú.",
    notFound: "A keresett adat nem található (lehet, hogy közben törölték).",
    auth: {
      invalid_credentials: "Hibás e-mail cím vagy jelszó.",
      user_banned: "A fiókod inaktív. Keresd a céged vezetőjét.",
      email_not_confirmed: "Az e-mail címed még nincs megerősítve. Nézd meg a postafiókodat.",
      user_already_exists: "Ezzel az e-mail címmel már van fiók.",
      weak_password: "A jelszó túl gyenge – legalább 6 karakter legyen.",
      same_password: "Az új jelszó nem egyezhet meg a régivel.",
      email_address_invalid: "Érvénytelen e-mail cím.",
      over_email_send_rate_limit: "Túl sok próbálkozás. Várj egy kicsit, és próbáld újra.",
    },
  },
  en: {
    generic: "An unexpected error occurred. Please try again.",
    network: "No internet connection, or the server is unreachable. Check your network and try again.",
    session: "Your session has expired. Please sign in again.",
    permission: {
      "vehicle.create": "Only an administrator or the owner can add vehicles.",
      "vehicle.update": "You can't edit this vehicle – you can only modify vehicles assigned to you.",
      "vehicle.delete": "Only an administrator or the owner can delete vehicles.",
      "tire.create": "You can't modify this vehicle's tires.",
      "tire.update": "You can't modify this vehicle's tires.",
      "tire.mount": "You can't modify this vehicle's tires.",
      "tire.rotate": "You can't modify this vehicle's tires.",
      "tire.unmount": "You can't modify this vehicle's tires.",
      "tire.delete": "Only an administrator or the owner can delete tires.",
      "warehouse.save": "Only management can manage the warehouse.",
      "inspection.save": "You can't record an inspection for this vehicle – only for vehicles assigned to you.",
      "odometer.save": "You can't change this vehicle's odometer reading.",
      "employee.invite": "You can only add colleagues with a lower role than yours.",
      "employee.update": "You can only modify colleagues with a lower role than yours.",
      "employee.delete": "You can only delete colleagues with a lower role than yours.",
      "employee.status": "You can only change the status of colleagues with a lower role than yours.",
      "settings.update": "Only the owner can change the company settings.",
      "report.schedule": "Only the owner can change report schedules.",
      "report.create": "Only management can create reports.",
      "report.load": "Only management can access reports.",
      "report.email": "You can't send this report.",
      "compliance.load": "This overview is only available to management.",
    },
    permissionDefault: "You don't have permission for this action.",
    failed: {
      "auth.signIn": "Sign-in failed.",
      "auth.signUp": "Registration failed.",
      "auth.resetPassword": "Could not send the password reset e-mail.",
      "auth.changePassword": "Could not change the password.",
      "auth.signOut": "Sign-out failed.",
      "vehicle.create": "Could not add the vehicle.",
      "vehicle.update": "Could not save the vehicle details.",
      "vehicle.delete": "Could not delete the vehicle.",
      "tire.create": "Could not save the tire.",
      "tire.update": "Could not save the wheel details.",
      "tire.mount": "Could not mount the tire.",
      "tire.rotate": "Wheel rotation failed.",
      "tire.unmount": "Could not unmount the tire.",
      "tire.scan": "Automatic serial number scanning is not available right now – enter it manually.",
      "warehouse.save": "Could not save the warehouse tire.",
      "inspection.save": "Could not save the inspection.",
      "odometer.save": "Could not save the odometer reading.",
      "employee.invite": "Could not add the colleague.",
      "employee.update": "Could not save the colleague's details.",
      "employee.delete": "Could not delete the colleague.",
      "employee.status": "Could not change the colleague's status.",
      "profile.update": "Could not save your profile.",
      "settings.update": "Could not save the setting.",
      "report.load": "Could not load the reports.",
      "report.create": "Could not create the report.",
      "report.email": "Could not send the report by e-mail.",
      "report.schedule": "Could not save the schedule.",
      "compliance.load": "Could not load the overview.",
      "dashboard.load": "Could not load the data.",
      "driver.start": "Could not start the report.",
    },
    tryAgain: "Please try again.",
    unique: {
      tires_vehicle_id_position_key: "A tire is already mounted in this position.",
      companies_tax_id_key: "A company with this tax number is already registered.",
      unique_driver_vehicle: "This colleague is already assigned to this vehicle.",
      uniq_company_owner: "A company can only have one owner.",
      vehicles_company_plate_uniq: "Your company already has a vehicle with this plate number.",
      tires_company_serial_uniq: "Your company already has a tire with this serial number.",
    },
    uniqueDefault: "This data already exists in the system.",
    check: {
      vehicles_axle_count_check: "The number of axles must be between 1 and 5.",
      vehicles_year_check: "The year must be between 1950 and 2100.",
      company_settings_reminder_days_chk: "The grace period must be between 1 and 30 days.",
      report_schedules_cadence_check: "Invalid schedule – it can be daily, weekly or monthly.",
      reports_cadence_check: "Invalid schedule – it can be daily, weekly or monthly.",
    },
    checkDefault: "Invalid value. Check the data you entered.",
    fields: {
      plate_number: "plate number", official_name: "company name", tax_id: "tax number", email: "e-mail address",
      full_name: "name", role: "role", position: "position", company_id: "company",
      vehicle_id: "vehicle", profile_id: "colleague",
    },
    missingField: (field) => `Missing required data: ${field}.`,
    missingFieldGeneric: "Some required data is missing. Fill in all required fields.",
    fkReferenced: "Can't be deleted because other data still depends on it.",
    fkMissing: "The referenced item doesn't exist (it may have been deleted).",
    badFormat: "Invalid data format. Check the values you entered.",
    numberTooBig: "The number is too large.",
    textTooLong: "The text is too long.",
    notFound: "The requested data was not found (it may have been deleted).",
    auth: {
      invalid_credentials: "Wrong e-mail address or password.",
      user_banned: "Your account is inactive. Contact your company's manager.",
      email_not_confirmed: "Your e-mail address is not confirmed yet. Check your inbox.",
      user_already_exists: "An account with this e-mail address already exists.",
      weak_password: "The password is too weak – use at least 6 characters.",
      same_password: "The new password must be different from the old one.",
      email_address_invalid: "Invalid e-mail address.",
      over_email_send_rate_limit: "Too many attempts. Wait a little and try again.",
    },
  },
};

const lang = () => (String(i18next.language || "hu").slice(0, 2) === "en" ? TEXT.en : TEXT.hu);

// Visszafelé kompatibilis export (tesztek, edgeFunctionError tartalék): magyar
export const GENERIC_ERROR = TEXT.hu.generic;

// Supabase Auth – kódok (újabb verziók) és szövegek (régebbiek) szerint;
// a megjelenő szöveg a nyelv auth-táblájából jön a kód alapján
const AUTH = [
  { code: "invalid_credentials", re: /invalid login credentials/i },
  { code: "user_banned", re: /user is banned/i },
  { code: "email_not_confirmed", re: /email not confirmed/i },
  { code: "user_already_exists", re: /already (been )?registered|user already exists|already exists/i },
  { code: "weak_password", re: /password should be at least|password is too weak|weak password/i },
  { code: "same_password", re: /new password should be different/i },
  { code: "email_address_invalid", re: /unable to validate email|invalid format|email address .* is invalid/i },
  { code: "over_email_send_rate_limit", re: /rate limit|for security purposes|too many requests/i },
];

// ─────────────────────────────────────────────────────────────
// Felismerők
// ─────────────────────────────────────────────────────────────

const HUNGARIAN_CHARS = /[áéíóöőúüűÁÉÍÓÖŐÚÜŰ]/;

// Felismerhetően technikai, angol szöveg – ezt SOHA nem mutatjuk nyersen
const ENGLISH_TECHNICAL =
  /\b(violates|violation|constraint|relation|column|null value|duplicate key|syntax|invalid input|failed|error|denied|not found|unexpected|undefined|cannot|is not a function|timeout|non-2xx|status code|fetch|exception|permission|unauthorized|forbidden)\b/i;

const NETWORK_RE =
  /network request failed|failed to fetch|networkerror|fetch failed|AuthRetryableFetchError|timed? ?out|ECONNREFUSED|ENOTFOUND|ECONNRESET|Load failed|(internet|network) connection|connection (was )?lost|could not connect|network is unreachable|unable to resolve host|hostname could not be found/i;

// Hálózati hiba-e (nincs net / nem elérhető a szerver)? Ilyenkor jöhet az offline tartalék.
export const isNetworkError = (error) =>
  NETWORK_RE.test(`${error?.name ?? ""} ${error?.message ?? error ?? ""}`);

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
  const L = lang();
  const failed = (action && L.failed[action]) || null;
  if (error == null) return failed ?? L.generic;

  const msg = String(typeof error === "string" ? error : error?.message ?? "").trim();
  const code = typeof error === "object" ? error?.code ?? error?.cause?.code : undefined;

  // 1) Az adatbázis SAJÁT üzenetei (RAISE EXCEPTION) – ezek már a
  //    felhasználónak íródtak, változatlanul továbbadjuk
  if (code === "P0001" && msg) return msg;

  // 2) Hálózat
  if (NETWORK_RE.test(msg)) return L.network;

  // 3) Lejárt munkamenet
  if (code === "PGRST301" || code === "PGRST302" || SESSION_RE.test(msg)) return L.session;

  // 3b) Gyári szám beolvasása (FIX-38): a külső OCR-szolgáltató hibája (angol
  //     szöveg, számlázási link, projekt-azonosító) nem a felhasználónak szól –
  //     egységes magyar üzenet, a részletek a naplóban (scanTireSerial)
  if (action === "tire.scan") return failed;

  // 4) Jogosultság (RLS)
  if (code === "42501" || RLS_RE.test(msg)) {
    return (action && L.permission[action]) || L.permissionDefault;
  }

  // 5) Egyedi kulcs
  if (code === "23505" || /duplicate key/i.test(msg)) {
    return L.unique[constraintName(msg)] ?? L.uniqueDefault;
  }

  // 6) Ellenőrző megszorítás – de a saját (magyar) trigger-üzeneteinket
  //    ugyanezzel a kóddal dobjuk, azokat továbbadjuk
  if (code === "23514" || /violates check constraint/i.test(msg)) {
    if (HUNGARIAN_CHARS.test(msg)) return msg;
    return L.check[constraintName(msg)] ?? L.checkDefault;
  }

  // 7) Hiányzó kötelező mező
  if (code === "23502" || /violates not-null constraint/i.test(msg)) {
    const col = (msg.match(/column "([^"]+)"/) || [])[1];
    const field = col && L.fields[col];
    return field ? L.missingField(field) : L.missingFieldGeneric;
  }

  // 8) Idegen kulcs – más adat hivatkozik rá / nem létező elemre hivatkozik
  if (code === "23503") {
    return /still referenced|is still referenced/i.test(msg)
      ? L.fkReferenced
      : L.fkMissing;
  }

  // 9) Formátum / tartomány
  if (code === "22P02") return L.badFormat;
  if (code === "22003") return L.numberTooBig;
  if (code === "22001") return L.textTooLong;

  // 10) Nincs ilyen sor (.single() üres eredménnyel)
  if (code === "PGRST116") return L.notFound;

  // 11) Bejelentkezés / regisztráció
  for (const a of AUTH) {
    if ((code && code === a.code) || a.re.test(msg)) return L.auth[a.code];
  }

  // 12) Saját, már érthető hibaszövegünk → változatlanul
  if (msg && (HUNGARIAN_CHARS.test(msg) || !ENGLISH_TECHNICAL.test(msg))) return msg;

  // 13) Felismerhetetlen technikai hiba → legalább azt mondjuk meg, mi nem sikerült
  return failed ? `${failed} ${L.tryAgain}` : L.generic;
}

// ─────────────────────────────────────────────────────────────
// Edge Function hibák kibontása
//
// A supabase-js a functions.invoke hibájánál csak annyit ad, hogy
// "Edge Function returned a non-2xx status code" – a függvény MAGYAR
// hibaüzenete a válasz törzsében van. Ez kiveszi onnan.
// ─────────────────────────────────────────────────────────────
export async function edgeFunctionError(error, fallback) {
  // HTTP státusz megőrzése: 4xx = várható felhasználói hiba, 5xx = valódi hiba
  const status = error?.context?.status;
  try {
    const body = await error?.context?.json?.();
    if (body?.error) {
      const e = new Error(body.error);
      e.status = status;
      if (body.code) e.code = body.code;
      return e;
    }
  } catch {
    // a törzs nem JSON – marad az eredeti
  }
  const e = error instanceof Error ? error : new Error(error?.message || fallback || GENERIC_ERROR);
  if (status && e.status == null) e.status = status;
  return e;
}

// 4xx → a felhasználó javíthatja (pl. foglalt e-mail), nem kell Sentry-esemény
export const isClientError = (error) => error?.status >= 400 && error?.status < 500;
