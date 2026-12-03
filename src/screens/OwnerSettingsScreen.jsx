// =============================================================
// OwnerSettingsScreen – Tulajdonosi jogosultság-mátrix
//
// CSAK 'owner' szerepkörrel érhető el (a Profil → Cégvezérlés
// útvonalon keresztül). A tulajdonos itt kapcsolgatja a cég
// jogosultsági szabályait (company_settings).
//
// A gumiabroncs-határértékek MOSTANTÓL fejlesztői konfigurációból
// (constants/tireConfig.js) jönnek – itt már NEM szerkeszthetők.
//
// Védelem: a nem-owner felhasználót visszairányítjuk; az íráshoz a
// Supabase RLS is owner-jogot követel (company_settings_owner_write).
//
// Háttér: mély sötétkék/fekete (#0A2342); a panel fehér.
// =============================================================

import { MaterialCommunityIcons } from "@expo/vector-icons";
import { useCallback, useEffect, useState } from "react";
import {
  ActivityIndicator,
  ScrollView,
  StyleSheet,
  Switch,
  Text,
  TouchableOpacity,
  View,
} from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { getCompanySettings, updateCompanySettings } from "../api/companyAPI";
import { getProfile } from "../api/profileApi";
import { useTranslation } from "react-i18next";
import { useToast } from "../components/ToastProvider";
import {
  DEFAULT_COMPANY_SETTINGS, INSPECTION_INTERVAL_OPTIONS,
  SOON_KM_OPTIONS, URGENT_KM_OPTIONS,
} from "../lib/permissions";
import { formatNumber } from "../lib/format";
import { intervalDaysOf, reminderLeadDays } from "../lib/inspectionDue";
import { friendlyMessage } from "../lib/errorMessages";
import { log } from "../lib/logger";

const DARK = "#0A2342";

// A mátrix csak azt tartalmazza, ami cégenként ÉRTELMESEN eltérhet.
// Ami a szerepkör definíciójából következik (pl. "az admin teljes operatív
// jogú"), az nem kapcsolgatható – különben a szintek elmosódnának.
const MATRIX = [
  {
    key: "manager_can_edit_drivers",
    title: "owner.mgrEditDrivers",
    desc: "owner.mgrEditDriversDesc",
    icon: "account-edit",
  },
  {
    key: "drivers_can_view_warehouse",
    title: "owner.driversWarehouse",
    desc: "owner.driversWarehouseDesc",
    icon: "warehouse",
  },
];

// Jármű-statisztika láthatósága (owner/admin mindig látja – nem kapcsolható)
const STATS_ROWS = [
  { key: "stats_visible_to_managers", title: "stats.settings.managers", desc: "stats.settings.managersHint" },
  { key: "stats_visible_to_drivers", title: "stats.settings.drivers", desc: "stats.settings.driversHint" },
];

