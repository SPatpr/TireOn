// =============================================================
// Sofőr-kezdőlap (Driver Dashboard) adat-rétege.
//
// A bejelentkezett sofőrhöz rendelt jármű + a legutóbbi "bejelentés"
// (a sofőr utolsó ellenőrzése az inspections táblából). Minden RLS-konform:
//   • driver_vehicles → csak a saját hozzárendelés
//   • inspections     → user_id = auth.uid()
// =============================================================

import { supabase } from "../lib/supabase";
import { log } from "../lib/logger";

export async function getDriverDashboard() {
  const {
    data: { user },
    error: authError,
  } = await supabase.auth.getUser();
  if (authError || !user) throw new Error("Nem vagy bejelentkezve!");

  // 1) A sofőrhöz rendelt (legutóbbi) jármű a kapcsolótáblán keresztül
  const { data: dv, error: dvError } = await supabase
    .from("driver_vehicles")
    .select(
      "vehicle_id, created_at, vehicles(id, plate_number, brand, model, type, axle_count, twin_wheels, axle_config, status, current_km)"
    )
    .eq("profile_id", user.id)
    .order("created_at", { ascending: false })
    .limit(1)
    .maybeSingle();
  if (dvError) throw dvError;

  // A vehicles reláció a kapcsolótábla miatt objektumként VAGY tömbként
  // is érkezhet – mindkét alakot lekezeljük (CLAUDE.md konvenció).
  const rawVehicle = dv?.vehicles ?? null;
  const vehicle = Array.isArray(rawVehicle) ? (rawVehicle[0] ?? null) : rawVehicle;

  // 2) Utolsó bejelentés = a sofőr legutóbbi ellenőrzése (nem blokkoló)
  let lastInspection = null;
  try {
    const { data: insp } = await supabase
      .from("inspections")
      .select("id, measured_at, vehicle_id")
      .eq("user_id", user.id)
      .order("measured_at", { ascending: false })
      .limit(1)
      .maybeSingle();
    lastInspection = insp ?? null;
  } catch (e) {
    log.warn("getDriverDashboard: inspections lekérés hiba", e);
  }

  return { vehicle, lastInspection };
}
