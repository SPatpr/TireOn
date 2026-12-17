// Statisztika: mini kerékjelölő geometriája + egységes pozíciószöveg
import { computeMiniGeometry, miniLayoutFor } from "../components/stats/WheelMiniMap";
import { wheelPositionText } from "../lib/positionLabel";

const byCode = (geo) => Object.fromEntries(geo.wheels.map((w) => [w.code, w]));

test("vontató: a referencia-geometria (első y 7 / h 9, hátsó iker y 40 / h 11)", () => {
  const geo = computeMiniGeometry(miniLayoutFor("truck", "RR1"));
  const w = byCode(geo);
  expect(geo.kind).toBe("truck");
  expect(w.FL).toMatchObject({ x: 7, y: 7, h: 9, w: 4 });
  expect(w.FR).toMatchObject({ x: 31, y: 7, h: 9 });
  // RL1 / RR2 a külső, RL2 / RR1 a belső kerék
  expect(w.RL1).toMatchObject({ x: 3, y: 40, h: 11 });
  expect(w.RL2.x).toBe(8);
  expect(w.RR1.x).toBe(30);
  expect(w.RR2.x).toBe(35);
  // fülke + gerinc (15 → 51)
  expect(geo.shapes[1]).toMatchObject({ x: 19, y: 15, w: 4, h: 36 });
});

test("pótkocsi: 3 tengely y 24 / 34 / 44, h 8, a kódból becsült ikerkerék", () => {
  const geo = computeMiniGeometry(miniLayoutFor("trailer_semi", "T2_RI"));
  const w = byCode(geo);
  expect(geo.kind).toBe("trailer");
  expect([w.T1_LO.y, w.T2_LO.y, w.T3_LO.y]).toEqual([24, 34, 44]);
  expect(w.T2_RI).toMatchObject({ x: 30, h: 8 });
});

test("pótkocsi: a 3-nál hátrébb ülő kerék a tengelyszámot is megnöveli, a dobozban marad", () => {
  const geo = computeMiniGeometry(miniLayoutFor("trailer", "T5_L"));
  const w = byCode(geo);
  expect(w.T5_L).toBeDefined();
  expect(w.T5_L.x).toBe(7);
  geo.wheels.forEach((wh) => {
    expect(wh.y).toBeGreaterThanOrEqual(4);
    expect(wh.y + wh.h).toBeLessThanOrEqual(56);
  });
});

test("szimmetria: minden kerék tükörképe a 42 pt-os rajzterület közepére esik, és nem lóg a felépítménybe", () => {
  for (const [type, code] of [["truck", "RR1"], ["trailer_semi", "T2_RI"], ["trailer", "T3_L"], ["car", "RL"]]) {
    const geo = computeMiniGeometry(miniLayoutFor(type, code));
    const body = geo.shapes[0];
    expect(body.x + body.w / 2).toBe(21);
    const xs = new Set(geo.wheels.map((w) => w.x));
    geo.wheels.forEach((w) => {
      expect(xs.has(42 - w.x - w.w)).toBe(true);
      if (geo.kind !== "truck" || w.y > 15) {
        expect(w.x + w.w <= body.x || w.x >= body.x + body.w).toBe(true);
      }
    });
  }
});

test("egységes pozíciószöveg", () => {
  expect(wheelPositionText("FL")).toBe("Bal első");
  expect(wheelPositionText("RL1")).toBe("Bal hátsó · külső");
  expect(wheelPositionText("RR1")).toBe("Jobb hátsó · belső");
  expect(wheelPositionText("RR2")).toBe("Jobb hátsó · külső");
  expect(wheelPositionText("T3_LO")).toBe("Bal 3. tengely · külső");
});
