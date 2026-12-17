// =============================================================
// Jármű-statisztika számítások + magyar formázás
// =============================================================

import { formatDate, formatNumber, formatShortDate } from "../lib/format";
import {
  avgDailyKm, damageHotspot, detectPressureLoss, distribution, inspectionCompliance,
  predictReplacement, rangeStart, sortReplacements, statusOf,
  splitByTire, trendSeries, urgencyOf, urgencyOfKm, wearOutlier, wearRate, wearRateInRange,
  worstPositions, worstTire,
} from "../lib/vehicleStats";

const MM = [4, 8, 12];
const BAR = [6.0, 7.5, 8.5];
const NOW = new Date("2026-10-29T12:00:00");
const day = (offset) => new Date(NOW.getTime() + offset * 86400000).toISOString();

describe("format", () => {
  it("ezres tagolás nem törő szóközzel, tizedesvessző", () => {
    expect(formatNumber(482150)).toBe("482 150");
    expect(formatNumber(3.8, 1)).toBe("3,8");
    expect(formatNumber(0.084, 3)).toBe("0,084");
    expect(formatNumber(null)).toBe("—");
  });
  it("dátum és rövid dátum", () => {
    expect(formatDate("2026-10-21T08:00:00")).toBe("2026. 10. 21.");
    expect(formatShortDate("2026-08-22 10:00:00")).toBe("aug. 22.");
    expect(formatShortDate("2026-09-03")).toMatch(/^szept\. 3\.$/);
  });
});

describe("statusOf", () => {
  it("határértékek", () => {
    expect(statusOf(4, MM)).toBe("critical");
    expect(statusOf(12, MM)).toBe("good");
    expect(statusOf(7, MM)).toBe("warning");
    expect(statusOf(null, MM)).toBeNull();
  });
});

describe("wearRate", () => {
  const linear = [
    { date: day(-60), mm: 10, km: 100000 },
    { date: day(-30), mm: 9, km: 110000 },
    { date: day(0), mm: 8, km: 120000 },
  ];

  it("napi és 1000 km-es ütem lineáris adatra", () => {
    const r = wearRate(linear);
    expect(r.perDay).toBeCloseTo(1 / 30, 5);
    expect(r.per1000km).toBeCloseTo(0.1, 5);
    expect(r.n).toBe(3);
  });

  it("3-nál kevesebb mérésnél null", () => {
    expect(wearRate(linear.slice(0, 2))).toBeNull();
  });

  it("csökkenő (elírt) km-nél nincs km-ütem, de napi van", () => {
    const bad = [...linear];
    bad[2] = { ...bad[2], km: 90000 };
    const r = wearRate(bad);
    expect(r.per1000km).toBeNull();
    expect(r.perDay).toBeGreaterThan(0);
  });

  it("időtávban kevés mérés → teljes élettartamra vált", () => {
    const since = rangeStart("30", NOW);
    expect(wearRateInRange(linear, since).n).toBe(3);
  });
});

describe("avgDailyKm", () => {
  it("km-állásokból", () => {
    expect(avgDailyKm([
      { date: day(-10), km: 1000 },
      { date: day(0), km: 3000 },
    ])).toBeCloseTo(200);
  });
});

