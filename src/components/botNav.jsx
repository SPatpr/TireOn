import { Ionicons, MaterialCommunityIcons } from "@expo/vector-icons";
import { createBottomTabNavigator } from "@react-navigation/bottom-tabs";
import { useFocusEffect, useNavigation } from "@react-navigation/native";
import { useCallback, useState } from "react";
import { useTranslation } from "react-i18next";
import { ActivityIndicator, StyleSheet, TouchableOpacity, View } from "react-native";

import { getDriverDashboard } from "../api/driverAPI";
import { supabase } from "../lib/supabase";
import { hapticTap } from "../lib/haptics";
import { useToast } from "./ToastProvider";
import VehiclePickerSheet from "./VehiclePickerSheet";

import DriverHomeScreen from "../screens/DriverHomeScreen";
import EmployeesScreen from "../screens/EmployeesScreen";
import HomeScreen from "../screens/HomeScreen";
import ProfileScreen from "../screens/ProfileScreen";
import TruckScreen from "../screens/TruckScreen";
import { inspectionParams } from "../lib/driverVehicles";
import { friendlyMessage, isNetworkError } from "../lib/errorMessages";
import { getCachedVehicles } from "../lib/vehicleCache";
import { log } from "../lib/logger";

const Tab = createBottomTabNavigator();

// A "Mérés" tab dummy képernyője – sosem jelenik meg, a FAB navigál helyette.
const InspectionLauncherScreen = () => null;

// Kiemelt közép-FAB, ami a sofőr napi #1 akcióját (mérés) 1 tapra indítja:
// egy járműnél egyből a mérés-varázsló nyílik, többnél járműválasztó.
const MeasureFab = () => {
  const { t } = useTranslation();
  const navigation = useNavigation();
  const toast = useToast();
  const [busy, setBusy] = useState(false);
  const [choices, setChoices] = useState(null); // több járműnél: miből válasszon

  const open = (vehicle) => {
    setChoices(null);
    navigation.navigate("NewInspection", inspectionParams(vehicle));
  };

  const start = async () => {
    if (busy) return;
    hapticTap();
    setBusy(true);
    try {
      const { vehicles } = await getDriverDashboard();
      if (!vehicles.length) { toast.error(t("driverHome.noVehicleForMeasure")); return; }
      if (vehicles.length > 1) { setChoices(vehicles); return; }
      open(vehicles[0]);
    } catch (e) {
      toast.error(friendlyMessage(e, "driver.start"));
    } finally {
      setBusy(false);
    }
  };

  return (
    <View style={fabStyles.wrap} pointerEvents="box-none">
      <TouchableOpacity style={fabStyles.fab} onPress={start} activeOpacity={0.85} disabled={busy}>
        {busy ? (
          <ActivityIndicator color="#04121f" />
        ) : (
          <MaterialCommunityIcons name="clipboard-list-outline" size={28} color="#04121f" />
        )}
      </TouchableOpacity>
      <VehiclePickerSheet
        visible={!!choices}
        vehicles={choices}
        onSelect={open}
        onClose={() => setChoices(null)}
      />
    </View>
  );
};

const fabStyles = StyleSheet.create({
  // flex: 1 – a többi füllel azonos szélességű hely, így a gomb a sáv közepén áll
  wrap: { flex: 1, top: -20, justifyContent: "flex-start", alignItems: "center" },
  fab: {
    width: 60, height: 60, borderRadius: 30,
    backgroundColor: "#39e6ff",
    alignItems: "center", justifyContent: "center",
    borderWidth: 4, borderColor: "#0B162C",
    shadowColor: "#000", shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.4, shadowRadius: 6, elevation: 8,
  },
});

