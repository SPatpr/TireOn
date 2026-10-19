// =============================================================
// NewInspectionScreen – Új mérés varázsló ("vak" adatbevitel)
//
// Lépések:
//   0)  Kilométeróra (kötelező, reális, nem csökkenhet)
//   1..N) Kerekenként ÜRES nyomás (bar) + profilmélység (mm) mezők.
//         SOHA nem jelennek meg a korábbi DB-értékek → a sofőr valóban mér.
//   N+1) Összegzés + "Mérés befejezése és mentés"
//
// A mentés a save_inspection RPC-n át megy (odométer + tires + inspections),
// szerveroldali jogosultság- és irreális-adat védelemmel.
//
// Dizájn: a globális sötétkék prémium téma (Driver/Master) – navy háttér,
// fehér beviteli kártyák, cián akcent a folyamatjelzőn.
// =============================================================

import { MaterialCommunityIcons } from "@expo/vector-icons";
import { useEffect, useMemo, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import {
  ActivityIndicator,
  Alert,
  Animated,
  Keyboard,
  KeyboardAvoidingView,
  Platform,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  TouchableWithoutFeedback,
  View,
} from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";

import AsyncStorage from "@react-native-async-storage/async-storage";
import { getMountedPositions, saveInspection } from "../api/inspectionAPI";
import { useToast } from "../components/ToastProvider";
import { hapticError, hapticSuccess, hapticTap, hapticWarning } from "../lib/haptics";
import { enqueueInspection } from "../lib/offlineQueue";
import { DEFAULT_TIRE_LIMITS, validateTireValues } from "../lib/tireLimits";
import { useNetworkStatus } from "../lib/useNetworkStatus";
import { getTrailerLayout } from "./tires/components/TrailerBlueprint";
import { LABELS as TRUCK_LABELS } from "./tires/components/TruckBlueprint";
import { friendlyMessage } from "../lib/errorMessages";

// Hálózati hiba felismerése (offline/timeout) → ilyenkor sorba tesszük.
const isNetworkError = (e) =>
  /network|fetch|timeout|connection|failed to/i.test(String(e?.message ?? ""));

const NAVY = "#0A2342";
const ACCENT = "#39e6ff";
const CRIT = "#ef4444";

// Pulzáló kerék-fókusz (a soron lévő kereket jelzi)
const PulsingWheel = () => {
  const scale = useRef(new Animated.Value(1)).current;
  useEffect(() => {
    const loop = Animated.loop(
      Animated.sequence([
        Animated.timing(scale, { toValue: 1.12, duration: 700, useNativeDriver: true }),
        Animated.timing(scale, { toValue: 1, duration: 700, useNativeDriver: true }),
      ])
    );
    loop.start();
    return () => loop.stop();
  }, [scale]);
  return (
    <Animated.View style={[styles.wheelPulse, { transform: [{ scale }] }]}>
      <MaterialCommunityIcons name="tire" size={44} color={ACCENT} />
    </Animated.View>
  );
};

const DRAFT_KEY = (vid) => `inspection.draft.${vid}`;

const NewInspectionScreen = ({ navigation, route }) => {
  const { t } = useTranslation();
  const toast = useToast();
  const online = useNetworkStatus();
  const vehicleId = route?.params?.vehicleId ?? null;
  const plateNumber = route?.params?.plateNumber ?? "—";
  const vehicleType = route?.params?.vehicleType ?? "default";
  const axleCount = route?.params?.axleCount ?? null;
  const twinWheels = !!route?.params?.twinWheels;
  const axleConfig = route?.params?.axleConfig ?? null;
  const model = route?.params?.model ?? null;
  const prevKm = route?.params?.currentKm != null ? Number(route.params.currentKm) : null;
  // Ha a jármű adatlapjáról jövünk, az odométert már elmentette az OdometerModal
  // → átadja initialOdometer-ként, így a varázsló KIHAGYJA a km-lépést.
  const initialOdometer = route?.params?.initialOdometer ?? null;
  const skipOdometer = initialOdometer != null;

  // Pozíció-feliratok + kanonikus sorrend a járműtípusból (blueprint tükre)
  const labels = useMemo(() => {
    const isTrailer = (vehicleType ?? "").startsWith("trailer");
    return isTrailer ? getTrailerLayout(axleConfig ?? axleCount, twinWheels).labels : TRUCK_LABELS;
  }, [vehicleType, axleCount, twinWheels, axleConfig]);

  const [targets, setTargets] = useState([]); // [{ position, label }]
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState(null);

  // step: 0 = odométer, 1..N = kerekek, N+1 = összegzés
  // skipOdometer esetén egyből az első keréknél (1) indulunk.
  const [step, setStep] = useState(skipOdometer ? 1 : 0);
  const [odometer, setOdometer] = useState(skipOdometer ? String(initialOdometer) : "");
  const [measurements, setMeasurements] = useState({}); // { position: { bar, mm } }
  const [errors, setErrors] = useState({});
  const [saving, setSaving] = useState(false);
  const [draftLoaded, setDraftLoaded] = useState(false);
  const leavingRef = useRef(false); // true, ha szándékosan lépünk ki (mentés után)

  // ── DRAFT: megszakítás-tűrés ──
  // A beírt mérések + odométer a készüléken maradnak, így egy bejövő hívás /
  // véletlen kilépés / app háttérbe NEM veszít adatot – a folyamat folytatható.
  const clearDraft = async () => {
    try { await AsyncStorage.removeItem(DRAFT_KEY(vehicleId)); } catch {}
  };

  // Betöltés induláskor (egyszer)
  useEffect(() => {
    let active = true;
    (async () => {
      try {
        const raw = await AsyncStorage.getItem(DRAFT_KEY(vehicleId));
        if (active && raw) {
          const d = JSON.parse(raw);
          if (d.measurements && Object.keys(d.measurements).length > 0) {
            setMeasurements(d.measurements);
            if (!skipOdometer && d.odometer) setOdometer(String(d.odometer));
            toast.info("Folytatható félbehagyott mérés visszatöltve");
          }
        }
      } catch {}
      finally { if (active) setDraftLoaded(true); }
    })();
    return () => { active = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [vehicleId]);

  // Folyamatos mentés (csak a draft betöltése UTÁN, hogy ne írjuk felül üressel)
  useEffect(() => {
    if (!draftLoaded) return;
    const hasData = odometer || Object.keys(measurements).length > 0;
    if (!hasData) return;
    AsyncStorage.setItem(
      DRAFT_KEY(vehicleId),
      JSON.stringify({ odometer, measurements, savedAt: Date.now() })
    ).catch(() => {});
  }, [odometer, measurements, draftLoaded, vehicleId]);

  // KILÉPÉS-VÉDELEM: ha van beírt adat és a felhasználó ki akar lépni
  // (vissza/gesztus), megerősítést kérünk (az adat a drafttal megmarad).
  useEffect(() => {
    const unsub = navigation.addListener("beforeRemove", (e) => {
      const hasData =
        Object.values(measurements).some((m) => m?.bar || m?.mm) ||
        (!skipOdometer && String(odometer).trim());
      if (leavingRef.current || !hasData) return; // szabadon enged
      e.preventDefault();
      Alert.alert(t("inspection.exit.title"), t("inspection.exit.body"), [
        { text: t("inspection.exit.stay"), style: "cancel" },
        {
          text: t("inspection.exit.leave"),
          style: "destructive",
          onPress: () => { leavingRef.current = true; navigation.dispatch(e.data.action); },
        },
      ]);
    });
    return unsub;
  }, [navigation, measurements, odometer, skipOdometer, t]);

  // Felszerelt pozíciók betöltése (CSAK pozíció – vak bevitel)
  useEffect(() => {
    let active = true;
    (async () => {
      try {
        const mounted = await getMountedPositions(vehicleId);
        if (!active) return;
        const mountedSet = new Set(mounted);
        // Kanonikus sorrend a blueprint szerint, majd a maradék (ha van)
        const ordered = Object.keys(labels).filter((p) => mountedSet.has(p));
        const extras = mounted.filter((p) => !(p in labels));
        const list = [...ordered, ...extras].map((p) => ({
          position: p,
          label: labels[p] ?? p,
        }));
        setTargets(list);
      } catch (e) {
        if (active) setLoadError(e.message ?? t("inspection.loadError"));
      } finally {
        if (active) setLoading(false);
      }
    })();
    return () => { active = false; };
  }, [vehicleId, labels, t]);

  const totalSteps = targets.length + 2; // odométer + kerekek + összegzés
  // A kijelzett számláló/folyamat kihagyja az odométer-lépést, ha átugrottuk
  const stepOffset = skipOdometer ? 1 : 0;
  const shownCurrent = step + 1 - stepOffset;
  const shownTotal = totalSteps - stepOffset;
  const progress = shownCurrent / shownTotal;

  const wheelIndex = step - 1; // a kerék-lépések 1-alapúak
  const currentTarget = wheelIndex >= 0 && wheelIndex < targets.length ? targets[wheelIndex] : null;

  const setField = (position, field, value) => {
    setMeasurements((prev) => ({
      ...prev,
      [position]: { ...prev[position], [field]: value },
    }));
    setErrors((e) => ({ ...e, [field]: undefined }));
  };

  // Gyorsítók (kevesebb gépelés terepen)
  const prevWheel = wheelIndex > 0 ? targets[wheelIndex - 1] : null;
  const prevWheelHasData = prevWheel
    && (String(measurements[prevWheel.position]?.bar ?? "").trim()
     || String(measurements[prevWheel.position]?.mm ?? "").trim());

  // Előző kerék értékeinek átmásolása (bal/jobb ugyanazon tengelyen gyakran hasonló)
  const copyPrevWheel = () => {
    if (!prevWheel || !currentTarget) return;
    const pm = measurements[prevWheel.position] ?? {};
    setMeasurements((prev) => ({
      ...prev,
      [currentTarget.position]: { bar: pm.bar ?? "", mm: pm.mm ?? "" },
    }));
    setErrors({});
    hapticTap();
  };

  // +/- léptető (billentyűzet nélküli finomhangolás)
  const stepField = (field, delta) => {
    if (!currentTarget) return;
    const raw = String(measurements[currentTarget.position]?.[field] ?? "").replace(",", ".");
    const cur = parseFloat(raw) || 0;
    const next = Math.max(0, Math.round((cur + delta) * 10) / 10);
    setField(currentTarget.position, field, String(next));
    hapticTap();
  };

  // --- Lépés-validáció ---
  const validateOdometer = () => {
    const n = parseInt(String(odometer).trim(), 10);
    if (!String(odometer).trim() || !Number.isFinite(n)) {
      setErrors({ odometer: t("inspection.odometer.required") });
      return false;
    }
    if (n < 0 || n > 5000000) {
      setErrors({ odometer: t("inspection.odometer.unreal") });
      return false;
    }
    // A spec szerint az érték szigorúan NAGYOBB kell legyen a tároltnál
    // (kisebb VAGY egyenlő → tiltás), különben nincs megtett km.
    if (prevKm != null && n <= prevKm) {
      setErrors({ odometer: t("inspection.odometer.mustBeGreater", { km: prevKm.toLocaleString() }) });
      return false;
    }
    setErrors({});
    return true;
  };

  const validateWheel = () => {
    if (!currentTarget) return true;
    const m = measurements[currentTarget.position] ?? {};
    const bar = String(m.bar ?? "").trim();
    const mm = String(m.mm ?? "").trim();
    const next = {};
    // RÉSZLEGES MENTÉS: elég LEGALÁBB EGY érték (ha egy mérőt nem tud leolvasni,
    // ne akadjon el). A megadott érték(ek) tartományát viszont ellenőrizzük.
    if (!bar && !mm) {
      next.bar = t("inspection.wheel.atLeastOne");
    } else {
      const { errors: rangeErr } = validateTireValues(
        { pressureBar: bar, treadMm: mm },
        DEFAULT_TIRE_LIMITS
      );
      if (rangeErr.pressure) next.bar = rangeErr.pressure;
      if (rangeErr.tread) next.mm = rangeErr.tread;
    }
    setErrors(next);
    return Object.keys(next).length === 0;
  };

  const goNext = () => {
    Keyboard.dismiss();
    if (step === 0) {
      if (!validateOdometer()) { hapticError(); return; }
    } else if (currentTarget) {
      if (!validateWheel()) { hapticError(); return; }
    }
    hapticTap(); // tapintható „léptem" visszajelzés (oda-nem-nézve is érezhető)
    setErrors({});
    setStep((s) => Math.min(s + 1, totalSteps - 1));
  };

  const goBack = () => {
    Keyboard.dismiss();
    setErrors({});
    // Az első látható lépésről (odométer, vagy skip esetén az 1. kerék) kilépünk
    if (step <= (skipOdometer ? 1 : 0)) {
      navigation?.goBack();
    } else {
      setStep((s) => s - 1);
    }
  };

  const handleSave = async () => {
    setSaving(true);
    const payload = targets.map((tg) => ({
      position: tg.position,
      bar: measurements[tg.position]?.bar ?? "",
      mm: measurements[tg.position]?.mm ?? "",
    }));
    const finish = () => { leavingRef.current = true; clearDraft(); navigation?.goBack(); };

    // OFFLINE → meg sem próbáljuk, egyből a készülékre mentjük (nincs adatvesztés)
    if (!online) {
      await enqueueInspection({ vehicleId, odometer, measurements: payload });
      hapticWarning();
      toast.warning("Nincs internet – a mérés a készüléken mentve, szinkron később");
      setSaving(false);
      finish();
      return;
    }

    try {
      const res = await saveInspection(vehicleId, odometer, payload);
      hapticSuccess(); // tapintható siker – nem-blokkoló Toasttal
      toast.success(
        t("inspection.savedBody", { count: res?.saved ?? 0, km: Number(odometer).toLocaleString() })
      );
      setSaving(false);
      finish();
    } catch (e) {
      if (isNetworkError(e)) {
        // Hálózati hiba → sorba tesszük, később szinkron (nincs adatvesztés)
        await enqueueInspection({ vehicleId, odometer, measurements: payload });
        hapticWarning();
        toast.warning("Kapcsolati hiba – a mérés mentve, szinkron később");
        setSaving(false);
        finish();
      } else {
        // Valódi szerver-elutasítás → NEM tesszük sorba (nem ismételgetjük);
        // a képernyőn maradunk, hogy a felhasználó javíthasson.
        hapticError();
        toast.error(friendlyMessage(e, "inspection.save"));
        setSaving(false);
      }
    }
  };

  // --- Betöltés / hibaállapotok ---
  if (loading) {
    return (
      <SafeAreaView style={[styles.container, styles.center]} edges={["top"]}>
        <ActivityIndicator size="large" color="#fff" />
        <Text style={styles.dimText}>{t("inspection.loadingWheels")}</Text>
      </SafeAreaView>
    );
  }

  if (loadError || targets.length === 0) {
    return (
      <SafeAreaView style={[styles.container, styles.center]} edges={["top"]}>
        <MaterialCommunityIcons name="tire" size={56} color="#5b6b86" />
        <Text style={styles.emptyTitle}>
          {loadError ? t("inspection.errorTitle") : t("inspection.noWheelsTitle")}
        </Text>
        <Text style={styles.dimText}>
          {loadError ?? t("inspection.noWheelsSub")}
        </Text>
        <TouchableOpacity style={styles.secondaryBtn} onPress={() => navigation?.goBack()}>
          <Text style={styles.secondaryBtnText}>{t("common.back")}</Text>
        </TouchableOpacity>
      </SafeAreaView>
    );
  }

  const isOdometer = step === 0;
  const isSummary = step === totalSteps - 1;

  return (
    <SafeAreaView style={styles.container} edges={["top"]}>
      {/* FEJLÉC */}
      <View style={styles.header}>
        <TouchableOpacity onPress={goBack} style={styles.backBtn} hitSlop={10}>
          <MaterialCommunityIcons name="chevron-left" size={30} color="#fff" />
        </TouchableOpacity>
        <View style={{ flex: 1 }}>
          <Text style={styles.headerTitle}>{t("inspection.title")}</Text>
          <Text style={styles.headerSub}>{model || plateNumber}</Text>
        </View>
        <Text style={styles.stepCounter}>
          {shownCurrent}<Text style={styles.stepCounterTotal}> / {shownTotal}</Text>
        </Text>
      </View>

      {/* FOLYAMATJELZŐ */}
      <View style={styles.progressTrack}>
        <View style={[styles.progressFill, { width: `${Math.round(progress * 100)}%` }]} />
      </View>

      <KeyboardAvoidingView
        style={{ flex: 1 }}
        behavior={Platform.OS === "ios" ? "padding" : undefined}
      >
        <TouchableWithoutFeedback onPress={Keyboard.dismiss} accessible={false}>
          <ScrollView
            contentContainerStyle={styles.scroll}
            keyboardShouldPersistTaps="handled"
            showsVerticalScrollIndicator={false}
          >
            {/* ── 0. LÉPÉS: KILOMÉTERÓRA ── */}
            {isOdometer && (
              <View style={styles.stepBlock}>
                <View style={styles.focusIconWrap}>
                  <MaterialCommunityIcons name="counter" size={40} color={ACCENT} />
                </View>
                <Text style={styles.stepTitle}>{t("inspection.odometer.title")}</Text>
                <Text style={styles.stepHint}>{t("inspection.odometer.hint")}</Text>

                <View style={styles.inputCard}>
                  <Text style={styles.inputLabel}>{t("inspection.odometer.label")}</Text>
                  <View style={[styles.inputRow, errors.odometer && styles.inputRowError]}>
                    <TextInput
                      value={odometer}
                      onChangeText={(v) => { setOdometer(v.replace(/[^0-9]/g, "")); setErrors({}); }}
                      style={styles.input}
                      keyboardType="number-pad"
                      placeholder={t("inspection.odometer.placeholder")}
                      placeholderTextColor="#94a3b8"
                      autoFocus
                    />
                    <Text style={styles.unit}>{t("inspection.odometer.unit")}</Text>
                  </View>
                  {errors.odometer ? (
                    <Text style={styles.errorText}>{errors.odometer}</Text>
                  ) : prevKm != null ? (
                    <Text style={styles.subtleHint}>
                      {t("inspection.odometer.lastKnown", { km: prevKm.toLocaleString() })}
                    </Text>
                  ) : null}
                </View>
              </View>
            )}

            {/* ── KERÉK-LÉPÉSEK (vak bevitel) ── */}
            {currentTarget && (
              <View style={styles.stepBlock}>
                {/* Kerék-pontok sora */}
                <View style={styles.dotsRow}>
                  {targets.map((t, i) => (
                    <View
                      key={t.position}
                      style={[
                        styles.dot,
                        i === wheelIndex && styles.dotActive,
                        i < wheelIndex && styles.dotDone,
                      ]}
                    />
                  ))}
                </View>

                <PulsingWheel />

                <Text style={styles.nextLabel}>{t("inspection.wheel.next")}</Text>
                <Text style={styles.stepTitle}>{currentTarget.label}</Text>
                <Text style={styles.stepHint}>{t("inspection.wheel.instruction")}</Text>

                <View style={styles.inputCard}>
                  {/* Gyorsgomb: az előző kerék értékeinek másolása */}
                  {prevWheelHasData ? (
                    <TouchableOpacity style={styles.copyChip} onPress={copyPrevWheel} activeOpacity={0.8}>
                      <MaterialCommunityIcons name="content-copy" size={15} color={NAVY} />
                      <Text style={styles.copyChipText}>Előző kerék értékei</Text>
                    </TouchableOpacity>
                  ) : null}

                  <Text style={styles.inputLabel}>{t("inspection.wheel.pressure")}</Text>
                  <View style={styles.stepperRow}>
                    <TouchableOpacity style={styles.stepBtn} onPress={() => stepField("bar", -0.1)} hitSlop={8}>
                      <MaterialCommunityIcons name="minus" size={22} color={NAVY} />
                    </TouchableOpacity>
                    <View style={[styles.inputRow, styles.inputRowFlex, errors.bar && styles.inputRowError]}>
                      <TextInput
                        // key: pozíciónként új mező → sosem villan be az előző kerék értéke
                        key={`bar-${currentTarget.position}`}
                        value={measurements[currentTarget.position]?.bar ?? ""}
                        onChangeText={(v) => setField(currentTarget.position, "bar", v)}
                        style={styles.inputCentered}
                        keyboardType="decimal-pad"
                        placeholder={t("inspection.wheel.pressurePlaceholder")}
                        placeholderTextColor="#94a3b8"
                        textAlign="center"
                      />
                      <Text style={styles.unit}>bar</Text>
                    </View>
                    <TouchableOpacity style={styles.stepBtn} onPress={() => stepField("bar", 0.1)} hitSlop={8}>
                      <MaterialCommunityIcons name="plus" size={22} color={NAVY} />
                    </TouchableOpacity>
                  </View>
                  {errors.bar ? <Text style={styles.errorText}>{errors.bar}</Text> : null}

                  <Text style={[styles.inputLabel, { marginTop: 16 }]}>{t("inspection.wheel.tread")}</Text>
                  <View style={styles.stepperRow}>
                    <TouchableOpacity style={styles.stepBtn} onPress={() => stepField("mm", -0.5)} hitSlop={8}>
                      <MaterialCommunityIcons name="minus" size={22} color={NAVY} />
                    </TouchableOpacity>
                    <View style={[styles.inputRow, styles.inputRowFlex, errors.mm && styles.inputRowError]}>
                      <TextInput
                        key={`mm-${currentTarget.position}`}
                        value={measurements[currentTarget.position]?.mm ?? ""}
                        onChangeText={(v) => setField(currentTarget.position, "mm", v)}
                        style={styles.inputCentered}
                        keyboardType="decimal-pad"
                        placeholder={t("inspection.wheel.treadPlaceholder")}
                        placeholderTextColor="#94a3b8"
                        textAlign="center"
                      />
                      <Text style={styles.unit}>mm</Text>
                    </View>
                    <TouchableOpacity style={styles.stepBtn} onPress={() => stepField("mm", 0.5)} hitSlop={8}>
                      <MaterialCommunityIcons name="plus" size={22} color={NAVY} />
                    </TouchableOpacity>
                  </View>
                  {errors.mm ? <Text style={styles.errorText}>{errors.mm}</Text> : null}
                </View>
              </View>
            )}

            {/* ── ÖSSZEGZÉS ── */}
            {isSummary && (
              <View style={styles.stepBlock}>
                <View style={styles.focusIconWrap}>
                  <MaterialCommunityIcons name="clipboard-check-outline" size={40} color={ACCENT} />
                </View>
                <Text style={styles.stepTitle}>{t("inspection.summary.title")}</Text>
                <Text style={styles.stepHint}>
                  {t("inspection.summary.odometer", { km: Number(odometer || 0).toLocaleString() })}
                </Text>

                <View style={styles.summaryCard}>
                  {targets.map((t, i) => {
                    const m = measurements[t.position] ?? {};
                    const done = String(m.bar ?? "").trim() && String(m.mm ?? "").trim();
                    return (
                      <View key={t.position} style={[styles.summaryRow, i > 0 && styles.summaryDivider]}>
                        <MaterialCommunityIcons
                          name={done ? "check-circle" : "alert-circle-outline"}
                          size={20}
                          color={done ? "#16a34a" : "#d97706"}
                        />
                        <Text style={styles.summaryLabel}>{t.label}</Text>
                        <Text style={styles.summaryValue}>
                          {String(m.bar ?? "—")} bar · {String(m.mm ?? "—")} mm
                        </Text>
                      </View>
                    );
                  })}
                </View>
              </View>
            )}
          </ScrollView>
        </TouchableWithoutFeedback>
      </KeyboardAvoidingView>

      {/* ALSÓ GOMBSOR */}
      <View style={styles.footer}>
        {isSummary ? (
          <TouchableOpacity
            style={[styles.primaryBtn, saving && { opacity: 0.6 }]}
            onPress={handleSave}
            disabled={saving}
            activeOpacity={0.85}
          >
            {saving ? (
              <ActivityIndicator color="#fff" />
            ) : (
              <>
                <MaterialCommunityIcons name="content-save-check-outline" size={20} color="#fff" />
                <Text style={styles.primaryBtnText}>{t("inspection.finish")}</Text>
              </>
            )}
          </TouchableOpacity>
        ) : (
          <TouchableOpacity style={styles.primaryBtn} onPress={goNext} activeOpacity={0.85}>
            <Text style={styles.primaryBtnText}>{isOdometer ? t("inspection.odometer.start") : t("common.next")}</Text>
            <MaterialCommunityIcons name="arrow-right" size={20} color="#fff" />
          </TouchableOpacity>
        )}
      </View>
    </SafeAreaView>
  );
};

export default NewInspectionScreen;

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: NAVY },
  center: { justifyContent: "center", alignItems: "center", padding: 30, gap: 10 },
  dimText: { color: "#9fb3d1", fontSize: 14, textAlign: "center" },
  emptyTitle: { color: "#fff", fontSize: 20, fontWeight: "800", marginTop: 6 },

  header: {
    flexDirection: "row",
    alignItems: "center",
    paddingHorizontal: 16,
    paddingTop: 10,
    paddingBottom: 12,
  },
  backBtn: { marginRight: 6, marginLeft: -6 },
  headerTitle: { color: "#fff", fontSize: 22, fontWeight: "800", letterSpacing: 0.3 },
  headerSub: { color: "#9fb3d1", fontSize: 12.5, marginTop: 2 },
  stepCounter: { color: ACCENT, fontSize: 17, fontWeight: "800", fontVariant: ["tabular-nums"] },
  stepCounterTotal: { color: "#5b6b86", fontSize: 14, fontWeight: "700" },

  progressTrack: {
    height: 5,
    backgroundColor: "rgba(255,255,255,0.08)",
    marginHorizontal: 16,
    borderRadius: 3,
    overflow: "hidden",
    marginBottom: 6,
  },
  progressFill: { height: "100%", backgroundColor: ACCENT, borderRadius: 3 },

  scroll: { padding: 20, paddingBottom: 24 },
  stepBlock: { alignItems: "center" },

  focusIconWrap: {
    width: 84, height: 84, borderRadius: 24,
    backgroundColor: "rgba(57,230,255,0.10)",
    borderWidth: 1, borderColor: "rgba(57,230,255,0.3)",
    alignItems: "center", justifyContent: "center",
    marginTop: 8, marginBottom: 16,
  },
  wheelPulse: {
    width: 96, height: 96, borderRadius: 48,
    backgroundColor: "rgba(57,230,255,0.08)",
    borderWidth: 1.5, borderColor: "rgba(57,230,255,0.35)",
    alignItems: "center", justifyContent: "center",
    marginTop: 6, marginBottom: 14,
  },
  nextLabel: {
    color: "#5b6b86", fontSize: 11, fontWeight: "800",
    letterSpacing: 1.5, marginBottom: 4,
  },
  stepTitle: { color: "#fff", fontSize: 24, fontWeight: "800", textAlign: "center", letterSpacing: 0.2 },
  stepHint: { color: "#9fb3d1", fontSize: 13.5, textAlign: "center", marginTop: 8, lineHeight: 19, paddingHorizontal: 10 },

  dotsRow: { flexDirection: "row", gap: 7, marginBottom: 18, flexWrap: "wrap", justifyContent: "center" },
  dot: { width: 8, height: 8, borderRadius: 4, backgroundColor: "rgba(255,255,255,0.18)" },
  dotActive: { backgroundColor: ACCENT, width: 22 },
  dotDone: { backgroundColor: "#36e2c6" },

  // Fehér beviteli kártya (Master téma)
  inputCard: {
    width: "100%",
    backgroundColor: "#fff",
    borderRadius: 20,
    padding: 18,
    marginTop: 20,
    shadowColor: "#000",
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.1,
    shadowRadius: 4,
    elevation: 3,
  },
  inputLabel: { color: "#64748b", fontSize: 12.5, fontWeight: "800", textTransform: "uppercase", letterSpacing: 0.6, marginBottom: 8 },
  inputRow: {
    flexDirection: "row",
    alignItems: "center",
    borderWidth: 1,
    borderColor: "#e2e8f0",
    borderRadius: 12,
    backgroundColor: "#f8fafc",
    paddingHorizontal: 14,
    height: 52,
  },
  inputRowError: { borderColor: CRIT, backgroundColor: "rgba(239,68,68,0.05)" },
  inputRowFlex: { flex: 1 },
  input: { flex: 1, fontSize: 20, fontWeight: "700", color: NAVY },
  inputCentered: { flex: 1, fontSize: 22, fontWeight: "800", color: NAVY },
  unit: { fontSize: 15, color: "#94a3b8", fontWeight: "700", marginLeft: 6 },
  // +/- léptető sor és gombok
  stepperRow: { flexDirection: "row", alignItems: "center", gap: 10 },
  stepBtn: {
    width: 52, height: 52, borderRadius: 14,
    backgroundColor: "#eef2f7", borderWidth: 1, borderColor: "#e2e8f0",
    alignItems: "center", justifyContent: "center",
  },
  copyChip: {
    flexDirection: "row", alignItems: "center", gap: 6,
    alignSelf: "flex-start",
    paddingHorizontal: 12, paddingVertical: 7, borderRadius: 999,
    backgroundColor: "#eef2f7", borderWidth: 1, borderColor: "#dbe4ee",
    marginBottom: 14,
  },
  copyChipText: { color: NAVY, fontSize: 13, fontWeight: "700" },
  errorText: { color: CRIT, fontSize: 12.5, fontWeight: "600", marginTop: 6 },
  subtleHint: { color: "#94a3b8", fontSize: 12.5, marginTop: 6 },

  summaryCard: {
    width: "100%",
    backgroundColor: "#fff",
    borderRadius: 20,
    padding: 8,
    marginTop: 18,
    shadowColor: "#000",
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.1,
    shadowRadius: 4,
    elevation: 3,
  },
  summaryRow: { flexDirection: "row", alignItems: "center", gap: 10, paddingVertical: 12, paddingHorizontal: 10 },
  summaryDivider: { borderTopWidth: 1, borderTopColor: "#f1f5f9" },
  summaryLabel: { flex: 1, color: NAVY, fontSize: 14, fontWeight: "700" },
  summaryValue: { color: "#475569", fontSize: 13, fontWeight: "700", fontVariant: ["tabular-nums"] },

  footer: {
    paddingHorizontal: 20,
    paddingTop: 10,
    paddingBottom: 20,
    borderTopWidth: 1,
    borderTopColor: "rgba(255,255,255,0.05)",
  },
  primaryBtn: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 8,
    backgroundColor: "#1e3a5f",
    height: 54,
    borderRadius: 15,
    elevation: 4,
    shadowColor: "#000",
    shadowOffset: { width: 0, height: 3 },
    shadowOpacity: 0.3,
    shadowRadius: 6,
  },
  primaryBtnText: { color: "#fff", fontSize: 16, fontWeight: "800", letterSpacing: 0.3 },
  secondaryBtn: {
    marginTop: 10,
    paddingHorizontal: 24,
    height: 46,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: "#24344f",
    alignItems: "center",
    justifyContent: "center",
  },
  secondaryBtnText: { color: "#9fb3d1", fontSize: 15, fontWeight: "700" },
});
