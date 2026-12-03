// =============================================================
// wheelSequence – a mérés-varázsló kerék-lépései a jármű elrendezéséből
//
// Bemenet: getStatsLayout() eredménye (tengelyek, oldal, külső/belső).
// Kimenet: lépések körbejárási (óramutató szerinti) sorrendben:
//   1. első tengely balról jobbra
//   2. jobb oldal elölről hátrafelé (ikerpárnál külső → belső)
//   3. bal oldal hátulról előre (ikerpárnál belső → külső)
// Így a mérő egyszer megy körbe a jármű körül, nem lépked feleslegesen.
//
// A pozíciókódok (FL, RL1, T2_LO…) változatlanok – a mentés ezekre épül.
// =============================================================

const SIDE_WORD = { L: "Bal", R: "Jobb" };
const DUAL_WORD = { outer: "külső", inner: "belső" };
const TWIN_SUFFIX = " · IKERKERÉK";

// Tengely-felirat (csupa nagybetű, a diagram alatti kis cián sor)
export const axleLabelOf = (kind, axleIndex, axleCount, twin) => {
  let base;
  if (kind === "trailer") base = `${axleIndex + 1}. TENGELY`;
  else if (kind === "car") base = axleIndex === 0 ? "ELSŐ TENGELY" : "HÁTSÓ TENGELY";
  else if (axleIndex === 0) base = "KORMÁNYZOTT TENGELY";
  else base = axleCount > 2 ? `HAJTOTT TENGELY ${axleIndex}.` : "HAJTOTT TENGELY";
  return twin ? base + TWIN_SUFFIX : base;
};

// Kerék-felirat: kamion/autó „Bal első kerék", „Jobb hátsó · külső";
// pótkocsinál a meglévő blueprint-felirat („Bal 2. tengely · belső").
export const wheelLabelOf = (kind, axleIndex, wheel, twin, fallback) => {
  if (kind === "trailer") return fallback ?? wheel.code;
  const where = axleIndex === 0 ? "első" : "hátsó";
  const side = SIDE_WORD[wheel.side];
  if (twin) return `${side} ${where} · ${wheel.outer ? DUAL_WORD.outer : DUAL_WORD.inner}`;
  return `${side} ${where} kerék`;
};

const toStep = (kind, axle, axleIndex, axleCount, wheel) => {
  const twin = !!axle.twin;
  return {
    id: wheel.code,
    axleIndex,
    side: wheel.side,
    dual: twin ? (wheel.outer ? "outer" : "inner") : undefined,
    label: wheelLabelOf(kind, axleIndex, wheel, twin, wheel.label),
    axleLabel: axleLabelOf(kind, axleIndex, axleCount, twin),
  };
};

// Egy tengely adott oldalának kerekei kívülről befelé (outer előbb)
const sideWheels = (axle, side) =>
  axle.wheels
    .filter((w) => w.side === side)
    .sort((a, b) => Number(b.outer) - Number(a.outer));

// layout: getStatsLayout() · visszaad: WheelStep[] (lásd toStep)
export const buildWheelSequence = (layout) => {
  const kind = layout?.kind ?? "truck";
  const axles = layout?.axles ?? [];
  if (axles.length === 0) return [];
  const n = axles.length;
  const steps = [];

  // 1. Első tengely balról jobbra (bal külső, bal belső, jobb belső, jobb külső)
  const front = axles[0];
  [...sideWheels(front, "L")].forEach((w) => steps.push(toStep(kind, front, 0, n, w)));
  [...sideWheels(front, "R")].reverse().forEach((w) => steps.push(toStep(kind, front, 0, n, w)));

  // 2. Jobb oldal elölről hátra: külső → belső
  for (let i = 1; i < n; i++) {
    sideWheels(axles[i], "R").forEach((w) => steps.push(toStep(kind, axles[i], i, n, w)));
  }
  // 3. Bal oldal hátulról előre: belső → külső
  for (let i = n - 1; i >= 1; i--) {
    [...sideWheels(axles[i], "L")].reverse().forEach((w) => steps.push(toStep(kind, axles[i], i, n, w)));
  }
  return steps;
};
