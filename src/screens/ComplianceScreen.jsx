// =============================================================
// ComplianceScreen – Adatfeltöltési fegyelem (sofőrönként)
//
// Tématerv-pont: "alkalmazottak milyen rendszerességgel töltik fel az
// adatokat (napi, heti, havi)". A vezető itt látja, kinél akadt el az
// adatszolgáltatás – ez a későbbi ütemezett jelentés tartalmi alapja is.
//
// A mérőszám a get_driver_compliance() RPC-ből jön:
//   teljesítés % = aktív időszakok / elvárt időszakok
// tehát a FOLYAMATOSSÁGOT jutalmazza, nem a bejelentések darabszámát.
// Csak az aktív sofőrök szerepelnek (FIX-63); a manager a saját járműveihez
// rendelt sofőröket látja (FIX-23); a napok budapesti naptári napok (FIX-51);
// egy bejelentés egynek számít, akárhány kereket mértek.
//
// Dizájn: Master téma (CLAUDE.md) – #0A2342 háttér, FEHÉR kártyák,
// státusz-színek a globális STATUS_TRIAD tokenből (solid változat,
// mert fehér felületen ülnek).
// =============================================================

import { MaterialCommunityIcons } from "@expo/vector-icons";
import { useFocusEffect } from "@react-navigation/native";
import { useCallback, useState } from "react";
import {
  ActivityIndicator,
  Image,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";

import { Trans, useTranslation } from "react-i18next";
import { CADENCES, getDriverCompliance } from "../api/complianceAPI";
import { enumLabel } from "../constans";
import { STATUS_TRIAD } from "../theme/status";
import { friendlyMessage } from "../lib/errorMessages";
import { formatAxisDay, formatAxisMonth } from "../lib/format";

// Ütem → kulcs-utótag (a ragozott mondatok ütemenként teljes kulcsok)
const CAP = { daily: "Daily", weekly: "Weekly", monthly: "Monthly" };

const DARK = "#0A2342";
const ACCENT = "#39e6ff";

// ─────────────────────────────────────────────────────────────
// Formázó segédek
// ─────────────────────────────────────────────────────────────

// Az idősor oszlopainak tengelycímkéje ütem szerint
const bucketLabel = (date, cadence) => {
  if (!date) return "";
  if (cadence === "monthly") {
    return formatAxisMonth(date);
  }
  // napi/heti → hó.nap
  return formatAxisDay(date);
};

// "3 napja" / "ma" – a vezetőnek ez beszédesebb, mint a nyers dátum
const relativeDays = (days, t) => {
  if (days == null) return t("compliance.never");
  if (days <= 0) return t("compliance.today");
  if (days === 1) return t("compliance.yesterday");
  return t("compliance.daysAgo", { n: days });
};

const statusColor = (key) => (STATUS_TRIAD[key] ?? STATUS_TRIAD.critical).solid;
const statusTint = (key) => (STATUS_TRIAD[key] ?? STATUS_TRIAD.critical).bg;

// ─────────────────────────────────────────────────────────────
// Rész-komponensek
// ─────────────────────────────────────────────────────────────

const KpiTile = ({ icon, value, label, tone = DARK }) => (
  <View style={styles.kpiTile}>
    <MaterialCommunityIcons name={icon} size={20} color={tone} />
    <Text style={[styles.kpiValue, { color: tone }]}>{value}</Text>
    <Text style={styles.kpiLabel}>{label}</Text>
  </View>
);

// Feltöltés-eloszlás időszakonként. Az üres időszakok is látszanak
// (0 magasságú, halvány oszlopként), különben a diagram folytonosságot
// hazudna ott, ahol valójában nem érkezett adat.
const TimelineChart = ({ timeline, cadence }) => {
  const { t } = useTranslation();
  const max = Math.max(1, ...timeline.map((t) => t.count));
  // Sok napi oszlopnál csak minden n. címke fér ki olvashatóan
  const labelStep = Math.ceil(timeline.length / 6);

  return (
    <View style={styles.chartCard}>
      <Text style={styles.cardTitle}>{t("compliance.distribution")}</Text>
      <Text style={styles.cardSub}>
        {t(`compliance.per${CAP[cadence]}`)}
      </Text>

      <View style={styles.chartRow}>
        {timeline.map((t, i) => {
          const h = Math.round((t.count / max) * 92);
          return (
            <View key={i} style={styles.chartCol}>
              <View style={styles.chartBarTrack}>
                <View
                  style={[
                    styles.chartBar,
                    {
                      height: Math.max(t.count > 0 ? 4 : 2, h),
                      backgroundColor: t.count > 0 ? DARK : "#e2e8f0",
                    },
                  ]}
                />
              </View>
            </View>
          );
        })}
      </View>

      {/* Tengelyfeliratok külön sorban (FIX-65): a keskeny oszlopba szorítva
          levágódtak („1..”), itt az oszlop közepére igazítva elférnek */}
      <View style={styles.chartAxis}>
        {timeline.map((t, i) =>
          i % labelStep === 0 ? (
            <Text
              key={i}
              numberOfLines={1}
              style={[styles.chartAxisLabel, { left: `${((i + 0.5) / timeline.length) * 100}%` }]}
            >
              {bucketLabel(t.bucket, cadence)}
            </Text>
          ) : null,
        )}
      </View>
    </View>
  );
};

const StaffCard = ({ item, cadence }) => {
  // lng: a hook nyelve – az enumLabel ezt kapja, így nyelvváltáskor biztosan friss (FIX-67)
  const { t, i18n } = useTranslation();
  const lng = i18n?.language;
  const color = statusColor(item.status);

  return (
    <View style={styles.staffCard}>
      <View style={styles.staffTop}>
        {item.avatarUrl ? (
          <Image source={{ uri: item.avatarUrl }} style={styles.avatar} />
        ) : (
          <View style={[styles.avatar, styles.avatarPlaceholder]}>
            <MaterialCommunityIcons name="account" size={26} color={DARK} />
          </View>
        )}

        <View style={{ flex: 1 }}>
          <Text style={styles.staffName} numberOfLines={1}>
            {item.name}
          </Text>
          <View style={styles.staffMetaRow}>
            <Text style={styles.staffMeta}>{enumLabel("user_role", item.role, lng)}</Text>
            {item.plate ? (
              <>
                <Text style={styles.staffMetaDot}>•</Text>
                <MaterialCommunityIcons name="truck-outline" size={13} color="#64748b" />
                <Text style={styles.staffMeta}>{item.plate}</Text>
              </>
            ) : null}
          </View>
        </View>

        <View style={[styles.ratePill, { backgroundColor: statusTint(item.status) }]}>
          <Text style={[styles.rateValue, { color }]}>{item.rate}%</Text>
        </View>
      </View>

      {/* Teljesítés-sáv */}
      <View style={styles.progressTrack}>
        <View
          style={[
            styles.progressFill,
            { width: `${Math.max(2, Math.min(100, item.rate))}%`, backgroundColor: color },
          ]}
        />
      </View>

      <View style={styles.staffFooter}>
        <Text style={styles.staffFooterText}>
          <Trans
            i18nKey={`compliance.footer${CAP[cadence]}`}
            values={{ total: item.expectedPeriods, n: item.activePeriods, count: item.inspectionCount }}
            components={{ b: <Text style={{ fontWeight: "800", color: "#0f172a" }} /> }}
          />
        </Text>
        <View style={styles.lastRow}>
          <MaterialCommunityIcons
            name={item.daysSinceLast == null ? "alert-circle-outline" : "clock-outline"}
            size={13}
            color={item.daysSinceLast == null ? statusColor("critical") : "#64748b"}
          />
          <Text
            style={[
              styles.lastText,
              item.daysSinceLast == null && { color: statusColor("critical"), fontWeight: "700" },
            ]}
          >
            {relativeDays(item.daysSinceLast, t)}
          </Text>
        </View>
      </View>
    </View>
  );
};

// ─────────────────────────────────────────────────────────────
// FŐ KÉPERNYŐ
// ─────────────────────────────────────────────────────────────
const ComplianceScreen = ({ navigation }) => {
  const { t } = useTranslation();
  const [cadence, setCadence] = useState("daily");
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState(null);

  const load = useCallback(async (nextCadence, isRefresh = false) => {
    if (isRefresh) setRefreshing(true);
    else setLoading(true);
    try {
      const res = await getDriverCompliance(nextCadence);
      setData(res);
      setError(null);
    } catch (err) {
      // Sofőr hívásnál az RPC szándékosan hibát dob (üzleti kapu)
      setError(friendlyMessage(err, "compliance.load"));
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, []);

  // Fókuszáláskor ÉS ütem-váltáskor is ez az egyetlen betöltési pont
  useFocusEffect(
    useCallback(() => {
      load(cadence);
    }, [load, cadence]),
  );

  const switchCadence = (key) => {
    if (key === cadence) return;
    setData(null); // a régi ütem adata ne villanjon be az új alatt
    setCadence(key);
  };

  const totals = data?.totals;

  return (
    <SafeAreaView style={styles.container} edges={["top"]}>
      {/* FEJLÉC */}
      <View style={styles.header}>
        <TouchableOpacity onPress={() => navigation?.goBack()} style={styles.backBtn} hitSlop={10}>
          <MaterialCommunityIcons name="chevron-left" size={32} color="white" />
        </TouchableOpacity>
        <View style={styles.headerText}>
          <Text style={styles.headerTitle}>{t("compliance.title")}</Text>
          <Text style={styles.headerSubtitle}>{t("compliance.subtitle")}</Text>
        </View>
        <MaterialCommunityIcons name="clipboard-check-outline" size={22} color={ACCENT} />
      </View>

      {/* ÜTEM-VÁLASZTÓ (napi / heti / havi) */}
      <View style={styles.segment}>
        {CADENCES.map((c) => {
          const active = c.key === cadence;
          return (
            <TouchableOpacity
              key={c.key}
              style={[styles.segmentBtn, active && styles.segmentBtnActive]}
              onPress={() => switchCadence(c.key)}
              activeOpacity={0.85}
            >
              <Text style={[styles.segmentText, active && styles.segmentTextActive]}>
                {t(`compliance.${c.key}`)}
              </Text>
            </TouchableOpacity>
          );
        })}
      </View>

      {loading && !data ? (
        <View style={styles.center}>
          <ActivityIndicator size="large" color="#ffffff" />
        </View>
      ) : error ? (
        <View style={styles.center}>
          <MaterialCommunityIcons name="lock-outline" size={64} color="#ef4444" />
          <Text style={styles.errorTitle}>{t("compliance.unavailable")}</Text>
          <Text style={styles.errorText}>{error}</Text>
          <TouchableOpacity style={styles.retryBtn} onPress={() => load(cadence)}>
            <Text style={styles.retryText}>{t("compliance.retry")}</Text>
          </TouchableOpacity>
        </View>
      ) : (
        <ScrollView
          contentContainerStyle={styles.scroll}
          showsVerticalScrollIndicator={false}
          refreshControl={
            <RefreshControl
              refreshing={refreshing}
              onRefresh={() => load(cadence, true)}
              tintColor="#ffffff"
            />
          }
        >
          {/* KPI SOR */}
          <View style={styles.kpiRow}>
            <KpiTile
              icon="chart-line"
              value={`${totals?.avgRate ?? 0}%`}
              label={t("compliance.avgRate")}
              tone={statusColor(
                (totals?.avgRate ?? 0) >= 80
                  ? "good"
                  : (totals?.avgRate ?? 0) >= 50
                    ? "warning"
                    : "critical",
              )}
            />
            <KpiTile
              icon="account-check-outline"
              value={`${totals?.activeStaff ?? 0}/${totals?.staff ?? 0}`}
              label={t("compliance.activeDrivers")}
            />
            <KpiTile
              icon="clipboard-list-outline"
              value={totals?.inspections ?? 0}
              label={t("compliance.reports")}
            />
          </View>

          {/* MAGYARÁZAT – a vizsgált ablak, hogy a szám értelmezhető legyen */}
          <View style={styles.explainCard}>
            <MaterialCommunityIcons name="information-outline" size={16} color="#64748b" />
            <Text style={styles.explainText}>
              <Trans
                i18nKey={`compliance.explain${CAP[cadence]}`}
                values={{ n: data?.periods }}
                components={{ b: <Text style={styles.explainStrong} /> }}
              />
            </Text>
          </View>

          {/* IDŐSOR */}
          {data?.timeline?.length ? (
            <TimelineChart timeline={data.timeline} cadence={cadence} />
          ) : null}

          {/* SOFŐR-LISTA (a szerver a leggyengébbel kezdi) */}
          <Text style={styles.sectionTitle}>
            {t("compliance.drivers")} {data?.staff?.length ? `(${data.staff.length})` : ""}
          </Text>

          {data?.staff?.length ? (
            data.staff.map((s) => <StaffCard key={s.id} item={s} cadence={cadence} />)
          ) : (
            <View style={styles.emptyCard}>
              <MaterialCommunityIcons name="account-off-outline" size={36} color="#94a3b8" />
              <Text style={styles.emptyText}>
                {t("compliance.noDrivers")}
              </Text>
            </View>
          )}

          <View style={{ height: 24 }} />
        </ScrollView>
      )}
    </SafeAreaView>
  );
};

export default ComplianceScreen;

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

  // Ütem-választó – sötét felületen ülő szegmentált gomb
  segment: {
    flexDirection: "row",
    gap: 6,
    backgroundColor: "#1e3a5f",
    borderRadius: 14,
    padding: 5,
    marginHorizontal: 16,
    marginTop: 14,
  },
  segmentBtn: { flex: 1, paddingVertical: 9, borderRadius: 10, alignItems: "center" },
  segmentBtnActive: { backgroundColor: "#ffffff" },
  segmentText: { color: "#94a3b8", fontSize: 14, fontWeight: "700" },
  segmentTextActive: { color: DARK },

  scroll: { padding: 16, paddingTop: 14 },

  // KPI csempék
  kpiRow: { flexDirection: "row", gap: 10, marginBottom: 12 },
  kpiTile: {
    flex: 1,
    backgroundColor: "#ffffff",
    borderRadius: 18,
    paddingVertical: 14,
    paddingHorizontal: 8,
    alignItems: "center",
    gap: 4,
    borderWidth: 1,
    borderColor: "#e2e8f0",
    shadowColor: "#000",
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.12,
    shadowRadius: 6,
    elevation: 4,
  },
  kpiValue: { fontSize: 20, fontWeight: "800", fontVariant: ["tabular-nums"] },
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

  // Diagram-kártya
  chartCard: {
    backgroundColor: "#ffffff",
    borderRadius: 20,
    padding: 16,
    marginBottom: 16,
    borderWidth: 1,
    borderColor: "#e2e8f0",
    shadowColor: "#000",
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.12,
    shadowRadius: 6,
    elevation: 4,
  },
  cardTitle: { fontSize: 15, fontWeight: "800", color: "#0f172a" },
  cardSub: { fontSize: 11.5, color: "#64748b", marginTop: 2, marginBottom: 14 },
  chartRow: { flexDirection: "row", alignItems: "flex-end", gap: 2, height: 100 },
  chartAxis: { height: 16, marginTop: 4 },
  chartAxisLabel: {
    position: "absolute",
    width: 48,
    marginLeft: -24,
    textAlign: "center",
    fontSize: 10,
    color: "#94a3b8",
    fontWeight: "600",
  },
  chartCol: { flex: 1, alignItems: "center", justifyContent: "flex-end" },
  chartBarTrack: { height: 96, justifyContent: "flex-end", width: "100%", alignItems: "center" },
  chartBar: { width: "76%", minWidth: 3, borderRadius: 3 },

  sectionTitle: {
    color: "#94a3b8",
    fontSize: 11,
    fontWeight: "700",
    textTransform: "uppercase",
    letterSpacing: 1.4,
    marginBottom: 10,
    marginLeft: 4,
  },

  // Sofőr-kártya (fehér, master téma)
  staffCard: {
    backgroundColor: "#ffffff",
    borderRadius: 20,
    padding: 16,
    marginBottom: 12,
    shadowColor: "#000",
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.1,
    shadowRadius: 4,
    elevation: 3,
  },
  staffTop: { flexDirection: "row", alignItems: "center", gap: 12 },
  avatar: { width: 46, height: 46, borderRadius: 23 },
  avatarPlaceholder: {
    backgroundColor: "#f0f4f8",
    alignItems: "center",
    justifyContent: "center",
    borderWidth: 1,
    borderColor: "#e2e8f0",
  },
  staffName: { fontSize: 16.5, fontWeight: "800", color: "#0A2342" },
  staffMetaRow: { flexDirection: "row", alignItems: "center", gap: 4, marginTop: 2 },
  staffMeta: { fontSize: 12.5, color: "#64748b" },
  staffMetaDot: { fontSize: 12.5, color: "#cbd5e1" },
  ratePill: { paddingHorizontal: 12, paddingVertical: 7, borderRadius: 12 },
  rateValue: { fontSize: 16, fontWeight: "800", fontVariant: ["tabular-nums"] },

  progressTrack: {
    height: 7,
    backgroundColor: "#f1f5f9",
    borderRadius: 4,
    overflow: "hidden",
    marginTop: 14,
  },
  progressFill: { height: "100%", borderRadius: 4 },

  staffFooter: { marginTop: 10, gap: 5 },
  staffFooterText: { fontSize: 12.5, color: "#64748b", lineHeight: 18 },
  lastRow: { flexDirection: "row", alignItems: "center", gap: 5 },
  lastText: { fontSize: 12, color: "#64748b" },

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
  retryBtn: {
    marginTop: 18,
    backgroundColor: "#1e3a5f",
    paddingHorizontal: 22,
    paddingVertical: 11,
    borderRadius: 12,
  },
  retryText: { color: "white", fontWeight: "700", fontSize: 14 },
});
