// =============================================================
// blueprintCore – megosztott gumiabroncs-blueprint építőelemek
//
// Mind a TruckBlueprint, mind a TrailerBlueprint ezeket használja,
// így a kerekek megjelenése, a LED-pontok, a 3-szintű színezés
// (tireConfig.js) és a touch-kezelés mindenhol AZONOS.
// =============================================================

import { useEffect, useRef } from "react";
import { Animated, TouchableOpacity } from "react-native";
import { Circle, G, Line, Rect, Text as SvgText } from "react-native-svg";
import { getTireStatusFromValue } from "../../../constants/tireConfig";
import { STATUS_TRIAD } from "../../../theme/status";

const AnimatedRect = Animated.createAnimatedComponent(Rect);

// --- Stílus-konstansok (high-tech blueprint) ---
export const LW = 1.25;
export const LINE = "rgba(228,241,255,0.86)";
export const SOFT = "rgba(150,190,234,0.30)";
export const ACC = "#39e6ff";
export const TW = 24;   // kerék szélesség
export const TH = 58;   // kerék magasság

// Közös viewBox méret minden blueprintnél
export const SVG_W = 450;
export const SVG_H = 800;

// Kapszula méret
export const CAP_W = 46;
export const CAP_H = 18;

// A blueprint sötét felület → a triád "bright" változatát használja (egy forrásból)
export const STATUS = {
  good:     { color: STATUS_TRIAD.good.bright,     bg: STATUS_TRIAD.good.bg,     label: "OK" },
  warning:  { color: STATUS_TRIAD.warning.bright,  bg: STATUS_TRIAD.warning.bg,  label: "FIGYELEM" },
  critical: { color: STATUS_TRIAD.critical.bright, bg: STATUS_TRIAD.critical.bg, label: "KRITIKUS" },
  unknown:  { color: "rgba(255,255,255,0.45)", bg: "rgba(255,255,255,0.04)", label: "ISMERETLEN" },
  empty:    { color: "#334155", bg: "rgba(51,65,85,0.18)",    label: "ÜRES" },
};

// Megjelenítési státusz az aktív mód + járműtípus szerint (tireConfig.js).
// Üres pozíció (nincs gumi) → "empty" (szürke).
export const getTireDisplayStatus = (tire, mode, vehicleType = "default") => {
  if (!tire) return "empty";
  if (mode === "tread") return getTireStatusFromValue(tire.tread, "mm", vehicleType);
  return getTireStatusFromValue(tire.pressure, "bar", vehicleType);
};

// Kapszula-szöveg az aktív mód szerint
export const getCapsuleText = (tire, mode) => {
  if (!tire) return "+";
  if (mode === "tread") return tire.tread != null ? `${tire.tread} mm` : "– mm";
  return tire.pressure != null ? `${tire.pressure} bar` : "– bar";
};

// SVG viewBox koordináták → képernyő-koordináta (xMidYMid meet)
export const getSvgToScreenRect = (layout, svgX, svgY, svgW, svgH) => {
  if (!layout?.width || !layout?.height) return null;
  const scale = Math.min(layout.width / SVG_W, layout.height / SVG_H);
  const offsetX = (layout.width - SVG_W * scale) / 2;
  const offsetY = (layout.height - SVG_H * scale) / 2;
  return {
    position: "absolute",
    left:   offsetX + svgX * scale,
    top:    offsetY + svgY * scale,
    width:  svgW * scale,
    height: svgH * scale,
  };
};

// ── Egy kerék (SVG, vizuális) – a touch-ot a TireTouchOverlays végzi ──
export const TireSVG = ({ pos, isSelected, displayStatus }) => {
  const { x, y } = pos;
  const s = STATUS[displayStatus] ?? STATUS.unknown;
  const isCritical = displayStatus === "critical";
  const isEmpty = displayStatus === "empty";

  const pulseAnim = useRef(new Animated.Value(0)).current;
  useEffect(() => {
    if (!isCritical) { pulseAnim.setValue(0); return; }
    const loop = Animated.loop(
      Animated.sequence([
        Animated.timing(pulseAnim, { toValue: 1, duration: 900, useNativeDriver: false }),
        Animated.timing(pulseAnim, { toValue: 0, duration: 900, useNativeDriver: false }),
      ])
    );
    loop.start();
    return () => loop.stop();
  }, [isCritical, pulseAnim]);

  const cx = x + TW / 2;
  const cy = y + TH / 2;

  return (
    <G>
      {isCritical && (
        <AnimatedRect
          x={x} y={y} width={TW} height={TH} rx={4}
          fill={s.color}
          fillOpacity={pulseAnim.interpolate({ inputRange: [0, 1], outputRange: [0.08, 0.3] })}
          stroke="none"
        />
      )}
      {/* FIX-89: a react-native-svg nem veszi vissza a szaggatást, ha a
          strokeDasharray undefined-ra vált (üres → felszerelt) – ezért a
          kulccsal új elemet kap, amikor az állapot változik */}
      <Rect
        key={isEmpty ? "tire-empty" : "tire-mounted"}
        x={x} y={y} width={TW} height={TH} rx={4}
        stroke={isSelected ? ACC : s.color}
        strokeWidth={isSelected ? 2 : 1.5}
        strokeDasharray={isEmpty ? "4 4" : undefined}
        fill={isEmpty ? "rgba(51,65,85,0.10)" : isSelected ? "rgba(57,230,255,0.08)" : "rgba(57,230,255,0.03)"}
      />
      <Line x1={x + 7}      y1={y + 4} x2={x + 7}      y2={y + TH - 4} stroke={s.color} strokeWidth={1.2} opacity={isEmpty ? 0.3 : 0.5} />
      <Line x1={x + TW - 7} y1={y + 4} x2={x + TW - 7} y2={y + TH - 4} stroke={s.color} strokeWidth={1.2} opacity={isEmpty ? 0.3 : 0.5} />
      {isEmpty ? (
        <SvgText x={cx} y={cy + 5} fontSize={16} fontWeight="700" fill={s.color} textAnchor="middle">+</SvgText>
      ) : (
        <Circle cx={cx} cy={cy} r={3} fill={s.color} />
      )}
      {isSelected && (
        <Rect x={x - 4} y={y - 4} width={TW + 8} height={TH + 8} rx={7} fill="none" stroke={ACC} strokeWidth={1} opacity={0.6} />
      )}
    </G>
  );
};

