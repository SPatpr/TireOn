// =============================================================
// Jármű-statisztika – tiszta számítási függvények (kliensoldal)
//
// A get_vehicle_stats RPC CSAK nyers adatot ad (mérések pozícióval,
// események, felszerelt abroncsok); minden képlet itt fut, unit
// tesztekkel (__test__/vehicleStats.test.js).
//
// BEMENETI ALAKOK
//   measurement: { position, tireId, date, mm, bar, km }
//     – position: a mérés IDEJÉN azon a pozíción lévő abroncs pozíciója
//       (a szerver a tire_history rotációiból állítja vissza)
//   tire (jelenleg felszerelt): { position, tireId, mm, bar, hasDamage }
//   event: { type, position, date, ... }   (type: 'damage' | ...)
//
// Küszöbök: [crit, warn, good] a constants/tireConfig.js-ből
// (getThresholds) – itt nincs saját küszöb.
// =============================================================

import { toDate } from "./format";

const DAY_MS = 86400000;

// A predikcióhoz és a kopási ütemhez szükséges minimális mérésszám
// (a get_fleet_analytics RPC-vel egyezően)
export const MIN_MEASUREMENTS = 3;

// Nyomásvesztés-gyanú: ennyi bar csökkenés két egymást követő mérés
// között számít esésnek, és legalább ennyi esés kell, ennyi napon belül
export const PRESSURE_DROP_BAR = 0.8;
export const PRESSURE_MIN_DROPS = 2;
export const PRESSURE_WINDOW_DAYS = 90;

// Kiugró kopás: max / átlag(többi) legalább ennyi
export const OUTLIER_RATIO = 1.25;

// Átváltás mm/nap → mm/hó (pótkocsi)
export const DAYS_PER_MONTH = 30.4;

export const RANGE_DAYS = { 30: 30, 90: 90, 365: 365, all: null };

export const isTrailerType = (type) => (type ?? "").startsWith("trailer");

// ── Alapok ──────────────────────────────────────────────────

export const daysBetween = (a, b) => (toDate(b) - toDate(a)) / DAY_MS;

// Az időtáv kezdete; 'all' → null (nincs alsó határ)
export const rangeStart = (range, now = new Date()) => {
  const days = RANGE_DAYS[range];
  if (!days) return null;
  return new Date(toDate(now).getTime() - days * DAY_MS);
};

const inRange = (date, since) => !since || toDate(date) >= since;

const byDate = (a, b) => toDate(a.date) - toDate(b.date);

const isNum = (v) => v !== null && v !== undefined && !Number.isNaN(Number(v));

export const statusOf = (v, [crit, , good]) => {
  if (!isNum(v)) return null;
  if (v <= crit) return "critical";
  if (v >= good) return "good";
  return "warning";
};

// 0 = a kritikus határon, 1 = a jó küszöbön; kisebb = rosszabb
export const normalized = (v, [crit, , good]) => (v - crit) / (good - crit);

// Legkisebb négyzetes meredekség; null, ha nincs elég pont vagy az x nem szóródik
export const linearSlope = (points) => {
  if (points.length < 2) return null;
  const n = points.length;
  const mx = points.reduce((s, p) => s + p.x, 0) / n;
  const my = points.reduce((s, p) => s + p.y, 0) / n;
  let sxx = 0;
  let sxy = 0;
  points.forEach((p) => {
    sxx += (p.x - mx) ** 2;
    sxy += (p.x - mx) * (p.y - my);
  });
  return sxx === 0 ? null : sxy / sxx;
};

// ── Kopási ütem ─────────────────────────────────────────────

// A km-regresszió csak akkor megbízható, ha legalább MIN_MEASUREMENTS
// mérésnek van km-értéke, és az időrendben nem csökken (elírt km-óra
// esetén inkább elhagyjuk, mint hogy hamis becslést adjunk).
const validKmPoints = (sorted) => {
  const withKm = sorted.filter((m) => isNum(m.km) && Number(m.km) > 0 && isNum(m.mm));
  if (withKm.length < MIN_MEASUREMENTS) return null;
  for (let i = 1; i < withKm.length; i += 1) {
    if (Number(withKm[i].km) < Number(withKm[i - 1].km)) return null;
  }
  if (Number(withKm[withKm.length - 1].km) <= Number(withKm[0].km)) return null;
  return withKm;
};

