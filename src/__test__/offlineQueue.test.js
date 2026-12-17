// Offline mérés-sor: felhasználóhoz kötés, elakadás, adatvesztés
import AsyncStorage from "@react-native-async-storage/async-storage";
import { saveInspection } from "../api/inspectionAPI";
import { setCurrentUserId } from "../lib/currentUser";
import {
  discardFailed,
  enqueueInspection,
  flushInspectionQueue,
  getQueueState,
  isPermanentRejection,
  purgeOwnerlessData,
  retryFailed,
  subscribeQueue,
} from "../lib/offlineQueue";

jest.mock("@react-native-async-storage/async-storage", () =>
  require("@react-native-async-storage/async-storage/jest/async-storage-mock")
);
jest.mock("../lib/logger", () => ({ log: { warn: jest.fn() } }));
jest.mock("../api/inspectionAPI", () => ({ saveInspection: jest.fn() }));
let mockSessionUser = null;
jest.mock("../lib/supabase", () => ({
  supabase: {
    auth: {
      getSession: jest.fn(async () => ({
        data: { session: mockSessionUser ? { user: { id: mockSessionUser } } : null },
      })),
    },
  },
}));

const KEY = "offline.inspectionQueue";
const login = (id) => { mockSessionUser = id; setCurrentUserId(id); };
const logout = () => login(null);
const add = (vehicleId, odometer = 100) =>
  enqueueInspection({ vehicleId, plateNumber: `TST-${vehicleId}`, odometer, measurements: [] });
const rejection = (code, message = "hiba") => Object.assign(new Error(message), { code });

beforeEach(async () => {
  await AsyncStorage.clear();
  jest.clearAllMocks();
  saveInspection.mockReset();
  saveInspection.mockResolvedValue({ saved: 1 });
  logout();
});

describe("felhasználóhoz kötés", () => {
  test("B nem küldi be A mérését, és nem is látja; A visszatérésekor feltöltődik", async () => {
    login("A");
    await add(1);
    login("B");
    expect(await getQueueState()).toEqual({ pending: 0, failed: [] });
    expect((await flushInspectionQueue()).flushed).toBe(0);
    expect(saveInspection).not.toHaveBeenCalled();

    login("A");
    expect((await getQueueState()).pending).toBe(1);
    expect(await flushInspectionQueue()).toEqual({ flushed: 1, failed: 0, remaining: 0 });
    expect(saveInspection).toHaveBeenCalledWith(1, 100, [], expect.objectContaining({ clientId: expect.any(String) }));
  });

  test("A idegen eleme nem akasztja meg B saját mérését", async () => {
    login("A");
    await add(1);
    login("B");
    await add(2);
    expect((await flushInspectionQueue()).flushed).toBe(1);
    expect(saveInspection).toHaveBeenCalledTimes(1);
    expect(saveInspection).toHaveBeenCalledWith(2, 100, [], expect.objectContaining({ clientId: expect.any(String) }));
    login("A");
    expect((await getQueueState()).pending).toBe(1);
  });

  test("ha a munkamenet másé, nem küld", async () => {
    login("A");
    await add(1);
    mockSessionUser = "B";
    expect((await flushInspectionQueue()).flushed).toBe(0);
    expect(saveInspection).not.toHaveBeenCalled();
  });

  test("felhasználóváltás szinkron közben: a maradék nem megy ki a másik nevében", async () => {
    login("A");
    await add(1);
    await add(2);
    saveInspection.mockImplementationOnce(async () => { login("B"); });
    expect((await flushInspectionQueue()).flushed).toBe(1);
    expect(saveInspection).toHaveBeenCalledTimes(1);
    login("A");
    expect((await getQueueState()).pending).toBe(1);
  });

  test("kijelentkezve nem küld", async () => {
    login("A");
    await add(1);
    logout();
    await flushInspectionQueue();
    expect(saveInspection).not.toHaveBeenCalled();
  });
});

