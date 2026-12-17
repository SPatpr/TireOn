// =============================================================
// Hibaüzenet-fordító (lib/errorMessages.js)
//
// Két dolgot kell garantálnia:
//   1) a technikai, angol hibák SOHA ne jussanak nyersen a felhasználó elé
//   2) a már érthető, magyar üzeneteket (az adatbázis saját RAISE-ei és a
//      saját dobott hibáink) NE írja felül egy általánosabbal
// =============================================================

import { GENERIC_ERROR, edgeFunctionError, friendlyMessage } from "../lib/errorMessages";

// PostgREST/Postgres hiba alakja
const pg = (code, message) => ({ code, message, details: null, hint: null });

describe("a jelentett eset: RLS-sértés járműfelvételnél", () => {
  const rls = pg("42501", 'new row violates row-level security policy for table "vehicles"');

  it("a művelethez illő, érthető szöveget ad", () => {
    expect(friendlyMessage(rls, "vehicle.create")).toBe(
      "Járművet csak adminisztrátor vagy tulajdonos vehet fel.",
    );
  });

  it("kód nélkül, csak a szövegből is felismeri", () => {
    expect(friendlyMessage(new Error(rls.message), "vehicle.create")).toBe(
      "Járművet csak adminisztrátor vagy tulajdonos vehet fel.",
    );
  });

  it("ismeretlen műveletnél általános jogosultsági szöveget ad", () => {
    expect(friendlyMessage(rls)).toBe("Ehhez a művelethez nincs jogosultságod.");
  });
});

describe("a már érthető üzeneteket változatlanul hagyja", () => {
  it("az adatbázis RAISE EXCEPTION üzenetét (P0001)", () => {
    const e = pg("P0001", "A kilométeróra nem lehet kevesebb a korábbinál (412500 km)!");
    expect(friendlyMessage(e, "odometer.save")).toBe(e.message);
  });

  it("a saját, ékezetes hibaszövegünket", () => {
    expect(friendlyMessage(new Error("Nincs cég rendelve ehhez a fiókhoz!"))).toBe(
      "Nincs cég rendelve ehhez a fiókhoz!",
    );
  });

  it("az ékezet NÉLKÜLI saját szövegünket is (nem minden magyar mondatban van ékezet)", () => {
    expect(friendlyMessage(new Error("Nem vagy bejelentkezve!"))).toBe("Nem vagy bejelentkezve!");
  });

  it("a saját magyar trigger-üzenetet check_violation kóddal is", () => {
    const e = pg("23514", "Hiba: A nyomás 6 és 9.5 bar között lehet (megadott: 12 bar).");
    expect(friendlyMessage(e)).toBe(e.message);
  });
});

describe("a technikai szöveg SOHA nem jut ki nyersen", () => {
  const leaks = [
    "Edge Function returned a non-2xx status code",
    "TypeError: Cannot read properties of undefined (reading 'id')",
    "undefined is not a function",
    "Unexpected token < in JSON at position 0",
  ];

  it.each(leaks)("%s", (raw) => {
    const out = friendlyMessage(new Error(raw), "vehicle.create");
    expect(out).not.toContain(raw);
    expect(out).toBe("Nem sikerült felvenni a járművet. Kérjük, próbáld újra.");
  });

  it("művelet nélkül az általános hibaszöveget adja", () => {
    expect(friendlyMessage(new Error("undefined is not a function"))).toBe(GENERIC_ERROR);
  });
});

describe("hálózat és munkamenet", () => {
  it.each(["Network request failed", "TypeError: Failed to fetch", "AuthRetryableFetchError"])(
    "hálózati hiba: %s",
    (raw) => expect(friendlyMessage(new Error(raw))).toMatch(/internetkapcsolat/),
  );

  it("lejárt munkamenet", () => {
    expect(friendlyMessage(new Error("JWT expired"))).toMatch(/jelentkezz be újra/);
    expect(friendlyMessage(pg("PGRST301", "JWT expired"))).toMatch(/jelentkezz be újra/);
  });
});

describe("adatbázis-megszorítások", () => {
  it("egyedi kulcs – ismert megszorításnál konkrét szöveg", () => {
    const e = pg("23505", 'duplicate key value violates unique constraint "tires_vehicle_id_position_key"');
    expect(friendlyMessage(e)).toBe("Erre a pozícióra már van felszerelt abroncs.");
  });

  it("duplikált rendszám és sorozatszám a cégen belül (FIX-59, FIX-60)", () => {
    expect(friendlyMessage(pg("23505", 'duplicate key value violates unique constraint "vehicles_company_plate_uniq"'), "vehicle.create"))
      .toBe("Ezzel a rendszámmal már van jármű a cégednél.");
    expect(friendlyMessage(pg("23505", 'duplicate key value violates unique constraint "tires_company_serial_uniq"'), "warehouse.save"))
      .toBe("Ezzel a sorozatszámmal már van abroncs a cégednél.");
  });

  it("egyedi kulcs – ismeretlen megszorításnál általános", () => {
    const e = pg("23505", 'duplicate key value violates unique constraint "valami_key"');
    expect(friendlyMessage(e)).toBe("Ez az adat már szerepel a rendszerben.");
  });

  it("ellenőrző megszorítás – a tengelyszám", () => {
    const e = pg("23514", 'new row for relation "vehicles" violates check constraint "vehicles_axle_count_check"');
    expect(friendlyMessage(e)).toBe("A tengelyek száma 1 és 5 között lehet.");
  });

  it("hiányzó kötelező mező – a mezőt magyarul nevezi meg", () => {
    const e = pg("23502", 'null value in column "plate_number" of relation "vehicles" violates not-null constraint');
    expect(friendlyMessage(e)).toBe("Hiányzó kötelező adat: rendszám.");
  });

  it("idegen kulcs – törlés közben hivatkozott elem", () => {
    const e = pg("23503", 'update or delete on table "vehicles" violates foreign key constraint … is still referenced');
    expect(friendlyMessage(e)).toMatch(/más adatok még kapcsolódnak/);
  });

  it("nincs ilyen sor (.single())", () => {
    expect(friendlyMessage(pg("PGRST116", "JSON object requested, multiple (or no) rows returned")))
      .toMatch(/nem található/);
  });
});

