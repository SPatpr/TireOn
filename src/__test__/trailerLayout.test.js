// =============================================================
// Pótkocsi-kerékelrendezés (screens/tires/components/TrailerBlueprint.jsx)
//
// A getTrailerLayout az EGYETLEN igazságforrás: ebből dolgozik a tervrajz,
// a mérés-varázsló pozíciólistája és az abroncs-felvitel is. Ha ez téved,
// mindhárom helyen ugyanaz a hiba jelenik meg.
//
// A kerékelrendezés két FÜGGETLEN dimenzió: tengelyszám × kerék/oldal.
// =============================================================

import {
  MAX_AXLES,
  getTrailerDemo,
  getTrailerLayout,
  normalizeAxleConfig,
  totalWheels,
  trailerTypeLabel,
} from "../screens/tires/components/TrailerBlueprint";

// A típusfeliratok i18n-ből jönnek (magyar az alapértelmezés; FIX-67)
jest.mock("@react-native-async-storage/async-storage", () =>
  require("@react-native-async-storage/async-storage/jest/async-storage-mock"),
);
const i18n = require("../i18n").default;

// Rövidítés: 1 = egyes kerekes tengely, 2 = ikerkerekes tengely
const cfg = (...wheelsPerSide) => wheelsPerSide.map((w) => ({ wheels_per_side: w }));

const ids = (axles, twin) => Object.keys(getTrailerLayout(axles, twin).positions);

describe("egyes kerekes pótkocsi", () => {
  it("tengelyenként 2 kereket ad", () => {
    expect(ids(1, false)).toEqual(["T1_L", "T1_R"]);
    expect(ids(2, false)).toHaveLength(4);
    expect(ids(3, false)).toHaveLength(6);
  });

  it("a pozíciókódok VÁLTOZATLANOK maradtak (a rögzített abroncsok miatt)", () => {
    // Ha ezek megváltoznának, a már felszerelt gumik pozíciója érvénytelenné
    // válna, és eltűnnének a tervrajzról.
    expect(ids(3, false)).toEqual(["T1_L", "T1_R", "T2_L", "T2_R", "T3_L", "T3_R"]);
  });
});

describe("ikerkerekes pótkocsi", () => {
  it("1 tengely + ikerkerék = 4 kerék (ez a kért variáció)", () => {
    expect(ids(1, true)).toEqual(["T1_LO", "T1_LI", "T1_RI", "T1_RO"]);
  });

  it("tengelyenként 4 kereket ad, bármennyi tengelynél", () => {
    expect(ids(1, true)).toHaveLength(4);
    expect(ids(2, true)).toHaveLength(8);
    expect(ids(3, true)).toHaveLength(12);
  });

  it("a külső kerék kijjebb van, mint a belső – mindkét oldalon", () => {
    const { positions } = getTrailerLayout(1, true);
    // bal oldal: a kisebb x van kijjebb
    expect(positions.T1_LO.x).toBeLessThan(positions.T1_LI.x);
    // jobb oldal: a nagyobb x van kijjebb
    expect(positions.T1_RO.x).toBeGreaterThan(positions.T1_RI.x);
  });

  it("egy iker-pár kerekei nem fedik egymást", () => {
    const { positions } = getTrailerLayout(1, true);
    const TIRE_WIDTH = 24; // blueprintCore TW
    expect(positions.T1_LI.x - positions.T1_LO.x).toBeGreaterThanOrEqual(TIRE_WIDTH);
    expect(positions.T1_RO.x - positions.T1_RI.x).toBeGreaterThanOrEqual(TIRE_WIDTH);
  });

  it("az adatkapszulák sem fedik egymást (egymás alá kerülnek)", () => {
    const { capsules } = getTrailerLayout(1, true);
    const CAP_H = 18; // blueprintCore
    expect(capsules.T1_LO.x).toBe(capsules.T1_LI.x); // azonos oszlop
    expect(Math.abs(capsules.T1_LI.y - capsules.T1_LO.y)).toBeGreaterThanOrEqual(CAP_H);
  });

  it("egy tengely mind a 4 kereke azonos magasságban van", () => {
    const { positions } = getTrailerLayout(1, true);
    const ys = new Set(Object.values(positions).map((p) => p.y));
    expect(ys.size).toBe(1);
  });
});

describe("közös invariánsok minden konfigurációra", () => {
  const configs = [
    [1, false], [2, false], [3, false],
    [1, true], [2, true], [3, true],
  ];

  it("minden pozícióhoz tartozik felirat és kapszula is", () => {
    for (const [axles, twin] of configs) {
      const { positions, capsules, labels } = getTrailerLayout(axles, twin);
      const keys = Object.keys(positions);
      expect(Object.keys(capsules).sort()).toEqual([...keys].sort());
      expect(Object.keys(labels).sort()).toEqual([...keys].sort());
    }
  });

  it("nincs két kerék azonos koordinátán", () => {
    for (const [axles, twin] of configs) {
      const { positions } = getTrailerLayout(axles, twin);
      const coords = Object.values(positions).map((p) => `${p.x}:${p.y}`);
      expect(new Set(coords).size).toBe(coords.length);
    }
  });

  it("hibás tengelyszám sem borítja fel az elrendezést", () => {
    // A 9 lefelé szorul a maximumra (a saját kiosztás óta 5 tengely az felső határ)…
    expect(getTrailerLayout(9, false).n).toBe(MAX_AXLES);
    // …a hiányzó/értelmetlen érték viszont az alapértelmezett 2-re esik vissza.
    // (A 0 is ide tartozik: hamis érték, tehát nem "0 tengely", hanem hiány.)
    expect(getTrailerLayout(0, false).n).toBe(2);
    expect(getTrailerLayout(undefined, false).n).toBe(2);
    expect(getTrailerLayout(null, true).n).toBe(2);
  });

  it("a demo-adat minden pozícióra kulcsot ad", () => {
    for (const [axles, twin] of configs) {
      const demo = getTrailerDemo(axles, twin);
      expect(Object.keys(demo).sort()).toEqual(ids(axles, twin).sort());
    }
  });
});

