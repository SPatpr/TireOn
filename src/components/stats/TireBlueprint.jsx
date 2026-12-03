// =============================================================
// TireBlueprint – a statisztika CSAK OLVASHATÓ, kompakt tervrajza
//
// A geometria a getStatsLayout() tengelylistájából generálódik
// (tengelyszám, szimpla / iker) – nincs fix rajz. Kamion: fülke + alváz,
// pótkocsi: szaggatott felépítmény + királycsap, autó: karosszéria.
//
// Props:
//   layout        – getStatsLayout() eredménye
//   tires         – { [code]: { mm, bar } } (hiányzó kód = üres pozíció)
//   mode          – 'mm' | 'bar'  · onModeChange(mode)
//   thresholds    – { mm: [crit, warn, good], bar: [...] }
//   selected      – kiválasztott kód vagy null · onWheelPress(code)
//   stub          – üres-állapot csonk (nincs kapcsoló, jelmagyarázat, adat)
// =============================================================

import { MaterialCommunityIcons } from "@expo/vector-icons";
import { useEffect, useMemo, useState } from "react";
import { Pressable, StyleSheet, Text, View } from "react-native";
import Animated, {
  Easing, useAnimatedProps, useSharedValue, withRepeat, withTiming,
} from "react-native-reanimated";
import Svg, { Circle, Defs, G, Line, Path, Pattern, Rect, Text as SvgText } from "react-native-svg";
import { useTranslation } from "react-i18next";
import { formatNumber } from "../../lib/format";
import { statusOf } from "../../lib/vehicleStats";
import { BLUEPRINT as BP, MONO, TOUCH_MIN } from "../../theme/stats";
import { STATUS_TRIAD } from "../../theme/status";

const AnimatedCircle = Animated.createAnimatedComponent(Circle);

// viewBox-szélesség; a magasság a tengelyszámból jön
const VB_W = 326;
const CX = VB_W / 2;
const WHEEL_W = 20;
// Kerék-középpont távolsága a középvonaltól: külső / belső. Úgy van
// méretezve, hogy a külső kapszula (6 + 42) még a vásznon belül maradjon.
const X_OUTER = 100;
const X_INNER = 76;
const CAP_W = 42;
const CAP_H = 20;
// Pótkocsi-felépítmény fél-szélessége: a belső kerekeken (CX ± 66) belül
const TRAILER_BODY = 56;

const fmtValue = (v) => formatNumber(v, 1);
const fmtThreshold = (v) => formatNumber(v, Number.isInteger(v) ? 0 : 1);

// Tengely-Y-ok és a felépítmény határai járműfajtánként
const geometry = (layout) => {
  const { kind, axles } = layout;
  const wheelH = kind === "trailer" ? 38 : 44;
  let ys;
  if (kind === "truck") ys = [70, 200];
  else if (kind === "car") ys = [62, 182];
  else {
    // A tengelytáv akkora, hogy az ikerkerék lejjebb tolt belső kódja se
    // lógjon rá a következő tengely kerekeire
    const gap = 80;
    ys = axles.map((_, i) => 150 + i * gap);
  }
  const height = ys[ys.length - 1] + wheelH / 2 + 30;
  return { wheelH, ys, height };
};

const wheelX = (wheel, axleTwin) => {
  const offset = axleTwin && !wheel.outer ? X_INNER : X_OUTER;
  return wheel.side === "L" ? CX - offset - WHEEL_W / 2 : CX + offset - WHEEL_W / 2;
};

// Pulzáló halo a kritikus LED-hez (scale 0.8 → 1.6, opacity 0.12 → 0.6)
const PulseHalo = ({ cx, cy, color }) => {
  const t = useSharedValue(0);
  useEffect(() => {
    t.value = withRepeat(withTiming(1, { duration: 1600, easing: Easing.inOut(Easing.ease) }), -1, true);
  }, [t]);
  const animatedProps = useAnimatedProps(() => ({
    r: 7 * (0.8 + 0.8 * t.value),
    opacity: 0.12 + 0.48 * t.value,
  }));
  return <AnimatedCircle cx={cx} cy={cy} fill={color} animatedProps={animatedProps} />;
};

