// =============================================================
// Szerepkör-rétegek (lib/permissions.js)
//
// A négy szint hierarchikus: owner(4) > admin(3) > manager(2) > driver(1),
// és minden szint tartalmazza az alatta lévő jogait.
//
// Ezek a függvények a FELÜLETET vezérlik; a tényleges védelmet az RLS és a
// prevent_profile_priv_escalation trigger adja. A tesztek ezért arra
// koncentrálnak, hogy a kliens NE kínáljon fel olyat, amit a szerver
// úgyis elutasítana – és főleg, hogy ne mossa el a szintek határát.
// =============================================================

import {
  ALL_ROLES,
  DEFAULT_COMPANY_SETTINGS,
  INSPECTION_INTERVAL_OPTIONS,
  ROLE_RANK,
  assignableRoles,
  canAddVehicle,
  canDeleteVehicle,
  canEditCompanySettings,
  canEditEmployee,
  canEditVehicle,
  canManageWarehouse,
  canScheduleReports,
  canViewWarehouse,
  isAdminLevel,
  isDriver,
  isManagerLevel,
  isOwner,
  rankOf,
} from "../lib/permissions";

describe("rang – a hierarchia egyetlen igazságforrása", () => {
  it("a négy szint szigorúan növekvő sorrendben áll", () => {
    expect(rankOf("driver")).toBeLessThan(rankOf("manager"));
    expect(rankOf("manager")).toBeLessThan(rankOf("admin"));
    expect(rankOf("admin")).toBeLessThan(rankOf("owner"));
  });

  it("az ismeretlen/hiányzó szerepkör rangja 0 (semmit nem szabad)", () => {
    expect(rankOf(undefined)).toBe(0);
    expect(rankOf(null)).toBe(0);
    expect(rankOf("vendég")).toBe(0);
  });

  it("a rang-tábla és a szerepkör-lista fedi egymást", () => {
    expect(Object.keys(ROLE_RANK).sort()).toEqual([...ALL_ROLES].sort());
  });
});

describe("szerepkör-felismerés", () => {
  it("az isManagerLevel a teljes cégvezetésre igaz, a sofőrre nem", () => {
    expect(isManagerLevel("owner")).toBe(true);
    expect(isManagerLevel("admin")).toBe(true);
    expect(isManagerLevel("manager")).toBe(true);
    expect(isManagerLevel("driver")).toBe(false);
  });

  it("az isAdminLevel a managert már kizárja", () => {
    expect(isAdminLevel("owner")).toBe(true);
    expect(isAdminLevel("admin")).toBe(true);
    expect(isAdminLevel("manager")).toBe(false);
  });

  it("az isOwner és az isDriver a két szélső szintet fogja meg", () => {
    expect(isOwner("owner")).toBe(true);
    expect(isOwner("admin")).toBe(false);
    expect(isDriver("driver")).toBe(true);
  });

  it("egy szerepkör sem lehet egyszerre sofőr és vezetés", () => {
    for (const role of ALL_ROLES) {
      expect(isDriver(role) && isManagerLevel(role)).toBe(false);
    }
  });
});

describe("owner-kizárólagos: a CÉG szintje", () => {
  it("a cég-beállításokat és a jelentés-ütemezést csak a tulajdonos éri el", () => {
    expect(canEditCompanySettings("owner")).toBe(true);
    expect(canScheduleReports("owner")).toBe(true);
    for (const role of ["admin", "manager", "driver"]) {
      expect(canEditCompanySettings(role)).toBe(false);
      expect(canScheduleReports(role)).toBe(false);
    }
  });
});

describe("admin: teljes operatív jog", () => {
  it("járművet felvenni és törölni admin szinttől lehet", () => {
    expect(canAddVehicle("owner")).toBe(true);
    expect(canAddVehicle("admin")).toBe(true);
    expect(canAddVehicle("manager")).toBe(false);
    expect(canAddVehicle("driver")).toBe(false);
    expect(canDeleteVehicle("manager")).toBe(false);
  });

  it("az admin operatív joga NEM kapcsolható ki cég-beállítással", () => {
    // A korábbi admin_can_add_vehicle kapcsoló elmosta az admin és a
    // manager közti határt – a szint definíciója most már fix.
    expect(canAddVehicle("admin", { admin_can_add_vehicle: false })).toBe(true);
  });
});

