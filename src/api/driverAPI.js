// =============================================================
// Sofőr-kezdőlap (Driver Dashboard) adat-rétege.
//
// A bejelentkezett sofőrhöz rendelt ÖSSZES jármű, mindegyiknél a legutóbbi
// mérés ideje (bárki mérte) és a felszerelt kerékpozíciók NEVE – mért érték
// nélkül („vak” bevitel). RLS: csak a saját hozzárendelés látszik.
// =============================================================

import { sortByUrgency } from "../lib/driverVehicles";
import { isNetworkError } from "../lib/errorMessages";
import { supabase } from "../lib/supabase";
import { cachePositions, cacheVehicles, getCachedVehicles } from "../lib/vehicleCache";

// Internet nélkül a készüléken lévő jármű-másolatokkal tér vissza (offline: true),
// így a mérés hálózat nélkül is elindítható.
export async function getDriverDashboard() {
  try {
    const rows = await fetchDriverVehicles();
    await cacheVehicles(rows);
    await Promise.all(rows.map((v) => cachePositions(v.id, v.positions)));
    const vehicles = rows.map(({ positions, ...v }) => ({ ...v, hasWheels: positions.length > 0 }));
    return { vehicles: sortByUrgency(vehicles), offline: false };
  } catch (error) {
    const vehicles = isNetworkError(error) ? await getCachedVehicles() : [];
    if (!vehicles.length) throw error;
    return { vehicles: sortByUrgency(vehicles), offline: true };
  }
}

async function fetchDriverVehicles() {
  const {
    data: { user },
    error: authError,
  } = await supabase.auth.getUser();
  if (authError) throw authError;
  if (!user) throw new Error("Nem vagy bejelentkezve!");

  const { data, error } = await supabase
    .from("vehicles")
    .select(
      "id, plate_number, brand, model, type, axle_count, twin_wheels, axle_config, status, current_km, " +
        "driver_vehicles!inner(profile_id), tires(position, status), inspections(measured_at)"
    )
    .eq("driver_vehicles.profile_id", user.id)
    .order("measured_at", { referencedTable: "inspections", ascending: false })
    .limit(1, { referencedTable: "inspections" });
  if (error) throw error;

  const usage = await fetchOwnUsage(user.id);
  return (data ?? []).map(({ driver_vehicles: _rel, tires, inspections, ...vehicle }) => ({
    ...vehicle,
    usage: usage.get(vehicle.id)?.count ?? 0,
    ownLastAt: usage.get(vehicle.id)?.lastAt ?? null,
    lastMeasuredAt: inspections?.[0]?.measured_at ?? null,
    positions: [
      ...new Set((tires ?? []).filter((t) => t.status === "mounted" && t.position).map((t) => t.position)),
    ],
  }));
}

// A sofőr saját bejelentései járművenként az elmúlt fél évben (a fő jármű
// kiválasztásához). Egy bejelentés = egy mérési időpont (kerekenként egy sor).
// Hiba esetén üres – a főoldal enélkül is működik.
const USAGE_DAYS = 180;
async function fetchOwnUsage(userId) {
  const since = new Date(Date.now() - USAGE_DAYS * 86400000).toISOString();
  const { data, error } = await supabase
    .from("inspections")
    .select("vehicle_id, measured_at")
    .eq("user_id", userId)
    .gte("measured_at", since)
    .order("measured_at", { ascending: false })
    .limit(5000);
  const usage = new Map();
  if (error) return usage;
  const seen = new Set();
  for (const r of data ?? []) {
    const key = `${r.vehicle_id}|${r.measured_at}`;
    if (r.vehicle_id == null || seen.has(key)) continue;
    seen.add(key);
    const u = usage.get(r.vehicle_id) ?? { count: 0, lastAt: r.measured_at };
    u.count += 1;
    usage.set(r.vehicle_id, u);
  }
  return usage;
}
