// =============================================================
// TrendChart – profilmélység / nyomás vonaldiagram (react-native-svg)
//
// Nincs chart-könyvtár: Svg + Line + Polyline + Circle + Rect + Text.
// Tooltip: koppintásra a legközelebbi pont 40 px-en belül; új koppintás
// máshol, időtáv- vagy kiválasztás-váltás bezárja.
//
// Props:
//   series     – [{ code, label, index, points: [{ date: Date, value }] }]
//                (csak a KIVÁLASZTOTT kerekek)
//   metric     – 'mm' | 'bar' · kind – 'truck' | 'trailer' | 'car'
//   thresholds – [crit, warn, good] az aktuális metrikára
//   from, to   – az időtáv (Date); from null → a legkorábbi pont
//   hasSelection – van-e kiválasztott kerék (üres-állapot megkülönböztetés)
// =============================================================

import { MaterialCommunityIcons } from "@expo/vector-icons";
import { useMemo, useState } from "react";
import { Pressable, StyleSheet, Text, View } from "react-native";
import Animated, { FadeIn } from "react-native-reanimated";
import Svg, { Circle, Line, Polyline, Rect, Text as SvgText } from "react-native-svg";
import { useTranslation } from "react-i18next";
import { formatDate, formatNumber, formatShortDate } from "../../lib/format";
import { TEXT, wheelStyle } from "../../theme/stats";
import { splitByTire } from "../../lib/vehicleStats";

const HEIGHT = 184;
const PAD = { left: 30, right: 10, top: 10, bottom: 24 };
const TAP_RADIUS = 40;
const BUBBLE_W = 140;

// Y-tartomány: [min, max, lépés]
const Y_RANGE = {
  truck: { mm: [0, 18, 4], bar: [5, 10, 1] },
  trailer: { mm: [0, 14, 2], bar: [5, 10, 1] },
  car: { mm: [0, 10, 2], bar: [1, 3.5, 0.5] },
};

const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
const decimalsOf = (step) => (Number.isInteger(step) ? 0 : 1);

