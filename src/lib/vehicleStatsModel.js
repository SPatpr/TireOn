// =============================================================
// Jármű-statisztika – nézet-modell (RPC-válasz → komponens-props)
//
// A get_vehicle_stats / get_vehicle_events RPC nyers adatot ad; ez a
// modul alakítja át a lib/vehicleStats.js tiszta függvényeinek és a
// components/stats/* komponenseknek a bemenetévé. Minden függvény
// tiszta (nincs React, nincs Supabase) → unit tesztelhető
// (__test__/vehicleStatsModel.test.js).
// =============================================================

import { formatDate, formatNumber, toDate } from "./format";
import {
  DAYS_PER_MONTH,
  DEFAULT_KM_THRESHOLDS,
  avgDailyKm,
  daysBetween,
  detectPressureLoss,
  inspectionCompliance,
  isTrailerType,
  predictReplacement,
  sortReplacements,
  wearOutlier,
  wearRateInRange,
} from "./vehicleStats";

const num = (v) => (v === null || v === undefined || v === "" || Number.isNaN(Number(v)) ? null : Number(v));

// ── Normalizálás ────────────────────────────────────────────

// A get_vehicle_stats válasza → egységes, camelCase alak
export const normalizeStats = (raw) => {
  const vehicle = raw?.vehicle ?? null;
  const tires = (raw?.tires ?? []).map((t) => ({
    position: t.position,
    tireId: t.id,
    mm: num(t.current_mm),
    bar: num(t.current_bar),
    hasDamage: !!t.has_damage,
    brand: t.brand ?? null,
    model: t.model ?? null,
    size: t.size ?? null,
    lastInspection: t.last_inspection_date ?? null,
  }));
  const measurements = (raw?.measurements ?? [])
    .filter((m) => m.position)
    .map((m) => ({
      position: m.position,
      tireId: m.tire_id,
      date: m.measured_at,
      mm: num(m.mm),
      bar: num(m.bar),
      km: num(m.km),
      sessionId: m.session_id ?? null,
    }));
  const sessions = (raw?.sessions ?? []).map((s) => ({
    id: s.id,
    date: s.date,
    km: num(s.km),
    positions: s.positions ?? 0,
    userName: s.user_name ?? null,
  }));
  const damage = (raw?.damage ?? []).map((d) => ({ type: "damage", position: d.position, date: d.date }));
  return {
    vehicle,
    intervalDays: num(raw?.settings?.inspection_interval_days) ?? 30,
    kmThresholds: {
      urgentKm: num(raw?.settings?.replacement_urgent_km) ?? DEFAULT_KM_THRESHOLDS.urgentKm,
      soonKm: num(raw?.settings?.replacement_soon_km) ?? DEFAULT_KM_THRESHOLDS.soonKm,
    },
    tires,
    measurements,
    sessions,
    damage,
  };
};

// Van-e km-óra (B3: a pótkocsinak típus alapján nincs)
export const hasOdometerFor = (vehicle) => !isTrailerType(vehicle?.type);

// Van-e egyáltalán mérési adat (üres állapot – új jármű)
export const hasAnyMeasurement = (model) =>
  model.measurements.length > 0 || model.tires.some((t) => t.mm !== null || t.bar !== null);

// Blueprint-bemenet: { [code]: { mm, bar } } – csak a layout pozíciói
export const blueprintTires = (model, layout) => {
  const out = {};
  model.tires.forEach((t) => {
    if (layout.labels[t.position] !== undefined && (t.mm !== null || t.bar !== null)) {
      out[t.position] = { mm: t.mm, bar: t.bar };
    }
  });
  return out;
};

// A layout pozícióira szűrt felszerelt abroncsok
export const layoutTires = (model, layout) =>
  model.tires.filter((t) => layout.labels[t.position] !== undefined);

// Pozíciónként a JELENLEG felszerelt abroncs mérései (C5)
const currentTireMeasurements = (model, position) => {
  const tire = model.tires.find((t) => t.position === position);
  if (!tire) return [];
  return model.measurements.filter((m) => m.tireId === tire.tireId);
};