const OwnerSettingsScreen = ({ navigation }) => {
  const { t } = useTranslation();
  const toast = useToast();
  const [checking, setChecking] = useState(true);
  const [allowed, setAllowed] = useState(false);
  const [settings, setSettings] = useState(DEFAULT_COMPANY_SETTINGS);
  const [savingKey, setSavingKey] = useState(null);

  // --- OWNER-GATE + adatbetöltés ---
  const init = useCallback(async () => {
    try {
      const profile = await getProfile();
      if (!profile || profile.role !== "owner") {
        setAllowed(false);
        return;
      }
      setAllowed(true);
      setSettings(await getCompanySettings());
    } catch (err) {
      log.error("Owner init error", err);
      setAllowed(false);
    } finally {
      setChecking(false);
    }
  }, []);

  useEffect(() => {
    init();
  }, [init]);

  // Nem-owner → vissza
  useEffect(() => {
    if (!checking && !allowed) {
      navigation?.goBack?.();
    }
  }, [checking, allowed, navigation]);

  const handleToggle = async (key, value) => {
    const prev = settings;
    setSettings((s) => ({ ...s, [key]: value })); // optimista
    setSavingKey(key);
    try {
      const saved = await updateCompanySettings({ [key]: value });
      setSettings((s) => ({ ...s, ...saved }));
    } catch (err) {
      setSettings(prev); // visszaállítás hibára
      toast.error(friendlyMessage(err, "settings.update"));
    } finally {
      setSavingKey(null);
    }
  };

  if (checking) {
    return (
      <SafeAreaView style={[styles.container, styles.center]}>
        <ActivityIndicator size="large" color="#ffffff" />
      </SafeAreaView>
    );
  }

  if (!allowed) {
    return (
      <SafeAreaView style={[styles.container, styles.center]}>
        <MaterialCommunityIcons name="lock-outline" size={72} color="#ef4444" />
        <Text style={styles.deniedTitle}>{t("owner.denied")}</Text>
        <Text style={styles.deniedText}>{t("owner.deniedText")}</Text>
      </SafeAreaView>
    );
  }

  return (
    <SafeAreaView style={styles.container}>
      <View style={styles.header}>
        {/* Vissza gomb (FIX-09) – eddig csak oldalsó húzással lehetett kilépni */}
        <TouchableOpacity
          onPress={() => navigation?.goBack()}
          hitSlop={10}
          accessibilityRole="button"
          accessibilityLabel={t("common.back")}
        >
          <MaterialCommunityIcons name="chevron-left" size={32} color="white" />
        </TouchableOpacity>
        <View style={styles.crown}>
          <MaterialCommunityIcons name="crown" size={22} color="#0A2342" />
        </View>
        <View style={{ flex: 1 }}>
          <Text style={styles.headerTitle}>{t("owner.title")}</Text>
          <Text style={styles.headerSubtitle}>{t("owner.subtitle")}</Text>
        </View>
      </View>

      <ScrollView contentContainerStyle={styles.scroll} showsVerticalScrollIndicator={false}>
        <Text style={styles.sectionLabel}>{t("owner.matrix")}</Text>
        <View style={styles.panel}>
          {MATRIX.map((item, idx) => (
            <View
              key={item.key}
              style={[styles.matrixRow, idx < MATRIX.length - 1 && styles.matrixDivider]}
            >
              <View style={styles.matrixIcon}>
                <MaterialCommunityIcons name={item.icon} size={20} color="#0A2342" />
              </View>
              <View style={{ flex: 1 }}>
                <Text style={styles.matrixTitle}>{t(item.title)}</Text>
                <Text style={styles.matrixDesc}>{t(item.desc)}</Text>
              </View>
              {savingKey === item.key ? (
                <ActivityIndicator color="#0A2342" style={{ width: 51 }} />
              ) : (
                <Switch
                  value={!!settings[item.key]}
                  onValueChange={(v) => handleToggle(item.key, v)}
                  trackColor={{ false: "#cbd5e1", true: "#0A2342" }}
                  thumbColor="#ffffff"
                  ios_backgroundColor="#cbd5e1"
                />
              )}
            </View>
          ))}
        </View>

        {/* ── ÉRTESÍTÉSEK ──────────────────────────────────────
            A napi pg_cron job a kapcsolót és az ellenőrzési gyakoriságot
            olvassa ki cégenként (get_overdue_uploaders). */}
        <Text style={styles.sectionLabel}>{t("owner.notifications")}</Text>
        <View style={styles.panel}>
          <View style={[styles.matrixRow, styles.matrixDivider]}>
            <View style={styles.matrixIcon}>
              <MaterialCommunityIcons name="bell-alert-outline" size={20} color="#0A2342" />
            </View>
            <View style={{ flex: 1 }}>
              <Text style={styles.matrixTitle}>{t("owner.reminder")}</Text>
              <Text style={styles.matrixDesc}>{t("owner.reminderDesc")}</Text>
            </View>
            {savingKey === "upload_reminder_enabled" ? (
              <ActivityIndicator color="#0A2342" style={{ width: 51 }} />
            ) : (
              <Switch
                value={!!settings.upload_reminder_enabled}
                onValueChange={(v) => handleToggle("upload_reminder_enabled", v)}
                trackColor={{ false: "#cbd5e1", true: "#0A2342" }}
                thumbColor="#ffffff"
                ios_backgroundColor="#cbd5e1"
              />
            )}
          </View>

          <View style={[styles.matrixRow, !settings.upload_reminder_enabled && styles.rowDisabled]}>
            <View style={styles.matrixIcon}>
              <MaterialCommunityIcons name="calendar-clock" size={20} color="#0A2342" />
            </View>
            <View style={{ flex: 1 }}>
              <Text style={styles.matrixTitle}>{t("owner.whenTitle")}</Text>
              <Text style={styles.matrixDesc}>
                {t("owner.whenDesc", { lead: reminderLeadDays(intervalDaysOf(settings)), interval: intervalDaysOf(settings) })}
              </Text>
            </View>
          </View>
        </View>

        {/* ── JÁRMŰ-STATISZTIKA ───────────────────────────────
            Szerveroldali párja: can_view_vehicle_stats() – a get_vehicle_stats
            RPC ezeket a flageket olvassa. */}
        <Text style={styles.statsSection}>{t("stats.settings.section")}</Text>
        <View style={styles.statsCard}>
          {STATS_ROWS.map((row, idx) => (
            <View key={row.key} style={[styles.statsRow, idx > 0 && styles.statsDivider]}>
              <View style={{ flex: 1 }}>
                <Text style={styles.statsTitle}>{t(row.title)}</Text>
                <Text style={styles.statsDesc}>{t(row.desc)}</Text>
              </View>
              {savingKey === row.key ? (
                <ActivityIndicator color="#0A2342" style={{ width: 51 }} />
              ) : (
                <Switch
                  value={!!settings[row.key]}
                  onValueChange={(v) => handleToggle(row.key, v)}
                  trackColor={{ false: "#cbd5e1", true: "#0A2342" }}
                  thumbColor="#fff"
                  ios_backgroundColor="#cbd5e1"
                  accessibilityLabel={t(row.title)}
                />
              )}
            </View>
          ))}
        </View>
        <View style={styles.statsInfo}>
          <MaterialCommunityIcons name="shield-account" size={16} color="rgba(255,255,255,0.6)" />
          <Text style={styles.statsInfoText}>{t("stats.settings.alwaysVisible")}</Text>
        </View>

        {/* Ellenőrzési gyakoriság – "lejárt" ellenőrzés és a kimaradt
            ellenőrzések jelölése a statisztikában (A3) */}
        <View style={[styles.panel, { marginTop: 12 }]}>
          <View style={styles.matrixRow}>
            <View style={styles.matrixIcon}>
              <MaterialCommunityIcons name="calendar-check" size={20} color="#0A2342" />
            </View>
            <View style={{ flex: 1 }}>
              <Text style={styles.matrixTitle}>{t("stats.settings.interval")}</Text>
              <Text style={styles.matrixDesc}>{t("stats.settings.intervalHint")}</Text>
              <View style={[styles.chipRow, { flexWrap: "wrap" }]}>
                {INSPECTION_INTERVAL_OPTIONS.map((d) => {
                  const active = Number(settings.inspection_interval_days) === d;
                  return (
                    <TouchableOpacity
                      key={d}
                      style={[styles.chip, active && styles.chipActive]}
                      disabled={savingKey === "inspection_interval_days"}
                      onPress={() => handleToggle("inspection_interval_days", d)}
                      activeOpacity={0.8}
                      accessibilityRole="button"
                      accessibilityState={{ selected: active }}
                    >
                      <Text style={[styles.chipText, active && styles.chipTextActive]}>
                        {t("stats.settings.intervalDays", { n: d })}
                      </Text>
                    </TouchableOpacity>
                  );
                })}
                {savingKey === "inspection_interval_days" && (
                  <ActivityIndicator color="#0A2342" style={{ marginLeft: 4 }} />
                )}
              </View>
            </View>
          </View>
        </View>

        {/* Csere-előrejelzés km-határai (km-órás járműveknél).
            A „Hamarosan” határ mindig nagyobb a „Sürgős”-nél – a DB is
            ellenőrzi (company_settings_replacement_km_chk). */}
        <View style={[styles.panel, { marginTop: 12 }]}>
          <View style={styles.matrixRow}>
            <View style={styles.matrixIcon}>
              <MaterialCommunityIcons name="counter" size={20} color="#0A2342" />
            </View>
            <View style={{ flex: 1 }}>
              <Text style={styles.matrixTitle}>{t("stats.settings.kmTitle")}</Text>
              <Text style={styles.matrixDesc}>{t("stats.settings.kmHint")}</Text>
              {[
                ["replacement_urgent_km", "stats.settings.urgentKm", URGENT_KM_OPTIONS,
                  (km) => km < Number(settings.replacement_soon_km)],
                ["replacement_soon_km", "stats.settings.soonKm", SOON_KM_OPTIONS,
                  (km) => km > Number(settings.replacement_urgent_km)],
              ].map(([key, label, options, isValid]) => (
                <View key={key} style={{ marginTop: 10 }}>
                  <Text style={styles.matrixDesc}>{t(label)}</Text>
                  <View style={[styles.chipRow, { flexWrap: "wrap", marginTop: 6 }]}>
                    {options.map((km) => {
                      const active = Number(settings[key]) === km;
                      const disabled = savingKey === key || (!active && !isValid(km));
                      return (
                        <TouchableOpacity
                          key={km}
                          style={[styles.chip, active && styles.chipActive, disabled && !active && styles.rowDisabled]}
                          disabled={disabled}
                          onPress={() => handleToggle(key, km)}
                          activeOpacity={0.8}
                          accessibilityRole="button"
                          accessibilityState={{ selected: active, disabled }}
                        >
                          <Text style={[styles.chipText, active && styles.chipTextActive]}>
                            {t("stats.settings.kmValue", { km: formatNumber(km) })}
                          </Text>
                        </TouchableOpacity>
                      );
                    })}
                    {savingKey === key && <ActivityIndicator color="#0A2342" style={{ marginLeft: 4 }} />}
                  </View>
                </View>
              ))}
            </View>
          </View>
        </View>

        <View style={{ height: 24 }} />
      </ScrollView>
    </SafeAreaView>
  );
};

