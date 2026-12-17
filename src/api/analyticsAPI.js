// =============================================================
// Flotta-analitika (Statisztika képernyő) adat-rétege.
//
// A get_fleet_analytics() Postgres RPC-t hívja, amely az inspections
// idősorból lineáris regresszióval kopás-predikciót, valamint a flotta
// egészség-pontszámát és állapot-megoszlását számolja (roadmap #2).
// Minden company_id-re szűrve, RLS-konform (SECURITY INVOKER RPC).
//
// A képernyő saját mockData-jával AZONOS alakra normalizáljuk a választ,
// hogy a UI változtatás nélkül fogyaszthassa (dark triád színek).
// =============================================================

import { supabase } from "../lib/supabase";
import { positionLabel } from "../lib/positionLabel";

// Sötét kártya-/jelvényszínek + bright előtér-párok (AnalyticsScreen paletta)
const BRONZE = "#42290a", BRONZE_BRIGHT = "#ffb648";
const BURGUNDY = "#420a23", BURGUNDY_BRIGHT = "#ff5169";
const OLIVE = "#23420a", OLIVE_BRIGHT = "#36e2c6";

const STATUS_META = {
  good: { label: "Megfelelő", dark: OLIVE, bright: OLIVE_BRIGHT, icon: "check-circle" },
  warning: { label: "Korrigálandó", dark: BRONZE, bright: BRONZE_BRIGHT, icon: "alert" },
  critical: { label: "Kritikus", dark: BURGUNDY, bright: BURGUNDY_BRIGHT, icon: "alert-octagon" },
};

// Pozíció-kód → magyar felirat (a blueprintekével egyező, pótkocsi-kódokkal is – FIX-65)
const posLabel = positionLabel;

export async function getFleetAnalytics() {
  const { data, error } = await supabase.rpc("get_fleet_analytics");
  if (error) throw new Error(error.message || "Az analitika lekérése sikertelen.");

  const sb = data?.status_breakdown ?? { good: 0, warning: 0, critical: 0, damaged: 0 };

  const statusBreakdown = ["good", "warning", "critical"].map((key) => ({
    key,
    label: STATUS_META[key].label,
    count: sb[key] ?? 0,
    dark: STATUS_META[key].dark,
    bright: STATUS_META[key].bright,
    icon: STATUS_META[key].icon,
  }));

  const upcomingReplacements = (data?.upcoming_replacements ?? []).map((r) => ({
    id: String(r.id),
    plate: r.plate ?? "—",
    position: posLabel(r.position),
    // Nyers értékek a mini kerékjelölőhöz és a szűrőhöz (az RPC már adja)
    positionCode: r.position ?? null,
    vehicleType: r.vehicle_type ?? null,
    urgencyLevel: r.urgency_level ?? null,
    treadMm: r.tread_mm != null ? Number(r.tread_mm) : null,
    // KM ALAPÚ (km-órás jármű): method "km", km_left / at_km;
    // pótkocsi: method "time", days_left. A dátum mindkettőnél becslés.
    method: r.method ?? "time",
    dueInKm: r.km_left != null ? Number(r.km_left) : null,
    atKm: r.at_km != null ? Number(r.at_km) : null,
    dueDate: r.due_date ?? null,
    daysLeft: r.days_left ?? null,
    isNow: r.urgency_level === "now",
    urgency: r.urgency ?? "good",
  }));

  const frequentDamageSpots = (data?.frequent_damage_spots ?? []).map((d, i) => ({
    id: `d${i}`,
    position: posLabel(d.position),
    positionCode: d.position ?? null,
    count: d.count ?? 0,
  }));

  const urgentAlerts = (data?.urgent_alerts ?? []).map((a, i) => ({
    id: `alert-${i}`,
    title: a.title ?? "Riasztás",
    plate: a.plate ?? "—",
    vehicleId: a.vehicle_id ?? null,
  }));

  return {
    fleetHealthScore: data?.fleet_health_score ?? 0,
    totalTires: data?.total_tires ?? 0,
    statusBreakdown,
    urgentAlerts,
    upcomingReplacements,
    replacementCounts: data?.replacement_counts ?? null, // teljes darabszám szintenként
    frequentDamageSpots,
    damagedCount: sb.damaged ?? 0,
  };
}
