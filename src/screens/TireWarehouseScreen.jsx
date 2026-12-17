// =============================================================
// TireWarehouseScreen
//
// A cég gumiabroncs-raktára: a járműre még fel NEM szerelt
// (szabad) abroncsok listája + új abroncs bevételezése.
//
// Navigációs paraméterek (route.params):
//   companyId {uuid} – opcionális; ha hiányzik, a profilból jön
//
// Háttér: mély ipari sötétkék/fekete (#0A2342).
// A gumikártyák TISZTÁN FEHÉREK, sötét szöveggel.
// =============================================================

import { MaterialCommunityIcons } from "@expo/vector-icons";
import { useCallback, useEffect, useState } from "react";
import {
  ActivityIndicator,
  Alert,
  FlatList,
  RefreshControl,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { useTranslation } from "react-i18next";
import { addTireToWarehouse, getWarehouseTires } from "../api/tireAPI";
import { getProfile } from "../api/profileApi";
import AddWarehouseTireModal from "../components/AddWarehouseTireModal";
import { canManageWarehouse } from "../lib/permissions";
import { friendlyMessage } from "../lib/errorMessages";
import { log } from "../lib/logger";
import { matchesQuery } from "../lib/search";
import { dotCode } from "../lib/dotCode";

const DARK = "#0A2342";

// Egy raktári gumi fehér kártyája
const WarehouseTireCard = ({ tire }) => {
  const { t } = useTranslation();
  const title = [tire.brand, tire.model].filter(Boolean).join(" ") || t("warehouse.unknownTire");
  return (
    <View style={styles.card}>
      <View style={styles.cardIcon}>
        <MaterialCommunityIcons name="tire" size={26} color="#0A2342" />
      </View>

      <View style={{ flex: 1 }}>
        <Text style={styles.cardTitle} numberOfLines={1}>{title}</Text>

        <View style={styles.metaRow}>
          {tire.size ? (
            <View style={styles.metaBadge}>
              <Text style={styles.metaBadgeText}>{tire.size}</Text>
            </View>
          ) : null}
          {dotCode(tire.dot_number) ? (
            <View style={styles.metaBadge}>
              <Text style={styles.metaBadgeText}>DOT {dotCode(tire.dot_number)}</Text>
            </View>
          ) : null}
          {/* Gyári szám (FIX-44): a bevételezésnél ez a kötelező azonosító */}
          {tire.serial_number ? (
            <View style={styles.metaBadge}>
              <Text style={styles.metaBadgeText}>{tire.serial_number}</Text>
            </View>
          ) : null}
        </View>

        <View style={styles.measureRow}>
          <View style={styles.measureItem}>
            <MaterialCommunityIcons name="ruler" size={14} color="#475569" />
            <Text style={styles.measureText}>
              {tire.current_mm != null ? `${tire.current_mm} mm` : "– mm"}
            </Text>
          </View>
          <View style={styles.measureItem}>
            <MaterialCommunityIcons name="gauge" size={14} color="#475569" />
            <Text style={styles.measureText}>
              {tire.current_bar != null ? `${tire.current_bar} bar` : "– bar"}
            </Text>
          </View>
        </View>
      </View>

      <View style={styles.stockBadge}>
        <Text style={styles.stockBadgeText}>{t("warehouse.stockBadge")}</Text>
      </View>
    </View>
  );
};

const TireWarehouseScreen = ({ navigation, route }) => {
  const { t } = useTranslation();
  const companyId = route?.params?.companyId ?? null;

  const [tires, setTires] = useState([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [search, setSearch] = useState(""); // gyártó/méret/DOT/gyári szám/vonalkód
  const [modalVisible, setModalVisible] = useState(false);
  const [isSaving, setIsSaving] = useState(false);
  const [canManage, setCanManage] = useState(false); // bevételezés joga

  useEffect(() => {
    let active = true;
    getProfile()
      .then((p) => { if (active) setCanManage(canManageWarehouse(p?.role)); })
      .catch(() => {});
    return () => { active = false; };
  }, []);

  const loadWarehouse = useCallback(async () => {
    try {
      const rows = await getWarehouseTires(companyId);
      setTires(rows);
    } catch (err) {
      log.error("Warehouse load error", err);
      Alert.alert(t("common.error"), t("warehouse.loadError"));
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, [companyId, t]);

  useEffect(() => {
    loadWarehouse();
  }, [loadWarehouse]);

  const handleRefresh = () => {
    setRefreshing(true);
    loadWarehouse();
  };

  const handleSaveNewTire = async (tireData) => {
    setIsSaving(true);
    try {
      await addTireToWarehouse(tireData);
      setModalVisible(false);
      await loadWarehouse();
      Alert.alert(t("warehouse.saveSuccessTitle"), t("warehouse.saveSuccessBody"));
    } catch (err) {
      Alert.alert(t("warehouse.saveErrorTitle"), friendlyMessage(err, "warehouse.save"));
    } finally {
      setIsSaving(false);
    }
  };

  // Kereső-szűrés (gyártó / modell / méret / DOT / gyári szám / vonalkód)
  // (ékezet- és írásjel-független: „kogel” → Kögel, O’Brien = O'Brien – FIX-78)
  const filteredTires = tires.filter((tr) =>
    matchesQuery(search, [tr.brand, tr.model, tr.size, tr.dot_number, tr.serial_number, tr.barcode]),
  );

  return (
    <SafeAreaView style={styles.container}>
      {/* FEJLÉC */}
      <View style={styles.header}>
        <TouchableOpacity onPress={() => navigation?.goBack()} style={styles.backBtn}>
          <MaterialCommunityIcons name="chevron-left" size={32} color="white" />
        </TouchableOpacity>
        <View style={styles.headerText}>
          <Text style={styles.headerTitle}>{t("warehouse.title")}</Text>
          <Text style={styles.headerSubtitle}>{t("warehouse.subtitle", { count: tires.length })}</Text>
        </View>
        <MaterialCommunityIcons name="package-variant-closed" size={26} color="#39e6ff" />
      </View>

      {/* ÚJ ABRONCS BEVÉTELEZÉSE GOMB – csak akinek joga van hozzá */}
      {canManage && (
        <TouchableOpacity
          style={styles.intakeBtn}
          onPress={() => setModalVisible(true)}
          activeOpacity={0.85}
        >
          <MaterialCommunityIcons name="plus-circle" size={22} color="#ffffff" />
          <Text style={styles.intakeBtnText}>{t("warehouse.intake")}</Text>
        </TouchableOpacity>
      )}

      {/* KERESŐ + VONALKÓD-OLVASÓ */}
      {!loading && tires.length > 0 && (
        <View style={styles.searchRow}>
          <View style={styles.searchBar}>
            <MaterialCommunityIcons name="magnify" size={20} color="#64748b" />
            <TextInput
              value={search}
              onChangeText={setSearch}
              placeholder={t("warehouse.searchPlaceholder")}
              placeholderTextColor="#94a3b8"
              style={styles.searchInput}
              autoCapitalize="none"
            />
            {search.length > 0 && (
              <TouchableOpacity onPress={() => setSearch("")} hitSlop={8}>
                <MaterialCommunityIcons name="close-circle" size={18} color="#94a3b8" />
              </TouchableOpacity>
            )}
          </View>
        </View>
      )}

      {/* LISTA */}
      {loading ? (
        <View style={styles.center}>
          <ActivityIndicator size="large" color="#ffffff" />
        </View>
      ) : (
        <FlatList
          data={filteredTires}
          keyExtractor={(item) => String(item.id)}
          contentContainerStyle={styles.listContent}
          renderItem={({ item }) => <WarehouseTireCard tire={item} />}
          showsVerticalScrollIndicator={false}
          keyboardShouldPersistTaps="handled"
          refreshControl={
            <RefreshControl refreshing={refreshing} onRefresh={handleRefresh} tintColor="#ffffff" />
          }
          ListEmptyComponent={
            <View style={styles.center}>
              <MaterialCommunityIcons name="package-variant" size={56} color="#1e293b" />
              <Text style={styles.emptyTitle}>{search ? t("warehouse.emptyNoResults") : t("warehouse.emptyTitle")}</Text>
              <Text style={styles.emptyText}>{search ? t("warehouse.emptyNoResultsSub") : t("warehouse.emptySub")}</Text>
            </View>
          }
        />
      )}

      <AddWarehouseTireModal
        visible={modalVisible}
        onClose={() => setModalVisible(false)}
        onSave={handleSaveNewTire}
        isSaving={isSaving}
      />
    </SafeAreaView>
  );
};

export default TireWarehouseScreen;

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: DARK },
  header: {
    flexDirection: "row",
    alignItems: "center",
    paddingHorizontal: 16,
    paddingTop: 12,
    paddingBottom: 14,
    borderBottomWidth: 1,
    borderBottomColor: "rgba(255,255,255,0.04)",
  },
  backBtn: { marginRight: 8 },
  headerText: { flex: 1 },
  headerTitle: { color: "white", fontSize: 24, fontWeight: "700", letterSpacing: 0.5 },
  headerSubtitle: {
    color: "#475569",
    fontSize: 11,
    textTransform: "uppercase",
    letterSpacing: 1.5,
    marginTop: 3,
  },
  intakeBtn: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 8,
    marginHorizontal: 16,
    marginTop: 16,
    marginBottom: 6,
    height: 55,
    borderRadius: 15,
    backgroundColor: "#1e3a5f",
    borderWidth: 1,
    borderColor: "rgba(57,230,255,0.25)",
    shadowColor: "#000",
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.35,
    shadowRadius: 8,
    elevation: 6,
  },
  intakeBtnText: { color: "#ffffff", fontSize: 16, fontWeight: "800", letterSpacing: 0.3 },
  searchRow: { flexDirection: "row", alignItems: "center", gap: 10, marginHorizontal: 16, marginBottom: 10 },
  searchBar: {
    flex: 1,
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    backgroundColor: "#fff",
    paddingHorizontal: 14,
    height: 46,
    borderRadius: 12,
  },
  searchInput: { flex: 1, fontSize: 15, color: "#0A2342" },
  listContent: { padding: 16, paddingBottom: 40 },
  center: {
    alignItems: "center",
    justifyContent: "center",
    paddingVertical: 64,
    gap: 8,
  },
  emptyTitle: { color: "#cbd5e1", fontSize: 16, fontWeight: "700", marginTop: 8 },
  emptyText: { color: "#475569", fontSize: 13, textAlign: "center" },

  // --- FEHÉR GUMI KÁRTYA ---
  card: {
    flexDirection: "row",
    alignItems: "center",
    gap: 14,
    backgroundColor: "#ffffff",
    borderRadius: 20,
    padding: 16,
    marginBottom: 16,
    shadowColor: "#000",
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.1,
    shadowRadius: 4,
    elevation: 3,
  },
  cardIcon: {
    width: 52,
    height: 52,
    borderRadius: 14,
    backgroundColor: "#f1f5f9",
    alignItems: "center",
    justifyContent: "center",
    borderWidth: 1,
    borderColor: "#e2e8f0",
  },
  cardTitle: { fontSize: 17, fontWeight: "800", color: "#0f172a", letterSpacing: 0.2 },
  metaRow: { flexDirection: "row", flexWrap: "wrap", gap: 6, marginTop: 6 },
  metaBadge: {
    backgroundColor: "#f1f5f9",
    paddingHorizontal: 9,
    paddingVertical: 3,
    borderRadius: 8,
    borderWidth: 1,
    borderColor: "#e2e8f0",
  },
  metaBadgeText: { fontSize: 11, color: "#475569", fontWeight: "700", letterSpacing: 0.3 },
  measureRow: { flexDirection: "row", gap: 16, marginTop: 8 },
  measureItem: { flexDirection: "row", alignItems: "center", gap: 4 },
  measureText: { fontSize: 13, color: "#334155", fontWeight: "700" },
  stockBadge: {
    backgroundColor: "rgba(54,226,198,0.12)",
    borderWidth: 1,
    borderColor: "#36e2c6",
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: 8,
  },
  stockBadgeText: { fontSize: 9, color: "#0f766e", fontWeight: "800", letterSpacing: 0.8 },
});
