// =============================================================
// WearBars – kopási ütem pozíciónként (vízszintes oszlopok) + insight
//
// rows:    [{ code, label, rate }]  (rate: mm/1000 km vagy mm/hó, null = nincs adat)
// outlier: wearOutlier() eredménye vagy null → a sáv kiemelt + insight-kártya
// perMonth: pótkocsi (mm / hó) – a mértékegység és a tizedesek ettől függnek
// A futómű-ütemező CTA szándékosan nincs (B6: nincs ütemező flow).
// =============================================================

import { MaterialCommunityIcons } from "@expo/vector-icons";
import { StyleSheet, Text, View } from "react-native";
import { useTranslation } from "react-i18next";
import { formatNumber } from "../../lib/format";
import { TEXT } from "../../theme/stats";
import { compactWheelLabel } from "./statsLayout";

const AMBER = "#b45309";

const WearBars = ({ rows, outlier, perMonth }) => {
  const { t } = useTranslation();
  const decimals = perMonth ? 2 : 3;
  const unit = t(perMonth ? "stats.wear.unitMonth" : "stats.wear.unitKm");
  const valid = rows.filter((r) => r.rate !== null && r.rate !== undefined && r.rate > 0);
  const avg = valid.length ? valid.reduce((s, r) => s + r.rate, 0) / valid.length : null;
  const scaleMax = valid.length ? Math.max(...valid.map((r) => r.rate)) * 1.15 : 1;
  const outlierLabel = outlier ? rows.find((r) => r.code === outlier.position)?.label ?? outlier.position : null;

  return (
    <View style={{ gap: 14 }}>
      {outlier && (
        <View style={styles.insight}>
          <View style={styles.insightTop}>
            <View style={styles.insightIcon}>
              <MaterialCommunityIcons name="car-wrench" size={24} color="#fff" accessible={false} importantForAccessibility="no" />
            </View>
            <Text style={styles.insightPct}>{`+${outlier.pct}%`}</Text>
          </View>
          <Text style={styles.insightText}>
            {t("stats.wear.insight", { pos: outlierLabel, pct: outlier.pct })}
          </Text>
          <Text style={styles.insightMeta}>
            {t("stats.wear.insightMeta", {
              pos: outlierLabel,
              value: formatNumber(outlier.rate, decimals),
              avg: formatNumber(outlier.othersAvg, decimals),
              unit,
            })}
          </Text>
        </View>
      )}

      <View style={{ gap: 8 }}>
        {rows.map((r) => {
          const has = r.rate !== null && r.rate !== undefined && r.rate > 0;
          const hl = outlier?.position === r.code;
          return (
            <View key={r.code} style={styles.row}>
              <Text style={[styles.label, hl && styles.labelHl]} numberOfLines={1}>{compactWheelLabel(r.label)}</Text>
              <View style={styles.track}>
                {has && (
                  <View
                    style={[styles.fill, { width: `${(r.rate / scaleMax) * 100}%`, backgroundColor: hl ? AMBER : "#0A2342" }]}
                  />
                )}
                {avg !== null && (
                  // FIX-08: iOS nem rajzol egyoldalú szaggatott szegélyt –
                  // a szaggatott vonal apró szakaszokból áll
                  <View style={[styles.avgLine, { left: `${(avg / scaleMax) * 100}%` }]} pointerEvents="none">
                    {[0, 1, 2].map((k) => <View key={k} style={styles.avgDash} />)}
                  </View>
                )}
              </View>
              <Text style={[styles.value, !has && styles.valueEmpty]}>
                {has ? formatNumber(r.rate, decimals) : "—"}
              </Text>
            </View>
          );
        })}
      </View>

      {avg !== null && (
        <Text style={styles.avgText}>{t("stats.wear.average", { value: formatNumber(avg, decimals), unit })}</Text>
      )}
    </View>
  );
};

const styles = StyleSheet.create({
  insight: {
    backgroundColor: "rgba(255,182,72,0.12)", borderWidth: 1, borderColor: "rgba(180,83,9,0.25)",
    borderRadius: 16, padding: 14, gap: 8,
  },
  insightTop: { flexDirection: "row", alignItems: "center", gap: 12 },
  insightIcon: { width: 44, height: 44, borderRadius: 12, backgroundColor: AMBER, alignItems: "center", justifyContent: "center" },
  insightPct: { fontSize: 28, fontWeight: "800", color: AMBER, fontVariant: ["tabular-nums"] },
  insightText: { fontSize: 15, fontWeight: "700", color: TEXT.primary },
  insightMeta: { fontSize: 12, color: TEXT.mid, fontVariant: ["tabular-nums"] },
  row: { flexDirection: "row", alignItems: "center", gap: 8 },
  label: { width: 96, fontSize: 13, fontWeight: "500", color: TEXT.mid },
  labelHl: { fontWeight: "700", color: AMBER },
  track: { flex: 1, height: 12, borderRadius: 6, backgroundColor: "#f1f5f9", overflow: "hidden" },
  fill: { height: 12, borderRadius: 6 },
  avgLine: {
    position: "absolute", top: -2, bottom: -2, width: 2, marginLeft: -1,
    justifyContent: "space-between",
  },
  avgDash: { width: 2, height: 3, borderRadius: 1, backgroundColor: "#475569" },
  value: { width: 52, fontSize: 13, fontWeight: "700", color: TEXT.primary, textAlign: "right", fontVariant: ["tabular-nums"] },
  valueEmpty: { color: TEXT.muted },
  avgText: { fontSize: 11, color: TEXT.secondary },
});

export default WearBars;