const TrendChart = ({ series, metric, kind, thresholds, from, to, hasSelection }) => {
  const { t } = useTranslation();
  const [width, setWidth] = useState(0);
  const [rawTip, setTip] = useState(null); // { key, x, y, color, label, date, value }

  const [yMin, yMax, yStep] = (Y_RANGE[kind] ?? Y_RANGE.truck)[metric];
  const [crit, , good] = thresholds;
  const unit = metric === "mm" ? "mm" : "bar";

  const allPoints = series.flatMap((s) => s.points);
  const start = from ?? (allPoints.length
    ? new Date(Math.min(...allPoints.map((p) => p.date.getTime())))
    : new Date(to.getTime() - 90 * 86400000));
  const t0 = start.getTime();
  const t1 = Math.max(to.getTime(), t0 + 86400000);

  const plotW = Math.max(0, width - PAD.left - PAD.right);
  const plotH = HEIGHT - PAD.top - PAD.bottom;
  const xOf = (d) => PAD.left + ((d.getTime() - t0) / (t1 - t0)) * plotW;
  const yOf = (v) => PAD.top + (1 - (clamp(v, yMin, yMax) - yMin) / (yMax - yMin)) * plotH;

  // Pixel-pontok sorozatonként (tooltip-kereséshez is)
  const drawn = useMemo(
    () =>
      width
        ? series.map((s) => ({
            ...s,
            style: wheelStyle(s.index),
            px: s.points.map((p) => ({ ...p, x: xOf(p.date), y: yOf(p.value) })),
          }))
        : [],
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [series, width, t0, t1, yMin, yMax],
  );

  // Adat- vagy időtáv-váltás bezárja a tooltipet: a tooltip ahhoz az
  // adatkulcshoz tartozik, amelyiknél nyitották
  const dataKey = `${metric}|${t0}|${series.map((s) => `${s.code}:${s.points.length}`).join(",")}`;
  const tip = rawTip?.key === dataKey ? rawTip : null;

  const ticks = [];
  for (let v = yMin; v <= yMax + 1e-9; v += yStep) ticks.push(Number(v.toFixed(2)));

  const xLabels = [0, 1, 2, 3].map((i) => new Date(t0 + ((t1 - t0) * i) / 3));

  const handleTap = (e) => {
    const { locationX, locationY } = e.nativeEvent;
    let best = null;
    drawn.forEach((s) =>
      s.px.forEach((p) => {
        const d = Math.hypot(p.x - locationX, p.y - locationY);
        if (d <= TAP_RADIUS && (!best || d < best.d)) best = { d, p, s };
      }),
    );
    setTip(best ? { key: dataKey, x: best.p.x, y: best.p.y, color: best.s.style.color, label: best.s.label, date: best.p.date, value: best.p.value } : null);
  };

  const empty = !hasSelection
    ? { icon: "chart-line-variant", title: t("stats.trends.emptyNoWheelTitle"), body: t("stats.trends.emptyNoWheelBody") }
    : allPoints.length === 0
      ? { icon: "calendar-remove", title: t("stats.trends.emptyNoDataTitle"), body: t("stats.trends.emptyNoDataBody") }
      : null;

  const bubbleLeft = tip ? clamp(tip.x - BUBBLE_W / 2, 0, Math.max(0, width - BUBBLE_W)) : 0;
  const bubbleBelow = tip && tip.y < 80;

  return (
    <View style={{ height: HEIGHT }} onLayout={(e) => setWidth(e.nativeEvent.layout.width)}>
      {width > 0 && (
        <Animated.View key={dataKey} entering={FadeIn.duration(180)} style={StyleSheet.absoluteFill}>
          <Svg width={width} height={HEIGHT}>
            {/* Jó sáv a jó küszöb fölött */}
            <Rect
              x={PAD.left} y={PAD.top} width={plotW} height={Math.max(0, yOf(good) - PAD.top)}
              fill="rgba(54,226,198,0.12)"
            />
            {ticks.map((v) => (
              <Line
                key={`g-${v}`} x1={PAD.left} x2={PAD.left + plotW} y1={yOf(v)} y2={yOf(v)}
                stroke={v === yMin ? "#e2e8f0" : "#f1f5f9"} strokeWidth={1}
              />
            ))}
            {ticks.map((v) => (
              <SvgText key={`yl-${v}`} x={24} y={yOf(v) + 3.5} fontSize={10} fill={TEXT.muted} textAnchor="end">
                {formatNumber(v, decimalsOf(yStep))}
              </SvgText>
            ))}
            {xLabels.map((d, i) => (
              <SvgText
                key={`xl-${i}`}
                x={i === 0 ? PAD.left : i === 3 ? PAD.left + plotW : xOf(d)}
                y={HEIGHT - 6} fontSize={10} fill={TEXT.muted}
                textAnchor={i === 0 ? "start" : i === 3 ? "end" : "middle"}
              >
                {formatShortDate(d)}
              </SvgText>
            ))}

            {/* Kritikus küszöb */}
            <Line
              x1={PAD.left} x2={PAD.left + plotW} y1={yOf(crit)} y2={yOf(crit)}
              stroke="#dc2626" strokeWidth={1.25} strokeDasharray="5 4"
            />

            {drawn.map((s) =>
              // Abroncscserénél a görbe megszakad (FIX-13); egypontos szakasz pöttyként
              splitByTire(s.px).map((seg, k) =>
                seg.length > 1 ? (
                  <Polyline
                    key={`l-${s.code}-${k}`}
                    points={seg.map((p) => `${p.x},${p.y}`).join(" ")}
                    fill="none" stroke={s.style.color} strokeWidth={2}
                    strokeDasharray={s.style.dash} strokeLinejoin="round" strokeLinecap="round"
                  />
                ) : (
                  <Circle key={`d-${s.code}-${k}`} cx={seg[0].x} cy={seg[0].y} r={2.5} fill={s.style.color} />
                ),
              ),
            )}
            {drawn.map((s) => {
              const last = s.px[s.px.length - 1];
              return last ? <Circle key={`e-${s.code}`} cx={last.x} cy={last.y} r={3} fill={s.style.color} /> : null;
            })}

            {tip && <Circle cx={tip.x} cy={tip.y} r={5} fill="#fff" stroke={tip.color} strokeWidth={2.5} />}
          </Svg>
        </Animated.View>
      )}

      {!empty && <Pressable style={StyleSheet.absoluteFill} onPress={handleTap} />}

      {tip && (
        <View
          pointerEvents="none"
          style={[
            styles.bubble,
            { left: bubbleLeft },
            bubbleBelow ? { top: tip.y + 12 } : { bottom: HEIGHT - tip.y + 12 },
          ]}
        >
          <Text style={styles.bubbleDate}>{formatDate(tip.date)}</Text>
          <View style={styles.bubbleRow}>
            <View style={[styles.bubbleDot, { backgroundColor: tip.color }]} />
            <Text style={styles.bubbleLabel} numberOfLines={1}>{tip.label}</Text>
          </View>
          <Text style={styles.bubbleValue}>{`${formatNumber(tip.value, 1)} ${unit}`}</Text>
        </View>
      )}

      {empty && (
        <View style={styles.emptyOverlay}>
          <MaterialCommunityIcons name={empty.icon} size={28} color={TEXT.muted} accessible={false} importantForAccessibility="no" />
          <Text style={styles.emptyTitle}>{empty.title}</Text>
          <Text style={styles.emptyBody}>{empty.body}</Text>
        </View>
      )}
    </View>
  );
};

const styles = StyleSheet.create({
  bubble: {
    position: "absolute", width: BUBBLE_W, backgroundColor: "#0f172a",
    borderRadius: 10, paddingVertical: 8, paddingHorizontal: 10,
  },
  bubbleDate: { fontSize: 11, color: TEXT.muted, fontVariant: ["tabular-nums"] },
  bubbleRow: { flexDirection: "row", alignItems: "center", gap: 6, marginTop: 2 },
  bubbleDot: { width: 7, height: 7, borderRadius: 4 },
  bubbleLabel: { fontSize: 12, fontWeight: "600", color: "#fff", flexShrink: 1 },
  bubbleValue: { fontSize: 15, fontWeight: "800", color: "#fff", marginTop: 2, fontVariant: ["tabular-nums"] },
  emptyOverlay: {
    ...StyleSheet.absoluteFill, backgroundColor: "rgba(255,255,255,0.92)",
    alignItems: "center", justifyContent: "center", paddingHorizontal: 24, gap: 4,
  },
  emptyTitle: { fontSize: 14, fontWeight: "600", color: TEXT.primary, textAlign: "center" },
  emptyBody: { fontSize: 13, color: TEXT.secondary, textAlign: "center" },
});

export default TrendChart;