// ── Egy adatkapszula (SVG) – bar / mm érték a státusz színével ──
export const TireCapsule = ({ cp, tire, colorMode, vehicleType }) => {
  const ds = getTireDisplayStatus(tire, colorMode, vehicleType);
  const s = STATUS[ds] ?? STATUS.unknown;
  return (
    <G>
      <Rect
        key={ds === "empty" ? "cap-empty" : "cap-filled"}
        x={cp.x} y={cp.y} width={CAP_W} height={CAP_H} rx={CAP_H / 2}
        fill={s.bg} stroke={s.color} strokeWidth={1}
        strokeDasharray={ds === "empty" ? "3 3" : undefined}
      />
      <SvgText
        x={cp.x + CAP_W / 2}
        y={cp.y + CAP_H / 2 + 3.5}
        fontSize={10}
        fontWeight="700"
        fill={s.color}
        textAnchor="middle"
      >
        {getCapsuleText(tire, colorMode)}
      </SvgText>
    </G>
  );
};

// ── Abszolút pozicionált, kattintható touch-területek a kerekekhez ──
// A kerék vizuálisan csak TW×TH (24×58 SVG-egység), ami skálázva ~30px
// SZÉLES → a 44pt iOS / 48dp Android minimum ALATT (kesztyűs félretap).
// Ezért a touch-területet minden oldalon kitágítjuk (TOUCH_PAD), de a
// SZOMSZÉDOS kerekek közt a felezővonalnál elvágjuk: így a zónák soha nem
// fedik egymást (ikerkeréknél különben a szomszéd kerék nyílna meg). Ha az
// elvágás miatt a minimumnál keskenyebb lenne, a szabad oldala felé tágul.
export const TOUCH_PAD = 14; // SVG-egység extra minden oldalon
const MIN_TARGET = 48;       // dp – Android/iOS ajánlott minimum

// Nem átfedő zónák SVG-egységben. minWidth: a minimális szélesség SVG-egységben.
export const getTouchZones = (positions, minWidth = 0) => {
  const wheels = Object.entries(positions);
  return Object.fromEntries(
    wheels.map(([id, { x, y }]) => {
      let left = x - TOUCH_PAD;
      let right = x + TW + TOUCH_PAD;
      let top = y - TOUCH_PAD;
      let bottom = y + TH + TOUCH_PAD;
      // A soron belüli legközelebbi szomszédig terjedhet (felezővonal)
      let minLeft = 0;
      let maxRight = SVG_W;

      wheels.forEach(([otherId, o]) => {
        if (otherId === id) return;
        if (Math.abs(o.y - y) < TH) {
          const mid = (o.x + x + TW) / 2;
          if (o.x > x) maxRight = Math.min(maxRight, mid);
          else minLeft = Math.max(minLeft, mid);
        } else {
          const mid = (o.y + y + TH) / 2;
          if (o.y > y) bottom = Math.min(bottom, mid);
          else top = Math.max(top, mid);
        }
      });

      left = Math.max(left, minLeft);
      right = Math.min(right, maxRight);
      // Hiányzó szélesség: előbb kifelé/befelé egyenlően, majd amerre még van hely
      const missing = Math.max(0, minWidth - (right - left));
      left = Math.max(minLeft, left - missing / 2);
      right = Math.min(maxRight, right + missing / 2);
      right = Math.min(maxRight, Math.max(right, left + minWidth));
      left = Math.max(minLeft, Math.min(left, right - minWidth));

      return [id, { x: left, y: top, width: right - left, height: bottom - top }];
    })
  );
};

export const TireTouchOverlays = ({ positions, layout, onPress }) => {
  if (!layout?.width || !layout?.height) return null;
  const scale = Math.min(layout.width / SVG_W, layout.height / SVG_H);
  const zones = getTouchZones(positions, MIN_TARGET / scale);

  return Object.entries(zones).map(([id, z]) => (
    <TouchableOpacity
      key={id}
      testID={`tire-touch-${id}`}
      style={getSvgToScreenRect(layout, z.x, z.y, z.width, z.height)}
      onPress={() => onPress(id)}
      activeOpacity={0.4}
    />
  ));
};
