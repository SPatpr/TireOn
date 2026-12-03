// =============================================================
// Jármű-statisztika – design tokenek
//
// A státuszszínek NEM itt vannak: azokhoz a theme/status.js
// STATUS_TRIAD az egyetlen igazságforrás (solid / bright / bg).
// A blueprint-alapszínek a screens/tires/components/blueprintCore.jsx
// konstansaival egyeznek – a statisztika blueprintje ugyanazt a
// vizuális nyelvet beszéli, mint a TiresScreen.
// =============================================================

import { Platform } from "react-native";

// Kerék-paletta ("A" változat): index szerint rögzített, nem ütközik a
// státuszszínekkel. Az index a jármű pozícióinak STABIL sorrendje
// (a layout labels-sorrendje), így egy kerék színe sosem változik.
export const WHEEL_PALETTE = ["#2563eb", "#7c3aed", "#c026d3", "#0ea5e9", "#334155", "#818cf8"];

// i < 6: tömör · 6 <= i < 12: szaggatott · i >= 12: pontozott
export const wheelStyle = (i) => ({
  color: WHEEL_PALETTE[i % WHEEL_PALETTE.length],
  dash: i < 6 ? undefined : i < 12 ? "6 4" : "2 3",
});

export const SURFACE = {
  screen: "#0A2342",
  card: "#ffffff",
  sub: "#f8fafc",
  subBorder: "#e2e8f0",
  divider: "#e2e8f0",
  faint: "#f1f5f9",
};

export const TEXT = {
  primary: "#0f172a",
  navy: "#0A2342",
  secondary: "#64748b",
  muted: "#94a3b8",
  mid: "#475569",
  onDark: "#ffffff",
  onDarkSecondary: "rgba(255,255,255,0.6)",
};

export const BLUEPRINT = {
  bg: "#070f20",
  line: "rgba(228,241,255,0.86)",
  lineWidth: 1.25,
  guide: "rgba(150,190,234,0.30)",
  grid: "rgba(150,190,234,0.08)",
  gridSize: 26,
  accent: "#39e6ff",
  accentFaint: "rgba(57,230,255,0.14)",
  wheel: "#0b0d12",
  empty: "#334155",
  capsuleBg: "#0b1830",
  capsuleText: "#e4f1ff",
  label: "rgba(150,190,234,0.75)",
  inactive: "rgba(228,241,255,0.7)",
};

// Badge-ek (rendszám, járműtípus)
export const BADGE = {
  plate: { bg: "#f1f5f9", border: "#e2e8f0", text: "#475569" },
  type: { bg: "#eef2ff", border: "#c7d2fe", text: "#1e40af" },
};

// Idővonal-eseménytípusok ikonja és színei
export const EVENT_STYLE = {
  inspection: { icon: "clipboard-check", color: "#1e40af", bg: "#eef2ff" },
  mount: { icon: "tire", color: "#0A2342", bg: "#e2e8f0" },
  unmount: { icon: "package-down", color: "#475569", bg: "#f1f5f9" },
  rotation: { icon: "rotate-3d-variant", color: "#7c3aed", bg: "#f5f3ff" },
  damage: { icon: "alert-octagon", color: "#dc2626", bg: "rgba(255,81,105,0.15)" },
  // A3: késett / kimaradt ellenőrzés – piros jelölés az idővonalon
  missed: { icon: "calendar-remove", color: "#dc2626", bg: "rgba(255,81,105,0.15)" },
};

// Közös kártya-árnyék (a master theme szekció-kártyáival egyező)
export const CARD_SHADOW = {
  shadowColor: "#000",
  shadowOffset: { width: 0, height: 2 },
  shadowOpacity: 0.1,
  shadowRadius: 4,
  elevation: 3,
};

export const MONO = Platform.select({ ios: "Menlo", android: "monospace", default: "monospace" });

// Minimális érintési cél (pt)
export const TOUCH_MIN = 44;