// { [position]: tireId } – a trend-sorozatokhoz nem kell (A1: a pozíció
// teljes múltja), de a kopáshoz / predikcióhoz igen
export const currentTireIds = (model) =>
  Object.fromEntries(model.tires.map((t) => [t.position, t.tireId]));

// ── Összegzés kártya ────────────────────────────────────────

export const lastInspectionInfo = (model, now = new Date()) => {
  const dates = model.sessions.map((s) => toDate(s.date)).filter(Boolean);
  if (!dates.length) return { date: null, days: null, overdue: false, intervalDays: model.intervalDays };
  const last = new Date(Math.max(...dates.map((d) => d.getTime())));
  const days = Math.max(0, Math.floor(daysBetween(last, now)));
  return { date: last, days, overdue: days > model.intervalDays, intervalDays: model.intervalDays };
};

// ── Várható cserék ──────────────────────────────────────────

// Km-órás járműnél km alapú, pótkocsinál idő alapú (predictReplacement).
// A hátralévő km a jármű km-órájához képest számol – km-et nem
// "becsülünk" az eltelt napokból; a napi átlag-km csak a dátumhoz kell.
export const buildReplacementRows = (model, layout, critMm, now = new Date()) => {
  const hasOdometer = hasOdometerFor(model.vehicle);
  const dailyKm = hasOdometer ? avgDailyKm(model.measurements) : null;
  const nowKm = num(model.vehicle?.current_km);

  const rows = layoutTires(model, layout).map((tire) => {
    const ms = currentTireMeasurements(model, tire.position);
    const p = predictReplacement(ms, {
      crit: critMm, hasOdometer, nowKm, dailyKm, kmThresholds: model.kmThresholds, now,
    });
    return {
      ...p,
      currentMm: p.currentMm ?? tire.mm,
      code: tire.position,
      label: layout.labels[tire.position] ?? tire.position,
    };
  });
  return sortReplacements(rows);
};

// ── Kopási ütem ─────────────────────────────────────────────

// rate: mm / 1000 km (km-órás jármű) vagy mm / hó (pótkocsi)
export const buildWearRows = (model, layout, since) => {
  const perMonth = !hasOdometerFor(model.vehicle);
  const rows = layout.wheels.map((wh) => {
    const ms = currentTireMeasurements(model, wh.code);
    const r = ms.length ? wearRateInRange(ms, since, { useKm: !perMonth }) : null;
    let rate = null;
    if (r) {
      rate = perMonth
        ? (r.perDay !== null && r.perDay > 0 ? r.perDay * DAYS_PER_MONTH : null)
        : (r.per1000km !== null && r.per1000km > 0 ? r.per1000km : null);
    }
    return { code: wh.code, label: wh.label, rate };
  });
  const outlier = wearOutlier(rows.map((r) => ({ position: r.code, rate: r.rate })));
  return { rows, outlier, perMonth };
};

// ── Nyomásvesztés-gyanú ─────────────────────────────────────

// Pozíciónként a pozíció mérései (A1 – a pozíció múltja, mert a szelep /
// perem hibája a keréken jelentkezik). A layout sorrendjében.
export const buildPressureWarnings = (model, layout, now = new Date()) =>
  layout.wheels
    .map((wh) => {
      const r = detectPressureLoss(model.measurements.filter((m) => m.position === wh.code), now);
      return r ? { code: wh.code, label: wh.label, ...r } : null;
    })
    .filter(Boolean);

// ── Trend-sorozatok a TrendChart-hoz ────────────────────────

// seriesByPos: trendSeries() eredménye · selected: kiválasztott kódok
export const chartSeries = (seriesByPos, layout, selected) =>
  layout.wheels
    .filter((wh) => selected.includes(wh.code))
    .map((wh) => ({
      code: wh.code,
      label: wh.label,
      index: layout.indexOf(wh.code),
      points: seriesByPos[wh.code] ?? [],
    }));

