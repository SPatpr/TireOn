// Offline mérés-indítás: jármű- és pozíció-másolat (mért érték nélkül), felhasználónként
import AsyncStorage from "@react-native-async-storage/async-storage";
import { getDriverDashboard } from "../api/driverAPI";
import { getMountedPositions } from "../api/inspectionAPI";
import { setCurrentUserId } from "../lib/currentUser";
import { isNetworkError } from "../lib/errorMessages";
import { cachePositions, cacheVehicles, clearVehicleCache, getCachedPositions, getCachedVehicles } from "../lib/vehicleCache";

jest.mock("@react-native-async-storage/async-storage", () =>
  require("@react-native-async-storage/async-storage/jest/async-storage-mock")
);
jest.mock("../lib/logger", () => ({ log: { warn: jest.fn(), error: jest.fn() } }));

const mockState = { authError: null, tables: {} };
jest.mock("../lib/supabase", () => {
  const query = (table) => {
    const result = () => mockState.tables[table] ?? { data: null, error: null };
    const q = { then: (ok, fail) => Promise.resolve(result()).then(ok, fail), maybeSingle: async () => result() };
    ["select", "eq", "gte", "not", "order", "limit"].forEach((m) => { q[m] = () => q; });
    return q;
  };
  return {
    supabase: {
      auth: {
        getUser: async () =>
          mockState.authError
            ? { data: { user: null }, error: mockState.authError }
            : { data: { user: { id: "A" } }, error: null },
      },
      from: query,
    },
  };
});

const vehicle = {
  id: 13, plate_number: "NBX-752", brand: "MAN", model: "TGX", type: "truck",
  axle_count: null, twin_wheels: false, axle_config: null, status: "active", current_km: 97812,
};
const second = { ...vehicle, id: 20, plate_number: "POT-909", type: "trailer", current_km: 55123 };
// Ahogy az adatbázisból érkezik (beágyazott kapcsolatokkal)
const row = (v, measuredAt, positions) => ({
  ...v,
  driver_vehicles: [{ profile_id: "A" }],
  inspections: measuredAt ? [{ measured_at: measuredAt }] : [],
  tires: [...positions.map((position) => ({ position, status: "mounted" })), { position: "X", status: "stored" }],
});
const offline = { name: "AuthRetryableFetchError", message: "Network request failed" };
const netError = { message: "TypeError: Network request failed", code: "" };
const flush = () => new Promise((r) => setTimeout(r, 0));

beforeEach(async () => {
  await AsyncStorage.clear();
  setCurrentUserId("A");
  mockState.authError = null;
  mockState.tables = {
    vehicles: { data: [row(vehicle, "2026-11-23T10:00:00", ["FL", "FR", "FL"]), row(second, "2026-09-01T10:00:00", ["RL"])], error: null },
    tires: { data: [{ position: "FL" }, { position: "FR" }, { position: "FL" }], error: null },
  };
});

test("online betöltés után offline is megvan a jármű és a pozíciók, mért érték nélkül", async () => {
  expect((await getDriverDashboard()).offline).toBe(false);
  await flush();
  mockState.authError = offline;
  mockState.tables.tires = { data: null, error: netError };

  const dash = await getDriverDashboard();
  expect(dash.offline).toBe(true);
  expect(dash.vehicles.map((v) => v.plate_number)).toEqual(["NBX-752", "POT-909"]);
  dash.vehicles.forEach((v) => expect(v).not.toHaveProperty("current_km"));
  expect(await getMountedPositions(13)).toEqual(["FL", "FR"]);
  expect(await getMountedPositions(20)).toEqual(["RL"]);

  const stored = await AsyncStorage.multiGet(await AsyncStorage.getAllKeys());
  expect(JSON.stringify(stored)).not.toMatch(/97812|55123|2026-|lastMeasured|measured_at|current_km|current_bar|current_mm/);
});

test("másik felhasználó nem kapja meg", async () => {
  await getDriverDashboard();
  await flush();
  setCurrentUserId("B");
  mockState.authError = offline;
  mockState.tables.tires = { data: null, error: netError };
  await expect(getDriverDashboard()).rejects.toBeDefined();
  await expect(getMountedPositions(13)).rejects.toBeDefined();
});

test("nem hálózati hibánál nincs tartalék", async () => {
  await getDriverDashboard();
  await flush();
  mockState.tables.vehicles = { data: null, error: { code: "42501", message: "permission denied" } };
  mockState.tables.tires = { data: null, error: { code: "42501", message: "permission denied" } };
  await expect(getDriverDashboard()).rejects.toMatchObject({ code: "42501" });
  await expect(getMountedPositions(13)).rejects.toMatchObject({ code: "42501" });
});

test("ha elvették a járművét, a másolat is törlődik", async () => {
  await getDriverDashboard();
  await flush();
  mockState.tables.vehicles = { data: [], error: null };
  expect((await getDriverDashboard()).vehicles).toEqual([]);
  expect(await getCachedVehicles()).toEqual([]);
  expect(await getCachedPositions(13)).toBeNull();
});

test("ha csak az egyik járművet vették el, annak a pozíciói is törlődnek", async () => {
  await getDriverDashboard();
  mockState.tables.vehicles = { data: [row(second, null, ["RL"])], error: null };
  expect((await getDriverDashboard()).vehicles).toHaveLength(1);
  expect((await getCachedVehicles()).map((v) => v.id)).toEqual([20]);
  expect(await getCachedPositions(13)).toBeNull();
  expect(await getCachedPositions(20)).toEqual(["RL"]);
});

test("online: elöl a legrégebben mért, végén a kerék nélküli; mért érték nincs benne", async () => {
  mockState.tables.vehicles.data.push(row({ ...vehicle, id: 30, plate_number: "UJS-100" }, null, []));
  const { vehicles } = await getDriverDashboard();
  expect(vehicles.map((v) => [v.plate_number, v.hasWheels])).toEqual([
    ["POT-909", true], ["NBX-752", true], ["UJS-100", false],
  ]);
  expect(vehicles[0].lastMeasuredAt).toBe("2026-09-01T10:00:00");
  expect(vehicles[0]).not.toHaveProperty("tires");
});

test("frissítés előtti, egyjárműves másolat is használható, majd lecserélődik", async () => {
  await AsyncStorage.setItem("cache.vehicle.A", JSON.stringify({ id: 13, plate_number: "NBX-752" }));
  expect((await getCachedVehicles()).map((v) => v.id)).toEqual([13]);
  await cacheVehicles([second]);
  expect(await AsyncStorage.getItem("cache.vehicle.A")).toBeNull();
  expect((await getCachedVehicles()).map((v) => v.id)).toEqual([20]);
});

test("kijelentkezéskor csak a saját másolat törlődik", async () => {
  await cacheVehicles([vehicle, second]);
  await cachePositions(13, ["FL"]);
  setCurrentUserId("B");
  await cacheVehicles([{ ...vehicle, id: 14 }]);
  await clearVehicleCache();
  expect(await getCachedVehicles()).toEqual([]);
  setCurrentUserId("A");
  expect((await getCachedVehicles()).map((v) => v.id)).toEqual([13, 20]);
  expect(await getCachedPositions(13)).toEqual(["FL"]);
});

test.each([
  ["TypeError: Network request failed", true],
  ["The Internet connection appears to be offline.", true],
  ["The network connection was lost.", true],
  ["fetch failed", true],
  ["permission denied for table tires", false],
  ["A kilométeróra nem lehet kevesebb a korábbinál", false],
])("isNetworkError: %s → %s", (message, expected) => {
  expect(isNetworkError(new Error(message))).toBe(expected);
});