// Egy abroncs méréseiből: { perDay, per1000km, n } – a ráta POZITÍV
// (mm kopás egységenként). Kevés mérésnél null.
export const wearRate = (measurements, { useKm = true } = {}) => {
  const sorted = measurements.filter((m) => isNum(m.mm)).sort(byDate);
  if (sorted.length < MIN_MEASUREMENTS) return null;

  const t0 = toDate(sorted[0].date);
  const daySlope = linearSlope(
    sorted.map((m) => ({ x: (toDate(m.date) - t0) / DAY_MS, y: Number(m.mm) })),
  );

  let per1000km = null;
  const kmPoints = useKm ? validKmPoints(sorted) : null;
  if (kmPoints) {
    const kmSlope = linearSlope(
      kmPoints.map((m) => ({ x: Number(m.km) / 1000, y: Number(m.mm) })),
    );
    per1000km = kmSlope === null ? null : -kmSlope;
  }

  return {
    perDay: daySlope === null ? null : -daySlope,
    per1000km,
    n: sorted.length,
  };
};

// Időtávra szűrt ütem; ha ott kevés a mérés, a teljes élettartamra vált
export const wearRateInRange = (measurements, since, opts) => {
  const ranged = measurements.filter((m) => inRange(m.date, since));
  return wearRate(ranged, opts) ?? wearRate(measurements, opts);
};

// A jármű napi átlag-km-e a mérések km-állásaiból (km-óra nélkül null)
export const avgDailyKm = (measurements) => {
  const pts = measurements.filter((m) => isNum(m.km) && Number(m.km) > 0).sort(byDate);
  if (pts.length < 2) return null;
  const first = pts[0];
  const last = pts[pts.length - 1];
  const days = daysBetween(first.date, last.date);
  if (days <= 0) return null;
  const perDay = (Number(last.km) - Number(first.km)) / days;
  return perDay > 0 ? perDay : null;
};

// Kiugró kopás – rates: [{ position, rate }]. Csak a legnagyobb arányú.
export const wearOutlier = (rates) => {
  const valid = rates.filter((r) => isNum(r.rate) && r.rate > 0);
  if (valid.length < 2) return null;
  const max = valid.reduce((a, b) => (b.rate > a.rate ? b : a));
  const others = valid.filter((r) => r !== max);
  const othersAvg = others.reduce((s, r) => s + r.rate, 0) / others.length;
  if (othersAvg <= 0) return null;
  const ratio = max.rate / othersAvg;
  if (ratio < OUTLIER_RATIO) return null;
  return {
    position: max.position,
    rate: max.rate,
    othersAvg,
    ratio,
    pct: Math.round((ratio - 1) * 20) * 5,
  };
};

// ── Várható csere ───────────────────────────────────────────
//
// KM ALAPÚ (2026-11-20 döntés): km-órás járműnél (kamion, autó) a
// sürgősség, a sorrend és a fő szám km-ben jön; a dátum csak másodlagos
// becslés a jármű napi átlag-km-éből. Ha nincs legalább MIN_MEASUREMENTS
// mérés növekvő km-mel → "nodata", NINCS visszaesés napra.
// Pótkocsi (nincs km-óra): idő alapú, method: "time".
// Szerveroldali párja: get_fleet_analytics (upcoming_replacements).

// Cégenként állítható km-határok alapértéke (company_settings)
export const DEFAULT_KM_THRESHOLDS = { urgentKm: 5000, soonKm: 20000 };

// Idő alapú (pótkocsi) sürgősség, napokban
export const urgencyOf = (days) => {
  if (days === null) return "nodata";
  if (days <= 0) return "now";
  if (days <= 30) return "urgent";
  if (days <= 120) return "soon";
  return "planned";
};

// Km alapú sürgősség a cég km-határaival
export const urgencyOfKm = (kmLeft, { urgentKm, soonKm } = DEFAULT_KM_THRESHOLDS) => {
  if (kmLeft === null || kmLeft === undefined) return "nodata";
  if (kmLeft <= 0) return "now";
  if (kmLeft <= urgentKm) return "urgent";
  if (kmLeft <= soonKm) return "soon";
  return "planned";
};

const round100 = (n) => Math.round(n / 100) * 100;

