// =============================================================
// OdometerModal – az "Új mérés" első lépése a jármű adatlapjáról.
//
// Bekéri a kamion aktuális kilométeróra-állását, validál (csak szám +
// NAGYOBB, mint a tárolt érték), majd a "Mentés és tovább" gombra:
//   1) frissíti a vehicles.current_km-et (→ Delta-elosztó trigger)
//   2) becsukódik és a szülő átnavigál a kerék-ellenőrző varázslóra
//
// "Buta" modal: a mentés API-hívást maga végzi, de a navigációt a szülő
// (onSaved callback) intézi – a projekt konvenciója szerint.
// =============================================================

import { MaterialCommunityIcons } from "@expo/vector-icons";
import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import {
  ActivityIndicator,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from "react-native";
import { setVehicleOdometer } from "../api/inspectionAPI";
import BottomSheet from "./BottomSheet";
import { friendlyMessage } from "../lib/errorMessages";
import { formatNumber } from "../lib/format";

const NAVY = "#0A2342";
const CRIT = "#ef4444";

const OdometerModal = ({ visible, onClose, vehicleId, plateNumber, currentKm, onSaved }) => {
  const { t } = useTranslation();
  const [value, setValue] = useState("");
  const [error, setError] = useState(null);
  const [saving, setSaving] = useState(false);

  // Minden megnyitáskor tiszta mező (sosem előtöltve → valós leolvasás)
  useEffect(() => {
    if (visible) {
      setValue("");
      setError(null);
      setSaving(false);
    }
  }, [visible]);

  const prev = currentKm != null ? Number(currentKm) : null;

  const validate = () => {
    const n = parseInt(String(value).trim(), 10);
    if (!String(value).trim() || !Number.isFinite(n)) {
      setError(t("odometerModal.required"));
      return null;
    }
    if (n < 0 || n > 5000000) {
      setError(t("odometerModal.unreal"));
      return null;
    }
    if (prev != null && n <= prev) {
      setError(t("odometerModal.mustBeGreater", { km: formatNumber(prev) }));
      return null;
    }
    return n;
  };

  const handleSave = async () => {
    const n = validate();
    if (n == null) return;
    setSaving(true);
    try {
      await setVehicleOdometer(vehicleId, n);
      onSaved?.(n); // a szülő zár + navigál a varázslóra
    } catch (e) {
      setError(friendlyMessage(e, "odometer.save"));
    } finally {
      setSaving(false);
    }
  };

  return (
    <BottomSheet visible={visible} onClose={onClose} dismissOnBackdrop={!saving}>
      <View style={styles.content}>
          {/* Fejléc */}
          <View style={styles.header}>
            <View style={styles.iconBox}>
              <MaterialCommunityIcons name="counter" size={24} color={NAVY} />
            </View>
            <View style={{ flex: 1 }}>
              <Text style={styles.title}>{t("odometerModal.title")}</Text>
              <Text style={styles.subtitle}>{t("odometerModal.subtitle", { plate: plateNumber || "—" })}</Text>
            </View>
            <TouchableOpacity onPress={onClose} style={styles.closeBtn} hitSlop={10}>
              <Text style={styles.closeX}>✕</Text>
            </TouchableOpacity>
          </View>

          <Text style={styles.label}>{t("odometerModal.label")}</Text>
          <View style={[styles.inputRow, error && styles.inputRowError]}>
            <TextInput
              value={value}
              onChangeText={(v) => { setValue(v.replace(/[^0-9]/g, "")); setError(null); }}
              style={styles.input}
              keyboardType="number-pad"
              placeholder={t("odometerModal.placeholder")}
              placeholderTextColor="#94a3b8"
              autoFocus
              editable={!saving}
            />
            <Text style={styles.unit}>{t("odometerModal.unit")}</Text>
          </View>

          {error ? (
            <Text style={styles.errorText}>{error}</Text>
          ) : prev != null ? (
            <Text style={styles.hint}>{t("odometerModal.current", { km: formatNumber(prev) })}</Text>
          ) : null}

          <TouchableOpacity
            style={[styles.saveBtn, saving && { opacity: 0.6 }]}
            onPress={handleSave}
            disabled={saving}
            activeOpacity={0.85}
          >
            {saving ? (
              <ActivityIndicator color="#fff" />
            ) : (
              <>
                <Text style={styles.saveBtnText}>{t("odometerModal.saveAndContinue")}</Text>
                <MaterialCommunityIcons name="arrow-right" size={20} color="#fff" />
              </>
            )}
          </TouchableOpacity>
      </View>
    </BottomSheet>
  );
};

export default OdometerModal;

const styles = StyleSheet.create({
  content: { paddingBottom: 4 },
  header: { flexDirection: "row", alignItems: "center", gap: 12, marginBottom: 20 },
  iconBox: {
    width: 46, height: 46, borderRadius: 13,
    backgroundColor: "#f1f5f9",
    alignItems: "center", justifyContent: "center",
    borderWidth: 1, borderColor: "#e2e8f0",
  },
  title: { fontSize: 19, fontWeight: "800", color: NAVY },
  subtitle: { fontSize: 12.5, color: "#64748b", marginTop: 2 },
  closeBtn: {
    width: 28, height: 28, borderRadius: 14,
    backgroundColor: "#f1f5f9", alignItems: "center", justifyContent: "center",
  },
  closeX: { fontSize: 14, color: "#64748b", fontWeight: "700" },
  label: {
    fontSize: 12.5, color: "#64748b", fontWeight: "800",
    textTransform: "uppercase", letterSpacing: 0.6, marginBottom: 8,
  },
  inputRow: {
    flexDirection: "row",
    alignItems: "center",
    borderWidth: 1,
    borderColor: "#e2e8f0",
    borderRadius: 12,
    backgroundColor: "#f8fafc",
    paddingHorizontal: 14,
    height: 54,
  },
  inputRowError: { borderColor: CRIT, backgroundColor: "rgba(239,68,68,0.05)" },
  input: { flex: 1, fontSize: 22, fontWeight: "800", color: NAVY, fontVariant: ["tabular-nums"] },
  unit: { fontSize: 15, color: "#94a3b8", fontWeight: "700", marginLeft: 6 },
  errorText: { color: CRIT, fontSize: 13, fontWeight: "600", marginTop: 8 },
  hint: { color: "#94a3b8", fontSize: 12.5, marginTop: 8 },
  saveBtn: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 8,
    backgroundColor: NAVY,
    height: 54,
    borderRadius: 15,
    marginTop: 22,
  },
  saveBtnText: { color: "#fff", fontSize: 15.5, fontWeight: "800", letterSpacing: 0.3 },
});
