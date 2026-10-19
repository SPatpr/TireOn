import { MaterialCommunityIcons } from "@expo/vector-icons";
import * as ImagePicker from "expo-image-picker";
import { useEffect, useState } from "react";
import {
  Alert,
  Image,
  StyleSheet,
  Switch,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from "react-native";
import { DEFAULT_TIRE_LIMITS, validateTireValues } from "../lib/tireLimits";
import { STATUS_TRIAD } from "../theme/status";
import BottomSheet from "./BottomSheet";

// Fehér kártyán → a triád "solid" változata (azonos HUE, mint a blueprint LED-ek)
const STATUS_OPTIONS = [
  { value: "good",     label: "Megfelelő", color: STATUS_TRIAD.good.solid,     bg: STATUS_TRIAD.good.bg },
  { value: "warning",  label: "Figyelem",  color: STATUS_TRIAD.warning.solid,  bg: STATUS_TRIAD.warning.bg },
  { value: "critical", label: "Kritikus",  color: STATUS_TRIAD.critical.solid, bg: STATUS_TRIAD.critical.bg },
];

const TireStatsModal = ({ visible, onClose, tire, onSave, isSaving, limits = DEFAULT_TIRE_LIMITS, readOnly = false, onRotate = null }) => {
  const [pressure, setPressure] = useState("");
  const [tread,    setTread]    = useState("");
  const [status,   setStatus]   = useState("good");
  const [errors,   setErrors]   = useState({});
  const [hasDamage,   setHasDamage]   = useState(false);
  const [damagePhoto, setDamagePhoto] = useState(null); // { uri, base64 }

  useEffect(() => {
    if (tire) {
      setPressure(tire.pressure != null ? String(tire.pressure) : "");
      setTread(tire.tread       != null ? String(tire.tread)    : "");
      setStatus(tire.status ?? "good");
      setErrors({});
      setHasDamage(!!tire.has_damage);
      setDamagePhoto(null);
    }
  }, [tire, visible]);

  // Sérülés-fotó kamerából vagy galériából
  const pickDamagePhoto = () => {
    Alert.alert("Sérülés fotó", "Honnan töltöd fel?", [
      { text: "Kamera", onPress: () => launchDamage("camera") },
      { text: "Galéria", onPress: () => launchDamage("library") },
      { text: "Mégse", style: "cancel" },
    ]);
  };

  const launchDamage = async (source) => {
    try {
      const perm = source === "camera"
        ? await ImagePicker.requestCameraPermissionsAsync()
        : await ImagePicker.requestMediaLibraryPermissionsAsync();
      if (!perm.granted) { Alert.alert("Hiba", "Nincs engedély a kamerához/galériához."); return; }
      const res = source === "camera"
        ? await ImagePicker.launchCameraAsync({ quality: 0.7, base64: true, allowsEditing: true })
        : await ImagePicker.launchImageLibraryAsync({ quality: 0.7, base64: true, allowsEditing: true });
      if (!res.canceled && res.assets?.length) {
        setDamagePhoto({ uri: res.assets[0].uri, base64: res.assets[0].base64 });
      }
    } catch {
      Alert.alert("Hiba", "Nem sikerült a kép kiválasztása.");
    }
  };

  const handleSave = () => {
    if (!tire) return;
    // Kliensoldali tartomány-validáció (a járműtípus limitjei alapján)
    const { valid, errors: rangeErrors } = validateTireValues({ pressureBar: pressure, treadMm: tread }, limits);
    if (!valid) {
      setErrors(rangeErrors);
      return;
    }
    onSave({
      id: tire.id,
      pressure,
      tread,
      status,
      hasDamage,
      damageBase64: hasDamage ? damagePhoto?.base64 ?? null : null,
    });
  };

  return (
    <BottomSheet visible={visible} onClose={onClose} scroll>
      <View style={styles.content}>
          {/* FEJLÉC */}
          <View style={styles.header}>
            <Text style={styles.title}>{readOnly ? "Kerék állapota" : "Kerék adatai"}</Text>
            <TouchableOpacity onPress={onClose} style={styles.closeBtn} hitSlop={12}>
              <Text style={styles.closeX}>✕</Text>
            </TouchableOpacity>
          </View>

          {/* NYOMÁS */}
          <View style={styles.row}>
            <Text style={styles.label}>Nyomás:</Text>
            <View style={[styles.inputWrapper, errors.pressure && styles.inputWrapperError]}>
              <TextInput
                value={String(pressure)}
                onChangeText={(v) => { setPressure(v); setErrors((e) => ({ ...e, pressure: undefined })); }}
                style={styles.input}
                keyboardType="decimal-pad"
                placeholder="pl. 9.2"
                placeholderTextColor="#adb5bd"
                editable={!readOnly}
              />
              <Text style={styles.unit}>bar</Text>
            </View>
          </View>
          {errors.pressure ? <Text style={styles.errorText}>{errors.pressure}</Text> : null}

          {/* FUTÓFELÜLET */}
          <View style={styles.row}>
            <Text style={styles.label}>Futófelület:</Text>
            <View style={[styles.inputWrapper, errors.tread && styles.inputWrapperError]}>
              <TextInput
                value={String(tread)}
                onChangeText={(v) => { setTread(v); setErrors((e) => ({ ...e, tread: undefined })); }}
                style={styles.input}
                keyboardType="decimal-pad"
                placeholder="pl. 8"
                placeholderTextColor="#adb5bd"
                editable={!readOnly}
              />
              <Text style={styles.unit}>mm</Text>
            </View>
          </View>
          {errors.tread ? <Text style={styles.errorText}>{errors.tread}</Text> : null}

          {/* FUTÁSTELJESÍTMÉNY – csak olvasható; a Delta-elosztó trigger tölti */}
          {tire?.mileage != null && (
            <View style={styles.mileageRow}>
              <MaterialCommunityIcons name="road-variant" size={18} color="#64748b" />
              <Text style={styles.mileageLabel}>Futásteljesítmény</Text>
              <Text style={styles.mileageValue}>
                {Number(tire.mileage).toLocaleString("hu-HU")} km
              </Text>
            </View>
          )}

          {/* STÁTUSZ */}
          <Text style={styles.statusLabel}>Állapot</Text>
          <View style={styles.statusRow}>
            {STATUS_OPTIONS.map((opt) => {
              const isActive = status === opt.value;
              return (
                <TouchableOpacity
                  key={opt.value}
                  onPress={() => !readOnly && setStatus(opt.value)}
                  disabled={readOnly}
                  style={[
                    styles.statusBtn,
                    { borderColor: opt.color },
                    isActive && { backgroundColor: opt.bg },
                    readOnly && !isActive && { opacity: 0.4 },
                  ]}
                >
                  <View style={[styles.statusDot, { backgroundColor: opt.color }]} />
                  <Text style={[styles.statusBtnText, { color: isActive ? opt.color : "#94a3b8" }]}>
                    {opt.label}
                  </Text>
                </TouchableOpacity>
              );
            })}
          </View>

          {/* ── SÉRÜLÉS-JELENTÉS (feltételes) ── */}
          {!readOnly && (
            <>
              <View style={styles.damageRow}>
                <View style={{ flex: 1 }}>
                  <Text style={styles.damageTitle}>Sérülés észlelhető</Text>
                  <Text style={styles.damageSub}>Szövethiba, szálszakadás, vágás</Text>
                </View>
                <Switch
                  value={hasDamage}
                  onValueChange={setHasDamage}
                  trackColor={{ false: "#cbd5e1", true: "#dc2626" }}
                  thumbColor="#ffffff"
                  ios_backgroundColor="#cbd5e1"
                />
              </View>

              {hasDamage && (
                <View style={styles.damageBox}>
                  <TouchableOpacity style={styles.damageBtn} onPress={pickDamagePhoto} activeOpacity={0.8}>
                    <MaterialCommunityIcons name="camera-plus-outline" size={20} color="#dc2626" />
                    <Text style={styles.damageBtnText}>
                      {damagePhoto ? "Másik fénykép választása" : "Fénykép feltöltése a sérülésről"}
                    </Text>
                  </TouchableOpacity>
                  {damagePhoto && (
                    <View style={styles.damagePreview}>
                      <Image source={{ uri: damagePhoto.uri }} style={styles.damageImg} resizeMode="cover" />
                      <TouchableOpacity style={styles.damageRemove} onPress={() => setDamagePhoto(null)}>
                        <MaterialCommunityIcons name="close-circle" size={22} color="#ef4444" />
                      </TouchableOpacity>
                    </View>
                  )}
                </View>
              )}
            </>
          )}

          {/* Read-only: ha van bejelentett sérülés, jelezzük */}
          {readOnly && tire?.has_damage && (
            <View style={styles.damageReadonly}>
              <MaterialCommunityIcons name="alert-octagon-outline" size={18} color="#dc2626" />
              <Text style={styles.damageReadonlyText}>Sérülés jelentve erre a kerékre</Text>
            </View>
          )}

          {/* KERÉKFORGATÁS – "buta" modal: csak visszaszól a szülőnek,
              a pozíció-választót és az API-hívást a TiresScreen intézi */}
          {!readOnly && onRotate && (
            <TouchableOpacity
              style={styles.rotateBtn}
              onPress={() => onRotate(tire?.id)}
              disabled={isSaving}
              activeOpacity={0.8}
            >
              <MaterialCommunityIcons name="rotate-3d-variant" size={19} color="#0A2342" />
              <Text style={styles.rotateBtnText}>Kerék forgatása / Áthelyezése</Text>
            </TouchableOpacity>
          )}

          {/* MENTÉS – sofőr (read-only) nézetben elrejtve */}
          {readOnly ? (
            <View style={styles.readOnlyNote}>
              <Text style={styles.readOnlyNoteText}>
                Csak megtekintés – a módosításhoz menedzseri jogosultság szükséges.
              </Text>
            </View>
          ) : (
            <TouchableOpacity
              style={[styles.saveBtn, isSaving && styles.saveBtnDisabled]}
              onPress={handleSave}
              disabled={isSaving}
            >
              <Text style={styles.saveBtnText}>
                {isSaving ? "Mentés..." : "Változtatások mentése"}
              </Text>
            </TouchableOpacity>
          )}
      </View>
    </BottomSheet>
  );
};

export default TireStatsModal;

const styles = StyleSheet.create({
  content: { paddingBottom: 8 },
  header: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    marginBottom: 24,
  },
  title: {
    fontSize: 20,
    fontWeight: "bold",
    color: "#0A2342",
  },
  closeBtn: {
    width: 28,
    height: 28,
    borderRadius: 14,
    backgroundColor: "#f1f5f9",
    alignItems: "center",
    justifyContent: "center",
  },
  closeX: {
    fontSize: 14,
    color: "#64748b",
    fontWeight: "700",
  },
  row: {
    flexDirection: "row",
    alignItems: "center",
    marginBottom: 14,
  },
  label: {
    width: 100,
    fontSize: 15,
    color: "#64748b",
    fontWeight: "500",
  },
  inputWrapper: {
    flex: 1,
    flexDirection: "row",
    alignItems: "center",
    borderWidth: 1,
    borderColor: "#e2e8f0",
    borderRadius: 10,
    backgroundColor: "#f8fafc",
    paddingHorizontal: 12,
    height: 44,
  },
  input: {
    flex: 1,
    fontSize: 16,
    color: "#0A2342",
  },
  unit: {
    fontSize: 14,
    color: "#94a3b8",
    fontWeight: "600",
    marginLeft: 6,
  },
  inputWrapperError: {
    borderColor: "#dc2626",
    backgroundColor: "rgba(220,38,38,0.05)",
  },
  errorText: {
    color: "#dc2626",
    fontSize: 12,
    fontWeight: "600",
    marginTop: -6,
    marginBottom: 10,
  },
  readOnlyNote: {
    backgroundColor: "#f1f5f9",
    borderRadius: 12,
    paddingVertical: 14,
    paddingHorizontal: 16,
  },
  readOnlyNoteText: {
    color: "#64748b",
    fontSize: 13,
    fontWeight: "600",
    textAlign: "center",
  },
  mileageRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    paddingVertical: 10,
    paddingHorizontal: 12,
    borderRadius: 12,
    backgroundColor: "#f1f5f9",
    marginTop: 4,
    marginBottom: 4,
  },
  mileageLabel: { flex: 1, fontSize: 13.5, color: "#64748b", fontWeight: "600" },
  mileageValue: { fontSize: 15, color: "#0A2342", fontWeight: "800", fontVariant: ["tabular-nums"] },
  statusLabel: {
    fontSize: 12,
    color: "#94a3b8",
    fontWeight: "600",
    textTransform: "uppercase",
    letterSpacing: 0.5,
    marginBottom: 10,
    marginTop: 4,
  },
  statusRow: {
    flexDirection: "row",
    gap: 8,
    marginBottom: 20,
  },
  statusBtn: {
    flex: 1,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    paddingVertical: 10,
    borderRadius: 12,
    borderWidth: 1.5,
    backgroundColor: "white",
    gap: 5,
  },
  statusDot: {
    width: 7,
    height: 7,
    borderRadius: 3.5,
  },
  statusBtnText: {
    fontSize: 11,
    fontWeight: "700",
    letterSpacing: 0.2,
  },
  // Sérülés-jelentés
  damageRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    paddingVertical: 8,
    paddingHorizontal: 12,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: "#fecaca",
    backgroundColor: "rgba(220,38,38,0.04)",
    marginBottom: 12,
  },
  damageTitle: { fontSize: 14, fontWeight: "800", color: "#0A2342" },
  damageSub: { fontSize: 11, color: "#94a3b8", marginTop: 1 },
  damageBox: { marginBottom: 16, gap: 10 },
  damageBtn: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 8,
    height: 48,
    borderRadius: 12,
    borderWidth: 1.5,
    borderColor: "#dc2626",
    backgroundColor: "rgba(220,38,38,0.06)",
  },
  damageBtnText: { color: "#dc2626", fontSize: 14, fontWeight: "700" },
  damagePreview: { position: "relative", borderRadius: 12, overflow: "hidden" },
  damageImg: { width: "100%", height: 160 },
  damageRemove: { position: "absolute", top: 8, right: 8, backgroundColor: "white", borderRadius: 11 },
  damageReadonly: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    paddingVertical: 12,
    paddingHorizontal: 14,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: "#fecaca",
    backgroundColor: "rgba(220,38,38,0.06)",
    marginBottom: 14,
  },
  damageReadonlyText: { color: "#dc2626", fontSize: 13, fontWeight: "700" },
  rotateBtn: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 8,
    height: 48,
    borderRadius: 12,
    borderWidth: 1.5,
    borderColor: "#0A2342",
    backgroundColor: "rgba(10,35,66,0.05)",
    marginBottom: 12,
  },
  rotateBtnText: { color: "#0A2342", fontSize: 14, fontWeight: "700" },
  saveBtn: {
    backgroundColor: "#0A2342",
    height: 50,
    borderRadius: 12,
    justifyContent: "center",
    alignItems: "center",
  },
  saveBtnDisabled: {
    opacity: 0.6,
  },
  saveBtnText: {
    color: "white",
    fontSize: 16,
    fontWeight: "bold",
  },
});
