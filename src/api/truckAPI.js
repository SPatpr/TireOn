import { supabase } from "../lib/supabase";
import { log } from "../lib/logger";

/**
 * Új jármű létrehozása a bejelentkezett felhasználó cégéhez
 */
export const createVehicle = async (vehicleData) => {
  try {
    // 1. Lekérjük a bejelentkezett felhasználót
    const {
      data: { user },
      error: authError,
    } = await supabase.auth.getUser();
    if (authError || !user) throw new Error("Nem vagy bejelentkezve!");

    // 2. Megkeressük a felhasználó profilját, hogy megkapjuk a company_id-t
    const { data: profile, error: profileError } = await supabase
      .from("profiles")
      .select("company_id")
      .eq("id", user.id)
      .single();

    if (profileError || !profile) {
      log.error("Supabase lekérdezési hiba", profileError);
      throw profileError;
    }
    if (!profile.company_id)
      throw new Error("Nincs cég rendelve ehhez a fiókhoz!");

    // 3. Mentés a vehicles táblába
    const { data, error } = await supabase
      .from("vehicles")
      .insert([
        {
          ...vehicleData, // Itt jön a plate_number, vin_number, brand, stb.
          company_id: profile.company_id, // Ezt mi adjuk hozzá biztonsági okokból
          status: vehicleData.status || "active", // Alapértelmezett státusz
          current_km: vehicleData.current_km || 0,
        },
      ])
      .select()
      .single();

    // Rendszám-ütközés (vehicles_company_plate_uniq, cégen belül, FIX-60):
    // a kód és a megszorítás neve megmarad, a magyar szöveget a
    // friendlyMessage adja a megjelenítésnél.
    if (error) throw error;

    return data; // Visszaadjuk az elmentett járművet
  } catch (error) {
    log.error("createVehicle Error", error);
    throw error;
  }
};

export const getVehicles = async () => {
  try {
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

    if (profileError || !profile) throw profileError;

    const isDriver = profile.role === "driver";

    // Sofőrnél INNER join → a Supabase a SZÜLŐ járműveket is szűri
    // (nem kell az egész cég flottáját lekérni + JS-ben szűrni).
    let query = supabase
      .from("vehicles")
      .select(
        isDriver
          ? "*, driver_vehicles!inner(profile_id)"
          : "*, driver_vehicles(profile_id)",
      )
      .eq("company_id", profile.company_id);

    if (isDriver) {
      query = query.eq("driver_vehicles.profile_id", user.id);
    }

    const { data, error: vehiclesError } = await query.order("created_at", {
      ascending: false,
    });

    if (vehiclesError) throw vehiclesError;
    return data ?? [];
  } catch (error) {
    log.error("getVehicles Error", error);
    throw error;
  }
};

export const updateVehicle = async (vehicleId, updateData) => {
  try {
    // 0. LÉPÉS: Bejelentkezett user cégének és szerepkörének ellenőrzése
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

    // Ellenőrizzük, hogy a jármű valóban a saját cégünkhöz tartozik-e
    const { data: ownedVehicle, error: ownerError } = await supabase
      .from("vehicles")
      .select("id")
      .eq("id", vehicleId)
      .eq("company_id", profile.company_id)
      .single();
    if (ownerError || !ownedVehicle)
      throw new Error("A jármű nem található, vagy nincs jogosultságod módosítani!");

    // 1. LÉPÉS: Frissítjük a jármű státuszát a 'vehicles' táblában
    const { error: vehicleError } = await supabase
      .from("vehicles")
      .update({ status: updateData.status })
      .eq("id", vehicleId);

    if (vehicleError) throw vehicleError;

    // 2. LÉPÉS: Sofőr-hozzárendelések ATOMIKUS cseréje (set_vehicle_drivers RPC).
    // Korábban delete → insert két lépésben ment: ha az insert elhasalt,
    // MINDEN hozzárendelés elveszett. Az RPC egy tranzakcióban végzi,
    // SECURITY INVOKER-rel, így az RLS (cég + szerepkör) érvényben marad.
    const { error: driversError } = await supabase.rpc("set_vehicle_drivers", {
      p_vehicle_id: vehicleId,
      p_driver_ids: updateData.driverIds ?? [],
    });

    if (driversError) throw driversError;

    return { success: true };
  } catch (error) {
    log.error("updateVehicle Error", error);
    throw error;
  }
};

// =============================================================
// JÁRMŰ TÖRLÉSE
// A vehicles sor törlése (FIX-62). Az adatbázis gondoskodik a többiről:
//   • a felszerelt abroncsok raktárba kerülnek (trg_unmount_tires_before_vehicle_delete),
//   • a mérések és az abroncs-előzmények megmaradnak (vehicle_id → NULL),
//   • a sofőr-hozzárendelések törlődnek.
// =============================================================
export const deleteVehicle = async (vehicleId) => {
  try {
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
      throw new Error("Nincs jogosultságod járművet törölni!");

    const { error } = await supabase
      .from("vehicles")
      .delete()
      .eq("id", vehicleId)
      .eq("company_id", profile.company_id);

    if (error) throw error;
    return { success: true };
  } catch (error) {
    log.error("deleteVehicle Error", error);
    throw error;
  }
};
