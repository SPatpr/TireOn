// =============================================================
// TrailerBlueprint – DINAMIKUS pótkocsi-tervrajz
//
// A kerékelrendezést KÉT FÜGGETLEN dimenzió adja:
//
//   axleCount (1/2/3)   – hány tengely
//   twinWheels (bool)   – oldalanként egy vagy KÉT kerék (ikerkerék)
//
//   1 tengely, egyes  → 2 kerék:  T1_L,  T1_R
//   1 tengely, IKER   → 4 kerék:  T1_LO, T1_LI, T1_RI, T1_RO
//   2 tengely, egyes  → 4 kerék:  T1_L..T2_R
//   3 tengely, IKER   → 12 kerék: T1_LO..T3_RO
//
// A pozíciókódok SZÁNDÉKOSAN eltérnek a két esetben: az egyes kerekes
// kódok (T1_L / T1_R) változatlanok maradtak, hogy a MÁR RÖGZÍTETT
// abroncsok pozíciója ne váljon érvénytelenné.
//
// Vonórúd + plató váz fixen elöl; a tengelyek/kerekek/kapszulák a
// layoutból generálódnak. A kerekek, LED-pontok, 3-szintű színezés
// (tireConfig.js) és a touch a blueprintCore megosztott elemeiből.
//
// Props: { tires, colorMode, vehicleType, selectedId, onTirePress,
//          axleCount, twinWheels }
// =============================================================

import { useState } from "react";
import { View } from "react-native";
import Svg, { Circle, G, Line, Path, Rect } from "react-native-svg";
import {
  ACC, getTireDisplayStatus, LINE, LW, SOFT,
  TireCapsule, TireSVG, TireTouchOverlays,
} from "./blueprintCore";

const TH = 58; // kerékmagasság (a blueprintCore-ral egyező – Y-középre igazítás)

// Legfeljebb ennyi tengelyt tudunk értelmesen kirajzolni a 450×800 viewBoxba
// (5-nél a kerekek közt már csak ~9 egység marad).
export const MAX_AXLES = 5;
export const MIN_AXLES = 1;

// Tengelyenként 1 vagy 2 kerék oldalanként (egyes / ikerkerék)
export const WHEELS_PER_SIDE_OPTIONS = [1, 2];

const clampAxles = (n) =>
  Math.min(MAX_AXLES, Math.max(MIN_AXLES, Number(n) || 2));

// ─────────────────────────────────────────────────────────────
// TENGELY-Y KOORDINÁTÁK – dinamikusan, nem táblázatból
//
// A leghátsó tengely fix (bottom), onnan osztunk felfelé. Így 1 és 5
// tengely között minden eset elfér, a hátsó rész geometriája pedig nem
// ugrál tengelyszám-váltáskor. A rés sosem nagyobb maxGap-nél, hogy
// kevés tengelynél ne szakadjon szét a kép.
// ─────────────────────────────────────────────────────────────
const AXLE_BAND = { top: 420, bottom: 690, maxGap: 88 };

const computeAxleYs = (n) => {
  if (n <= 1) return [AXLE_BAND.bottom - 90]; // egy tengely: 600 (a korábbi érték)
  const span = AXLE_BAND.bottom - AXLE_BAND.top;
  const gap = Math.min(AXLE_BAND.maxGap, span / (n - 1));
  const first = AXLE_BAND.bottom - gap * (n - 1);
  return Array.from({ length: n }, (_, i) => Math.round(first + i * gap));
};

// Kerék X-koordináták. Az ikerkerekes értékek SZÁNDÉKOSAN megegyeznek a
// kamion hátsó ikertengelyével (TruckBlueprint), hogy a két tervrajz
// vizuálisan egy nyelvet beszéljen.
const X_SINGLE = { L: 84, R: 342 };
const X_TWIN = { LO: 56, LI: 84, RI: 342, RO: 370 };

// A tengelyvonal vége: ikerkeréknél kijjebb ér, hogy ne lógjon túl rajta a kerék
const AXLE_X = { single: [70, 380], twin: [46, 404] };

// ─────────────────────────────────────────────────────────────
// KONFIGURÁCIÓ NORMALIZÁLÁSA
//
// Az igazságforrás a vehicles.axle_config tömb. Ez a függvény bármiből
// előállítja a kanonikus alakot, hogy a hívóknak ne kelljen tudniuk,
// honnan jött az adat:
//   • tömb                      → megtisztítva
//   • { axle_config: [...] }    → abból
//   • { axle_count, twin_wheels } vagy { axleCount, twinWheels }
//                               → visszaesés a régi, egyforma tengelyekre
// ─────────────────────────────────────────────────────────────
export const normalizeAxleConfig = (source) => {
  const raw = Array.isArray(source) ? source : source?.axle_config ?? source?.axleConfig;

  if (Array.isArray(raw) && raw.length > 0) {
    return raw
      .slice(0, MAX_AXLES)
      .map((a) => ({ wheels_per_side: Number(a?.wheels_per_side) === 2 ? 2 : 1 }));
  }

  const n = clampAxles(source?.axle_count ?? source?.axleCount);
  const twin = !!(source?.twin_wheels ?? source?.twinWheels);
  return Array.from({ length: n }, () => ({ wheels_per_side: twin ? 2 : 1 }));
};

