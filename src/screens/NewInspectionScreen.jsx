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
  Platform,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  TouchableWithoutFeedback,
  View,
} from "react-native";
import { useKeyboardHeight } from "../lib/useKeyboardHeight";
import { SafeAreaView, useSafeAreaInsets } from "react-native-safe-area-context";

import { getMountedPositions, saveInspection } from "../api/inspectionAPI";
import { useToast } from "../components/ToastProvider";
import { hapticError, hapticSuccess, hapticTap, hapticWarning } from "../lib/haptics";
import { enqueueInspection } from "../lib/offlineQueue";
import { uuidv4 } from "../lib/uuid";
import { DEFAULT_TIRE_LIMITS, criticalFlags, validateTireValues } from "../lib/tireLimits";
import { getStatsLayout } from "../components/stats/statsLayout";
import WheelPositionMap from "../components/WheelPositionMap";
import { buildWheelSequence } from "../lib/wheelSequence";
import { getThresholds } from "../constants/tireConfig";
import { formatNumber } from "../lib/format";
import { useNetworkStatus } from "../lib/useNetworkStatus";
import { getTrailerLayout } from "./tires/components/TrailerBlueprint";
import { LABELS as TRUCK_LABELS } from "./tires/components/TruckBlueprint";
import { LABELS as CAR_LABELS } from "./tires/components/CarBlueprint";
import { friendlyMessage, isNetworkError } from "../lib/errorMessages";
import { STATUS_TRIAD } from "../theme/status";

