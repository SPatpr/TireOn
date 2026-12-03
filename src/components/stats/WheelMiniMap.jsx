// =============================================================
// WheelMiniMap – a kerékjelölő (WheelPositionMap) kicsi, nem interaktív
// változata a Statisztika cserelistájához (44 × 60 pt).
//
// Ugyanabból a tengely/kerék modellből dolgozik (getStatsLayout →
// { kind, axles[{ twin, wheels[{ code, side, outer }] }] }), és ugyanazzal
// a pozíciókóddal (FL, RR1, T2_LO…) jelöli ki az érintett kereket.
//
// A glow nem natív árnyék, hanem egy halvány, 2 pt-tal nagyobb „halo”
// téglalap a kerék mögött, így iOS-en és Androidon egyformán néz ki.
// =============================================================

import { StyleSheet, View } from "react-native";

import { COLORS } from "../../theme/colors";
import { getStatsLayout } from "./statsLayout";

export const MINI_W = 44;
export const MINI_H = 60;

const WHEEL_W = 4;
// A pozícionálás a keret (1 pt) BELSEJÉHEZ képest történik → a rajzterület
// 42 pt széles, a középvonal x = 21. A felépítmény 13–29, így a kerekek erre
// a középre tükrözve ülnek (x ↔ 42 − x − WHEEL_W), és 1 pt rés marad a
// felépítmény és a belső ikerkerék között.
const TWIN_X = { LO: 3, LI: 8, RI: 30, RO: 35 };
const SINGLE_X = { L: 7, R: 31 };

// Egy jármű „mini” elrendezése a listasor adataiból. A tengelyszámot az RPC
// nem adja vissza, ezért pótkocsinál a kódból becsüljük: legalább 3 tengely
// (a referencia), vagy annyi, ahányadik tengelyen a kerék ül. Az iker/szimpla
// jelleg a kód O/I végződéséből jön.
const TRAILER_CODE = /^T(\d+)_([LR])([OI])?$/;

export const miniLayoutFor = (vehicleType, positionCode) => {
  const code = String(positionCode ?? "").trim().toUpperCase();
  const m = TRAILER_CODE.exec(code);
  if (m || String(vehicleType ?? "").startsWith("trailer")) {
    const axleNo = m ? Number(m[1]) : 3;
    return getStatsLayout({
      type: "trailer",
      axle_count: Math.max(3, axleNo),
      twin_wheels: m ? !!m[3] : true,
    });
  }
  // Személyautó-kódok (RL / RR) vagy car típus
  if (vehicleType === "car" || code === "RL" || code === "RR") return getStatsLayout({ type: "car" });
  return getStatsLayout({ type: "truck" });
};

// Tiszta geometria-függvény (tesztelhető). y = a kerék TETEJE.
export const computeMiniGeometry = (layout) => {
  const kind = layout?.kind ?? "truck";
  const axles = layout?.axles ?? [];
  const n = Math.max(axles.length, 1);
  const shapes = [];
  const tops = [];
  const heights = [];

  if (kind === "trailer") {
    shapes.push({ x: 13, y: 4, w: 16, h: 50, radius: 3 });
    const gap = n <= 3 ? 10 : Math.min(10, 36 / (n - 1));
    axles.forEach((_, i) => {
      tops.push(44 - (n - 1 - i) * gap);
      heights.push(Math.min(8, gap - 2));
    });
  } else if (kind === "car") {
    shapes.push({ x: 13, y: 5, w: 16, h: 50, radius: 6 });
    tops.push(10, 41);
    heights.push(9, 9);
  } else {
    // Vontató: fülke + gerinc, kormányzott tengely elöl, a többi hátul
    shapes.push({ x: 13, y: 4, w: 16, h: 11, radii: [4, 4, 2, 2] });
    const rear = n - 1;
    const gap = rear > 1 ? Math.min(13, 24 / (rear - 1)) : 0;
    tops.push(7);
    heights.push(9);
    for (let j = 0; j < rear; j++) {
      tops.push(40 - (rear - 1 - j) * gap);
      heights.push(rear > 1 ? Math.min(11, gap - 2) : 11);
    }
    const lastBottom = tops[tops.length - 1] + heights[heights.length - 1];
    shapes.push({ x: 19, y: 15, w: 4, h: lastBottom - 15, radius: 1 });
  }

  const wheels = [];
  axles.forEach((axle, i) => {
    axle.wheels.forEach((wh) => {
      const x = axle.twin ? TWIN_X[`${wh.side}${wh.outer ? "O" : "I"}`] : SINGLE_X[wh.side];
      wheels.push({ code: wh.code, x, y: tops[i], w: WHEEL_W, h: heights[i] });
    });
  });
  return { kind, shapes, wheels };
};

const WheelMiniMap = ({ vehicleType, axles, highlightId, color, accessibilityLabel }) => {
  const layout = axles
    ? { kind: String(vehicleType ?? "").startsWith("trailer") ? "trailer" : vehicleType === "car" ? "car" : "truck", axles }
    : miniLayoutFor(vehicleType, highlightId);
  const geo = computeMiniGeometry(layout);
  const hl = String(highlightId ?? "").trim().toUpperCase();

  return (
    <View
      style={styles.box}
      accessible
      accessibilityRole="image"
      accessibilityLabel={accessibilityLabel}
    >
      {geo.shapes.map((s, i) => (
        <View
          key={`s${i}`}
          style={[
            styles.abs,
            { left: s.x, top: s.y, width: s.w, height: s.h, backgroundColor: COLORS.truckBody },
            s.radii
              ? {
                  borderTopLeftRadius: s.radii[0],
                  borderTopRightRadius: s.radii[1],
                  borderBottomRightRadius: s.radii[2],
                  borderBottomLeftRadius: s.radii[3],
                }
              : { borderRadius: s.radius },
          ]}
        />
      ))}
      {geo.wheels.map((w) => {
        const on = w.code === hl;
        return (
          <View key={w.code} pointerEvents="none">
            {on && (
              <View
                style={[
                  styles.abs,
                  styles.halo,
                  { left: w.x - 2, top: w.y - 2, width: w.w + 4, height: w.h + 4, backgroundColor: color },
                ]}
              />
            )}
            <View
              style={[
                styles.abs,
                styles.wheel,
                { left: w.x, top: w.y, width: w.w, height: w.h, backgroundColor: on ? color : COLORS.wheelIdle },
              ]}
            />
          </View>
        );
      })}
    </View>
  );
};

export default WheelMiniMap;

const styles = StyleSheet.create({
  box: {
    width: MINI_W,
    height: MINI_H,
    borderRadius: 10,
    backgroundColor: COLORS.bg,
    borderWidth: 1,
    borderColor: COLORS.cardBorder,
    overflow: "hidden",
  },
  abs: { position: "absolute" },
  wheel: { borderRadius: 1.5 },
  halo: { borderRadius: 3.5, opacity: 0.35 },
});