describe("elakadás", () => {
  test("végleges elutasítás félrekerül, a következő elem feltöltődik", async () => {
    login("A");
    await add(1);
    await add(2);
    saveInspection.mockRejectedValueOnce(rejection("P0001", "A kilométeróra nem lehet kevesebb"));
    expect(await flushInspectionQueue()).toEqual({ flushed: 1, failed: 1, remaining: 0 });
    const { failed } = await getQueueState();
    expect(failed).toHaveLength(1);
    expect(failed[0]).toMatchObject({ vehicleId: 1, error: "A kilométeróra nem lehet kevesebb" });
    // magától nem próbálja újra
    await flushInspectionQueue();
    expect(saveInspection).toHaveBeenCalledTimes(2);
  });

  test("átmeneti hibánál megáll, és minden elem megmarad", async () => {
    login("A");
    await add(1);
    await add(2);
    saveInspection.mockRejectedValueOnce(new Error("Network request failed"));
    expect(await flushInspectionQueue()).toEqual({ flushed: 0, failed: 0, remaining: 2 });
    expect(await flushInspectionQueue()).toEqual({ flushed: 2, failed: 0, remaining: 0 });
    expect(saveInspection.mock.calls.map((c) => c[0])).toEqual([1, 1, 2]);
  });

  test("elakadt elem: újra vagy törlés; más felhasználó nem nyúlhat hozzá", async () => {
    login("A");
    await add(1);
    saveInspection.mockRejectedValueOnce(rejection("42501"));
    await flushInspectionQueue();
    const [item] = (await getQueueState()).failed;

    login("B");
    expect(await getQueueState()).toEqual({ pending: 0, failed: [] }); // a hiba sem látszik
    await discardFailed(item.id);
    await retryFailed(item.id);
    login("A");
    expect((await getQueueState()).failed).toHaveLength(1);

    await retryFailed(item.id);
    expect((await flushInspectionQueue()).flushed).toBe(1);

    await add(2);
    saveInspection.mockRejectedValueOnce(rejection("42501"));
    await flushInspectionQueue();
    await discardFailed((await getQueueState()).failed[0].id);
    expect(await getQueueState()).toEqual({ pending: 0, failed: [] });
  });

  test.each([
    ["P0001", "Nincs jogosultságod ehhez a járműhöz!", true],
    ["42501", "", true],
    ["23514", "", true],
    ["P0001", "Nem vagy bejelentkezve!", false],
    ["PGRST301", "JWT expired", false],
    ["57014", "statement timeout", false],
    [undefined, "Network request failed", false],
  ])("végleges-e: %s %s → %s", (code, message, expected) => {
    expect(isPermanentRejection(rejection(code, message))).toBe(expected);
  });
});

describe("adatvesztés ellen", () => {
  test("szinkron közben rögzített új mérés nem vész el", async () => {
    login("A");
    await add(1);
    saveInspection.mockImplementationOnce(async () => { await add(2); });
    expect((await flushInspectionQueue()).flushed).toBe(2);
    expect(saveInspection.mock.calls.map((c) => c[0])).toEqual([1, 2]);
  });

  test("egyszerre rögzített mérések mind megmaradnak", async () => {
    login("A");
    await Promise.all([add(1), add(2), add(3)]);
    expect((await getQueueState()).pending).toBe(3);
  });

  test("tárolási hiba esetén a sorba tétel hibát dob, és a sor utána is működik", async () => {
    login("A");
    AsyncStorage.setItem.mockRejectedValueOnce(new Error("disk full"));
    await expect(add(1)).rejects.toThrow("disk full");
    await add(2);
    expect((await getQueueState()).pending).toBe(1);
  });

  test("két egyidejű szinkron nem küldi el kétszer", async () => {
    login("A");
    await add(1);
    await Promise.all([flushInspectionQueue(), flushInspectionQueue()]);
    expect(saveInspection).toHaveBeenCalledTimes(1);
  });

  test("a változásról értesíti a feliratkozót", async () => {
    login("A");
    const fn = jest.fn();
    const unsub = subscribeQueue(fn);
    await add(1);
    unsub();
    await add(2);
    expect(fn).toHaveBeenCalledTimes(1);
  });
});

