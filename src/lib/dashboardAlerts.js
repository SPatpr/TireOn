// =============================================================
// A vezérlőpult riasztásai (FIX-26)
//
// Keréken legfeljebb EGY riasztás, a legsúlyosabb okkal; a lista súlyosság
// szerint rendezett, hogy a legsürgősebbek legyenek elöl:
//   1. sérült abroncs
//   2. kritikus profil ÉS nyomás
//   3. kritikus profilmélység (a legkopottabb elöl)
//   4. alacsony nyomás (a legalacsonyabb elöl)
//   5. szervizben lévő jármű
// A sorban a kerék pozíciója is látszik (pl. „LNF-421 · Bal első”).
// =============================================================

import { getTireStatusFromValue } from "../constants/tireConfig";
import { positionLabel } from "./positionLabel";

const RANK = { damaged: 0, both: 1, tread: 2, pressure: 3, maintenance: 4 };
const TITLE = {
  damaged: "Sérült abroncs",
  both: "Kritikus profil és nyomás",
  tread: "Kritikus profilmélység",
  pressure: "Alacsony nyomás",
  maintenance: "Szervizben",
};

const vehicleFields = (v) => ({
  vehicleId: v?.id,
  vehicleType: v?.type ?? "default",
  axleCount: v?.axle_count ?? null,
  twinWheels: v?.twin_wheels ?? false,
  axleConfig: v?.axle_config ?? null,
});

const num = (x) => (x == null || x === "" ? null : Number(x));

// mounted: felszerelt gumik (vehicle_id, position, current_mm, current_bar, has_damage)
// vehicles: a cég járművei (id, plate_number, type, status, …)
// Visszaad: { alerts (rendezve, mind), critical, damaged }
export const buildDashboardAlerts = (mounted, vehicles) => {
  const byId = new Map((vehicles ?? []).map((v) => [v.id, v]));
  const alerts = [];
  let critical = 0;
  let damaged = 0;

  for (const t of mounted ?? []) {
    const v = byId.get(t.vehicle_id);
    const type = v?.type ?? "default";
    const barCrit = getTireStatusFromValue(t.current_bar, "bar", type) === "critical";
    const mmCrit = getTireStatusFromValue(t.current_mm, "mm", type) === "critical";
    if (barCrit || mmCrit) critical++;
    if (t.has_damage) damaged++;

    const reason = t.has_damage
      ? "damaged"
      : barCrit && mmCrit
        ? "both"
        : mmCrit
          ? "tread"
          : barCrit
            ? "pressure"
            : null;
    if (!reason) continue;

    alerts.push({
      id: `tire-${t.vehicle_id}-${t.position}`,
      reason,
      severity: "critical",
      title: TITLE[reason],
      plate: v?.plate_number ?? "—",
      position: t.position ?? null,
      positionLabel: t.position ? positionLabel(t.position) : null,
      mm: num(t.current_mm),
      bar: num(t.current_bar),
      kind: "tire",
      ...vehicleFields(v),
    });
  }

  for (const v of vehicles ?? []) {
    if (v.status === "maintenance") {
      alerts.push({
        id: `svc-${v.id}`,
        reason: "maintenance",
        severity: "warning",
        title: TITLE.maintenance,
        plate: v.plate_number ?? "—",
        kind: "vehicle",
        ...vehicleFields(v),
      });
    }
  }

  const key = (a) =>
    a.reason === "pressure" ? (a.bar ?? Infinity) : (a.mm ?? Infinity);
  alerts.sort(
    (a, b) =>
      RANK[a.reason] - RANK[b.reason] ||
      key(a) - key(b) ||
      String(a.plate).localeCompare(String(b.plate)),
  );

  return { alerts, critical, damaged };
};
