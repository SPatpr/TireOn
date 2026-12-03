import { FontAwesome5, MaterialCommunityIcons } from "@expo/vector-icons";
import { useEffect, useState } from "react";
import {
    Alert,
    Image,
    Modal,
    ScrollView,
    StyleSheet,
    TextInput,
    TouchableOpacity,
    View,
} from "react-native";
import { IconButton, Text } from "react-native-paper";
import { useTranslation } from "react-i18next";
import { enumLabel } from "../constans.js";
import { assignedVehicles, vehicleIcon } from "../lib/driverVehicles";
import { assignableRoles } from "../lib/permissions";
import Dropdown from "./Dropdown";
import { CONTENT_MAX_WIDTH } from "../theme/layout";

const EditEmployeeModal = ({ visible, onClose, employee, onSave, onSetActive, currentUserRole = null }) => {
  // lng: a hook nyelve – az enumLabel ezt kapja, így nyelvváltáskor biztosan friss (FIX-67)
  const { t, i18n } = useTranslation();
  const lng = i18n?.language;
  const [formData, setFormData] = useState({
    phone_number: "",
    role: "",
  });

  // Adatok szinkronizálása a megnyitott alkalmazottal
  useEffect(() => {
    if (employee) {
      setFormData({
        phone_number: employee.phone_number || "",
        role: employee.role || "",
      });
    }
  }, [employee, visible]);

  // Mentés gomb eseménykezelője - Átadja a kritikus fontosságú ID-t is!
  const handleSave = () => {
    if (!employee) return;

    onSave({
      id: employee.id, // Erre az ID-ra van szüksége a Supabase .eq() feltételének!
      phone_number: formData.phone_number,
      role: formData.role,
    });
  };

  // Inaktiválás / újraaktiválás megerősítő Alerttel (törlés helyett, FIX-49)
  const isInactive = employee?.status === "inactive";
  const handleToggleActive = () => {
    if (!employee) return;
    const name = employee.full_name || t("staff.deleteEmployeeFallbackName");
    Alert.alert(
      t(isInactive ? "staff.reactivateTitle" : "staff.deactivateTitle"),
      t(isInactive ? "staff.reactivateBody" : "staff.deactivateBody", { name }),
      [
        { text: t("common.cancel"), style: "cancel" },
        {
          text: t(isInactive ? "staff.reactivate" : "staff.deactivate"),
          style: isInactive ? "default" : "destructive",
          onPress: () => onSetActive?.(employee.id, isInactive),
        },
      ],
    );
  };

  return (
    <Modal
      visible={visible}
      transparent={true}
      animationType="slide"
      onRequestClose={onClose}
    >
      <View style={styles.overlay}>
        <View style={styles.modalContainer}>
          {/* PROFILKÉP (Avatar) - A kártya tetején középen */}
          <View style={styles.avatarOuterWrapper} pointerEvents="none">
            <View style={styles.avatarCircle}>
              {employee?.avatar_url ? (
                <Image
                  source={{ uri: employee.avatar_url }}
                  style={styles.avatarImage}
                />
              ) : (
                <FontAwesome5 name="user" size={30} color="white" />
              )}
            </View>
          </View>

          <ScrollView
            contentContainerStyle={styles.scrollContent}
            keyboardShouldPersistTaps="handled"
          >
            {/* DOLGOZÓ TELJES NEVE */}
            <Text style={styles.employeeName}>{employee?.full_name}</Text>

            {/* KAPCSOLATI ADATOK KÁRTYA */}
            <View style={styles.sectionCard}>
              <Text style={styles.sectionTitle}>{t("staff.contactSection")}</Text>

              <View style={styles.inputRow}>
                <Text style={styles.label}>{t("staff.phoneLabel")}</Text>
                <TextInput
                  value={formData.phone_number}
                  onChangeText={(val) =>
                    setFormData({ ...formData, phone_number: val })
                  }
                  style={styles.input}
                  placeholder="+36..."
                  placeholderTextColor="#cbd5e1"
                  keyboardType="phone-pad"
                />
              </View>

              <View style={styles.inputRow}>
                <Text style={styles.label}>{t("staff.emailRowLabel")}</Text>
                <Text style={styles.emailValue}>
                  {employee?.email || t("staff.notProvided")}
                </Text>
              </View>
            </View>

            {/* BEOSZTÁS ÉS JÁRMŰ KÁRTYA */}
            <View style={styles.sectionCard}>
              <Text style={styles.sectionTitle}>{t("staff.roleVehicleSection")}</Text>

              <View style={styles.pickerWrapper}>
                <Text style={styles.pickerLabel}>{t("staff.roleFieldLabel")}</Text>
                <Dropdown
                  title={t("staff.roleFieldLabel")}
                  selectedValue={formData.role}
                  onValueChange={(val) => setFormData({ ...formData, role: val })}
                  // A jelenlegi szerepkör mindig szerepeljen a listában (különben
                  // a mező üresnek látszana), de ÚJ szerepkörként csak a
                  // sajátodnál alacsonyabb adható.
                  items={[
                    ...new Set([
                      ...assignableRoles(currentUserRole),
                      ...(formData.role ? [formData.role] : []),
                    ]),
                  ].map((key) => ({ label: enumLabel("user_role", key, lng), value: key }))}
                />
              </View>

              {(() => {
                const list = assignedVehicles(employee);
                if (list.length) {
                  return list.map((v, i) => (
                    <View key={v.id ?? i} style={styles.truckCard}>
                      <View style={styles.truckIconBox}>
                        <MaterialCommunityIcons name={vehicleIcon(v.type)} size={24} color="#0A2342" />
                      </View>
                      <View style={{ flex: 1 }}>
                        <Text style={styles.truckPlate}>
                          {v.plate_number || v.plate || t("fleet.noPlate")}
                        </Text>
                        <Text style={styles.truckMeta}>
                          {enumLabel("vehicle_type", v.type, lng) || t("staff.unknownType")}
                          {v.model ? ` · ${v.model}` : ""}
                        </Text>
                      </View>
                    </View>
                  ));
                }
                if (formData.role === "driver") {
                  return <Text style={styles.noTruckText}>{t("staff.noVehicle")}</Text>;
                }
                return null;
              })()}
            </View>

            {/* MENTÉS GOMB */}
            <TouchableOpacity style={styles.saveBtn} onPress={handleSave}>
              <Text style={styles.saveBtnText}>{t("common.save")}</Text>
            </TouchableOpacity>

            {/* INAKTIVÁLÁS / ÚJRAAKTIVÁLÁS */}
            {isInactive && <Text style={styles.inactiveHint}>{t("staff.inactiveHint")}</Text>}
            <TouchableOpacity
              style={[styles.deleteBtn, isInactive && styles.reactivateBtn]}
              onPress={handleToggleActive}
              activeOpacity={0.8}
              accessibilityRole="button"
            >
              <MaterialCommunityIcons
                name={isInactive ? "account-check-outline" : "account-off-outline"}
                size={18}
                color={isInactive ? "#16a34a" : "#ef4444"}
              />
              <Text style={[styles.deleteBtnText, isInactive && styles.reactivateBtnText]}>
                {t(isInactive ? "staff.reactivate" : "staff.deactivate")}
              </Text>
            </TouchableOpacity>
          </ScrollView>

          {/* Az ikon teljes szélességű sávja és a ScrollView is rátakarhat (a Paper
              IconButton zIndex-e nem érvényesül): a sáv átengedi az érintést, a
              gomb pedig a ScrollView UTÁN áll. BEZÁRÁS GOMB (X) */}
          <IconButton
            icon="close"
            size={24}
            onPress={onClose}
            style={styles.closeButton}
            iconColor="#64748b"
          />
        </View>
      </View>
    </Modal>
  );
};

