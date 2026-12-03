// =============================================================
// DriverHomeScreen – exkluzív sofőr-kezdőlap (Driver Dashboard)
//
// Elrendezés a referencia-kép alapján:
//   • Fejléc: avatar + napszak szerinti köszöntés
//   • Egy járműnél jármű-kártya (tap → kerekek megtekintése); több járműnél
//     "Járműveim": a sofőr max. 3 leggyakrabban mért járműve kompakt sorokban
//     (tap → kerekek; lásd topVehicles). Statisztika gomb itt nincs (user döntése 2026-11-28)
//   • "Utolsó bejelentés" kártya (zöld akcent) – több járműnél a legutóbbi
//     bejelentés bármelyik járművén, rendszámmal
//   • Egy járműnél "Következő bejelentés esedékes" (hány nap van hátra);
//     több járműnél "Legsürgősebb bejelentések": max. 3 jármű napokban
//   (user döntése 2026-11-28: a több járműves főoldal az egy járműves mintáját követi)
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
import { getCompanySettings } from "../api/companyAPI";
import { getDriverDashboard } from "../api/driverAPI";
import { getProfile } from "../api/profileApi";
import { enumLabel } from "../constans.js";
import { t as i18nT } from "i18next";
import {
  inspectionParams,
  latestMeasured,
  mostUrgent,
  topVehicles,
  modelName,
  vehicleIcon,
  vehicleParams,
} from "../lib/driverVehicles";
import { formatDate, formatMonthDay, formatTime, toDate } from "../lib/format";
import { dueTextKey, intervalDaysOf, nextInspection } from "../lib/inspectionDue";
import { log } from "../lib/logger";
import { canViewVehicleStats } from "../lib/permissions";
import { FONT_SCALE_MAX } from "../lib/fontScale";

const NAVY = "#0A2342";
const GREEN = "#16a34a";
const BLUE = "#2563eb";

// Járműtípus → magyar felirat (a projekt konvenciói szerint)
// Jármű-állapot (FIX-27): a sofőr lássa, ha a járműve szervizben / üzemen kívül van.
// A színek a Flotta-lista (TruckListItem) pöttyeivel egyeznek.
const VEHICLE_STATUS_COLOR = { active: "#16a34a", maintenance: "#d97706", inactive: "#64748b" };
const StatusLabel = ({ status, style }) => {
  const { i18n } = useTranslation();
  return status ? (
    <View style={[styles.statusRow, style]}>
      <View style={[styles.statusDot, { backgroundColor: VEHICLE_STATUS_COLOR[status] ?? "#64748b" }]} />
      <Text maxFontSizeMultiplier={FONT_SCALE_MAX} style={[styles.statusText, { color: VEHICLE_STATUS_COLOR[status] ?? "#64748b" }]}>
        {enumLabel("vehicle_status", status, i18n?.language)}
      </Text>
    </View>
  ) : null;
};

const typeLabel = (type, lng) => (type ? enumLabel("vehicle_type", type, lng) : i18nT("driverHome.vehicle"));

// Napszak → fordítási kulcs (a szöveget a t() adja a komponensben)
const greetingKey = () => {
  const h = new Date().getHours();
  if (h < 11) return "driverHome.greetingMorning";
  if (h < 18) return "driverHome.greetingDay";
  return "driverHome.greetingEvening";
};

const firstName = (fullName) => (fullName || "").trim().split(/\s+/)[0] || "";

// Sürgősség színei (mint a mérés-választóban: zöld = rendben, sárga = hamarosan, piros = lejárt)
const DUE_TEXT = { ok: "#15803d", soon: "#b45309", due: "#b45309", overdue: "#b91c1c", never: "#b45309" };
const DUE_ACCENT = { ok: BLUE, soon: "#f59e0b", due: "#f59e0b", overdue: "#dc2626", never: "#f59e0b" };
const urgentColor = (v, intervalDays, now) =>
  v ? DUE_ACCENT[nextInspection({ lastAt: v.lastMeasuredAt, intervalDays, now }).status] : "#cbd5e1";

// ── Két számjegyű padding az időhöz ──

