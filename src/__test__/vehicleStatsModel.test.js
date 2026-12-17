// =============================================================
// Jármű-statisztika nézet-modell + jogosultság + évszám-toldalék
// =============================================================

import { getStatsLayout } from "../components/stats/statsLayout";
import { yearSuffix } from "../lib/format";
import { DEFAULT_COMPANY_SETTINGS, canViewVehicleStats } from "../lib/permissions";
import {
  blueprintTires,
  buildPressureWarnings,
  buildReplacementRows,
  buildWearRows,
  complianceInfo,
  hasAnyMeasurement,
  lastInspectionInfo,
  mergeMissed,
  missedInRange,
  normalizeStats,
  timelineItem,
} from "../lib/vehicleStatsModel";

const t = (k, o) => (o ? `${k} ${JSON.stringify(o)}` : k);
const NOW = new Date("2026-11-17T12:00:00Z");
const day = (n) => new Date(NOW.getTime() - n * 86400000).toISOString();

// Kamion: FL kopik (12 → 8 mm, 30 naponta 1 mm), FR mért, de csak 2-szer
const RAW = {
  vehicle: { id: 10, type: "truck", plate_number: "ABC-123", current_km: 130000, brand: "Volvo", model: "FH" },
  settings: { inspection_interval_days: 30 },
  tires: [
    { id: 1, position: "FL", current_mm: 8, current_bar: 8.6, has_damage: false },
    { id: 2, position: "FR", current_mm: 11, current_bar: 6.5, has_damage: true },
  ],
  measurements: [
    ...[120, 90, 60, 30, 0].map((d, i) => ({
      id: i, tire_id: 1, position: "FL", measured_at: day(d), mm: 12 - i, bar: 8.6, km: 100000 + i * 7500,
    })),
    { id: 10, tire_id: 2, position: "FR", measured_at: day(30), mm: 11.5, bar: 8.5, km: 122500 },
    { id: 11, tire_id: 2, position: "FR", measured_at: day(0), mm: 11, bar: 6.5, km: 130000 },
    { id: 12, tire_id: 3, position: null, measured_at: day(0), mm: 5 }, // pozíció nélkül → kiesik
  ],
  sessions: [
    { id: "s1", date: day(120), km: 100000, positions: 1, user_name: "Kovács Péter" },
    { id: "s2", date: day(90), km: 107500, positions: 1, user_name: "Kovács Péter" },
    { id: "s3", date: day(0), km: 130000, positions: 2, user_name: "Kovács Péter" },
  ],
  damage: [{ id: 1, position: "FR", date: day(5) }],
};

const model = normalizeStats(RAW);
const layout = getStatsLayout(RAW.vehicle);

describe("normalizeStats", () => {
  it("camelCase alak, számok, pozíció nélküli mérés kiszűrve", () => {
    expect(model.intervalDays).toBe(30);
    expect(model.tires[1]).toMatchObject({ position: "FR", tireId: 2, mm: 11, bar: 6.5, hasDamage: true });
    expect(model.measurements).toHaveLength(7);
    expect(model.sessions[0].userName).toBe("Kovács Péter");
    expect(model.damage[0]).toMatchObject({ type: "damage", position: "FR" });
  });

  it("üres válasz → üres modell, alapértelmezett gyakoriság", () => {
    const m = normalizeStats(null);
    expect(m).toMatchObject({ tires: [], measurements: [], sessions: [], intervalDays: 30 });
    expect(hasAnyMeasurement(m)).toBe(false);
  });

  it("blueprint: csak a mért, a layoutban szereplő pozíciók", () => {
    const bp = blueprintTires(model, layout);
    expect(Object.keys(bp)).toEqual(["FL", "FR"]);
    expect(bp.FR).toEqual({ mm: 11, bar: 6.5 });
  });
});

describe("lastInspectionInfo", () => {
  it("napok és lejárat a gyakoriság szerint", () => {
    expect(lastInspectionInfo(model, NOW)).toMatchObject({ days: 0, overdue: false, intervalDays: 30 });
    const old = { ...model, sessions: [{ id: "x", date: day(31) }] };
    expect(lastInspectionInfo(old, NOW)).toMatchObject({ days: 31, overdue: true });
    expect(lastInspectionInfo({ ...model, sessions: [] }, NOW).date).toBeNull();
  });
});

