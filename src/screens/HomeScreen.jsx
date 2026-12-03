// =============================================================
// HomeScreen – Vezetői vezérlőpult (Admin / Manager / Owner Dashboard)
//
// A botNav a nem-sofőr (admin/manager/owner) szerepköröknek EZT tölti be
// a "Főoldal" fülre; a sofőrök a DriverHomeScreen-t kapják.
//
// Elrendezés a referencia-kép alapján:
//   • Fejléc: "Vezérlőpult"
//   • 2 KPI kártya: Aktív járművek / Aktív sofőrök (X / Y)
//   • "Legutóbbi riasztások": kritikus nyomás/profil, sérülés, szerviz
//   • "Mai összesítő": ellenőrzések, felszerelt gumik, raktárkészlet
//   • Gyorsműveletek: Flotta / Raktár / Személyzet / Cégvezérlés
//
// Stílus: globális Master téma (Employees) – navy háttér (#0A2342),
// TISZTA FEHÉR kártyák, sötét szöveg, radius 20, finom árnyék.
// Minden adat a getManagerDashboard-ból, company_id-re szűrve (nincs hardcode).
// =============================================================

import { MaterialCommunityIcons } from "@expo/vector-icons";
import { useFocusEffect } from "@react-navigation/native";
import { useCallback, useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import {
  Animated,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { getManagerDashboard } from "../api/companyAPI";
import { friendlyMessage } from "../lib/errorMessages";
import { FONT_SCALE_MAX } from "../lib/fontScale";

// A szerver magyar riasztás-címeit i18n-kulcsra képezzük (az API változatlan)
const ALERT_TITLE_KEYS = {
  "Alacsony nyomás": "alerts.lowPressure",
  "Kritikus profilmélység": "alerts.criticalTread",
  "Sérült abroncs": "alerts.damaged",
  "Szervizben": "alerts.maintenance",
  "Kritikus profil és nyomás": "alerts.criticalBoth",
};

// Ennyi riasztás látszik alapból; a többi az „Összes mutatása” gombbal (FIX-26)
const ALERTS_VISIBLE = 6;

const NAVY = "#0A2342";
const RED = "#ef4444";
const AMBER = "#d97706";
const GREEN = "#16a34a";

// ── Pulzáló skeleton a betöltéshez ──
const Skeleton = ({ width, height = 20, radius = 6, style }) => {
  const pulse = useRef(new Animated.Value(0.4)).current;
  useEffect(() => {
    const loop = Animated.loop(
      Animated.sequence([
        Animated.timing(pulse, { toValue: 0.9, duration: 650, useNativeDriver: true }),
        Animated.timing(pulse, { toValue: 0.4, duration: 650, useNativeDriver: true }),
      ])
    );
    loop.start();
    return () => loop.stop();
  }, [pulse]);
  return (
    <Animated.View
      style={[{ width, height, borderRadius: radius, backgroundColor: "#dbe4ee", opacity: pulse }, style]}
    />
  );
};

// ── KPI kártya (Aktív járművek / sofőrök) ──
const KpiCard = ({ icon, label, active, total, sub, loading, onPress }) => (
  <TouchableOpacity style={styles.kpiCard} activeOpacity={0.85} onPress={onPress}>
    <View style={styles.kpiTop}>
      <MaterialCommunityIcons name={icon} size={18} color={NAVY} />
      <Text maxFontSizeMultiplier={FONT_SCALE_MAX} style={styles.kpiLabel} numberOfLines={1}>{label}</Text>
    </View>
    {loading ? (
      <Skeleton width={80} height={30} style={{ marginVertical: 4 }} />
    ) : (
      <Text maxFontSizeMultiplier={FONT_SCALE_MAX} style={styles.kpiValue}>
        {active} <Text maxFontSizeMultiplier={FONT_SCALE_MAX} style={styles.kpiValueMuted}>/ {total}</Text>
      </Text>
    )}
    <Text maxFontSizeMultiplier={FONT_SCALE_MAX} style={styles.kpiSub}>{sub}</Text>
  </TouchableOpacity>
);

const HomeScreen = ({ navigation }) => {
  const { t } = useTranslation();
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState(null);
  const [showAllAlerts, setShowAllAlerts] = useState(false);

  const load = useCallback(async (isRefresh = false) => {
    if (isRefresh) setRefreshing(true);
    else setLoading(true);
    setError(null);
    try {
      const d = await getManagerDashboard();
      setData(d);
    } catch (err) {
      setError(friendlyMessage(err, "dashboard.load"));
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, []);

  useFocusEffect(
    useCallback(() => {
      let active = true;
      (async () => {
        try {
          const d = await getManagerDashboard();
          if (active) { setData(d); setError(null); }
        } catch (err) {
          if (active) setError(friendlyMessage(err, "dashboard.load"));
        } finally {
          if (active) setLoading(false);
        }
      })();
      return () => { active = false; };
    }, [])
  );

  const allAlerts = data?.alerts ?? [];
  const alerts = showAllAlerts ? allAlerts : allAlerts.slice(0, ALERTS_VISIBLE);
  const hiddenAlerts = allAlerts.length - ALERTS_VISIBLE;

  // Riasztásra koppintás → az érintett jármű kerekei / a flotta
  const onAlertPress = (a) => {
    if (a.kind === "tire") {
      navigation?.navigate("Tires", {
        vehicleId: a.vehicleId,
        plateNumber: a.plate,
        vehicleType: a.vehicleType,
        axleCount: a.axleCount,
        twinWheels: a.twinWheels ?? false,
        axleConfig: a.axleConfig ?? null,
        model: a.plate,
        // FIX-24: a riasztott kerék lapja nyíljon meg, kiemelve a rajzon
        focusPosition: a.position ?? null,
      });
    } else {
      navigation?.navigate("VehiclesManage", { fromAdmin: true });
    }
  };

  const QUICK_ACTIONS = [
    { key: "fleet", icon: "truck", label: t("managerHome.qaFleet"), onPress: () => navigation?.navigate("VehiclesManage", { fromAdmin: true }) },
    { key: "warehouse", icon: "warehouse", label: t("managerHome.qaWarehouse"), onPress: () => navigation?.navigate("TireWarehouse", { companyId: data?.companyId }) },
    { key: "people", icon: "account-group", label: t("managerHome.qaStaff"), onPress: () => navigation?.navigate("PeopleManage", { roleScope: "driver" }) },
    { key: "admin", icon: "shield-account", label: t("managerHome.qaAdmin"), onPress: () => navigation?.navigate("AdminDashboard") },
  ];

  return (
    <SafeAreaView style={styles.container} edges={["top"]}>
      <ScrollView
        contentContainerStyle={styles.scroll}
        showsVerticalScrollIndicator={false}
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={() => load(true)} tintColor="#fff" />}
      >
        {/* FEJLÉC */}
        <Text maxFontSizeMultiplier={FONT_SCALE_MAX} style={styles.headerTitle}>{t("managerHome.title")}</Text>

        {error && (
          <TouchableOpacity style={styles.errorBox} onPress={() => load()} activeOpacity={0.8}>
            <MaterialCommunityIcons name="refresh" size={18} color={RED} />
            <Text maxFontSizeMultiplier={FONT_SCALE_MAX} style={styles.errorText}>{error} · {t("managerHome.refreshHint")}</Text>
          </TouchableOpacity>
        )}

        {/* KPI KÁRTYÁK */}
        <View style={styles.kpiRow}>
          <KpiCard
            icon="truck"
            label={t("managerHome.kpiVehicles")}
            active={data?.vehicles.active ?? 0}
            total={data?.vehicles.total ?? 0}
            sub={t("managerHome.kpiVehiclesSub")}
            loading={loading}
            onPress={() => navigation?.navigate("VehiclesManage", { fromAdmin: true })}
          />
          <KpiCard
            icon="account-hard-hat"
            label={t("managerHome.kpiDrivers")}
            active={data?.drivers.active ?? 0}
            total={data?.drivers.total ?? 0}
            sub={t("managerHome.kpiDriversSub")}
            loading={loading}
            onPress={() => navigation?.navigate("PeopleManage", { roleScope: "driver" })}
          />
        </View>

        {/* LEGUTÓBBI RIASZTÁSOK */}
        <View style={styles.card}>
          <Text maxFontSizeMultiplier={FONT_SCALE_MAX} style={styles.cardTitle}>{t("managerHome.alertsTitle")}</Text>

          {loading ? (
            <View style={{ gap: 12, paddingTop: 4 }}>
              <Skeleton width="90%" height={16} />
              <Skeleton width="75%" height={16} />
              <Skeleton width="82%" height={16} />
            </View>
          ) : alerts.length === 0 ? (
            <View style={styles.okRow}>
              <MaterialCommunityIcons name="check-circle" size={22} color={GREEN} />
              <Text maxFontSizeMultiplier={FONT_SCALE_MAX} style={styles.okText}>{t("managerHome.allClear")}</Text>
            </View>
          ) : (
            alerts.map((a, i) => (
              <TouchableOpacity
                key={a.id}
                style={[styles.alertRow, i > 0 && styles.alertDivider]}
                activeOpacity={0.7}
                onPress={() => onAlertPress(a)}
              >
                <MaterialCommunityIcons
                  name={a.severity === "warning" ? "wrench" : "alert"}
                  size={22}
                  color={a.severity === "warning" ? AMBER : RED}
                />
                <Text maxFontSizeMultiplier={FONT_SCALE_MAX} style={styles.alertText}>
                  {t(ALERT_TITLE_KEYS[a.title], a.title)}{" "}
                  <Text maxFontSizeMultiplier={FONT_SCALE_MAX} style={styles.alertPlate}>
                    – {a.plate}
                    {a.positionLabel ? ` · ${a.positionLabel}` : ""}
                  </Text>
                </Text>
                <MaterialCommunityIcons name="chevron-right" size={20} color="#cbd5e1" />
              </TouchableOpacity>
            ))
          )}
          {!loading && hiddenAlerts > 0 && (
            <TouchableOpacity
              style={styles.moreBtn}
              onPress={() => setShowAllAlerts((v) => !v)}
              activeOpacity={0.7}
              accessibilityRole="button"
            >
              <Text maxFontSizeMultiplier={FONT_SCALE_MAX} style={styles.moreText}>
                {showAllAlerts
                  ? t("managerHome.alertsLess")
                  : t("managerHome.alertsAll", { n: allAlerts.length })}
              </Text>
              <MaterialCommunityIcons
                name={showAllAlerts ? "chevron-up" : "chevron-down"}
                size={18}
                color={NAVY}
              />
            </TouchableOpacity>
          )}
        </View>

        {/* MAI ÖSSZESÍTŐ */}
        <View style={styles.card}>
          <Text maxFontSizeMultiplier={FONT_SCALE_MAX} style={styles.cardTitle}>{t("managerHome.todayTitle")}</Text>
          <OpRow label={t("managerHome.todayInspections")} value={data?.inspectionsToday} loading={loading} />
          <OpRow label={t("managerHome.mountedTires")} value={data?.tires.mounted} loading={loading} divider />
          <OpRow label={t("managerHome.warehouseStock")} value={data ? `${data.tires.stock} ${t("common.pcs")}` : null} loading={loading} divider />
        </View>

        {/* GYORSMŰVELETEK */}
        <View style={styles.quickRow}>
          {QUICK_ACTIONS.map((q) => (
            <TouchableOpacity key={q.key} style={styles.quickTile} activeOpacity={0.85} onPress={q.onPress}>
              <View style={styles.quickIcon}>
                <MaterialCommunityIcons name={q.icon} size={22} color={NAVY} />
              </View>
              <Text maxFontSizeMultiplier={FONT_SCALE_MAX} style={styles.quickLabel}>{q.label}</Text>
            </TouchableOpacity>
          ))}
        </View>
      </ScrollView>
    </SafeAreaView>
  );
};

// ── Kulcs–érték sor a "Mai összesítő"-ben ──
const OpRow = ({ label, value, loading, divider }) => (
  <View style={[styles.opRow, divider && styles.opDivider]}>
    <Text maxFontSizeMultiplier={FONT_SCALE_MAX} style={styles.opLabel}>{label}</Text>
    {loading ? (
      <Skeleton width={40} height={16} />
    ) : (
      <Text maxFontSizeMultiplier={FONT_SCALE_MAX} style={styles.opValue}>{value ?? 0}</Text>
    )}
  </View>
);

export default HomeScreen;

const CARD_SHADOW = {
  shadowColor: "#000",
  shadowOffset: { width: 0, height: 2 },
  shadowOpacity: 0.1,
  shadowRadius: 4,
  elevation: 3,
};

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: NAVY },
  scroll: { padding: 20, paddingBottom: 40 },
  headerTitle: {
    color: "#ffffff",
    fontSize: 24,
    fontWeight: "800",
    textAlign: "center",
    marginBottom: 20,
    marginTop: 4,
    letterSpacing: 0.3,
  },

  errorBox: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    padding: 14,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: "rgba(239,68,68,0.4)",
    backgroundColor: "rgba(239,68,68,0.08)",
    marginBottom: 16,
  },
  errorText: { color: RED, fontSize: 12.5, fontWeight: "600", flex: 1 },

  // KPI
  kpiRow: { flexDirection: "row", gap: 14, marginBottom: 16 },
  kpiCard: {
    flex: 1,
    backgroundColor: "#ffffff",
    borderRadius: 20,
    padding: 16,
    ...CARD_SHADOW,
  },
  kpiTop: { flexDirection: "row", alignItems: "center", gap: 6, marginBottom: 8 },
  kpiLabel: { flex: 1, fontSize: 13.5, fontWeight: "800", color: NAVY },
  kpiValue: { fontSize: 30, fontWeight: "800", color: NAVY, fontVariant: ["tabular-nums"], letterSpacing: -0.5 },
  kpiValueMuted: { fontSize: 20, fontWeight: "700", color: "#94a3b8" },
  kpiSub: { fontSize: 12.5, color: "#94a3b8", marginTop: 2 },

  // Fehér kártyák (riasztások / összesítő)
  card: {
    backgroundColor: "#ffffff",
    borderRadius: 20,
    padding: 18,
    marginBottom: 16,
    ...CARD_SHADOW,
  },
  cardTitle: { fontSize: 18, fontWeight: "800", color: NAVY, marginBottom: 12 },

  alertRow: { flexDirection: "row", alignItems: "center", gap: 12, paddingVertical: 11 },
  alertDivider: { borderTopWidth: 1, borderTopColor: "#f1f5f9" },
  alertText: { flex: 1, fontSize: 15, color: "#0f172a", fontWeight: "600" },
  alertPlate: { color: "#64748b", fontWeight: "700" },
  moreBtn: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 4,
    paddingTop: 12,
    marginTop: 4,
    borderTopWidth: 1,
    borderTopColor: "#f1f5f9",
    minHeight: 44,
  },
  moreText: { color: "#0A2342", fontWeight: "700", fontSize: 14 },
  okRow: { flexDirection: "row", alignItems: "center", gap: 10, paddingVertical: 8 },
  okText: { fontSize: 14.5, color: "#334155", fontWeight: "600" },

  // Mai összesítő
  opRow: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", paddingVertical: 12 },
  opDivider: { borderTopWidth: 1, borderTopColor: "#f1f5f9" },
  opLabel: { fontSize: 15, color: "#475569", fontWeight: "600" },
  opValue: { fontSize: 16, color: NAVY, fontWeight: "800", fontVariant: ["tabular-nums"] },

  // Gyorsműveletek
  quickRow: { flexDirection: "row", gap: 10 },
  quickTile: {
    flex: 1,
    backgroundColor: "#ffffff",
    borderRadius: 16,
    paddingVertical: 14,
    alignItems: "center",
    gap: 7,
    ...CARD_SHADOW,
  },
  quickIcon: {
    width: 42,
    height: 42,
    borderRadius: 12,
    backgroundColor: "#f1f5f9",
    alignItems: "center",
    justifyContent: "center",
  },
  quickLabel: { fontSize: 11.5, color: NAVY, fontWeight: "700", textAlign: "center" },
});