const DriverHomeScreen = ({ navigation }) => {
  // lng: a hook nyelve – az enumLabel ezt kapja, így nyelvváltáskor biztosan friss (FIX-67)
  const { t, i18n } = useTranslation();
  const lng = i18n?.language;
  const [profile, setProfile] = useState(null);
  const [settings, setSettings] = useState(null); // cég-flagek (statisztika láthatósága)
  const [vehicles, setVehicles] = useState([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [now, setNow] = useState(() => Date.now());

  const load = useCallback(async (isRefresh = false) => {
    if (isRefresh) setRefreshing(true);
    else setLoading(true);
    try {
      // A profil hibája (pl. nincs net) ne akadályozza a jármű megjelenését
      const [prof, dash] = await Promise.all([
        getProfile().catch((err) => {
          log.warn("DriverHome: profil nem töltött be", err);
          return null;
        }),
        getDriverDashboard(),
      ]);
      if (prof) {
        setProfile(prof);
        // A határidő a cég beállításából jön → megvárjuk (ne villanjon alapérték)
        const companySettings = await getCompanySettings(prof.company_id ?? null).catch(() => null);
        if (companySettings) setSettings(companySettings);
      }
      // Helyi másolat: nincs benne km és mérési idő → a már betöltött adat marad
      setVehicles((prev) => (dash.offline && prev.length ? prev : dash.vehicles));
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

  // A határidő napokban változik → elég percenként frissíteni
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 60_000);
    return () => clearInterval(t);
  }, []);

  // A kártyán a fő jármű; több járműnél a legutóbbi bejelentés és a
  // legsürgősebb járművek külön kártyán
  const multiple = vehicles.length > 1;
  const vehicle = multiple ? null : (vehicles[0] ?? null);
  const myVehicles = multiple ? topVehicles(vehicles) : [];
  const lastSource = multiple ? latestMeasured(vehicles) : vehicle;
  const urgent = multiple ? mostUrgent(vehicles) : [];
  // Offline másolatban nincs mérési idő → a bejelentés-kártyák elmaradnak
  const knowsDates = vehicles[0]?.lastMeasuredAt !== undefined;
  const canStats = !!settings && canViewVehicleStats(profile?.role, settings);

  // --- Bejelentés-idők: a cég által elvárt ellenőrzési gyakoriságból ---
  // (a jármű utolsó mérése számít, bárki végezte)
  const lastDate = toDate(lastSource?.lastMeasuredAt);
  const lastTs = lastDate ? lastDate.getTime() : null;
  const intervalDays = intervalDaysOf(settings);
  const due = nextInspection({ lastAt: lastDate, intervalDays, now });
  // Több járműnél a zöld/szürke jelzés csak azt mutatja, volt-e már bejelentés
  const overdue = multiple ? !lastTs : ["never", "due", "overdue"].includes(due.status);
  const dueColor = overdue || due.status === "soon" ? "#f59e0b" : BLUE;

  const lastLabel = (() => {
    if (!lastTs) return null;
    const d = new Date(lastTs);
    const today = new Date();
    const sameDay = d.toDateString() === today.toDateString();
    const time = formatTime(d);
    if (sameDay) return t("driverHome.reportedToday", { time });
    return t("driverHome.reportedOn", { date: formatMonthDay(d), time });
  })();

  // Sofőr: a kerekek csak olvasható nézete
  const openTires = (v) => {
    if (v) navigation?.navigate("Tires", { ...vehicleParams(v), readOnly: true });
  };
  const openStats = (v) => navigation?.navigate("VehicleStats", { vehicleId: v.id });

  // Új mérés varázsló indítása a választott járműre
  const measure = (v) => {
    if (v) navigation?.navigate("NewInspection", inspectionParams(v));
  };

  const vehicleTitle = vehicle
    ? `${[vehicle.brand, vehicle.model].filter(Boolean).join(" ") || t("driverHome.vehicle")}${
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
          <Text maxFontSizeMultiplier={FONT_SCALE_MAX} style={styles.greeting} numberOfLines={2}>
            {t("driverHome.greeting", {
              greeting: t(greetingKey()),
              name: firstName(profile?.full_name),
            })}
          </Text>
        </View>

        {/* ── TÖBB JÁRMŰ: a leggyakrabban mért (max. 3) jármű; tap → kerekek ── */}
        {multiple && (
          <View style={[styles.reportCard, styles.noAccent]}>
            <Text maxFontSizeMultiplier={FONT_SCALE_MAX} style={styles.reportLabel}>{t("driverHome.myVehicles")}</Text>
            {myVehicles.map((v, i) => (
              <View key={v.id} style={[styles.urgentRow, i > 0 && styles.urgentRowBorder]}>
                <TouchableOpacity
                  style={styles.myVehicleMain}
                  onPress={() => openTires(v)}
                  activeOpacity={0.7}
                  accessibilityRole="button"
                  accessibilityLabel={[v.plate_number, v.status && v.status !== "active" ? enumLabel("vehicle_status", v.status, lng) : null, t("driverHome.viewWheels")].filter(Boolean).join(" – ")}
                >
                  <View style={styles.urgentIcon}>
                    <MaterialCommunityIcons name={vehicleIcon(v.type)} size={20} color="#fff" />
                  </View>
                  <View style={{ flex: 1 }}>
                    <Text maxFontSizeMultiplier={FONT_SCALE_MAX} style={styles.urgentPlate} numberOfLines={1}>{v.plate_number || t("fleet.noPlate")}</Text>
                    <Text maxFontSizeMultiplier={FONT_SCALE_MAX} style={styles.urgentMeta} numberOfLines={1}>
                      {[typeLabel(v.type, lng), modelName(v)].filter(Boolean).join(" · ")}
                    </Text>
                    {/* több járműnél csak az eltérést jelezzük (az „Aktív” zaj lenne) */}
                    {v.status && v.status !== "active" && <StatusLabel status={v.status} style={{ marginTop: 3 }} />}
                  </View>
                  <MaterialCommunityIcons name="tire" size={18} color="#64748b" />
                  <Ionicons name="chevron-forward" size={16} color="#94a3b8" />
                </TouchableOpacity>
              </View>
            ))}
          </View>
        )}

        {/* ── JÁRMŰ KÁRTYA (egy járműnél; tap → kerekek) ── */}
        {!multiple && (
          <TouchableOpacity
            style={styles.vehicleCard}
            activeOpacity={vehicle ? 0.85 : 1}
            onPress={() => openTires(vehicle)}
            disabled={!vehicle}
          >
            {loading ? (
              <ActivityIndicator color={NAVY} style={{ paddingVertical: 24 }} />
            ) : vehicle ? (
              <>
                <View style={styles.vehicleIconBox}>
                  <MaterialCommunityIcons name={vehicleIcon(vehicle.type)} size={38} color="#ffffff" />
                </View>
                <Text maxFontSizeMultiplier={FONT_SCALE_MAX} style={styles.vehicleTitle}>{vehicleTitle}</Text>
                <View style={styles.vehicleHintRow}>
                  <MaterialCommunityIcons name="tire" size={15} color="#64748b" />
                  <Text maxFontSizeMultiplier={FONT_SCALE_MAX} style={styles.vehicleHint}>{typeLabel(vehicle.type, lng)} · {t("driverHome.viewWheels")}</Text>
                  <Ionicons name="chevron-forward" size={15} color="#64748b" />
                </View>
                <StatusLabel status={vehicle.status} style={{ marginTop: 8, justifyContent: "center" }} />
              </>
            ) : (
              <View style={styles.vehicleEmpty}>
                <MaterialCommunityIcons name="truck-remove-outline" size={38} color="#94a3b8" />
                <Text maxFontSizeMultiplier={FONT_SCALE_MAX} style={styles.vehicleEmptyTitle}>{t("driverHome.noVehicleTitle")}</Text>
                <Text maxFontSizeMultiplier={FONT_SCALE_MAX} style={styles.vehicleEmptySub}>{t("driverHome.noVehicleSub")}</Text>
              </View>
            )}
          </TouchableOpacity>
        )}

        {/* Az „Új mérés indítása” gomb kikerült (user döntése 2026-11-28): a mérés
            a menüsor középső Mérés gombjáról indul (több járműnél választóval). */}
        {/* ── JÁRMŰ STATISZTIKA (A5 – ha a cég engedi a sofőröknek) ── */}
        {vehicle && canStats && (
          <TouchableOpacity
            style={styles.statsBtn}
            activeOpacity={0.85}
            onPress={() => openStats(vehicle)}
            accessibilityRole="button"
            accessibilityLabel={t("stats.title")}
          >
            <MaterialCommunityIcons name="chart-line" size={22} color={NAVY} />
            <Text maxFontSizeMultiplier={FONT_SCALE_MAX} style={styles.statsBtnText}>{t("stats.title")}</Text>
            <MaterialCommunityIcons name="chevron-right" size={22} color={NAVY} />
          </TouchableOpacity>
        )}

        {/* Offline másolatnál nincs mérési idő, ezért ott elmarad */}
        {(loading || !vehicle || knowsDates) && (
          <>
            {/* ── UTOLSÓ BEJELENTÉS (zöld akcent) ── */}
            <View style={[styles.reportCard, { borderLeftColor: overdue ? "#cbd5e1" : GREEN }]}>
              <Text maxFontSizeMultiplier={FONT_SCALE_MAX} style={styles.reportLabel}>{t("driverHome.lastReport")}</Text>
              <View style={styles.reportRow}>
                <View style={[styles.reportIcon, { backgroundColor: overdue ? "#f1f5f9" : "rgba(22,163,74,0.10)" }]}>
                  <MaterialCommunityIcons
                    name={lastTs ? "check-bold" : "clock-alert-outline"}
                    size={22}
                    color={overdue ? "#94a3b8" : GREEN}
                  />
                </View>
                <View style={{ flex: 1 }}>
                  <Text maxFontSizeMultiplier={FONT_SCALE_MAX} style={styles.reportText}>
                    {lastLabel ?? t("driverHome.noReportYet")}
                  </Text>
                  {multiple && lastTs && !!lastSource?.plate_number && (
                    <Text maxFontSizeMultiplier={FONT_SCALE_MAX} style={styles.reportSub}>{lastSource.plate_number}</Text>
                  )}
                </View>
              </View>
            </View>

            {/* ── TÖBB JÁRMŰ: a legsürgősebb (max. 3) bejelentés, tap → mérés ── */}
            {multiple && (
              <View style={[styles.reportCard, { borderLeftColor: urgentColor(urgent[0], intervalDays, now) }]}>
                <Text maxFontSizeMultiplier={FONT_SCALE_MAX} style={styles.reportLabel}>{t("driverHome.urgentTitle")}</Text>
                {urgent.map((v, i) => {
                  const d = nextInspection({ lastAt: v.lastMeasuredAt, intervalDays, now });
                  return (
                    <TouchableOpacity
                      key={v.id}
                      style={[styles.urgentRow, i > 0 && styles.urgentRowBorder]}
                      onPress={() => measure(v)}
                      activeOpacity={0.7}
                      accessibilityRole="button"
                      accessibilityLabel={`${v.plate_number ?? ""} – ${t(`driverHome.due.${dueTextKey(d.status)}`, { n: d.days })}`}
                    >
                      <View style={styles.urgentIcon}>
                        <MaterialCommunityIcons name={vehicleIcon(v.type)} size={20} color="#fff" />
                      </View>
                      <View style={{ flex: 1 }}>
                        <Text maxFontSizeMultiplier={FONT_SCALE_MAX} style={styles.urgentPlate} numberOfLines={1}>{v.plate_number || t("fleet.noPlate")}</Text>
                        <Text maxFontSizeMultiplier={FONT_SCALE_MAX} style={styles.urgentMeta} numberOfLines={1}>
                          {d.dueAt ? formatDate(d.dueAt) : t("driverHome.neverMeasured")}
                        </Text>
                      </View>
                      <Text maxFontSizeMultiplier={FONT_SCALE_MAX} style={[styles.urgentDue, { color: DUE_TEXT[d.status] }]}>
                        {t(`driverHome.due.${dueTextKey(d.status)}`, { n: d.days })}
                      </Text>
                      <Ionicons name="chevron-forward" size={16} color="#94a3b8" />
                    </TouchableOpacity>
                  );
                })}
                {!urgent.length && <Text maxFontSizeMultiplier={FONT_SCALE_MAX} style={styles.urgentMeta}>{t("driverHome.noWheels")}</Text>}
                <Text maxFontSizeMultiplier={FONT_SCALE_MAX} style={styles.intervalHint}>{t("driverHome.due.interval", { n: intervalDays })}</Text>
              </View>
            )}

            {/* ── KÖVETKEZŐ BEJELENTÉS ESEDÉKES (egy járműnél, kék akcent) ── */}
            {!multiple && (
              <View style={[styles.reportCard, { borderLeftColor: loading ? "#cbd5e1" : dueColor }]}>
                <Text maxFontSizeMultiplier={FONT_SCALE_MAX} style={styles.reportLabel}>{t("driverHome.nextReport")}</Text>

                {loading && !lastTs ? (
                  <ActivityIndicator color={NAVY} style={{ paddingVertical: 12 }} />
                ) : overdue ? (
                  <>
                    <Text maxFontSizeMultiplier={FONT_SCALE_MAX} numberOfLines={1} adjustsFontSizeToFit style={[styles.countdown, { color: "#b45309" }]}>
                      {t(`driverHome.due.${dueTextKey(due.status)}`, { n: due.days })}
                    </Text>
                    <TouchableOpacity style={styles.reportNowBtn} onPress={() => measure(vehicle)} disabled={!vehicle} activeOpacity={0.85}>
                      <MaterialCommunityIcons name="clipboard-check-outline" size={18} color="#fff" />
                      <Text maxFontSizeMultiplier={FONT_SCALE_MAX} style={styles.reportNowText}>{t("driverHome.startReport")}</Text>
                    </TouchableOpacity>
                  </>
                ) : (
                  <>
                    <Text maxFontSizeMultiplier={FONT_SCALE_MAX} numberOfLines={1} adjustsFontSizeToFit style={[styles.countdown, due.status === "soon" && { color: "#b45309" }]}>
                      {t(`driverHome.due.${dueTextKey(due.status)}`, { n: due.days })}
                    </Text>
                    <View style={styles.reportRow}>
                      <MaterialCommunityIcons name="timer-outline" size={16} color="#64748b" />
                      <Text maxFontSizeMultiplier={FONT_SCALE_MAX} style={styles.countdownSub}>
                        {t("driverHome.due.date", { date: formatDate(due.dueAt) })}
                      </Text>
                    </View>
                  </>
                )}
                <Text maxFontSizeMultiplier={FONT_SCALE_MAX} style={styles.intervalHint}>{t("driverHome.due.interval", { n: intervalDays })}</Text>
              </View>
            )}
          </>
        )}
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
  statusRow: { flexDirection: "row", alignItems: "center", gap: 6 },
  statusDot: { width: 8, height: 8, borderRadius: 4 },
  statusText: { fontSize: 13, fontWeight: "700" },
  statsBtn: {
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    backgroundColor: "#ffffff",
    borderRadius: 15,
    padding: 15,
    minHeight: 52,
    marginBottom: 16,
    ...CARD_SHADOW,
  },
  statsBtnText: { flex: 1, fontSize: 16, fontWeight: "700", color: NAVY },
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
  intervalHint: { color: "#64748b", fontSize: 12.5, marginTop: 10 },
  reportSub: { fontSize: 13, color: "#64748b", fontWeight: "600", marginTop: 2 },

  // Legsürgősebb bejelentések (több jármű)
  urgentRow: { flexDirection: "row", alignItems: "center", gap: 12, paddingVertical: 10, minHeight: 52 },
  urgentRowBorder: { borderTopWidth: 1, borderTopColor: "#eef2f7" },
  urgentIcon: {
    width: 36,
    height: 36,
    borderRadius: 10,
    backgroundColor: NAVY,
    alignItems: "center",
    justifyContent: "center",
  },
  urgentPlate: { fontSize: 16, fontWeight: "800", color: NAVY, letterSpacing: 0.3 },
  urgentMeta: { fontSize: 12.5, color: "#64748b", fontWeight: "600", marginTop: 2 },
  noAccent: { borderLeftWidth: 0 },
  myVehicleMain: { flex: 1, flexDirection: "row", alignItems: "center", gap: 12 },
  urgentDue: { fontSize: 15, fontWeight: "800", textAlign: "right" },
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
