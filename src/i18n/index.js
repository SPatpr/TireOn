/* eslint-disable import/no-named-as-default-member */
// (i18n.use / i18n.changeLanguage az i18next dokumentált, idiomatikus API-ja)
// =============================================================
// i18n konfiguráció – i18next + react-i18next
//
// Nyelvek: Magyar (hu, ALAPÉRTELMEZETT) és Angol (en).
// A választott nyelv AsyncStorage-ban perzisztálódik → app-újraindítás
// után is megmarad. A nyelvváltás azonnal frissíti a UI-t (a useTranslation
// hookot használó komponensek automatikusan újrarenderelődnek).
// =============================================================

import AsyncStorage from "@react-native-async-storage/async-storage";
import { NativeModules, Platform } from "react-native";
import i18n from "i18next";
import { initReactI18next } from "react-i18next";

import en from "./en.json";
import hu from "./hu.json";

const STORAGE_KEY = "app.language";

export const LANGUAGES = [
  { code: "hu", label: "Magyar", short: "HU", flag: "🇭🇺" },
  { code: "en", label: "English", short: "EN", flag: "🇬🇧" },
];

const SUPPORTED = LANGUAGES.map((l) => l.code);
const FALLBACK = "hu";

// Eszköz nyelvének kinyerése (extra függőség nélkül, natív modulokból).
function getDeviceLanguage() {
  try {
    const raw =
      Platform.OS === "ios"
        ? NativeModules.SettingsManager?.settings?.AppleLocale ||
          NativeModules.SettingsManager?.settings?.AppleLanguages?.[0]
        : NativeModules.I18nManager?.localeIdentifier;
    if (!raw) return null;
    return String(raw).slice(0, 2).toLowerCase();
  } catch {
    return null;
  }
}

i18n.use(initReactI18next).init({
  resources: {
    hu: { translation: hu },
    en: { translation: en },
  },
  lng: FALLBACK, // első render magyarul; a mentett/eszköz-nyelvre initLanguage vált
  fallbackLng: FALLBACK,
  supportedLngs: SUPPORTED,
  interpolation: { escapeValue: false }, // a React már XSS-védett
  returnNull: false,
  react: { useSuspense: false },
});

// Induláskor: a mentett nyelv (vagy az eszköz nyelve) beállítása.
export async function initLanguage() {
  try {
    const saved = await AsyncStorage.getItem(STORAGE_KEY);
    const device = getDeviceLanguage();
    const chosen =
      (saved && SUPPORTED.includes(saved) && saved) ||
      (device && SUPPORTED.includes(device) && device) ||
      FALLBACK;
    if (chosen !== i18n.language) {
      await i18n.changeLanguage(chosen);
    }
  } catch {
    // Hiba esetén marad az alapértelmezett (hu) – nem blokkoló
  }
}

// Nyelvváltás + perzisztálás. A UI azonnal frissül (react-i18next).
export async function setLanguage(code) {
  if (!SUPPORTED.includes(code)) return;
  await i18n.changeLanguage(code);
  try {
    await AsyncStorage.setItem(STORAGE_KEY, code);
  } catch {
    // A perzisztálás hibája nem kritikus – a nyelv a munkamenetre így is vált
  }
}

export default i18n;
