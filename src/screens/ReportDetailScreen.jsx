// =============================================================
// ReportDetailScreen – egy elkészült jelentés részletes nézete
//
// A tartalom a reports.payload-ból jön, amit a build_report_payload()
// SQL függvény állított össze. A képernyő SEMMIT nem számol újra – így
// a jelentés az appban és az e-mailben garantáltan ugyanazt mutatja,
// és utólag is pontosan az látszik, ami a készítés pillanatában volt.
//
// Új jelentésnél (fleet.as_of = 'period_end', FIX-55) a flotta-állapot az
// IDŐSZAK VÉGÉN érvényes állapot, külön „nem mért” csoporttal, a számok
// bejelentésben értendők; a manager jelentése a saját járműveire szól
// (scope.type = 'manager', FIX-52). A régi jelentések a régi szöveggel.
//
// Innen küldhető ki a jelentés e-mailben (send-report-email).
// =============================================================

import { MaterialCommunityIcons } from "@expo/vector-icons";
import { useCallback, useEffect, useState } from "react";
import { Trans, useTranslation } from "react-i18next";
import {
  ActivityIndicator,
  Alert,
  ScrollView,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";

import { cadenceLabel, emailReport, getReport } from "../api/reportAPI";
import { useToast } from "../components/ToastProvider";
import { enumLabel } from "../constans";
import { STATUS_TRIAD } from "../theme/status";
import { friendlyMessage } from "../lib/errorMessages";
import { positionLabel } from "../lib/positionLabel";
import { formatReportPeriod } from "../lib/reportPeriod";
import { formatDate } from "../lib/format";

const DARK = "#0A2342";
const ACCENT = "#39e6ff";

const posLabel = positionLabel; // pótkocsi-kódokkal is (FIX-83)

// Nyelvfüggő dátum (FIX-67)
const fmtDate = (value) => formatDate(value);

const healthColor = (score) =>
  score >= 80 ? STATUS_TRIAD.good.solid : score >= 50 ? STATUS_TRIAD.warning.solid : STATUS_TRIAD.critical.solid;

const Kpi = ({ value, label, tone = DARK }) => (
  <View style={styles.kpiTile}>
    <Text style={[styles.kpiValue, { color: tone }]}>{value}</Text>
    <Text style={styles.kpiLabel}>{label}</Text>
  </View>
);

const ReportDetailScreen = ({ navigation, route }) => {
  // lng: a hook nyelve – az enumLabel ezt kapja, így nyelvváltáskor biztosan friss (FIX-67)
  const { t, i18n } = useTranslation();
  const lng = i18n?.language;
  const toast = useToast();
  const reportId = route?.params?.reportId;

  const [report, setReport] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const [sending, setSending] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      setReport(await getReport(reportId));
      setError(null);
    } catch (err) {
      setError(friendlyMessage(err, "report.load"));
    } finally {
      setLoading(false);
    }
  }, [reportId]);

  useEffect(() => {
    if (reportId) load();
    else {
      setError(t("reportDetail.missingId"));
      setLoading(false);
    }
  }, [reportId, load, t]);

  const doSend = async () => {
    setSending(true);
    try {
      const res = await emailReport(reportId);
      toast.success(t("reportDetail.sentTo", { list: (res?.recipients ?? []).join(", ") }));
      await load(); // az "elküldve" állapot frissítése
    } catch (err) {
      toast.error(friendlyMessage(err, "report.email"));
    } finally {
      setSending(false);
    }
  };

  const handleSend = () => {
    Alert.alert(
      t("reportDetail.sendTitle"),
      t("reportDetail.sendConfirm"),
      [
        { text: t("reportDetail.cancel"), style: "cancel" },
        { text: t("reportDetail.send"), onPress: doSend },
      ],
    );
  };

  if (loading) {
    return (
      <SafeAreaView style={[styles.container, styles.center]}>
        <ActivityIndicator size="large" color="#ffffff" />
      </SafeAreaView>
    );
  }

  if (error) {
    return (
      <SafeAreaView style={[styles.container, styles.center]}>
        <MaterialCommunityIcons name="file-alert-outline" size={64} color="#ef4444" />
        <Text style={styles.errorTitle}>{t("reportDetail.unavailable")}</Text>
        <Text style={styles.errorText}>{error}</Text>
        <TouchableOpacity style={styles.retryBtn} onPress={() => navigation?.goBack()}>
          <Text style={styles.retryText}>{t("common.back")}</Text>
        </TouchableOpacity>
      </SafeAreaView>
    );
  }

  const p = report?.payload ?? {};
  const fleet = p.fleet ?? {};
  const status = fleet.status ?? {};
  const activity = p.activity ?? {};
  const compliance = p.compliance ?? {};
  const criticals = fleet.critical_list ?? [];
  const rows = compliance.rows ?? [];
  const health = Number(fleet.health_score ?? 0);
  const periodEnd = fleet.as_of === "period_end";
  const countWord = periodEnd ? t("reportDetail.reports") : t("reportDetail.measurements");

  return (
    <SafeAreaView style={styles.container} edges={["top"]}>
      <View style={styles.header}>
        <TouchableOpacity onPress={() => navigation?.goBack()} style={styles.backBtn} hitSlop={10}>
          <MaterialCommunityIcons name="chevron-left" size={32} color="white" />
        </TouchableOpacity>
        <View style={styles.headerText}>
          <Text style={styles.headerTitle}>{t("reportDetail.reportTitle", { cadence: cadenceLabel(report?.cadence) })}</Text>
          <Text style={styles.headerSubtitle}>
            {formatReportPeriod(report?.period_from, report?.period_to)}
          </Text>
        </View>
        <MaterialCommunityIcons name="file-document-outline" size={22} color={ACCENT} />
      </View>

      <ScrollView contentContainerStyle={styles.scroll} showsVerticalScrollIndicator={false}>
        {/* KPI-k */}
        <View style={styles.kpiRow}>
          <Kpi value={`${health}%`} label={t("reportDetail.health")} tone={healthColor(health)} />
          <Kpi
            value={status.critical ?? 0}
            label={t("reportDetail.criticalTires")}
            tone={STATUS_TRIAD.critical.solid}
          />
          <Kpi
            value={status.warning ?? 0}
            label={t("reportDetail.warningTires")}
            tone={STATUS_TRIAD.warning.solid}
          />
        </View>

        {/* Értelmezés – a védésen is ez a legfontosabb mondat */}
        <View style={styles.explainCard}>
          <MaterialCommunityIcons name="information-outline" size={16} color="#64748b" />
          {periodEnd ? (
            <Text style={styles.explainText}>
              <Trans i18nKey="reportDetail.explainPeriodEnd" components={{ b: <Text style={styles.explainStrong} /> }} />
              {p.scope?.type === "manager" ? t("reportDetail.explainManager") : ""}
            </Text>
          ) : (
            <Text style={styles.explainText}>
              <Trans i18nKey="reportDetail.explainSnapshot" components={{ b: <Text style={styles.explainStrong} /> }} />
            </Text>
          )}
        </View>

        {/* Összesítő sorok */}
        <View style={styles.card}>
          <Text style={styles.cardTitle}>{t("reportDetail.summary")}</Text>
          {[
            [t("reportDetail.vehicles"), fleet.vehicles ?? 0],
            ["Felszerelt abroncs", fleet.mounted_tires ?? 0],
            [t("reportDetail.damaged"), status.damaged ?? 0],
            ...(status.unmeasured != null ? [[t("reportDetail.unmeasured"), status.unmeasured]] : []),
            [periodEnd ? t("reportDetail.reportsInPeriod") : t("reportDetail.measInPeriod"), activity.inspections ?? 0],
            [t("reportDetail.damageEvents"), activity.damage_events ?? 0],
            [t("reportDetail.reminders"), activity.reminders_sent ?? 0],
          ].map(([label, value], i, arr) => (
            <View key={label} style={[styles.statRow, i < arr.length - 1 && styles.rowDivider]}>
              <Text style={styles.statLabel}>{label}</Text>
              <Text style={styles.statValue}>{value}</Text>
            </View>
          ))}
        </View>

        {/* Beavatkozást igénylő abroncsok */}
        <Text style={styles.sectionTitle}>{t("reportDetail.needAction")}</Text>
        <View style={styles.card}>
          {criticals.length === 0 ? (
            <View style={styles.okRow}>
              <MaterialCommunityIcons
                name="check-circle-outline"
                size={20}
                color={STATUS_TRIAD.good.solid}
              />
              <Text style={styles.okText}>{t("reportDetail.noneNeedAction")}</Text>
            </View>
          ) : (
            criticals.map((c, i) => (
              <View
                key={`${c.plate}-${c.position}-${i}`}
                style={[styles.critRow, i < criticals.length - 1 && styles.rowDivider]}
              >
                <View style={{ flex: 1 }}>
                  <Text style={styles.critPlate}>
                    {c.plate ?? "—"} · {posLabel(c.position)}
                  </Text>
                  <Text style={styles.critReason}>{c.reason}</Text>
                </View>
                <View style={styles.critValues}>
                  <Text style={styles.critValue}>{c.mm != null ? `${c.mm} mm` : "—"}</Text>
                  <Text style={styles.critValueSub}>{c.bar != null ? `${c.bar} bar` : "—"}</Text>
                </View>
              </View>
            ))
          )}
        </View>

        {/* Adatfeltöltési fegyelem */}
        <Text style={styles.sectionTitle}>
          {t("reportDetail.compliance")} ({compliance.active_staff ?? 0}/{compliance.staff ?? 0})
        </Text>
        <View style={styles.card}>
          {rows.length === 0 ? (
            <Text style={styles.okText}>{t("reportDetail.noData")}</Text>
          ) : (
            rows.map((r, i) => (
              <View
                key={`${r.full_name}-${i}`}
                style={[styles.staffRow, i < rows.length - 1 && styles.rowDivider]}
              >
                <View style={{ flex: 1 }}>
                  <Text style={styles.staffName}>{r.full_name || t("reportDetail.unnamed")}</Text>
                  <Text style={styles.staffMeta}>
                    {enumLabel("user_role", r.role, lng)}
                    {r.plate ? ` · ${r.plate}` : ""}
                    {r.days_since_last == null
                      ? t("reportDetail.neverUploaded")
                      : t("reportDetail.uploadedAgo", { n: r.days_since_last })}
                  </Text>
                </View>
                <View
                  style={[
                    styles.countPill,
                    {
                      backgroundColor:
                        (r.inspection_count ?? 0) > 0
                          ? STATUS_TRIAD.good.bg
                          : STATUS_TRIAD.critical.bg,
                    },
                  ]}
                >
                  <Text
                    style={[
                      styles.countPillText,
                      {
                        color:
                          (r.inspection_count ?? 0) > 0
                            ? STATUS_TRIAD.good.solid
                            : STATUS_TRIAD.critical.solid,
                      },
                    ]}
                  >
                    {r.inspection_count ?? 0} {countWord}
                  </Text>
                </View>
              </View>
            ))
          )}
        </View>

        {/* E-mail küldés */}
        <TouchableOpacity
          style={[styles.sendBtn, sending && styles.btnBusy]}
          onPress={handleSend}
          disabled={sending}
          activeOpacity={0.85}
        >
          {sending ? (
            <ActivityIndicator color="#ffffff" />
          ) : (
            <>
              <MaterialCommunityIcons name="email-arrow-right-outline" size={19} color="#ffffff" />
              <Text style={styles.sendBtnText}>{t("reportDetail.sendByEmail")}</Text>
            </>
          )}
        </TouchableOpacity>

        {report?.emailed_at ? (
          <Text style={styles.sentNote}>
            {t("reportDetail.lastSent", { date: fmtDate(report.emailed_at) })}
            {report.emailed_to?.length ? ` · ${report.emailed_to.join(", ")}` : ""}
          </Text>
        ) : null}

        <View style={{ height: 24 }} />
      </ScrollView>
    </SafeAreaView>
  );
};

