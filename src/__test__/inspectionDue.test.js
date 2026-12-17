// A következő ellenőrzés határideje (FIX-05) és az UTC-ben tárolt időpontok (FIX-04)
import { formatDate, toDate } from "../lib/format";
import { intervalDaysOf, nextInspection, reminderLeadDays } from "../lib/inspectionDue";

const DAY = 86400000;
const last = "2026-11-01T10:00:00"; // zóna nélküli → UTC
const at = (days, ms = 0) => Date.UTC(2026, 10, 1, 10) + days * DAY + ms;
const due = (days, intervalDays = 30, ms = 0) => nextInspection({ lastAt: last, intervalDays, now: at(days, ms) });

describe("határidő a cég gyakoriságából", () => {
  test.each([
    [30, 0, "ok", 30],
    [30, 26, "ok", 4],
    [30, 27, "soon", 3],
    [30, 29, "soon", 1],
    [30, 30, "due", 0],
    [30, 31, "overdue", 1],
    [30, 33, "overdue", 3],
    [7, 5, "ok", 2],
    [7, 6, "soon", 1],
    [90, 84, "ok", 6],
    [90, 85, "soon", 5],
  ])("%d naponta, %d nap után: %s (%d nap)", (interval, elapsed, status, days) => {
    expect(due(elapsed, interval)).toMatchObject({ status, days });
  });

  test("naptári nap számít, nem az óra (mint a pushnál)", () => {
    const lastAt = new Date(2026, 10, 25, 22, 50).toISOString();
    const on = (d, h) => nextInspection({ lastAt, intervalDays: 30, now: new Date(2026, 10, d, h).getTime() });
    expect(on(25, 23)).toMatchObject({ status: "ok", days: 30 });
    expect(on(55, 0)).toMatchObject({ status: "due", days: 0 }); // dec. 25. éjfél után
    expect(on(55, 23)).toMatchObject({ status: "due", days: 0 });
    expect(on(56, 0)).toMatchObject({ status: "overdue", days: 1 });
    // októberi óraátállás
    expect(
      nextInspection({ lastAt: new Date(2026, 9, 20, 12).toISOString(), intervalDays: 7, now: new Date(2026, 9, 26, 0, 30).getTime() })
    ).toMatchObject({ status: "soon", days: 1 });
  });

  test("aki még nem mért, annak most esedékes", () => {
    expect(nextInspection({ lastAt: null, intervalDays: 30 })).toMatchObject({ status: "never", dueAt: null });
  });

  test.each([[7, 1], [14, 1], [30, 3], [60, 5], [90, 5]])("%d napnál %d nappal előbb szól", (i, lead) => {
    expect(reminderLeadDays(i)).toBe(lead);
  });

  test.each([[{ inspection_interval_days: 14 }, 14], [{}, 30], [null, 30], [{ inspection_interval_days: 0 }, 30]])(
    "gyakoriság: %j → %d", (settings, days) => expect(intervalDaysOf(settings)).toBe(days),
  );
});

describe("időpontok (az adatbázis UTC-ben, jelölés nélkül tárol)", () => {
  const utc = Date.UTC(2026, 10, 23, 10, 29, 22);
  test.each([
    ["2026-11-23T10:29:22", utc],
    ["2026-11-23 10:29:22", utc],
    ["2026-11-23T10:29:22.000000", utc],
    ["2026-11-23T10:29:22+00:00", utc],
    ["2026-11-23T11:29:22+01:00", utc],
    ["2026-11-23T10:29:22Z", utc],
  ])("%s", (raw, expected) => expect(toDate(raw).getTime()).toBe(expected));

  test("csak dátum és hibás érték", () => {
    expect(formatDate("2026-11-23")).toBe("2026. 11. 23.");
    expect(toDate("nem dátum")).toBeNull();
    expect(toDate(null)).toBeNull();
  });
});
