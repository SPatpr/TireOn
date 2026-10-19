// =============================================================
// Cég-szintű beállítások (company_settings) API-ja.
//
// A jogosultság-mátrixot (ki mit csinálhat) és a globális
// kapcsolókat tárolja. Olvasni minden cégtag tud (a kliens ez
// alapján rejti/mutatja a gombokat), ÍRNI viszont kizárólag az
// 'owner' szerepkör (a Supabase RLS kényszeríti ki).
// =============================================================

import { getTireStatusFromValue } from "../constants/tireConfig";
import { DEFAULT_COMPANY_SETTINGS } from "../lib/permissions";
import { supabase } from "../lib/supabase";
import { log } from "../lib/logger";

const resolveCompanyId = async (companyId) => {
  if (companyId) return companyId;
  const {
    data: { user },
    error: authError,
  } = await supabase.auth.getUser();
  if (authError || !user) throw new Error("Nem vagy bejelentkezve!");

  const { data: profile, error } = await supabase
    .from("profiles")
    .select("company_id")
    .eq("id", user.id)
    .single();
  if (error || !profile?.company_id)
    throw new Error("Nincs cég rendelve ehhez a fiókhoz!");
  return profile.company_id;
};

// A cég beállításainak beolvasása (hiány esetén az alapértékek)
export const getCompanySettings = async (companyId = null) => {
  try {
    const cid = await resolveCompanyId(companyId);
    const { data, error } = await supabase
      .from("company_settings")
      .select("company_id, manager_can_edit_drivers, admin_can_add_vehicle, drivers_can_view_warehouse, "
      + "upload_reminder_enabled, upload_reminder_days")
      .eq("company_id", cid)
      .maybeSingle();

    if (error) throw error;
    return { ...DEFAULT_COMPANY_SETTINGS, ...(data ?? {}) };
  } catch (error) {
    log.error("getCompanySettings Error", error);
    // Biztonságos visszaesés: a legszigorúbb (alap) beállítások
    return DEFAULT_COMPANY_SETTINGS;
  }
};

// ─────────────────────────────────────────────────────────────
// KEZDŐLAP MINI-STATISZTIKA – összevont lekérdezés
//
// Egy körben (Promise.all) hozza a 3 kártya adatát:
//   • flotta: összes + aktív jármű
//   • kritikus kerekek: felszerelt gumik, amelyek a tireConfig
//     küszöbei szerint PIROS állapotúak (bar VAGY mm alapján)
//   • raktárkészlet: szabad (vehicle_id IS NULL, stored) gumik
// Minden szigorúan a saját cégre (company_id) szűrve.
// ─────────────────────────────────────────────────────────────
export const getHomeStats = async (companyId = null) => {
  try {
    const cid = await resolveCompanyId(companyId);

    const [vehiclesRes, tiresRes, stockRes] = await Promise.all([
      supabase
        .from("vehicles")
        .select("id, type, status")
        .eq("company_id", cid),
      supabase
        .from("tires")
        .select("vehicle_id, current_bar, current_mm, status")
        .eq("company_id", cid)
        .eq("status", "mounted")
        .not("vehicle_id", "is", null),
      supabase
        .from("tires")
        .select("id", { count: "exact", head: true })
        .eq("company_id", cid)
        .eq("status", "stored")
        .is("vehicle_id", null),
    ]);

    if (vehiclesRes.error) throw vehiclesRes.error;
    if (tiresRes.error) throw tiresRes.error;
    if (stockRes.error) throw stockRes.error;

    const vehicles = vehiclesRes.data ?? [];
    const mounted  = tiresRes.data ?? [];

    // Járműtípus-térkép a helyes küszöbökhöz (truck vs. trailer vs. car)
    const typeById = new Map(vehicles.map((v) => [v.id, v.type ?? "default"]));

    // Kritikus, ha a nyomás VAGY a profilmélység a piros sávban van
    const criticalTires = mounted.filter((t) => {
      const type = typeById.get(t.vehicle_id) ?? "default";
      return (
        getTireStatusFromValue(t.current_bar, "bar", type) === "critical" ||
        getTireStatusFromValue(t.current_mm, "mm", type) === "critical"
      );
    }).length;

    return {
      vehiclesTotal:  vehicles.length,
      vehiclesActive: vehicles.filter((v) => v.status === "active").length,
      criticalTires,
      mountedTires:   mounted.length,
      stockTires:     stockRes.count ?? 0,
    };
  } catch (error) {
    log.error("getHomeStats Error", error);
    throw error;
  }
};

