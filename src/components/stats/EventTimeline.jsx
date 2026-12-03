// =============================================================
// EventTimeline – típus-szűrős, 10-esével lapozó esemény-idővonal
//
// items: a már szűrt, megjelenítendő elemek, dátum szerint csökkenően
//   { key, type, date, meta, lateDays? }
//   type: inspection | mount | unmount | rotation | damage | missed
//   A3: késett ellenőrzés (lateDays > 0) és kimaradt ellenőrzés pirossal.
// counts: { all, inspection, mount, rotation, damage } – a szűrő-chipekhez
// filter / onFilterChange · total (a szűrt összes) · onLoadMore
// =============================================================

import { MaterialCommunityIcons } from "@expo/vector-icons";
import { ScrollView, StyleSheet, Text, TouchableOpacity, View } from "react-native";
import { useTranslation } from "react-i18next";
import { formatDate, formatNumber } from "../../lib/format";
import { hapticSelect } from "../../lib/haptics";
import { EVENT_STYLE, TEXT, TOUCH_MIN } from "../../theme/stats";
import { STATUS_TRIAD } from "../../theme/status";

const FILTERS = [
  ["all", "format-list-bulleted"],
  ["inspection", EVENT_STYLE.inspection.icon],
  ["mount", EVENT_STYLE.mount.icon],
  ["rotation", EVENT_STYLE.rotation.icon],
  ["damage", EVENT_STYLE.damage.icon],
];

const RED = STATUS_TRIAD.critical;

const EventTimeline = ({ items, counts, filter, onFilterChange, total, onLoadMore }) => {
  const { t } = useTranslation();
  const remaining = Math.max(0, total - items.length);

  return (
    <View style={{ gap: 12 }}>
      <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.filters}>
        {FILTERS.map(([key, icon]) => {
          const active = filter === key;
          return (
            <TouchableOpacity
              key={key}
              activeOpacity={0.8}
              onPress={() => {
                hapticSelect();
                onFilterChange(key);
              }}
              style={[styles.chip, active ? styles.chipOn : styles.chipOff]}
              accessibilityRole="button"
              accessibilityState={{ selected: active }}
            >
              <MaterialCommunityIcons name={icon} size={16} color={active ? "#fff" : TEXT.mid} accessible={false} importantForAccessibility="no" />
              <Text style={[styles.chipText, active && { color: "#fff" }]}>{t(`stats.events.filter.${key}`)}</Text>
              <Text style={[styles.chipText, styles.chipCount, active && { color: "#fff" }]}>
                {formatNumber(counts[key] ?? 0)}
              </Text>
            </TouchableOpacity>
          );
        })}
      </ScrollView>

      {items.length === 0 ? (
        <Text style={styles.empty}>{t("stats.events.empty")}</Text>
      ) : (
        <View>
          {items.map((it, i) => {
            const late = it.type === "inspection" && it.lateDays > 0;
            const tone = late ? { ...EVENT_STYLE.inspection, color: RED.solid, bg: RED.bg } : EVENT_STYLE[it.type];
            const redTitle = late || it.type === "damage" || it.type === "missed";
            const isLast = i === items.length - 1;
            return (
              <View key={it.key} style={styles.item}>
                <View style={styles.rail}>
                  <View style={[styles.dot, { backgroundColor: tone.bg }]}>
                    <MaterialCommunityIcons name={tone.icon} size={18} color={tone.color} accessible={false} importantForAccessibility="no" />
                  </View>
                  {!isLast && <View style={styles.connector} />}
                </View>
                <View style={[styles.body, !isLast && { paddingBottom: 16 }]}>
                  <View style={styles.titleRow}>
                    <Text style={[styles.title, redTitle && { color: RED.solid }]}>
                      {t(`stats.events.type.${it.type}`)}
                    </Text>
                    <Text style={styles.date}>{formatDate(it.date)}</Text>
                  </View>
                  {late && (
                    <View style={styles.lateBadge}>
                      <Text style={styles.lateText}>{t("stats.events.late", { days: it.lateDays })}</Text>
                    </View>
                  )}
                  {!!it.meta && <Text style={styles.meta}>{it.meta}</Text>}
                </View>
              </View>
            );
          })}
        </View>
      )}

      {remaining > 0 && (
        <TouchableOpacity activeOpacity={0.8} onPress={onLoadMore} style={styles.more} accessibilityRole="button">
          <MaterialCommunityIcons name="chevron-down" size={20} color="#0A2342" accessible={false} importantForAccessibility="no" />
          <Text style={styles.moreText}>{t("stats.events.loadMore", { n: remaining })}</Text>
        </TouchableOpacity>
      )}
    </View>
  );
};

const styles = StyleSheet.create({
  filters: { gap: 6, paddingRight: 4 },
  chip: {
    height: TOUCH_MIN, paddingHorizontal: 12, borderRadius: 12, borderWidth: 1,
    flexDirection: "row", alignItems: "center", gap: 6,
  },
  chipOff: { backgroundColor: "#f8fafc", borderColor: "#e2e8f0" },
  chipOn: { backgroundColor: "#0A2342", borderColor: "#0A2342" },
  chipText: { fontSize: 13, fontWeight: "600", color: TEXT.mid },
  chipCount: { opacity: 0.7, fontVariant: ["tabular-nums"] },
  empty: { fontSize: 13, color: TEXT.secondary },
  item: { flexDirection: "row", gap: 12 },
  rail: { width: 36, alignItems: "center" },
  dot: { width: 36, height: 36, borderRadius: 18, alignItems: "center", justifyContent: "center" },
  connector: { flex: 1, width: 2, backgroundColor: "#e2e8f0", marginTop: 2 },
  body: { flex: 1, gap: 2, paddingTop: 2 },
  titleRow: { flexDirection: "row", justifyContent: "space-between", alignItems: "baseline", gap: 8 },
  title: { fontSize: 15, fontWeight: "600", color: TEXT.primary, flexShrink: 1 },
  date: { fontSize: 12, color: TEXT.muted, fontVariant: ["tabular-nums"] },
  lateBadge: { alignSelf: "flex-start", backgroundColor: RED.bg, borderRadius: 8, paddingVertical: 2, paddingHorizontal: 8 },
  lateText: { fontSize: 12, fontWeight: "700", color: RED.solid },
  meta: { fontSize: 13, color: TEXT.secondary },
  more: {
    height: 48, borderRadius: 15, backgroundColor: "#f1f5f9",
    flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 6,
  },
  moreText: { fontSize: 15, fontWeight: "600", color: "#0A2342" },
});

export default EventTimeline;
