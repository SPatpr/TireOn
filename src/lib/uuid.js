// Véletlen UUID v4 – a mérések idempotencia-kulcsához (FIX-88).
// Ha a futtatókörnyezet ad kriptográfiai forrást, azt használjuk; különben
// Math.random – egy felhasználó saját méréseinek megkülönböztetésére ez is bőven elég.
export function uuidv4() {
  const c = globalThis.crypto;
  if (typeof c?.randomUUID === "function") return c.randomUUID();

  const bytes = new Uint8Array(16);
  if (typeof c?.getRandomValues === "function") c.getRandomValues(bytes);
  else for (let i = 0; i < 16; i += 1) bytes[i] = Math.floor(Math.random() * 256);

  bytes[6] = (bytes[6] & 0x0f) | 0x40; // 4-es verzió
  bytes[8] = (bytes[8] & 0x3f) | 0x80; // RFC 4122 variáns
  const hex = Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}
