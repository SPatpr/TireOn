import {
  NavigationContainer,
  DefaultTheme as NavigationDefaultTheme,
} from "@react-navigation/native";
import { createStackNavigator } from "@react-navigation/stack";
import * as NavigationBar from "expo-navigation-bar";
import { StatusBar } from "expo-status-bar";
import { useEffect, useState } from "react";
import { ActivityIndicator, StyleSheet, View } from "react-native";
import "react-native-gesture-handler";
import {
  MD3LightTheme,
  Provider as PaperProvider,
  adaptNavigationTheme,
} from "react-native-paper";
import { SafeAreaProvider } from "react-native-safe-area-context";

// --- SAJÁT IMPORTOK ---
// A named import egyben lefuttatja az ../i18n modult is → i18next inicializálva.
import { initLanguage } from "../i18n";
import BotNav from "../components/botNav";
import { ErrorBoundary } from "../components/ErrorFallback";
import OfflineBanner from "../components/OfflineBanner";
import { clearVehicleStatsCache } from "../hooks/useVehicleStats";
import { setCurrentUserId } from "../lib/currentUser";
import { purgeOwnerlessData } from "../lib/offlineQueue";
import { ToastProvider } from "../components/ToastProvider";
import { log } from "../lib/logger";
import { registerPushToken } from "../lib/pushNotifications";
import { supabase } from "../lib/supabase";
import AddTireScreen from "../screens/AddTireScreen";
import AdminDashboardScreen from "../screens/AdminDashboardScreen";
import AnalyticsScreen from "../screens/AnalyticsScreen";
import ComplianceScreen from "../screens/ComplianceScreen";
import EmployeesScreen from "../screens/EmployeesScreen";
import NewInspectionScreen from "../screens/NewInspectionScreen";
import OwnerSettingsScreen from "../screens/OwnerSettingsScreen";
import AllReportsScreen from "../screens/AllReportsScreen";
import ReportDetailScreen from "../screens/ReportDetailScreen";
import ReportsScreen from "../screens/ReportsScreen";
import SignInScreen from "../screens/SigninScreen";
import SignUpScreen from "../screens/SignupScreen";
import TiresScreen from "../screens/tires/TiresScreen";
import TireWarehouseScreen from "../screens/TireWarehouseScreen";
import VehicleStatsScreen from "../screens/VehicleStatsScreen";
import TruckScreen from "../screens/TruckScreen";
import { CONTENT_MAX_WIDTH } from "../theme/layout";
const Stack = createStackNavigator();

const { LightTheme } = adaptNavigationTheme({
  reactNavigationLight: NavigationDefaultTheme,
});

const FinalTheme = {
  ...MD3LightTheme,
  ...LightTheme,
  version: 3,
  colors: {
    ...MD3LightTheme.colors,
    ...LightTheme.colors,
    primary: "#0A2342",
    background: "#ffffff",
  },
  fonts: MD3LightTheme.fonts,
};

