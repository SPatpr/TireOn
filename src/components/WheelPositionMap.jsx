// =============================================================
// WheelPositionMap – a mérés-varázsló kerékjelölője
//
// Felülnézeti jármű-rajz (fülke, alváz, tengelyek, kerekek), amelyen
// pontosan egy kerék pulzál: a most mérendő. Ikerkeréknél egy fehér
// „gondolatbuborék" kinagyítja a kerékpárt, és kiemeli a KÜLSŐ / BELSŐ kereket.
//
// Adatvezérelt: a geometria a getStatsLayout() tengelylistájából generálódik
// (4×2 vontató, autó, 1–N tengelyes pótkocsi, szimpla / iker tengelyek).
// Referencia-rajzterület: 340 pt széles, a kártya szélességéhez skálázva.
//
// Állapotok: current (cián, pulzál) · done (teal + pipa) · todo (szürke)
//            · missing (szaggatott – nincs felszerelt gumi)
// Reduce Motion mellett nincs animáció, csak a statikus glow.
// =============================================================

import { MaterialCommunityIcons } from "@expo/vector-icons";
import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { Platform, Pressable, StyleSheet, Text, View, useWindowDimensions } from "react-native";
import Animated, {
  Easing,
  useAnimatedStyle,
  useSharedValue,
  withRepeat,
  withSequence,
  withTiming,
} from "react-native-reanimated";

import { useReduceMotion } from "../lib/useReduceMotion";
import { COLORS } from "../theme/colors";

// A közös tokenek a theme/colors.js-ből (a Statisztika is ezeket használja)
export const MAP_COLORS = {
  card: COLORS.card,
  cardBorder: COLORS.cardBorder,
  body: COLORS.truckBody,
  line: "#3E5784",
  saddle: COLORS.surface2,
  label: "#8494B0",
  legend: COLORS.muted,
  cyan: COLORS.accent,
  done: "#2F7F92",
  todo: COLORS.wheelIdle,
  todoBorder: "#56698F",
  missingBorder: "rgba(132,148,176,0.45)",
};

// RN 0.86-ból kikerült a StyleSheet.absoluteFillObject → saját kitöltő stílus
const FILL = { position: "absolute", top: 0, left: 0, right: 0, bottom: 0 };

const REF_W = 340;
const MIN_H = 268;
const REAR_Y = 230; // a leghátsó tengely középvonala
const FRONT_Y = 74.5; // a kormányzott tengely középvonala (fülke alatt)
const MIN_TOUCH = 44;

const BUBBLE_W = 140;
const BUBBLE_H = 90;

// ─────────────────────────────────────────────────────────────
// Geometria (referencia-koordinátákban) – tesztelhető, tiszta függvény
// ─────────────────────────────────────────────────────────────
const TWIN_X = { LO: 68, LI: 91, RI: 229, RO: 252 };
const FRONT_SINGLE_X = { L: 83, R: 237 };
const SINGLE_X = { L: 75, R: 245 };

const axleYs = (n, hasCab) => {
  if (hasCab) {
    const rear = n - 1;
    if (rear <= 0) return [FRONT_Y];
    const gap = rear > 1 ? Math.min(58, (REAR_Y - 140) / (rear - 1)) : 0;
    return [FRONT_Y, ...Array.from({ length: rear }, (_, i) => REAR_Y - (rear - 1 - i) * gap)];
  }
  // Pótkocsi: a tengelycsoport hátul; sok tengelynél felülről lefelé, 58 pt-onként
  if (n <= 3) return Array.from({ length: n }, (_, i) => REAR_Y - (n - 1 - i) * 60);
  return Array.from({ length: n }, (_, i) => 60 + i * 58);
};

