// Közelgő abroncscserék sürgősségi szintjei (now | urgent | soon | planned)
export const REPLACEMENT_LEVELS = ["now", "urgent", "soon", "planned"];
// A szerver szintenként legfeljebb ennyi sort küld (get_fleet_analytics)
export const MAX_ROWS_PER_LEVEL = 50;

// Régebbi / mock sorok: a szint a meglévő urgency + isNow mezőkből
export const levelOf = (item) => {
  if (REPLACEMENT_LEVELS.includes(item?.urgencyLevel)) return item.urgencyLevel;
  if (item?.isNow) return "now";
  if (item?.urgency === "critical") return "urgent";
  if (item?.urgency === "warning") return "soon";
  return "planned";
};

// Darabszám szintenként. A szerver teljes darabszáma az elsődleges, mert a
// sorok listája levágott lehet; ha a szerver nem küldi, a sorokból számolunk.
export const countLevels = (items, serverCounts) => {
  const counts = { now: 0, urgent: 0, soon: 0, planned: 0 };
  if (serverCounts) {
    REPLACEMENT_LEVELS.forEach((l) => { counts[l] = Number(serverCounts[l]) || 0; });
  } else {
    (items ?? []).forEach((item) => { counts[levelOf(item)] += 1; });
  }
  return { ...counts, all: REPLACEMENT_LEVELS.reduce((sum, l) => sum + counts[l], 0) };
};
