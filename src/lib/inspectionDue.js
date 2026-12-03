// =============================================================
// Mikor esedékes a következő ellenőrzés? – a CÉG által elvárt gyakoriságból
// (company_settings.inspection_interval_days).
//
// Az emlékeztetés ehhez ARÁNYOS: a határidő előtti utolsó szakasz (a
// gyakoriság 10%-a, de 1 és 5 nap között) már „hamarosan”.
// 7 és 14 napnál 1, 30 napnál 3, 60 és 90 napnál 5 nappal a határidő előtt.
// A push ugyanígy számol: get_overdue_uploaders() az adatbázisban.
// =============================================================

import { toDate } from "./format";
import { DEFAULT_COMPANY_SETTINGS } from "./permissions";

const DAY_MS = 86400000;
const REMINDER_RATIO = 0.1;
const MAX_LEAD_DAYS = 5;

export const intervalDaysOf = (settings) => {
  const days = Number(settings?.inspection_interval_days);
  return days > 0 ? days : DEFAULT_COMPANY_SETTINGS.inspection_interval_days;
};

// Ennyi nappal a határidő előtt kezdődik a „hamarosan esedékes” szakasz
export const reminderLeadDays = (intervalDays) =>
  Math.min(MAX_LEAD_DAYS, Math.max(1, Math.round(intervalDays * REMINDER_RATIO)));

// Naptári nap sorszáma a készülék időzónájában (óraátállástól függetlenül)
const dayNumber = (ms) => {
  const d = new Date(ms);
  return Math.round(Date.UTC(d.getFullYear(), d.getMonth(), d.getDate()) / DAY_MS);
};

// Naptári napokkal, mint a push: az utolsó mérés napja + gyakoriság.
// status: 'never' (még nem mért) | 'ok' | 'soon' | 'due' (ma) | 'overdue'
// days:   napok a határidőig, lejárt esetben a határidő óta
export const nextInspection = ({ lastAt, intervalDays, now = Date.now() }) => {
  const last = toDate(lastAt);
  if (!last) return { status: "never", dueAt: null, days: 0 };

  const dueAt = new Date(last.getFullYear(), last.getMonth(), last.getDate() + intervalDays);
  const left = dayNumber(dueAt.getTime()) - dayNumber(now);
  const status =
    left < 0 ? "overdue" : left === 0 ? "due" : left <= reminderLeadDays(intervalDays) ? "soon" : "ok";
  return { status, dueAt, days: Math.abs(left) };
};

// A határidő szövegének fordítási kulcsa (a {{n}} a days)
export const dueTextKey = (status) =>
  ({ never: "now", due: "today", overdue: "overdueDays" })[status] ?? "inDays";