export const computeMapGeometry = (layout) => {
  const kind = layout?.kind ?? "truck";
  const axles = layout?.axles ?? [];
  const hasCab = kind !== "trailer";
  const ys = axleYs(Math.max(axles.length, 1), hasCab);

  const wheels = [];
  const axleLines = [];
  axles.forEach((axle, i) => {
    const cy = ys[i];
    const isFrontCab = hasCab && i === 0;
    const twin = !!axle.twin;
    const h = isFrontCab ? 46 : 48;
    const xs = [];
    axle.wheels.forEach((wh) => {
      let x;
      if (twin) x = TWIN_X[`${wh.side}${wh.outer ? "O" : "I"}`];
      else x = (isFrontCab ? FRONT_SINGLE_X : SINGLE_X)[wh.side];
      xs.push(x);
      wheels.push({
        code: wh.code,
        side: wh.side,
        dual: twin ? (wh.outer ? "outer" : "inner") : undefined,
        axleIndex: i,
        x,
        y: cy - h / 2,
        w: 20,
        h,
      });
    });
    const minX = Math.min(...xs);
    const maxX = Math.max(...xs);
    axleLines.push(
      isFrontCab
        ? { x: 95, y: cy - 2.5, w: 150, h: 5 }
        : { x: minX + 4, y: cy - 3, w: maxX + 16 - (minX + 4), h: 6 }
    );
  });

  const lastY = ys[ys.length - 1];
  return {
    kind,
    hasCab,
    ys,
    wheels,
    axleLines,
    railTop: hasCab ? 92 : 30,
    railBottom: lastY + 28,
    saddleTop: kind === "truck" ? lastY - 62 : null,
    height: Math.max(MIN_H, lastY + 38),
  };
};

// Buborék + pöttyök helye a mérendő ikerkerék fölött (vagy ha nem fér, alatta)
export const computeBubble = (wheel) => {
  if (!wheel?.dual) return null;
  const right = wheel.side === "R";
  const above = wheel.y - 122 >= 18;
  const bottom = wheel.y + wheel.h;
  return {
    side: wheel.side,
    dual: wheel.dual,
    left: right ? 192 : 8,
    top: above ? wheel.y - 122 : bottom + 28,
    small: { left: right ? 260 : 73, top: above ? wheel.y - 11 : bottom + 4, size: 7 },
    big: { left: right ? 251 : 77, top: above ? wheel.y - 28 : bottom + 13, size: 12 },
    // a buborék a kerék felőli alsó (vagy felső) sarokból „nő ki"
    origin: `${right ? 75 : 25}% ${above ? 100 : 0}%`,
    // felülnézet: a külső kerék mindig a jármű szélén
    order: right ? ["inner", "outer"] : ["outer", "inner"],
  };
};

// ─────────────────────────────────────────────────────────────
// Pulzáló gyűrű (1.6 s, ease-out; 0 → ~9 pt tágulás, közben elhalványul)
// ─────────────────────────────────────────────────────────────
const PulseRing = ({ w, h, radius, reduce }) => {
  const p = useSharedValue(0);
  useEffect(() => {
    if (reduce) { p.value = 0; return; }
    p.value = 0;
    p.value = withRepeat(withTiming(1, { duration: 1600, easing: Easing.out(Easing.ease) }), -1, false);
  }, [p, reduce]);
  const style = useAnimatedStyle(() => ({
    opacity: 0.75 * (1 - p.value),
    transform: [{ scaleX: 1 + (p.value * 18) / w }, { scaleY: 1 + (p.value * 18) / h }],
  }));
  if (reduce) return null;
  return (
    <Animated.View
      pointerEvents="none"
      style={[StyleSheet.absoluteFill, { borderRadius: radius, borderWidth: 2, borderColor: "rgba(91,211,234,0.75)" }, style]}
    />
  );
};

// Állandó glow – mindkét platformon View-rétegekkel (az Android-shadow nem színezhető
// megbízhatóan), iOS-en még egy cián shadow is rákerül.
const Glow = ({ s, radius }) => (
  <>
    <View pointerEvents="none" style={[styles.glow, { margin: -8 * s, borderRadius: radius + 8 * s, opacity: 0.14 }]} />
    <View pointerEvents="none" style={[styles.glow, { margin: -4 * s, borderRadius: radius + 4 * s, opacity: 0.26 }]} />
  </>
);

// Futófelület-csíkozás: 2 pt csík / 4 pt köz, 22% fekete
const Tread = ({ h, s }) => {
  const count = Math.floor(h / 6);
  return (
    <View pointerEvents="none" style={StyleSheet.absoluteFill}>
      {Array.from({ length: count }, (_, i) => (
        <View key={i} style={[styles.stripe, { top: (2 + i * 6) * s, height: 2 * s }]} />
      ))}
    </View>
  );
};

const WHEEL_LOOK = {
  current: { backgroundColor: MAP_COLORS.cyan, borderColor: "#FFFFFF" },
  done: { backgroundColor: MAP_COLORS.done, borderColor: MAP_COLORS.done },
  todo: { backgroundColor: MAP_COLORS.todo, borderColor: MAP_COLORS.todoBorder },
  missing: { backgroundColor: "transparent", borderColor: MAP_COLORS.missingBorder, borderStyle: "dashed" },
};