export default ReportDetailScreen;

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: DARK },
  center: { justifyContent: "center", alignItems: "center", padding: 30 },

  header: {
    flexDirection: "row",
    alignItems: "center",
    paddingHorizontal: 16,
    paddingTop: 12,
    paddingBottom: 14,
    borderBottomWidth: 1,
    borderBottomColor: "rgba(255,255,255,0.05)",
  },
  backBtn: { marginRight: 8 },
  headerText: { flex: 1 },
  headerTitle: { color: "white", fontSize: 20, fontWeight: "700", letterSpacing: 0.3 },
  headerSubtitle: { color: "#94a3b8", fontSize: 12, marginTop: 3 },

  scroll: { padding: 16 },

  kpiRow: { flexDirection: "row", gap: 10, marginBottom: 12 },
  kpiTile: {
    flex: 1,
    backgroundColor: "#ffffff",
    borderRadius: 18,
    paddingVertical: 16,
    paddingHorizontal: 8,
    alignItems: "center",
    gap: 4,
    borderWidth: 1,
    borderColor: "#e2e8f0",
  },
  kpiValue: { fontSize: 22, fontWeight: "800", fontVariant: ["tabular-nums"] },
  kpiLabel: { fontSize: 10.5, color: "#64748b", textAlign: "center", fontWeight: "600" },

  explainCard: {
    flexDirection: "row",
    gap: 8,
    alignItems: "flex-start",
    backgroundColor: "rgba(255,255,255,0.06)",
    borderRadius: 14,
    padding: 12,
    marginBottom: 14,
  },
  explainText: { flex: 1, color: "#94a3b8", fontSize: 12, lineHeight: 17 },
  explainStrong: { color: "#e2e8f0", fontWeight: "800" },

  card: {
    backgroundColor: "#ffffff",
    borderRadius: 20,
    padding: 16,
    marginBottom: 14,
    borderWidth: 1,
    borderColor: "#e2e8f0",
  },
  cardTitle: { fontSize: 15, fontWeight: "800", color: "#0f172a", marginBottom: 6 },

  rowDivider: { borderBottomWidth: 1, borderBottomColor: "#eef2f7" },

  statRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingVertical: 11,
    gap: 12,
  },
  statLabel: { fontSize: 13.5, color: "#64748b", flex: 1 },
  statValue: {
    fontSize: 15,
    fontWeight: "800",
    color: "#0A2342",
    fontVariant: ["tabular-nums"],
  },

  sectionTitle: {
    color: "#94a3b8",
    fontSize: 11,
    fontWeight: "700",
    textTransform: "uppercase",
    letterSpacing: 1.4,
    marginBottom: 10,
    marginLeft: 4,
  },

  okRow: { flexDirection: "row", alignItems: "center", gap: 8, paddingVertical: 4 },
  okText: { fontSize: 13.5, color: "#64748b", flexShrink: 1 },

  critRow: { flexDirection: "row", alignItems: "center", gap: 12, paddingVertical: 11 },
  critPlate: { fontSize: 14.5, fontWeight: "800", color: "#0A2342" },
  critReason: { fontSize: 12, color: STATUS_TRIAD.critical.solid, marginTop: 2, fontWeight: "600" },
  critValues: { alignItems: "flex-end" },
  critValue: { fontSize: 14, fontWeight: "800", color: "#0f172a", fontVariant: ["tabular-nums"] },
  critValueSub: { fontSize: 11.5, color: "#94a3b8", fontVariant: ["tabular-nums"] },

  staffRow: { flexDirection: "row", alignItems: "center", gap: 12, paddingVertical: 11 },
  staffName: { fontSize: 14.5, fontWeight: "800", color: "#0A2342" },
  staffMeta: { fontSize: 11.5, color: "#64748b", marginTop: 2, lineHeight: 16 },
  countPill: { paddingHorizontal: 10, paddingVertical: 6, borderRadius: 10 },
  countPillText: { fontSize: 12, fontWeight: "800" },

  sendBtn: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 8,
    backgroundColor: "#1e3a5f",
    borderRadius: 14,
    paddingVertical: 14,
    marginTop: 4,
  },
  sendBtnText: { color: "#ffffff", fontSize: 15, fontWeight: "700" },
  btnBusy: { opacity: 0.8 },
  sentNote: {
    color: "#94a3b8",
    fontSize: 11.5,
    textAlign: "center",
    marginTop: 10,
    lineHeight: 16,
  },

  errorTitle: { color: "white", fontSize: 20, fontWeight: "bold", marginTop: 16 },
  errorText: { color: "#94a3b8", fontSize: 14, textAlign: "center", marginTop: 8, lineHeight: 20 },
  retryBtn: {
    marginTop: 18,
    backgroundColor: "#1e3a5f",
    paddingHorizontal: 22,
    paddingVertical: 11,
    borderRadius: 12,
  },
  retryText: { color: "white", fontWeight: "700", fontSize: 14 },
});
