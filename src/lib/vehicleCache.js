// =============================================================
// Jármű-adatok helyi másolata az OFFLINE mérés indításához.
//
// Felhasználónként tárolva, és CSAK ami a varázsló elindításához kell: a
// hozzárendelt járművek azonosító adatai és a felszerelt kerékpozíciók NEVE. Mért érték
// (nyomás, profil, kilométer) SZÁNDÉKOSAN nem kerül bele.
// Kijelentkezéskor törlődik.
// =============================================================

import AsyncStorage from "@react-native-async-storage/async-storage";
import { getCurrentUserId } from "./currentUser";

const vehiclesKey = (userId) => `cache.vehicles.${userId}`;
const legacyKey = (userId) => `cache.vehicle.${userId}`;
const positionsKey = (userId, vehicleId) => `cache.positions.${userId}.${vehicleId}`;

const VEHICLE_FIELDS = [
  "id", "plate_number", "brand", "model", "type", "axle_count", "twin_wheels", "axle_config", "status",
];

const read = async (key) => {
  try {
    const raw = await AsyncStorage.getItem(key);
    return raw ? JSON.parse(raw) : null;
  } catch {
    return null;
  }
};
const write = async (key, value) => {
  try {
    await AsyncStorage.setItem(key, JSON.stringify(value));
  } catch {}
};

// A sofőr összes járműve. Amelyik már nincs nála, annak a másolata törlődik.
export async function cacheVehicles(vehicles) {
  const userId = getCurrentUserId();
  if (!userId) return;
  if (!vehicles?.length) {
    await clearVehicleCache();
    return;
  }
  const copies = vehicles.map((v) => Object.fromEntries(VEHICLE_FIELDS.map((f) => [f, v[f] ?? null])));
  const keep = new Set([vehiclesKey(userId), ...copies.map((v) => positionsKey(userId, v.id))]);
  await removeMine((k) => !keep.has(k));
  await write(vehiclesKey(userId), copies);
}

export async function getCachedVehicles() {
  const userId = getCurrentUserId();
  if (!userId) return [];
  const list = await read(vehiclesKey(userId));
  if (Array.isArray(list)) return list;
  // Frissítés előtti (egyjárműves) másolat
  const single = await read(legacyKey(userId));
  return single ? [single] : [];
}

export async function cachePositions(vehicleId, positions) {
  const userId = getCurrentUserId();
  if (userId && vehicleId) await write(positionsKey(userId, vehicleId), positions);
}

export async function getCachedPositions(vehicleId) {
  const userId = getCurrentUserId();
  return userId ? read(positionsKey(userId, vehicleId)) : null;
}

// A bejelentkezett felhasználó másolatainak törlése
export async function clearVehicleCache() {
  await removeMine(() => true);
}

async function removeMine(filter) {
  const userId = getCurrentUserId();
  if (!userId) return;
  try {
    const keys = await AsyncStorage.getAllKeys();
    const mine = keys.filter(
      (k) => k === vehiclesKey(userId) || k === legacyKey(userId) || k.startsWith(positionsKey(userId, ""))
    );
    await Promise.all(mine.filter(filter).map((k) => AsyncStorage.removeItem(k)));
  } catch {}
}
