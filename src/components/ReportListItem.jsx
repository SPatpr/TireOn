// Egy elkészült jelentés kártyája a listákban (Jelentések, Összes jelentés)

import { MaterialCommunityIcons } from "@expo/vector-icons";
import { StyleSheet, Text, TouchableOpacity, View } from "react-native";

import { cadenceLabel } from "../api/reportAPI";

const DARK = "#0A2342";

const fmtDate = (value) => {
  if (!value) return "—";
  const d = new Date(value);
  return Number.isNaN(d.getTime())
    ? "—"
    : d.toLocaleDateString("hu-HU", { year: "numeric", month: "2-digit", day: "2-digit" });
};

const ReportListItem = ({ report, onPress }) => (
  <TouchableOpacity style={styles.reportCard} activeOpacity={0.85} onPress={onPress}>
    <View style={styles.reportIcon}>
      <MaterialCommunityIcons
        name={report.source === "scheduled" ? "calendar-clock" : "file-document-outline"}
        size={22}
        color={DARK}
      />
    </View>

    <View style={{ flex: 1 }}>
      <Text style={styles.reportTitle}>
        {fmtDate(report.period_from)} – {fmtDate(report.period_to)}
      </Text>
      <Text style={styles.reportPeriod}>
        {cadenceLabel(report.cadence)} jelentés
        {report.source === "scheduled" ? " · automatikus" : ""}
      </Text>
      <View style={styles.reportMetaRow}>
        <MaterialCommunityIcons
          name={report.emailed_at ? "email-check-outline" : "email-off-outline"}
          size={13}
          color={report.emailed_at ? "#0f766e" : "#94a3b8"}
        />
        <Text style={[styles.reportMeta, report.emailed_at && { color: "#0f766e" }]}>
          {report.emailed_at ? `Elküldve ${fmtDate(report.emailed_at)}` : "Még nem lett elküldve"}
        </Text>
      </View>
    </View>

    <MaterialCommunityIcons name="chevron-right" size={24} color="#94a3b8" />
  </TouchableOpacity>
);

export default ReportListItem;

const styles = StyleSheet.create({
  reportCard: {
    flexDirection: "row",
    alignItems: "center",
    gap: 13,
    backgroundColor: "#ffffff",
    borderRadius: 18,
    padding: 14,
    marginBottom: 10,
    shadowColor: "#000",
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.1,
    shadowRadius: 4,
    elevation: 3,
  },
  reportIcon: {
    width: 46,
    height: 46,
    borderRadius: 13,
    backgroundColor: "#f1f5f9",
    alignItems: "center",
    justifyContent: "center",
    borderWidth: 1,
    borderColor: "#e2e8f0",
  },
  reportTitle: { fontSize: 15, fontWeight: "800", color: DARK },
  reportPeriod: { fontSize: 12.5, color: "#64748b", marginTop: 2 },
  reportMetaRow: { flexDirection: "row", alignItems: "center", gap: 5, marginTop: 5 },
  reportMeta: { fontSize: 11.5, color: "#94a3b8" },
});
