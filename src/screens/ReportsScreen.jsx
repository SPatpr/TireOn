// =============================================================
// ReportsScreen – Jelentések (lista + kézi készítés + ütemezés)
//
// Tématerv-pont: "Ütemezhető jelentések ... az alkalmazáson belül
// jelenik meg és emailben is külön elküldhető, vezetőnek."
//
// A képernyő három dolgot fog össze:
//   • új jelentés készítése kézzel (napi/heti/havi)
//   • az automatikus ütemezés beállítása (CSAK tulajdonos)
//   • az elkészült jelentések listája → részletes nézet
//
// Dizájn: Master téma – #0A2342 háttér, fehér kártyák.
// =============================================================

import { MaterialCommunityIcons } from "@expo/vector-icons";
import { useFocusEffect } from "@react-navigation/native";
import { useCallback, useState } from "react";
import {
  ActivityIndicator,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Switch,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";

import { getProfile } from "../api/profileApi";
import {
  REPORT_CADENCES,
  cadenceLabel,
  generateReport,
  getReportSchedule,
  isValidEmail,
  listReports,
  parseRecipients,
  saveReportSchedule,
} from "../api/reportAPI";
import { useToast } from "../components/ToastProvider";
import { isManagerLevel } from "../lib/permissions";
import { friendlyMessage } from "../lib/errorMessages";

const DARK = "#0A2342";
const ACCENT = "#39e6ff";

const fmtDate = (value) => {
  if (!value) return "—";
  const d = new Date(value);
  return Number.isNaN(d.getTime())
    ? "—"
    : d.toLocaleDateString("hu-HU", { year: "numeric", month: "2-digit", day: "2-digit" });
};

const fmtDateTime = (value) => {
  if (!value) return "—";
  const d = new Date(value);
  return Number.isNaN(d.getTime())
    ? "—"
    : d.toLocaleString("hu-HU", {
        year: "numeric",
        month: "2-digit",
        day: "2-digit",
        hour: "2-digit",
        minute: "2-digit",
      });
};

// Ütem-választó chipsor – a kézi készítésnél és az ütemezésnél is ez van
const CadencePicker = ({ value, onChange, disabled = false }) => (
  <View style={styles.chipRow}>
    {REPORT_CADENCES.map((c) => {
      const active = c.key === value;
      return (
        <TouchableOpacity
          key={c.key}
          style={[styles.chip, active && styles.chipActive, disabled && styles.chipDisabled]}
          onPress={() => onChange(c.key)}
          disabled={disabled}
          activeOpacity={0.8}
        >
          <Text style={[styles.chipText, active && styles.chipTextActive]}>{c.label}</Text>
        </TouchableOpacity>
      );
    })}
  </View>
);

const ReportsScreen = ({ navigation }) => {
  const toast = useToast();

  const [role, setRole] = useState(null);
  const [reports, setReports] = useState([]);
  const [schedule, setSchedule] = useState(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState(null);

  const [manualCadence, setManualCadence] = useState("weekly");
  const [generating, setGenerating] = useState(false);

  // Az ütemezés szerkesztés alatti (még nem mentett) állapota
  const [schedCadence, setSchedCadence] = useState("weekly");
  const [schedEnabled, setSchedEnabled] = useState(false);
  const [recipientsText, setRecipientsText] = useState("");
  const [savingSchedule, setSavingSchedule] = useState(false);

  const load = useCallback(async (isRefresh = false) => {
    if (isRefresh) setRefreshing(true);
    else setLoading(true);
    try {
      const profile = await getProfile();
      setRole(profile?.role ?? null);
      if (!profile || !isManagerLevel(profile.role)) {
        setError("Ez a felület csak a cégvezetés számára érhető el.");
        return;
      }

      const [list, sched] = await Promise.all([listReports(), getReportSchedule()]);
      setReports(list);
      setSchedule(sched);
      setSchedCadence(sched?.cadence ?? "weekly");
      setSchedEnabled(!!sched?.enabled);
      setRecipientsText((sched?.email_recipients ?? []).join(", "));
      setError(null);
    } catch (err) {
      setError(friendlyMessage(err, "report.load"));
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, []);

  useFocusEffect(
    useCallback(() => {
      load();
    }, [load]),
  );

  const handleGenerate = async () => {
    setGenerating(true);
    try {
      const id = await generateReport(manualCadence);
      toast.success("A jelentés elkészült.");
      const list = await listReports();
      setReports(list);
      navigation?.navigate("ReportDetail", { reportId: id });
    } catch (err) {
      toast.error(friendlyMessage(err, "report.create"));
    } finally {
      setGenerating(false);
    }
  };

  const handleSaveSchedule = async () => {
    const recipients = parseRecipients(recipientsText);
    const bad = recipients.find((r) => !isValidEmail(r));
    if (bad) {
      toast.error(`Érvénytelen e-mail cím: ${bad}`);
      return;
    }
    if (schedEnabled && recipients.length === 0) {
      // Nem hiba: a jelentés e-mail nélkül is elkészül és látszik az appban.
      toast.info("Címzett nélkül a jelentés csak az appban jelenik meg.");
    }

    setSavingSchedule(true);
    try {
      const saved = await saveReportSchedule({
        cadence: schedCadence,
        enabled: schedEnabled,
        email_recipients: recipients,
      });
      setSchedule(saved);
      setRecipientsText((saved?.email_recipients ?? []).join(", "));
      toast.success("Az ütemezés mentve.");
    } catch (err) {
      toast.error(friendlyMessage(err, "report.schedule"));
    } finally {
      setSavingSchedule(false);
    }
  };

  const isOwner = role === "owner";
  const scheduleDirty =
    schedule != null &&
    (schedCadence !== schedule.cadence ||
      schedEnabled !== !!schedule.enabled ||
      recipientsText.trim() !== (schedule.email_recipients ?? []).join(", "));

  return (
    <SafeAreaView style={styles.container} edges={["top"]}>
      <View style={styles.header}>
        <TouchableOpacity onPress={() => navigation?.goBack()} style={styles.backBtn} hitSlop={10}>
          <MaterialCommunityIcons name="chevron-left" size={32} color="white" />
        </TouchableOpacity>
        <View style={styles.headerText}>
          <Text style={styles.headerTitle}>Jelentések</Text>
          <Text style={styles.headerSubtitle}>Flotta- és adatfeltöltési összefoglaló</Text>
        </View>
        <MaterialCommunityIcons name="file-document-outline" size={22} color={ACCENT} />
      </View>

      {loading ? (
        <View style={styles.center}>
          <ActivityIndicator size="large" color="#ffffff" />
        </View>
      ) : error ? (
        <View style={styles.center}>
          <MaterialCommunityIcons name="lock-outline" size={64} color="#ef4444" />
          <Text style={styles.errorTitle}>Nem elérhető</Text>
          <Text style={styles.errorText}>{error}</Text>
        </View>
      ) : (
        <ScrollView
          contentContainerStyle={styles.scroll}
          showsVerticalScrollIndicator={false}
          keyboardShouldPersistTaps="handled"
          refreshControl={
            <RefreshControl refreshing={refreshing} onRefresh={() => load(true)} tintColor="#fff" />
          }
        >
          {/* ── KÉZI KÉSZÍTÉS ── */}
          <View style={styles.card}>
            <Text style={styles.cardTitle}>Jelentés készítése most</Text>
            <Text style={styles.cardSub}>
              {REPORT_CADENCES.find((c) => c.key === manualCadence)?.desc}
            </Text>

            <CadencePicker value={manualCadence} onChange={setManualCadence} />

            <TouchableOpacity
              style={[styles.primaryBtn, generating && styles.btnBusy]}
              onPress={handleGenerate}
              disabled={generating}
              activeOpacity={0.85}
            >
              {generating ? (
                <ActivityIndicator color="#ffffff" />
              ) : (
                <>
                  <MaterialCommunityIcons name="file-plus-outline" size={18} color="#ffffff" />
                  <Text style={styles.primaryBtnText}>Elkészítem</Text>
                </>
              )}
            </TouchableOpacity>
          </View>

          {/* ── ÜTEMEZÉS (csak tulajdonos) ── */}
          {isOwner ? (
            <View style={styles.card}>
              <View style={styles.rowBetween}>
                <View style={{ flex: 1 }}>
                  <Text style={styles.cardTitle}>Automatikus jelentés</Text>
                  <Text style={styles.cardSub}>
                    A rendszer magától elkészíti és e-mailben kiküldi.
                  </Text>
                </View>
                <Switch
                  value={schedEnabled}
                  onValueChange={setSchedEnabled}
                  trackColor={{ false: "#cbd5e1", true: DARK }}
                  thumbColor="#ffffff"
                  ios_backgroundColor="#cbd5e1"
                />
              </View>

              <View style={!schedEnabled && styles.dimmed}>
                <CadencePicker
                  value={schedCadence}
                  onChange={setSchedCadence}
                  disabled={!schedEnabled}
                />

                <Text style={styles.inputLabel}>Címzettek (vesszővel elválasztva)</Text>
                <TextInput
                  style={styles.input}
                  value={recipientsText}
                  onChangeText={setRecipientsText}
                  editable={schedEnabled}
                  placeholder="vezeto@ceg.hu, tulajdonos@ceg.hu"
                  placeholderTextColor="#94a3b8"
                  autoCapitalize="none"
                  keyboardType="email-address"
                  multiline
                />

                <Text style={styles.hint}>
                  {schedCadence === "daily"
                    ? "Minden reggel az előző napról."
                    : schedCadence === "weekly"
                      ? "Minden hétfő reggel az előző hétről."
                      : "Minden hónap 1-jén az előző hónapról."}
                  {schedule?.last_run_at
                    ? `  Utolsó futás: ${fmtDateTime(schedule.last_run_at)}`
                    : ""}
                </Text>
              </View>

              <TouchableOpacity
                style={[
                  styles.secondaryBtn,
                  (!scheduleDirty || savingSchedule) && styles.btnDisabled,
                ]}
                onPress={handleSaveSchedule}
                disabled={!scheduleDirty || savingSchedule}
                activeOpacity={0.85}
              >
                {savingSchedule ? (
                  <ActivityIndicator color={DARK} />
                ) : (
                  <Text style={styles.secondaryBtnText}>Ütemezés mentése</Text>
                )}
              </TouchableOpacity>
            </View>
          ) : null}

          {/* ── ELKÉSZÜLT JELENTÉSEK ── */}
          <Text style={styles.sectionTitle}>
            Elkészült jelentések {reports.length ? `(${reports.length})` : ""}
          </Text>

          {reports.length === 0 ? (
            <View style={styles.emptyCard}>
              <MaterialCommunityIcons name="file-outline" size={36} color="#94a3b8" />
              <Text style={styles.emptyText}>
                Még nincs elkészült jelentés. Készíts egyet a fenti gombbal.
              </Text>
            </View>
          ) : (
            reports.map((r) => (
              <TouchableOpacity
                key={r.id}
                style={styles.reportCard}
                activeOpacity={0.85}
                onPress={() => navigation?.navigate("ReportDetail", { reportId: r.id })}
              >
                <View style={styles.reportIcon}>
                  <MaterialCommunityIcons
                    name={r.source === "scheduled" ? "calendar-clock" : "file-document-outline"}
                    size={22}
                    color={DARK}
                  />
                </View>

                <View style={{ flex: 1 }}>
                  <Text style={styles.reportTitle}>
                    {cadenceLabel(r.cadence)} jelentés
                    {r.source === "scheduled" ? " · automatikus" : ""}
                  </Text>
                  <Text style={styles.reportPeriod}>
                    {fmtDate(r.period_from)} – {fmtDate(r.period_to)}
                  </Text>
                  <View style={styles.reportMetaRow}>
                    <MaterialCommunityIcons
                      name={r.emailed_at ? "email-check-outline" : "email-off-outline"}
                      size={13}
                      color={r.emailed_at ? "#0f766e" : "#94a3b8"}
                    />
                    <Text
                      style={[styles.reportMeta, r.emailed_at && { color: "#0f766e" }]}
                    >
                      {r.emailed_at
                        ? `Elküldve ${fmtDate(r.emailed_at)}`
                        : "Még nem lett elküldve"}
                    </Text>
                  </View>
                </View>

                <MaterialCommunityIcons name="chevron-right" size={24} color="#94a3b8" />
              </TouchableOpacity>
            ))
          )}

          <View style={{ height: 24 }} />
        </ScrollView>
      )}
    </SafeAreaView>
  );
};

export default ReportsScreen;

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: DARK },
  center: { flex: 1, justifyContent: "center", alignItems: "center", padding: 30 },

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
  headerTitle: { color: "white", fontSize: 22, fontWeight: "700", letterSpacing: 0.3 },
  headerSubtitle: {
    color: "#475569",
    fontSize: 11,
    textTransform: "uppercase",
    letterSpacing: 1.5,
    marginTop: 3,
  },

  scroll: { padding: 16 },

  card: {
    backgroundColor: "#ffffff",
    borderRadius: 20,
    padding: 16,
    marginBottom: 14,
    borderWidth: 1,
    borderColor: "#e2e8f0",
    shadowColor: "#000",
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.12,
    shadowRadius: 6,
    elevation: 4,
  },
  rowBetween: { flexDirection: "row", alignItems: "center", gap: 12 },
  cardTitle: { fontSize: 16, fontWeight: "800", color: "#0f172a" },
  cardSub: { fontSize: 12, color: "#64748b", marginTop: 3, lineHeight: 17 },
  dimmed: { opacity: 0.45 },

  chipRow: { flexDirection: "row", gap: 8, marginTop: 14 },
  chip: {
    flex: 1,
    paddingVertical: 9,
    borderRadius: 11,
    backgroundColor: "#f1f5f9",
    borderWidth: 1,
    borderColor: "#e2e8f0",
    alignItems: "center",
  },
  chipActive: { backgroundColor: DARK, borderColor: DARK },
  chipDisabled: { opacity: 0.6 },
  chipText: { fontSize: 13.5, fontWeight: "700", color: "#64748b" },
  chipTextActive: { color: "#ffffff" },

  inputLabel: {
    fontSize: 11,
    fontWeight: "700",
    color: "#64748b",
    textTransform: "uppercase",
    letterSpacing: 0.8,
    marginTop: 16,
    marginBottom: 6,
  },
  input: {
    backgroundColor: "#f8fafc",
    borderWidth: 1,
    borderColor: "#e2e8f0",
    borderRadius: 12,
    paddingHorizontal: 12,
    paddingVertical: 10,
    fontSize: 14,
    color: "#0f172a",
    minHeight: 44,
  },
  hint: { fontSize: 11.5, color: "#94a3b8", marginTop: 8, lineHeight: 16 },

  primaryBtn: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 8,
    backgroundColor: DARK,
    borderRadius: 13,
    paddingVertical: 13,
    marginTop: 16,
  },
  primaryBtnText: { color: "#ffffff", fontSize: 15, fontWeight: "700" },
  btnBusy: { opacity: 0.8 },

  secondaryBtn: {
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: "#f1f5f9",
    borderWidth: 1,
    borderColor: "#e2e8f0",
    borderRadius: 13,
    paddingVertical: 12,
    marginTop: 16,
  },
  secondaryBtnText: { color: DARK, fontSize: 14.5, fontWeight: "700" },
  btnDisabled: { opacity: 0.4 },

  sectionTitle: {
    color: "#94a3b8",
    fontSize: 11,
    fontWeight: "700",
    textTransform: "uppercase",
    letterSpacing: 1.4,
    marginTop: 6,
    marginBottom: 10,
    marginLeft: 4,
  },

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
  reportTitle: { fontSize: 15, fontWeight: "800", color: "#0A2342" },
  reportPeriod: { fontSize: 12.5, color: "#64748b", marginTop: 2 },
  reportMetaRow: { flexDirection: "row", alignItems: "center", gap: 5, marginTop: 5 },
  reportMeta: { fontSize: 11.5, color: "#94a3b8" },

  emptyCard: {
    backgroundColor: "#ffffff",
    borderRadius: 20,
    padding: 28,
    alignItems: "center",
    gap: 10,
  },
  emptyText: { fontSize: 13.5, color: "#64748b", textAlign: "center", lineHeight: 19 },

  errorTitle: { color: "white", fontSize: 20, fontWeight: "bold", marginTop: 16 },
  errorText: { color: "#94a3b8", fontSize: 14, textAlign: "center", marginTop: 8, lineHeight: 20 },
});
