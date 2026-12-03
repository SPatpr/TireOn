// =============================================================
// Statisztika-elrendezés – tengelyek és kerekek a járműből
//
// A pozíciókódok és feliratok a meglévő blueprintekből jönnek
// (TruckBlueprint / CarBlueprint / getTrailerLayout) – itt csak
// tengelyekbe rendezzük őket, oldallal és külső/belső jelzővel, hogy a
// kompakt statisztika-blueprint bármely konfigurációra generálható legyen.
//
// A kerekek sorrendje (index) a labels kulcs-sorrendje: tengelyenként
// balról jobbra. Ez STABIL, a kerék-paletta (wheelStyle) erre épül.
// =============================================================

import { LABELS as CAR_LABELS } from "../../screens/tires/components/CarBlueprint";
import { getTrailerLayout } from "../../screens/tires/components/TrailerBlueprint";
import { LABELS as TRUCK_LABELS } from "../../screens/tires/components/TruckBlueprint";
import { isTrailerType } from "../../lib/vehicleStats";

// wheel: { code, label, side: 'L' | 'R', outer: boolean }
const w = (code, label, side, outer = true) => ({ code, label, side, outer });

// A TruckBlueprint geometriája szerint az RL1 / RR2 a külső kerék (x 56 / 370)
const truckAxles = () => [
  { index: 1, twin: false, wheels: [w("FL", TRUCK_LABELS.FL, "L"), w("FR", TRUCK_LABELS.FR, "R")] },
  {
    index: 2,
    twin: true,
    wheels: [
      w("RL1", TRUCK_LABELS.RL1, "L", true),
      w("RL2", TRUCK_LABELS.RL2, "L", false),
      w("RR1", TRUCK_LABELS.RR1, "R", false),
      w("RR2", TRUCK_LABELS.RR2, "R", true),
    ],
  },
];

const carAxles = () => [
  { index: 1, twin: false, wheels: [w("FL", CAR_LABELS.FL, "L"), w("FR", CAR_LABELS.FR, "R")] },
  { index: 2, twin: false, wheels: [w("RL", CAR_LABELS.RL, "L"), w("RR", CAR_LABELS.RR, "R")] },
];

const trailerAxles = (axleSpec, twinWheels) => {
  const { config, labels } = getTrailerLayout(axleSpec, twinWheels);
  return config.map((axle, i) => {
    const n = i + 1;
    const twin = axle.wheels_per_side === 2;
    const codes = twin
      ? [[`T${n}_LO`, "L", true], [`T${n}_LI`, "L", false], [`T${n}_RI`, "R", false], [`T${n}_RO`, "R", true]]
      : [[`T${n}_L`, "L", true], [`T${n}_R`, "R", true]];
    return { index: n, twin, wheels: codes.map(([code, side, outer]) => w(code, labels[code], side, outer)) };
  });
};

// vehicle: { type, axle_config?, axle_count?, twin_wheels? }
// Visszaad: { kind: 'truck'|'trailer'|'car', axles, wheels, labels, indexOf }
export const getStatsLayout = (vehicle) => {
  const type = vehicle?.type ?? "truck";
  let kind = "truck";
  let axles;
  if (isTrailerType(type)) {
    kind = "trailer";
    axles = trailerAxles(vehicle?.axle_config ?? vehicle?.axle_count, !!vehicle?.twin_wheels);
  } else if (type === "car") {
    kind = "car";
    axles = carAxles();
  } else {
    axles = truckAxles();
  }

  const wheels = axles.flatMap((a) => a.wheels.map((wh) => ({ ...wh, axle: a.index })));
  const labels = Object.fromEntries(wheels.map((wh) => [wh.code, wh.label]));
  const order = Object.fromEntries(wheels.map((wh, i) => [wh.code, i]));
  return { kind, axles, wheels, labels, indexOf: (code) => order[code] ?? 0 };
};

// Csoportos (8+ kerék) chipekhez: a felirat tengely-rész nélkül, mert a
// csoport-címke már megmondja a tengelyt ("Bal 2. tengely · külső" → "Bal külső")
// (FIX-02: a „·” nélkül a keskeny chipben is kifér)
export const shortWheelLabel = (label) =>
  String(label ?? "")
    .replace(/\s*\d+\.\s*tengely\s*/i, " ")
    .replace(/\s*·\s*/g, " ")
    .replace(/\s+/g, " ")
    .trim();

// Tömör felirat keskeny oszlophoz (Kopási ütem, FIX-02): a tengely száma elöl,
// így a 12 kerék sem tévedhető össze ("Bal 2. tengely · külső" → "2. bal külső").
// Kamion/autó feliratát nem változtatja ("Bal hátsó 1").
export const compactWheelLabel = (label) => {
  const s = String(label ?? "");
  const m = /^(Bal|Jobb)\s+(\d+)\.\s*tengely(?:\s*·\s*(külső|belső))?$/i.exec(s.trim());
  if (!m) return s;
  return [`${m[2]}.`, m[1].toLowerCase(), m[3]?.toLowerCase()].filter(Boolean).join(" ");
};
