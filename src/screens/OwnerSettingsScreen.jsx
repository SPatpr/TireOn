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
  Alert,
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
import { DEFAULT_COMPANY_SETTINGS, REMINDER_DAY_OPTIONS } from "../lib/permissions";
import { friendlyMessage } from "../lib/errorMessages";
import { log } from "../lib/logger";

const DARK = "#0A2342";

// A mátrix csak azt tartalmazza, ami cégenként ÉRTELMESEN eltérhet.
// Ami a szerepkör definíciójából következik (pl. "az admin teljes operatív
// jogú"), az nem kapcsolgatható – különben a szintek elmosódnának.
const MATRIX = [
  {
    key: "manager_can_edit_drivers",
    title: "Menedzser szerkesztheti a sofőröket",
    desc: "A menedzser módosíthatja a sofőrök adatait és beosztását.",
    icon: "account-edit",
  },
  {
    key: "drivers_can_view_warehouse",
    title: "Sofőrök láthatják a raktárt",
    desc: "A sofőrök megtekinthetik a gumiabroncs-raktár készletét.",
    icon: "warehouse",
  },
];

const OwnerSettingsScreen = ({ navigation }) => {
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
      Alert.alert("Hiba", friendlyMessage(err, "settings.update"));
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
        <Text style={styles.deniedTitle}>Hozzáférés megtagadva</Text>
        <Text style={styles.deniedText}>Ez a felület kizárólag a tulajdonos számára érhető el.</Text>
      </SafeAreaView>
    );
  }

  return (
    <SafeAreaView style={styles.container}>
      <View style={styles.header}>
        <View style={styles.crown}>
          <MaterialCommunityIcons name="crown" size={22} color="#0A2342" />
        </View>
        <View style={{ flex: 1 }}>
          <Text style={styles.headerTitle}>Jogosultságok</Text>
          <Text style={styles.headerSubtitle}>Tulajdonosi beállítások</Text>
        </View>
      </View>

      <ScrollView contentContainerStyle={styles.scroll} showsVerticalScrollIndicator={false}>
        <Text style={styles.sectionLabel}>Jogosultság-mátrix</Text>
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
                <Text style={styles.matrixTitle}>{item.title}</Text>
                <Text style={styles.matrixDesc}>{item.desc}</Text>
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
            A napi pg_cron job ezt a két beállítást olvassa ki
            cégenként (get_overdue_uploaders). */}
        <Text style={styles.sectionLabel}>Értesítések</Text>
        <View style={styles.panel}>
          <View style={[styles.matrixRow, styles.matrixDivider]}>
            <View style={styles.matrixIcon}>
              <MaterialCommunityIcons name="bell-alert-outline" size={20} color="#0A2342" />
            </View>
            <View style={{ flex: 1 }}>
              <Text style={styles.matrixTitle}>Emlékeztető az elmaradt feltöltésről</Text>
              <Text style={styles.matrixDesc}>
                A sofőr push értesítést kap, ha a türelmi időn belül nem rögzített mérést.
              </Text>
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
              <Text style={styles.matrixTitle}>Türelmi idő</Text>
              <Text style={styles.matrixDesc}>
                Ennyi nap kihagyás után megy ki az emlékeztető.
              </Text>

              <View style={styles.chipRow}>
                {REMINDER_DAY_OPTIONS.map((d) => {
                  const active = Number(settings.upload_reminder_days) === d;
                  return (
                    <TouchableOpacity
                      key={d}
                      style={[styles.chip, active && styles.chipActive]}
                      disabled={
                        !settings.upload_reminder_enabled || savingKey === "upload_reminder_days"
                      }
                      onPress={() => handleToggle("upload_reminder_days", d)}
                      activeOpacity={0.8}
                    >
                      <Text style={[styles.chipText, active && styles.chipTextActive]}>
                        {d} nap
                      </Text>
                    </TouchableOpacity>
                  );
                })}
                {savingKey === "upload_reminder_days" && (
                  <ActivityIndicator color="#0A2342" style={{ marginLeft: 4 }} />
                )}
              </View>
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