const WheelMark = ({ wheel, state, s, reduce, onPress }) => {
  const w = wheel.w * s;
  const h = wheel.h * s;
  const radius = 5 * s;
  const hitSlop = {
    left: Math.max(0, (MIN_TOUCH - w) / 2),
    right: Math.max(0, (MIN_TOUCH - w) / 2),
    top: Math.max(0, (MIN_TOUCH - h) / 2),
    bottom: Math.max(0, (MIN_TOUCH - h) / 2),
  };
  const current = state === "current";
  const body = (
    <>
      {current && <Glow s={s} radius={radius} />}
      {current && <PulseRing w={w} h={h} radius={radius} reduce={reduce} />}
      <View
        testID={`wheel-${state}`}
        style={[
          styles.wheelBody,
          { borderRadius: radius },
          WHEEL_LOOK[state] ?? WHEEL_LOOK.todo,
          current && styles.iosGlow,
        ]}
      >
        {state !== "missing" && <Tread h={wheel.h} s={s} />}
        {state === "done" && <MaterialCommunityIcons name="check-bold" size={12 * s} color="#FFFFFF" />}
      </View>
    </>
  );
  const frame = { position: "absolute", left: wheel.x * s, top: wheel.y * s, width: w, height: h };
  if (!onPress) return <View style={frame} pointerEvents="none">{body}</View>;
  return (
    <Pressable style={frame} hitSlop={hitSlop} onPress={() => onPress(wheel.code)} accessible={false}>
      {body}
    </Pressable>
  );
};

// ─────────────────────────────────────────────────────────────
// Gondolatbuborék (csak ha a mérendő kerék ikerkerék)
// ─────────────────────────────────────────────────────────────
const BubbleWheel = ({ highlighted, s, reduce, label }) => {
  const w = 26 * s;
  const h = 50 * s;
  const radius = 7 * s;
  return (
    <View style={styles.bubbleCol}>
      <View style={{ width: w, height: h }}>
        {highlighted && <PulseRing w={w} h={h} radius={radius} reduce={reduce} />}
        <View
          testID={highlighted ? "bubble-wheel-highlighted" : "bubble-wheel"}
          style={[
            styles.wheelBody,
            { borderRadius: radius },
            highlighted
              ? { backgroundColor: MAP_COLORS.cyan, borderColor: "#0B7F99" }
              : { backgroundColor: "#C9D2DF", borderColor: "#AEB9C9" },
          ]}
        />
      </View>
      {highlighted ? (
        <View style={[styles.pill, { marginTop: 6 * s }]}>
          <Text style={[styles.pillText, { fontSize: 10 * Math.min(s, 1.15) }]}>{label}</Text>
        </View>
      ) : (
        <Text style={[styles.bubbleText, { marginTop: 8 * s, fontSize: 10 * Math.min(s, 1.15) }]}>{label}</Text>
      )}
    </View>
  );
};

const ThoughtBubble = ({ bubble, visible, s, reduce, words, animKey }) => {
  const scale = useSharedValue(visible ? 1 : 0.6);
  const opacity = useSharedValue(visible ? 1 : 0);
  useEffect(() => {
    if (reduce) {
      scale.value = 1;
      opacity.value = visible ? 1 : 0;
      return;
    }
    if (visible) {
      scale.value = 0.6;
      opacity.value = 0;
      scale.value = withSequence(
        withTiming(1.05, { duration: 230, easing: Easing.out(Easing.ease) }),
        withTiming(1, { duration: 120, easing: Easing.inOut(Easing.ease) })
      );
      opacity.value = withTiming(1, { duration: 200 });
    } else {
      opacity.value = withTiming(0, { duration: 200 });
    }
  }, [animKey, visible, reduce, scale, opacity]);

  const bubbleStyle = useAnimatedStyle(() => ({ opacity: opacity.value, transform: [{ scale: scale.value }] }));
  const dotsStyle = useAnimatedStyle(() => ({ opacity: opacity.value }));
  if (!bubble) return null;

  const dot = (d) => ({
    left: d.left * s,
    top: d.top * s,
    width: d.size * s,
    height: d.size * s,
    borderRadius: (d.size * s) / 2,
  });
  return (
    <>
      <Animated.View pointerEvents="none" style={[StyleSheet.absoluteFill, dotsStyle]}>
        <View style={[styles.dot, dot(bubble.small)]} />
        <View style={[styles.dot, dot(bubble.big)]} />
      </Animated.View>
      <Animated.View
        pointerEvents="none"
        testID="thought-bubble"
        style={[
          styles.bubble,
          {
            left: bubble.left * s,
            top: bubble.top * s,
            width: BUBBLE_W * s,
            height: BUBBLE_H * s,
            borderRadius: 30 * s,
            gap: 14 * s,
            paddingTop: 10 * s,
            transformOrigin: bubble.origin,
          },
          bubbleStyle,
        ]}
      >
        {bubble.order.map((pos) => (
          <BubbleWheel
            key={pos}
            highlighted={pos === bubble.dual}
            label={pos === "outer" ? words.outer : words.inner}
            s={s}
            reduce={reduce}
          />
        ))}
      </Animated.View>
    </>
  );
};

