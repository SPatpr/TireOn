// Több járműves sofőr (FIX-48, FIX-91) és e-mail normalizálás (FIX-03)
import { assignedVehicles, inspectionParams, latestMeasured, mostUrgent, pickMainVehicle, sortByUrgency, topVehicles } from "../lib/driverVehicles";
import { isValidEmail, normalizeEmail } from "../lib/email";

const a = { id: 1, plate_number: "AAA-111" };
const b = { id: 2, plate_number: "BBB-222" };

test.each([
  ["driver_vehicles objektumokkal", { driver_vehicles: [{ vehicles: a }, { vehicles: b }] }, [1, 2]],
  ["driver_vehicles tömbökkel", { driver_vehicles: [{ vehicles: [a] }, { vehicles: [b] }] }, [1, 2]],
  ["vehicles tömb", { vehicles: [a, b] }, [1, 2]],
  ["vehicles objektum", { vehicles: a }, [1]],
  ["ismétlődő hozzárendelés", { driver_vehicles: [{ vehicles: a }, { vehicles: a }] }, [1]],
  ["nem látható jármű (RLS)", { driver_vehicles: [{ vehicles: null }, { vehicles: b }] }, [2]],
  ["nincs jármű", { driver_vehicles: [] }, []],
  ["nincs dolgozó", null, []],
])("assignedVehicles: %s", (_n, employee, ids) => {
  expect(assignedVehicles(employee).map((v) => v.id)).toEqual(ids);
});

test("sortByUrgency: még nem mért → legrégebben mért → kerék nélküli", () => {
  const list = [
    { id: 1, plate_number: "X", hasWheels: false, lastMeasuredAt: null },
    { id: 2, plate_number: "B", hasWheels: true, lastMeasuredAt: "2026-11-20T10:00:00" },
    { id: 3, plate_number: "C", hasWheels: true, lastMeasuredAt: "2026-08-31T10:00:00" },
    { id: 4, plate_number: "D", hasWheels: true, lastMeasuredAt: null },
  ];
  expect(sortByUrgency(list).map((v) => v.id)).toEqual([4, 3, 2, 1]);
  // offline másolat: nincs idő → rendszám szerint
  expect(sortByUrgency([b, a]).map((v) => v.id)).toEqual([1, 2]);
});

test("inspectionParams hiányzó adatokkal sem dob hibát", () => {
  expect(inspectionParams({ id: 5, plate_number: "P" })).toMatchObject({
    vehicleId: 5, plateNumber: "P", twinWheels: false, axleConfig: null, model: null, currentKm: null,
  });
});

test.each([
  ["  Admin.Teszt@Example.com ", "admin.teszt@example.com", true],
  ["a@b.hu\t", "a@b.hu", true],
  ["a b@c.hu", "a b@c.hu", false],
  [null, "", false],
])("e-mail: %j", (raw, normalized, valid) => {
  expect(normalizeEmail(raw)).toBe(normalized);
  expect(isValidEmail(raw)).toBe(valid);
});

test("pickMainVehicle: legtöbb saját mérés → legutóbbi saját → legutóbbi bárkié", () => {
  expect(pickMainVehicle([])).toBeNull();
  const v = (id, usage, ownLastAt, lastMeasuredAt) => ({ id, usage, ownLastAt, lastMeasuredAt });
  expect(pickMainVehicle([v(1, 1, "2026-11-20", "2026-11-20"), v(2, 3, "2026-10-01", "2026-10-01")]).id).toBe(2);
  expect(pickMainVehicle([v(1, 2, "2026-10-01", "2026-11-25"), v(2, 2, "2026-11-01", "2026-11-01")]).id).toBe(2);
  expect(pickMainVehicle([v(1, 0, null, "2026-10-01"), v(2, 0, null, "2026-11-01"), v(3, 0, null, null)]).id).toBe(2);
  // offline másolat: nincs adat → az első
  expect(pickMainVehicle([{ id: 7 }, { id: 8 }]).id).toBe(7);
});

test("mostUrgent: legfeljebb 3, kerék nélküli és offline nélkül", () => {
  const list = [
    { id: 1, lastMeasuredAt: null },
    { id: 2, lastMeasuredAt: "2026-09-01" },
    { id: 3, lastMeasuredAt: "2026-10-01" },
    { id: 4, lastMeasuredAt: "2026-11-01" },
    { id: 5, hasWheels: false, lastMeasuredAt: null },
  ];
  expect(mostUrgent(list).map((v) => v.id)).toEqual([1, 2, 3]);
  expect(mostUrgent([{ id: 9 }])).toEqual([]);
  expect(latestMeasured(list).id).toBe(4);
  expect(latestMeasured([{ id: 1, lastMeasuredAt: null }])).toBeNull();
});

test("topVehicles: max. 3, a maradék helyre a legutóbb mért", () => {
  const v = (id, usage, lastMeasuredAt) => ({ id, usage, ownLastAt: usage ? lastMeasuredAt : null, lastMeasuredAt });
  const list = [v(1, 0, "2026-11-01"), v(2, 5, "2026-10-01"), v(3, 0, null), v(4, 2, "2026-09-01"), v(5, 0, "2026-11-20")];
  expect(topVehicles(list).map((x) => x.id)).toEqual([2, 4, 5]);
  expect(topVehicles(list, 10).map((x) => x.id)).toEqual([2, 4, 5, 1, 3]);
  expect(topVehicles(null)).toEqual([]);
});
