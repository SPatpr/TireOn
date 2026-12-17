// Pozíció-feliratok (FIX-65, FIX-83) és jelentés-időszak kiírása (FIX-85)
import { positionLabel } from "../lib/positionLabel";
import { formatReportPeriod } from "../lib/reportPeriod";

test.each([
  ["FL", "Bal első"],
  ["RR2", "Jobb hátsó 2"],
  ["RL", "Bal hátsó"],
  ["T2_L", "Bal 2. tengely"],
  ["T1_R", "Jobb 1. tengely"],
  ["T3_LO", "Bal 3. tengely · külső"],
  ["T1_LI", "Bal 1. tengely · belső"],
  ["t2_ri", "Jobb 2. tengely · belső"],
  ["XYZ", "XYZ"],
  [null, "—"],
  ["", "—"],
])("positionLabel(%j)", (code, label) => {
  expect(positionLabel(code)).toBe(label);
});

test("jelentés-időszak: a záró nap a period_to előtti nap, budapesti naptár szerint", () => {
  // Régi (UTC éjféli határú) heti jelentés
  expect(formatReportPeriod("2026-11-16T00:00:00+00:00", "2026-11-23T00:00:00+00:00")).toBe(
    "2026. 11. 16. – 2026. 11. 22.",
  );
  // Új (magyar éjféli határú) heti jelentés
  expect(formatReportPeriod("2026-11-15T23:00:00+00:00", "2026-11-22T23:00:00+00:00")).toBe(
    "2026. 11. 16. – 2026. 11. 22.",
  );
  // Havi, nyári időszámításon át
  expect(formatReportPeriod("2026-09-30T22:00:00+00:00", "2026-10-31T23:00:00+00:00")).toBe(
    "2026. 10. 01. – 2026. 10. 31.",
  );
  // Napi: egyetlen nap
  expect(formatReportPeriod("2026-11-26T23:00:00+00:00", "2026-11-27T23:00:00+00:00")).toBe("2026. 11. 27.");
  expect(formatReportPeriod(null, null)).toBe("—");
});
