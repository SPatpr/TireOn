// =============================================================
// Kerékpozíció-kód → felirat (FIX-65, FIX-83, FIX-16) – a pillanatnyi
// nyelven (magyar alapértelmezés, angol: FIX-67)
//
// Kamion/autó: a blueprintek rögzített kódjai (FL, RL1, RR…).
// Pótkocsi: T<tengely>_<oldal>[O|I] – a TrailerBlueprint feliratával
// egyezően: „Bal 2. tengely · belső”, egyes kerékpárnál „Jobb 1. tengely”.
// Ugyanez a logika él az Edge Functionökben (supabase/functions/_shared/text.ts) – ott csak magyarul.
// =============================================================

import i18next from "i18next";

const TEXT = {
  hu: {
    base: {
      FL: "Bal első", FR: "Jobb első",
      RL1: "Bal hátsó 1", RL2: "Bal hátsó 2",
      RR1: "Jobb hátsó 1", RR2: "Jobb hátsó 2",
      RL: "Bal hátsó", RR: "Jobb hátsó", // személyautó (CarBlueprint)
    },
    side: { L: "Bal", R: "Jobb" },
    dual: { O: "külső", I: "belső" },
    axle: (side, n) => `${side} ${n}. tengely`,
    // A kamion hátsó ikerkerekeinél az 1/2 NEM egységesen külső/belső:
    // a TruckBlueprint geometriája szerint RL1 és RR2 a KÜLSŐ, RL2 és RR1 a BELSŐ
    // (ld. components/stats/statsLayout.js truckAxles).
    truckTwin: {
      RL1: "Bal hátsó · külső", RL2: "Bal hátsó · belső",
      RR1: "Jobb hátsó · belső", RR2: "Jobb hátsó · külső",
    },
  },
  en: {
    base: {
      FL: "Left front", FR: "Right front",
      RL1: "Left rear 1", RL2: "Left rear 2",
      RR1: "Right rear 1", RR2: "Right rear 2",
      RL: "Left rear", RR: "Right rear",
    },
    side: { L: "Left", R: "Right" },
    dual: { O: "outer", I: "inner" },
    axle: (side, n) => `${side} axle ${n}`,
    truckTwin: {
      RL1: "Left rear · outer", RL2: "Left rear · inner",
      RR1: "Right rear · inner", RR2: "Right rear · outer",
    },
  },
};

const lang = () => (String(i18next.language || "hu").slice(0, 2) === "en" ? TEXT.en : TEXT.hu);
const TRAILER = /^T(\d+)_([LR])([OI])?$/;

export const positionLabel = (code) => {
  if (code == null || code === "") return "—";
  const L = lang();
  const key = String(code).trim().toUpperCase();
  if (L.base[key]) return L.base[key];
  const m = TRAILER.exec(key);
  if (!m) return String(code);
  const [, axle, side, dual] = m;
  const base = L.axle(L.side[side], Number(axle));
  return dual ? `${base} · ${L.dual[dual]}` : base;
};

// Egységes, a mérőképernyővel egyező forma a listákhoz:
// „Bal első”, „Jobb hátsó · belső”, „Bal 3. tengely · külső”.
export const wheelPositionText = (code) => {
  const key = String(code ?? "").trim().toUpperCase();
  return lang().truckTwin[key] ?? positionLabel(code);
};

// Felirat-tábla, amelynek értékei OLVASÁSKOR készülnek a pillanatnyi nyelven
// (a blueprintek statikus LABELS táblái így nyelvváltáskor is frissek):
// liveLabels(["FL", "FR"]) → { FL: "Bal első" | "Left front", ... }
export const liveLabels = (codes) => {
  const out = {};
  for (const code of codes) {
    Object.defineProperty(out, code, { enumerable: true, get: () => positionLabel(code) });
  }
  return out;
};
