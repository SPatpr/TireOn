// FIX-78: ékezet-, kis/nagybetű- és „okos” írásjel-független keresés
import { foldText, matchesQuery } from "../lib/search";

describe("foldText", () => {
  it("leveszi az ékezeteket és kisbetűsít", () => {
    expect(foldText("Kögel & Co")).toBe("kogel & co");
    expect(foldText("ŐRÜLT Ügyfél")).toBe("orult ugyfel");
  });
  it("az iOS görbe aposztrófját egyenesre cseréli", () => {
    expect(foldText("O’Brien")).toBe("o'brien");
    expect(foldText("“idézet” – x")).toBe('"idezet" - x');
  });
  it("null/undefined → üres szöveg, szóközök összevonva", () => {
    expect(foldText(null)).toBe("");
    expect(foldText("  a   b ")).toBe("a b");
  });
});

describe("matchesQuery", () => {
  const tire = ["Kögel & Co", "O'Brien Tyre", null, "315/80 R22.5"];
  it("üres keresés mindenre illeszkedik", () => {
    expect(matchesQuery("", tire)).toBe(true);
    expect(matchesQuery("   ", [])).toBe(true);
  });
  it("ékezet nélkül is talál", () => expect(matchesQuery("kogel", tire)).toBe(true));
  it("görbe aposztróffal gépelve is talál", () => expect(matchesQuery("O’Brien", tire)).toBe(true));
  it("nem talál, ha egyik mező sem tartalmazza", () => expect(matchesQuery("michelin", tire)).toBe(false));
});
