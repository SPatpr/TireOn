// =============================================================
// Jelentés- és compliance-adatréteg (api/reportAPI.js, api/complianceAPI.js)
//
// Két dolgot fed le:
//   • a címzett-lista és e-mail validáció (tiszta függvények)
//   • az RPC-válasz normalizálása – kiemelten a Postgres időbélyegek
//     kezelése: a szerver időzóna NÉLKÜLI UTC értékeket ad vissza, az
//     idősor "bucket"-je pedig csak dátum. Ha ezt elrontjuk, a jelentés
//     dátumai csendben elcsúsznak.
// =============================================================

import { getDriverCompliance, cadenceMeta, CADENCES } from "../api/complianceAPI";
import { isValidEmail, parseRecipients, cadenceLabel } from "../api/reportAPI";
import { supabase } from "../lib/supabase";

// A ütem-feliratok i18n-ből jönnek (magyar az alapértelmezés)
jest.mock("@react-native-async-storage/async-storage", () =>
  require("@react-native-async-storage/async-storage/jest/async-storage-mock"),
);
require("../i18n");

jest.mock("../lib/supabase", () => ({
  supabase: { rpc: jest.fn(), from: jest.fn(), auth: {}, functions: { invoke: jest.fn() } },
}));

describe("parseRecipients", () => {
  it("vesszővel elválasztott listát bont fel, a felesleges szóközöket levágva", () => {
    expect(parseRecipients("a@b.hu, c@d.hu")).toEqual(["a@b.hu", "c@d.hu"]);
  });

  it("pontosvesszőt és sortörést is elfogad elválasztóként", () => {
    expect(parseRecipients("a@b.hu; c@d.hu\ne@f.hu")).toEqual(["a@b.hu", "c@d.hu", "e@f.hu"]);
  });

  it("kiszűri a duplikátumokat és az üres elemeket", () => {
    expect(parseRecipients("a@b.hu,,a@b.hu, ,c@d.hu")).toEqual(["a@b.hu", "c@d.hu"]);
  });

  it("üres/hiányzó bemenetre üres tömböt ad", () => {
    expect(parseRecipients("")).toEqual([]);
    expect(parseRecipients(null)).toEqual([]);
    expect(parseRecipients(undefined)).toEqual([]);
  });
});

describe("isValidEmail", () => {
  it("elfogadja a szabályos címet", () => {
    expect(isValidEmail("vezeto@ceg.hu")).toBe(true);
  });

  it("elutasítja a hiányos címet", () => {
    for (const bad of ["vezeto", "vezeto@", "@ceg.hu", "vezeto@ceg", "a b@ceg.hu"]) {
      expect(isValidEmail(bad)).toBe(false);
    }
  });
});

describe("cadence feliratok", () => {
  it("minden ütemhez van magyar felirat és ragozott alak", () => {
    for (const c of CADENCES) {
      expect(c.label).toBeTruthy();
      expect(c.perLabel).toBeTruthy();
      expect(c.fromWord).toBeTruthy();
      expect(c.periodWord).toBeTruthy();
    }
  });

  it("a 'hét' ragozása eltér a többitől – nem toldalékolással készül", () => {
    expect(cadenceMeta("weekly").fromWord).toBe("hétből");
    expect(cadenceMeta("weekly").perLabel).toBe("hetente");
  });

  it("ismeretlen ütemre a napi alapértelmezésre esik vissza", () => {
    expect(cadenceMeta("ismeretlen").key).toBe("daily");
    expect(cadenceLabel("ismeretlen")).toBe("Időszaki");
  });
});

describe("getDriverCompliance – RPC-válasz normalizálása", () => {
  beforeEach(() => jest.clearAllMocks());

  const RPC_RESULT = {
    cadence: "daily",
    periods: 30,
    period_from: "2026-08-02 00:00:00",
    period_to: "2026-08-31 09:00:00",
    totals: {
      staff: 2,
      active_staff: 1,
      silent_staff: 1,
      inspections: 11,
      avg_compliance_rate: 25,
    },
    staff: [
      {
        id: "d1",
        full_name: "Teszt Elek",
        role: "driver",
        plate: "ABC-123",
        inspection_count: 0,
        active_periods: 0,
        expected_periods: 30,
        compliance_rate: 0,
        last_upload: null,
        days_since_last: null,
        status: "critical",
      },
    ],
    timeline: [{ bucket: "2026-08-02", count: 3, drivers: 1 }],
  };

  it("a szerver mezőneveit a UI alakjára képezi", async () => {
    supabase.rpc.mockResolvedValue({ data: RPC_RESULT, error: null });

    const res = await getDriverCompliance("daily");

    expect(supabase.rpc).toHaveBeenCalledWith("get_driver_compliance", {
      p_cadence: "daily",
      p_periods: null,
    });
    expect(res.totals.activeStaff).toBe(1);
    expect(res.totals.avgRate).toBe(25);
    expect(res.staff[0].name).toBe("Teszt Elek");
    expect(res.staff[0].rate).toBe(0);
  });

  it("az időzóna nélküli szerver-időbélyeget UTC-ként értelmezi", async () => {
    supabase.rpc.mockResolvedValue({ data: RPC_RESULT, error: null });

    const res = await getDriverCompliance("daily");

    expect(res.periodFrom.toISOString()).toBe("2026-08-02T00:00:00.000Z");
    expect(res.periodTo.toISOString()).toBe("2026-08-31T09:00:00.000Z");
  });

  it("a CSAK DÁTUM formájú idősor-bucketet is helyesen alakítja", async () => {
    supabase.rpc.mockResolvedValue({ data: RPC_RESULT, error: null });

    const res = await getDriverCompliance("daily");

    // Naiv "érték + Z" összefűzéssel ez Invalid Date lenne
    expect(res.timeline[0].bucket).toBeInstanceOf(Date);
    expect(res.timeline[0].bucket.toISOString()).toBe("2026-08-02T00:00:00.000Z");
  });

  it("a hiányzó dátumból null lesz, nem Invalid Date", async () => {
    supabase.rpc.mockResolvedValue({ data: RPC_RESULT, error: null });

    const res = await getDriverCompliance("daily");
    expect(res.staff[0].lastUpload).toBeNull();
  });

  it("üres válasz esetén sem omlik össze", async () => {
    supabase.rpc.mockResolvedValue({ data: null, error: null });

    const res = await getDriverCompliance("weekly");
    expect(res.staff).toEqual([]);
    expect(res.timeline).toEqual([]);
    expect(res.totals.staff).toBe(0);
    expect(res.periods).toBe(12); // a heti ütem alapértelmezése
  });

  it("az RPC hibáját beszédes hibaüzenettel dobja tovább", async () => {
    supabase.rpc.mockResolvedValue({
      data: null,
      error: { message: "Ez a kimutatás csak a cégvezetés számára érhető el!" },
    });

    await expect(getDriverCompliance("daily")).rejects.toThrow("csak a cégvezetés");
  });
});
