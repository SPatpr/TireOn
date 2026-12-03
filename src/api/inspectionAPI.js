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

import { isNetworkError } from "../lib/errorMessages";
import { supabase } from "../lib/supabase";
import { cachePositions, getCachedPositions } from "../lib/vehicleCache";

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
// Internet nélkül a készüléken lévő másolat (ha van), hogy a mérés elindítható legyen.
export async function getMountedPositions(vehicleId) {
  if (!vehicleId) return [];
  const { data, error } = await supabase
    .from("tires")
    .select("position")
    .eq("vehicle_id", vehicleId)
    .eq("status", "mounted")
    .not("position", "is", null);
  if (error) {
    const cached = isNetworkError(error) ? await getCachedPositions(vehicleId) : null;
    if (cached?.length) return cached;
    throw error;
  }
  // Set-be gyűjtjük az egyediség kedvéért; az értékeket SZÁNDÉKOSAN nem hozzuk.
  const positions = [...new Set((data ?? []).map((r) => r.position))];
  await cachePositions(vehicleId, positions);
  return positions;
}

// A teljes mérés mentése. measurements: [{ position, bar, mm }]
// clientId: a mérés egyedi azonosítója – ugyanazzal újraküldve a szerver nem
// rögzíti kétszer (FIX-88); measuredAt: a telefonon rögzítés ideje (ISO).
export async function saveInspection(vehicleId, odometer, measurements, { clientId, measuredAt } = {}) {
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

  const base = { p_vehicle_id: vehicleId, p_odometer: odo, p_measurements: payload };
  let { data, error } = await supabase.rpc("save_inspection", {
    ...base,
    p_client_id: clientId ?? null,
    p_measured_at: measuredAt ?? null,
  });
  // A szerver még a régi (3 paraméteres) függvényt ismeri → a régi hívás
  // (átmeneti, amíg a 20261128_inspection_idempotency migráció nincs élesben)
  if (error?.code === "PGRST202") {
    ({ data, error } = await supabase.rpc("save_inspection", base));
  }
  if (error) {
    // A kód megőrzése: az offline sor ebből tudja, végleges-e az elutasítás
    throw Object.assign(new Error(error.message || "A mérés mentése sikertelen."), {
      code: error.code,
    });
  }
  return data; // { saved, odometer, session_id, duplicate? }
}
