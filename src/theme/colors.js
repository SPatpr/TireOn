// =============================================================
// Közös sötétkék design tokenek – Statisztika + Új mérés / kerékjelölő
//
// A WheelPositionMap (MAP_COLORS) és az AnalyticsScreen innen veszi a
// kártya-, keret- és akcentszíneket, hogy a két képernyő ugyanazt a
// vizuális nyelvet beszélje.
//
// Az állapotszínek (URGENCY_COLORS) világosságban is eltérnek, így
// színtévesztők is meg tudják különböztetni őket. A régi STATUS_TRIAD
// (theme/status.js) a többi képernyőn változatlanul él.
// =============================================================

export const COLORS = {
  bg: "#13213F",
  card: "#1A2C4E",
  cardBorder: "#263D66",
  surface2: "#22365C",
  chipBorder: "#34507E",
  accent: "#5BD3EA",
  onAccent: "#0E1A33",
  text: "#FFFFFF",
  text2: "#C9D3E3",
  muted: "#A9B6CC",
  truckBody: "#2A3F66",
  wheelIdle: "#3A4B70",
};

// main: sáv / gyűrű / LED · text: szám és felirat · pill: halvány háttér
export const STATE_COLORS = {
  good: { main: "#34C79A", text: "#5EE0B5", pill: "rgba(52,199,154,0.14)" },
  warning: { main: "#F5B544", text: "#F5C46A", pill: "rgba(245,181,68,0.16)" },
  critical: { main: "#F2647A", text: "#FF8C9C", pill: "rgba(242,100,122,0.16)" },
  soon: { main: "#5BD3EA", text: "#8FE3F2", pill: "rgba(91,211,234,0.14)" },
};

export const TYPE = {
  screenTitle: { fontSize: 26, fontWeight: "800" },
  sectionLabel: { fontSize: 11, fontWeight: "700", letterSpacing: 1.4, textTransform: "uppercase" },
  cardTitle: { fontSize: 17, fontWeight: "800" },
  bigNumber: { fontSize: 32, fontWeight: "800", fontVariant: ["tabular-nums"] },
  rowTitle: { fontSize: 15, fontWeight: "800" },
  rowSecondary: { fontSize: 13, fontWeight: "600" },
  rowTertiary: { fontSize: 12, fontWeight: "400" },
};
