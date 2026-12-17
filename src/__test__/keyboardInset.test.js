// FIX-69: a billentyűzet által eltakart magasság (Android edge-to-edge)
import { keyboardInset } from "../lib/useKeyboardHeight";

test("a kijelző alja és a billentyűzet teteje közti távolság (a navigációs sávval együtt)", () => {
  // 900 pt magas kijelző, a billentyűzet teteje 560-nál, a jelentett magasság 300 (nav. sáv nélkül)
  expect(keyboardInset({ endCoordinates: { height: 300, screenY: 560 } }, 900)).toBe(340);
});

test("ha a screenY hiányzik vagy 0, a jelentett magasság marad", () => {
  expect(keyboardInset({ endCoordinates: { height: 280 } }, 900)).toBe(280);
  expect(keyboardInset({ endCoordinates: { height: 280, screenY: 0 } }, 900)).toBe(280);
});

test("hiányzó esemény → 0", () => {
  expect(keyboardInset(undefined, 900)).toBe(0);
  expect(keyboardInset({}, 900)).toBe(0);
});
