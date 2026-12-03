// A push szövege (külön fájlban, hogy önállóan tesztelhető legyen).

export type Stage = "soon" | "due" | "overdue";

export interface VehicleDue {
  vehicle_id: number;
  plate: string | null;
  stage: Stage;
  days_left: number;
}

export interface Recipient {
  profile_id: string;
  company_id: number | null;
  full_name: string | null;
  plate: string | null;
  last_upload: string | null;
  days_since_last: number | null;
  interval_days?: number | null;
  due_date?: string | null;
  days_left?: number | null;
  stage?: Stage | null;
  // A sofőr összes érintett járműve, a legsürgősebb elöl
  vehicles?: VehicleDue[] | null;
}

// Ennyi jármű fér ki egy értesítésben; a többi darabszámként
const MAX_LISTED = 3;

const vehiclesOf = (r: Recipient): VehicleDue[] => (Array.isArray(r.vehicles) ? r.vehicles : []);

export type Lang = "hu" | "en";

const TXT = {
  hu: {
    titleMany: (n: number) => `🛞 ${n} jármű ellenőrzése esedékes`,
    titleSoon: "🛞 Közeledő ellenőrzés",
    titleDue: "🛞 Ma esedékes az ellenőrzés",
    titleOverdue: "🛞 Lejárt ellenőrzés",
    titleLegacy: "🛞 Elmaradt adatfeltöltés",
    inDays: (d: number) => `${d} nap múlva`,
    today: "ma",
    overdueDays: (d: number) => `${d} napja lejárt`,
    noPlate: "Rendszám nélkül",
    andMore: (n: number) => ` · és még ${n} jármű`,
    soon: (p: string, d: number) => `${p}${d} nap múlva esedékes az ellenőrzés.`,
    due: (p: string) => `${p}ma esedékes az ellenőrzés. Kérlek végezd el!`,
    overdue: (p: string, d: number) => `${p}${d} napja lejárt az ellenőrzés határideje. Kérlek végezd el!`,
    never: (p: string) => `${p}még nem rögzítettél mérést. Kérlek végezd el az ellenőrzést!`,
    yesterday: (p: string) => `${p}tegnap óta nem érkezett mérés. Kérlek végezd el az ellenőrzést!`,
    sinceDays: (p: string, d: number) => `${p}${d} napja nem rögzítettél mérést. Kérlek végezd el az ellenőrzést!`,
  },
  en: {
    titleMany: (n: number) => `🛞 Inspection due for ${n} vehicles`,
    titleSoon: "🛞 Inspection coming up",
    titleDue: "🛞 Inspection due today",
    titleOverdue: "🛞 Inspection overdue",
    titleLegacy: "🛞 Missing data upload",
    inDays: (d: number) => `in ${d} day${d === 1 ? "" : "s"}`,
    today: "today",
    overdueDays: (d: number) => `${d} day${d === 1 ? "" : "s"} overdue`,
    noPlate: "No plate",
    andMore: (n: number) => ` · and ${n} more vehicle${n === 1 ? "" : "s"}`,
    soon: (p: string, d: number) => `${p}inspection due in ${d} day${d === 1 ? "" : "s"}.`,
    due: (p: string) => `${p}inspection due today. Please complete it!`,
    overdue: (p: string, d: number) => `${p}inspection deadline passed ${d} day${d === 1 ? "" : "s"} ago. Please complete it!`,
    never: (p: string) => `${p}you haven't recorded an inspection yet. Please complete one!`,
    yesterday: (p: string) => `${p}no inspection since yesterday. Please complete one!`,
    sinceDays: (p: string, d: number) => `${p}no inspection recorded for ${d} days. Please complete one!`,
  },
};

// A határidőhöz (a cég által elvárt gyakoriság) igazodó cím – a címzett eszközének nyelvén
export function buildTitle(r: Recipient, lang: Lang = "hu"): string {
  const T = TXT[lang] ?? TXT.hu;
  const n = vehiclesOf(r).length;
  if (n > 1) return T.titleMany(n);
  if (r.stage === "soon") return T.titleSoon;
  if (r.stage === "due") return T.titleDue;
  if (r.stage === "overdue") return T.titleOverdue;
  return T.titleLegacy;
}

const shortState = (v: VehicleDue, lang: Lang): string => {
  const T = TXT[lang] ?? TXT.hu;
  const days = Math.abs(v.days_left ?? 0);
  if (v.stage === "soon") return T.inDays(days);
  if (v.stage === "due") return T.today;
  return T.overdueDays(days);
};

// A sofőr a rendszámot látja először, abból tudja, melyik járműre vonatkozik.
// Több járműnél egy összevont felsorolás.
export function buildBody(r: Recipient, lang: Lang = "hu"): string {
  const T = TXT[lang] ?? TXT.hu;
  const list = vehiclesOf(r);
  if (list.length > 1) {
    const shown = list.slice(0, MAX_LISTED).map((v) => `${v.plate ?? T.noPlate}: ${shortState(v, lang)}`);
    const rest = list.length - MAX_LISTED;
    return shown.join(" · ") + (rest > 0 ? T.andMore(rest) : "");
  }
  const prefix = r.plate ? `${r.plate} – ` : "";
  const days = Math.abs(r.days_left ?? 0);
  if (r.stage === "soon") return T.soon(prefix, days);
  if (r.stage === "due") return T.due(prefix);
  if (r.stage === "overdue") return T.overdue(prefix, days);
  // Régi formátumú hívás (stage nélkül)
  if (r.days_since_last == null) return T.never(prefix);
  if (r.days_since_last <= 1) return T.yesterday(prefix);
  return T.sinceDays(prefix, r.days_since_last);
}

// A naplóból tudja az adatbázis, melyik járműre ment már előzetes emlékeztető
export const vehicleIdsOf = (r: Recipient): number[] => vehiclesOf(r).map((v) => v.vehicle_id);
