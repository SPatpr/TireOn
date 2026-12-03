// =============================================================
// Gumi hozzáadása képernyő – MINIMALIZÁLT
//
// Mezők: Gyártó/Típus, Gyári szám, Nyomás (bar), Profilmélység (mm).
//
// route.params: vehicleId, plateNumber, position?, vehicleType?, axleCount?
// =============================================================

import { MaterialCommunityIcons } from "@expo/vector-icons";
import { useRef, useState } from "react";
import {
  ActivityIndicator,
  Alert,
  KeyboardAvoidingView,
  Platform,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from "react-native";
import { useAndroidKeyboardPadding } from "../lib/useKeyboardHeight";
import { SafeAreaView } from "react-native-safe-area-context";
import { addNewTire } from "../api/tireAPI";
import { DEFAULT_TIRE_LIMITS, validateTireValues } from "../lib/tireLimits";
import { getTrailerLayout } from "./tires/components/TrailerBlueprint";
import { friendlyMessage } from "../lib/errorMessages";
import { useTranslation } from "react-i18next";
import { wheelPositionText } from "../lib/positionLabel";

// Pozíció-rács: a feliratok a közös, nyelvfüggő pozíció-szövegből jönnek
// (FIX-67) – a kerékrajzzal és a méréssel egyezően (RL1/RR2 = külső, RL2/RR1 =
// belső; korábban itt fordítva szerepelt). Két sorba tördelve a rácsgombhoz.
const TRUCK_CODES = ["FL", "FR", "RL1", "RL2", "RR1", "RR2"];
const CAR_CODES = ["FL", "FR", "RL", "RR"];
const gridLabel = (code) => {
  const text = wheelPositionText(code);
  return text.includes(" · ") ? text.replace(" · ", "\n") : text.replace(" ", "\n");
};

// Pótkocsinál a pozíciók a tengelyszámból generálódnak (1/2/3 tengely).
const getPositionsFor = (vehicleType, axleSpec, twinWheels = false) => {
  if ((vehicleType ?? "").startsWith("trailer")) {
    return Object.keys(getTrailerLayout(axleSpec, twinWheels).labels).map((id) => ({ id, label: gridLabel(id) }));
  }
  return (vehicleType === "car" ? CAR_CODES : TRUCK_CODES).map((id) => ({ id, label: gridLabel(id) }));
};

// Belső érték (a megjelenített felirat fordított: Egyéb / Other)
const OTHER_BRAND = "Egyéb";
const BRANDS = [
  "Michelin", "Continental", "Bridgestone",
  "Goodyear", "Pirelli", "Hankook",
  "Yokohama", "Kumho", OTHER_BRAND,
];

const DARK = "#0A2342";

const AddTireScreen = ({ navigation, route }) => {
  const { t } = useTranslation();
  // Androidon (edge-to-edge) a rendszer nem méretezi át az ablakot → saját emelés (FIX-69)
  const androidKeyboard = useAndroidKeyboardPadding();
  const vehicleId   = route?.params?.vehicleId   ?? null;
  const plateNumber = route?.params?.plateNumber ?? "Ismeretlen";
  const initPos     = route?.params?.position    ?? null;
  const vehicleType = route?.params?.vehicleType ?? null;
  const axleCount   = route?.params?.axleCount ?? 2;
  const twinWheels  = !!route?.params?.twinWheels;
  const axleConfig  = route?.params?.axleConfig ?? null;
  const POSITIONS   = getPositionsFor(vehicleType, axleConfig ?? axleCount, twinWheels);

  const [position,     setPosition]     = useState(initPos);
  const [brand,        setBrand]        = useState("");
  const [customBrand,  setCustomBrand]  = useState("");
  const [model,        setModel]        = useState("");
  const [serialNumber, setSerialNumber] = useState("");
  const [treadMm,      setTreadMm]      = useState("");
  const [pressureBar,  setPressureBar]  = useState("");
  const [isSaving,     setIsSaving]     = useState(false);
  const scrollRef = useRef(null);

  const handleSave = async () => {
    if (!vehicleId) {
      Alert.alert(t("common.error"), t("addTire.missingVehicle"));
      return;
    }
    if (!position) {
      Alert.alert(t("addTire.missingData"), t("addTire.pickPosition"));
      return;
    }
    if (!treadMm && !pressureBar) {
      Alert.alert(t("addTire.missingData"), t("addTire.needValue"));
      return;
    }

    const { valid, errors } = validateTireValues({ pressureBar, treadMm }, DEFAULT_TIRE_LIMITS);
    if (!valid) {
      Alert.alert(t("addTire.invalidValue"), errors.pressure || errors.tread);
      return;
    }

    setIsSaving(true);
    try {
      const effectiveBrand = brand === OTHER_BRAND ? customBrand : brand;
      await addNewTire(vehicleId, {
        position,
        brand:        effectiveBrand || null,
        model:        model          || null,
        serialNumber: serialNumber   || null,
        treadMm:      treadMm        || null,
        pressureBar:  pressureBar    || null,
      });

      Alert.alert(
        t("addTire.savedTitle"),
        t("addTire.savedBody", { brand: effectiveBrand || t("addTire.tireFallback"), pos: wheelPositionText(position) }),
        [{ text: "OK", onPress: () => navigation?.goBack() }],
      );
    } catch (err) {
      Alert.alert(t("addTire.saveError"), friendlyMessage(err, "tire.create"));
    } finally {
      setIsSaving(false);
    }
  };

  return (
    <SafeAreaView style={styles.screen}>
      <KeyboardAvoidingView
        style={{ flex: 1, paddingBottom: androidKeyboard }}
        behavior={Platform.OS === "ios" ? "padding" : undefined}
      >
        {/* FEJLÉC */}
        <View style={styles.header}>
          <TouchableOpacity onPress={() => navigation?.goBack()} style={styles.backBtn}>
            <MaterialCommunityIcons name="chevron-left" size={32} color="white" />
          </TouchableOpacity>
          <View style={styles.headerText}>
            <Text style={styles.headerTitle}>{t("addTire.title")}</Text>
            <Text style={styles.headerSub}>{plateNumber}</Text>
          </View>
        </View>

        <ScrollView
          ref={scrollRef}
          style={styles.scroll}
          contentContainerStyle={styles.scrollContent}
          keyboardShouldPersistTaps="handled"
          showsVerticalScrollIndicator={false}
        >
          {/* ── POZÍCIÓ VÁLASZTÓ ── */}
          <View style={styles.card}>
            <Text style={styles.cardTitle}>{t("addTire.position")} <Text style={styles.required}>*</Text></Text>
            <View style={styles.positionGrid}>
              {POSITIONS.map((p) => (
                <TouchableOpacity
                  key={p.id}
                  style={[styles.posBtn, position === p.id && styles.posBtnActive]}
                  onPress={() => setPosition(p.id)}
                  activeOpacity={0.75}
                >
                  <Text style={[styles.posBtnId, position === p.id && styles.posBtnIdActive]}>{p.id}</Text>
                  <Text style={[styles.posBtnLabel, position === p.id && styles.posBtnLabelActive]} numberOfLines={2}>
                    {p.label}
                  </Text>
                </TouchableOpacity>
              ))}
            </View>
          </View>

          {/* ── GUMI ADATAI ── */}
          <View style={styles.card}>
            <Text style={styles.cardTitle}>{t("addTire.tireData")}</Text>

            {/* Gyártó */}
            <Text style={styles.fieldLabel}>{t("addTire.brand")}</Text>
            <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.chipRow}>
              {BRANDS.map((b) => (
                <TouchableOpacity
                  key={b}
                  style={[styles.chip, brand === b && styles.chipActive]}
                  onPress={() => setBrand(b)}
                >
                  <Text style={[styles.chipText, brand === b && styles.chipTextActive]}>{b === OTHER_BRAND ? t("addTire.other") : b}</Text>
                </TouchableOpacity>
              ))}
            </ScrollView>
            {brand === OTHER_BRAND && (
              <TextInput
                style={[styles.textInput, { marginTop: 6 }]}
                value={customBrand}
                onChangeText={setCustomBrand}
                placeholder={t("addTire.brandName")}
                placeholderTextColor="#94a3b8"
              />
            )}

            {/* Típus / Modell */}
            <Text style={styles.fieldLabel}>{t("addTire.model")}</Text>
            <TextInput
              style={styles.textInput}
              value={model}
              onChangeText={setModel}
              placeholder={t("addTire.modelPh")}
              placeholderTextColor="#94a3b8"
            />

            {/* Gyári szám */}
            <Text style={styles.fieldLabel}>{t("addTire.serial")}</Text>
            <TextInput
              style={styles.textInput}
              value={serialNumber}
              onChangeText={setSerialNumber}
              placeholder={t("addTire.serialPh")}
              placeholderTextColor="#94a3b8"
              autoCapitalize="characters"
            />
          </View>

          {/* ── MÉRT ÉRTÉKEK ── */}
          <View style={styles.card}>
            <Text style={styles.cardTitle}>{t("addTire.measured")} <Text style={styles.required}>*</Text></Text>
            <Text style={styles.cardSubtitle}>{t("addTire.atLeastOne")}</Text>

            <View style={styles.measureRow}>
              <View style={styles.measureField}>
                <Text style={styles.fieldLabel}>{t("addTire.tread")}</Text>
                <View style={styles.measureInput}>
                  <TextInput
                    style={styles.measureTextInput}
                    value={treadMm}
                    onChangeText={setTreadMm}
                    placeholder="8.5"
                    placeholderTextColor="#94a3b8"
                    keyboardType="decimal-pad"
                  />
                  <Text style={styles.unit}>mm</Text>
                </View>
              </View>

              <View style={styles.measureField}>
                <Text style={styles.fieldLabel}>{t("addTire.pressure")}</Text>
                <View style={styles.measureInput}>
                  <TextInput
                    style={styles.measureTextInput}
                    value={pressureBar}
                    onChangeText={setPressureBar}
                    placeholder="9.0"
                    placeholderTextColor="#94a3b8"
                    keyboardType="decimal-pad"
                  />
                  <Text style={styles.unit}>bar</Text>
                </View>
              </View>
            </View>
          </View>

          <View style={{ height: 12 }} />
        </ScrollView>

        {/* ── STICKY MENTÉS FOOTER – mindig elérhető, nem kell elgörgetni ── */}
        <View style={styles.footer}>
          <TouchableOpacity
            style={[styles.saveBtn, isSaving && styles.saveBtnDisabled]}
            onPress={handleSave}
            disabled={isSaving}
            activeOpacity={0.8}
          >
            {isSaving ? (
              <ActivityIndicator color="white" size="small" />
            ) : (
              <>
                <MaterialCommunityIcons name="content-save" size={20} color="white" />
                <Text style={styles.saveBtnText}>{t("addTire.save")}</Text>
              </>
            )}
          </TouchableOpacity>
        </View>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
};

export default AddTireScreen;

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: DARK },
  header: {
    flexDirection: "row",
    alignItems: "center",
    paddingHorizontal: 16,
    paddingTop: 8,
    paddingBottom: 14,
    borderBottomWidth: 1,
    borderBottomColor: "rgba(255,255,255,0.04)",
  },
  backBtn: { marginRight: 10 },
  headerText: { flex: 1 },
  headerTitle: { color: "white", fontSize: 22, fontWeight: "700" },
  headerSub: { color: "#475569", fontSize: 11, textTransform: "uppercase", letterSpacing: 1.5, marginTop: 2 },
  scroll: { flex: 1 },
  scrollContent: { padding: 16, gap: 14 },
  card: {
    backgroundColor: "#ffffff",
    borderRadius: 16,
    padding: 18,
    shadowColor: "#000",
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.12,
    shadowRadius: 8,
    elevation: 3,
    gap: 10,
  },
  cardTitle: { fontSize: 15, fontWeight: "700", color: "#0A2342", marginBottom: 2 },
  cardSubtitle: { fontSize: 12, color: "#64748b", marginTop: -6 },
  positionGrid: { flexDirection: "row", flexWrap: "wrap", gap: 8 },
  posBtn: {
    width: "30%",
    flexGrow: 1,
    alignItems: "center",
    paddingVertical: 10,
    borderRadius: 10,
    borderWidth: 1.5,
    borderColor: "#e2e8f0",
    backgroundColor: "#f8fafc",
  },
  posBtnActive: { borderColor: "#0A2342", backgroundColor: "#0A2342" },
  posBtnId: { fontSize: 16, fontWeight: "800", color: "#0A2342", letterSpacing: 0.5 },
  posBtnIdActive: { color: "white" },
  posBtnLabel: { fontSize: 10, color: "#64748b", textAlign: "center", lineHeight: 14, marginTop: 2 },
  posBtnLabelActive: { color: "rgba(255,255,255,0.75)" },
  chipRow: { flexDirection: "row", gap: 8, paddingVertical: 2 },
  chip: {
    paddingHorizontal: 14,
    paddingVertical: 8,
    borderRadius: 20,
    borderWidth: 1.5,
    borderColor: "#e2e8f0",
    backgroundColor: "#f8fafc",
  },
  chipActive: { borderColor: "#0A2342", backgroundColor: "#0A2342" },
  chipText: { fontSize: 13, color: "#475569", fontWeight: "600" },
  chipTextActive: { color: "white" },
  fieldLabel: { fontSize: 13, fontWeight: "600", color: "#64748b", marginBottom: 4, marginTop: 6 },
  textInput: {
    borderWidth: 1.5,
    borderColor: "#e2e8f0",
    borderRadius: 10,
    paddingHorizontal: 14,
    paddingVertical: 11,
    fontSize: 15,
    color: "#0A2342",
    backgroundColor: "#f8fafc",
  },
  inputRow: { flexDirection: "row", gap: 8, alignItems: "center" },
  measureRow: { flexDirection: "row", gap: 12 },
  measureField: { flex: 1, gap: 4 },
  measureInput: {
    flexDirection: "row",
    alignItems: "center",
    borderWidth: 1.5,
    borderColor: "#e2e8f0",
    borderRadius: 10,
    backgroundColor: "#f8fafc",
    paddingHorizontal: 14,
    height: 48,
  },
  measureTextInput: { flex: 1, fontSize: 18, fontWeight: "700", color: "#0A2342" },
  unit: { fontSize: 14, color: "#94a3b8", fontWeight: "600", marginLeft: 4 },
  // Sticky footer – a görgethető tartalom alatt fixen, mindig elérhető
  footer: {
    paddingHorizontal: 16,
    paddingTop: 10,
    paddingBottom: 16,
    borderTopWidth: 1,
    borderTopColor: "rgba(255,255,255,0.06)",
    backgroundColor: DARK,
  },
  // Sötét (navy) háttéren ülő gomb → FAB tónus (#1e3a5f), hogy kiemelkedjen
  saveBtn: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 8,
    backgroundColor: "#1e3a5f",
    height: 54,
    borderRadius: 15,
    shadowColor: "#000",
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.35,
    shadowRadius: 8,
    elevation: 5,
  },
  saveBtnDisabled: { opacity: 0.55 },
  saveBtnText: { color: "white", fontSize: 17, fontWeight: "700" },
  required: { color: "#ef4444" },
});
