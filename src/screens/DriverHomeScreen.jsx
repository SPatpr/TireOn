// =============================================================
// DriverHomeScreen – exkluzív sofőr-kezdőlap (Driver Dashboard)
//
// Elrendezés a referencia-kép alapján:
//   • Fejléc: avatar + napszak szerinti köszöntés
//   • Jármű-kártya: a sofőrhöz rendelt jármű (tap → kerekek megtekintése)
//   • "Utolsó bejelentés" kártya (zöld akcent) – a sofőr utolsó ellenőrzése
//   • "Következő bejelentés esedékes" kártya (kék akcent) – élő visszaszámláló
//
// Stílus: a globális Master téma (Employees) – navy háttér (#0A2342),
// tiszta FEHÉR kártyák, sötét szöveg, radius 20, finom árnyék.
// A kép színkódolását (zöld=kész, kék=hátralévő) diszkrét bal oldali
// akcentcsíkként őrizzük meg, ikonnal együtt (nem csak szín).
// =============================================================

import { FontAwesome5, Ionicons, MaterialCommunityIcons } from "@expo/vector-icons";
import { useFocusEffect } from "@react-navigation/native";
import { useCallback, useEffect, useState } from "react";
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

import { useTranslation } from "react-i18next";
import { getDriverDashboard } from "../api/driverAPI";
import { getProfile } from "../api/profileApi";
import { ENUM_LABELS } from "../constans.js";
import { log } from "../lib/logger";

// Napi bejelentési ütem (a "következő bejelentés" viszonyítási alapja).
// Business-szabály – ha később konfigurálható lesz, innen jön az érték.
const REPORT_INTERVAL_MS = 24 * 60 * 60 * 1000;

const NAVY = "#0A2342";
const GREEN = "#16a34a";
const BLUE = "#2563eb";

// Járműtípus → ikon / magyar felirat (a projekt konvenciói szerint)
const typeIcon = (type) =>
  type === "car" ? "car" : (type ?? "").startsWith("trailer") ? "truck-trailer" : "truck";
const typeLabel = (type) => ENUM_LABELS.hu.vehicle_type?.[type] || type || "Jármű";

// Napszak → fordítási kulcs (a szöveget a t() adja a komponensben)
const greetingKey = () => {
  const h = new Date().getHours();
  if (h < 11) return "driverHome.greetingMorning";
  if (h < 18) return "driverHome.greetingDay";
  return "driverHome.greetingEvening";
};

const firstName = (fullName) => (fullName || "").trim().split(/\s+/)[0] || "";

// ── Két számjegyű padding az időhöz ──
const pad = (n) => String(n).padStart(2, "0");

