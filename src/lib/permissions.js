// =============================================================
// Szerepkör- és jogosultság-segédfüggvények (kliensoldal)
//
// A tényleges biztonságot a Supabase RLS adja; ezek a függvények
// a felület (gombok, navigáció) megjelenítését/elrejtését vezérlik.
// MINDEN itt lévő szabálynak van szerveroldali párja – ha a kettő
// eltér, a szerver dönt.
//
// ─────────────────────────────────────────────────────────────
// A NÉGY SZINT (hierarchikus: minden szint tartalmazza az alatta lévőt)
//
//   owner   (4) – a CÉG gazdája: előfizetés, jogosultsági mátrix,
//                 jelentés-ütemezés, tulajdonos-átadás. Cégenként egy.
//                 Az admin operatív jogait is megkapja – enélkül a
//                 frissen regisztrált cégalapító semmit nem tudna csinálni.
//   admin   (3) – teljes OPERATÍV jog a cégen belül: flotta, személyzet,
//                 raktár. A cég-szintű beállításokhoz nem nyúl.
//   manager (2) – TELEPHELY szint: a hozzá rendelt járművek és azok
//                 sofőrjei. Vezetőt nem vesz fel, járművet nem hoz létre
//                 és nem töröl.
//   driver  (1) – kizárólag a SAJÁT járműve, kizárólag mérésrögzítés.
//
// A hatókör (mely járművek tartoznak a managerhez) a driver_vehicles
// kapcsolótáblából jön. Akinek nincs hozzárendelése, annál a szűkítés
// nem lép életbe – így a bevezetés senkit nem zárt ki.
// ─────────────────────────────────────────────────────────────

// A rang EGYETLEN igazságforrása. Szerveroldali párja: public.role_rank()
export const ROLE_RANK = { owner: 4, admin: 3, manager: 2, driver: 1 };

export const ALL_ROLES = ["owner", "admin", "manager", "driver"];

export const rankOf = (role) => ROLE_RANK[role] ?? 0;

export const DEFAULT_COMPANY_SETTINGS = {
  // A manager a hozzá rendelt sofőröket szerkesztheti-e
  manager_can_edit_drivers: true,
  // A sofőr láthatja-e a raktárkészletet (alapból nem – "csak a saját járműve")
  drivers_can_view_warehouse: false,
  // Emlékeztető push a sofőröknek (pg_cron küldi); az időpontját az
  // inspection_interval_days adja (lib/inspectionDue.js)
  upload_reminder_enabled: true,
  // Jármű-statisztika láthatósága (owner/admin mindig látja)
  stats_visible_to_managers: false,
  stats_visible_to_drivers: false,
  // Elvárt ellenőrzési gyakoriság (nap) – "lejárt" és kimaradt ellenőrzés
  inspection_interval_days: 30,
  // Km alapú csere-előrejelzés határai (km-órás járműveknél)
  replacement_urgent_km: 5000,
  replacement_soon_km: 20000,
};

// A tulajdonos által választható km-határok
export const URGENT_KM_OPTIONS = [2000, 5000, 10000];
export const SOON_KM_OPTIONS = [10000, 20000, 30000, 50000];

// A tulajdonos által választható ellenőrzési gyakoriságok (nap)
export const INSPECTION_INTERVAL_OPTIONS = [7, 14, 30, 60, 90];

// ── Szerepkör-felismerés ────────────────────────────────────
export const isOwner = (role) => role === "owner";
export const isDriver = (role) => role === "driver";

// Cégvezetés (manager és felette) – ez nyitja az adminisztrációs felületeket
export const isManagerLevel = (role) => rankOf(role) >= 2;

// Teljes operatív jog (admin és felette)
export const isAdminLevel = (role) => rankOf(role) >= 3;

// ── owner-kizárólagos: a CÉG szintje ────────────────────────
export const canEditCompanySettings = (role) => rankOf(role) >= 4;
export const canScheduleReports = (role) => rankOf(role) >= 4;
export const canTransferOwnership = (role) => rankOf(role) >= 4;

// ── admin+: a flotta ÖSSZETÉTELÉNEK módosítása ──────────────
// Jármű felvétele/törlése az egész céget érinti, ezért nem telephely-szintű.
export const canAddVehicle = (role) => rankOf(role) >= 3;
export const canDeleteVehicle = (role) => rankOf(role) >= 3;

// ── manager+: a hatókörébe tartozó jármű szerkesztése ───────
// Hogy MELYIK járműre igaz, azt a szerver dönti (can_manage_vehicle).
export const canEditVehicle = (role) => rankOf(role) >= 2;

// ── Személyzet ──────────────────────────────────────────────
// Csak NÁLAD SZIGORÚAN ALACSONYABB rangú munkatárs szerkeszthető –
// ez zárja ki a jogosultság-emelést (szerveroldali párja a
// prevent_profile_priv_escalation trigger).
export const canEditEmployee = (role, targetRole, settings = DEFAULT_COMPANY_SETTINGS) => {
  if (rankOf(role) < 2) return false;
  if (rankOf(targetRole) >= rankOf(role)) return false;
  // A manager sofőr-szerkesztése cégenként kikapcsolható
  if (role === "manager" && targetRole === "driver") {
    return !!settings.manager_can_edit_drivers;
  }
  return true;
};

// Milyen szerepkörre hívhat meg / léptethet elő valakit?
// Mindig szigorúan a saját rangja ALATT.
export const assignableRoles = (role) =>
  ALL_ROLES.filter((r) => rankOf(r) < rankOf(role));

// ── Raktár ──────────────────────────────────────────────────
// Vezetés mindig; a sofőr csak ha a cég engedi (alapból nem)
export const canViewWarehouse = (role, settings = DEFAULT_COMPANY_SETTINGS) => {
  if (rankOf(role) >= 2) return true;
  return !!settings.drivers_can_view_warehouse;
};

// Bevételezés / raktárkészlet módosítása – a sofőr soha
export const canManageWarehouse = (role) => rankOf(role) >= 2;

// ── Jármű-statisztika ───────────────────────────────────────
// Szerveroldali párja: public.can_view_vehicle_stats(p_vehicle_id) –
// a get_vehicle_stats / get_vehicle_events RPC-k ezzel kezdenek.
//
// A JÁRMŰ-szintű hatókört (a managerhez rendelt járművek, a sofőr saját
// járműve) a kliens nem számolja újra: a járműlistát már az RLS
// (can_see_vehicle) szűri, így ami a listában van, az a hatókörben van.
// Ezért itt elég a szerepkör + a cég flagje; az `isOwnVehicle` a sofőr
// esetén opcionális szigorítás (pl. ha a hívó tudja, hogy nem a sajátja).
export const canViewVehicleStats = (
  role,
  settings = DEFAULT_COMPANY_SETTINGS,
  { isOwnVehicle = true } = {},
) => {
  if (rankOf(role) >= 3) return true;
  if (role === "manager") return !!settings?.stats_visible_to_managers;
  if (role === "driver") return !!settings?.stats_visible_to_drivers && !!isOwnVehicle;
  return false;
};