const Chassis = ({ kind, ys, height }) => {
  const last = ys[ys.length - 1];
  if (kind === "truck") {
    return (
      <G>
        <Rect x={CX - 52} y={14} width={104} height={86} rx={14} stroke={BP.line} strokeWidth={BP.lineWidth} fill="none" />
        <Line x1={CX - 18} y1={100} x2={CX - 18} y2={last + 40} stroke={BP.line} strokeWidth={BP.lineWidth} />
        <Line x1={CX + 18} y1={100} x2={CX + 18} y2={last + 40} stroke={BP.line} strokeWidth={BP.lineWidth} />
        <Circle cx={CX} cy={150} r={8} stroke={BP.accent} strokeWidth={1} fill="none" />
      </G>
    );
  }
  if (kind === "car") {
    return (
      <Rect
        x={CX - 80} y={14} width={160} height={height - 34} rx={34}
        stroke={BP.line} strokeWidth={BP.lineWidth} fill="none"
      />
    );
  }
  // Pótkocsi: a felépítmény a kerékpárok KÖZÖTT (a gumikezelő rajzával
  // egyezően) – a régi ±112-es körvonal a külső kerekeken futott végig
  return (
    <G>
      <Rect
        x={CX - TRAILER_BODY} y={12} width={TRAILER_BODY * 2} height={last + 34}
        rx={6} stroke={BP.line} strokeWidth={BP.lineWidth} strokeDasharray="6 4" fill="none"
      />
      <Circle cx={CX} cy={36} r={7} stroke={BP.accent} strokeWidth={BP.lineWidth} fill="none" />
      <Circle cx={CX} cy={36} r={2.5} fill={BP.accent} />
    </G>
  );
};

