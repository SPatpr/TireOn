// =============================================================
// Jármű-statisztika – Supabase RPC-k
//
// get_vehicle_stats / get_vehicle_events: SECURITY DEFINER, az elején
// can_view_vehicle_stats() ellenőrzéssel (migráció: 20261117_vehicle_stats).
// Jogosultság hiányában a szerver 42501-es hibakóddal áll le – ezt
// StatsAccessError-ként adjuk tovább, hogy a képernyő toastot + vissza-
// navigálást tudjon csinálni (és ne általános hibát mutasson).
// =============================================================

import { supabase } from "../lib/supabase";

export class StatsAccessError extends Error {
  constructor(message = "Nincs jogosultságod a statisztika megtekintéséhez.") {
    super(message);
    this.name = "StatsAccessError";
  }
}

const rethrow = (error, fallback) => {
  if (error?.code === "42501") throw new StatsAccessError(error.message);
  throw new Error(error?.message || fallback);
};

// since: Date | null (null = teljes időszak)
export async function getVehicleStats(vehicleId, since = null) {
  const { data, error } = await supabase.rpc("get_vehicle_stats", {
    p_vehicle_id: Number(vehicleId),
    p_since: since ? since.toISOString() : null,
  });
  if (error) rethrow(error, "A statisztika lekérése sikertelen.");
  return data;
}

// type: 'all' | 'inspection' | 'mount' | 'rotation' | 'damage'
export async function getVehicleEvents(vehicleId, { since = null, type = "all", limit = 10, offset = 0 } = {}) {
  const { data, error } = await supabase.rpc("get_vehicle_events", {
    p_vehicle_id: Number(vehicleId),
    p_since: since ? since.toISOString() : null,
    p_type: type,
    p_limit: limit,
    p_offset: offset,
  });
  if (error) rethrow(error, "Az események lekérése sikertelen.");
  return {
    items: data?.items ?? [],
    counts: data?.counts ?? { all: 0, inspection: 0, mount: 0, rotation: 0, damage: 0 },
    total: data?.total ?? 0,
  };
}