const NO_ESTIMATE = { urgency: "nodata", days: null, dueDate: null, kmLeft: null, atKm: null, sortValue: null };

// Egy pozíció becslése az aktuálisan felszerelt abroncs méréseiből.
//   tireMeasurements – az abroncs mérései ezen a járművön (élettartam)
//   ctx: { crit, hasOdometer, nowKm, dailyKm, kmThresholds, now }
//     nowKm   – a jármű mostani km-órája (vehicles.current_km)
//     dailyKm – a jármű napi átlag-km-e (csak a dátum-becsléshez)
// Visszaad: { method, urgency, kmLeft, atKm, days, dueDate, currentMm,
//             n, sortValue } – km ágon n = a km-es mérések száma
export const predictReplacement = (tireMeasurements, ctx) => {
  const {
    crit, hasOdometer, nowKm = null, dailyKm = null,
    kmThresholds = DEFAULT_KM_THRESHOLDS, now = new Date(),
  } = ctx;
  const sorted = tireMeasurements.filter((m) => isNum(m.mm)).sort(byDate);
  const last = sorted[sorted.length - 1];
  const currentMm = last ? Number(last.mm) : null;

  if (hasOdometer) {
    const kmCount = sorted.filter((m) => isNum(m.km) && Number(m.km) > 0).length;
    const base = { method: "km", currentMm, n: kmCount };
    const pts = validKmPoints(sorted);
    if (!pts) return { ...base, ...NO_ESTIMATE };
    const slope = linearSlope(pts.map((m) => ({ x: Number(m.km) / 1000, y: Number(m.mm) })));
    const per1000km = slope === null ? null : -slope;
    // nem mérhető kopás (nulla vagy növekvő profil) → nincs becslés
    if (!isNum(per1000km) || per1000km <= 0) return { ...base, ...NO_ESTIMATE };

    // A kritikus határ km-állása az utolsó km-es mérésből; a hátralévő km
    // a mostani km-órához képest (ha az frissebb a mérésnél).
    const lastKm = pts[pts.length - 1];
    const critAtKm = Number(lastKm.km) + ((Number(lastKm.mm) - crit) / per1000km) * 1000;
    const kmNow = Math.max(isNum(nowKm) ? Number(nowKm) : 0, Number(lastKm.km));
    const kmLeftRaw = critAtKm - kmNow;
    const urgency = urgencyOfKm(kmLeftRaw, kmThresholds);
    const isNow = urgency === "now";

    // Másodlagos dátum-becslés: csak ha a jármű ténylegesen fut
    const hasPace = isNum(dailyKm) && Number(dailyKm) > 0;
    const days = hasPace ? Math.round(Math.max(0, kmLeftRaw) / Number(dailyKm)) : null;
    const dueDate = hasPace && !isNow ? new Date(toDate(now).getTime() + days * DAY_MS) : null;

    return {
      ...base,
      urgency,
      kmLeft: isNow ? null : Math.max(0, round100(kmLeftRaw)),
      atKm: isNow ? null : round100(critAtKm),
      days,
      dueDate,
      per1000km,
      sortValue: kmLeftRaw,
    };
  }

  // ── Idő alapú (pótkocsi) ──
  const base = { method: "time", currentMm, n: sorted.length };
  const rate = wearRate(sorted, { useKm: false });
  if (!rate || !isNum(rate.perDay) || rate.perDay <= 0) return { ...base, ...NO_ESTIMATE };

  const days = (currentMm - crit) / rate.perDay - daysBetween(last.date, now);
  const urgency = urgencyOf(days);
  return {
    ...base,
    urgency,
    days: Math.round(days),
    dueDate: urgency === "now" ? null : new Date(toDate(now).getTime() + Math.max(0, days) * DAY_MS),
    kmLeft: null,
    atKm: null,
    perDay: rate.perDay,
    sortValue: days,
  };
};

// Rendezés: legsürgősebb elöl (km ágon hátralévő km, idő ágon nap),
// a "nincs elég adat" sorok a végén. Egy járművön belül minden sor
// ugyanazzal a módszerrel számol, ezért a két mérték nem keveredik.
export const sortReplacements = (rows) =>
  [...rows].sort((a, b) => {
    const av = a.sortValue ?? null;
    const bv = b.sortValue ?? null;
    if (av === null && bv === null) return 0;
    if (av === null) return 1;
    if (bv === null) return -1;
    return av - bv;
  });

