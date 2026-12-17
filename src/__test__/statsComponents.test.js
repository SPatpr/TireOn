// =============================================================
// Jármű-statisztika komponensek – elrendezés + renderelés mock adattal
// =============================================================

import { act, create } from "react-test-renderer";
import { Text } from "react-native";

jest.mock("react-i18next", () => ({
  useTranslation: () => ({ t: (k, o) => (o ? `${k} ${JSON.stringify(o)}` : k) }),
  initReactI18next: { type: "3rdParty", init: () => {} },
}));
// A Reanimated 4 saját mockja a worklets natív modult is igényli → minimál mock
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

const { getStatsLayout, shortWheelLabel } = require("../components/stats/statsLayout");
const TireBlueprint = require("../components/stats/TireBlueprint").default;
const TrendChart = require("../components/stats/TrendChart").default;
const WheelChipGroup = require("../components/stats/WheelChip").default;
const ReplacementList = require("../components/stats/ReplacementList").default;
const WearBars = require("../components/stats/WearBars").default;
const DamageHotspot = require("../components/stats/DamageHotspot").default;
const EventTimeline = require("../components/stats/EventTimeline").default;
const StatsSkeleton = require("../components/stats/StatsSkeleton").default;

const texts = (tree) => tree.root.findAllByType(Text).map((n) => [].concat(n.props.children).join(""));
// Érinthető elemek a legkülső (kompozit) szinten, duplikáció nélkül
const pressables = (tree) =>
  tree.root.findAll((n) => typeof n.type !== "string" && typeof n.props.onPress === "function"
    && !(n.parent && n.parent.props.onPress === n.props.onPress));
const layoutEvent = (width, height = 300) => ({ nativeEvent: { layout: { width, height, x: 0, y: 0 } } });

describe("getStatsLayout", () => {
  it("kamion: 2 tengely, 6 kerék, a meglévő kódokkal", () => {
    const l = getStatsLayout({ type: "truck" });
    expect(l.kind).toBe("truck");
    expect(l.wheels.map((w) => w.code)).toEqual(["FL", "FR", "RL1", "RL2", "RR1", "RR2"]);
    expect(l.labels.RL1).toBe("Bal hátsó 1");
    expect(l.indexOf("RR2")).toBe(5);
  });
  it("autó: 4 kerék", () => {
    expect(getStatsLayout({ type: "car" }).wheels.map((w) => w.code)).toEqual(["FL", "FR", "RL", "RR"]);
  });
  it("pótkocsi: vegyes tengelykiosztás", () => {
    const l = getStatsLayout({ type: "trailer", axle_config: [{ wheels_per_side: 2 }, { wheels_per_side: 2 }, { wheels_per_side: 1 }] });
    expect(l.kind).toBe("trailer");
    expect(l.wheels).toHaveLength(10);
    expect(l.axles[0].wheels.map((w) => [w.code, w.outer])).toEqual([
      ["T1_LO", true], ["T1_LI", false], ["T1_RI", false], ["T1_RO", true],
    ]);
  });
  it("rövid felirat a csoportos chipekhez", () => {
    expect(shortWheelLabel("Bal 2. tengely · külső")).toBe("Bal külső");
    expect(shortWheelLabel("Jobb 1. tengely")).toBe("Jobb");
  });
});

