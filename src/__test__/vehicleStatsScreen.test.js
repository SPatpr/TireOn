// =============================================================
// VehicleStatsScreen – állapotok mockolt RPC-vel
//   teljes adat · üres (új jármű) · hiba + újra · jogosultság nélkül
//   (toast + vissza) · kerék-koppintásos szűrés és visszaállítás
// =============================================================

import { act, create } from "react-test-renderer";
import { Text } from "react-native";

jest.mock("react-i18next", () => ({
  useTranslation: () => ({ t: (k, o) => (o ? `${k} ${JSON.stringify(o)}` : k) }),
  initReactI18next: { type: "3rdParty", init: () => {} },
}));
jest.mock("react-native-reanimated", () => {
  const { View } = require("react-native");
  const passthrough = (C) => C;
  const anim = { duration: () => anim };
  return {
    __esModule: true,
    default: { View, createAnimatedComponent: passthrough },
    createAnimatedComponent: passthrough,
    useSharedValue: (v) => ({ value: v }),
    useAnimatedProps: (fn) => fn(),
    useAnimatedStyle: (fn) => fn(),
    withRepeat: (v) => v,
    withTiming: (v) => v,
    Easing: { inOut: () => () => 0, ease: () => 0 },
    FadeIn: anim,
  };
});
jest.mock("expo-haptics", () => ({
  selectionAsync: jest.fn(),
  impactAsync: jest.fn(),
  notificationAsync: jest.fn(),
  ImpactFeedbackStyle: {},
  NotificationFeedbackType: {},
}));
jest.mock("react-native-safe-area-context", () => {
  const { View } = require("react-native");
  return { SafeAreaView: View };
});
const mockToast = { error: jest.fn(), success: jest.fn(), info: jest.fn(), warning: jest.fn() };
jest.mock("../components/ToastProvider", () => ({ useToast: () => mockToast }));
jest.mock("../api/profileApi", () => ({ getProfile: jest.fn(async () => ({ role: "admin" })) }));
jest.mock("../api/statsAPI", () => {
  class StatsAccessError extends Error {}
  return { StatsAccessError, getVehicleStats: jest.fn(), getVehicleEvents: jest.fn() };
});

const statsAPI = require("../api/statsAPI");
const { clearVehicleStatsCache } = require("../hooks/useVehicleStats");
const VehicleStatsScreen = require("../screens/VehicleStatsScreen").default;

const NOW = Date.now();
const day = (n) => new Date(NOW - n * 86400000).toISOString();

const FULL = {
  vehicle: { id: 10, type: "truck", plate_number: "ABC-123", brand: "Volvo", model: "FH", year: 2021, current_km: 130000 },
  settings: { inspection_interval_days: 30 },
  tires: [
    { id: 1, position: "FL", current_mm: 3.8, current_bar: 8.6 },
    { id: 2, position: "FR", current_mm: 11, current_bar: 8.4 },
  ],
  measurements: [60, 30, 0].flatMap((d, i) => [
    { id: i, tire_id: 1, position: "FL", measured_at: day(d), mm: 6 - i, bar: 8.6, km: 110000 + i * 10000 },
    { id: 10 + i, tire_id: 2, position: "FR", measured_at: day(d), mm: 12 - i * 0.5, bar: 8.4, km: 110000 + i * 10000 },
  ]),
  sessions: [{ id: "s1", date: day(0), km: 130000, positions: 2, user_name: "Kovács Péter" }],
  damage: [],
};
const EVENTS = {
  items: [{ id: "i:s1", type: "inspection", date: day(0), user_name: "Kovács Péter", km: 130000 }],
  counts: { all: 1, inspection: 1, mount: 0, rotation: 0, damage: 0 },
  total: 1,
};

const texts = (tree) => tree.root.findAllByType(Text).map((n) => [].concat(n.props.children).join(""));
const nav = () => ({ goBack: jest.fn(), canGoBack: () => true, navigate: jest.fn() });
const flush = async () => {
  for (let i = 0; i < 5; i += 1) await act(async () => {});
};

const render = async (navigation = nav()) => {
  let tree;
  await act(async () => {
    tree = create(<VehicleStatsScreen route={{ params: { vehicleId: 10 } }} navigation={navigation} />);
  });
  await flush();
  return tree;
};

