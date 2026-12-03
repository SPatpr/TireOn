// Közös szöveg-segédek az Edge Functionökhöz (levelek, push).
// A pozíció-feliratok az app lib/positionLabel.js-ével egyeznek (FIX-83), magyarul és angolul;
// a dátumok budapesti naptár szerint (a futtatókörnyezet UTC-ben van).

// HTML-be kerülő felhasználói adat (név, cégnév, rendszám) mindig escape-elve
export const esc = (v: unknown): string =>
  String(v ?? "")
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;");

export type Lang = "hu" | "en";
// Bármilyen bemenetből (DB-oszlop, kérés-paraméter) érvényes nyelv; alapból magyar
export const normLang = (v: unknown): Lang => (String(v ?? "").slice(0, 2).toLowerCase() === "en" ? "en" : "hu");

const POS = {
  hu: {
    base: {
      FL: "Bal első", FR: "Jobb első",
      RL1: "Bal hátsó 1", RL2: "Bal hátsó 2",
      RR1: "Jobb hátsó 1", RR2: "Jobb hátsó 2",
      RL: "Bal hátsó", RR: "Jobb hátsó", // személyautó
    } as Record<string, string>,
    side: { L: "Bal", R: "Jobb" } as Record<string, string>,
    dual: { O: "külső", I: "belső" } as Record<string, string>,
    axle: (side: string, n: number) => `${side} ${n}. tengely`,
    unknown: "ismeretlen pozíció",
  },
  en: {
    base: {
      FL: "Left front", FR: "Right front",
      RL1: "Left rear 1", RL2: "Left rear 2",
      RR1: "Right rear 1", RR2: "Right rear 2",
      RL: "Left rear", RR: "Right rear",
    } as Record<string, string>,
    side: { L: "Left", R: "Right" } as Record<string, string>,
    dual: { O: "outer", I: "inner" } as Record<string, string>,
    axle: (side: string, n: number) => `${side} axle ${n}`,
    unknown: "unknown position",
  },
};
const TRAILER = /^T(\d+)_([LR])([OI])?$/;

// FL → „Bal első” / "Left front", T2_LI → „Bal 2. tengely · belső” / "Left axle 2 · inner"
export const positionLabel = (code: unknown, lang: Lang = "hu"): string => {
  const L = POS[lang] ?? POS.hu;
  if (code == null || code === "") return L.unknown;
  const key = String(code).trim().toUpperCase();
  if (L.base[key]) return L.base[key];
  const m = TRAILER.exec(key);
  if (!m) return String(code);
  const base = L.axle(L.side[m[2]], Number(m[1]));
  return m[3] ? `${base} · ${L.dual[m[3]]}` : base;
};

// „2026. 11. 22.” / "Nov 22, 2026" – budapesti naptári nap
export const fmtDate = (value: string | Date | null | undefined, lang: Lang = "hu"): string => {
  if (!value) return "—";
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return "—";
  return lang === "en"
    ? d.toLocaleDateString("en-US", { year: "numeric", month: "short", day: "numeric", timeZone: "Europe/Budapest" })
    : d.toLocaleDateString("hu-HU", { year: "numeric", month: "2-digit", day: "2-digit", timeZone: "Europe/Budapest" });
};

// Jelentés-időszak (FIX-85): a period_to kizáró határ → a záró nap az előtte lévő nap
export const reportPeriodText = (from: string | null, to: string | null, lang: Lang = "hu"): string => {
  const last = to ? new Date(new Date(to).getTime() - 86400000) : null;
  const a = fmtDate(from, lang);
  const b = fmtDate(last, lang);
  return a === b ? a : `${a} – ${b}`;
};

// Magyar határozott névelő: „az Alfa Kft”, „a Teszt Kft”
// (magánhangzó, valamint 1 és 5 – „egy”, „öt” – előtt „az”)
export const huArticle = (word: string): string =>
  /^[aáeéiíoóöőuúüű15]/i.test(String(word ?? "").trim()) ? "az" : "a";
