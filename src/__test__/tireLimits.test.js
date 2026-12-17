// =============================================================
// Abroncs határérték-validáció (lib/tireLimits.js)
//
// A terepi bevitel tipikus buktatói: vesszős tizedes ("8,2"), üresen
// hagyott mező, elgépelt nagyságrend ("85" bar helyett "8.5").
// Ezek mind itt dőlnek el, mielőtt a szerverre menne az adat.
// =============================================================

import {
  DEFAULT_TIRE_LIMITS,
  specRowToLimits,
  validateTireValues,
} from "../lib/tireLimits";

// Kamion-limitek (tire_specs alapértelmezés a migrációból)
const TRUCK_LIMITS = { minBar: 6, maxBar: 9.5, minMm: 3, maxMm: 25 };

describe("validateTireValues – érvényes bevitel", () => {
  it("a tartományon belüli értékeket elfogadja", () => {
    const res = validateTireValues({ pressureBar: "8.2", treadMm: "12" }, TRUCK_LIMITS);
    expect(res.valid).toBe(true);
    expect(res.errors).toEqual({});
  });

  it("a VESSZŐS tizedest is elfogadja (magyar billentyűzet)", () => {
    expect(validateTireValues({ pressureBar: "8,2" }, TRUCK_LIMITS).valid).toBe(true);
  });

  it("az üres mező nem hiba – a mérés részlegesen is menthető", () => {
    expect(validateTireValues({ pressureBar: "", treadMm: "   " }, TRUCK_LIMITS).valid).toBe(true);
    expect(validateTireValues({}, TRUCK_LIMITS).valid).toBe(true);
    expect(validateTireValues({ pressureBar: null, treadMm: undefined }).valid).toBe(true);
  });

  it("paraméter nélkül sem omlik össze", () => {
    expect(validateTireValues().valid).toBe(true);
  });

  it("a határértékek maguk még érvényesek (inkluzív tartomány)", () => {
    expect(validateTireValues({ pressureBar: "6", treadMm: "3" }, TRUCK_LIMITS).valid).toBe(true);
    expect(validateTireValues({ pressureBar: "9.5", treadMm: "25" }, TRUCK_LIMITS).valid).toBe(true);
  });
});

describe("validateTireValues – hibás bevitel", () => {
  it("a nem szám értéket elutasítja", () => {
    const res = validateTireValues({ pressureBar: "nyolc" }, TRUCK_LIMITS);
    expect(res.valid).toBe(false);
    expect(res.errors.pressure).toMatch(/csak szám lehet/);
  });

  it("a negatív értéket elutasítja", () => {
    expect(validateTireValues({ treadMm: "-2" }, TRUCK_LIMITS).errors.tread).toMatch(
      /nem lehet negatív/,
    );
  });

  it("a nagyságrendi elgépelést irreálisként utasítja el (numeric(4,2) korlát)", () => {
    // "85" bar – elmaradt tizedespont
    expect(validateTireValues({ pressureBar: "850" }, TRUCK_LIMITS).errors.pressure).toMatch(
      /irreálisan nagy/,
    );
  });

  it("a tartomány alatti és feletti értéket a limitre hivatkozva utasítja el", () => {
    expect(validateTireValues({ pressureBar: "2" }, TRUCK_LIMITS).errors.pressure).toMatch(
      /nem lehet kisebb, mint 6 bar/,
    );
    expect(validateTireValues({ treadMm: "30" }, TRUCK_LIMITS).errors.tread).toMatch(
      /nem haladhatja meg a 25 mm/,
    );
  });

  it("mindkét mező hibáját egyszerre jelzi", () => {
    const res = validateTireValues({ pressureBar: "2", treadMm: "30" }, TRUCK_LIMITS);
    expect(res.valid).toBe(false);
    expect(Object.keys(res.errors).sort()).toEqual(["pressure", "tread"]);
  });

  it("a járműtípus számít: ami kamionon hibás, személyautón lehet érvényes", () => {
    const carLimits = { minBar: 2, maxBar: 3.5, minMm: 1.6, maxMm: 12 };
    expect(validateTireValues({ pressureBar: "2.4" }, carLimits).valid).toBe(true);
    expect(validateTireValues({ pressureBar: "2.4" }, TRUCK_LIMITS).valid).toBe(false);
  });
});

describe("specRowToLimits", () => {
  it("a tire_specs sort camelCase limitekké alakítja, számmá konvertálva", () => {
    expect(
      specRowToLimits({ min_bar: "6.00", max_bar: "9.50", min_mm: "3.00", max_mm: "25.00" }),
    ).toEqual({ minBar: 6, maxBar: 9.5, minMm: 3, maxMm: 25 });
  });

  it("hiányzó sor esetén az abszolút alapértékekre esik vissza", () => {
    expect(specRowToLimits(null)).toEqual(DEFAULT_TIRE_LIMITS);
    expect(specRowToLimits(undefined)).toEqual(DEFAULT_TIRE_LIMITS);
  });
});
