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
  // Elmaradt adatfeltöltés – emlékeztető push a sofőröknek (pg_cron küldi).
  // A türelmi idő napokban: ennyi kihagyás után szól a rendszer.
  upload_reminder_enabled: true,
  upload_reminder_days: 1,
};

// A tulajdonos által állítható türelmi idők (nap)
export const REMINDER_DAY_OPTIONS = [1, 3, 7];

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