describe("buildReplacementRows", () => {
  const rows = buildReplacementRows(model, layout, 4, NOW);

  it("a legsürgősebb elöl, a 'nincs elég adat' a végén", () => {
    expect(rows.map((r) => r.code)).toEqual(["FL", "FR"]);
    expect(rows[1]).toMatchObject({ urgency: "nodata", n: 2 });
  });

  it("FL: km alapú – 1 mm / 7 500 km, 4 mm hátra → 30 000 km, dátum a napi átlag-km-ből", () => {
    const fl = rows[0];
    expect(fl.method).toBe("km");
    // utolsó mérés 130 000 km-nél, a jármű km-órája is 130 000
    expect(fl.atKm).toBe(160000);
    expect(fl.kmLeft).toBe(30000);
    expect(fl.urgency).toBe("planned"); // > 20 000 km (alap határ)
    expect(fl.days).toBe(120); // 30 000 km / 250 km/nap
    expect(fl.label).toBe(layout.labels.FL);
  });

  it("a cég km-határai a modellből jönnek", () => {
    const strict = normalizeStats({ ...RAW, settings: { replacement_urgent_km: 10000, replacement_soon_km: 40000 } });
    expect(strict.kmThresholds).toEqual({ urgentKm: 10000, soonKm: 40000 });
    expect(buildReplacementRows(strict, layout, 4, NOW)[0].urgency).toBe("soon");
    expect(model.kmThresholds).toEqual({ urgentKm: 5000, soonKm: 20000 });
  });

  it("pótkocsi: nincs km-becslés", () => {
    const trailerRaw = { ...RAW, vehicle: { ...RAW.vehicle, type: "trailer", axle_count: 2 } };
    const m = normalizeStats({
      ...trailerRaw,
      tires: [{ id: 1, position: "T1_L", current_mm: 8 }],
      measurements: RAW.measurements.slice(0, 5).map((x) => ({ ...x, position: "T1_L" })),
    });
    const r = buildReplacementRows(m, getStatsLayout(trailerRaw.vehicle), 3, NOW)[0];
    expect(r.method).toBe("time");
    expect(r.days).toBeGreaterThan(0);
    expect(r.kmLeft).toBeNull();
    expect(r.atKm).toBeNull();
  });
});

describe("buildWearRows", () => {
  it("kamion: mm / 1000 km, adat nélküli pozíció null", () => {
    const { rows, perMonth } = buildWearRows(model, layout, null);
    expect(perMonth).toBe(false);
    const fl = rows.find((r) => r.code === "FL");
    expect(fl.rate).toBeCloseTo(1000 / 7500, 4);
    expect(rows.find((r) => r.code === "FR").rate).toBeNull();
    expect(rows).toHaveLength(layout.wheels.length);
  });

  it("pótkocsi: mm / hó", () => {
    const v = { type: "trailer", axle_count: 1 };
    const m = normalizeStats({
      vehicle: v,
      tires: [{ id: 1, position: "T1_L", current_mm: 8 }],
      measurements: RAW.measurements.slice(0, 5).map((x) => ({ ...x, position: "T1_L", km: null })),
    });
    const { rows, perMonth } = buildWearRows(m, getStatsLayout(v), null);
    expect(perMonth).toBe(true);
    expect(rows.find((r) => r.code === "T1_L").rate).toBeCloseTo((1 / 30) * 30.4, 3);
  });
});

describe("buildPressureWarnings", () => {
  it("két esés utántöltéssel → gyanú a pozíción", () => {
    const m = normalizeStats({
      ...RAW,
      measurements: [
        [80, 8.5], [60, 7.5], [50, 8.5], [30, 7.4], [10, 8.5],
      ].map(([d, bar], i) => ({ id: i, tire_id: 1, position: "RL1", measured_at: day(d), bar })),
    });
    const w = buildPressureWarnings(m, layout, NOW);
    expect(w).toHaveLength(1);
    expect(w[0]).toMatchObject({ code: "RL1", drops: 2, from: 8.5, min: 7.4 });
  });

  it("nincs esés → nincs figyelmeztetés", () => {
    expect(buildPressureWarnings(model, layout, NOW)).toEqual([]);
  });
});