const DriverHomeScreen = ({ navigation }) => {
  const { t } = useTranslation();
  const [profile, setProfile] = useState(null);
  const [vehicle, setVehicle] = useState(null);
  const [lastInspection, setLastInspection] = useState(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [now, setNow] = useState(() => Date.now());

  const load = useCallback(async (isRefresh = false) => {
    if (isRefresh) setRefreshing(true);
    else setLoading(true);
    try {
      const [prof, dash] = await Promise.all([getProfile(), getDriverDashboard()]);
      setProfile(prof);
      setVehicle(dash.vehicle);
      setLastInspection(dash.lastInspection);
    } catch (err) {
      log.error("DriverHome load error", err);
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, []);

  // Fókuszáláskor frissítünk (pl. bejelentés után visszatérve)
  useFocusEffect(
    useCallback(() => {
      load();
    }, [load])
  );

  // Élő visszaszámláló – másodpercenként frissülő "now"
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(t);
  }, []);

  // --- Bejelentés-idők számítása ---
  const lastTs = lastInspection?.measured_at ? new Date(lastInspection.measured_at).getTime() : null;
  const nextDue = lastTs ? lastTs + REPORT_INTERVAL_MS : now; // ha nincs → esedékes most
  const remaining = Math.max(0, nextDue - now);
  const overdue = !lastTs || remaining <= 0;

  const remH = Math.floor(remaining / 3_600_000);
  const remM = Math.floor((remaining % 3_600_000) / 60_000);
  const remS = Math.floor((remaining % 60_000) / 1000);

  const lastLabel = (() => {
    if (!lastTs) return null;
    const d = new Date(lastTs);
    const today = new Date();
    const sameDay = d.toDateString() === today.toDateString();
    const time = `${pad(d.getHours())}:${pad(d.getMinutes())}`;
    if (sameDay) return `Ma, ${time}-kor sikeresen bejelentve`;
    const dateStr = d.toLocaleDateString("hu-HU", { month: "long", day: "numeric" });
    return `${dateStr}, ${time}-kor bejelentve`;
  })();

  const openTires = () => {
    if (!vehicle) return;
    navigation?.navigate("Tires", {
      vehicleId: vehicle.id,
      plateNumber: vehicle.plate_number,
      vehicleType: vehicle.type,
      axleCount: vehicle.axle_count,
      twinWheels: vehicle.twin_wheels ?? false,
      axleConfig: vehicle.axle_config ?? null,
      model: [vehicle.brand, vehicle.model].filter(Boolean).join(" ") || null,
      readOnly: true, // sofőr: saját kamion kerekeinek megtekintése
    });
  };

  // Új mérés varázsló indítása a sofőr járművére
  const startInspection = () => {
    if (!vehicle) return;
    navigation?.navigate("NewInspection", {
      vehicleId: vehicle.id,
      plateNumber: vehicle.plate_number,
      vehicleType: vehicle.type,
      axleCount: vehicle.axle_count,
      twinWheels: vehicle.twin_wheels ?? false,
      axleConfig: vehicle.axle_config ?? null,
      model: [vehicle.brand, vehicle.model].filter(Boolean).join(" ") || null,
      currentKm: vehicle.current_km ?? null,
    });
  };

  const vehicleTitle = vehicle
    ? `${[vehicle.brand, vehicle.model].filter(Boolean).join(" ") || "Jármű"}${
        vehicle.plate_number ? ` (${vehicle.plate_number})` : ""
      }`
    : null;

  return (
    <SafeAreaView style={styles.container} edges={["top"]}>
      <ScrollView
        contentContainerStyle={styles.scroll}
        showsVerticalScrollIndicator={false}
        refreshControl={
          <RefreshControl refreshing={refreshing} onRefresh={() => load(true)} tintColor="#fff" />
        }
      >
        {/* ── FEJLÉC: avatar + köszöntés ── */}
        <View style={styles.header}>
          {profile?.avatar_url ? (
            <Image source={{ uri: profile.avatar_url }} style={styles.avatar} />
          ) : (
            <View style={[styles.avatar, styles.avatarPlaceholder]}>
              <FontAwesome5 name="user" size={22} color="#0A2342" />
            </View>
          )}
          <Text style={styles.greeting} numberOfLines={2}>
            {t("driverHome.greeting", {
              greeting: t(greetingKey()),
              name: firstName(profile?.full_name),
            })}
          </Text>
        </View>

        {/* ── JÁRMŰ KÁRTYA (tap → kerekek) ── */}
        <TouchableOpacity
          style={styles.vehicleCard}
          activeOpacity={vehicle ? 0.85 : 1}
          onPress={openTires}
          disabled={!vehicle}
        >
          {loading ? (
            <ActivityIndicator color={NAVY} style={{ paddingVertical: 24 }} />
          ) : vehicle ? (
            <>
              <View style={styles.vehicleIconBox}>
                <MaterialCommunityIcons name={typeIcon(vehicle.type)} size={38} color="#ffffff" />
              </View>
              <Text style={styles.vehicleTitle}>{vehicleTitle}</Text>
              <View style={styles.vehicleHintRow}>
                <MaterialCommunityIcons name="tire" size={15} color="#64748b" />
                <Text style={styles.vehicleHint}>{typeLabel(vehicle.type)} · {t("driverHome.viewWheels")}</Text>
                <Ionicons name="chevron-forward" size={15} color="#64748b" />
              </View>
            </>
          ) : (
            <View style={styles.vehicleEmpty}>
              <MaterialCommunityIcons name="truck-remove-outline" size={38} color="#94a3b8" />
              <Text style={styles.vehicleEmptyTitle}>{t("driverHome.noVehicleTitle")}</Text>
              <Text style={styles.vehicleEmptySub}>{t("driverHome.noVehicleSub")}</Text>
            </View>
          )}
        </TouchableOpacity>

        {/* ── ÚJ MÉRÉS INDÍTÁSA (kiemelt fő CTA) ── */}
        <TouchableOpacity
          style={[styles.startBtn, !vehicle && styles.startBtnDisabled]}
          activeOpacity={0.85}
          onPress={startInspection}
          disabled={!vehicle}
        >
          <MaterialCommunityIcons name="clipboard-list-outline" size={22} color="#fff" />
          <Text style={styles.startBtnText}>{t("driverHome.startInspection")}</Text>
          <MaterialCommunityIcons name="arrow-right" size={20} color="#39e6ff" />
        </TouchableOpacity>

        {/* ── UTOLSÓ BEJELENTÉS (zöld akcent) ── */}
        <View style={[styles.reportCard, { borderLeftColor: overdue ? "#cbd5e1" : GREEN }]}>
          <Text style={styles.reportLabel}>UTOLSÓ BEJELENTÉS</Text>
          <View style={styles.reportRow}>
            <View style={[styles.reportIcon, { backgroundColor: overdue ? "#f1f5f9" : "rgba(22,163,74,0.10)" }]}>
              <MaterialCommunityIcons
                name={lastTs ? "check-bold" : "clock-alert-outline"}
                size={22}
                color={overdue ? "#94a3b8" : GREEN}
              />
            </View>
            <Text style={styles.reportText}>
              {lastLabel ?? "Még nincs rögzített bejelentés"}
            </Text>
          </View>
        </View>

        {/* ── KÖVETKEZŐ BEJELENTÉS ESEDÉKES (kék akcent) ── */}
        <View style={[styles.reportCard, { borderLeftColor: overdue ? "#f59e0b" : BLUE }]}>
          <Text style={styles.reportLabel}>KÖVETKEZŐ BEJELENTÉS ESEDÉKES</Text>

          {overdue ? (
            <>
              <Text style={[styles.countdown, { color: "#b45309" }]}>Esedékes most</Text>
              <TouchableOpacity style={styles.reportNowBtn} onPress={openTires} disabled={!vehicle} activeOpacity={0.85}>
                <MaterialCommunityIcons name="clipboard-check-outline" size={18} color="#fff" />
                <Text style={styles.reportNowText}>Bejelentés indítása</Text>
              </TouchableOpacity>
            </>
          ) : (
            <>
              <Text style={styles.countdown}>
                {pad(remH)}:{pad(remM)}:{pad(remS)}
              </Text>
              <View style={styles.reportRow}>
                <MaterialCommunityIcons name="timer-outline" size={16} color="#64748b" />
                <Text style={styles.countdownSub}>
                  {remH > 0 ? `${remH} óra ` : ""}{remM} perc múlva
                </Text>
              </View>
            </>
          )}
        </View>
      </ScrollView>
    </SafeAreaView>
  );
};

export default DriverHomeScreen;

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

  // Fejléc
  header: { flexDirection: "row", alignItems: "center", gap: 14, marginBottom: 22, marginTop: 4 },
  avatar: { width: 52, height: 52, borderRadius: 26 },
  avatarPlaceholder: {
    backgroundColor: "#f0f4f8",
    alignItems: "center",
    justifyContent: "center",
    borderWidth: 1,
    borderColor: "#e2e8f0",
  },
  greeting: { flex: 1, color: "#ffffff", fontSize: 22, fontWeight: "800", letterSpacing: 0.2 },

  // Jármű kártya
  vehicleCard: {
    backgroundColor: "#ffffff",
    borderRadius: 20,
    padding: 20,
    marginBottom: 16,
    alignItems: "center",
    ...CARD_SHADOW,
  },
  vehicleIconBox: {
    width: 72,
    height: 72,
    borderRadius: 18,
    backgroundColor: NAVY,
    alignItems: "center",
    justifyContent: "center",
    marginBottom: 14,
  },
  vehicleTitle: { fontSize: 19, fontWeight: "800", color: NAVY, letterSpacing: 0.3, textAlign: "center" },
  vehicleHintRow: { flexDirection: "row", alignItems: "center", gap: 5, marginTop: 8 },
  vehicleHint: { fontSize: 13, color: "#64748b", fontWeight: "600" },
  // Új mérés – kiemelt fő CTA (sötét felületen a FAB-tónus, hogy kiemelkedjen)
  startBtn: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 10,
    backgroundColor: "#1e3a5f",
    height: 56,
    borderRadius: 16,
    marginBottom: 16,
    borderWidth: 1,
    borderColor: "rgba(57,230,255,0.35)",
    shadowColor: "#000",
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.3,
    shadowRadius: 6,
    elevation: 5,
  },
  startBtnDisabled: { opacity: 0.5 },
  startBtnText: { color: "#fff", fontSize: 16.5, fontWeight: "800", letterSpacing: 0.3 },
  vehicleEmpty: { alignItems: "center", paddingVertical: 6, gap: 4 },
  vehicleEmptyTitle: { fontSize: 16, fontWeight: "700", color: NAVY, marginTop: 8 },
  vehicleEmptySub: { fontSize: 13, color: "#94a3b8", textAlign: "center" },

  // Bejelentés-kártyák (fehér, bal oldali akcentcsík)
  reportCard: {
    backgroundColor: "#ffffff",
    borderRadius: 20,
    padding: 18,
    marginBottom: 16,
    borderLeftWidth: 5,
    ...CARD_SHADOW,
  },
  reportLabel: {
    fontSize: 12,
    fontWeight: "800",
    color: "#64748b",
    textTransform: "uppercase",
    letterSpacing: 1,
    marginBottom: 12,
  },
  reportRow: { flexDirection: "row", alignItems: "center", gap: 10 },
  reportIcon: {
    width: 40,
    height: 40,
    borderRadius: 12,
    alignItems: "center",
    justifyContent: "center",
  },
  reportText: { flex: 1, fontSize: 15, fontWeight: "700", color: "#0f172a", lineHeight: 21 },

  // Visszaszámláló
  countdown: {
    fontSize: 46,
    fontWeight: "800",
    color: NAVY,
    letterSpacing: 1,
    fontVariant: ["tabular-nums"],
    marginBottom: 6,
  },
  countdownSub: { fontSize: 14, color: "#64748b", fontWeight: "600" },
  reportNowBtn: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 8,
    backgroundColor: "#1e3a5f",
    height: 48,
    borderRadius: 15,
    marginTop: 12,
  },
  reportNowText: { color: "#fff", fontSize: 15, fontWeight: "700" },
});
