// Mérés-varázsló: kritikus jelzés és pozíciórajz
import { act, create } from "react-test-renderer";
import { getStatsLayout } from "../components/stats/statsLayout";
import WheelPositionMap from "../components/WheelPositionMap";
import { criticalFlags } from "../lib/tireLimits";

jest.mock("@expo/vector-icons", () => ({ MaterialCommunityIcons: () => null }));
jest.mock("react-i18next", () => ({ useTranslation: () => ({ t: (k) => k }) }));
// A Reanimated 4 saját mockja a worklets natív modult is igényli → minimál mock
jest.mock("react-native-reanimated", () => {
  const { View } = require("react-native");
  const ease = () => 0;
  return {
    __esModule: true,
    default: { View },
    useSharedValue: (v) => ({ value: v }),
    useAnimatedStyle: (fn) => fn(),
    withRepeat: (v) => v,
    withTiming: (v) => v,
    withSequence: (...v) => v[v.length - 1],
    Easing: { out: () => ease, inOut: () => ease, ease },
  };
});

test.each([
  [{ bar: "8,5", mm: "12" }, "truck", { bar: false, mm: false, any: false }],
  [{ bar: "8.5", mm: "2" }, "truck", { bar: false, mm: true, any: true }],
  [{ bar: "8.5", mm: "4" }, "truck", { bar: false, mm: true, any: true }],
  [{ bar: "8.5", mm: "4" }, "trailer", { bar: false, mm: false, any: false }],
  [{ bar: "6", mm: "" }, "truck", { bar: true, mm: false, any: true }],
  [{ bar: "2", mm: "5" }, "car", { bar: false, mm: false, any: false }],
  [{}, "truck", { bar: false, mm: false, any: false }],
  [undefined, undefined, { bar: false, mm: false, any: false }],
])("criticalFlags(%j, %s)", (values, type, expected) => {
  expect(criticalFlags(values, type)).toEqual(expected);
});

const count = (tree, state) => tree.root.findAll((n) => n.type === "View" && n.props.testID === `wheel-${state}`).length;
// régi teszt-formátum (mounted/done) → az új statusById prop
const render = (vehicle, { current, mounted = [], done = [] }) => {
  const statusById = Object.fromEntries(mounted.map((c) => [c, done.includes(c) ? "done" : "todo"]));
  let tree;
  act(() => {
    tree = create(<WheelPositionMap layout={getStatsLayout(vehicle)} currentId={current} statusById={statusById} label="x" />);
  });
  return tree;
};
const bubbleOf = (tree) => tree.root.findAll((n) => n.props.testID === "thought-bubble");

test("kamion: egy soron lévő, mért és hiányzó kerék külön állapotban", () => {
  const tree = render({ type: "truck" }, { current: "FR", mounted: ["FL", "FR", "RL2"], done: ["FL"] });
  expect(["current", "done", "todo", "missing"].map((s) => count(tree, s))).toEqual([1, 1, 1, 3]);
});

test("ikerkerekes pótkocsi: tengelyenként 4 kerék", () => {
  const tree = render(
    { type: "trailer", axle_config: [{ wheels_per_side: 2 }, { wheels_per_side: 2 }] },
    { current: "T1_LI", mounted: ["T1_LO", "T1_LI"], done: [] },
  );
  expect(count(tree, "current")).toBe(1);
  expect(["todo", "missing"].map((s) => count(tree, s))).toEqual([1, 6]);
});

test("szimpla kerék: nincs gondolatbuborék", () => {
  const tree = render({ type: "truck" }, { current: "FL", mounted: ["FL", "FR"] });
  expect(bubbleOf(tree)).toHaveLength(0);
});

test("ikerkerék: buborék, a jó kerék kiemelve", () => {
  const tree = render({ type: "truck" }, { current: "RR1", mounted: ["RR1", "RR2"] });
  expect(bubbleOf(tree).length).toBeGreaterThan(0);
  expect(tree.root.findAll((n) => n.type === "View" && n.props.testID === "bubble-wheel-highlighted")).toHaveLength(1);
});