const NAVY = "#0A2342";
const ACCENT = "#5BD3EA"; // a kerékjelölő cián akcentje (progress, lépésszám, CTA)
const TRACK = "#22365C";
const CTA_TEXT = "#0E1A33";
const CRIT = "#ef4444";
const CRIT_TEXT = STATUS_TRIAD.critical.solid; // fehér kártyán olvasható piros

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
    if (isTrailer) return getTrailerLayout(axleConfig ?? axleCount, twinWheels).labels;
    return vehicleType === "car" ? CAR_LABELS : TRUCK_LABELS;
  }, [vehicleType, axleCount, twinWheels, axleConfig]);

  // Kerékjelölő: tengelyek/kerekek a járműből + körbejárási lépéssorrend
  const wheelLayout = useMemo(
    () => getStatsLayout({ type: vehicleType, axle_config: axleConfig, axle_count: axleCount, twin_wheels: twinWheels }),
    [vehicleType, axleConfig, axleCount, twinWheels]
  );
  const wheelSequence = useMemo(() => buildWheelSequence(wheelLayout), [wheelLayout]);

  const [targets, setTargets] = useState([]); // [{ position, label, axleLabel }]
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState(null);

  // step: 0 = odométer, 1..N = kerekek, N+1 = összegzés
  // skipOdometer esetén egyből az első keréknél (1) indulunk.
  const [step, setStep] = useState(skipOdometer ? 1 : 0);
  const [odometer, setOdometer] = useState(skipOdometer ? String(initialOdometer) : "");
  const [measurements, setMeasurements] = useState({}); // { position: { bar, mm } }
  const [errors, setErrors] = useState({});
  const [saving, setSaving] = useState(false);
  const leavingRef = useRef(false); // true, ha szándékosan lépünk ki (mentés után)
  // A mérés azonosítója és rögzítési ideje – az első Mentés-nél jön létre, és
  // minden újrapróbálás (képernyőn vagy az offline sorból) ugyanazt küldi,
  // így a szerver egyszer rögzíti akkor is, ha egy válasz elveszett (FIX-88).
  // Csak az azonosító és az időpont, mért értéket nem tárolunk vele.
  const submissionRef = useRef(null);

  // KILÉPÉS-VÉDELEM: ha van beírt adat és a felhasználó ki akar lépni
  // (vissza/gesztus), megerősítést kérünk. A be nem küldött értékeket SZÁNDÉKOSAN
  // nem tároljuk a készüléken (közös eszközön más ne láthassa) – kilépéskor elvesznek.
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
        // Körbejárási sorrend (bal első → jobb első → jobb oldal hátra →
        // bal oldal előre), majd a rajzon nem szereplő maradék (ha van)
        const known = new Set(wheelSequence.map((st) => st.id));
        const ordered = wheelSequence
          .filter((st) => mountedSet.has(st.id))
          .map((st) => ({ position: st.id, label: st.label, axleLabel: st.axleLabel }));
        const extras = mounted
          .filter((p) => !known.has(p))
          .map((p) => ({ position: p, label: labels[p] ?? p, axleLabel: "" }));
        const list = [...ordered, ...extras];
        setTargets(list);
      } catch (e) {
        if (active) setLoadError(e.message ?? t("inspection.loadError"));
      } finally {
        if (active) setLoading(false);
      }
    })();
    return () => { active = false; };
  }, [vehicleId, labels, wheelSequence, t]);

  const totalSteps = targets.length + 2; // odométer + kerekek + összegzés
  // A kijelzett számláló/folyamat kihagyja az odométer-lépést, ha átugrottuk
  const stepOffset = skipOdometer ? 1 : 0;
  const shownCurrent = step + 1 - stepOffset;
  const shownTotal = totalSteps - stepOffset;
  const progress = shownCurrent / shownTotal;
  const insets = useSafeAreaInsets();

  // BILLENTYŰZET: a tartalmat + az alsó gombsávot mindkét platformon saját
  // magunk emeljük a billentyűzet magasságával (iOS-en a KeyboardAvoidingView
  // nem emelte meg a sávot; Androidon az edge-to-edge miatt a rendszer nem
  // méretezi át az ablakot – FIX-69). A szám-billentyűzeten nincs „Kész" gomb,
  // ezért a CTA-nak a billentyűzet fölött kell maradnia.
  const scrollRef = useRef(null);
  const keyboardHeight = useKeyboardHeight();
  const keyboardOpen = keyboardHeight > 0;
  useEffect(() => {
    // A beviteli kártya a tartalom alján van → megjelenés után odagörgetünk
    const didShow = Keyboard.addListener("keyboardDidShow", () => scrollRef.current?.scrollToEnd?.({ animated: true }));
    return () => didShow.remove();
  }, []);

  // Animált folyamatjelző (scaleX a bal szélről – natív driverrel)
  const [progressAnim] = useState(() => new Animated.Value(progress));
  useEffect(() => {
    Animated.timing(progressAnim, { toValue: progress, duration: 280, useNativeDriver: true }).start();
  }, [progress, progressAnim]);

  const wheelIndex = step - 1; // a kerék-lépések 1-alapúak
  const currentTarget = wheelIndex >= 0 && wheelIndex < targets.length ? targets[wheelIndex] : null;

  const isLastWheel = wheelIndex === targets.length - 1;
  const hasValue = (position) =>
    [measurements[position]?.bar, measurements[position]?.mm].some((v) => String(v ?? "").trim());

  // Kritikus értékek jelzése. Gépelés közben ("1" a "12" előtt) nem villogunk:
  // a kerék-lépésen csak fél másodperc szünet után értékelünk.
  const currentPosition = currentTarget?.position;
  const currentValues = measurements[currentPosition];
  const [settled, setSettled] = useState(null); // { position, values }
  useEffect(() => {
    const timer = setTimeout(() => setSettled({ position: currentPosition, values: currentValues }), 500);
    return () => clearTimeout(timer);
  }, [currentPosition, currentValues]);
  const critical =
    settled?.position === currentPosition ? criticalFlags(settled?.values, vehicleType) : criticalFlags();
  // Ha nyitott billentyűzetnél megjelenik a kritikus-érték doboz, görgessünk oda,
  // különben a billentyűzet fölötti szűk sávban félig takarva maradna.
  useEffect(() => {
    if (critical.bar || critical.mm) scrollRef.current?.scrollToEnd?.({ animated: true });
  }, [critical.bar, critical.mm]);
  const criticalCount = targets.filter((tg) => criticalFlags(measurements[tg.position], vehicleType).any).length;
  const limitOf = (metric) => getThresholds(vehicleType, metric)[0];
  const criticalNote = (metric, unit) => (
    <View style={styles.criticalNote} accessibilityLiveRegion="polite">
      <MaterialCommunityIcons name="alert" size={15} color={CRIT_TEXT} />
      <Text style={styles.criticalNoteText}>
        {t(`inspection.wheel.critical.${metric}`, {
          limit: `${formatNumber(limitOf(metric), Number.isInteger(limitOf(metric)) ? 0 : 1)} ${unit}`,
        })}
      </Text>
    </View>
  );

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
      setErrors({ odometer: t("inspection.odometer.mustBeGreater", { km: formatNumber(prevKm) }) });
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

  // Koppintás a rajzon egy kerékre → oda ugrunk. Ha a mostani kerékbe már
  // írtak, előbb azt ellenőrizzük (ne maradjon hibás érték mögöttünk).
  const jumpToWheel = (code) => {
    const idx = targets.findIndex((tg) => tg.position === code);
    if (idx < 0 || idx === wheelIndex) return;
    Keyboard.dismiss();
    if (currentTarget && hasValue(currentTarget.position) && !validateWheel()) { hapticError(); return; }
    hapticTap();
    setErrors({});
    setStep(idx + 1);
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
    const finish = () => { leavingRef.current = true; navigation?.goBack(); };
    submissionRef.current ??= { clientId: uuidv4(), measuredAt: new Date().toISOString() };
    const submission = submissionRef.current;

    // Sorba tétel: sikert CSAK akkor jelzünk, ha tényleg a készüléken van.
    // Ha nem sikerült, a képernyőn maradunk, az értékekkel együtt.
    const queueLocally = async (message) => {
      try {
        await enqueueInspection({ vehicleId, plateNumber, odometer, measurements: payload, ...submission });
      } catch {
        hapticError();
        toast.error(t("inspection.saveLocalFailed"));
        setSaving(false);
        return;
      }
      hapticWarning();
      toast.warning(message);
      setSaving(false);
      finish();
    };

    // OFFLINE → meg sem próbáljuk, egyből a készülékre mentjük (nincs adatvesztés)
    if (!online) {
      await queueLocally(t("inspection.queuedOffline"));
      return;
    }

    try {
      const res = await saveInspection(vehicleId, odometer, payload, submission);
      hapticSuccess(); // tapintható siker – nem-blokkoló Toasttal
      toast.success(
        t("inspection.savedBody", { count: res?.saved ?? 0, km: formatNumber(Number(odometer)) })
      );
      setSaving(false);
      finish();
    } catch (e) {
      if (isNetworkError(e)) {
        // Hálózati hiba → sorba tesszük, később szinkron (nincs adatvesztés)
        await queueLocally(t("inspection.queuedNetErr"));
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
        <TouchableOpacity
          onPress={goBack}
          style={styles.backBtn}
          hitSlop={10}
          accessibilityRole="button"
          accessibilityLabel={t("common.back")}
        >
          <MaterialCommunityIcons name="chevron-left" size={30} color="#fff" />
        </TouchableOpacity>
        <View style={{ flex: 1 }}>
          <Text style={styles.headerTitle}>{t("inspection.title")}</Text>
          {/* A rendszám azonosítja a járművet (user kérése 2026-11-28); modell csak ha nincs rendszám */}
          <Text style={styles.headerSub}>{route?.params?.plateNumber || model || plateNumber}</Text>
        </View>
        <Text style={styles.stepCounter}>
          {shownCurrent}<Text style={styles.stepCounterTotal}> / {shownTotal}</Text>
        </Text>
      </View>

      {/* FOLYAMATJELZŐ */}
      <View style={styles.progressTrack}>
        <Animated.View style={[styles.progressFill, { transform: [{ scaleX: progressAnim }] }]} />
      </View>

      <View style={{ flex: 1, paddingBottom: keyboardHeight }}>
        <TouchableWithoutFeedback onPress={Keyboard.dismiss} accessible={false}>
          <ScrollView
            ref={scrollRef}
            contentContainerStyle={styles.scroll}
            keyboardShouldPersistTaps="handled"
            // iOS: görgetni lehet nyitott billentyűzettel is, lehúzva a billentyűzetbe zár
            keyboardDismissMode={Platform.OS === "ios" ? "interactive" : "on-drag"}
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
                      {t("inspection.odometer.lastKnown", { km: formatNumber(prevKm) })}
                    </Text>
                  ) : null}
                </View>
              </View>
            )}

            {/* ── KERÉK-LÉPÉSEK (vak bevitel) ── */}
            {currentTarget && (
              <View style={styles.stepBlock}>
                {currentTarget.position in wheelLayout.labels ? (
                  <WheelPositionMap
                    layout={wheelLayout}
                    currentId={currentTarget.position}
                    statusById={Object.fromEntries(
                      targets.map((tg) => [tg.position, hasValue(tg.position) ? "done" : "todo"])
                    )}
                    label={currentTarget.label}
                    onWheelPress={jumpToWheel}
                  />
                ) : (
                  <PulsingWheel />
                )}

                {currentTarget.axleLabel ? (
                  <Text style={styles.axleLabel}>{currentTarget.axleLabel}</Text>
                ) : null}
                <Text style={styles.wheelTitle} accessibilityRole="header">{currentTarget.label}</Text>

                <View style={styles.inputCard}>
                  {/* Gyorsgomb: az előző kerék értékeinek másolása */}
                  {prevWheelHasData ? (
                    <TouchableOpacity style={styles.copyChip} onPress={copyPrevWheel} activeOpacity={0.8}>
                      <MaterialCommunityIcons name="content-copy" size={15} color={NAVY} />
                      <Text style={styles.copyChipText}>{t("inspection.copyPrev")}</Text>
                    </TouchableOpacity>
                  ) : null}

                  <View style={styles.inputCols}>
                    {/* PROFILMÉLYSÉG */}
                    <View style={styles.inputCol}>
                      <Text style={styles.colLabel} nativeID="label-tread">{t("inspection.wheel.tread")}</Text>
                      <View style={[styles.valueBox, errors.mm && styles.inputRowError]}>
                        <TextInput
                          // key: pozíciónként új mező → sosem villan be az előző kerék értéke
                          key={`mm-${currentTarget.position}`}
                          value={measurements[currentTarget.position]?.mm ?? ""}
                          onChangeText={(v) => setField(currentTarget.position, "mm", v)}
                          style={styles.valueInput}
                          keyboardType="decimal-pad"
                          placeholder={t("inspection.wheel.treadPlaceholder")}
                          placeholderTextColor="#94a3b8"
                          accessibilityLabel={`${t("inspection.wheel.tread")} (mm)`}
                          accessibilityLabelledBy="label-tread"
                        />
                        <Text style={styles.valueUnit}>mm</Text>
                      </View>
                      {errors.mm ? <Text style={styles.errorText}>{errors.mm}</Text> : critical.mm ? criticalNote("mm", "mm") : null}
                    </View>

                    {/* NYOMÁS */}
                    <View style={styles.inputCol}>
                      <Text style={styles.colLabel} nativeID="label-pressure">{t("inspection.wheel.pressure")}</Text>
                      <View style={[styles.valueBox, errors.bar && styles.inputRowError]}>
                        <TextInput
                          key={`bar-${currentTarget.position}`}
                          value={measurements[currentTarget.position]?.bar ?? ""}
                          onChangeText={(v) => setField(currentTarget.position, "bar", v)}
                          style={styles.valueInput}
                          keyboardType="decimal-pad"
                          placeholder={t("inspection.wheel.pressurePlaceholder")}
                          placeholderTextColor="#94a3b8"
                          accessibilityLabel={`${t("inspection.wheel.pressure")} (bar)`}
                          accessibilityLabelledBy="label-pressure"
                        />
                        <Text style={styles.valueUnit}>bar</Text>
                      </View>
                      {errors.bar ? <Text style={styles.errorText}>{errors.bar}</Text> : critical.bar ? criticalNote("bar", "bar") : null}
                    </View>
                  </View>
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
                  {t("inspection.summary.odometer", { km: formatNumber(Number(odometer || 0)) })}
                </Text>

                {criticalCount > 0 && (
                  <View style={styles.criticalBanner}>
                    <MaterialCommunityIcons name="alert" size={18} color="#fff" />
                    <Text style={styles.criticalBannerText}>
                      {t("inspection.summary.critical", { count: criticalCount })}
                    </Text>
                  </View>
                )}

                <View style={styles.summaryCard}>
                  {targets.map((t, i) => {
                    const m = measurements[t.position] ?? {};
                    const done = String(m.bar ?? "").trim() && String(m.mm ?? "").trim();
                    const crit = criticalFlags(m, vehicleType);
                    return (
                      <View key={t.position} style={[styles.summaryRow, i > 0 && styles.summaryDivider]}>
                        <MaterialCommunityIcons
                          name={crit.any ? "alert" : done ? "check-circle" : "alert-circle-outline"}
                          size={20}
                          color={crit.any ? CRIT_TEXT : done ? "#16a34a" : "#d97706"}
                        />
                        <Text style={styles.summaryLabel}>{t.label}</Text>
                        <Text style={styles.summaryValue}>
                          <Text style={crit.bar && styles.summaryCritical}>{String(m.bar ?? "—")} bar</Text>
                          {" · "}
                          <Text style={crit.mm && styles.summaryCritical}>{String(m.mm ?? "—")} mm</Text>
                        </Text>
                      </View>
                    );
                  })}
                </View>
              </View>
            )}
          </ScrollView>
        </TouchableWithoutFeedback>

        {/* ALSÓ GOMBSOR – a billentyűzet-magassággal emelt tartalmon belül, hogy a billentyűzet
            fölé emelkedjen (a szám-billentyűzeten nincs „Kész" gomb) */}
        <View style={[styles.footer, { paddingBottom: (keyboardOpen ? 0 : Math.max(insets.bottom, 12)) + 8 }]}>
          {isSummary ? (
            <TouchableOpacity
              style={[styles.primaryBtn, saving && { opacity: 0.6 }]}
              onPress={handleSave}
              disabled={saving}
              activeOpacity={0.85}
              accessibilityRole="button"
            >
              {saving ? (
                <ActivityIndicator color={CTA_TEXT} />
              ) : (
                <>
                  <MaterialCommunityIcons name="content-save-check-outline" size={20} color={CTA_TEXT} />
                  <Text style={styles.primaryBtnText}>{t("inspection.finish")}</Text>
                </>
              )}
            </TouchableOpacity>
          ) : (
            <TouchableOpacity style={styles.primaryBtn} onPress={goNext} activeOpacity={0.85} accessibilityRole="button">
              <Text style={styles.primaryBtnText}>
                {isOdometer
                  ? t("inspection.odometer.start")
                  : currentTarget
                    ? isLastWheel ? t("inspection.wheel.toSummary") : t("inspection.wheel.nextWheel")
                    : t("common.next")}
              </Text>
              <MaterialCommunityIcons name="arrow-right" size={20} color={CTA_TEXT} />
            </TouchableOpacity>
          )}
        </View>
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
    paddingHorizontal: 24,
    paddingTop: 10,
    paddingBottom: 12,
  },
  backBtn: { marginRight: 6, marginLeft: -6 },
  headerTitle: { color: "#fff", fontSize: 22, fontWeight: "800", letterSpacing: 0.3 },
  headerSub: { color: "#9fb3d1", fontSize: 12.5, marginTop: 2 },
  stepCounter: { color: ACCENT, fontSize: 17, fontWeight: "800", fontVariant: ["tabular-nums"] },
  stepCounterTotal: { color: "#5b6b86", fontSize: 14, fontWeight: "700" },

  progressTrack: {
    height: 6,
    backgroundColor: TRACK,
    marginHorizontal: 24,
    borderRadius: 3,
    overflow: "hidden",
    marginBottom: 6,
  },
  // teljes szélesség, a kitöltést a scaleX adja (bal szélről)
  progressFill: { height: "100%", width: "100%", backgroundColor: ACCENT, borderRadius: 3, transformOrigin: "left" },

  // bőséges alsó hely, hogy a kritikus-érték doboz ne lógjon a gombsáv alá
  scroll: { paddingHorizontal: 24, paddingTop: 16, paddingBottom: 48 },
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
  stepTitle: { color: "#fff", fontSize: 24, fontWeight: "800", textAlign: "center", letterSpacing: 0.2 },
  stepHint: { color: "#9fb3d1", fontSize: 13.5, textAlign: "center", marginTop: 8, lineHeight: 19, paddingHorizontal: 10 },

  // Kerék-lépés felirata (a kerékjelölő alatt)
  axleLabel: { color: ACCENT, fontSize: 11, fontWeight: "700", letterSpacing: 1.4, textAlign: "center", marginTop: 18 },
  wheelTitle: { color: "#fff", fontSize: 24, fontWeight: "800", textAlign: "center", marginTop: 4 },

  // Fehér beviteli kártya (Master téma)
  inputCard: {
    width: "100%",
    backgroundColor: "#fff",
    borderRadius: 22,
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
  input: { flex: 1, fontSize: 20, fontWeight: "700", color: NAVY },
  unit: { fontSize: 15, color: "#94a3b8", fontWeight: "700", marginLeft: 6 },
  // Kerék-lépés: két oszlop (profilmélység · nyomás)
  inputCols: { flexDirection: "row", gap: 14 },
  inputCol: { flex: 1 },
  colLabel: { color: "#64748b", fontSize: 11.5, fontWeight: "800", textTransform: "uppercase", letterSpacing: 0.6, marginBottom: 8 },
  valueBox: {
    flexDirection: "row",
    alignItems: "center",
    height: 50,
    backgroundColor: "#F3F5F8",
    borderWidth: 1.5,
    borderColor: "#E1E6EE",
    borderRadius: 14,
    paddingHorizontal: 12,
  },
  valueInput: { flex: 1, minWidth: 0, fontSize: 20, fontWeight: "700", color: NAVY, paddingVertical: 0 },
  valueUnit: { fontSize: 14, color: "#94a3b8", fontWeight: "700", marginLeft: 4 },
  copyChip: {
    flexDirection: "row", alignItems: "center", gap: 6,
    alignSelf: "flex-start",
    paddingHorizontal: 12, paddingVertical: 7, borderRadius: 999,
    backgroundColor: "#eef2f7", borderWidth: 1, borderColor: "#dbe4ee",
    marginBottom: 14,
  },
  copyChipText: { color: NAVY, fontSize: 13, fontWeight: "700" },
  errorText: { color: CRIT, fontSize: 12.5, fontWeight: "600", marginTop: 6 },
  criticalNote: {
    flexDirection: "row", alignItems: "center", gap: 6, marginTop: 8,
    backgroundColor: "#fee2e2", borderRadius: 10, paddingVertical: 7, paddingHorizontal: 10,
  },
  criticalNoteText: { flex: 1, color: CRIT_TEXT, fontSize: 12.5, fontWeight: "700" },
  criticalBanner: {
    width: "100%", flexDirection: "row", alignItems: "center", gap: 8,
    backgroundColor: CRIT_TEXT, borderRadius: 14, paddingVertical: 10, paddingHorizontal: 14, marginTop: 12,
  },
  criticalBannerText: { flex: 1, color: "#fff", fontSize: 13.5, fontWeight: "700" },
  summaryCritical: { color: CRIT_TEXT, fontWeight: "800" },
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
    paddingHorizontal: 24,
    paddingTop: 12,
    borderTopWidth: 1,
    borderTopColor: TRACK,
  },
  primaryBtn: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 8,
    backgroundColor: ACCENT,
    height: 56,
    borderRadius: 16,
  },
  primaryBtnText: { color: CTA_TEXT, fontSize: 17, fontWeight: "800", letterSpacing: 0.2 },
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
