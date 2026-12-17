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
import BottomSheet from "./BottomSheet";
import { useTranslation } from "react-i18next";
import { formatDate, formatNumber } from "../lib/format";
import { dotCode } from "../lib/dotCode";

const TireStatsModal = ({ visible, onClose, tire, onSave, isSaving, limits = DEFAULT_TIRE_LIMITS, readOnly = false, onRotate = null }) => {
  const { t } = useTranslation();
  const [pressure, setPressure] = useState("");
  const [tread,    setTread]    = useState("");
  const [errors,   setErrors]   = useState({});
  const [hasDamage,   setHasDamage]   = useState(false);
  const [damagePhoto, setDamagePhoto] = useState(null); // { uri, base64 }

  useEffect(() => {
    if (tire) {
      setPressure(tire.pressure != null ? String(tire.pressure) : "");
      setTread(tire.tread       != null ? String(tire.tread)    : "");
      setErrors({});
      setHasDamage(!!tire.has_damage);
      setDamagePhoto(null);
    }
  }, [tire, visible]);

  // Sérülés-fotó kamerából vagy galériából
  const pickDamagePhoto = () => {
    Alert.alert(t("tireSheet.damagePhoto"), t("tireSheet.uploadFrom"), [
      { text: t("tireSheet.camera"), onPress: () => launchDamage("camera") },
      { text: t("tireSheet.gallery"), onPress: () => launchDamage("library") },
      { text: t("common.cancel"), style: "cancel" },
    ]);
  };

  const launchDamage = async (source) => {
    try {
      const perm = source === "camera"
        ? await ImagePicker.requestCameraPermissionsAsync()
        : await ImagePicker.requestMediaLibraryPermissionsAsync();
      if (!perm.granted) { Alert.alert(t("common.error"), t("tireSheet.noPermission")); return; }
      const res = source === "camera"
        ? await ImagePicker.launchCameraAsync({ quality: 0.7, base64: true, allowsEditing: true })
        : await ImagePicker.launchImageLibraryAsync({ quality: 0.7, base64: true, allowsEditing: true });
      if (!res.canceled && res.assets?.length) {
        setDamagePhoto({ uri: res.assets[0].uri, base64: res.assets[0].base64 });
      }
    } catch {
      Alert.alert(t("common.error"), t("tireSheet.pickFailed"));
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
      hasDamage,
      damageBase64: hasDamage ? damagePhoto?.base64 ?? null : null,
    });
  };

  const infoRows = [
    [t("tireSheet.infoTire"), [tire?.brand, tire?.model].filter(Boolean).join(" ")],
    [t("tireSheet.infoSize"), tire?.size],
    [t("tireSheet.infoSerial"), tire?.serial],
    ["DOT", dotCode(tire?.dot)],
    [t("tireSheet.infoLastInspection"), tire?.lastInspection ? formatDate(tire.lastInspection) : null],
  ].filter(([, v]) => v);

  return (
    <BottomSheet visible={visible} onClose={onClose} scroll>
      <View style={styles.content}>
          {/* FEJLÉC */}
          <View style={styles.header}>
            <View style={{ flex: 1 }}>
              <Text style={styles.title}>{readOnly ? t("tireSheet.titleReadonly") : t("tireSheet.titleEdit")}</Text>
              {tire?.position ? <Text style={styles.positionText}>{tire.position}</Text> : null}
            </View>
            <TouchableOpacity onPress={onClose} style={styles.closeBtn} hitSlop={12}>
              <Text style={styles.closeX}>✕</Text>
            </TouchableOpacity>
          </View>

          {/* AZONOSÍTÓ ADATOK (FIX-33) – csak ami ki van töltve */}
          {infoRows.length > 0 && (
            <View style={styles.infoCard}>
              {infoRows.map(([label, value]) => (
                <View key={label} style={styles.infoRow}>
                  <Text style={styles.infoLabel}>{label}</Text>
                  <Text style={styles.infoValue} numberOfLines={1}>{value}</Text>
                </View>
              ))}
            </View>
          )}

          {/* NYOMÁS */}
          <View style={styles.row}>
            <Text style={styles.label}>{t("tireSheet.pressure")}</Text>
            <View style={[styles.inputWrapper, errors.pressure && styles.inputWrapperError]}>
              <TextInput
                value={String(pressure)}
                onChangeText={(v) => { setPressure(v); setErrors((e) => ({ ...e, pressure: undefined })); }}
                style={styles.input}
                keyboardType="decimal-pad"
                placeholder={t("tireSheet.pressurePh")}
                placeholderTextColor="#adb5bd"
                editable={!readOnly}
              />
              <Text style={styles.unit}>bar</Text>
            </View>
          </View>
          {errors.pressure ? <Text style={styles.errorText}>{errors.pressure}</Text> : null}

          {/* FUTÓFELÜLET */}
          <View style={styles.row}>
            <Text style={styles.label}>{t("tireSheet.tread")}</Text>
            <View style={[styles.inputWrapper, errors.tread && styles.inputWrapperError]}>
              <TextInput
                value={String(tread)}
                onChangeText={(v) => { setTread(v); setErrors((e) => ({ ...e, tread: undefined })); }}
                style={styles.input}
                keyboardType="decimal-pad"
                placeholder={t("tireSheet.treadPh")}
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
              <Text style={styles.mileageLabel}>{t("tireSheet.mileage")}</Text>
              <Text style={styles.mileageValue}>
                {formatNumber(Number(tire.mileage))} km
              </Text>
            </View>
          )}

          {/* ── SÉRÜLÉS-JELENTÉS (feltételes) ── */}
          {!readOnly && (
            <>
              <View style={styles.damageRow}>
                <View style={{ flex: 1 }}>
                  <Text style={styles.damageTitle}>{t("tireSheet.damageTitle")}</Text>
                  <Text style={styles.damageSub}>{t("tireSheet.damageSub")}</Text>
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
                      {damagePhoto ? t("tireSheet.photoOther") : t("tireSheet.photoUpload")}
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
              <Text style={styles.damageReadonlyText}>{t("tireSheet.damageReported")}</Text>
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
              <Text style={styles.rotateBtnText}>{t("tireSheet.rotate")}</Text>
            </TouchableOpacity>
          )}

          {/* MENTÉS – sofőr (read-only) nézetben elrejtve */}
          {readOnly ? (
            <View style={styles.readOnlyNote}>
              <Text style={styles.readOnlyNoteText}>
                {t("tireSheet.readonlyHint")}
              </Text>
            </View>
          ) : (
            <TouchableOpacity
              style={[styles.saveBtn, isSaving && styles.saveBtnDisabled]}
              onPress={handleSave}
              disabled={isSaving}
            >
              <Text style={styles.saveBtnText}>
                {isSaving ? t("tireSheet.saving") : t("tireSheet.saveChanges")}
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
  positionText: { fontSize: 14, color: "#64748b", fontWeight: "600", marginTop: 2 },
  infoCard: {
    backgroundColor: "#f8fafc",
    borderRadius: 12,
    paddingVertical: 6,
    paddingHorizontal: 14,
    marginBottom: 18,
  },
  infoRow: { flexDirection: "row", justifyContent: "space-between", paddingVertical: 5, gap: 12 },
  infoLabel: { fontSize: 13.5, color: "#64748b", fontWeight: "600" },
  infoValue: { fontSize: 14, color: "#0A2342", fontWeight: "700", flexShrink: 1, textAlign: "right" },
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
    marginTop: 12,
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
