// =============================================================
// ReplacementList – várható cserék, legsürgősebb elöl
//
// rows: sortReplacements() kimenete, pozíciónként kiegészítve
//   { code, label, method, urgency, kmLeft, atKm, days, dueDate, currentMm, n }
// hasOdometer:
//   true  → KM ALAPÚ: a fő szám „~8 400 km múlva”, alatta „kb. 520 300 km-nél”,
//           a dátum csak halvány, másodlagos becslés (a napi átlag-km-ből)
//   false → pótkocsi, IDŐ ALAPÚ: „~23 nap múlva”, a meta jelzi, hogy nincs km-óra
// =============================================================

import { MaterialCommunityIcons } from "@expo/vector-icons";
import { StyleSheet, Text, View } from "react-native";
import { useTranslation } from "react-i18next";
import { formatDate, formatNumber } from "../../lib/format";
import { MIN_MEASUREMENTS } from "../../lib/vehicleStats";
import { TEXT } from "../../theme/stats";
import { STATUS_TRIAD } from "../../theme/status";

const BADGE_TONE = {
  now: STATUS_TRIAD.critical,
  urgent: STATUS_TRIAD.critical,
  soon: STATUS_TRIAD.warning,
  planned: STATUS_TRIAD.good,
  nodata: { bg: "#f1f5f9", solid: "#64748b" },
};

const ReplacementList = ({ rows, hasOdometer }) => {
  const { t } = useTranslation();

  const mainText = (r) => {
    if (r.urgency === "nodata") return t("stats.replacement.noData");
    if (r.urgency === "now") return t("stats.replacement.now");
    return hasOdometer
      ? t("stats.replacement.inKm", { km: formatNumber(r.kmLeft) })
      : t("stats.replacement.inDays", { days: formatNumber(r.days) });
  };

  const metaText = (r) => {
    if (r.urgency === "nodata") {
      return t(hasOdometer ? "stats.replacement.minMeasurementsKm" : "stats.replacement.minMeasurements", {
        min: MIN_MEASUREMENTS, n: r.n,
      });
    }
    if (hasOdometer) {
      if (r.urgency === "now") return "";
      return r.dueDate
        ? t("stats.replacement.dueDate", { date: formatDate(r.dueDate) })
        : t("stats.replacement.noPace");
    }
    return [
      r.urgency !== "now" && r.dueDate && t("stats.replacement.dueDate", { date: formatDate(r.dueDate) }),
      t("stats.replacement.timeBased"),
    ].filter(Boolean).join(" · ");
  };

  return (
    <View>
      {rows.map((r, i) => {
        const tone = BADGE_TONE[r.urgency] ?? BADGE_TONE.nodata;
        const isNow = r.urgency === "now";
        const noData = r.urgency === "nodata";
        const meta = metaText(r);
        return (
          <View key={r.code} style={[styles.row, i > 0 && styles.divider]}>
            <View style={styles.line}>
              <Text style={styles.name} numberOfLines={1}>{r.label}</Text>
              <View style={[styles.badge, { backgroundColor: tone.bg }]}>
                <Text style={[styles.badgeText, { color: tone.solid }]}>
                  {t(`stats.replacement.badge.${r.urgency}`)}
                </Text>
              </View>
            </View>

            <View style={styles.line}>
              <Text style={styles.sub}>
                {r.currentMm !== null ? t("stats.replacement.current", { mm: formatNumber(r.currentMm, 1) }) : ""}
              </Text>
              <Text style={[styles.main, isNow && { color: STATUS_TRIAD.critical.solid }, noData && styles.mainMuted]}>
                {mainText(r)}
              </Text>
            </View>

            {hasOdometer && !noData && !isNow && r.atKm !== null && (
              <View style={styles.kmLeft}>
                <MaterialCommunityIcons name="counter" size={14} color={TEXT.secondary} accessible={false} importantForAccessibility="no" />
                <Text style={styles.sub}>{t("stats.replacement.atKm", { km: formatNumber(r.atKm) })}</Text>
              </View>
            )}

            {!!meta && <Text style={styles.meta}>{meta}</Text>}
          </View>
        );
      })}
    </View>
  );
};

const styles = StyleSheet.create({
  row: { paddingVertical: 11, gap: 3 },
  divider: { borderTopWidth: 1, borderTopColor: "#e2e8f0" },
  line: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 8 },
  name: { fontSize: 15, fontWeight: "600", color: TEXT.primary, flexShrink: 1 },
  badge: { borderRadius: 8, paddingVertical: 3, paddingHorizontal: 9 },
  badgeText: { fontSize: 12, fontWeight: "700" },
  sub: { fontSize: 13, color: TEXT.secondary, fontVariant: ["tabular-nums"] },
  main: { fontSize: 14, fontWeight: "700", color: TEXT.primary, fontVariant: ["tabular-nums"] },
  mainMuted: { color: TEXT.secondary },
  kmLeft: { flexDirection: "row", alignItems: "center", gap: 4 },
  meta: { fontSize: 12, color: TEXT.muted, textAlign: "right" },
});

export default ReplacementList;
