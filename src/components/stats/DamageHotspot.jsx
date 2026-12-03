// =============================================================
// DamageHotspot – sérülések rangsorolt listája ("B" változat)
//
// hotspot: damageHotspot() eredménye · labels: { [code]: felirat }
// totalPositions: a jármű pozícióinak száma ("További k pozíción…")
// =============================================================

import { MaterialCommunityIcons } from "@expo/vector-icons";
import { StyleSheet, Text, View } from "react-native";
import { useTranslation } from "react-i18next";
import { TEXT } from "../../theme/stats";
import { STATUS_TRIAD } from "../../theme/status";

const RED = STATUS_TRIAD.critical;

const DamageHotspot = ({ hotspot, labels, totalPositions }) => {
  const { t } = useTranslation();
  const { rows } = hotspot;

  if (!rows.length) return <Text style={styles.none}>{t("stats.events.damageNone")}</Text>;

  const top = rows[0];
  const rest = Math.max(0, totalPositions - rows.length);

  return (
    <View style={{ gap: 12 }}>
      <View style={styles.summary}>
        <View style={styles.summaryIcon}>
          <MaterialCommunityIcons name="alert-octagon" size={22} color={RED.solid} accessible={false} importantForAccessibility="no" />
        </View>
        <Text style={styles.summaryText}>
          {t("stats.events.damageSummary", { pos: labels[top.position] ?? top.position, n: top.n, pct: top.pct })}
        </Text>
      </View>

      <View style={{ gap: 10 }}>
        {rows.map((r, i) => (
          <View key={r.position} style={styles.row}>
            <Text style={styles.rank}>{`${i + 1}.`}</Text>
            <View style={{ flex: 1, gap: 4 }}>
              <Text style={styles.name} numberOfLines={1}>{labels[r.position] ?? r.position}</Text>
              <View style={styles.track}>
                <View style={[styles.fill, { width: `${r.share * 100}%` }]} />
              </View>
            </View>
            <Text style={styles.count}>{t("stats.events.damageCount", { n: r.n })}</Text>
          </View>
        ))}
      </View>

      {rest > 0 && <Text style={styles.rest}>{t("stats.events.damageRest", { k: rest })}</Text>}
    </View>
  );
};

const styles = StyleSheet.create({
  none: { fontSize: 13, color: TEXT.secondary },
  summary: { flexDirection: "row", alignItems: "center", gap: 12 },
  summaryIcon: { width: 40, height: 40, borderRadius: 12, backgroundColor: RED.bg, alignItems: "center", justifyContent: "center" },
  summaryText: { flex: 1, fontSize: 14, color: TEXT.primary },
  row: { flexDirection: "row", alignItems: "center", gap: 8 },
  rank: { width: 20, fontSize: 13, fontWeight: "700", color: TEXT.muted },
  name: { fontSize: 14, fontWeight: "600", color: TEXT.primary },
  track: { height: 8, borderRadius: 4, backgroundColor: RED.bg, overflow: "hidden" },
  fill: { height: 8, borderRadius: 4, backgroundColor: RED.solid },
  count: { width: 72, fontSize: 13, fontWeight: "700", color: RED.solid, textAlign: "right" },
  rest: { fontSize: 12, color: TEXT.muted },
});

export default DamageHotspot;