describe("felhasználó nélküli adatok", () => {
  const legacy = { id: "old", vehicleId: 9, odometer: 5, measurements: [] };

  test("a régi, gazdátlan elem senkinek nem látszik és nem megy ki", async () => {
    await AsyncStorage.setItem(KEY, JSON.stringify([legacy]));
    login("A");
    await retryFailed("old");
    await flushInspectionQueue();
    expect(saveInspection).not.toHaveBeenCalled();
    expect(await getQueueState()).toEqual({ pending: 0, failed: [] });
  });

  test("takarítás: gazdátlan elem és régi piszkozat törlődik, a többi marad", async () => {
    login("A");
    await add(1);
    const own = JSON.parse(await AsyncStorage.getItem(KEY));
    await AsyncStorage.setItem(KEY, JSON.stringify([legacy, ...own]));
    await AsyncStorage.setItem("inspection.draft.13", "{}");
    await AsyncStorage.setItem("inspection.draft.A.13", "{}");
    await AsyncStorage.setItem("app.language", "hu");
    expect(await purgeOwnerlessData()).toBe(1);
    expect(JSON.parse(await AsyncStorage.getItem(KEY))).toEqual(own);
    expect((await AsyncStorage.getAllKeys()).sort()).toEqual(["app.language", KEY]);
  });

  test("kijelentkezve nem kerül a sorba semmi", async () => {
    await expect(add(1)).rejects.toThrow();
    expect(await AsyncStorage.getItem(KEY)).toBeNull();
  });
});

describe("idempotencia (FIX-88)", () => {
  const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;

  test("a képernyő azonosítója és rögzítési ideje változatlanul megy ki", async () => {
    login("A");
    await enqueueInspection({
      vehicleId: 7, odometer: 500, measurements: [],
      clientId: "11111111-2222-4333-8444-555555555555", measuredAt: "2026-11-20T10:00:00.000Z",
    });
    await flushInspectionQueue();
    expect(saveInspection).toHaveBeenCalledWith(7, 500, [], {
      clientId: "11111111-2222-4333-8444-555555555555",
      measuredAt: "2026-11-20T10:00:00.000Z",
    });
  });

  test("átmeneti hiba után az újrapróbálás UGYANAZT az azonosítót küldi", async () => {
    login("A");
    await add(3);
    saveInspection.mockRejectedValueOnce(new Error("Network request failed"));
    expect((await flushInspectionQueue()).flushed).toBe(0);
    expect((await flushInspectionQueue()).flushed).toBe(1);
    const [first, second] = saveInspection.mock.calls.map((c) => c[3]);
    expect(first.clientId).toMatch(UUID);
    expect(second).toEqual(first);
  });

  test("azonosító nélkül sorba tett elem saját azonosítót és időt kap", async () => {
    login("A");
    await add(4);
    const [item] = JSON.parse(await AsyncStorage.getItem(KEY));
    expect(item.clientId).toMatch(UUID);
    expect(item.measuredAt).toBe(item.createdAt);
  });

  test("a régi verzió azonosító nélküli eleme is feltöltődik", async () => {
    login("A");
    await AsyncStorage.setItem(KEY, JSON.stringify([
      { id: "old", userId: "A", vehicleId: 5, odometer: 9, measurements: [], status: "pending" },
    ]));
    expect((await flushInspectionQueue()).flushed).toBe(1);
    expect(saveInspection).toHaveBeenCalledWith(5, 9, [], { clientId: undefined, measuredAt: undefined });
  });
});
