// =============================================================
// Új mérés (Tire Inspection Workflow) adat-rétege.
//
// FONTOS – "vak" bevitel: a getMountedPositions KIZÁRÓLAG a felszerelt
// gumik POZÍCIÓIT adja vissza (rendszám/érték nélkül), így a mérési
// varázsló sosem tudja megjeleníteni a korábbi nyomás/profil értékeket.
//
// A mentést a save_inspection SECURITY DEFINER RPC végzi egy tranzakcióban
// (odométer + tires frissítés + inspections napló), szerveroldali
// jogosultság- és irreális-adat védelemmel.
// =============================================================

import { supabase } from "../lib/supabase";

// A jármű aktuális kilométeróra-állásának frissítése.
// A vehicles.current_km UPDATE a háttérben aktiválja a Delta-elosztó
// triggert (a megtett km-t a felszerelt gumik futásteljesítményéhez adja).
// RLS: csak a cégvezetés (owner/admin/manager) frissítheti a saját cége
// járművét – a mérés-varázsló belépési pontja a jármű adatlapjáról.
export async function setVehicleOdometer(vehicleId, km) {
  const value = parseInt(String(km).trim(), 10);
  if (!Number.isFinite(value)) {
    throw new Error("Érvénytelen kilométeróra-állás.");
  }
  const { error } = await supabase
    .from("vehicles")
    .update({ current_km: value })
    .eq("id", vehicleId);
  if (error) throw new Error(error.message || "A kilométeróra mentése sikertelen.");
  return value;
}

// A jármű felszerelt gumijainak pozíciói (CSAK pozíció – vak bevitel).
export async function getMountedPositions(vehicleId) {
  if (!vehicleId) return [];
  const { data, error } = await supabase
    .from("tires")
    .select("position")
    .eq("vehicle_id", vehicleId)
    .eq("status", "mounted")
    .not("position", "is", null);
  if (error) throw error;
  // Set-be gyűjtjük az egyediség kedvéért; az értékeket SZÁNDÉKOSAN nem hozzuk.
  return [...new Set((data ?? []).map((r) => r.position))];
}

// A teljes mérés mentése. measurements: [{ position, bar, mm }]
export async function saveInspection(vehicleId, odometer, measurements) {
  const odo = parseInt(odometer, 10);
  if (!Number.isFinite(odo)) {
    throw new Error("Érvénytelen kilométeróra-állás.");
  }

  // Csak azok a sorok, ahol legalább az egyik mérés ki van töltve
  const payload = (measurements ?? [])
    .map((m) => ({
      position: m.position,
      bar: m.bar != null ? String(m.bar).replace(",", ".").trim() : "",
      mm: m.mm != null ? String(m.mm).replace(",", ".").trim() : "",
    }))
    .filter((m) => m.bar !== "" || m.mm !== "");

  const { data, error } = await supabase.rpc("save_inspection", {
    p_vehicle_id: vehicleId,
    p_odometer: odo,
    p_measurements: payload,
  });
  if (error) throw new Error(error.message || "A mérés mentése sikertelen.");
  return data; // { saved, odometer }
}
