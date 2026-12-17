import { parseMeasurement } from "../lib/tireLimits";

test.each([
  ["8,5", 8.5],
  ["8.5", 8.5],
  [" 12 ", 12],
  [9, 9],
  ["0", 0],
  ["", null],
  ["  ", null],
  [null, null],
  [undefined, null],
  ["abc", null],
  ["8,5,1", null],
])("parseMeasurement(%p) → %p", (raw, expected) => {
  expect(parseMeasurement(raw)).toBe(expected);
});
