// =============================================================
// Push-értesítések betöltése futtatási környezetenként
//
// Az SDK 55 óta az expo-notifications már a puszta BETÖLTÉSKOR hibát dob
// Expo Go + Android környezetben. Mivel a pushNotifications.js-t az App.js
// legfelül importálja, egy statikus import az egész appot leállítaná.
//
// Ez a teszt azt őrzi, hogy Expo Go + Androidon az expo-notifications
// SOHA ne töltődjön be – ha valaki később visszaírja statikus importra,
// itt azonnal elbukik.
// =============================================================

// Minden esetben friss modul-regiszterrel, környezetenként beállítva
function loadPushModule({
  os, executionEnvironment, isDevice = true, storage = {}, userId = "user-1", permission = "denied",
}) {
  const loaded = { notifications: false };
  const calls = { deleted: [], requested: 0 };
  let mod;

  // Az expo-notifications-t a modul LUSTÁN, már az izoláción kívül tölti be –
  // a fő regiszterben ne maradjon bent egy korábbi teszt példánya
  jest.resetModules();
  jest.isolateModules(() => {
    jest.doMock("react-native", () => ({ Platform: { OS: os } }));
    jest.doMock("expo-constants", () => ({
      __esModule: true,
      default: { executionEnvironment, expoConfig: {}, easConfig: {} },
    }));
    jest.doMock("expo-device", () => ({ isDevice }));
    // A logger (és rajta át az AsyncStorage/Sentry) itt nem tárgya a tesztnek
    jest.doMock("../lib/logger", () => ({
      log: { debug: jest.fn(), info: jest.fn(), warn: jest.fn(), error: jest.fn() },
    }));
    // Memóriában tartott AsyncStorage – a felhasználói push-kapcsoló itt él
    jest.doMock("@react-native-async-storage/async-storage", () => ({
      __esModule: true,
      default: {
        getItem: jest.fn(async (k) => (k in storage ? storage[k] : null)),
        setItem: jest.fn(async (k, v) => { storage[k] = v; }),
      },
    }));
    jest.doMock("../lib/currentUser", () => ({ getCurrentUserId: () => userId }));
    jest.doMock("../lib/supabase", () => ({
      supabase: {
        auth: { getUser: jest.fn().mockResolvedValue({ data: { user: { id: userId } } }) },
        from: jest.fn(() => ({
          delete: () => ({ eq: async (_col, token) => { calls.deleted.push(token); return { error: null }; } }),
          upsert: async () => ({ error: null }),
        })),
      },
    }));
    // Ha bárki betölti, azt feljegyezzük – és Expo Go + Androidon ez
    // PONTOSAN az, ami a valóságban leállítaná az appot.
    jest.doMock("expo-notifications", () => {
      loaded.notifications = true;
      return {
        setNotificationHandler: jest.fn(),
        getPermissionsAsync: jest.fn().mockResolvedValue({ status: permission }),
        requestPermissionsAsync: jest.fn(async () => { calls.requested += 1; return { status: permission }; }),
        getExpoPushTokenAsync: jest.fn().mockResolvedValue({ data: "ExponentPushToken[test]" }),
        setNotificationChannelAsync: jest.fn(),
        AndroidImportance: { HIGH: 4, DEFAULT: 3 },
      };
    });

    mod = require("../lib/pushNotifications");
  });

  return { mod, loaded, calls, storage };
}

describe("expo-notifications betöltése", () => {
  beforeEach(() => jest.spyOn(console, "warn").mockImplementation(() => {}));
  afterEach(() => jest.restoreAllMocks());

  it("Expo Go + Android: az IMPORTÁLÁS nem tölti be a modult (nincs indítási összeomlás)", () => {
    const { mod, loaded } = loadPushModule({ os: "android", executionEnvironment: "storeClient" });
    expect(mod.PUSH_SUPPORTED).toBe(false);
    expect(loaded.notifications).toBe(false);
  });

  it("Expo Go + Android: a regisztráció sem tölti be, csendben null-t ad", async () => {
    const { mod, loaded } = loadPushModule({ os: "android", executionEnvironment: "storeClient" });
    await expect(mod.registerPushToken()).resolves.toBeNull();
    await expect(mod.unregisterPushToken()).resolves.toBeUndefined();
    expect(loaded.notifications).toBe(false);
  });

  it("Expo Go + iOS: támogatott (ott nem dob, csak figyelmeztet)", () => {
    const { mod } = loadPushModule({ os: "ios", executionEnvironment: "storeClient" });
    expect(mod.PUSH_SUPPORTED).toBe(true);
  });

  it("saját build Androidon: támogatott", () => {
    const { mod } = loadPushModule({ os: "android", executionEnvironment: "standalone" });
    expect(mod.PUSH_SUPPORTED).toBe(true);
  });

  it("a modul LUSTÁN töltődik: importáláskor még akkor sem, ha támogatott", () => {
    const { loaded } = loadPushModule({ os: "android", executionEnvironment: "standalone" });
    expect(loaded.notifications).toBe(false);
  });

  it("támogatott környezetben a regisztráció betölti és használja", async () => {
    const { mod, loaded } = loadPushModule({ os: "android", executionEnvironment: "standalone" });
    // az engedélyt a mock megtagadja → null, de a modul betöltődött
    await expect(mod.registerPushToken()).resolves.toBeNull();
    expect(loaded.notifications).toBe(true);
  });
});

// =============================================================
// Felhasználói Értesítések-kapcsoló (Profil → Beállítások)
// =============================================================