describe("komponensek renderelése", () => {
  const truck = getStatsLayout({ type: "truck" });
  const THR = { mm: [4, 8, 12], bar: [6, 7.5, 8.5] };

  it("TireBlueprint: kerekenként egy érintési zóna, koppintás visszaadja a kódot", () => {
    const onWheelPress = jest.fn();
    let tree;
    act(() => {
      tree = create(
        <TireBlueprint
          layout={truck} thresholds={THR} mode="mm" onWheelPress={onWheelPress}
          tires={{ FL: { mm: 14, bar: 8.9 }, RL1: { mm: 3.8, bar: 8.6 } }}
        />,
      );
    });
    const sized = tree.root.findAll((n) => typeof n.props.onLayout === "function");
    act(() => sized.forEach((n) => n.props.onLayout(layoutEvent(326))));
    const zones = pressables(tree).filter((p) => p.props.accessibilityLabel);
    expect(zones).toHaveLength(6);
    act(() => zones[2].props.onPress());
    expect(onWheelPress).toHaveBeenCalledWith("RL1");
    // Az iker-pár zónái nem fedik egymást
    const [lo, li] = [zones[2].props.style, zones[3].props.style];
    expect(lo.left + lo.width).toBeLessThanOrEqual(li.left + 0.001);
  });

  it("TireBlueprint pótkocsi stub 5 tengellyel", () => {
    const l = getStatsLayout({ type: "trailer", axle_config: Array(5).fill({ wheels_per_side: 2 }) });
    act(() => {
      create(<TireBlueprint layout={l} thresholds={THR} stub />);
    });
  });

  it("TrendChart: üres állapotok és tooltip", () => {
    const to = new Date("2026-10-29T12:00:00");
    const from = new Date("2026-07-31T12:00:00");
    let tree;
    act(() => {
      tree = create(<TrendChart series={[]} metric="mm" kind="truck" thresholds={THR.mm} from={from} to={to} hasSelection={false} />);
    });
    expect(texts(tree)).toContain("stats.trends.emptyNoWheelTitle");

    const series = [{ code: "FL", label: "Bal első", index: 0, points: [
      { date: new Date("2026-08-15T12:00:00"), value: 12 },
      { date: new Date("2026-10-20T12:00:00"), value: 10.5 },
    ] }];
    act(() => {
      tree.update(<TrendChart series={series} metric="mm" kind="truck" thresholds={THR.mm} from={from} to={to} hasSelection />);
    });
    const host = tree.root.findAll((n) => typeof n.props.onLayout === "function")[0];
    act(() => host.props.onLayout(layoutEvent(326, 184)));
    // A 2. pont pixel-pozíciója: x = 30 + (81/90) × 286, y = 10 + (1 − 10,5/18) × 150
    const x = 30 + ((new Date("2026-10-20T12:00:00") - from) / (to - from)) * 286;
    const y = 10 + (1 - 10.5 / 18) * 150;
    const tap = pressables(tree)[0];
    act(() => tap.props.onPress({ nativeEvent: { locationX: x + 5, locationY: y - 5 } }));
    expect(texts(tree)).toContain("10,5 mm");
    // Messze koppintva bezárul
    act(() => tap.props.onPress({ nativeEvent: { locationX: 40, locationY: 170 } }));
    expect(texts(tree)).not.toContain("10,5 mm");
  });

  it("WheelChipGroup: 8 fölött tengelyenként csoportosít", () => {
    const l = getStatsLayout({ type: "trailer", axle_config: Array(3).fill({ wheels_per_side: 2 }) });
    const onToggle = jest.fn();
    let tree;
    act(() => {
      tree = create(<WheelChipGroup layout={l} selected={["T1_LO"]} onToggle={onToggle} />);
    });
    const t = texts(tree);
    expect(t.filter((s) => s.startsWith("stats.trends.axleGroup"))).toHaveLength(3);
    expect(t).toContain("Bal külső");
  });

  it("többi kártya-törzs", () => {
    act(() => {
      create(
        <ReplacementList
          hasOdometer
          rows={[
            { code: "RL1", label: "Bal hátsó 1", urgency: "urgent", days: 23, dueDate: new Date(), kmLeft: 8400, atKm: 520300, currentMm: 3.8, n: 5 },
            { code: "FR", label: "Jobb első", urgency: "nodata", days: null, dueDate: null, kmLeft: null, atKm: null, currentMm: 9, n: 2 },
          ]}
        />,
      );
      create(
        <WearBars
          rows={[{ code: "FL", label: "Bal első", rate: 0.084 }, { code: "FR", label: "Jobb első", rate: 0.06 }, { code: "RL1", label: "Bal hátsó 1", rate: null }]}
          outlier={{ position: "FL", rate: 0.084, othersAvg: 0.06, ratio: 1.4, pct: 40 }}
        />,
      );
      create(<DamageHotspot hotspot={{ total: 3, rows: [{ position: "RR2", n: 2, share: 1, pct: 67 }] }} labels={truck.labels} totalPositions={6} />);
      create(
        <EventTimeline
          items={[
            { key: "1", type: "inspection", date: new Date(), meta: "Kovács Péter", lateDays: 10 },
            { key: "2", type: "missed", date: new Date(), meta: "" },
          ]}
          counts={{ all: 2, inspection: 2 }} filter="all" onFilterChange={() => {}} total={12} onLoadMore={() => {}}
        />,
      );
      create(<StatsSkeleton />);
    });
  });
});

test("FIX-02: tömör kerékfelirat a Kopási ütemhez", () => {
  const { compactWheelLabel } = require("../components/stats/statsLayout");
  expect(compactWheelLabel("Bal 2. tengely · külső")).toBe("2. bal külső");
  expect(compactWheelLabel("Jobb 1. tengely")).toBe("1. jobb");
  expect(compactWheelLabel("Bal hátsó 1")).toBe("Bal hátsó 1");
  expect(compactWheelLabel(null)).toBe("");
});
