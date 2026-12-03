// =============================================================
// Push-értesítések – Expo push token regisztráció + Android csatorna.
//
// A bejelentkezett felhasználó eszközének Expo push tokenjét a
// push_tokens táblába menti (RLS: csak a saját tokenjeit írhatja).
// A tényleges riasztásokat a `notify-tire-alert` Edge Function küldi,
// amit a tires-küszöbtrigger hív meg (roadmap #1).
//
// Fizikai eszköz kell hozzá (szimulátoron/emulátoron a push token nem
// elérhető) – ezért minden lépés hibatűrő, és soha nem dob a hívóra.
//
// ─────────────────────────────────────────────────────────────
// FONTOS – EXPO GO ANDROIDON
//
// Az Expo Go az SDK 53 óta nem támogatja a push-értesítést Androidon, az
// SDK 55 óta pedig az expo-notifications már a puszta BETÖLTÉSKOR hibát
// dob: a modul importáláskor regisztrál egy token-figyelőt
// (DevicePushTokenAutoRegistration.fx), ami Expo Go + Android esetén
// `throw`-ol. Mivel ezt a fájlt az App.js legfelül importálja, egy
// statikus `import * as Notifications` az EGÉSZ appot leállítaná indításkor.
//
// Ezért a modult LUSTÁN, `require`-rel töltjük be, és Expo Go + Android
// esetén egyáltalán nem. Development/production buildben minden a régi
// módon működik; Expo Go-ban Androidon a push csendben kikapcsol.
// ─────────────────────────────────────────────────────────────

import Constants from "expo-constants";
import * as Device from "expo-device";
import { Platform } from "react-native";
import { supabase } from "./supabase";
import { log } from "./logger";
import { appLanguage, isMissingLanguageColumn } from "./appLanguage";

// storeClient = Expo Go (a bare/standalone a saját build)
const isExpoGo = Constants?.executionEnvironment === "storeClient";

// Elérhető-e egyáltalán a push ezen a futtatási környezeten?
export const PUSH_SUPPORTED = !(isExpoGo && Platform.OS === "android");

let NotificationsModule = null;

// Az expo-notifications lusta betöltése – csak ha a környezet támogatja.
// Az első betöltéskor egyszer beállítja az előtérbeli megjelenítést is.
function getNotifications() {
  if (!PUSH_SUPPORTED) return null;
  if (NotificationsModule) return NotificationsModule;

  try {
    NotificationsModule = require("expo-notifications");

    // Előtérben is jelenjen meg a banner + hang
    NotificationsModule.setNotificationHandler({
      handleNotification: async () => ({
        shouldShowBanner: true,
        shouldShowList: true,
        shouldPlaySound: true,
        shouldSetBadge: false,
      }),
    });
  } catch (e) {
    log.warn("expo-notifications nem tölthető be", e);
    NotificationsModule = null;
  }
  return NotificationsModule;
}

// Két külön csatorna, hogy a felhasználó Androidon KÜLÖN tudja némítani a
// napi emlékeztetőt és a valódi (kritikus abroncs) riasztást.
//   tire-alerts      – notify-tire-alert (vezetőknek, küszöb-átlépéskor)
//   upload-reminders – notify-missing-upload (sofőröknek, napi cron)
async function ensureAndroidChannel(Notifications) {
  if (Platform.OS !== "android") return;
  try {
    await Notifications.setNotificationChannelAsync("tire-alerts", {
      name: "Gumiabroncs-riasztások",
      importance: Notifications.AndroidImportance.HIGH,
      vibrationPattern: [0, 250, 250, 250],
      lightColor: "#ff5169",
    });
    await Notifications.setNotificationChannelAsync("upload-reminders", {
      name: "Adatfeltöltési emlékeztetők",
      importance: Notifications.AndroidImportance.DEFAULT,
      vibrationPattern: [0, 200],
      lightColor: "#39e6ff",
    });
  } catch (e) {
    log.warn("Android push-csatorna hiba", e);
  }
}

// Regisztrálja az eszköz push tokenjét a bejelentkezett userhez.
// Idempotens: a token UNIQUE, upsert-tel frissül. Visszatérés: token | null.
export async function registerPushToken() {
  try {
    if (!Device.isDevice) {
      // Emulátor/szimulátor – nincs valódi push token
      return null;
    }

    const Notifications = getNotifications();
    if (!Notifications) {
      // Expo Go + Android: a push itt nem elérhető (development build kell hozzá)
      return null;
    }

    await ensureAndroidChannel(Notifications);

    const existing = await Notifications.getPermissionsAsync();
    let status = existing.status;
    if (status !== "granted") {
      const req = await Notifications.requestPermissionsAsync();
      status = req.status;
    }
    if (status !== "granted") {
      log.info("Push-engedély megtagadva");
      return null;
    }

    const projectId =
      Constants?.expoConfig?.extra?.eas?.projectId ??
      Constants?.easConfig?.projectId;

    const tokenResp = await Notifications.getExpoPushTokenAsync(
      projectId ? { projectId } : undefined
    );
    const token = tokenResp?.data;
    if (!token) return null;

    const {
      data: { user },
    } = await supabase.auth.getUser();
    if (!user) return null;

    // UNIQUE(token) → onConflict token; a profil-hozzárendelés frissül.
    // language: az eszközön beállított app-nyelv – a push ezen a nyelven megy.
    const row = {
      profile_id: user.id,
      token,
      platform: Platform.OS,
      language: appLanguage(),
      updated_at: new Date().toISOString(),
    };
    let { error } = await supabase.from("push_tokens").upsert(row, { onConflict: "token" });
    if (isMissingLanguageColumn(error)) {
      const { language: _lang, ...legacy } = row;
      ({ error } = await supabase.from("push_tokens").upsert(legacy, { onConflict: "token" }));
    }
    if (error) log.warn("push_tokens upsert hiba", error);

    return token;
  } catch (e) {
    log.warn("registerPushToken hiba", e);
    return null;
  }
}

// Nyelvváltáskor: ennek az eszköznek a tokenjén frissül a nyelv, hogy a
// következő push már az új nyelven érkezzen. Hiba esetén csendben marad.
export async function syncPushLanguage() {
  try {
    if (!Device.isDevice) return;
    const Notifications = getNotifications();
    if (!Notifications) return;
    const projectId =
      Constants?.expoConfig?.extra?.eas?.projectId ?? Constants?.easConfig?.projectId;
    const tokenResp = await Notifications.getExpoPushTokenAsync(
      projectId ? { projectId } : undefined
    );
    const token = tokenResp?.data;
    if (!token) return;
    const { error } = await supabase.from("push_tokens").update({ language: appLanguage() }).eq("token", token);
    if (error && !isMissingLanguageColumn(error)) log.warn("push nyelv frissítése sikertelen", error);
  } catch (e) {
    log.warn("syncPushLanguage hiba", e);
  }
}

// Kijelentkezéskor / eszköz-leszereléskor: a token eltávolítása.
export async function unregisterPushToken() {
  try {
    if (!Device.isDevice) return;
    const Notifications = getNotifications();
    if (!Notifications) return;

    const projectId =
      Constants?.expoConfig?.extra?.eas?.projectId ?? Constants?.easConfig?.projectId;
    const tokenResp = await Notifications.getExpoPushTokenAsync(
      projectId ? { projectId } : undefined
    );
    const token = tokenResp?.data;
    if (token) {
      await supabase.from("push_tokens").delete().eq("token", token);
    }
  } catch (e) {
    log.warn("unregisterPushToken hiba", e);
  }
}