// ─────────────────────────────────────────────────────────────
// Jármű-test (dekoratív, nem fókuszálható)
// ─────────────────────────────────────────────────────────────
const Chassis = ({ geo, s }) => {
  const r = (x, y, w, h) => ({ position: "absolute", left: x * s, top: y * s, width: w * s, height: h * s });
  const railH = geo.railBottom - geo.railTop;
  return (
    <View pointerEvents="none" style={StyleSheet.absoluteFill} importantForAccessibility="no-hide-descendants">
      <View style={[r(137, geo.railTop, 7, railH), styles.rail]} />
      <View style={[r(196, geo.railTop, 7, railH), styles.rail]} />
      {geo.kind === "trailer" && (
        <>
          <View style={[r(120, 30, 100, 4), styles.axleLine]} />
          <View style={[r(162, 40, 16, 16), styles.saddle, { borderRadius: 8 * s }]} />
        </>
      )}
      {geo.saddleTop != null && (
        <View style={[r(148, geo.saddleTop, 44, 44), styles.saddle, { borderRadius: 22 * s, borderWidth: 2 }]} />
      )}
      {geo.axleLines.map((a, i) => (
        <View key={i} style={[r(a.x, a.y, a.w, a.h), styles.axleLine, { borderRadius: 3 * s }]} />
      ))}
      {geo.hasCab && (
        <View
          style={[
            r(105, 24, 130, 68),
            styles.cab,
            {
              borderTopLeftRadius: 16 * s,
              borderTopRightRadius: 16 * s,
              borderBottomLeftRadius: 8 * s,
              borderBottomRightRadius: 8 * s,
            },
          ]}
        >
          <View style={[r(11 - 1.5 / s, 7 - 1.5 / s, 108, 11), styles.axleLine, { borderRadius: 6 * s }]} />
        </View>
      )}
    </View>
  );
};

const LegendItem = ({ color, text, dashed }) => (
  <View style={styles.legendItem}>
    <View
      style={[
        styles.swatch,
        dashed
          ? { borderWidth: 1, borderStyle: "dashed", borderColor: MAP_COLORS.missingBorder }
          : { backgroundColor: color },
      ]}
    />
    <Text style={styles.legendText}>{text}</Text>
  </View>
);