describe("típusfelirat", () => {
  it("egyforma tengelyeknél tömör", () => {
    expect(trailerTypeLabel(1, false)).toBe("Pótkocsi · 1 Tengely");
    expect(trailerTypeLabel(1, true)).toBe("Pótkocsi · 1 Tengely · Ikerkerék");
    expect(trailerTypeLabel(3, true)).toBe("Pótkocsi · 3 Tengely · Ikerkerék");
  });

  it("vegyes kiosztásnál kiírja az össz-kerékszámot", () => {
    expect(trailerTypeLabel(cfg(2, 1))).toBe("Pótkocsi · 2 Tengely · Vegyes (6 kerék)");
  });

  it("angolul is (FIX-67), a pozíció-feliratokkal együtt", async () => {
    await i18n.changeLanguage("en");
    try {
      expect(trailerTypeLabel(cfg(2, 1))).toBe("Trailer · 2-axle · Mixed (6 wheels)");
      expect(getTrailerLayout(cfg(2, 1)).labels.T1_LO).toBe("Left axle 1 · outer");
    } finally {
      await i18n.changeLanguage("hu");
    }
  });
});

// =============================================================
// SAJÁT TENGELYKIOSZTÁS – tengelyenként eltérő kerékszám
// =============================================================

describe("normalizeAxleConfig", () => {
  it("a tengely-tömböt megtisztítva adja vissza", () => {
    expect(normalizeAxleConfig(cfg(2, 1))).toEqual(cfg(2, 1));
  });

  it("jármű-objektumból is kiolvassa a kiosztást", () => {
    expect(normalizeAxleConfig({ axle_config: cfg(2) })).toEqual(cfg(2));
  });

  it("kiosztás híján a RÉGI két mezőre esik vissza", () => {
    expect(normalizeAxleConfig({ axle_count: 3, twin_wheels: true })).toEqual(cfg(2, 2, 2));
    expect(normalizeAxleConfig({ axleCount: 2, twinWheels: false })).toEqual(cfg(1, 1));
  });

  it("az érvénytelen kerékszámot 1-re javítja (nem dob hibát)", () => {
    expect(normalizeAxleConfig([{ wheels_per_side: 7 }, {}])).toEqual(cfg(1, 1));
  });

  it("a maximumnál levágja a tengelyek számát", () => {
    expect(normalizeAxleConfig(cfg(1, 1, 1, 1, 1, 1, 1))).toHaveLength(MAX_AXLES);
  });

  it("üres bemenetre az alapértelmezett 2 tengelyt adja", () => {
    expect(normalizeAxleConfig([])).toEqual(cfg(1, 1));
    expect(normalizeAxleConfig(undefined)).toEqual(cfg(1, 1));
  });
});

describe("vegyes tengelykiosztás", () => {
  it("tengelyenként külön dönt a kerékszámról", () => {
    const { positions } = getTrailerLayout(cfg(2, 1));
    expect(Object.keys(positions)).toEqual([
      "T1_LO", "T1_LI", "T1_RI", "T1_RO", // 1. tengely: iker
      "T2_L", "T2_R",                       // 2. tengely: egyes
    ]);
  });

  it("a totalWheels a tényleges kerékszámot adja", () => {
    expect(totalWheels(cfg(1))).toBe(2);
    expect(totalWheels(cfg(2))).toBe(4);
    expect(totalWheels(cfg(2, 1))).toBe(6);
    expect(totalWheels(cfg(2, 2, 1))).toBe(10);
  });
});

describe("dinamikus tengely-geometria (1..5 tengely)", () => {
  it("minden tengelyszámhoz annyi Y-koordinátát ad, ahány tengely van", () => {
    for (let n = 1; n <= MAX_AXLES; n++) {
      expect(getTrailerLayout(Array.from({ length: n }, () => ({ wheels_per_side: 1 })))
        .axleYs).toHaveLength(n);
    }
  });

  it("a tengelyek nem érnek össze függőlegesen, 5 tengelynél sem", () => {
    const TIRE_HEIGHT = 58; // blueprintCore TH
    for (let n = 2; n <= MAX_AXLES; n++) {
      const { axleYs } = getTrailerLayout(Array.from({ length: n }, () => ({ wheels_per_side: 1 })));
      for (let i = 1; i < axleYs.length; i++) {
        expect(axleYs[i] - axleYs[i - 1]).toBeGreaterThanOrEqual(TIRE_HEIGHT);
      }
    }
  });

  it("minden kerék a rajzterületen belül marad", () => {
    const TIRE_HEIGHT = 58;
    for (let n = 1; n <= MAX_AXLES; n++) {
      const { positions } = getTrailerLayout(Array.from({ length: n }, () => ({ wheels_per_side: 2 })));
      for (const p of Object.values(positions)) {
        expect(p.y).toBeGreaterThan(130);                 // a plató alatt
        expect(p.y + TIRE_HEIGHT).toBeLessThan(800);      // a viewBoxon belül
        expect(p.x).toBeGreaterThanOrEqual(0);
        expect(p.x + 24).toBeLessThanOrEqual(450);
      }
    }
  });

  it("az 1 tengelyes eset Y-ja változatlan maradt (600)", () => {
    expect(getTrailerLayout(cfg(1)).axleYs).toEqual([600]);
  });
});