beforeEach(() => {
  jest.clearAllMocks();
  clearVehicleStatsCache();
  statsAPI.getVehicleEvents.mockResolvedValue(EVENTS);
});

describe("VehicleStatsScreen", () => {
  it("teljes adat: összegzés, kártyák, 90 napos alapidőtáv", async () => {
    statsAPI.getVehicleStats.mockResolvedValue(FULL);
    const tree = await render();
    const all = texts(tree).join("\n");
    expect(all).toContain("Volvo FH · ABC-123");
    expect(all).toContain('stats.summary.year {"year":"2021-es"}');
    expect(all).toContain("130\u00a0000 km");
    expect(all).toContain("stats.blueprint.title");
    expect(all).toContain("stats.trends.title");
    expect(all).toContain("stats.replacement.title");
    expect(all).toContain("stats.wear.title");
    expect(all).toContain("stats.events.timeline");
    expect(all).toContain('stats.trends.subtitle {"unit":"mm","range":"stats.range.last90"}');
    // az RPC az időtáv kezdetével (≈ 90 nap) hívódik
    const since = statsAPI.getVehicleStats.mock.calls[0][1];
    expect(Math.round((NOW - since.getTime()) / 86400000)).toBe(90);
    expect(statsAPI.getVehicleEvents).toHaveBeenCalledWith(10, expect.objectContaining({ type: "all", limit: 10, offset: 0 }));
  });

  it("üres (új jármű): csak összegzés + üres kártya, idővonal nem töltődik", async () => {
    statsAPI.getVehicleStats.mockResolvedValue({
      ...FULL,
      tires: FULL.tires.map((t) => ({ ...t, current_mm: null, current_bar: null })),
      measurements: [],
      sessions: [],
    });
    const navigation = nav();
    const tree = await render(navigation);
    const all = texts(tree).join("\n");
    expect(all).toContain("stats.empty.title");
    expect(all).toContain("stats.summary.never");
    expect(all).not.toContain("stats.trends.title");
    expect(statsAPI.getVehicleEvents).not.toHaveBeenCalled();
  });

  it("hiba: hibakártya, az Újra gomb újrapróbál", async () => {
    statsAPI.getVehicleStats.mockRejectedValueOnce(new Error("net")).mockResolvedValue(FULL);
    const tree = await render();
    expect(texts(tree)).toContain("stats.loadError");
    const retry = tree.root.findAll((n) => n.props.accessibilityRole === "button"
      && typeof n.props.onPress === "function"
      && n.findAllByType(Text).some((x) => x.props.children === "stats.retry"))[0];
    await act(async () => retry.props.onPress());
    await flush();
    expect(texts(tree)).toContain("stats.blueprint.title");
  });

  it("jogosultság nélkül: toast + vissza, adat nincs", async () => {
    statsAPI.getVehicleStats.mockRejectedValue(new statsAPI.StatsAccessError("no"));
    const navigation = nav();
    const tree = await render(navigation);
    expect(mockToast.error).toHaveBeenCalledWith("stats.noAccess");
    expect(navigation.goBack).toHaveBeenCalled();
    expect(texts(tree).join("\n")).not.toContain("stats.blueprint.title");
  });

  it("kerék-koppintás szűr, a 'Szűrés törlése' visszaállít", async () => {
    statsAPI.getVehicleStats.mockResolvedValue(FULL);
    const tree = await render();
    const bp = tree.root.findAll((n) => typeof n.props.onWheelPress === "function")[0];
    await act(async () => bp.props.onWheelPress("FL"));
    let all = texts(tree).join("\n");
    expect(all).toMatch(/stats\.trends\.filtered/);
    expect(all).toContain('stats.trends.compareCount {"selected":1,"total":6}');

    const clear = tree.root.findAll((n) => n.props.accessibilityLabel === "stats.trends.clearFilter"
      && typeof n.props.onPress === "function")[0];
    await act(async () => clear.props.onPress());
    all = texts(tree).join("\n");
    expect(all).not.toMatch(/stats\.trends\.filtered/);
    expect(all).toContain('stats.trends.compareCount {"selected":6,"total":6}');
  });
});
