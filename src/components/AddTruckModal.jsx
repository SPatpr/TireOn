import { Feather, FontAwesome5 } from "@expo/vector-icons";
import { useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import {
  ActivityIndicator,
  KeyboardAvoidingView,
  Modal,
  Platform,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from "react-native";
import { enumLabel } from "../constans.js";
import AxleConfigurator from "./AxleConfigurator";
import Dropdown from "./Dropdown";
import { CONTENT_MAX_WIDTH } from "../theme/layout";

// A vehicles.type enum érvényes, kisbetűs értékei (truck / trailer / car)
const TYPE_VALUES = ["truck", "trailer", "car"];

const EMPTY_FORM = {
  plate_number: "",
  vin_number: "",
  brand: "",
  model: "",
  type: "truck", // ÉRVÉNYES enum-alapérték (korábban "tractor" → INSERT hiba)
  // Tengelykiosztás – CSAK pótkocsinál. Ez az igazságforrás; az
  // axle_count és a twin_wheels ebből származik (szerveroldali trigger).
  axle_config: [{ wheels_per_side: 1 }, { wheels_per_side: 1 }],
  current_km: "",
  status: "active",
};

const AddTruckModal = ({ visible, onClose, onSave }) => {
  // lng: a hook nyelve – az enumLabel ezt kapja, így nyelvváltáskor biztosan friss (FIX-67)
  const { t, i18n } = useTranslation();
  const lng = i18n?.language;
  const [formData, setFormData] = useState(EMPTY_FORM);

  // Dupla-kattintás védelem: a ref SYNCHRON, így a UGYANABBAN a tick-ben
  // érkező második tapot is megfogja (a state-alapú guard nem fogná).
  const savingRef = useRef(false);
  const [saving, setSaving] = useState(false);

  // Mezőnkénti hibák – a rendszám és az alvázszám kötelező
  // (az adatbázis is kikényszeríti: trg_require_vehicle_identity)
  const [errors, setErrors] = useState({});

  // Minden megnyitás tiszta űrlappal indul (a modal csak elrejtődik, nem
  // szűnik meg). Sikertelen mentésnél nyitva marad → az adat megmarad.
  useEffect(() => {
    if (!visible) return;
    setFormData(EMPTY_FORM);
    setErrors({});
  }, [visible]);

  const handleInputChange = (field, value) => {
    setFormData({ ...formData, [field]: value });
    if (errors[field]) setErrors((e) => ({ ...e, [field]: null }));
  };

  // A kötelező azonosítók ellenőrzése. Csak szóközökből álló érték sem elég.
  const validate = () => {
    const next = {};
    if (!String(formData.plate_number ?? "").trim()) next.plate_number = t("fleet.plateRequired");
    if (!String(formData.vin_number ?? "").trim()) next.vin_number = t("fleet.vinRequired");
    setErrors(next);
    return Object.keys(next).length === 0;
  };

  const handleSave = async () => {
    if (savingRef.current) return; // már fut egy mentés → nincs második jármű
    if (!validate()) return;      // rendszám/alvázszám nélkül nincs jármű
    savingRef.current = true;
    setSaving(true);
    try {
      const dataToSave = {
        ...formData,
        plate_number: formData.plate_number.trim().toUpperCase(),
        vin_number: formData.vin_number.trim().toUpperCase(),
        current_km: parseInt(formData.current_km) || 0,
        // A tengelykiosztás csak pótkocsinál értelmezett; az axle_count és
        // a twin_wheels oszlopot a DB triggere tölti ki belőle.
        axle_config: formData.type === "trailer" ? formData.axle_config : null,
        axle_count: formData.type === "trailer" ? formData.axle_config.length : null,
      };
      await onSave(dataToSave);
      // onClose a szülő (TruckScreen) hívja sikeres mentés után
    } finally {
      savingRef.current = false;
      setSaving(false);
    }
  };

  return (
    <Modal animationType="slide" transparent={true} visible={visible}>
      <View style={styles.overlay}>
        <KeyboardAvoidingView
          behavior={Platform.OS === "ios" ? "padding" : "height"}
          style={styles.modalContainer}
        >
          <View style={styles.modalCard}>
            {/* LEBEGŐ IKON */}
            <View style={styles.floatingIcon}>
              <FontAwesome5 name="truck" size={24} color="#0A2342" />
            </View>

            {/* BEZÁRÁS */}
            <TouchableOpacity style={styles.closeButton} onPress={onClose}>
              <Feather name="x" size={24} color="#ccc" />
            </TouchableOpacity>

            <Text style={styles.modalTitle}>{t("fleet.addTitle")}</Text>

            <ScrollView
              showsVerticalScrollIndicator={false}
              style={styles.form}
              keyboardShouldPersistTaps="handled"
              keyboardDismissMode="on-drag"
            >
              <View style={styles.inputRow}>
                <View style={[styles.inputGroup, { flex: 1, marginRight: 10 }]}>
                  <Text style={styles.label}>
                    {t("fleet.plate")} <Text style={styles.required}>*</Text>
                  </Text>
                  <TextInput
                    style={[styles.input, errors.plate_number && styles.inputError]}
                    placeholder="ABC-123"
                    value={formData.plate_number}
                    onChangeText={(val) =>
                      handleInputChange("plate_number", val)
                    }
                    autoCapitalize="characters"
                  />
                  {errors.plate_number ? (
                    <Text style={styles.errorText}>{errors.plate_number}</Text>
                  ) : null}
                </View>
                <View style={[styles.inputGroup, { flex: 1.5 }]}>
                  <Text style={styles.label}>
                    {t("fleet.vin")} <Text style={styles.required}>*</Text>
                  </Text>
                  <TextInput
                    style={[styles.input, errors.vin_number && styles.inputError]}
                    placeholder={t("fleet.vinPlaceholder")}
                    value={formData.vin_number}
                    onChangeText={(val) => handleInputChange("vin_number", val)}
                    autoCapitalize="characters"
                  />
                  {errors.vin_number ? (
                    <Text style={styles.errorText}>{errors.vin_number}</Text>
                  ) : null}
                </View>
              </View>

              <View style={styles.inputRow}>
                <View style={[styles.inputGroup, { flex: 1, marginRight: 10 }]}>
                  <Text style={styles.label}>{t("fleet.brand")}</Text>
                  <TextInput
                    style={styles.input}
                    placeholder={t("fleet.brandPlaceholder")}
                    value={formData.brand}
                    onChangeText={(val) => handleInputChange("brand", val)}
                  />
                </View>
                <View style={[styles.inputGroup, { flex: 1 }]}>
                  <Text style={styles.label}>{t("fleet.model")}</Text>
                  <TextInput
                    style={styles.input}
                    placeholder={t("fleet.modelPlaceholder")}
                    value={formData.model}
                    onChangeText={(val) => handleInputChange("model", val)}
                  />
                </View>
              </View>

              <View style={styles.inputGroup}>
                <Text style={styles.label}>{t("fleet.vehicleType")}</Text>
                <Dropdown
                  title={t("fleet.vehicleType")}
                  selectedValue={formData.type}
                  onValueChange={(val) => handleInputChange("type", val)}
                  items={TYPE_VALUES.map((value) => ({
                    label: enumLabel("vehicle_type", value, lng),
                    value,
                  }))}
                />
              </View>

              {/* TENGELYKIOSZTÁS – csak pótkocsinál.
                  A felhasználó tengelyenként állítja be, és élőben látja. */}
              {formData.type === "trailer" && (
                <View style={styles.inputGroup}>
                  <AxleConfigurator
                    value={formData.axle_config}
                    onChange={(cfg) => handleInputChange("axle_config", cfg)}
                  />
                </View>
              )}

              <View style={styles.inputGroup}>
                <Text style={styles.label}>{t("fleet.currentKm")}</Text>
                <TextInput
                  style={styles.input}
                  placeholder="0"
                  keyboardType="numeric"
                  value={formData.current_km}
                  onChangeText={(val) => handleInputChange("current_km", val)}
                />
              </View>

              <TouchableOpacity
                style={[styles.saveButton, saving && { opacity: 0.6 }]}
                onPress={handleSave}
                disabled={saving}
                activeOpacity={0.8}
              >
                {saving ? (
                  <ActivityIndicator color="#fff" />
                ) : (
                  <Text style={styles.saveButtonText}>{t("fleet.saveVehicle")}</Text>
                )}
              </TouchableOpacity>

              <View style={{ height: 20 }} />
            </ScrollView>
          </View>
        </KeyboardAvoidingView>
      </View>
    </Modal>
  );
};

export default AddTruckModal;

const styles = StyleSheet.create({
  overlay: {
    flex: 1,
    backgroundColor: "rgba(0,0,0,0.7)",
    justifyContent: "center",
    alignItems: "center",
  },
  modalContainer: {
    maxWidth: CONTENT_MAX_WIDTH, // FIX-68: tableten középen, max. 640 pt
    alignSelf: "center",
    width: "95%",
    maxHeight: "85%",
  },
  modalCard: {
    backgroundColor: "#fff",
    borderRadius: 25,
    padding: 20,
    paddingTop: 45,
    shadowColor: "#000",
    shadowOpacity: 0.3,
    shadowRadius: 10,
    elevation: 10,
  },
  floatingIcon: {
    position: "absolute",
    top: -35,
    alignSelf: "center",
    backgroundColor: "#fff",
    width: 70,
    height: 70,
    borderRadius: 35,
    justifyContent: "center",
    alignItems: "center",
    borderWidth: 5,
    borderColor: "#0A2342",
  },
  closeButton: {
    position: "absolute",
    top: 15,
    right: 15,
    zIndex: 1,
  },
  modalTitle: {
    fontSize: 22,
    fontWeight: "bold",
    textAlign: "center",
    color: "#0A2342",
    marginBottom: 20,
  },
  form: {
    width: "100%",
  },
  inputRow: {
    flexDirection: "row",
    marginBottom: 15,
  },
  inputGroup: {
    marginBottom: 15,
  },
  label: {
    fontSize: 14,
    color: "#0A2342",
    fontWeight: "600",
    marginBottom: 5,
  },
  required: { color: "#dc2626", fontWeight: "800" },
  inputError: { borderColor: "#dc2626", backgroundColor: "#fef2f2" },
  errorText: { color: "#dc2626", fontSize: 12, marginTop: 4, fontWeight: "600" },
  input: {
    borderWidth: 1,
    borderColor: "#ddd",
    borderRadius: 12,
    padding: 12,
    fontSize: 15,
    backgroundColor: "#f9f9f9",
  },
  saveButton: {
    backgroundColor: "#0A2342",
    padding: 16,
    borderRadius: 15,
    alignItems: "center",
    marginTop: 10,
  },
  saveButtonText: {
    color: "#fff",
    fontSize: 18,
    fontWeight: "bold",
  },
});
