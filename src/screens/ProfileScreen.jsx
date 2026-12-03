import { MaterialCommunityIcons } from "@expo/vector-icons";
import AsyncStorage from "@react-native-async-storage/async-storage";
import * as ImagePicker from "expo-image-picker";
import { useEffect, useState } from "react";
import {
  ActivityIndicator,
  Alert,
  Image,
  Modal,
  ScrollView,
  StyleSheet,
  Switch,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";

import { useTranslation } from "react-i18next";
import { signOut } from "../api/authAPI";
import { getQueueState } from "../lib/offlineQueue";
import { getProfile } from "../api/profileApi";
import { enumLabel } from "../constans";
import { LANGUAGES, setLanguage } from "../i18n";
import { isManagerLevel, isOwner } from "../lib/permissions";
import { supabase } from "../lib/supabase";
import { friendlyMessage } from "../lib/errorMessages";
import { log } from "../lib/logger";
import { FONT_SCALE_MAX } from "../lib/fontScale";
import { CONTENT_MAX_WIDTH } from "../theme/layout";
import { syncPushLanguage } from "../lib/pushNotifications";

const DARK = "#0A2342";
const NAVY = "#0A2342";
// Régi (TireOn) kulcs marad, hogy a mentett beállítások ne vesszenek el
const SETTINGS_KEY = "tireon:settings";

// Az avatars tároló által elfogadott képtípusok → fájlkiterjesztés
const AVATAR_TYPES = { "image/jpeg": "jpg", "image/png": "png", "image/webp": "webp" };
const DEFAULT_SETTINGS = {
  notifications: true,
  language: "hu",
  theme: "dark",
  pressureUnit: "bar",
  depthUnit: "mm",
};

// Monogram a teljes névből
const getInitials = (name) =>
  (name || "")
    .trim()
    .split(/\s+/)
    .map((w) => w[0])
    .filter(Boolean)
    .slice(0, 2)
    .join("")
    .toUpperCase() || "?";

// ── Kis kétállású szegmens-kapcsoló ──
const Segmented = ({ options, value, onChange }) => (
  <View style={styles.segmented}>
    {options.map((opt) => {
      const active = value === opt.value;
      return (
        <TouchableOpacity
          key={opt.value}
          style={[styles.segment, active && styles.segmentActive]}
          onPress={() => onChange(opt.value)}
          activeOpacity={0.8}
        >
          <Text maxFontSizeMultiplier={FONT_SCALE_MAX} style={[styles.segmentText, active && styles.segmentTextActive]}>{opt.label}</Text>
        </TouchableOpacity>
      );
    })}
  </View>
);

// ── Egy beállítás-sor (fehér kártya belső sora) ──
const SettingRow = ({ icon, label, sub, right, onPress, divider }) => {
  const Wrapper = onPress ? TouchableOpacity : View;
  return (
    <Wrapper
      style={[styles.row, divider && styles.rowDivider]}
      onPress={onPress}
      activeOpacity={0.7}
    >
      <View style={styles.rowIcon}>
        <MaterialCommunityIcons name={icon} size={20} color={NAVY} />
      </View>
      <View style={{ flex: 1 }}>
        <Text maxFontSizeMultiplier={FONT_SCALE_MAX} style={styles.rowLabel}>{label}</Text>
        {sub ? <Text maxFontSizeMultiplier={FONT_SCALE_MAX} style={styles.rowSub}>{sub}</Text> : null}
      </View>
      {right}
    </Wrapper>
  );
};

const ProfileScreen = ({ navigation }) => {
  const { t, i18n } = useTranslation();
  const currentLang = (i18n.language || "hu").slice(0, 2);
  const [loading, setLoading] = useState(true);
  const [uploading, setUploading] = useState(false);
  const [rawRole, setRawRole] = useState(null);
  const [company, setCompany] = useState(null);
  const [settings, setSettings] = useState(DEFAULT_SETTINGS);

  // Modálok + szerkesztés
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [langOpen, setLangOpen] = useState(false); // nyelv-lenyíló a beállításokban
  const [phoneOpen, setPhoneOpen] = useState(false);
  const [newPhone, setNewPhone] = useState("");
  const [savingPhone, setSavingPhone] = useState(false);
  const [pwOpen, setPwOpen] = useState(false);
  const [newPw, setNewPw] = useState("");
  const [confirmPw, setConfirmPw] = useState("");
  const [savingPw, setSavingPw] = useState(false);
  const [formData, setFormData] = useState({
    id: "",
    full_name: "",
    email: "",
    phone_number: "",
    license_number: "",
    avatar_url: null,
  });

  useEffect(() => {
    fetchProfile();
    AsyncStorage.getItem(SETTINGS_KEY)
      .then((raw) => { if (raw) setSettings((s) => ({ ...s, ...JSON.parse(raw) })); })
      .catch(() => {});
  }, []);

  const updateSetting = (key, value) => {
    setSettings((prev) => {
      const next = { ...prev, [key]: value };
      AsyncStorage.setItem(SETTINGS_KEY, JSON.stringify(next)).catch(() => {});
      return next;
    });
  };

  const fetchProfile = async () => {
    try {
      setLoading(true);
      const { data: { user } } = await supabase.auth.getUser();
      if (!user) return;

      const data = await getProfile(user.id);
      if (data) {
        setRawRole(data.role);
        setFormData({
          id: data.id,
          full_name: data.full_name || t("profile.unnamed"),
          email: user.email || "",
          phone_number: data.phone_number || "Nincs megadva",
          license_number: data.license_number || "Nincs megadva",
          avatar_url: data.avatar_url,
        });

        // Cégnév (best-effort)
        if (data.company_id) {
          const { data: comp } = await supabase
            .from("companies")
            .select("official_name")
            .eq("id", data.company_id)
            .maybeSingle();
          if (comp?.official_name) setCompany(comp.official_name);
        }
      }
    } catch (error) {
      log.error("Profil hiba", error);
    } finally {
      setLoading(false);
    }
  };

  // --- AVATAR KEZELÉS (megtartva) ---
  const showImageOptions = () => {
    Alert.alert(t("profile.avatarTitle"), t("profile.avatarChoose"), [
      { text: t("profile.openCamera"), onPress: takePhoto },
      { text: t("profile.fromGallery"), onPress: pickImage },
      { text: t("profile.cancel"), style: "cancel" },
    ]);
  };

  const takePhoto = async () => {
    try {
      const perm = await ImagePicker.requestCameraPermissionsAsync();
      if (perm.status !== "granted") {
        Alert.alert(t("profile.error"), t("profile.noCameraPerm"));
        return;
      }
      const result = await ImagePicker.launchCameraAsync({
        mediaTypes: ImagePicker.MediaTypeOptions.Images,
        allowsEditing: true, aspect: [1, 1], quality: 0.5,
      });
      if (!result.canceled) uploadAvatar(result.assets[0]);
    } catch (error) {
      log.error("Kamera hiba", error);
    }
  };

  const pickImage = async () => {
    try {
      const perm = await ImagePicker.requestMediaLibraryPermissionsAsync();
      if (perm.status !== "granted") {
        Alert.alert(t("profile.error"), t("profile.noGalleryPerm"));
        return;
      }
      const result = await ImagePicker.launchImageLibraryAsync({
        mediaTypes: ImagePicker.MediaTypeOptions.Images,
        allowsEditing: true, aspect: [1, 1], quality: 0.5,
      });
      if (!result.canceled) uploadAvatar(result.assets[0]);
    } catch (error) {
      log.error("Galéria hiba", error);
    }
  };

  const uploadAvatar = async (asset) => {
    try {
      setUploading(true);
      const { data: { user } } = await supabase.auth.getUser();
      if (!user) return;

      // A típust a képválasztó adja: a helyi fájl blob.type-ja RN-ben
      // "application/octet-stream", amit a tároló elutasít.
      const contentType = AVATAR_TYPES[asset.mimeType] ? asset.mimeType : "image/jpeg";
      const filePath = `${user.id}/${Date.now()}.${AVATAR_TYPES[contentType]}`;
      const response = await fetch(asset.uri);
      const arrayBuffer = await response.arrayBuffer();

      const { error: uploadError } = await supabase.storage
        .from("avatars")
        .upload(filePath, arrayBuffer, { contentType, upsert: true });
      if (uploadError) throw uploadError;

      const { data: { publicUrl } } = supabase.storage.from("avatars").getPublicUrl(filePath);

      const { error: updateError } = await supabase
        .from("profiles").update({ avatar_url: publicUrl }).eq("id", user.id);
      if (updateError) throw updateError;

      setFormData((f) => ({ ...f, avatar_url: publicUrl }));
      Alert.alert(t("profile.success"), t("profile.avatarUpdated"));
    } catch (error) {
      log.error("Feltöltési hiba", error);
      Alert.alert(t("profile.error"), t("profile.avatarUploadFailed"));
    } finally {
      setUploading(false);
    }
  };

  // Telefonszám szerkesztése
  const openPhoneEdit = () => {
    setNewPhone(formData.phone_number === "Nincs megadva" ? "" : formData.phone_number);
    setPhoneOpen(true);
  };

  const savePhone = async () => {
    setSavingPhone(true);
    try {
      const { data: { user } } = await supabase.auth.getUser();
      const { error } = await supabase
        .from("profiles")
        .update({ phone_number: newPhone.trim() || null })
        .eq("id", user.id);
      if (error) throw error;
      setFormData((f) => ({ ...f, phone_number: newPhone.trim() || "Nincs megadva" }));
      setPhoneOpen(false);
    } catch (error) {
      Alert.alert(t("profile.error"), friendlyMessage(error, "profile.update"));
    } finally {
      setSavingPhone(false);
    }
  };

  // Jelszó módosítása
  const savePassword = async () => {
    if (newPw.length < 6) {
      Alert.alert(t("profile.pwTooShortTitle"), t("profile.pwTooShort"));
      return;
    }
    if (newPw !== confirmPw) {
      Alert.alert(t("profile.pwMismatchTitle"), t("profile.pwMismatch"));
      return;
    }
    setSavingPw(true);
    try {
      const { error } = await supabase.auth.updateUser({ password: newPw });
      if (error) throw error;
      setPwOpen(false);
      setNewPw("");
      setConfirmPw("");
      Alert.alert(t("profile.success"), t("profile.pwChanged"));
    } catch (error) {
      Alert.alert(t("profile.error"), friendlyMessage(error, "auth.changePassword"));
    } finally {
      setSavingPw(false);
    }
  };

  const handleLogout = async () => {
    // A fel nem töltött mérések a készüléken maradnak, de csak ennek a
    // felhasználónak a következő belépésekor töltődnek fel – erről szólunk.
    const { pending } = await getQueueState();
    const body =
      pending > 0
        ? t("profile.logoutPending", { n: pending })
        : t("profile.logoutConfirm");
    Alert.alert(t("profile.logout"), body, [
      { text: t("profile.cancel"), style: "cancel" },
      {
        text: t("profile.logout"),
        style: "destructive",
        onPress: async () => {
          try {
            await signOut();
          } catch (e) {
            Alert.alert(t("profile.error"), friendlyMessage(e, "auth.signOut"));
          }
        },
      },
    ]);
  };

  if (loading) {
    return (
      <SafeAreaView style={[styles.container, styles.center]}>
        <ActivityIndicator size="large" color="#ffffff" />
      </SafeAreaView>
    );
  }

  // A szerepkör a pillanatnyi nyelven (FIX-67) – a nyers értékből számolva
  const roleLine = [rawRole ? enumLabel("user_role", rawRole, i18n?.language) : null, company].filter(Boolean).join(" • ");

  return (
    <SafeAreaView style={styles.container}>
      <ScrollView contentContainerStyle={styles.scroll} showsVerticalScrollIndicator={false}>
        <Text maxFontSizeMultiplier={FONT_SCALE_MAX} style={styles.screenTitle}>{t("profile.title")}</Text>

        {/* ── FELHASZNÁLÓI KÁRTYA ── */}
        <View style={styles.profileCard}>
          <TouchableOpacity onPress={showImageOptions} disabled={uploading} activeOpacity={0.85}>
            <View style={styles.avatarWrap}>
              {uploading ? (
                <View style={[styles.avatarCircle, styles.avatarMono]}>
                  <ActivityIndicator color={NAVY} />
                </View>
              ) : formData.avatar_url ? (
                <Image source={{ uri: formData.avatar_url }} style={styles.avatarCircle} />
              ) : (
                <View style={[styles.avatarCircle, styles.avatarMono]}>
                  <Text maxFontSizeMultiplier={FONT_SCALE_MAX} style={styles.monoText}>{getInitials(formData.full_name)}</Text>
                </View>
              )}
              <View style={styles.cameraBadge}>
                <MaterialCommunityIcons name="camera" size={15} color="white" />
              </View>
            </View>
          </TouchableOpacity>

          <Text maxFontSizeMultiplier={FONT_SCALE_MAX} style={styles.userName}>{formData.full_name}</Text>
          {roleLine ? <Text maxFontSizeMultiplier={FONT_SCALE_MAX} style={styles.userRole}>{roleLine}</Text> : null}

          <View style={styles.statusPill}>
            <View style={styles.statusDot} />
            <Text maxFontSizeMultiplier={FONT_SCALE_MAX} style={styles.statusText}>{t("profile.active")}</Text>
          </View>
        </View>

        {/* ── ELÉRHETŐSÉG ── */}
        <Text maxFontSizeMultiplier={FONT_SCALE_MAX} style={styles.sectionLabel}>{t("profile.contact")}</Text>
        <View style={styles.card}>
          <SettingRow icon="email-outline" label={formData.email || t("profile.noEmail")} sub={t("profile.emailSub")} divider />
          <SettingRow
            icon="phone-outline"
            label={formData.phone_number}
            sub={t("profile.phoneSub")}
            onPress={openPhoneEdit}
            right={<MaterialCommunityIcons name="pencil" size={18} color="#94a3b8" />}
            divider
          />
          <SettingRow
            icon="lock-outline"
            label={t("profile.changePw")}
            sub={t("profile.changePwSub")}
            onPress={() => { setNewPw(""); setConfirmPw(""); setPwOpen(true); }}
            right={<MaterialCommunityIcons name="chevron-right" size={22} color="#94a3b8" />}
          />
        </View>

        {/* ── BEÁLLÍTÁSOK (egy gomb → modal; a nyelv is ott van) ── */}
        <Text maxFontSizeMultiplier={FONT_SCALE_MAX} style={styles.sectionLabel}>{t("profile.settings")}</Text>
        <View style={styles.card}>
          <SettingRow
            icon="cog-outline"
            label={t("profile.appSettings")}
            sub={t("profile.appSettingsSub")}
            onPress={() => setSettingsOpen(true)}
            right={<MaterialCommunityIcons name="chevron-right" size={22} color="#94a3b8" />}
          />
        </View>

        {/* ── ADMINISZTRÁCIÓ (rang-specifikus) ── */}
        {(isManagerLevel(rawRole) || isOwner(rawRole)) && (
          <>
            <Text maxFontSizeMultiplier={FONT_SCALE_MAX} style={styles.sectionLabel}>{t("profile.admin")}</Text>
            <View style={styles.card}>
              {isManagerLevel(rawRole) && (
                <SettingRow
                  icon="shield-account"
                  label={t("profile.companyControl")}
                  sub={t("profile.companyControlSub")}
                  divider={isOwner(rawRole)}
                  onPress={() => navigation?.navigate("AdminDashboard")}
                  right={<MaterialCommunityIcons name="chevron-right" size={24} color="#94a3b8" />}
                />
              )}
              {isOwner(rawRole) && (
                <SettingRow
                  icon="crown-outline"
                  label={t("profile.ownerSettings")}
                  sub={t("profile.ownerSettingsSub")}
                  onPress={() => navigation?.navigate("OwnerSettings")}
                  right={<MaterialCommunityIcons name="chevron-right" size={24} color="#94a3b8" />}
                />
              )}
            </View>
          </>
        )}


        {/* ── KIJELENTKEZÉS ── */}
        <TouchableOpacity style={styles.logoutBtn} onPress={handleLogout} activeOpacity={0.85}>
          <MaterialCommunityIcons name="logout" size={20} color="#ef4444" />
          <Text maxFontSizeMultiplier={FONT_SCALE_MAX} style={styles.logoutText}>{t("profile.logout")}</Text>
        </TouchableOpacity>

        <View style={{ height: 24 }} />
      </ScrollView>

      {/* ── BEÁLLÍTÁSOK MODAL (alsó lap) ── */}
      <Modal visible={settingsOpen} transparent animationType="slide" onRequestClose={() => setSettingsOpen(false)}>
        <View style={styles.sheetOverlay}>
          <View style={styles.sheet}>
            <View style={styles.sheetHeader}>
              <Text maxFontSizeMultiplier={FONT_SCALE_MAX} style={styles.sheetTitle}>{t("profile.settings")}</Text>
              <TouchableOpacity onPress={() => setSettingsOpen(false)} style={styles.sheetClose} hitSlop={12}>
                <Text maxFontSizeMultiplier={FONT_SCALE_MAX} style={styles.sheetCloseX}>✕</Text>
              </TouchableOpacity>
            </View>

            <View style={styles.card}>
              <SettingRow
                icon="bell-ring-outline"
                label={t("profile.notifications")}
                sub={t("profile.notificationsSub")}
                divider
                right={
                  <Switch
                    value={settings.notifications}
                    onValueChange={(v) => updateSetting("notifications", v)}
                    trackColor={{ false: "#cbd5e1", true: NAVY }}
                    thumbColor="#ffffff"
                    ios_backgroundColor="#cbd5e1"
                  />
                }
              />
              {/* NYELV – valódi i18n váltás, zászlós LENYÍLÓ (nem hamis toggle) */}
              <SettingRow
                icon="translate"
                label={t("language.title")}
                onPress={() => setLangOpen((o) => !o)}
                divider
                right={
                  <View style={styles.langCurrent}>
                    <Text maxFontSizeMultiplier={FONT_SCALE_MAX} style={styles.langFlag}>
                      {LANGUAGES.find((l) => l.code === currentLang)?.flag}
                    </Text>
                    <Text maxFontSizeMultiplier={FONT_SCALE_MAX} style={styles.langCurrentText}>
                      {LANGUAGES.find((l) => l.code === currentLang)?.label}
                    </Text>
                    <MaterialCommunityIcons
                      name={langOpen ? "chevron-up" : "chevron-down"}
                      size={20}
                      color="#94a3b8"
                    />
                  </View>
                }
              />
              {langOpen && (
                <View style={styles.langDropdown}>
                  {LANGUAGES.map((l) => {
                    const active = currentLang === l.code;
                    return (
                      <TouchableOpacity
                        key={l.code}
                        style={[styles.langOption, active && styles.langOptionActive]}
                        onPress={() => {
                          // a push-értesítések nyelve is kövesse (FIX-67)
                          setLanguage(l.code).then(syncPushLanguage).catch(() => {});
                          setLangOpen(false);
                        }}
                        activeOpacity={0.7}
                      >
                        <Text maxFontSizeMultiplier={FONT_SCALE_MAX} style={styles.langFlag}>{l.flag}</Text>
                        <Text maxFontSizeMultiplier={FONT_SCALE_MAX} style={[styles.langOptionText, active && styles.langOptionTextActive]}>
                          {l.label}
                        </Text>
                        {active && <MaterialCommunityIcons name="check" size={18} color={NAVY} />}
                      </TouchableOpacity>
                    );
                  })}
                </View>
              )}
              <SettingRow
                icon="palette-outline"
                label={t("profile.theme")}
                divider
                right={
                  <Segmented
                    value={settings.theme}
                    onChange={(v) => updateSetting("theme", v)}
                    options={[{ value: "dark", label: t("profile.dark") }, { value: "light", label: t("profile.light") }]}
                  />
                }
              />
              <SettingRow
                icon="gauge"
                label={t("profile.pressureUnit")}
                divider
                right={
                  <Segmented
                    value={settings.pressureUnit}
                    onChange={(v) => updateSetting("pressureUnit", v)}
                    options={[{ value: "bar", label: "bar" }, { value: "psi", label: "psi" }]}
                  />
                }
              />
              <SettingRow
                icon="ruler"
                label={t("profile.treadUnit")}
                right={
                  <Segmented
                    value={settings.depthUnit}
                    onChange={(v) => updateSetting("depthUnit", v)}
                    options={[{ value: "mm", label: "mm" }, { value: "inch", label: "inch" }]}
                  />
                }
              />
            </View>
          </View>
        </View>
      </Modal>

      {/* ── TELEFONSZÁM SZERKESZTÉSE ── */}
      <Modal visible={phoneOpen} transparent animationType="fade" onRequestClose={() => setPhoneOpen(false)}>
        <View style={styles.dialogOverlay}>
          <View style={styles.dialogCard}>
            <Text maxFontSizeMultiplier={FONT_SCALE_MAX} style={styles.dialogTitle}>{t("profile.editPhone")}</Text>
            <TextInput maxFontSizeMultiplier={FONT_SCALE_MAX}
              style={styles.dialogInput}
              value={newPhone}
              onChangeText={setNewPhone}
              placeholder="+36 30 123 4567"
              placeholderTextColor="#94a3b8"
              keyboardType="phone-pad"
              autoFocus
            />
            <View style={styles.dialogBtnRow}>
              <TouchableOpacity style={styles.dialogCancel} onPress={() => setPhoneOpen(false)}>
                <Text maxFontSizeMultiplier={FONT_SCALE_MAX} style={styles.dialogCancelText}>{t("profile.cancel")}</Text>
              </TouchableOpacity>
              <TouchableOpacity style={styles.dialogSave} onPress={savePhone} disabled={savingPhone}>
                {savingPhone ? <ActivityIndicator color="#fff" size="small" /> : <Text maxFontSizeMultiplier={FONT_SCALE_MAX} style={styles.dialogSaveText}>{t("profile.save")}</Text>}
              </TouchableOpacity>
            </View>
          </View>
        </View>
      </Modal>

      {/* ── JELSZÓ MÓDOSÍTÁSA ── */}
      <Modal visible={pwOpen} transparent animationType="fade" onRequestClose={() => setPwOpen(false)}>
        <View style={styles.dialogOverlay}>
          <View style={styles.dialogCard}>
            <Text maxFontSizeMultiplier={FONT_SCALE_MAX} style={styles.dialogTitle}>{t("profile.changePw")}</Text>
            <TextInput maxFontSizeMultiplier={FONT_SCALE_MAX}
              style={styles.dialogInput}
              value={newPw}
              onChangeText={setNewPw}
              placeholder={t("profile.newPw")}
              placeholderTextColor="#94a3b8"
              secureTextEntry
              autoFocus
            />
            <TextInput maxFontSizeMultiplier={FONT_SCALE_MAX}
              style={[styles.dialogInput, { marginTop: 10 }]}
              value={confirmPw}
              onChangeText={setConfirmPw}
              placeholder={t("profile.newPwConfirm")}
              placeholderTextColor="#94a3b8"
              secureTextEntry
            />
            <View style={styles.dialogBtnRow}>
              <TouchableOpacity style={styles.dialogCancel} onPress={() => setPwOpen(false)}>
                <Text maxFontSizeMultiplier={FONT_SCALE_MAX} style={styles.dialogCancelText}>{t("profile.cancel")}</Text>
              </TouchableOpacity>
              <TouchableOpacity style={styles.dialogSave} onPress={savePassword} disabled={savingPw}>
                {savingPw ? <ActivityIndicator color="#fff" size="small" /> : <Text maxFontSizeMultiplier={FONT_SCALE_MAX} style={styles.dialogSaveText}>{t("profile.save")}</Text>}
              </TouchableOpacity>
            </View>
          </View>
        </View>
      </Modal>
    </SafeAreaView>
  );
};

export default ProfileScreen;

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: DARK },
  center: { justifyContent: "center", alignItems: "center" },
  scroll: { paddingHorizontal: 18, paddingTop: 8 },
  screenTitle: {
    color: "white",
    fontSize: 26,
    fontWeight: "700",
    marginVertical: 14,
    marginLeft: 4,
  },

  // Felhasználói kártya
  profileCard: {
    backgroundColor: "#ffffff",
    borderRadius: 20,
    paddingVertical: 28,
    alignItems: "center",
    marginBottom: 8,
    shadowColor: "#000",
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.1,
    shadowRadius: 4,
    elevation: 3,
  },
  avatarWrap: { position: "relative", marginBottom: 14 },
  avatarCircle: { width: 104, height: 104, borderRadius: 52 },
  avatarMono: {
    backgroundColor: "#0A2342",
    alignItems: "center",
    justifyContent: "center",
    borderWidth: 3,
    borderColor: "#1e3a5f",
  },
  monoText: { color: "#39e6ff", fontSize: 38, fontWeight: "800", letterSpacing: 1 },
  cameraBadge: {
    position: "absolute",
    bottom: 0,
    right: 0,
    backgroundColor: "#1e3a5f",
    width: 32,
    height: 32,
    borderRadius: 16,
    alignItems: "center",
    justifyContent: "center",
    borderWidth: 3,
    borderColor: "white",
  },
  userName: { fontSize: 24, fontWeight: "800", color: "#0f172a", letterSpacing: 0.3 },
  userRole: { fontSize: 14, color: "#64748b", marginTop: 4, fontWeight: "500" },
  statusPill: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    marginTop: 12,
    backgroundColor: "rgba(54,226,198,0.12)",
    borderWidth: 1,
    borderColor: "#36e2c6",
    paddingHorizontal: 12,
    paddingVertical: 5,
    borderRadius: 14,
  },
  statusDot: {
    width: 8,
    height: 8,
    borderRadius: 4,
    backgroundColor: "#16a34a",
    shadowColor: "#16a34a",
    shadowOpacity: 0.9,
    shadowRadius: 3,
    elevation: 3,
  },
  statusText: { color: "#0f766e", fontSize: 12, fontWeight: "800", letterSpacing: 0.4 },

  // Szekciók
  sectionLabel: {
    color: "#94a3b8",
    fontSize: 12,
    fontWeight: "700",
    textTransform: "uppercase",
    letterSpacing: 1,
    marginTop: 18,
    marginBottom: 8,
    marginLeft: 6,
  },
  card: {
    backgroundColor: "#ffffff",
    borderRadius: 20,
    paddingHorizontal: 14,
    shadowColor: "#000",
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.1,
    shadowRadius: 4,
    elevation: 3,
  },
  row: { flexDirection: "row", alignItems: "center", gap: 12, paddingVertical: 14 },
  rowDivider: { borderBottomWidth: 1, borderBottomColor: "#eef2f7" },
  rowIcon: {
    width: 38,
    height: 38,
    borderRadius: 11,
    backgroundColor: "#f1f5f9",
    alignItems: "center",
    justifyContent: "center",
  },
  rowLabel: { fontSize: 15, fontWeight: "700", color: "#0f172a" },
  rowSub: { fontSize: 12, color: "#64748b", marginTop: 2 },

  // Szegmens-kapcsoló
  segmented: {
    flexDirection: "row",
    backgroundColor: "#f1f5f9",
    borderRadius: 10,
    padding: 3,
  },
  segment: { paddingHorizontal: 12, paddingVertical: 6, borderRadius: 8 },
  segmentActive: { backgroundColor: NAVY },
  segmentText: { fontSize: 13, fontWeight: "700", color: "#64748b" },
  segmentTextActive: { color: "#ffffff" },

  // Kijelentkezés
  logoutBtn: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 8,
    height: 54,
    borderRadius: 16,
    borderWidth: 1.5,
    borderColor: "#ef4444",
    backgroundColor: "rgba(239,68,68,0.06)",
    marginTop: 22,
  },
  logoutText: { color: "#ef4444", fontSize: 16, fontWeight: "800", letterSpacing: 0.3 },

  // Beállítások alsó lap
  sheetOverlay: { flex: 1, backgroundColor: "rgba(0,8,20,0.6)", justifyContent: "flex-end" },
  sheet: {
    width: "100%",
    maxWidth: CONTENT_MAX_WIDTH, // FIX-68: tableten középen, max. 640 pt
    alignSelf: "center",
    backgroundColor: "#eef2f7",
    borderTopLeftRadius: 24,
    borderTopRightRadius: 24,
    paddingHorizontal: 16,
    paddingTop: 16,
    paddingBottom: 28,
  },
  sheetHeader: { flexDirection: "row", alignItems: "center", marginBottom: 12, paddingHorizontal: 4 },
  sheetTitle: { flex: 1, fontSize: 20, fontWeight: "800", color: "#0A2342" },
  sheetClose: {
    width: 30, height: 30, borderRadius: 15,
    backgroundColor: "#ffffff", alignItems: "center", justifyContent: "center",
  },
  sheetCloseX: { fontSize: 15, color: "#64748b", fontWeight: "700" },
  // Nyelv-lenyíló (zászlós)
  langCurrent: { flexDirection: "row", alignItems: "center", gap: 6 },
  langFlag: { fontSize: 20 },
  langCurrentText: { fontSize: 14, fontWeight: "700", color: "#0A2342" },
  langDropdown: {
    marginTop: 2, marginBottom: 6, marginHorizontal: 6,
    borderRadius: 12, borderWidth: 1, borderColor: "#e2e8f0",
    backgroundColor: "#f8fafc", overflow: "hidden",
  },
  langOption: {
    flexDirection: "row", alignItems: "center", gap: 10,
    paddingVertical: 12, paddingHorizontal: 14,
  },
  langOptionActive: { backgroundColor: "#eef7ff" },
  langOptionText: { flex: 1, fontSize: 15, color: "#334155", fontWeight: "600" },
  langOptionTextActive: { color: "#0A2342", fontWeight: "800" },

  // Telefon / jelszó dialógus
  dialogOverlay: {
    flex: 1,
    backgroundColor: "rgba(0,8,20,0.7)",
    justifyContent: "center",
    padding: 28,
  },
  dialogCard: { backgroundColor: "#ffffff", borderRadius: 22, padding: 22 },
  dialogTitle: { fontSize: 18, fontWeight: "800", color: "#0A2342", marginBottom: 16 },
  dialogInput: {
    borderWidth: 1.5,
    borderColor: "#e2e8f0",
    borderRadius: 12,
    paddingHorizontal: 14,
    paddingVertical: 12,
    fontSize: 16,
    color: "#0A2342",
    backgroundColor: "#f8fafc",
  },
  dialogBtnRow: { flexDirection: "row", gap: 10, marginTop: 18 },
  dialogCancel: {
    flex: 1, height: 48, borderRadius: 12,
    borderWidth: 1.5, borderColor: "#e2e8f0",
    alignItems: "center", justifyContent: "center",
  },
  dialogCancelText: { color: "#64748b", fontSize: 15, fontWeight: "700" },
  dialogSave: {
    flex: 1.4, height: 48, borderRadius: 12,
    backgroundColor: NAVY, alignItems: "center", justifyContent: "center",
  },
  dialogSaveText: { color: "#ffffff", fontSize: 15, fontWeight: "800" },
});
