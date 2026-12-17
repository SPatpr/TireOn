// Kerékjelölő: körbejárási sorrend + buborék-geometria
import { computeBubble, computeMapGeometry } from "../components/WheelPositionMap";
import { getStatsLayout } from "../components/stats/statsLayout";
import { buildWheelSequence } from "../lib/wheelSequence";

jest.mock("@expo/vector-icons", () => ({ MaterialCommunityIcons: () => null }));
jest.mock("react-native-reanimated", () => ({ __esModule: true, default: {} }));
jest.mock("react-i18next", () => ({ useTranslation: () => ({ t: (k) => k }) }));

const ids = (vehicle) => buildWheelSequence(getStatsLayout(vehicle)).map((s) => s.id);

test("4×2 vontató: bal első → jobb első → jobb hátsó külső/belső → bal hátsó belső/külső", () => {
  // RR2 / RL1 a külső kerék (TruckBlueprint geometria)
  expect(ids({ type: "truck" })).toEqual(["FL", "FR", "RR2", "RR1", "RL2", "RL1"]);
});

test("4×2 vontató: feliratok és tengelynevek", () => {
  const steps = buildWheelSequence(getStatsLayout({ type: "truck" }));
  expect(steps[0]).toMatchObject({ label: "Bal első kerék", axleLabel: "KORMÁNYZOTT TENGELY", side: "L", axleIndex: 0 });
  expect(steps[0].dual).toBeUndefined();
  expect(steps[2]).toMatchObject({
    id: "RR2", label: "Jobb hátsó · külső", axleLabel: "HAJTOTT TENGELY · IKERKERÉK", dual: "outer", axleIndex: 1,
  });
  expect(steps[4]).toMatchObject({ id: "RL2", label: "Bal hátsó · belső", dual: "inner" });
});

test("személyautó: óramutató szerint körbe", () => {
  expect(ids({ type: "car" })).toEqual(["FL", "FR", "RR", "RL"]);
});

test("3 tengelyes szimpla pótkocsi: jobb oldal hátra, bal oldal előre", () => {
  expect(ids({ type: "trailer", axle_count: 3 })).toEqual([
    "T1_L", "T1_R", "T2_R", "T3_R", "T3_L", "T2_L",
  ]);
});

test("vegyes pótkocsi (szimpla + 2 iker): ikerpárnál jobb oldalon külső→belső, bal oldalon belső→külső", () => {
  const vehicle = {
    type: "trailer",
    axle_config: [{ wheels_per_side: 1 }, { wheels_per_side: 2 }, { wheels_per_side: 2 }],
  };
  expect(ids(vehicle)).toEqual([
    "T1_L", "T1_R",
    "T2_RO", "T2_RI", "T3_RO", "T3_RI",
    "T3_LI", "T3_LO", "T2_LI", "T2_LO",
  ]);
});

test("minden kerék pontosan egyszer szerepel", () => {
  const layout = getStatsLayout({ type: "trailer", axle_config: [{ wheels_per_side: 2 }, { wheels_per_side: 2 }, { wheels_per_side: 2 }] });
  const seq = ids({ type: "trailer", axle_config: layout.axles.map(() => ({ wheels_per_side: 2 })) });
  expect(new Set(seq).size).toBe(12);
  expect([...seq].sort()).toEqual(layout.wheels.map((w) => w.code).sort());
});

test("geometria: a referencia 4×2 koordinátái", () => {
  const geo = computeMapGeometry(getStatsLayout({ type: "truck" }));
  const at = (code) => geo.wheels.find((w) => w.code === code);
  expect(at("RL1")).toMatchObject({ x: 68, y: 206, dual: "outer" });
  expect(at("RL2")).toMatchObject({ x: 91, dual: "inner" });
  expect(at("RR1")).toMatchObject({ x: 229, dual: "inner" });
  expect(at("RR2")).toMatchObject({ x: 252, dual: "outer" });
  expect(at("FL").x).toBe(83);
  expect(geo.height).toBe(268);
});

test("buborék: a mérendő kerék oldalán, a külső mindig a jármű szélén", () => {
  const geo = computeMapGeometry(getStatsLayout({ type: "truck" }));
  const right = computeBubble(geo.wheels.find((w) => w.code === "RR1"));
  expect(right).toMatchObject({ left: 192, top: 84, dual: "inner", order: ["inner", "outer"] });
  const left = computeBubble(geo.wheels.find((w) => w.code === "RL1"));
  expect(left).toMatchObject({ left: 8, top: 84, dual: "outer", order: ["outer", "inner"] });
  expect(computeBubble(geo.wheels.find((w) => w.code === "FL"))).toBeNull();
});