export default OwnerSettingsScreen;

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: DARK },
  center: { justifyContent: "center", alignItems: "center", padding: 30 },
  deniedTitle: { color: "white", fontSize: 22, fontWeight: "bold", marginTop: 18, textAlign: "center" },
  deniedText: { color: "#94a3b8", fontSize: 15, textAlign: "center", marginTop: 8, lineHeight: 21 },

  header: {
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    paddingHorizontal: 18,
    paddingTop: 12,
    paddingBottom: 16,
    borderBottomWidth: 1,
    borderBottomColor: "rgba(255,255,255,0.05)",
  },
  crown: {
    width: 44,
    height: 44,
    borderRadius: 12,
    backgroundColor: "#f5d061",
    alignItems: "center",
    justifyContent: "center",
  },
  headerTitle: { color: "white", fontSize: 21, fontWeight: "700", letterSpacing: 0.3 },
  headerSubtitle: { color: "#475569", fontSize: 11, textTransform: "uppercase", letterSpacing: 1.5, marginTop: 3 },

  scroll: { padding: 16 },
  sectionLabel: {
    color: "#94a3b8",
    fontSize: 12,
    fontWeight: "700",
    textTransform: "uppercase",
    letterSpacing: 1,
    marginTop: 10,
    marginBottom: 10,
    marginLeft: 4,
  },
  panel: {
    backgroundColor: "#ffffff",
    borderRadius: 18,
    paddingHorizontal: 16,
    shadowColor: "#000",
    shadowOffset: { width: 0, height: 6 },
    shadowOpacity: 0.15,
    shadowRadius: 8,
    elevation: 6,
  },
  matrixRow: { flexDirection: "row", alignItems: "center", gap: 12, paddingVertical: 16 },
  matrixDivider: { borderBottomWidth: 1, borderBottomColor: "#eef2f7" },
  matrixIcon: {
    width: 40,
    height: 40,
    borderRadius: 11,
    backgroundColor: "#f1f5f9",
    alignItems: "center",
    justifyContent: "center",
  },
  matrixTitle: { fontSize: 15, fontWeight: "700", color: "#0f172a" },
  matrixDesc: { fontSize: 12, color: "#64748b", marginTop: 2, lineHeight: 16 },

  // Kikapcsolt emlékeztetőnél a türelmi idő sora halványul (de látszik)
  rowDisabled: { opacity: 0.45 },

  // Jármű-statisztika szekció (a handoff pontos méreteivel)
  statsSection: {
    fontSize: 11, fontWeight: "600", letterSpacing: 1.5, textTransform: "uppercase",
    color: "rgba(255,255,255,0.6)", paddingTop: 4, paddingHorizontal: 4, paddingBottom: 8, marginTop: 16,
  },
  statsCard: {
    backgroundColor: "#fff", borderRadius: 20, paddingHorizontal: 16, paddingVertical: 4,
    shadowColor: "#000", shadowOffset: { width: 0, height: 2 }, shadowOpacity: 0.1, shadowRadius: 4, elevation: 3,
  },
  statsRow: { flexDirection: "row", alignItems: "center", gap: 16, paddingVertical: 14 },
  statsDivider: { borderTopWidth: 1, borderTopColor: "#e2e8f0" },
  statsTitle: { fontSize: 16, fontWeight: "600", color: "#0f172a" },
  statsDesc: { fontSize: 13, fontWeight: "400", color: "#64748b", lineHeight: 18, marginTop: 2 },
  statsInfo: { flexDirection: "row", alignItems: "center", gap: 6, paddingHorizontal: 4, marginTop: 10 },
  statsInfoText: { flex: 1, fontSize: 13, color: "rgba(255,255,255,0.6)" },
  chipRow: { flexDirection: "row", alignItems: "center", gap: 8, marginTop: 10 },
  chip: {
    paddingHorizontal: 14,
    paddingVertical: 7,
    borderRadius: 10,
    backgroundColor: "#f1f5f9",
    borderWidth: 1,
    borderColor: "#e2e8f0",
  },
  chipActive: { backgroundColor: "#0A2342", borderColor: "#0A2342" },
  chipText: { fontSize: 13, fontWeight: "700", color: "#64748b" },
  chipTextActive: { color: "#ffffff" },
});