const BotNav = () => {
  const { t } = useTranslation();
  const [userRole, setUserRole] = useState(null);
  const [loading, setLoading] = useState(true);

  // Fókuszáláskor (is) frissül a szerepkör → szerepkör-váltás után
  // (pl. owner-előléptetés) a tabok app-újraindítás NÉLKÜL frissülnek.
  // A spinner csak az első betöltésnél látszik (loading kezdőértéke true).
  useFocusEffect(
    useCallback(() => {
      let active = true;
      (async () => {
        try {
          const { data: { user }, error: userError } = await supabase.auth.getUser();
          if (userError && isNetworkError(userError)) {
            // Internet nélküli indítás: jármű-másolat csak a sofőr felületén keletkezik,
            // tehát akinek van, az sofőr. (A már ismert szerepkört nem bántjuk.)
            const cached = await getCachedVehicles();
            if (active && cached.length) setUserRole((prev) => prev ?? "driver");
          } else if (user) {
            const { data: profile } = await supabase
              .from("profiles")
              .select("role")
              .eq("id", user.id)
              .single();
            if (active && profile?.role) setUserRole(profile.role);
          }
        } catch (error) {
          log.error("Navigációs jogosultság hiba", error);
        } finally {
          if (active) setLoading(false);
        }
      })();
      return () => { active = false; };
    }, []),
  );

  // Szerepkör-alapú kezdőlap: a sofőrök a dedikált Driver Dashboardot,
  // a diszpécserek/menedzsment a statisztikás nézetet kapják.
  const isDriver = userRole === "driver";
  const HomeComponent = isDriver ? DriverHomeScreen : HomeScreen;

  if (loading) {
    return (
      <View
        style={{
          flex: 1,
          backgroundColor: "#0A2342",
          justifyContent: "center",
          alignItems: "center",
        }}
      >
        <ActivityIndicator size="large" color="#ffffff" />
      </View>
    );
  }

  return (
    <Tab.Navigator
      screenOptions={({ route }) => ({
        tabBarIcon: ({ focused, color, size }) => {
          let iconName;

          if (route.name === "Home") {
            // Sofőrnél "otthon" ikon, menedzsmentnél műszerfal (speedometer)
            iconName = isDriver
              ? (focused ? "home" : "home-outline")
              : (focused ? "speedometer" : "speedometer-outline");
          } else if (route.name === "Employees") {
            iconName = focused ? "people" : "people-outline";
          } else if (route.name === "My Truck") {
            iconName = focused ? "bus" : "bus-outline";
          } else if (route.name === "Profile") {
            iconName = focused ? "person" : "person-outline";
          }

          return <Ionicons name={iconName} size={size} color={color} />;
        },
        tabBarStyle: {
          backgroundColor: "#0B162C",
          borderTopWidth: 0,
          height: 70,
          paddingBottom: 12,
          paddingTop: 8,
        },
        tabBarActiveTintColor: "#ffffff",
        tabBarInactiveTintColor: "#64748b",
        headerShown: false,
      })}
    >
      <Tab.Screen
        name="Home"
        component={HomeComponent}
        options={{ tabBarLabel: t("nav.home") }}
      />

      {/* FELTÉTELES: a Személyzet a cégvezetésnek (admin/manager/owner) */}
      {["admin", "manager", "owner"].includes(userRole) && (
        <Tab.Screen
          name="Employees"
          component={EmployeesScreen}
          options={{ tabBarLabel: t("nav.staff") }}
        />
      )}

      {/* SOFŐR: kiemelt közép-FAB a napi #1 akcióhoz (mérés indítása) */}
      {isDriver && (
        <Tab.Screen
          name="Measure"
          component={InspectionLauncherScreen}
          options={{
            tabBarLabel: () => null,
            tabBarButton: () => <MeasureFab />,
          }}
        />
      )}

      {/* A Flotta fül a cégvezetésnek való; a sofőr a járműveit a főoldalon
          látja, a mérést a középső gombbal indítja (user döntése 2026-11-28) */}
      {!isDriver && (
        <Tab.Screen
          name="My Truck"
          component={TruckScreen}
          options={{ tabBarLabel: t("nav.fleet") }}
        />
      )}

      <Tab.Screen
        name="Profile"
        component={ProfileScreen}
        options={{ tabBarLabel: t("nav.profile") }}
      />
    </Tab.Navigator>
  );
};

export default BotNav;
