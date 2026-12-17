// UUID v4 – a mérések idempotencia-kulcsa (FIX-88)
import { uuidv4 } from "../lib/uuid";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;

describe("uuidv4", () => {
  const original = globalThis.crypto;
  afterEach(() => {
    Object.defineProperty(globalThis, "crypto", { value: original, configurable: true, writable: true });
  });
  const setCrypto = (value) =>
    Object.defineProperty(globalThis, "crypto", { value, configurable: true, writable: true });

  test("crypto nélkül is szabályos v4 UUID, és nem ismétlődik", () => {
    setCrypto(undefined);
    const ids = new Set(Array.from({ length: 500 }, uuidv4));
    expect(ids.size).toBe(500);
    ids.forEach((id) => expect(id).toMatch(UUID));
  });

  test("getRandomValues-szal is szabályos", () => {
    setCrypto({ getRandomValues: (a) => a.fill(255) });
    expect(uuidv4()).toBe("ffffffff-ffff-4fff-bfff-ffffffffffff");
  });

  test("ha van randomUUID, azt használja", () => {
    setCrypto({ randomUUID: () => "x-native" });
    expect(uuidv4()).toBe("x-native");
  });
});