// ── Idővonal ────────────────────────────────────────────────

// A3: késés és kimaradás az összes ellenőrzésből.
// Visszaad: { lateBySession: { [sessionId]: lateDays }, missed: [Date] }
export const complianceInfo = (model, now = new Date()) => {
  const sorted = [...model.sessions].sort((a, b) => toDate(a.date) - toDate(b.date));
  const c = inspectionCompliance(sorted.map((s) => s.date), model.intervalDays, now);
  const lateBySession = {};
  const missed = [];
  c.sessions.forEach((s, i) => {
    if (s.lateDays > 0 && sorted[i]) lateBySession[sorted[i].id] = s.lateDays;
    missed.push(...s.missedBefore);
  });
  missed.push(...c.trailingMissed);
  return { lateBySession, missed };
};

// Egy RPC-esemény → EventTimeline elem ({ key, type, date, meta, lateDays })
//   ctx: { t, labels, isTrailer, lateBySession }
export const timelineItem = (ev, { t, labels, isTrailer, lateBySession = {} }) => {
  const pos = (code) => labels[code] ?? code ?? "—";
  const parts = (...xs) => xs.filter((x) => x !== null && x !== undefined && x !== "").join(" · ");
  let meta = "";
  let lateDays = 0;

  switch (ev.type) {
    case "inspection": {
      const sessionId = String(ev.id ?? "").replace(/^i:/, "");
      lateDays = lateBySession[sessionId] ?? 0;
      meta = isTrailer
        ? t("stats.events.inspectionMetaTrailer", { n: ev.positions ?? 0 })
        : parts(ev.user_name, num(ev.km) !== null ? `${formatNumber(ev.km)} km` : null);
      break;
    }
    case "mount": {
      const tire = [ev.brand, ev.model, ev.size].filter(Boolean).join(" ");
      meta = parts(pos(ev.position), tire, num(ev.mm) !== null ? `${formatNumber(ev.mm, 1)} mm` : null);
      break;
    }
    case "unmount":
      meta = num(ev.mm) !== null
        ? t("stats.events.unmountMeta", { pos: pos(ev.position), mm: formatNumber(ev.mm, 1) })
        : pos(ev.position);
      break;
    case "rotation":
      meta = t("stats.events.rotationMeta", { from: pos(ev.from), to: pos(ev.to) });
      break;
    case "damage":
      meta = parts(pos(ev.position), ev.notes);
      break;
    default:
      meta = ev.notes ?? "";
  }

  return { key: String(ev.id), type: ev.type, date: toDate(ev.date), meta, lateDays };
};

export const missedItem = (date, t) => ({
  key: `missed:${toDate(date).getTime()}`,
  type: "missed",
  date: toDate(date),
  meta: t("stats.events.missedMeta", { date: formatDate(date) }),
  lateDays: 0,
});

// A kimaradt ellenőrzések beillesztése a (lapozott) szerveres listába.
//   serverItems: a már betöltött elemek (dátum szerint csökkenő)
//   exhausted:   a szerver minden elemet visszaadott-e
// Egy kimaradás akkor kerül be, ha az időtávon belül van, és nem régebbi
// a legrégebbi betöltött elemnél (különben a következő lapon jön).
export const mergeMissed = (serverItems, missedDates, { since, filter, exhausted, t }) => {
  if (filter !== "all" && filter !== "inspection") return serverItems;
  const inRange = missedDates.filter((d) => !since || toDate(d) >= since);
  const oldest = serverItems.length ? serverItems[serverItems.length - 1].date : null;
  const visible = inRange.filter((d) => exhausted || (oldest && toDate(d) >= oldest));
  return [...serverItems, ...visible.map((d) => missedItem(d, t))]
    .sort((a, b) => b.date - a.date);
};

export const missedInRange = (missedDates, since) =>
  missedDates.filter((d) => !since || toDate(d) >= since).length;
