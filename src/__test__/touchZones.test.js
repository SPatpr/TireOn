// Kerék-érintési zónák: soha nem fedhetik egymást, és a saját kerekük közepét fedik
import { getTouchZones } from "../screens/tires/components/blueprintCore";
import { getTrailerLayout } from "../screens/tires/components/TrailerBlueprint";
import { POSITIONS as CAR } from "../screens/tires/components/CarBlueprint";
import { POSITIONS as TRUCK } from "../screens/tires/components/TruckBlueprint";

const TW = 24;
const TH = 58;
const inside = (z, px, py) => px > z.x && px < z.x + z.width && py > z.y && py < z.y + z.height;
const overlap = (a, b) =>
  a.x < b.x + b.width - 1e-6 && b.x < a.x + a.width - 1e-6 &&
  a.y < b.y + b.height - 1e-6 && b.y < a.y + a.height - 1e-6;

const twin = (n) => Array.from({ length: n }, () => ({ wheels_per_side: 2 }));
const cases = [
  ["kamion", TRUCK],
  ["személyautó", CAR],
  ...[1, 2, 3, 4, 5].map((n) => [`pótkocsi ${n} iker tengely`, getTrailerLayout(twin(n)).positions]),
  ["pótkocsi 3 egyes tengely", getTrailerLayout(3).positions],
  ["pótkocsi vegyes", getTrailerLayout([{ wheels_per_side: 2 }, { wheels_per_side: 1 }]).positions],
];

describe.each(cases)("%s", (_, positions) => {
  test.each([0, 53, 70])("nincs átfedés, minden kerék a saját zónájában (minWidth %d)", (minWidth) => {
    const zones = getTouchZones(positions, minWidth);
    const ids = Object.keys(positions);
    expect(Object.keys(zones)).toEqual(ids);
    ids.forEach((id, i) => {
      const { x, y } = positions[id];
      // a kerék közepe és két széle is CSAK a saját zónájába esik
      [[x + TW / 2, y + TH / 2], [x + 1, y + TH / 2], [x + TW - 1, y + TH / 2]].forEach(([px, py]) =>
        expect(ids.filter((other) => inside(zones[other], px, py))).toEqual([id])
      );
      ids.slice(i + 1).forEach((other) => expect(overlap(zones[id], zones[other])).toBe(false));
    });
  });
});

test("ikerkeréknél a zóna kifelé tágul a minimális célméretig", () => {
  const zones = getTouchZones(getTrailerLayout(twin(1)).positions, 53);
  Object.values(zones).forEach((z) => expect(z.width).toBeGreaterThanOrEqual(53 - 1e-6));
});