describe("manager: telephely szint", () => {
  it("meglévő járművet szerkeszthet (hogy melyiket, azt a szerver dönti)", () => {
    expect(canEditVehicle("manager")).toBe(true);
    expect(canEditVehicle("driver")).toBe(false);
  });

  it("sofőrt csak akkor szerkeszthet, ha a cég engedi", () => {
    expect(canEditEmployee("manager", "driver", { manager_can_edit_drivers: true })).toBe(true);
    expect(canEditEmployee("manager", "driver", { manager_can_edit_drivers: false })).toBe(false);
  });
});

describe("driver: kizárólag a saját járműve", () => {
  it("semmilyen vezetői műveletet nem végezhet", () => {
    expect(canAddVehicle("driver")).toBe(false);
    expect(canEditVehicle("driver")).toBe(false);
    expect(canManageWarehouse("driver")).toBe(false);
    expect(canEditCompanySettings("driver")).toBe(false);
    for (const target of ALL_ROLES) {
      expect(canEditEmployee("driver", target)).toBe(false);
    }
  });

  it("a raktárt alapból nem látja, de a cég megnyithatja neki", () => {
    expect(DEFAULT_COMPANY_SETTINGS.drivers_can_view_warehouse).toBe(false);
    expect(canViewWarehouse("driver", { drivers_can_view_warehouse: false })).toBe(false);
    expect(canViewWarehouse("driver", { drivers_can_view_warehouse: true })).toBe(true);
  });

  it("ha látja is a raktárt, módosítani akkor sem tudja", () => {
    expect(canViewWarehouse("driver", { drivers_can_view_warehouse: true })).toBe(true);
    expect(canManageWarehouse("driver")).toBe(false);
  });
});

describe("jogosultság-emelés elleni védelem", () => {
  it("senki nem szerkesztheti a vele AZONOS szintű munkatársat", () => {
    for (const role of ALL_ROLES) {
      expect(canEditEmployee(role, role)).toBe(false);
    }
  });

  it("senki nem szerkesztheti a nála MAGASABB szintűt", () => {
    expect(canEditEmployee("admin", "owner")).toBe(false);
    expect(canEditEmployee("manager", "admin")).toBe(false);
    expect(canEditEmployee("manager", "owner")).toBe(false);
  });

  it("a tulajdonos mindenki mást szerkeszthet", () => {
    for (const target of ["admin", "manager", "driver"]) {
      expect(canEditEmployee("owner", target)).toBe(true);
    }
  });

  it("az engedékeny cég-beállítás sem nyit utat felfelé", () => {
    const permissive = { manager_can_edit_drivers: true };
    expect(canEditEmployee("manager", "manager", permissive)).toBe(false);
    expect(canEditEmployee("manager", "admin", permissive)).toBe(false);
    expect(canEditEmployee("manager", "owner", permissive)).toBe(false);
  });
});

describe("assignableRoles – mit ajánlhat fel a felület", () => {
  it("mindig szigorúan a saját rang alatti szinteket adja", () => {
    expect(assignableRoles("owner")).toEqual(["admin", "manager", "driver"]);
    expect(assignableRoles("admin")).toEqual(["manager", "driver"]);
    expect(assignableRoles("manager")).toEqual(["driver"]);
    expect(assignableRoles("driver")).toEqual([]);
  });

  it("ismeretlen szerepkörnél semmit nem ajánl fel", () => {
    expect(assignableRoles(null)).toEqual([]);
  });

  it("a felkínált szintek egyike sem éri el a saját rangot", () => {
    for (const role of ALL_ROLES) {
      for (const target of assignableRoles(role)) {
        expect(rankOf(target)).toBeLessThan(rankOf(role));
      }
    }
  });
});

describe("alapértelmezett cég-beállítások", () => {
  it("az emlékeztető alapból aktív, és választható gyakorisághoz igazodik", () => {
    expect(DEFAULT_COMPANY_SETTINGS.upload_reminder_enabled).toBe(true);
    expect(INSPECTION_INTERVAL_OPTIONS).toContain(DEFAULT_COMPANY_SETTINGS.inspection_interval_days);
  });
});

// =============================================================
// Sofőrök beosztása (jármű ↔ sofőr) – a manager_can_edit_drivers kapcsoló
// a sofőr adatai mellett a beosztást is védi (2026-12-10)
// =============================================================