// ─────────────────────────────────────────────────────────────
// Props:
//   layout       – getStatsLayout() eredménye
//   statusById   – { [code]: 'current' | 'done' | 'todo' | 'missing' } (hiányzó kulcs = missing)
//   currentId    – a most mérendő kerék kódja
//   label        – a mérendő kerék neve (akadálymentes felirathoz)
//   onWheelPress – opcionális: koppintás egy kerékre (code)
// ─────────────────────────────────────────────────────────────
const WheelPositionMap = ({ layout, statusById = {}, currentId, label, onWheelPress }) => {
  const { t } = useTranslation();
  const reduce = useReduceMotion();
  const { width: winW } = useWindowDimensions();
  const [measured, setMeasured] = useState(0);
  const width = measured || Math.max(200, winW - 48 - 24);
  const s = width / REF_W;

  const geo = computeMapGeometry(layout);
  const stateOf = (code) => (code === currentId ? "current" : statusById[code] ?? "missing");

  const currentWheel = geo.wheels.find((wh) => wh.code === currentId);
  const liveBubble = computeBubble(currentWheel);
  // Az utolsó ikerkerék-buborékot megtartjuk, hogy szimpla keréknél ki tudjon halványulni
  const [lastTwinId, setLastTwinId] = useState(null);
  const isTwin = !!liveBubble;
  if (isTwin && lastTwinId !== currentId) setLastTwinId(currentId); // render közbeni állapot-igazítás
  const bubble = liveBubble ?? computeBubble(geo.wheels.find((wh) => wh.code === lastTwinId));
  const height = Math.max(geo.height, bubble ? bubble.top + BUBBLE_H + 8 : 0);

  const anyMissing = geo.wheels.some((wh) => stateOf(wh.code) === "missing");
  const words = { outer: t("inspection.map.outer"), inner: t("inspection.map.inner") };

  return (
    <View style={styles.card}>
      <View
        accessible
        accessibilityRole="image"
        accessibilityLabel={t("inspection.map.a11y", { label: label ?? "" })}
        onLayout={(e) => setMeasured(e.nativeEvent.layout.width)}
        style={{ width: "100%", height: height * s }}
      >
        <Text style={[styles.front, { top: 6 * s, fontSize: 10 * Math.min(s, 1.15) }]}>{t("inspection.map.front")}</Text>
        <Chassis geo={geo} s={s} />
        {geo.wheels.map((wh) => (
          <WheelMark
            key={wh.code}
            wheel={wh}
            state={stateOf(wh.code)}
            s={s}
            reduce={reduce}
            onPress={onWheelPress}
          />
        ))}
        <ThoughtBubble
          bubble={bubble}
          visible={!!liveBubble}
          animKey={currentId}
          s={s}
          reduce={reduce}
          words={words}
        />
      </View>

      <View style={styles.legend} importantForAccessibility="no-hide-descendants" accessibilityElementsHidden>
        <LegendItem color={MAP_COLORS.cyan} text={t("inspection.map.legendCurrent")} />
        <LegendItem color={MAP_COLORS.done} text={t("inspection.map.legendDone")} />
        <LegendItem color={MAP_COLORS.todo} text={t("inspection.map.legendTodo")} />
        {anyMissing && <LegendItem dashed text={t("inspection.map.legendMissing")} />}
      </View>
    </View>
  );
};

export default WheelPositionMap;

const styles = StyleSheet.create({
  card: {
    width: "100%",
    backgroundColor: MAP_COLORS.card,
    borderWidth: 1,
    borderColor: MAP_COLORS.cardBorder,
    borderRadius: 22,
    paddingHorizontal: 12,
    paddingTop: 10,
    paddingBottom: 14,
  },
  front: {
    position: "absolute",
    left: 0,
    right: 0,
    textAlign: "center",
    color: MAP_COLORS.label,
    fontWeight: "700",
    letterSpacing: 1.6,
  },
  rail: { backgroundColor: MAP_COLORS.body },
  axleLine: { backgroundColor: MAP_COLORS.line },
  saddle: { backgroundColor: MAP_COLORS.saddle, borderColor: MAP_COLORS.line, borderWidth: 1.5 },
  cab: { backgroundColor: MAP_COLORS.body, borderWidth: 1.5, borderColor: MAP_COLORS.line },
  wheelBody: {
    ...FILL,
    borderWidth: 2,
    overflow: "hidden",
    alignItems: "center",
    justifyContent: "center",
  },
  stripe: { position: "absolute", left: 0, right: 0, backgroundColor: "rgba(0,0,0,0.22)" },
  glow: { ...FILL, backgroundColor: MAP_COLORS.cyan },
  iosGlow: Platform.select({
    ios: { shadowColor: MAP_COLORS.cyan, shadowOpacity: 0.9, shadowRadius: 14, shadowOffset: { width: 0, height: 0 } },
    default: {},
  }),
  dot: { position: "absolute", backgroundColor: "#FFFFFF" },
  bubble: {
    position: "absolute",
    backgroundColor: "#FFFFFF",
    flexDirection: "row",
    alignItems: "flex-start",
    justifyContent: "center",
    shadowColor: "rgb(4,10,25)",
    shadowOpacity: 0.45,
    shadowRadius: 12,
    shadowOffset: { width: 0, height: 10 },
    elevation: 12,
  },
  bubbleCol: { alignItems: "center", minWidth: 44 },
  pill: { backgroundColor: "#0B6E85", borderRadius: 999, paddingHorizontal: 7, paddingVertical: 2 },
  pillText: { color: "#FFFFFF", fontWeight: "800", letterSpacing: 0.4 },
  bubbleText: { color: "#5B6577", fontWeight: "700", letterSpacing: 0.4 },
  legend: { flexDirection: "row", justifyContent: "center", flexWrap: "wrap", columnGap: 16, rowGap: 6, marginTop: 8 },
  legendItem: { flexDirection: "row", alignItems: "center", gap: 6 },
  swatch: { width: 9, height: 14, borderRadius: 3 },
  legendText: { color: MAP_COLORS.legend, fontSize: 12 },
});