const TireBlueprint = ({
  layout, tires = {}, mode = "mm", onModeChange, thresholds, selected = null, onWheelPress, stub = false,
}) => {
  const { t } = useTranslation();
  const [width, setWidth] = useState(0);
  const { wheelH, ys, height } = useMemo(() => geometry(layout), [layout]);
  const thr = thresholds?.[mode] ?? [0, 0, 0];

  // Kerék-geometria egyszer: { code, x, y, cx, cy, wheel, axleTwin }
  const placed = useMemo(
    () =>
      layout.axles.flatMap((axle, i) =>
        axle.wheels.map((wheel) => {
          const x = wheelX(wheel, axle.twin);
          const y = ys[i] - wheelH / 2;
          return { code: wheel.code, wheel, axleTwin: axle.twin, x, y, cx: x + WHEEL_W / 2, cy: ys[i] };
        }),
      ),
    [layout, ys, wheelH],
  );

  // Stub: fix 170 magas, a teljes rajz belefér (meet)
  const svgHeight = stub ? 170 : width ? (width * height) / VB_W : 0;
  const scale = width ? Math.min(width / VB_W, svgHeight / height) : 1;
  const offsetX = width ? (width - VB_W * scale) / 2 : 0;
  const offsetY = width ? (svgHeight - height * scale) / 2 : 0;

  const unit = mode === "mm" ? "MM" : "BAR";

  // FIX-11: a képernyőolvasó a kerék teljes állapotát mondja fel:
  // „Bal első, 7,2 milliméter, Megfelelő” (mérés nélkül: „…, nincs mérés”)
  const wheelA11y = (code, wheel) => {
    const value = tires[code]?.[mode];
    if (value === null || value === undefined) return t("stats.blueprint.a11yNoData", { label: wheel.label });
    return t("stats.blueprint.a11yWheel", {
      label: wheel.label,
      value: fmtValue(value),
      unit: t(mode === "mm" ? "stats.blueprint.unitMm" : "stats.blueprint.unitBar"),
      status: t(`stats.status.${statusOf(Number(value), thr)}`),
    });
  };

  return (
    <View style={styles.container}>
      <View style={styles.topRow}>
        <Text style={styles.topLeft}>
          {stub ? t("stats.blueprint.topViewCount", { count: layout.wheels.length }) : t("stats.blueprint.topView")}
        </Text>
        {!stub && (
          <Text style={styles.topRight}>
            {t("stats.blueprint.threshold", {
              crit: fmtThreshold(thr[0]), warn: fmtThreshold(thr[1]), good: fmtThreshold(thr[2]), unit,
            })}
          </Text>
        )}
      </View>

      {!stub && (
        <View style={styles.modeSwitch}>
          {[
            ["mm", "arrow-collapse-vertical", t("stats.blueprint.modeMm")],
            ["bar", "gauge", t("stats.blueprint.modeBar")],
          ].map(([key, icon, label]) => {
            const active = mode === key;
            return (
              <Pressable
                key={key}
                onPress={() => onModeChange?.(key)}
                style={[styles.modeSeg, active && styles.modeSegActive]}
                accessibilityRole="button"
                accessibilityState={{ selected: active }}
              >
                <MaterialCommunityIcons
                  name={icon} size={16} color={active ? BP.accent : BP.inactive}
                  accessible={false} importantForAccessibility="no"
                />
                <Text style={[styles.modeText, { color: active ? BP.accent : BP.inactive }]}>{label}</Text>
              </Pressable>
            );
          })}
        </View>
      )}

      <View onLayout={(e) => setWidth(e.nativeEvent.layout.width)} style={{ height: svgHeight || (stub ? 170 : 1) }}>
        {width > 0 && (
          <Svg width={width} height={svgHeight} viewBox={`0 0 ${VB_W} ${height}`} preserveAspectRatio="xMidYMid meet">
            <Defs>
              <Pattern id="bp-grid" width={BP.gridSize} height={BP.gridSize} patternUnits="userSpaceOnUse">
                <Path d={`M ${BP.gridSize} 0 L 0 0 0 ${BP.gridSize}`} stroke={BP.grid} strokeWidth={1} fill="none" />
              </Pattern>
            </Defs>
            {/* A rács a viewBox szélein túl is (meet-nél a széles vásznon üres sávok maradtak – FIX-14) */}
            <Rect x={-VB_W} y={-height} width={VB_W * 3} height={height * 3} fill="url(#bp-grid)" />
            <Line x1={CX} y1={0} x2={CX} y2={height} stroke={BP.guide} strokeWidth={1} strokeDasharray="4 4" />

            <Chassis kind={layout.kind} ys={ys} height={height} />

            {/* Tengelyek */}
            {layout.axles.map((axle, i) => (
              <Line
                key={`axle-${axle.index}`}
                x1={CX - X_OUTER + WHEEL_W / 2} y1={ys[i]} x2={CX + X_OUTER - WHEEL_W / 2} y2={ys[i]}
                stroke={BP.line} strokeWidth={BP.lineWidth}
              />
            ))}

            {placed.map(({ code, wheel, axleTwin, x, y, cx, cy }) => {
              const tire = stub ? null : tires[code];
              const value = tire?.[mode];
              const hasValue = value !== null && value !== undefined;
              const status = hasValue ? statusOf(Number(value), thr) : null;
              const color = status ? STATUS_TRIAD[status].bright : null;
              const isSel = selected === code;
              // Kapszula: külső keréknél kifelé, belsőnél befelé
              const outward = !axleTwin || wheel.outer;
              const toLeft = wheel.side === "L" ? outward : !outward;
              const capX = toLeft ? x - 6 - CAP_W : x + WHEEL_W + 6;
              return (
                <G key={code}>
                  {isSel && (
                    <Rect
                      x={x - 4} y={y - 4} width={WHEEL_W + 8} height={wheelH + 8} rx={6}
                      stroke={BP.accent} strokeWidth={1.5} strokeDasharray="3 2" fill="rgba(57,230,255,0.10)"
                    />
                  )}
                  <Rect
                    x={x} y={y} width={WHEEL_W} height={wheelH} rx={4}
                    fill={tire ? BP.wheel : BP.empty} stroke={BP.line} strokeWidth={BP.lineWidth}
                  />
                  <Line x1={x + 3} y1={y + wheelH * 0.28} x2={x + WHEEL_W - 3} y2={y + wheelH * 0.28} stroke={BP.guide} strokeWidth={1} />
                  <Line x1={x + 3} y1={y + wheelH * 0.72} x2={x + WHEEL_W - 3} y2={y + wheelH * 0.72} stroke={BP.guide} strokeWidth={1} />

                  {color && (
                    <G>
                      {status === "critical" && <PulseHalo cx={cx} cy={cy} color={color} />}
                      <Circle cx={cx} cy={cy} r={7} fill={color} opacity={0.22} />
                      <Circle cx={cx} cy={cy} r={3.5} fill={color} />
                      <Rect
                        x={capX} y={cy - CAP_H / 2} width={CAP_W} height={CAP_H} rx={10}
                        fill={BP.capsuleBg} stroke={color} strokeWidth={1}
                      />
                      <SvgText
                        x={capX + CAP_W / 2} y={cy + 4} fontSize={11} fontWeight="600"
                        fontFamily={MONO} fill={BP.capsuleText} textAnchor="middle"
                      >
                        {fmtValue(value)}
                      </SvgText>
                    </G>
                  )}

                  {/* Ikerkeréknél a belső kód lejjebb kerül, különben a két felirat fedné egymást */}
                  <SvgText
                    x={cx} y={y + wheelH + (axleTwin && !wheel.outer ? 21 : 12)} fontSize={9} fontFamily={MONO}
                    fill={isSel ? BP.accent : BP.label} textAnchor="middle"
                  >
                    {code}
                  </SvgText>
                </G>
              );
            })}
          </Svg>
        )}

        {/* Érintési zónák: 44 × (kerékmagasság + 12). Ikerkeréknél a pár
            közepétől a külső kifelé, a belső befelé kapja a 44 pt-t, így
            nem fedik egymást. */}
        {!stub && width > 0 && placed.map(({ code, wheel, axleTwin, cx, y }) => {
          const zoneH = (wheelH + 12) * scale;
          let left;
          if (axleTwin) {
            const pairMid = wheel.side === "L"
              ? CX - (X_OUTER + X_INNER) / 2
              : CX + (X_OUTER + X_INNER) / 2;
            const midPx = offsetX + pairMid * scale;
            const goesLeft = wheel.side === "L" ? wheel.outer : !wheel.outer;
            left = goesLeft ? midPx - TOUCH_MIN : midPx;
          } else {
            left = offsetX + cx * scale - TOUCH_MIN / 2;
          }
          return (
            <Pressable
              key={`hit-${code}`}
              onPress={() => onWheelPress?.(code)}
              accessibilityRole="button"
              accessibilityLabel={wheelA11y(code, wheel)}
              accessibilityState={{ selected: selected === code }}
              style={{
                position: "absolute",
                left,
                top: offsetY + (y - 6) * scale,
                width: TOUCH_MIN,
                height: Math.max(TOUCH_MIN, zoneH),
              }}
            />
          );
        })}
      </View>

      {!stub && (
        <View style={styles.bottomRow}>
          <View style={styles.legend}>
            {["good", "warning", "critical"].map((k) => (
              <View key={k} style={styles.legendItem}>
                <View style={[styles.legendDot, { backgroundColor: STATUS_TRIAD[k].bright }]} />
                <Text style={styles.legendText}>{t(`stats.status.${k}`)}</Text>
              </View>
            ))}
          </View>
          <Text style={styles.tapHint}>{t("stats.blueprint.tapHint")}</Text>
        </View>
      )}
    </View>
  );
};

