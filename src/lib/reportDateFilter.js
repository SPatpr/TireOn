// reportDateFilter – a jelentések szűrése a kiválasztott időszakra

import { reportLastDay } from "./reportPeriod";

// timestamptz → budapesti naptári nap (YYYY-MM-DD), mint a kártyán kiírt dátum (FIX-85)
function toBudapestDayKey(value) {
  if (!value) return null;
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return null;
  return d.toLocaleDateString("en-CA", { timeZone: "Europe/Budapest" });
}

// A dátumválasztó Date-je (helyi éjfél) → helyi naptári nap
function toLocalDayKey(value) {
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return null;
  const pad = (n) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

// Találat, ha a jelentés időszaka átfedi a kiválasztott időszakot.
// Bármelyik határ elhagyható (null): akkor abba az irányba nincs korlát.
export function reportMatchesPeriod(report, fromDate, toDate) {
  // A period_to kizáró határ: az utolsó lefedett nap a megelőző nap (FIX-85)
  const reportFrom = toBudapestDayKey(report.period_from);
  const reportTo = toBudapestDayKey(report.period_to ? reportLastDay(report.period_to) : null);
  if (!reportFrom || !reportTo) return false;
  if (fromDate && reportTo < toLocalDayKey(fromDate)) return false;
  if (toDate && reportFrom > toLocalDayKey(toDate)) return false;
  return true;
}