const App = () => {
  const [session, setSession] = useState(null);
  const [loading, setLoading] = useState(true);
  const [langReady, setLangReady] = useState(false);

  useEffect(() => {
    // A mentett/eszköz-nyelv betöltése az első render ELŐTT (flash-mentes)
    initLanguage().finally(() => setLangReady(true));

    purgeOwnerlessData(); // korábbi verziók felhasználó nélküli mérés-adatai (hibatűrő)

    // Kezdeti munkamenet ellenőrzése
    supabase.auth.getSession().then(({ data: { session } }) => {
      setCurrentUserId(session?.user?.id);
      setSession(session);
      setLoading(false);
      if (session?.user) registerPushToken(); // eszköz push-token regisztráció (hibatűrő)
    });

    const {
      data: { subscription },
    } = supabase.auth.onAuthStateChange((event, session) => {
      setCurrentUserId(session?.user?.id);
      setSession(session);
      setLoading(false);
      if (event === "SIGNED_IN" || event === "SIGNED_OUT") {
        clearVehicleStatsCache(); // az előző felhasználó adata ne látsszon
        log.info(event === "SIGNED_IN" ? "Bejelentkezés" : "Kijelentkezés");
      }
      // Bejelentkezéskor regisztráljuk az eszköz push tokenjét (nem blokkoló)
      if (event === "SIGNED_IN" && session?.user) registerPushToken();
    });

    // Android alsó sáv elrejtése
    const hideNavBar = async () => {
      try {
        await NavigationBar.setVisibilityAsync("hidden");
      } catch (e) {
        log.debug("Nav bar hiba", e);
      }
    };

    hideNavBar();

    return () => {
      if (subscription) subscription.unsubscribe();
    };
  }, []);

  // Töltőképernyő – amíg az auth ÉS a nyelv be nem töltött
  if (loading || !langReady) {
    return (
      <View
        style={{
          flex: 1,
          justifyContent: "center",
          alignItems: "center",
          backgroundColor: "#0A2342",
        }}
      >
        <ActivityIndicator size="large" color="#ffffff" />
      </View>
    );
  }

  return (
    <SafeAreaProvider>
      {/* Globális státuszsor: a sötét (#0A2342) témához világos ikonok/szöveg
          MINDKÉT platformon (iOS + Android). A translucent=false miatt az
          Android státuszsor háttere a témával egyezik. */}
      <StatusBar style="light" backgroundColor="#0A2342" translucent={false} />
      <PaperProvider theme={FinalTheme}>
        <ToastProvider>
        <ErrorBoundary>
        <NavigationContainer theme={LightTheme}>
        <Stack.Navigator
          screenOptions={{ headerShown: false }}
          // FIX-68: tableten a képernyők középen, max. 640 pt szélesen (telefonon nincs hatása)
          screenLayout={({ children }) => (
            <View style={layoutStyles.outer}>
              <View style={layoutStyles.inner}>{children}</View>
            </View>
          )}
        >
          {session && session.user ? (
            // Ha be van jelentkezve -> Alsó menüs főoldal
            <>
              <Stack.Screen name="Main" component={BotNav} />
              <Stack.Screen
                name="Tires"
                component={TiresScreen}
                options={{ headerShown: false }}
              />
              <Stack.Screen
                name="AddTire"
                component={AddTireScreen}
                options={{ headerShown: false }}
              />
              <Stack.Screen
                name="TireWarehouse"
                component={TireWarehouseScreen}
                options={{ headerShown: false }}
              />
              <Stack.Screen
                name="AdminDashboard"
                component={AdminDashboardScreen}
                options={{ headerShown: false }}
              />
              <Stack.Screen
                name="Analytics"
                component={AnalyticsScreen}
                options={{ headerShown: false }}
              />
              <Stack.Screen
                name="Compliance"
                component={ComplianceScreen}
                options={{ headerShown: false }}
              />
              <Stack.Screen
                name="Reports"
                component={ReportsScreen}
                options={{ headerShown: false }}
              />
              <Stack.Screen
                name="AllReports"
                component={AllReportsScreen}
                options={{ headerShown: false }}
              />
              <Stack.Screen
                name="ReportDetail"
                component={ReportDetailScreen}
                options={{ headerShown: false }}
              />
              <Stack.Screen
                name="NewInspection"
                component={NewInspectionScreen}
                options={{ headerShown: false }}
              />
              <Stack.Screen
                name="VehiclesManage"
                component={TruckScreen}
                options={{ headerShown: false }}
              />
              <Stack.Screen
                name="PeopleManage"
                component={EmployeesScreen}
                options={{ headerShown: false }}
              />
              <Stack.Screen
                name="VehicleStats"
                component={VehicleStatsScreen}
                options={{ headerShown: false }}
              />
              <Stack.Screen
                name="OwnerSettings"
                component={OwnerSettingsScreen}
                options={{ headerShown: false }}
              />
            </>
          ) : (
            <>
              <Stack.Screen name="SignIn" component={SignInScreen} />
              <Stack.Screen name="SignUp" component={SignUpScreen} />
            </>
          )}
        </Stack.Navigator>
        </NavigationContainer>
        </ErrorBoundary>
        {/* Csak bejelentkezve érdemes az offline-mérés bannert mutatni */}
        {session?.user ? <OfflineBanner key={session.user.id} /> : null}
        </ToastProvider>
      </PaperProvider>
    </SafeAreaProvider>
  );
};

export default App;

const layoutStyles = StyleSheet.create({
  outer: { flex: 1, backgroundColor: "#070f1e" },
  inner: { flex: 1, width: "100%", maxWidth: CONTENT_MAX_WIDTH, alignSelf: "center" },
});