// ─────────────────────────────────────────────────────────────
// VEZETŐI DASHBOARD – összevont, valós lekérdezés (admin/manager/owner)
//
// Egy körben visszaadja:
//   • jármű KPI:  összes + aktív (üzemképes)
//   • sofőr KPI:  összes + aktív
//   • riasztások: kritikus nyomás/profil, sérült abroncs, szervizben lévő
//                 jármű – rendszámmal + navigációhoz szükséges adatokkal
//   • mai összesítő: ma rögzített ellenőrzések, felszerelt gumik, raktárkészlet
// Minden szigorúan a saját cégre (company_id) szűrve.
// ─────────────────────────────────────────────────────────────
export const getManagerDashboard = async (companyId = null) => {
  try {
    const cid = await resolveCompanyId(companyId);
    const todayStart = new Date();
    todayStart.setHours(0, 0, 0, 0);

    const [vehiclesRes, tiresRes, driversRes, stockRes] = await Promise.all([
      supabase
        .from("vehicles")
        .select("id, plate_number, type, status, axle_count, twin_wheels, axle_config")
        .eq("company_id", cid),
      supabase
        .from("tires")
        .select("vehicle_id, current_bar, current_mm, has_damage, position, status")
        .eq("company_id", cid)
        .eq("status", "mounted")
        .not("vehicle_id", "is", null),
      supabase
        .from("profiles")
        .select("id, status")
        .eq("company_id", cid)
        .eq("role", "driver"),
      supabase
        .from("tires")
        .select("id", { count: "exact", head: true })
        .eq("company_id", cid)
        .eq("status", "stored")
        .is("vehicle_id", null),
    ]);

    if (vehiclesRes.error) throw vehiclesRes.error;
    if (tiresRes.error) throw tiresRes.error;
    if (driversRes.error) throw driversRes.error;
    if (stockRes.error) throw stockRes.error;

    const vehicles = vehiclesRes.data ?? [];
    const mounted = tiresRes.data ?? [];
    const drivers = driversRes.data ?? [];
    const vehicleById = new Map(vehicles.map((v) => [v.id, v]));

    // Mai ellenőrzések a cég járműveire (inspections nincs company_id-vel,
    // ezért a cég jármű-id-jaira szűrünk)
    let inspectionsToday = 0;
    const vehicleIds = vehicles.map((v) => v.id);
    if (vehicleIds.length) {
      const { count } = await supabase
        .from("inspections")
        .select("id", { count: "exact", head: true })
        .in("vehicle_id", vehicleIds)
        .gte("measured_at", todayStart.toISOString());
      inspectionsToday = count ?? 0;
    }

    // --- Riasztások összeállítása ---
    const alerts = [];
    let critical = 0;
    let damaged = 0;

    for (const t of mounted) {
      const v = vehicleById.get(t.vehicle_id);
      const type = v?.type ?? "default";
      const plate = v?.plate_number ?? "—";
      const barCrit = getTireStatusFromValue(t.current_bar, "bar", type) === "critical";
      const mmCrit = getTireStatusFromValue(t.current_mm, "mm", type) === "critical";

      if (barCrit || mmCrit) {
        critical++;
        alerts.push({
          id: `crit-${t.vehicle_id}-${t.position}`,
          severity: "critical",
          title: barCrit ? "Alacsony nyomás" : "Kritikus profilmélység",
          plate,
          vehicleId: t.vehicle_id,
          vehicleType: type,
          axleCount: v?.axle_count ?? null,
          twinWheels: v?.twin_wheels ?? false,
          axleConfig: v?.axle_config ?? null,
          kind: "tire",
        });
      }
      if (t.has_damage) {
        damaged++;
        alerts.push({
          id: `dmg-${t.vehicle_id}-${t.position}`,
          severity: "critical",
          title: "Sérült abroncs",
          plate,
          vehicleId: t.vehicle_id,
          vehicleType: type,
          axleCount: v?.axle_count ?? null,
          twinWheels: v?.twin_wheels ?? false,
          axleConfig: v?.axle_config ?? null,
          kind: "tire",
        });
      }
    }

    for (const v of vehicles) {
      if (v.status === "maintenance") {
        alerts.push({
          id: `svc-${v.id}`,
          severity: "warning",
          title: "Szervizben",
          plate: v.plate_number ?? "—",
          vehicleId: v.id,
          vehicleType: v.type,
          axleCount: v.axle_count ?? null,
          twinWheels: v.twin_wheels ?? false,
          axleConfig: v.axle_config ?? null,
          kind: "vehicle",
        });
      }
    }

    return {
      companyId: cid,
      vehicles: {
        total: vehicles.length,
        active: vehicles.filter((v) => v.status === "active").length,
      },
      drivers: {
        total: drivers.length,
        active: drivers.filter((d) => d.status === "active").length,
      },
      tires: { mounted: mounted.length, stock: stockRes.count ?? 0, critical, damaged },
      inspectionsToday,
      alerts: alerts.slice(0, 6),
    };
  } catch (error) {
    log.error("getManagerDashboard Error", error);
    throw error;
  }
};

