// =============================================================
// A dolgozóhoz rendelt járművek – közös segédek.
// (A sofőr főoldala, a Mérés gomb járműválasztója, dolgozó szerkesztése.)
// =============================================================

import { toDate } from "./format";

// Egy dolgozó összes járműve. A many-to-many reláció többféle alakban érkezhet:
// driver_vehicles[].vehicles (objektum vagy tömb), vehicles[], vehicles.
export const assignedVehicles = (employee) => {
  const list = employee?.driver_vehicles?.length
    ? employee.driver_vehicles.flatMap((rel) => rel?.vehicles ?? rel?.vehicle ?? [])
    : [employee?.vehicles ?? []].flat();
  return list
    .filter((v) => v && (v.plate_number || v.plate || v.model))
    .filter((v, i, all) => v.id == null || all.findIndex((o) => o.id === v.id) === i);
};

export const modelName = (v) => [v?.brand, v?.model].filter(Boolean).join(" ") || null;

export const vehicleIcon = (type) =>
  type === "car" ? "car" : (type ?? "").startsWith("trailer") ? "truck-trailer" : "truck";

// Navigációs paraméterek a jármű képernyőihez
export const vehicleParams = (v) => ({
  vehicleId: v.id,
  plateNumber: v.plate_number,
  vehicleType: v.type,
  axleCount: v.axle_count,
  twinWheels: v.twin_wheels ?? false,
  axleConfig: v.axle_config ?? null,
  model: modelName(v),
});

export const inspectionParams = (v) => ({ ...vehicleParams(v), currentKm: v.current_km ?? null });

// Elöl a legsürgősebb: még nem mért, aztán a legrégebben mért; a végén a kerék nélküli
export const sortByUrgency = (vehicles) => {
  const rank = (v) => (v.hasWheels === false ? Infinity : toDate(v.lastMeasuredAt)?.getTime() ?? -Infinity);
  return [...(vehicles ?? [])].sort((a, b) => {
    const ra = rank(a);
    const rb = rank(b);
    if (ra !== rb) return ra < rb ? -1 : 1;
    return String(a.plate_number ?? "").localeCompare(String(b.plate_number ?? ""));
  });
};

// A sofőr leggyakoribb járművei (legfeljebb `limit`): amelyiken a legtöbb saját
// mérést rögzítette (usage), egyenlőségnél amelyiken legutóbb ő mért, aztán
// amelyiket legutóbb bárki mérte – így a kevés mérésnél maradó helyeket a
// legutóbb mért járművek töltik ki (user döntése 2026-11-28). Offline
// másolatnál nincs adat → az eredeti sorrend marad.
const ts = (v) => toDate(v)?.getTime() ?? -Infinity;
const usageKeys = (v) => [v.usage ?? 0, ts(v.ownLastAt), ts(v.lastMeasuredAt)];
export const topVehicles = (vehicles, limit = 3) =>
  (vehicles ?? [])
    .map((v, i) => ({ v, i, k: usageKeys(v) }))
    .sort((a, b) => {
      for (let j = 0; j < a.k.length; j++) if (a.k[j] !== b.k[j]) return a.k[j] > b.k[j] ? -1 : 1;
      return a.i - b.i;
    })
    .slice(0, limit)
    .map(({ v }) => v);

export const pickMainVehicle = (vehicles) => topVehicles(vehicles, 1)[0] ?? null;

// A legsürgősebb (legfeljebb `limit`) mérhető jármű – a lista már sürgősség szerint rendezett
export const mostUrgent = (vehicles, limit = 3) =>
  (vehicles ?? []).filter((v) => v.hasWheels !== false && v.lastMeasuredAt !== undefined).slice(0, limit);

// A legutóbbi bejelentés a járművek közül (bárki mérte)
export const latestMeasured = (vehicles) =>
  (vehicles ?? []).reduce((best, v) => (ts(v.lastMeasuredAt) > ts(best?.lastMeasuredAt) ? v : best), null);
