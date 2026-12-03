import { edgeFunctionError, isClientError } from "../lib/errorMessages";
import { supabase } from "../lib/supabase";
import { log } from "../lib/logger";
import { appLanguage } from "../lib/appLanguage";

export const inviteEmployee = async (employeeData) => {
  try {
    // lang: a meghívó levél a meghívó app-nyelvén megy (FIX-67)
    const { data, error } = await supabase.functions.invoke("invite-employee", {
      body: { ...employeeData, lang: appLanguage() },
    });

    if (error) {
      // A függvény MAGYAR hibaüzenete (pl. "Ezzel az e-mail címmel már van
      // fiók.") a válasz törzsében van – a supabase-js csak annyit adna, hogy
      // "Edge Function returned a non-2xx status code".
      throw await edgeFunctionError(error, "Hiba történt a meghívás során.");
    }

    return data;
  } catch (error) {
    // Foglalt e-mail, hiányzó mező stb. → csak breadcrumb, nem Sentry-esemény
    if (isClientError(error)) log.warn("Invite elutasítva", error);
    else log.error("Invite API Error", error);
    throw error;
  }
};

export const getEmployees = async () => {
  try {
    // 1. Aktuális bejelentkezett felhasználó lekérése
    const {
      data: { user },
      error: authError,
    } = await supabase.auth.getUser();

    if (authError || !user) throw new Error("Nem vagy bejelentkezve!");

    // 2. A bejelentkezett admin/owner company_id-jának lekérése
    const { data: profile, error: profileError } = await supabase
      .from("profiles")
      .select("company_id")
      .eq("id", user.id)
      .single();

    if (profileError || !profile) {
      log.error("Profil lekérdezési hiba", profileError);
      throw new Error("Nem sikerült lekérni a profiladatokat.");
    }

    if (!profile.company_id) {
      throw new Error("Nincs cég rendelve ehhez a fiókhoz!");
    }

    // 3. Az összes alkalmazott + a hozzárendelt jármű (Many-to-Many a
    //    driver_vehicles kapcsolótáblán keresztül: rendszám + típus).
    const { data: employees, error: employeesError } = await supabase
      .from("profiles")
      .select(
        "*, driver_vehicles(vehicle_id, vehicles(id, plate_number, type, model))"
      )
      .eq("company_id", profile.company_id)
      .order("full_name", { ascending: true });

    if (employeesError) throw employeesError;

    // Visszaadjuk a listát
    return employees;
  } catch (error) {
    log.error("getEmployees Error", error);
    throw error;
  }
};

export const updateEmployee = async (id, updateData) => {
  if (!id) throw new Error("Hiányzó alkalmazott azonosító!");

  // Bejelentkezett user cégének és szerepkörének ellenőrzése
  const {
    data: { user },
    error: authError,
  } = await supabase.auth.getUser();
  if (authError || !user) throw new Error("Nem vagy bejelentkezve!");

  const { data: profile, error: profileError } = await supabase
    .from("profiles")
    .select("company_id, role")
    .eq("id", user.id)
    .single();
  if (profileError || !profile) throw new Error("Profil nem található!");
  if (!["owner", "admin", "manager"].includes(profile.role))
    throw new Error("Nincs jogosultságod ezt a műveletet végezni!");

  // Ellenőrizzük, hogy a módosítandó alkalmazott a saját cégünkhöz tartozik-e
  const { data: targetProfile, error: targetError } = await supabase
    .from("profiles")
    .select("id")
    .eq("id", id)
    .eq("company_id", profile.company_id)
    .single();
  if (targetError || !targetProfile)
    throw new Error("Az alkalmazott nem található, vagy nincs jogosultságod módosítani!");

  const { data, error } = await supabase
    .from("profiles")
    .update(updateData)
    .eq("id", id)
    .select();

  if (error) {
    log.error("Supabase Update Hiba", error);
    throw error;
  }
  return data;
};

// =============================================================
// ALKALMAZOTT INAKTIVÁLÁSA / ÚJRAAKTIVÁLÁSA (FIX-49)
// Törlés helyett (user döntése 2026-11-26). A manage-employee Edge Function
// (service role) végzi: belépés tiltása / feloldása, status, és inaktiváláskor
// a jármű-hozzárendelések és a push tokenek törlése. A mérések megmaradnak.
// A jogosultságot (csak nálad alacsonyabb rangú, saját cégbeli munkatárs)
// a függvény ellenőrzi.
// =============================================================
export const setEmployeeActive = async (id, active) => {
  if (!id) throw new Error("Hiányzó alkalmazott azonosító!");
  try {
    const { data, error } = await supabase.functions.invoke("manage-employee", {
      body: { action: active ? "reactivate" : "deactivate", profileId: id },
    });
    if (error) throw await edgeFunctionError(error, "Nem sikerült módosítani a munkatárs státuszát.");
    return data; // { status }
  } catch (error) {
    if (isClientError(error)) log.warn("Státuszváltás elutasítva", error);
    else log.error("setEmployeeActive Error", error);
    throw error;
  }
};

// =============================================================
// JÁRMŰ HOZZÁRENDELÉSE egy (már létező) dolgozóhoz – a meghívó ablakból
// (FIX-47). Az RLS (dv_insert_scope) engedi: saját kezelésű jármű, saját
// cégbeli, aktív, nálad alacsonyabb rangú dolgozó. Duplikátum esetén csendben kész.
// =============================================================
export const assignVehicleToEmployee = async (profileId, vehicleId) => {
  if (!profileId || !vehicleId) return;
  const { error } = await supabase
    .from("driver_vehicles")
    .insert({ profile_id: profileId, vehicle_id: vehicleId });
  if (error && error.code !== "23505") {
    log.error("Jármű-hozzárendelés hiba", error);
    throw error;
  }
};
