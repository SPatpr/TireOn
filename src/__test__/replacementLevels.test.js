// Közelgő cserék: a szűrők darabszáma ne a levágott listából jöjjön
import { countLevels, levelOf } from "../lib/replacementLevels";

test.each([
  [{ urgencyLevel: "soon", isNow: true }, "soon"],
  [{ isNow: true }, "now"],
  [{ urgency: "critical" }, "urgent"],
  [{ urgency: "warning" }, "soon"],
  [{ urgencyLevel: "ismeretlen" }, "planned"],
  [null, "planned"],
])("levelOf(%j) → %s", (item, level) => {
  expect(levelOf(item)).toBe(level);
});

test("a szerver teljes darabszáma számít, nem a levágott lista", () => {
  const rows = Array.from({ length: 10 }, () => ({ urgencyLevel: "now" }));
  expect(countLevels(rows, { now: 12, urgent: 1, soon: 6, planned: 0 }))
    .toEqual({ now: 12, urgent: 1, soon: 6, planned: 0, all: 19 });
});

test("szerver-darabszám nélkül (régi RPC) a sorokból számol", () => {
  expect(countLevels([{ urgencyLevel: "now" }, { urgencyLevel: "soon" }, { isNow: true }], null))
    .toEqual({ now: 2, urgent: 0, soon: 1, planned: 0, all: 3 });
});

test("hiányos vagy üres adat", () => {
  expect(countLevels(undefined, undefined).all).toBe(0);
  expect(countLevels([], { now: 2 })).toEqual({ now: 2, urgent: 0, soon: 0, planned: 0, all: 2 });
});
