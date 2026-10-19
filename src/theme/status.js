// =============================================================
// Státusz-szín token (EGYETLEN igazságforrás a good/warning/critical-ra)
//
// Korábban 3 különböző zöld/sárga/piros készlet élt a kódban (blueprint,
// TireStatsModal, analytics) – ráadásul eltérő HUE-val (teal vs zöld), így
// a felhasználó nem tudta összekötni a modal státuszát a blueprint színével.
//
// Itt EGY hue-család van státuszonként, két felület-változattal:
//   • bright – sötét (navy) felületre (blueprint LED-ek, Toast, dashboardok)
//   • solid  – világos (fehér kártya) felületre (státusz-gombok, listák)
//   • bg     – halvány háttér-tint
// =============================================================

export const STATUS_TRIAD = {
  good:     { bright: "#36e2c6", solid: "#0f766e", bg: "rgba(54,226,198,0.12)" },  // teal
  warning:  { bright: "#ffb648", solid: "#b45309", bg: "rgba(255,182,72,0.12)" },  // amber
  critical: { bright: "#ff5169", solid: "#dc2626", bg: "rgba(255,81,105,0.15)" },  // red
};

// Kényelmi kiválasztók
export const statusBright = (key) => (STATUS_TRIAD[key] ?? STATUS_TRIAD.good).bright;
export const statusSolid = (key) => (STATUS_TRIAD[key] ?? STATUS_TRIAD.good).solid;