describe("predictReplacement – km alapú (km-órás jármű)", () => {
  // 10 000 km-enként 1 mm → 0,1 mm / 1000 km; 30 naponta 10 000 km
  const meas = [
    { date: day(-60), mm: 10, km: 100000 },
    { date: day(-30), mm: 9, km: 110000 },
    { date: day(0), mm: 8, km: 120000 },
  ];
  const ctx = { crit: 4, hasOdometer: true, nowKm: 120000, dailyKm: 10000 / 30, now: NOW };

  it("a fő eredmény km: hátralévő km, határ km-állása, sürgősség km szerint", () => {
    const p = predictReplacement(meas, ctx);
    expect(p.method).toBe("km");
    expect(p.kmLeft).toBe(40000); // 4 mm / 0,1 mm/1000 km
    expect(p.atKm).toBe(160000);
    expect(p.urgency).toBe("planned"); // > 20 000 km (alap határ)
    expect(p.sortValue).toBeCloseTo(40000, 6);
  });

  it("a dátum csak másodlagos becslés a napi átlag-km-ből", () => {
    const p = predictReplacement(meas, ctx);
    expect(p.days).toBe(120); // 40 000 km / 333,3 km/nap
    expect(formatDate(p.dueDate)).toBe(formatDate(day(120)));
  });

  it("álló jármű (nincs napi km) → km-becslés van, dátum nincs", () => {
    const p = predictReplacement(meas, { ...ctx, dailyKm: null });
    expect(p.kmLeft).toBe(40000);
    expect(p.dueDate).toBeNull();
    expect(p.days).toBeNull();
  });

  it("az eltelt NAPOK nem csökkentik a hátralévő km-et (nem nap alapú)", () => {
    const later = new Date(NOW.getTime() + 200 * 86400000);
    expect(predictReplacement(meas, { ...ctx, now: later }).kmLeft).toBe(40000);
  });

  it("a mostani km-óra csökkenti a hátralévő km-et", () => {
    expect(predictReplacement(meas, { ...ctx, nowKm: 138000 }).kmLeft).toBe(22000);
  });

  it("km-határok: alap 5 000 / 20 000, cégenként felülírható", () => {
    expect(predictReplacement(meas, { ...ctx, nowKm: 156000 }).urgency).toBe("urgent"); // 4 000 km
    expect(predictReplacement(meas, { ...ctx, nowKm: 145000 }).urgency).toBe("soon"); // 15 000 km
    const strict = { urgentKm: 10000, soonKm: 50000 };
    expect(predictReplacement(meas, { ...ctx, kmThresholds: strict }).urgency).toBe("soon"); // 40 000 km
    expect(predictReplacement(meas, { ...ctx, nowKm: 152000, kmThresholds: strict }).urgency).toBe("urgent");
  });

  it("kritikus határon túl → Csere most, km-sor és dátum nélkül", () => {
    const p = predictReplacement(meas, { ...ctx, nowKm: 165000 });
    expect(p.urgency).toBe("now");
    expect(p.kmLeft).toBeNull();
    expect(p.atKm).toBeNull();
    expect(p.dueDate).toBeNull();
  });

  it("kevesebb mint 3 km-es mérés → nincs elég adat, NEM esik vissza napra", () => {
    const noKm = meas.map((m, i) => (i === 0 ? { ...m, km: null } : m));
    const p = predictReplacement(noKm, ctx);
    expect(p.urgency).toBe("nodata");
    expect(p.n).toBe(2); // a km-es mérések száma
    expect(p.days).toBeNull();
    expect(p.dueDate).toBeNull();
  });

  it("csökkenő (elírt) km-állás → nincs elég adat", () => {
    const bad = [meas[0], { ...meas[1], km: 90000 }, meas[2]];
    expect(predictReplacement(bad, ctx).urgency).toBe("nodata");
  });

  it("nem kopó (növekvő profil) abroncs → nincs elég adat", () => {
    const up = meas.map((m, i) => ({ ...m, mm: 8 + i }));
    expect(predictReplacement(up, ctx).urgency).toBe("nodata");
  });

  it("km-sürgősségi kategóriák a határokon", () => {
    expect(urgencyOfKm(0)).toBe("now");
    expect(urgencyOfKm(5000)).toBe("urgent");
    expect(urgencyOfKm(5001)).toBe("soon");
    expect(urgencyOfKm(20000)).toBe("soon");
    expect(urgencyOfKm(20001)).toBe("planned");
    expect(urgencyOfKm(null)).toBe("nodata");
  });
});

