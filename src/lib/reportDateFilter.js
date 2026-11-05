// reportDateFilter – a jelentések szűrése a kiválasztott időszakra

// timestamptz / Date → helyi nap, hogy egyezzen a kártyán megjelenített dátummal
function toLocalDayKey(value) {
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return null;
  const pad = (n) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

// Találat, ha a jelentés időszaka átfedi a kiválasztott időszakot.
// Bármelyik határ elhagyható (null): akkor abba az irányba nincs korlát.
export function reportMatchesPeriod(report, fromDate, toDate) {
  const reportFrom = toLocalDayKey(report.period_from);
  const reportTo = toLocalDayKey(report.period_to);
  if (!reportFrom || !reportTo) return false;
  if (fromDate && reportTo < toLocalDayKey(fromDate)) return false;
  if (toDate && reportFrom > toLocalDayKey(toDate)) return false;
  return true;
}
