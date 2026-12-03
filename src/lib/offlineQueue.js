// =============================================================
// Offline írás-queue – a MÉRÉS-mentésekhez (a legfontosabb terepi adat).
//
// Ha az eszköz offline, vagy a mentés hálózati hiba miatt elhasal, a
// mérés payload-ja a készüléken (AsyncStorage) várakozik, és a hálózat
// visszatértekor automatikusan felszinkronizál. Így egy telephelyi rossz
// Wi-Fi vagy egy megszakadt hívás NEM veszít adatot.
//
// FELHASZNÁLÓHOZ KÖTÖTT: minden elem azt a felhasználót őrzi, aki rögzítette,
// és CSAK az ő bejelentkezésekor töltődik fel (a szerver a bejelentkezett
// felhasználó nevére írja a mérést). Más felhasználónál érintetlenül marad.
//
// ELAKADÁS ELLEN: ha a szerver VÉGLEGESEN elutasít egy elemet (pl. nincs
// jogosultság, kisebb km), az "failed" állapotba kerül a hibaszöveggel, a
// többi pedig továbbmegy. Az elakadt elemről a rögzítője dönt (újra / törlés);
// más felhasználónak sem az elem, sem a hibája nem jelenik meg.
//
// Szándékosan a mérésre (saveInspection) fókuszál – ez a kritikus terepi írás.
// Minden elem saját azonosítót (clientId) visz: ha a szerver már mentett, de
// a válasz elveszett, az újraküldés nem rögzíti kétszer (FIX-88).
// =============================================================

import AsyncStorage from "@react-native-async-storage/async-storage";
import { saveInspection } from "../api/inspectionAPI";
import { getCurrentUserId } from "./currentUser";
import { friendlyMessage } from "./errorMessages";
import { log } from "./logger";
import { supabase } from "./supabase";
import { uuidv4 } from "./uuid";

const KEY = "offline.inspectionQueue";

// A félkész mérések régi, készüléken tárolt piszkozatai (már nem tárolunk ilyet)
const OLD_DRAFT_PREFIX = "inspection.draft.";

// --- Egyszerű pub/sub, hogy a UI (banner) reagáljon a sor változására ---
const listeners = new Set();
export function subscribeQueue(fn) {
  listeners.add(fn);
  return () => listeners.delete(fn);
}
function notify() {
  listeners.forEach((fn) => {
    try { fn(); } catch {}
  });
}

async function readQueue() {
  try {
    const raw = await AsyncStorage.getItem(KEY);
    const items = raw ? JSON.parse(raw) : [];
    return Array.isArray(items) ? items : [];
  } catch {
    return [];
  }
}

// A sor módosításai egymás után futnak (olvasás → módosítás → írás), így a
// szinkron közben rögzített új mérést nem írja felül a szinkron.
// Az írási hibát NEM nyeljük el: a hívó csak valódi mentésről jelezhet sikert.
let chain = Promise.resolve();
function updateQueue(change) {
  const run = chain.then(async () => {
    const items = await readQueue();
    await AsyncStorage.setItem(KEY, JSON.stringify(change(items)));
    notify();
  });
  chain = run.catch(() => {});
  return run;
}

const isMine = (item, userId) => !!userId && item.userId === userId;
const isPending = (item, userId) => isMine(item, userId) && item.status !== "failed";

// A felhasználó sorának állapota:
//   pending – feltöltésre vár;  failed – a szerver elutasította, döntést igényel
export async function getQueueState(userId = getCurrentUserId()) {
  const items = await readQueue();
  return {
    pending: items.filter((i) => isPending(i, userId)).length,
    failed: items.filter((i) => isMine(i, userId) && i.status === "failed"),
  };
}