const styles = StyleSheet.create({
  overlay: {
    flex: 1,
    backgroundColor: "rgba(0, 8, 20, 0.7)",
    justifyContent: "center",
    padding: 20,
  },
  modalContainer: {
    width: "100%",
    maxWidth: CONTENT_MAX_WIDTH, // FIX-68: tableten középen, max. 640 pt
    alignSelf: "center",
    backgroundColor: "white",
    borderRadius: 30,
    paddingTop: 40,
    maxHeight: "88%", // több járműnél a tartalom görgethető
    position: "relative",
  },
  avatarOuterWrapper: {
    position: "absolute",
    top: -45,
    left: 0,
    right: 0,
    alignItems: "center",
    zIndex: 10,
  },
  avatarCircle: {
    width: 90,
    height: 90,
    borderRadius: 45,
    backgroundColor: "#0A2342",
    justifyContent: "center",
    alignItems: "center",
    borderWidth: 5,
    borderColor: "white",
    overflow: "hidden",
  },
  avatarImage: {
    width: "100%",
    height: "100%",
    resizeMode: "cover",
  },
  closeButton: {
    position: "absolute",
    top: 10,
    right: 10,
    zIndex: 11,
  },
  scrollContent: {
    padding: 20,
    alignItems: "center",
  },
  employeeName: {
    fontSize: 22,
    fontWeight: "bold",
    color: "#0A2342",
    marginBottom: 20,
    marginTop: 10,
  },
  sectionCard: {
    backgroundColor: "#f8fafc",
    borderRadius: 20,
    padding: 15,
    width: "100%",
    marginBottom: 15,
  },
  sectionTitle: {
    fontSize: 18,
    fontWeight: "bold",
    color: "#0A2342",
    marginBottom: 15,
  },
  inputRow: {
    flexDirection: "row",
    alignItems: "center",
    marginBottom: 10,
  },
  label: {
    width: 60,
    fontSize: 15,
    color: "#64748b",
  },
  input: {
    flex: 1,
    borderWidth: 1,
    borderColor: "#e2e8f0",
    borderRadius: 10,
    paddingHorizontal: 12,
    paddingVertical: 8,
    fontSize: 16,
    backgroundColor: "white",
    color: "#0A2342",
  },
  emailValue: {
    fontSize: 16,
    color: "#0A2342",
    fontWeight: "500",
  },
  pickerWrapper: {
    borderWidth: 1,
    borderColor: "#e2e8f0",
    borderRadius: 15,
    backgroundColor: "white",
    marginTop: 5,
  },
  pickerLabel: {
    fontSize: 12,
    color: "#94a3b8",
    paddingLeft: 12,
    paddingTop: 5,
  },
  picker: {
    height: 50,
  },
  truckCard: {
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    marginTop: 15,
    backgroundColor: "white",
    padding: 12,
    borderRadius: 14,
    width: "100%",
    borderWidth: 1,
    borderColor: "#e2e8f0",
  },
  truckIconBox: {
    width: 44,
    height: 44,
    borderRadius: 12,
    backgroundColor: "#f1f5f9",
    alignItems: "center",
    justifyContent: "center",
    borderWidth: 1,
    borderColor: "#e2e8f0",
  },
  truckPlate: { fontSize: 16, fontWeight: "800", color: "#0f172a", letterSpacing: 0.5 },
  truckMeta: { fontSize: 13, color: "#64748b", marginTop: 2 },
  noTruckText: {
    textAlign: "center",
    marginTop: 15,
    color: "#94a3b8",
    fontStyle: "italic",
    width: "100%",
  },
  saveBtn: {
    backgroundColor: "#0A2342",
    width: "100%",
    height: 55,
    borderRadius: 15,
    justifyContent: "center",
    alignItems: "center",
    marginTop: 10,
  },
  saveBtnText: {
    color: "white",
    fontSize: 18,
    fontWeight: "bold",
  },
  deleteBtn: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 8,
    width: "100%",
    height: 50,
    borderRadius: 15,
    borderWidth: 1.5,
    borderColor: "#ef4444",
    backgroundColor: "rgba(239,68,68,0.06)",
    marginTop: 12,
  },
  deleteBtnText: { color: "#ef4444", fontSize: 16, fontWeight: "700" },
  reactivateBtn: { borderColor: "#16a34a", backgroundColor: "rgba(22,163,74,0.08)" },
  reactivateBtnText: { color: "#16a34a" },
  inactiveHint: { color: "#64748b", fontSize: 13, textAlign: "center", marginTop: 14 },
});

export default EditEmployeeModal;