// Összes kerék a konfigurációból (tengelyenként 2× az oldalankénti szám)
export const totalWheels = (source) =>
  normalizeAxleConfig(source).reduce((sum, a) => sum + a.wheels_per_side * 2, 0);

// ─────────────────────────────────────────────────────────────
// A TELJES ELRENDEZÉS – kerék-pozíciók, kapszulák, feliratok, tengelyek
// EZ a kerekek EGYETLEN igazságforrása: ebből dolgozik a tervrajz, az
// abroncs-felvitel pozíciólistája és a mérés-varázsló is.
//
// Elfogad tengely-tömböt ÉS a régi (axleCount, twinWheels) alakot is,
// hogy a meglévő hívások változtatás nélkül működjenek.
// ─────────────────────────────────────────────────────────────
export const getTrailerLayout = (spec = 2, legacyTwin = false) => {
  const config = Array.isArray(spec)
    ? normalizeAxleConfig(spec)
    : normalizeAxleConfig({ axle_count: spec, twin_wheels: legacyTwin });

  const n = config.length;
  const ys = computeAxleYs(n);
  const positions = {};
  const capsules = {};
  const labels = {};
  const axleTwin = [];

  config.forEach((axle, i) => {
    const idx = i + 1;
    const y = ys[i];
    const wheelY = y - TH / 2;
    const twin = axle.wheels_per_side === 2;
    axleTwin.push(twin);

    if (twin) {
      // Oldalanként 2 kerék: külső (outer) és belső (inner).
      // A kapszulák egymás alá kerülnek, különben fednék egymást.
      const defs = [
        [`T${idx}_LO`, X_TWIN.LO, 4, y - 20, `Bal ${idx}. tengely · külső`],
        [`T${idx}_LI`, X_TWIN.LI, 4, y + 2, `Bal ${idx}. tengely · belső`],
        [`T${idx}_RI`, X_TWIN.RI, 400, y - 20, `Jobb ${idx}. tengely · belső`],
        [`T${idx}_RO`, X_TWIN.RO, 400, y + 2, `Jobb ${idx}. tengely · külső`],
      ];
      defs.forEach(([id, x, capX, capY, label]) => {
        positions[id] = { x, y: wheelY };
        capsules[id] = { x: capX, y: capY };
        labels[id] = label;
      });
    } else {
      const L = `T${idx}_L`;
      const R = `T${idx}_R`;
      positions[L] = { x: X_SINGLE.L, y: wheelY };
      positions[R] = { x: X_SINGLE.R, y: wheelY };
      capsules[L] = { x: 4, y: y - 9 };
      capsules[R] = { x: 400, y: y - 9 };
      labels[L] = `Bal ${idx}. tengely`;
      labels[R] = `Jobb ${idx}. tengely`;
    }
  });

  return { n, config, axleTwin, axleYs: ys, positions, capsules, labels };
};

// Demo-adat (ha nincs valódi jármű) – az utolsó pozíció üres (szürke teszt)
export const getTrailerDemo = (spec = 2, legacyTwin = false) => {
  const { labels } = getTrailerLayout(spec, legacyTwin);
  const keys = Object.keys(labels);
  const sample = [
    { pressure: 9.0, tread: 13, status: "good" },
    { pressure: 7.3, tread: 7, status: "warning" },
    { pressure: 8.8, tread: 12, status: "good" },
    { pressure: 6.4, tread: 4, status: "critical" },
    { pressure: 9.1, tread: 14, status: "good" },
  ];
  const demo = {};
  keys.forEach((k, i) => {
    if (i === keys.length - 1) {
      demo[k] = null; // utolsó üres
      return;
    }
    demo[k] = { id: k, position: labels[k], ...sample[i % sample.length] };
  });
  return demo;
};

export const trailerTypeLabel = (spec = 2, legacyTwin = false) => {
  const { n, axleTwin } = getTrailerLayout(spec, legacyTwin);
  const wheels = axleTwin.reduce((s, t) => s + (t ? 4 : 2), 0);
  if (axleTwin.every((t) => t)) return `Pótkocsi · ${n} Tengely · Ikerkerék`;
  if (axleTwin.some((t) => t)) return `Pótkocsi · ${n} Tengely · Vegyes (${wheels} kerék)`;
  return `Pótkocsi · ${n} Tengely`;
};

