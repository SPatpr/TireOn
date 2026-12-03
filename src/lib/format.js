// =============================================================
// Szám- és dátumformázás a pillanatnyi nyelven (magyar alapértelmezés,
// angol: FIX-67)
//
// Szándékosan NEM Intl / toLocaleString: a Hermes Intl-támogatása
// platformonként eltér, a statisztika-képernyő pedig pontos, egységes
// formátumot követel:
//   • ezres tagolás nem törő szóközzel ( ): 482 150
//   • tizedesvessző: 3,8 · 0,084
//   • dátum: 2026. 10. 21. · rövid: aug. 22.
// =============================================================

import i18next from "i18next";

const NBSP = " ";
const isEn = () => String(i18next.language || "hu").slice(0, 2) === "en";
// Angolul: 482,150 · 3.8 · Oct 21, 2026 · Aug 22

const EN_SHORT_MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const EN_MONTHS = [
  "January", "February", "March", "April", "May", "June",
  "July", "August", "September", "October", "November", "December",
];
const HU_MONTHS = [
  "január", "február", "március", "április", "május", "június",
  "július", "augusztus", "szeptember", "október", "november", "december",
];

const SHORT_MONTHS = [
  "jan.", "febr.", "márc.", "ápr.", "máj.", "jún.",
  "júl.", "aug.", "szept.", "okt.", "nov.", "dec.",
];

// formatNumber(482150) → "482 150" · formatNumber(3.8, 1) → "3,8"
export const formatNumber = (n, decimals = 0) => {
  if (n === null || n === undefined || Number.isNaN(Number(n))) return "—";
  const num = Number(n);
  const fixed = Math.abs(num).toFixed(decimals);
  const [int, frac] = fixed.split(".");
  const en = isEn();
  const grouped = int.replace(/\B(?=(\d{3})+(?!\d))/g, en ? "," : NBSP);
  const sign = num < 0 && Number(fixed) !== 0 ? "-" : "";
  return sign + grouped + (frac ? `${en ? "." : ","}${frac}` : "");
};

// Dátum-bemenet: Date | ISO string | timestamp. A Supabase "timestamp
// without time zone" oszlopai UTC-ben tárolnak, de jelölés nélkül jönnek
// ("2026-11-23T10:29:22") – ezért a zóna nélküli időpontot UTC-nek vesszük.
const DATE_ONLY = /^\d{4}-\d{2}-\d{2}$/;
const NAIVE_DATETIME = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2}(\.\d+)?)?$/;
export const toDate = (d) => {
  if (d instanceof Date) return d;
  if (d === null || d === undefined) return null;
  let value = d;
  if (typeof d === "string") {
    value = d.replace(" ", "T");
    if (NAIVE_DATETIME.test(value)) value += "Z";
    else if (DATE_ONLY.test(value)) value += "T00:00:00"; // naptári nap, helyi idő szerint
  }
  const parsed = new Date(value);
  return Number.isNaN(parsed.getTime()) ? null : parsed;
};

const pad2 = (n) => String(n).padStart(2, "0");

// "2026. 10. 21." · angolul "Oct 21, 2026"
export const formatDate = (d) => {
  const date = toDate(d);
  if (!date) return "—";
  if (isEn()) return `${EN_SHORT_MONTHS[date.getMonth()]} ${date.getDate()}, ${date.getFullYear()}`;
  return `${date.getFullYear()}. ${pad2(date.getMonth() + 1)}. ${pad2(date.getDate())}.`;
};

// "aug. 22." · angolul "Aug 22"
export const formatShortDate = (d) => {
  const date = toDate(d);
  if (!date) return "—";
  if (isEn()) return `${EN_SHORT_MONTHS[date.getMonth()]} ${date.getDate()}`;
  return `${SHORT_MONTHS[date.getMonth()]} ${date.getDate()}.`;
};

// "14:05" (24 órás, mindkét nyelven)
export const formatTime = (d) => {
  const date = toDate(d);
  if (!date) return "—";
  return `${pad2(date.getHours())}:${pad2(date.getMinutes())}`;
};

// "2026. 10. 21. 14:05" · angolul "Oct 21, 2026, 14:05"
export const formatDateTime = (d) => {
  const date = toDate(d);
  if (!date) return "—";
  return isEn() ? `${formatDate(date)}, ${formatTime(date)}` : `${formatDate(date)} ${formatTime(date)}`;
};

// "november 23." · angolul "November 23"
export const formatMonthDay = (d) => {
  const date = toDate(d);
  if (!date) return "—";
  return isEn()
    ? `${EN_MONTHS[date.getMonth()]} ${date.getDate()}`
    : `${HU_MONTHS[date.getMonth()]} ${date.getDate()}.`;
};

// Idősor-tengelyhez (UTC naptári nap): hónap „nov” / „Nov”, nap „11. 23.” / „11/23”
export const formatAxisMonth = (date) =>
  isEn() ? EN_SHORT_MONTHS[date.getUTCMonth()] : SHORT_MONTHS[date.getUTCMonth()].replace(".", "");
export const formatAxisDay = (date) =>
  isEn() ? `${date.getUTCMonth() + 1}/${date.getUTCDate()}` : `${date.getUTCMonth() + 1}. ${date.getUTCDate()}.`;

// Évszám + magyar toldalék a kiejtett szám vége szerint:
//   2020-as (húsz), 2021-es (egy), 2026-os (hat), 2025-ös (öt), 2000-es (ezer)
const ONES_SUFFIX = { 1: "es", 2: "es", 3: "as", 4: "es", 5: "ös", 6: "os", 7: "es", 8: "as", 9: "es" };
const TENS_SUFFIX = { 1: "es", 2: "as", 3: "as", 4: "es", 5: "es", 6: "as", 7: "es", 8: "as", 9: "es" };

export const yearSuffix = (year) => {
  const n = Math.abs(Math.trunc(Number(year)));
  if (!Number.isFinite(n) || Number.isNaN(n)) return "";
  if (isEn()) return String(n); // angolul nincs toldalék: „Model year 2020”
  let suffix;
  if (n % 10 !== 0) suffix = ONES_SUFFIX[n % 10];
  else if (n % 100 !== 0) suffix = TENS_SUFFIX[(n % 100) / 10];
  else if (n % 1000 !== 0) suffix = "as"; // száz
  else suffix = n === 0 ? "s" : "es"; // ezer
  return `${n}-${suffix}`;
};