// ── Nyomásvesztés-gyanú ─────────────────────────────────────

// Egy pozíció nyomásmérései. Esés: két egymást követő mérés között
// >= PRESSURE_DROP_BAR csökkenés. Gyanú: >= PRESSURE_MIN_DROPS esés, és
// két esés között volt emelkedés (utántöltés) – ez szűri ki az egyszeri,
// pl. hőmérséklet okozta esést.
export const detectPressureLoss = (measurements, now = new Date()) => {
  const since = new Date(toDate(now).getTime() - PRESSURE_WINDOW_DAYS * DAY_MS);
  const pts = measurements
    .filter((m) => isNum(m.bar) && inRange(m.date, since))
    .sort(byDate)
    .map((m) => Number(m.bar));
  if (pts.length < 3) return null;

  const dropIdx = [];
  for (let i = 1; i < pts.length; i += 1) {
    if (pts[i - 1] - pts[i] >= PRESSURE_DROP_BAR) dropIdx.push(i);
  }
  if (dropIdx.length < PRESSURE_MIN_DROPS) return null;

  // Legalább egy esés-párnál legyen köztük utántöltés (emelkedés)
  const refilledBetween = (from, to) => {
    for (let j = from + 1; j < to; j += 1) {
      if (pts[j] > pts[j - 1]) return true;
    }
    return false;
  };
  let confirmed = false;
  for (let k = 1; k < dropIdx.length; k += 1) {
    if (refilledBetween(dropIdx[k - 1], dropIdx[k])) {
      confirmed = true;
      break;
    }
  }
  if (!confirmed) return null;

  return {
    drops: dropIdx.length,
    from: Math.max(...pts.slice(0, dropIdx[0])),
    min: Math.min(...pts),
  };
};

// ── Állapot-összegzés (blueprint mód szerint) ───────────────

// tires: jelenleg felszerelt abroncsok; metric: 'mm' | 'bar'
export const distribution = (tires, metric, thresholds) => {
  const out = { good: 0, warning: 0, critical: 0 };
  tires.forEach((t) => {
    const s = statusOf(t?.[metric] === null ? null : Number(t?.[metric]), thresholds);
    if (s) out[s] += 1;
  });
  return out;
};

// A legrosszabb abroncs: a két metrika közül a küszöbhöz normált
// legkisebb érték alapján
export const worstTire = (tires, thresholdsMm, thresholdsBar) => {
  let worst = null;
  tires.forEach((t) => {
    const scores = [];
    if (isNum(t?.mm)) scores.push(normalized(Number(t.mm), thresholdsMm));
    if (isNum(t?.bar)) scores.push(normalized(Number(t.bar), thresholdsBar));
    if (!scores.length) return;
    const score = Math.min(...scores);
    if (!worst || score < worst.score) worst = { tire: t, score };
  });
  if (!worst) return null;
  const { tire } = worst;
  return {
    ...tire,
    mmStatus: statusOf(isNum(tire.mm) ? Number(tire.mm) : null, thresholdsMm),
    barStatus: statusOf(isNum(tire.bar) ? Number(tire.bar) : null, thresholdsBar),
  };
};

// "Csak a legrosszabbak" gyorsgomb: a nem megfelelő (mm) pozíciók,
// legfeljebb 3, normált érték szerint; ha mind megfelelő → a 2 legrosszabb
export const worstPositions = (tires, thresholdsMm) => {
  const scored = tires
    .filter((t) => isNum(t?.mm))
    .map((t) => ({ position: t.position, score: normalized(Number(t.mm), thresholdsMm), mm: Number(t.mm) }))
    .sort((a, b) => a.score - b.score);
  const bad = scored.filter((s) => statusOf(s.mm, thresholdsMm) !== "good");
  return (bad.length ? bad.slice(0, 3) : scored.slice(0, 2)).map((s) => s.position);
};

// ── Események ───────────────────────────────────────────────