// Egy mérés sorba tétele (offline / hiba esetén hívjuk). Dob, ha nem sikerült.
// clientId + measuredAt: a mérés azonosítója és rögzítési ideje – ugyanazt
// küldjük minden újrapróbálásnál, így a szerver egyszer rögzíti (FIX-88).
export async function enqueueInspection({ vehicleId, plateNumber, odometer, measurements, clientId, measuredAt }) {
  const userId = getCurrentUserId();
  if (!userId) throw new Error("Nem vagy bejelentkezve!");
  const createdAt = new Date().toISOString();
  const item = {
    id: `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
    userId,
    vehicleId,
    plateNumber: plateNumber ?? null,
    odometer,
    measurements,
    clientId: clientId ?? uuidv4(),
    measuredAt: measuredAt ?? createdAt,
    status: "pending",
    createdAt,
  };
  await updateQueue((items) => [...items, item]);
}

// Saját elakadt elem újrapróbálása
export async function retryFailed(id) {
  const userId = getCurrentUserId();
  await updateQueue((items) =>
    items.map((i) =>
      i.id === id && isMine(i, userId) ? { ...i, status: "pending", error: undefined } : i
    )
  );
}

// Saját elakadt elem végleges törlése
export async function discardFailed(id) {
  const userId = getCurrentUserId();
  await updateQueue((items) => items.filter((i) => !(i.id === id && isMine(i, userId))));
}

// Egyszeri takarítás app-indításkor: a korábbi verziók felhasználó nélküli adatai.
// A rögzítőjük nem állapítható meg, ezért senkinek nem mutatjuk és senki nevében
// nem küldjük be őket – töröljük. Visszatérés: hány sorban álló mérést érintett.
export async function purgeOwnerlessData() {
  let removed = 0;
  try {
    const keys = await AsyncStorage.getAllKeys();
    await Promise.all(
      keys.filter((k) => k.startsWith(OLD_DRAFT_PREFIX)).map((k) => AsyncStorage.removeItem(k))
    );
    if ((await readQueue()).some((i) => !i.userId)) {
      await updateQueue((items) => {
        const kept = items.filter((i) => i.userId);
        removed = items.length - kept.length;
        return kept;
      });
      log.warn("Felhasználó nélküli offline mérés törölve", { count: removed });
    }
  } catch {}
  return removed;
}

// Végleges elutasítás = az adatbázis elbírálta és visszadobta (saját hibaüzenet,
// jogosultság, adat- vagy megszorítás-hiba). Minden más – hálózat, lejárt
// munkamenet, szerverhiba – átmeneti, később újrapróbáljuk.
const PERMANENT_CODE = /^(P0001|42501|22[0-9A-Z]{3}|23[0-9A-Z]{3})$/;
const NOT_SIGNED_IN = /nem vagy bejelentkezve/i;
export const isPermanentRejection = (e) =>
  PERMANENT_CODE.test(String(e?.code ?? "")) && !NOT_SIGNED_IN.test(String(e?.message ?? ""));

let flushing = false;

// A saját sor felszinkronizálása. Egyszerre csak egy flush fut, a sorrend megmarad.
// Átmeneti hibánál MEGÁLL (későbbi alkalommal újra); végleges elutasításnál az
// elemet félreteszi és folytatja. Visszatérés: { flushed, failed, remaining }.
export async function flushInspectionQueue() {
  const userId = getCurrentUserId();
  let flushed = 0;
  let failed = 0;
  if (!flushing && userId) {
    flushing = true;
    try {
      for (;;) {
        const item = (await readQueue()).find((i) => isPending(i, userId));
        if (!item) break;

        // A szerver a munkamenet felhasználójának nevére ír: küldés előtt
        // ellenőrizzük, hogy közben nem lépett-e be valaki más.
        const { data } = await supabase.auth.getSession();
        if (getCurrentUserId() !== userId || data?.session?.user?.id !== userId) break;

        try {
          // A régebbi verzió elemeiben nincs azonosító → a szerver a régi módon ment
          await saveInspection(item.vehicleId, item.odometer, item.measurements, {
            clientId: item.clientId,
            measuredAt: item.measuredAt,
          });
        } catch (e) {
          if (!isPermanentRejection(e)) break;
          const error = friendlyMessage(e, "inspection.save");
          await updateQueue((items) =>
            items.map((i) => (i.id === item.id ? { ...i, status: "failed", error } : i))
          );
          failed += 1;
          continue;
        }
        await updateQueue((items) => items.filter((i) => i.id !== item.id));
        flushed += 1;
      }
    } catch {
      // tárolási / munkamenet-hiba → a sor marad, később újra
    } finally {
      flushing = false;
    }
  }
  const { pending } = await getQueueState(userId);
  return { flushed, failed, remaining: pending };
}
