// =============================================================
// Offline írás-queue – a MÉRÉS-mentésekhez (a legfontosabb terepi adat).
//
// Ha az eszköz offline, vagy a mentés hálózati hiba miatt elhasal, a
// mérés payload-ja a készüléken (AsyncStorage) várakozik, és a hálózat
// visszatértekor automatikusan felszinkronizál. Így egy telephelyi rossz
// Wi-Fi vagy egy megszakadt hívás NEM veszít adatot.
//
// Szándékosan a mérésre (saveInspection) fókuszál – ez a kritikus,
// nem-idempotens terepi írás. Más írások később ugyanígy sorolhatók.
// =============================================================

import AsyncStorage from "@react-native-async-storage/async-storage";
import { saveInspection } from "../api/inspectionAPI";

const KEY = "offline.inspectionQueue";

// --- Egyszerű pub/sub, hogy a UI (banner) reagáljon a sor változására ---
const listeners = new Set();
export function subscribeQueue(fn) {
  listeners.add(fn);
  return () => listeners.delete(fn);
}
function notify(count) {
  listeners.forEach((fn) => {
    try { fn(count); } catch {}
  });
}

async function readQueue() {
  try {
    const raw = await AsyncStorage.getItem(KEY);
    return raw ? JSON.parse(raw) : [];
  } catch {
    return [];
  }
}

async function writeQueue(items) {
  try {
    await AsyncStorage.setItem(KEY, JSON.stringify(items));
  } catch {}
  notify(items.length);
}

export async function getQueueCount() {
  return (await readQueue()).length;
}

// Egy mérés sorba tétele (offline / hiba esetén hívjuk).
export async function enqueueInspection({ vehicleId, odometer, measurements }) {
  const items = await readQueue();
  items.push({
    id: `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
    vehicleId,
    odometer,
    measurements,
    createdAt: new Date().toISOString(),
  });
  await writeQueue(items);
  return items.length;
}

let flushing = false;

// A sor felszinkronizálása. Egyszerre csak egy flush fut. A sorrendet
// megőrzi; ha egy elem hibázik (pl. még mindig offline), MEGÁLL, hogy ne
// pörögjön feleslegesen – a következő reconnectkor újrapróbál.
// Visszatérés: { flushed, remaining }.
export async function flushInspectionQueue() {
  if (flushing) return { flushed: 0, remaining: await getQueueCount() };
  flushing = true;
  let flushed = 0;
  try {
    let items = await readQueue();
    while (items.length > 0) {
      const item = items[0];
      try {
        await saveInspection(item.vehicleId, item.odometer, item.measurements);
      } catch {
        break; // valószínűleg még offline / szerverhiba → később újra
      }
      items = items.slice(1);
      await writeQueue(items);
      flushed += 1;
    }
    return { flushed, remaining: items.length };
  } finally {
    flushing = false;
  }
}