describe("predictReplacement – idő alapú (pótkocsi)", () => {
  const meas = [
    { date: day(-60), mm: 10, km: 0 },
    { date: day(-30), mm: 9, km: 0 },
    { date: day(0), mm: 8, km: 0 },
  ];

  it("napban számol, km nélkül", () => {
    const p = predictReplacement(meas, { crit: 3, hasOdometer: false, now: NOW });
    expect(p.method).toBe("time");
    expect(p.days).toBe(150);
    expect(p.kmLeft).toBeNull();
    expect(p.urgency).toBe("planned");
  });

  it("kevés mérés → nincs elég adat", () => {
    const p = predictReplacement(meas.slice(1), { crit: 3, hasOdometer: false, now: NOW });
    expect(p.urgency).toBe("nodata");
    expect(p.n).toBe(2);
  });

  it("idő alapú sürgősségi kategóriák", () => {
    expect(urgencyOf(0)).toBe("now");
    expect(urgencyOf(30)).toBe("urgent");
    expect(urgencyOf(120)).toBe("soon");
    expect(urgencyOf(121)).toBe("planned");
  });
});

describe("sortReplacements", () => {
  it("legsürgősebb elöl (a módszer saját mértéke), nodata a végén", () => {
    const sorted = sortReplacements([{ sortValue: null }, { sortValue: 50000 }, { sortValue: -200 }, { sortValue: 3000 }]);
    expect(sorted.map((r) => r.sortValue)).toEqual([-200, 3000, 50000, null]);
  });
});

describe("wearOutlier", () => {
  it("+40% kiugrás, 5-ös kerekítés", () => {
    const o = wearOutlier([
      { position: "FL", rate: 0.084 },
      { position: "FR", rate: 0.06 },
      { position: "RL1", rate: 0.06 },
    ]);
    expect(o.position).toBe("FL");
    expect(o.pct).toBe(40);
  });
  it("küszöb alatt nincs insight", () => {
    expect(wearOutlier([{ position: "FL", rate: 0.07 }, { position: "FR", rate: 0.06 }])).toBeNull();
  });
});

describe("detectPressureLoss", () => {
  const series = (bars) => bars.map((bar, i) => ({ date: day(-80 + i * 10), bar }));

  it("két esés utántöltéssel → gyanú", () => {
    const r = detectPressureLoss(series([8.5, 7.5, 8.5, 7.4]), NOW);
    expect(r).toEqual({ drops: 2, from: 8.5, min: 7.4 });
  });
  it("két egymást követő esés utántöltés nélkül → nincs gyanú", () => {
    expect(detectPressureLoss(series([9.5, 8.6, 7.7]), NOW)).toBeNull();
  });
  it("egy esés → nincs gyanú", () => {
    expect(detectPressureLoss(series([8.5, 7.5, 7.6]), NOW)).toBeNull();
  });
  it("90 napon kívüli mérések nem számítanak", () => {
    const old = [8.5, 7.5, 8.5, 7.4].map((bar, i) => ({ date: day(-200 + i), bar }));
    expect(detectPressureLoss(old, NOW)).toBeNull();
  });
});

describe("állapot-összegzés", () => {
  const tires = [
    { position: "FL", mm: 14, bar: 8.9 },
    { position: "FR", mm: 7, bar: 8.6 },
    { position: "RL1", mm: 3.8, bar: 8.6 },
    { position: "RR1", mm: 13, bar: 6.4 },
    { position: "RR2", mm: null, bar: null },
  ];

  it("megoszlás mód szerint", () => {
    expect(distribution(tires, "mm", MM)).toEqual({ good: 2, warning: 1, critical: 1 });
    expect(distribution(tires, "bar", BAR)).toEqual({ good: 3, warning: 1, critical: 0 });
  });
  it("legrosszabb abroncs normált érték szerint", () => {
    const w = worstTire(tires, MM, BAR);
    expect(w.position).toBe("RL1");
    expect(w.mmStatus).toBe("critical");
    expect(w.barStatus).toBe("good");
  });
  it("csak a legrosszabbak", () => {
    expect(worstPositions(tires, MM)).toEqual(["RL1", "FR"]);
    expect(worstPositions([{ position: "A", mm: 15 }, { position: "B", mm: 13 }, { position: "C", mm: 14 }], MM))
      .toEqual(["B", "C"]);
  });
});

