// =============================================================
// Jelentés-időszak kiírása (FIX-85)
//
// A period_to KIZÁRÓ határ (a következő időszak első pillanata), ezért az
// utolsó napot a period_to előtti nappal írjuk ki: a heti jelentés
// „2026. 11. 16. – 2026. 11. 22.” (hétfőtől vasárnapig), nem „… – 11. 23.”.
// Mindig budapesti naptár szerint – a régi (UTC éjféli határú) és az új
// (magyar éjféli határú, 2026-11-28-tól) jelentésekre is helyes napot ad.
// =============================================================

import i18next from "i18next";

const DAY_MS = 86400000;

export const formatReportDate = (value) => {
  if (!value) return "—";
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return "—";
  // angolul „Nov 16, 2026” (FIX-67), magyarul „2026. 11. 16.”
  const en = String(i18next.language || "hu").slice(0, 2) === "en";
  return d.toLocaleDateString(en ? "en-US" : "hu-HU", {
    year: "numeric",
    month: en ? "short" : "2-digit",
    day: en ? "numeric" : "2-digit",
    timeZone: "Europe/Budapest",
  });
};

// Az utolsó (záró) nap: period_to − 1 nap
export const reportLastDay = (periodTo) => {
  const d = new Date(periodTo);
  return Number.isNaN(d.getTime()) ? null : new Date(d.getTime() - DAY_MS);
};

export const formatReportPeriod = (periodFrom, periodTo) => {
  const last = periodTo ? reportLastDay(periodTo) : null;
  const from = formatReportDate(periodFrom);
  const to = formatReportDate(last);
  return from === to ? from : `${from} – ${to}`;
};
