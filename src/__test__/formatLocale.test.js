// FIX-67: szám- és dátumformázás a pillanatnyi nyelven
jest.mock("@react-native-async-storage/async-storage", () =>
  require("@react-native-async-storage/async-storage/jest/async-storage-mock"),
);
import {
  formatAxisDay, formatAxisMonth, formatDate, formatDateTime, formatMonthDay,
  formatNumber, formatShortDate, yearSuffix,
} from "../lib/format";
import { formatReportPeriod } from "../lib/reportPeriod";
const i18n = require("../i18n").default;

describe("magyarul (alapértelmezés)", () => {
  it("szám, dátum, évjárat", () => {
    expect(formatNumber(482150)).toBe("482 150");
    expect(formatNumber(5, 1)).toBe("5,0");
    expect(formatDate("2026-10-21")).toBe("2026. 10. 21.");
    expect(formatMonthDay("2026-11-23")).toBe("november 23.");
    expect(formatDateTime(new Date(2026, 9, 21, 14, 5))).toBe("2026. 10. 21. 14:05");
    expect(yearSuffix(2020)).toBe("2020-as");
    expect(formatAxisMonth(new Date(Date.UTC(2026, 10, 1)))).toBe("nov");
    expect(formatAxisDay(new Date(Date.UTC(2026, 10, 23)))).toBe("11. 23.");
  });
});

describe("angolul", () => {
  beforeAll(() => i18n.changeLanguage("en"));
  afterAll(() => i18n.changeLanguage("hu"));

  it("tizedespont és vesszős ezres tagolás", () => {
    expect(formatNumber(482150)).toBe("482,150");
    expect(formatNumber(5, 1)).toBe("5.0");
    expect(formatNumber(-0.084, 3)).toBe("-0.084");
  });
  it("angol dátumok, toldalék nélküli évjárat", () => {
    expect(formatDate("2026-10-21")).toBe("Oct 21, 2026");
    expect(formatShortDate("2026-08-22")).toBe("Aug 22");
    expect(formatMonthDay("2026-11-23")).toBe("November 23");
    expect(formatDateTime(new Date(2026, 9, 21, 14, 5))).toBe("Oct 21, 2026, 14:05");
    expect(yearSuffix(2020)).toBe("2020");
    expect(formatAxisMonth(new Date(Date.UTC(2026, 10, 1)))).toBe("Nov");
    expect(formatAxisDay(new Date(Date.UTC(2026, 10, 23)))).toBe("11/23");
  });
  it("jelentés-időszak angolul", () => {
    expect(formatReportPeriod("2026-11-15T23:00:00Z", "2026-11-22T23:00:00Z")).toBe("Nov 16, 2026 – Nov 22, 2026");
  });
});
