// DOT-kód megjelenítéshez: a tárolt érték hol tartalmazza a „DOT” előtagot
// („DOT5125”), hol nem („4224”). Az előtagot a felület írja ki, ezért itt
// levesszük, hogy ne jelenjen meg kétszer. Az adatbázis értéke nem változik.
export const dotCode = (value) =>
  String(value ?? "").trim().replace(/^(?:DOT[\s:.-]*)+/i, "");