describe("inspectionCompliance", () => {
  it("időben, késve, kimaradással", () => {
    const r = inspectionCompliance([day(-125), day(-100), day(-60), day(5 - 5)], 30, NOW);
    // -125 → -100: 25 nap → időben
    expect(r.sessions[1]).toMatchObject({ late: false, lateDays: 0, missedBefore: [] });
    // -100 → -60: 40 nap → 1. slot, 10 nap késés
    expect(r.sessions[2]).toMatchObject({ late: true, lateDays: 10 });
    expect(r.sessions[2].missedBefore).toHaveLength(0);
    // -60 → 0: 60 nap → a 2. slotot tölti ki, az 1. kimaradt, késés 0
    expect(r.sessions[3]).toMatchObject({ late: false, lateDays: 0 });
    expect(r.sessions[3].missedBefore.map((d) => d.toISOString())).toEqual([day(-30)]);
  });

  it("95 nap rés: 3. slot, 2 kimaradt, 5 nap késés", () => {
    const r = inspectionCompliance([day(-95), day(0)], 30, NOW);
    expect(r.sessions[1].lateDays).toBe(5);
    expect(r.sessions[1].missedBefore).toHaveLength(2);
  });

  it("a mai napig kimaradt slotok és a lejárt állapot", () => {
    const r = inspectionCompliance([day(-70)], 30, NOW);
    expect(r.trailingMissed).toHaveLength(2);
    expect(r.overdue).toBe(true);
    expect(r.daysSinceLast).toBe(70);
    expect(inspectionCompliance([], 30, NOW)).toMatchObject({ overdue: false, daysSinceLast: null, trailingMissed: [] });
  });
});

describe("események és trendek", () => {
  it("sérülés-hotspot időtávon belül", () => {
    const h = damageHotspot([
      { type: "damage", position: "RR2", date: day(-5) },
      { type: "damage", position: "RR2", date: day(-10) },
      { type: "damage", position: "FL", date: day(-20) },
      { type: "damage", position: "FL", date: day(-200) },
      { type: "rotation", position: "FL", date: day(-3) },
    ], rangeStart("90", NOW));
    expect(h.total).toBe(3);
    expect(h.rows[0]).toEqual({ position: "RR2", n: 2, share: 1, pct: 67 });
  });

  it("trend-sorozat csak az aktuális abroncsé", () => {
    const s = trendSeries([
      { position: "FL", tireId: 1, date: day(-50), mm: 9 },
      { position: "FL", tireId: 2, date: day(-10), mm: 16 },
      { position: "FL", tireId: 2, date: day(-1), mm: 15.5 },
    ], "mm", rangeStart("90", NOW), { FL: 2 });
    expect(s.FL.map((p) => p.value)).toEqual([16, 15.5]);
  });

  it("FIX-13: abroncscserénél a görbe szakaszokra bomlik", () => {
    const s = trendSeries([
      { position: "FL", tireId: 1, date: day(-50), mm: 5 },
      { position: "FL", tireId: 1, date: day(-30), mm: 4.1 },
      { position: "FL", tireId: 2, date: day(-10), mm: 13.5 },
      { position: "FL", tireId: 2, date: day(-1), mm: 13.2 },
    ], "mm", rangeStart("90", NOW));
    expect(splitByTire(s.FL).map((seg) => seg.map((p) => p.value))).toEqual([[5, 4.1], [13.5, 13.2]]);
    // azonosító nélküli (régi) pontok egy szakaszban maradnak
    expect(splitByTire([{ value: 1 }, { value: 2 }])).toHaveLength(1);
    expect(splitByTire([])).toEqual([]);
  });
});