describe("bejelentkezés és regisztráció", () => {
  it("rossz jelszó – szöveg alapján", () => {
    expect(friendlyMessage(new Error("Invalid login credentials"), "auth.signIn"))
      .toBe("Hibás e-mail cím vagy jelszó.");
  });

  it("rossz jelszó – az újabb Auth-kód alapján", () => {
    expect(friendlyMessage({ code: "invalid_credentials", message: "whatever" }))
      .toBe("Hibás e-mail cím vagy jelszó.");
  });

  it("a nem megerősített e-mail MÁS üzenetet kap, mint a rossz jelszó", () => {
    expect(friendlyMessage(new Error("Email not confirmed"))).toMatch(/nincs megerősítve/);
  });

  it("már létező fiók (regisztráció és meghívás)", () => {
    expect(friendlyMessage(new Error("User already registered"))).toBe("Ezzel az e-mail címmel már van fiók.");
    expect(friendlyMessage(new Error("A user with this email address has already been registered")))
      .toBe("Ezzel az e-mail címmel már van fiók.");
  });

  it("inaktivált (letiltott) fiók belépése (FIX-49)", () => {
    expect(friendlyMessage({ code: "user_banned", message: "User is banned" }, "auth.signIn"))
      .toBe("A fiókod inaktív. Keresd a céged vezetőjét.");
    expect(friendlyMessage(new Error("User is banned"))).toMatch(/inaktív/);
  });

  it("meghívás: a cégnél már inaktív munkatárs magyar üzenete változatlan", () => {
    const e = Object.assign(new Error("Ez a munkatárs már szerepel a cégednél inaktívként – a szerkesztőjében újraaktiválhatod."), { code: "inactive_in_company", status: 409 });
    expect(friendlyMessage(e, "employee.invite")).toMatch(/inaktívként/);
  });

  it("gyenge jelszó és túl sok próbálkozás", () => {
    expect(friendlyMessage(new Error("Password should be at least 6 characters"))).toMatch(/legalább 6/);
    expect(friendlyMessage(new Error("email rate limit exceeded"))).toMatch(/Túl sok próbálkozás/);
  });
});

describe("robusztusság", () => {
  it("null / undefined / üres hibánál sem omlik össze", () => {
    expect(friendlyMessage(null)).toBe(GENERIC_ERROR);
    expect(friendlyMessage(undefined, "vehicle.delete")).toBe("Nem sikerült törölni a járművet.");
    expect(friendlyMessage(new Error(""))).toBe(GENERIC_ERROR);
  });

  it("sima szöveget is elfogad", () => {
    expect(friendlyMessage("Network request failed")).toMatch(/internetkapcsolat/);
  });
});

describe("edgeFunctionError – a függvény magyar üzenetének kibontása", () => {
  it("a válasz törzséből veszi ki az üzenetet", async () => {
    const err = { message: "Edge Function returned a non-2xx status code",
      context: { json: async () => ({ error: "Ezzel az e-mail címmel már van fiók." }) } };
    await expect(edgeFunctionError(err)).resolves.toEqual(new Error("Ezzel az e-mail címmel már van fiók."));
  });

  it("nem-JSON törzsnél az eredeti hibát adja vissza", async () => {
    const original = new Error("Edge Function returned a non-2xx status code");
    original.context = { json: async () => { throw new Error("not json"); } };
    await expect(edgeFunctionError(original)).resolves.toBe(original);
  });
});

test("FIX-38: az OCR-szolgáltató angol hibája helyett magyar üzenet, a hálózati hiba marad", () => {
  const vision = new Error(
    "Cloud Vision API has not been used in project 123456 before or it is disabled. Enable it by visiting https://console.developers.google.com/billing",
  );
  expect(friendlyMessage(vision, "tire.scan")).toBe(
    "A gyári szám automatikus beolvasása most nem érhető el – add meg kézzel.",
  );
  expect(friendlyMessage(new Error("Network request failed"), "tire.scan")).not.toMatch(/beolvasása/);
});

// FIX-67: angol felületen angol üzenet (a DB saját magyar üzenete változatlan)
describe("angol nyelven", () => {
  jest.mock("@react-native-async-storage/async-storage", () =>
    require("@react-native-async-storage/async-storage/jest/async-storage-mock"),
  );
  const i18n = require("../i18n").default;
  afterAll(() => i18n.changeLanguage("hu"));

  it("hálózati, jogosultsági és egyedi kulcs hiba angolul", async () => {
    await i18n.changeLanguage("en");
    expect(friendlyMessage(new Error("Network request failed"))).toMatch(/No internet connection/);
    expect(friendlyMessage({ code: "42501", message: "x" }, "vehicle.create")).toBe(
      "Only an administrator or the owner can add vehicles.",
    );
    expect(friendlyMessage({ code: "23505", message: 'violates unique constraint "vehicles_company_plate_uniq"' })).toBe(
      "Your company already has a vehicle with this plate number.",
    );
    expect(friendlyMessage({ code: "invalid_credentials", message: "" })).toBe("Wrong e-mail address or password.");
    expect(friendlyMessage({ code: "P0001", message: "A kilométeróra nem lehet kevesebb" })).toBe(
      "A kilométeróra nem lehet kevesebb",
    );
  });
});