const styles = StyleSheet.create({
  container: { backgroundColor: BP.bg, borderRadius: 16, overflow: "hidden" },
  topRow: { flexDirection: "row", justifyContent: "space-between", alignItems: "center", padding: 12, gap: 8 },
  topLeft: { fontFamily: MONO, fontSize: 10, letterSpacing: 1.5, color: BP.accent },
  topRight: { fontFamily: MONO, fontSize: 10, color: BP.label },
  modeSwitch: {
    flexDirection: "row", marginHorizontal: 12, marginBottom: 4, padding: 3, gap: 3,
    borderWidth: 1, borderColor: BP.guide, borderRadius: 12,
  },
  modeSeg: { flex: 1, height: 38, borderRadius: 9, flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 6 },
  modeSegActive: { backgroundColor: BP.accentFaint },
  modeText: { fontSize: 13, fontWeight: "600" },
  bottomRow: { flexDirection: "row", justifyContent: "space-between", alignItems: "center", padding: 12, gap: 8 },
  legend: { flexDirection: "row", gap: 10, flexWrap: "wrap", flexShrink: 1 },
  legendItem: { flexDirection: "row", alignItems: "center", gap: 5 },
  legendDot: { width: 7, height: 7, borderRadius: 4 },
  legendText: { fontSize: 11, color: BP.capsuleText },
  tapHint: { fontFamily: MONO, fontSize: 10, color: BP.label },
});

export default TireBlueprint;
