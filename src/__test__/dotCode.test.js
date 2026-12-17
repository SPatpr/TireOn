// DOT-kód kiírása: az előtag csak egyszer jelenhet meg
import { dotCode } from "../lib/dotCode";

test.each([
  ["DOT5125", "5125"],
  ["4224", "4224"],
  ["dot1525", "1525"],
  ["  DOT 3625 ", "3625"],
  ["DOT: 1625", "1625"],
  ["DOT DOT5125", "5125"],
  ["DOT", ""],
  ["", ""],
  [null, ""],
  [undefined, ""],
  [4224, "4224"],
])("dotCode(%j) → %j", (stored, shown) => {
  expect(dotCode(stored)).toBe(shown);
});