describe("idővonal", () => {
  const ctx = { t, labels: layout.labels, isTrailer: false, lateBySession: { s2: 3 } };

  it("ellenőrzés: név · km, késés a session szerint", () => {
    const it = timelineItem({ id: "i:s2", type: "inspection", date: day(90), user_name: "Kovács Péter", km: 476270 }, ctx);
    expect(it.meta).toBe("Kovács Péter · 476\u00a0270 km");
    expect(it.lateDays).toBe(3);
    expect(it.key).toBe("i:s2");
  });

  it("pótkocsi-ellenőrzés: mért pozíciók száma", () => {
    const it = timelineItem({ id: "i:x", type: "inspection", date: day(1), positions: 12 }, { ...ctx, isTrailer: true });
    expect(it.meta).toBe('stats.events.inspectionMetaTrailer {"n":12}');
  });

  it("felszerelés, rotáció, sérülés meta", () => {
    expect(timelineItem({ id: "h:1", type: "mount", date: day(1), position: "FL", brand: "Michelin", model: "X Line", size: "315/70 R22.5", mm: 17.5 }, ctx).meta)
      .toBe(`${layout.labels.FL} · Michelin X Line 315/70 R22.5 · 17,5 mm`);
    expect(timelineItem({ id: "h:2", type: "rotation", date: day(1), from: "FL", to: "FR" }, ctx).meta)
      .toBe(`stats.events.rotationMeta ${JSON.stringify({ from: layout.labels.FL, to: layout.labels.FR })}`);
    expect(timelineItem({ id: "h:3", type: "damage", date: day(1), position: "FR", notes: "Oldalfal" }, ctx).meta)
      .toBe(`${layout.labels.FR} · Oldalfal`);
  });

  it("kimaradt ellenőrzések: a 90 → 0 napos rés 2 kimaradt slotot ad", () => {
    const c = complianceInfo(model, NOW);
    expect(c.missed).toHaveLength(2);
    expect(c.lateBySession.s3).toBeUndefined();
    expect(missedInRange(c.missed, new Date(day(30)))).toBe(1);
  });

  it("mergeMissed: csak a betöltött tartományig, szűrő szerint", () => {
    const server = [
      { key: "a", type: "inspection", date: new Date(day(0)) },
      { key: "b", type: "inspection", date: new Date(day(40)) },
    ];
    const missed = [new Date(day(30)), new Date(day(60))];
    const opts = { since: null, filter: "all", exhausted: false, t };
    expect(mergeMissed(server, missed, opts).map((i) => i.type)).toEqual(["inspection", "missed", "inspection"]);
    expect(mergeMissed(server, missed, { ...opts, exhausted: true })).toHaveLength(4);
    expect(mergeMissed(server, missed, { ...opts, filter: "damage" })).toHaveLength(2);
  });
});

describe("canViewVehicleStats", () => {
  const on = { ...DEFAULT_COMPANY_SETTINGS, stats_visible_to_managers: true, stats_visible_to_drivers: true };

  it("owner és admin mindig", () => {
    expect(canViewVehicleStats("owner")).toBe(true);
    expect(canViewVehicleStats("admin")).toBe(true);
  });

  it("manager és sofőr csak a flaggel (alapból nem)", () => {
    expect(canViewVehicleStats("manager")).toBe(false);
    expect(canViewVehicleStats("driver")).toBe(false);
    expect(canViewVehicleStats("manager", on)).toBe(true);
    expect(canViewVehicleStats("driver", on)).toBe(true);
    expect(canViewVehicleStats("driver", on, { isOwnVehicle: false })).toBe(false);
  });

  it("ismeretlen szerepkör / nincs profil → nem", () => {
    expect(canViewVehicleStats(null, on)).toBe(false);
    expect(canViewVehicleStats("guest", on)).toBe(false);
  });
});

describe("yearSuffix", () => {
  it.each([
    [2020, "2020-as"], [2021, "2021-es"], [2022, "2022-es"], [2023, "2023-as"], [2024, "2024-es"],
    [2025, "2025-ös"], [2026, "2026-os"], [2027, "2027-es"], [2028, "2028-as"], [2029, "2029-es"],
    [2010, "2010-es"], [2030, "2030-as"], [2040, "2040-es"], [2050, "2050-es"], [2060, "2060-as"],
    [2000, "2000-es"], [1900, "1900-as"], [1999, "1999-es"],
  ])("%i → %s", (y, out) => expect(yearSuffix(y)).toBe(out));
});