// Admin Központ darabszámok – szigorúan a saját cég adataira szűrve.
// A head:true + count:'exact' csak a darabszámot kéri le (gyors).
export const getAdminCounts = async (companyId = null) => {
  try {
    const cid = await resolveCompanyId(companyId);

    const countOf = async (builderFn) => {
      const { count, error } = await builderFn();
      if (error) throw error;
      return count ?? 0;
    };

    const [vehicles, warehouse, drivers, management] = await Promise.all([
      countOf(() =>
        supabase.from("vehicles").select("id", { count: "exact", head: true })
          .eq("company_id", cid)),
      countOf(() =>
        supabase.from("tires").select("id", { count: "exact", head: true })
          .eq("company_id", cid).is("vehicle_id", null)),
      countOf(() =>
        supabase.from("profiles").select("id", { count: "exact", head: true })
          .eq("company_id", cid).eq("role", "driver")),
      countOf(() =>
        supabase.from("profiles").select("id", { count: "exact", head: true })
          .eq("company_id", cid).in("role", ["owner", "admin", "manager"])),
    ]);

    return { vehicles, warehouse, drivers, management };
  } catch (error) {
    log.error("getAdminCounts Error", error);
    return { vehicles: 0, warehouse: 0, drivers: 0, management: 0 };
  }
};

// Beállítások mentése – RLS dönti el, hogy a hívó owner-e
export const updateCompanySettings = async (patch) => {
  try {
    const {
      data: { user },
      error: authError,
    } = await supabase.auth.getUser();
    if (authError || !user) throw new Error("Nem vagy bejelentkezve!");

    const { data: profile, error: profileError } = await supabase
      .from("profiles")
      .select("company_id, role")
      .eq("id", user.id)
      .single();
    if (profileError || !profile) throw new Error("Profil nem található!");
    if (profile.role !== "owner")
      throw new Error("Csak a tulajdonos módosíthatja a cég beállításait!");

    const row = {
      company_id: profile.company_id,
      ...patch,
      updated_at: new Date(),
    };

    const { data, error } = await supabase
      .from("company_settings")
      .upsert(row, { onConflict: "company_id" })
      .select("company_id, manager_can_edit_drivers, admin_can_add_vehicle, drivers_can_view_warehouse, "
      + "upload_reminder_enabled, upload_reminder_days")
      .single();

    if (error) throw error;
    return data;
  } catch (error) {
    log.error("updateCompanySettings Error", error);
    throw error;
  }
};
