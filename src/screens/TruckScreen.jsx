import { MaterialCommunityIcons } from "@expo/vector-icons";
import { useTranslation } from "react-i18next";
import { useFocusEffect } from "@react-navigation/native";
import { useCallback, useEffect, useRef, useState } from "react";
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

// API importok
import { getCompanySettings } from "../api/companyAPI";
import { getEmployees } from "../api/employee";
import { getProfile } from "../api/profileApi";
import { createVehicle, deleteVehicle, getVehicles, updateVehicle } from "../api/truckAPI";

// Komponens importok
import AddTruckModal from "../components/AddTruckModal";
import EditVehicleModal from "../components/EditVehicleModal";
import TruckListItem from "../components/TruckListItem";
import {
  canAddVehicle, canViewVehicleStats, canViewWarehouse, DEFAULT_COMPANY_SETTINGS, isDriver,
} from "../lib/permissions";
import { friendlyMessage } from "../lib/errorMessages";
import { log } from "../lib/logger";
import { FONT_SCALE_MAX } from "../lib/fontScale";
import { matchesQuery } from "../lib/search";

const TruckScreen = ({ navigation, route }) => {
  const { t } = useTranslation();
  const fromAdmin = route?.params?.fromAdmin ?? false; // Admin Központból nyílt-e
  // --- JOGOSULTSÁG ÁLLAPOTOK ---
  const [userRole, setUserRole] = useState(null);
  const [companyId, setCompanyId] = useState(null);
  const [settings, setSettings] = useState(DEFAULT_COMPANY_SETTINGS);
  const [authLoading, setAuthLoading] = useState(true);

  // --- ADAT ÁLLAPOTOK ---
  const [vehicles, setVehicles] = useState([]);
  const [drivers, setDrivers] = useState([]); // Sofőrök listája a Many-to-Many modalhoz
  const [vehiclesLoading, setVehiclesLoading] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [search, setSearch] = useState(""); // rendszám / gyártó / modell kereső

  // --- MODAL ÁLLAPOTOK ---
  const [addModalVisible, setAddModalVisible] = useState(false);
  const [editModalVisible, setEditModalVisible] = useState(false);
  const [selectedVehicle, setSelectedVehicle] = useState(null);

  // --- 1. LÉPÉS: JOGOSULTSÁG ÉS KÖRNYEZET ELLENŐRZÉSE ---
  useEffect(() => {
    const checkAuthAndLoadInitialData = async () => {
      try {
        setAuthLoading(true);
        const profile = await getProfile();

        if (profile) {
          setUserRole(profile.role);
          setCompanyId(profile.company_id);

          // Cég jogosultság-mátrixa (gombok mutatása/elrejtése)
          getCompanySettings(profile.company_id)
            .then(setSettings)
            .catch(() => {});

        }
      } catch (error) {
        log.error("Hiba az inicializálás során", error);
      } finally {
        setAuthLoading(false);
      }
    };

    checkAuthAndLoadInitialData();
  }, []);

  // --- 2. LÉPÉS: FLOTTA ADATOK BETÖLTÉSE ---
  // silent: a meglévő lista látszik, nincs teljes képernyős töltésjelző
  const loadVehicles = async ({ silent = false } = {}) => {
    try {
      if (!silent) setVehiclesLoading(true);
      const data = await getVehicles();
      setVehicles(data);
    } catch (error) {
      log.error("Hiba a járművek betöltésekor", error);
    } finally {
      setVehiclesLoading(false);
    }
  };

  // A jármű–sofőr hozzárendeléshez a cégvezetés (admin / manager / owner) a
  // sofőrlistát is megkapja. Csak az AKTÍV sofőrök: inaktív munkatárshoz nem
  // rendelhető jármű (FIX-49). Fókuszáláskor is frissül, hogy egy közben
  // inaktivált sofőr ne maradjon a listában.
  const loadDrivers = async () => {
    if (!["admin", "manager", "owner"].includes(userRole)) return;
    try {
      const employeeList = await getEmployees();
      setDrivers(employeeList.filter((emp) => emp.role === "driver" && emp.status !== "inactive"));
    } catch (error) {
      log.error("Hiba a sofőrök betöltésekor", error);
    }
  };

  // Minden fókuszáláskor frissítünk (más eszközön történt módosítás is látszódjon);
  // töltésjelző csak a legelső betöltésnél
  const loadedOnce = useRef(false);
  useFocusEffect(
    useCallback(() => {
      if (authLoading || !userRole) return;
      loadVehicles({ silent: loadedOnce.current });
      loadDrivers();
      loadedOnce.current = true;
    }, [authLoading, userRole])
  );

  const handleRefresh = async () => {
    setRefreshing(true);
    await Promise.all([loadVehicles({ silent: true }), loadDrivers()]);
    setRefreshing(false);
  };

  // --- 3. MŰVELETEK (MŰKÖDŐ FUNKCIÓK) ---

  // Kártyára kattintás:
  //  - Sofőr: a kerekek CSAK OLVASHATÓ nézete nyílik meg (nincs szerkesztés)
  //  - Admin/Manager/Owner: szerkesztő modal
  const handleOpenEdit = (vehicle) => {
    if (isDriver(userRole)) {
      navigation?.navigate("Tires", {
        vehicleId: vehicle.id,
        plateNumber: vehicle.plate_number,
        vehicleType: vehicle.type,
        axleCount: vehicle.axle_count,
      twinWheels: vehicle.twin_wheels ?? false,
      axleConfig: vehicle.axle_config ?? null,
        model: [vehicle.brand, vehicle.model].filter(Boolean).join(" ") || null,
        readOnly: true,
      });
      return;
    }
    setSelectedVehicle(vehicle);
    setEditModalVisible(true);
  };

  // Változtatások mentése a Many-to-Many rendszerben
  const handleSaveVehicle = async (updatedData) => {
    try {
      // Meghívjuk a truckAPI frissített függvényét
      await updateVehicle(updatedData.id, {
        status: updatedData.status,
        driverIds: updatedData.driverIds,
      });

      Alert.alert(t("fleet.success"), t("fleet.saved"));
      setEditModalVisible(false);
      loadVehicles(); // Lista azonnali frissítése a képernyőn
    } catch (error) {
      Alert.alert(t("fleet.saveError"), friendlyMessage(error, "vehicle.update"));
    }
  };

  // Új jármű mentése
  const handleAddVehicle = async (vehicleData) => {
    try {
      await createVehicle(vehicleData);
      Alert.alert(t("fleet.success"), t("fleet.added"));
      setAddModalVisible(false);
      loadVehicles();
    } catch (error) {
      Alert.alert(t("common.error"), friendlyMessage(error, "vehicle.create"));
    }
  };

  // Jármű törlése (megerősítés a modalban történik)
  const handleDeleteVehicle = async (vehicleId) => {
    try {
      await deleteVehicle(vehicleId);
      setVehicles((prev) => prev.filter((v) => v.id !== vehicleId));
      setEditModalVisible(false);
      setSelectedVehicle(null);
      Alert.alert(t("fleet.deletedTitle"), t("fleet.deleted"));
      loadVehicles();
    } catch (error) {
      Alert.alert(t("fleet.deleteError"), friendlyMessage(error, "vehicle.delete"));
    }
  };

  // Raktár kezelése – a cég gumiabroncs-raktára (company_id biztonságos átadása)
  const handleNavigateToWarehouse = () => {
    navigation?.navigate("TireWarehouse", { companyId });
  };

  const showWarehouseButton = canViewWarehouse(userRole, settings);
  const showAddVehicleButton = canAddVehicle(userRole, settings);

  // Kereső-szűrés (rendszám / gyártó / modell)
  const filteredVehicles = vehicles.filter((v) => matchesQuery(search, [v.plate_number, v.brand, v.model]));

  // Kerekek kezelése gomb átirányítása
  const handleNavigateToTires = (vehicle) => {
    setEditModalVisible(false);
    // Feltételezve, hogy a navigációd "Tires" vagy "TruckTires" néven ismeri a képernyőt
    if (navigation) {
      navigation.navigate("Tires", {
        vehicleId: vehicle.id,
        plateNumber: vehicle.plate_number,
        vehicleType: vehicle.type,
        axleCount: vehicle.axle_count,
      twinWheels: vehicle.twin_wheels ?? false,
      axleConfig: vehicle.axle_config ?? null,
        model: [vehicle.brand, vehicle.model].filter(Boolean).join(" ") || null,
        currentKm: vehicle.current_km ?? null,
      });
    } else {
      log.debug("Navigáció nincs bekötve", { plate: vehicle.plate_number });
    }
  };

  // Statisztika gomb: a modal bezárási animációja után navigálunk
  // (a Modal "slide" animációja ~250 ms; iOS-en az onDismiss nem minden
  // esetben fut le, ezért időzítővel)
  const handleNavigateToStats = (vehicle) => {
    setEditModalVisible(false);
    setTimeout(() => navigation?.navigate("VehicleStats", { vehicleId: vehicle.id }), 250);
  };

  // --- 4. RENDERING: Amíg az Auth ellenőriz ---
  if (authLoading) {
    return (
      <SafeAreaView style={[styles.container, styles.centerContainer]}>
        <ActivityIndicator size="large" color="#ffffff" />
        <Text maxFontSizeMultiplier={FONT_SCALE_MAX} style={{ color: "white", marginTop: 10 }}>
          {t("fleet.checkingProfile")}
        </Text>
      </SafeAreaView>
    );
  }

  // --- 5. RENDERING: KÉSZ FELÜLET ---
  return (
    <SafeAreaView style={styles.container}>
      <View style={styles.header}>
        {fromAdmin && (
          <TouchableOpacity onPress={() => navigation?.goBack()} style={styles.headerBackBtn}>
            <MaterialCommunityIcons name="chevron-left" size={32} color="white" />
          </TouchableOpacity>
        )}
        <View style={{ flex: 1 }}>
          <Text maxFontSizeMultiplier={FONT_SCALE_MAX} style={styles.headerTitle}>{t("fleet.title")}</Text>
          <Text maxFontSizeMultiplier={FONT_SCALE_MAX} style={styles.headerSubtitle}>
            {t("fleet.subtitle")}
          </Text>
        </View>
      </View>

      {/* RAKTÁR KEZELÉSE GOMB – a jogosultság-mátrix szerint */}
      {showWarehouseButton && (
        <TouchableOpacity
          style={styles.warehouseButton}
          activeOpacity={0.85}
          onPress={handleNavigateToWarehouse}
        >
          <View style={styles.warehouseIconBox}>
            <MaterialCommunityIcons name="warehouse" size={22} color="#39e6ff" />
          </View>
          <View style={{ flex: 1 }}>
            <Text maxFontSizeMultiplier={FONT_SCALE_MAX} style={styles.warehouseButtonTitle}>{t("fleet.warehouseBtn")}</Text>
            <Text maxFontSizeMultiplier={FONT_SCALE_MAX} style={styles.warehouseButtonSub}>{t("fleet.warehouseBtnSub")}</Text>
          </View>
          <MaterialCommunityIcons name="chevron-right" size={24} color="#64748b" />
        </TouchableOpacity>
      )}

      {/* KERESŐ – rendszám / gyártó / modell */}
      {!vehiclesLoading && vehicles.length > 0 && (
        <View style={styles.searchBar}>
          <MaterialCommunityIcons name="magnify" size={20} color="#64748b" />
          <TextInput maxFontSizeMultiplier={FONT_SCALE_MAX}
            value={search}
            onChangeText={setSearch}
            placeholder={t("fleet.searchPlaceholder")}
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
      )}

      {/* JÁRMŰ FLUID LISTA */}
      {vehiclesLoading ? (
        <View style={styles.centerContainer}>
          <ActivityIndicator size="large" color="#ffffff" />
        </View>
      ) : (
        <FlatList
          data={filteredVehicles}
          keyExtractor={(item) => item.id.toString()}
          contentContainerStyle={styles.listContent}
          showsVerticalScrollIndicator={false}
          keyboardShouldPersistTaps="handled"
          refreshControl={
            <RefreshControl refreshing={refreshing} onRefresh={handleRefresh} tintColor="#fff" />
          }
          renderItem={({ item }) => (
            <TruckListItem
              brand={item.brand}
              model={item.model}
              plate={item.plate_number}
              status={item.status}
              type={item.type}
              onPress={() => handleOpenEdit(item)}
            />
          )}
          ListEmptyComponent={
            <View style={styles.centerContainer}>
              <Text maxFontSizeMultiplier={FONT_SCALE_MAX} style={styles.emptyText}>
                {search ? t("fleet.noResults") : t("fleet.empty")}
              </Text>
            </View>
          }
        />
      )}

      {/* PRÉMIUM JÁRMŰ HOZZÁADÁSA GOMB – a jogosultság-mátrix szerint */}
      {showAddVehicleButton && (
        <View style={styles.footer}>
          <TouchableOpacity
            style={styles.addButton}
            activeOpacity={0.8}
            onPress={() => setAddModalVisible(true)} // MOST MÁR VALÓBAN MEGNYITJA
          >
            <Text maxFontSizeMultiplier={FONT_SCALE_MAX} style={styles.addButtonText}>{t("fleet.addVehicle")}</Text>
          </TouchableOpacity>
        </View>
      )}

      {/* ÉLESÍTETT SZERKESZTÉS MODAL */}
      <EditVehicleModal
        visible={editModalVisible}
        vehicle={selectedVehicle}
        drivers={drivers} // Átadva a szűrt, valós sofőrök listája az adatbázisból!
        onClose={() => setEditModalVisible(false)}
        onSave={handleSaveVehicle} // Éles mentés bekötve
        onDelete={handleDeleteVehicle} // Törlés bekötve
        onNavigateToTires={handleNavigateToTires} // Kerekek kezelése bekötve
        onNavigateToStats={
          canViewVehicleStats(userRole, settings) ? handleNavigateToStats : undefined
        }
      />

      <AddTruckModal
        visible={addModalVisible}
        onClose={() => setAddModalVisible(false)}
        onSave={handleAddVehicle}
      />
    </SafeAreaView>
  );
};

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: "#0A2342" },
  centerContainer: { flex: 1, justifyContent: "center", alignItems: "center" },
  header: {
    flexDirection: "row",
    alignItems: "center",
    paddingHorizontal: 24,
    paddingTop: 15,
    marginBottom: 10,
  },
  headerBackBtn: { marginRight: 6, marginLeft: -8 },
  headerTitle: { fontSize: 26, fontWeight: "bold", color: "white" },
  headerSubtitle: { fontSize: 14, color: "#94a3b8", marginTop: 4 },
  searchBar: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    backgroundColor: "#fff",
    marginHorizontal: 24,
    marginBottom: 12,
    paddingHorizontal: 14,
    height: 46,
    borderRadius: 12,
  },
  searchInput: { flex: 1, fontSize: 15, color: "#0A2342" },
  warehouseButton: {
    flexDirection: "row",
    alignItems: "center",
    gap: 14,
    marginHorizontal: 24,
    marginBottom: 14,
    padding: 14,
    borderRadius: 16,
    backgroundColor: "#1e3a5f",
    borderWidth: 1,
    borderColor: "rgba(57,230,255,0.25)",
    shadowColor: "#000",
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.3,
    shadowRadius: 6,
    elevation: 5,
  },
  warehouseIconBox: {
    width: 44,
    height: 44,
    borderRadius: 12,
    backgroundColor: "rgba(57,230,255,0.10)",
    alignItems: "center",
    justifyContent: "center",
    borderWidth: 1,
    borderColor: "rgba(57,230,255,0.25)",
  },
  warehouseButtonTitle: { color: "white", fontSize: 16, fontWeight: "700", letterSpacing: 0.3 },
  warehouseButtonSub: { color: "#64748b", fontSize: 12, marginTop: 2 },
  listContent: { paddingHorizontal: 24, paddingBottom: 120 },
  emptyText: { color: "#94a3b8", fontSize: 16 },
  footer: {
    position: "absolute",
    bottom: 30,
    left: 24,
    right: 24,
  },
  // Master téma: add-művelet a sötét háttéren a FAB tónusát kapja (#1e3a5f),
  // hogy kiemelkedjen a navy (#0A2342) háttérből; radius 15 mint a saveBtn.
  addButton: {
    backgroundColor: "#1e3a5f",
    height: 55,
    borderRadius: 15,
    justifyContent: "center",
    alignItems: "center",
    elevation: 8,
    shadowColor: "#000",
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.3,
    shadowRadius: 5,
  },
  addButtonText: {
    color: "white",
    fontSize: 16,
    fontWeight: "bold",
    letterSpacing: 0.2,
  },
});

export default TruckScreen;