const TrailerBlueprint = ({
  tires, colorMode, vehicleType, selectedId, onTirePress,
  axleConfig = null, axleCount = 2, twinWheels = false,
}) => {
  const [layout, setLayout] = useState({ width: 0, height: 0 });
  // Az axleConfig az elsődleges; nélküle a régi két mezőre esünk vissza
  const { positions, capsules, axleYs, axleTwin } = getTrailerLayout(
    axleConfig ?? axleCount,
    twinWheels,
  );

  // A plató alja a leghátsó tengelyhez igazodik (legalább 700-ig)
  const deckBottom = Math.max(700, axleYs[axleYs.length - 1] + 36);
  const deckH = deckBottom - 130;
  const railBottom = deckBottom - 12;

  return (
    <View style={{ flex: 1 }} onLayout={(e) => setLayout(e.nativeEvent.layout)}>
      <Svg viewBox="0 0 450 800" preserveAspectRatio="xMidYMid meet" style={{ width: "100%", height: "100%" }}>

        {/* ── VONÓRÚD (DRAWBAR) ── */}
        <Path d="M225 56 L188 130 L262 130 Z" stroke={LINE} strokeWidth={LW} fill="none" strokeLinejoin="round" />
        <Path d="M225 70 L200 124 L250 124 Z" stroke={SOFT} strokeWidth={LW * 0.65} fill="none" strokeLinejoin="round" />
        <Circle cx="225" cy="70" r="7" stroke={ACC} strokeWidth={LW} fill="none" />
        <Circle cx="225" cy="70" r="2.5" fill={ACC} />

        {/* ── PLATÓ / PÓDIUM VÁZ ── */}
        <Rect x="150" y="130" width="150" height={deckH} rx="10" stroke={LINE} strokeWidth={LW * 1.4} fill="rgba(57,230,255,0.02)" />
        <Rect x="158" y="140" width="134" height={deckH - 20} rx="8" stroke={SOFT} strokeWidth={LW * 0.65} fill="none" />

        {/* Hossztartók */}
        <Line x1="198" y1="150" x2="198" y2={railBottom} stroke={LINE} strokeWidth={LW * 1.4} strokeLinecap="round" />
        <Line x1="252" y1="150" x2="252" y2={railBottom} stroke={LINE} strokeWidth={LW * 1.4} strokeLinecap="round" />
        <Line x1="225" y1="80"  x2="225" y2={railBottom} stroke={ACC}  strokeWidth={LW * 0.6} strokeLinecap="round" />

        {/* Támasztóláb (landing gear) elöl */}
        <Rect x="168" y="236" width="12" height="22" rx="2" stroke={SOFT} strokeWidth={LW} fill="none" />
        <Rect x="270" y="236" width="12" height="22" rx="2" stroke={SOFT} strokeWidth={LW} fill="none" />
        <Line x1="180" y1="247" x2="270" y2="247" stroke={SOFT} strokeWidth={LW * 0.6} strokeDasharray="4 5" />
        <Circle cx="160" cy="140" r="2.5" fill={ACC} />
        <Circle cx="290" cy="140" r="2.5" fill={ACC} />

        {/* ── TENGELYEK (dinamikus) ── */}
        {axleYs.map((y, i) => {
          const [ax1, ax2] = axleTwin[i] ? AXLE_X.twin : AXLE_X.single;
          return (
          <G key={`axle-${y}`}>
            <Line x1={ax1} y1={y} x2={ax2} y2={y} stroke={LINE} strokeWidth={LW * 1.7} strokeLinecap="round" />
            <Circle cx="225" cy={y} r="9" stroke={SOFT} strokeWidth={LW} fill="none" />
            <Circle cx="225" cy={y} r="3" fill={ACC} />
          </G>
          );
        })}

        {/* Hátsó alfutásgátló */}
        <Line x1="160" y1={deckBottom + 10} x2="290" y2={deckBottom + 10} stroke={LINE} strokeWidth={LW * 1.7} strokeLinecap="round" />
        <Rect x="166" y={deckBottom} width="18" height="10" rx="2" stroke={ACC} strokeWidth={LW * 0.65} fill="none" />
        <Rect x="266" y={deckBottom} width="18" height="10" rx="2" stroke={ACC} strokeWidth={LW * 0.65} fill="none" />

        {/* ── KEREKEK ── */}
        {Object.entries(positions).map(([id, pos]) => (
          <TireSVG
            key={id}
            pos={pos}
            isSelected={selectedId === id}
            displayStatus={getTireDisplayStatus(tires[id], colorMode, vehicleType)}
          />
        ))}

        {/* ── ADATKAPSZULÁK ── */}
        {Object.entries(capsules).map(([id, cp]) => (
          <TireCapsule key={`cap-${id}`} cp={cp} tire={tires[id]} colorMode={colorMode} vehicleType={vehicleType} />
        ))}
      </Svg>

      {/* TOUCH OVERLAY-EK */}
      <TireTouchOverlays positions={positions} layout={layout} onPress={onTirePress} />
    </View>
  );
};

export default TrailerBlueprint;