// Sérülés-hotspot az időtávon belül, csökkenő sorrendben
export const damageHotspot = (events, since) => {
  const counts = {};
  events
    .filter((e) => e.type === "damage" && e.position && inRange(e.date, since))
    .forEach((e) => {
      counts[e.position] = (counts[e.position] ?? 0) + 1;
    });
  const rows = Object.entries(counts)
    .map(([position, n]) => ({ position, n }))
    .sort((a, b) => b.n - a.n);
  const total = rows.reduce((s, r) => s + r.n, 0);
  const max = rows[0]?.n ?? 0;
  return {
    total,
    rows: rows.map((r) => ({ ...r, share: max ? r.n / max : 0, pct: total ? Math.round((r.n / total) * 100) : 0 })),
  };
};

// ── Ellenőrzési fegyelem (késés / kimaradás) ────────────────

// Két egymást követő ellenőrzés közti rést az elvárt gyakorisággal
// (intervalDays) osztjuk: slot = floor(rés / gyakoriság).
//   • slot <= 1 és rés <= gyakoriság → időben
//   • a mérés a LEFELÉ kerekített slotot tölti ki; a köztes slotok
//     (1 … slot-1) kimaradtak, dátumuk: előző + k × gyakoriság
//   • késés = a kitöltött slot határidejéhez képesti csúszás
//     (rés − slot × gyakoriság); ha a rés < gyakoriság, nincs késés
// A legutolsó ellenőrzés óta MÁRA eső, még ki nem töltött slotok is
// kimaradtnak számítanak (trailingMissed).
//
// sessionDates: az ellenőrzések dátumai (bármilyen sorrendben)
// Visszaad: { sessions: [{ date, late, lateDays, missedBefore: Date[] }],
//             trailingMissed: Date[], overdue, daysSinceLast }
export const inspectionCompliance = (sessionDates, intervalDays, now = new Date()) => {
  const dates = sessionDates.map(toDate).filter(Boolean).sort((a, b) => a - b);
  const slotDate = (from, k) => new Date(from.getTime() + k * intervalDays * DAY_MS);

  const sessions = dates.map((date, i) => {
    if (i === 0) return { date, late: false, lateDays: 0, missedBefore: [] };
    const prev = dates[i - 1];
    const gap = daysBetween(prev, date);
    const slot = Math.max(1, Math.floor(gap / intervalDays));
    const lateDays = gap > intervalDays ? Math.floor(gap - slot * intervalDays) : 0;
    const missedBefore = Array.from({ length: slot - 1 }, (_, k) => slotDate(prev, k + 1));
    return { date, late: lateDays > 0, lateDays, missedBefore };
  });

  const last = dates[dates.length - 1] ?? null;
  const daysSinceLast = last ? Math.floor(daysBetween(last, now)) : null;
  const trailingSlots = last ? Math.floor(daysBetween(last, now) / intervalDays) : 0;
  const trailingMissed = Array.from({ length: trailingSlots }, (_, k) => slotDate(last, k + 1));

  return {
    sessions,
    trailingMissed,
    overdue: daysSinceLast !== null && daysSinceLast > intervalDays,
    daysSinceLast,
  };
};

// ── Trend-sorozatok ─────────────────────────────────────────

// Pozíciónként időrendbe rendezett pontok az időtávon belül.
//   onlyTireIds: { [position]: tireId } – ha megadva, pozíciónként csak
//   az adott (jelenleg felszerelt) abroncs mérései kerülnek bele.
export const trendSeries = (measurements, metric, since, onlyTireIds = null) => {
  const series = {};
  measurements
    .filter((m) => isNum(m[metric]) && inRange(m.date, since))
    .filter((m) => !onlyTireIds || onlyTireIds[m.position] === m.tireId)
    .sort(byDate)
    .forEach((m) => {
      (series[m.position] ??= []).push({
        date: toDate(m.date),
        value: Number(m[metric]),
        tireId: m.tireId ?? null, // abroncscserénél itt szakad a görbe (FIX-13)
      });
    });
  return series;
};

// Egy pozíció pontjai abroncsonként összefüggő szakaszokra bontva (FIX-13):
// csere után az új gumi görbéje nem folytatja a régiét
export const splitByTire = (points) => {
  const out = [];
  for (const p of points ?? []) {
    const last = out[out.length - 1];
    if (last && (p.tireId == null || last[0].tireId == null || p.tireId === last[0].tireId)) last.push(p);
    else out.push([p]);
  }
  return out;
};
