import { Feather, FontAwesome5, Ionicons } from "@expo/vector-icons";
import * as Clipboard from "expo-clipboard";
import { useEffect, useState } from "react";
import {
    ActivityIndicator,
    Alert,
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

import { useTranslation } from "react-i18next";

import { assignVehicleToEmployee, inviteEmployee, updateEmployee } from "../api/employee";
import { getVehicles } from "../api/truckAPI";
import { enumLabel } from "../constans";
import { assignableRoles } from "../lib/permissions";
import Dropdown from "./Dropdown";
import { supabase } from "../lib/supabase";
import { isValidEmail, normalizeEmail } from "../lib/email";
import { friendlyMessage } from "../lib/errorMessages";
import { CONTENT_MAX_WIDTH } from "../theme/layout";

const AddEmployeeModal = ({ visible, onClose, currentUserRole = null }) => {
  // lng: a hook nyelve – az enumLabel ezt kapja, így nyelvváltáskor biztosan friss (FIX-67)
  const { t, i18n } = useTranslation();
  const lng = i18n?.language;
  // FIX-47: telefonszám és (sofőrnél) jármű már a meghíváskor megadható
  const EMPTY = { fullName: "", email: "", role: "driver", phone: "", vehicleId: null };
  const [formData, setFormData] = useState(EMPTY);
  const [vehicles, setVehicles] = useState([]);

  useEffect(() => {
    if (!visible) return;
    let alive = true;
    getVehicles()
      .then((list) => alive && setVehicles(list ?? []))
      .catch(() => alive && setVehicles([]));
    return () => { alive = false; };
  }, [visible]);

  // 1. Definiáljuk a hiányzó loading állapotot
  const [loading, setLoading] = useState(false);

  const handleInputChange = (field, value) => {
    setFormData({ ...formData, [field]: value });
  };

  const handleInvite = async () => {
    if (!formData.fullName || !formData.email) {
      Alert.alert(t("common.error"), t("staff.fillAll"));
      return;
    }
    if (!isValidEmail(formData.email)) {
      Alert.alert(t("common.error"), t("staff.invalidEmail"));
      return;
    }

    try {
      setLoading(true);

      const {
        data: { user },
        error: userError,
      } = await supabase.auth.getUser();
      if (userError) throw userError;

      const { data: profile, error: profileError } = await supabase
        .from("profiles")
        .select("company_id")
        .eq("id", user.id)
        .single();

      if (profileError || !profile?.company_id) {
        throw new Error(t("staff.noCompany"));
      }

      // A backend (Edge Function) válasza itt jön meg
      const response = await inviteEmployee({
        email: normalizeEmail(formData.email),
        fullName: formData.fullName,
        role: formData.role,
        company_id: profile.company_id,
      });

      const emailSent = response?.emailSent !== false;
      // FIX-82: a jelszó CSAK akkor kerül a vágólapra, ha a levél nem ment ki
      // (különben a meghívott e-mailben már megkapta)
      if (!emailSent && response?.password) {
        await Clipboard.setStringAsync(String(response.password));
      }

      // FIX-47: telefonszám és jármű a létrejött fiókhoz. Ha ez elakad, a
      // meghívó attól még érvényes – külön jelezzük.
      let extraFailed = false;
      const newId = response?.user_id;
      if (newId) {
        try {
          if (formData.phone.trim()) await updateEmployee(newId, { phone_number: formData.phone.trim() });
          if (formData.vehicleId && formData.role === "driver") {
            await assignVehicleToEmployee(newId, formData.vehicleId);
          }
        } catch {
          extraFailed = true;
        }
      }

      const name = formData.fullName;
      setFormData(EMPTY);
      Alert.alert(
        emailSent ? t("staff.inviteSentTitle") : t("staff.inviteSentTitleNoEmail"),
        (emailSent ? t("staff.inviteSentBody", { name }) : t("staff.inviteSentBodyNoEmail", { name })) +
          (extraFailed ? `\n\n${t("staff.inviteExtraFailed")}` : ""),
        [{ text: t("common.ok"), onPress: onClose }],
      );
    } catch (err) {
      Alert.alert(t("staff.inviteError"), friendlyMessage(err, "employee.invite"));
    } finally {
      setLoading(false);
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
            <View style={styles.floatingIcon}>
              <FontAwesome5 name="user-plus" size={24} color="#0A2342" />
            </View>

            <TouchableOpacity style={styles.closeButton} onPress={onClose}>
              <Feather name="x" size={24} color="#ccc" />
            </TouchableOpacity>

            <Text style={styles.modalTitle}>{t("staff.inviteTitle")}</Text>

            <ScrollView
              showsVerticalScrollIndicator={false}
              style={styles.form}
              keyboardShouldPersistTaps="handled"
              keyboardDismissMode="on-drag"
            >
              <View style={styles.inputGroup}>
                <Text style={styles.label}>{t("staff.nameLabel")}</Text>
                <TextInput
                  style={styles.input}
                  placeholder={t("staff.namePlaceholder")}
                  value={formData.fullName}
                  onChangeText={(val) => handleInputChange("fullName", val)}
                />
              </View>

              <View style={styles.inputRow}>
                <View style={[styles.inputGroup, { flex: 1, marginRight: 10 }]}>
                  <Text style={styles.label}>{t("staff.roleLabel")}</Text>
                  <Dropdown
                    title={t("staff.roleLabel")}
                    selectedValue={formData.role}
                    onValueChange={(val) => handleInputChange("role", val)}
                    // Csak a SAJÁTODNÁL alacsonyabb szerepkör ajánlható fel.
                    // Ugyanezt a szabályt az Edge Function és az adatbázis
                    // is kikényszeríti – ez itt a felhasználóbarát fele.
                    items={assignableRoles(currentUserRole).map((key) => ({
                      label: enumLabel("user_role", key, lng),
                      value: key,
                    }))}
                  />
                </View>

                <View style={[styles.inputGroup, { flex: 1.5 }]}>
                  <Text style={styles.label}>{t("staff.emailLabel")}</Text>
                  <TextInput
                    style={styles.input}
                    placeholder={t("staff.emailPlaceholder")}
                    keyboardType="email-address"
                    autoCapitalize="none"
                    value={formData.email}
                    onChangeText={(val) => handleInputChange("email", val)}
                  />
                </View>
              </View>

              <View style={styles.inputGroup}>
                <Text style={styles.label}>{t("staff.phoneOptional")}</Text>
                <TextInput
                  style={styles.input}
                  placeholder={t("staff.phonePlaceholder")}
                  keyboardType="phone-pad"
                  value={formData.phone}
                  onChangeText={(val) => handleInputChange("phone", val)}
                />
              </View>

              {formData.role === "driver" && vehicles.length > 0 && (
                <View style={styles.inputGroup}>
                  <Text style={styles.label}>{t("staff.vehicleOptional")}</Text>
                  <Dropdown
                    title={t("staff.vehicleOptional")}
                    placeholder={t("staff.noVehicleChoice")}
                    selectedValue={formData.vehicleId}
                    onValueChange={(val) => handleInputChange("vehicleId", val)}
                    items={[
                      { label: t("staff.noVehicleChoice"), value: null },
                      ...vehicles.map((v) => ({
                        label: [v.plate_number, [v.brand, v.model].filter(Boolean).join(" ")]
                          .filter(Boolean)
                          .join(" · "),
                        value: v.id,
                      })),
                    ]}
                  />
                </View>
              )}

              <View style={styles.infoBox}>
                <Ionicons
                  name="information-circle-outline"
                  size={18}
                  color="#64748b"
                />
                <Text style={styles.infoText}>
                  {t("staff.inviteInfo")}
                </Text>
              </View>

              <TouchableOpacity
                style={[styles.saveButton, loading && { opacity: 0.7 }]}
                onPress={handleInvite}
                disabled={loading}
              >
                {loading ? (
                  <ActivityIndicator color="#fff" />
                ) : (
                  <Text style={styles.saveButtonText}>{t("staff.sendInvite")}</Text>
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

export default AddEmployeeModal;

const styles = StyleSheet.create({
  overlay: {
    flex: 1,
    backgroundColor: "rgba(0,0,0,0.7)",
    justifyContent: "center",
    alignItems: "center",
  },
  modalContainer: { width: "95%", maxWidth: CONTENT_MAX_WIDTH, maxHeight: "80%" },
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
  closeButton: { position: "absolute", top: 15, right: 15 },
  modalTitle: {
    fontSize: 22,
    fontWeight: "bold",
    textAlign: "center",
    color: "#0A2342",
    marginBottom: 20,
  },
  form: { width: "100%" },
  inputRow: { flexDirection: "row", marginBottom: 10 },
  inputGroup: { marginBottom: 15 },
  label: { fontSize: 14, color: "#0A2342", fontWeight: "600", marginBottom: 5 },
  input: {
    borderWidth: 1,
    borderColor: "#ddd",
    borderRadius: 12,
    padding: 12,
    fontSize: 15,
    backgroundColor: "#f9f9f9",
    color: "#333",
  },
  infoBox: {
    flexDirection: "row",
    backgroundColor: "#f0f4f8",
    padding: 12,
    borderRadius: 10,
    alignItems: "center",
    marginBottom: 20,
  },
  infoText: { fontSize: 12, color: "#64748b", marginLeft: 8, flex: 1 },
  saveButton: {
    backgroundColor: "#0A2342",
    padding: 16,
    borderRadius: 15,
    alignItems: "center",
    height: 55,
    justifyContent: "center",
  },
  saveButtonText: { color: "#fff", fontSize: 18, fontWeight: "bold" },
});
