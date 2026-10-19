// =============================================================
// Egyszerű logger – egy belépési pont a naplózáshoz
//
//   import { log } from "../lib/logger";
//   log.info("Jármű mentve", { vehicleId });
//   log.error("Mentés sikertelen", error, { vehicleId });
//
// Csak fejlesztés közben ír a konzolra; éles buildben néma.
// A logger SOHA nem dob hibát – a naplózás nem döntheti meg az appot.
// =============================================================

const IS_DEV = typeof __DEV__ !== "undefined" && __DEV__;
const CONSOLE = { debug: "log", info: "log", warn: "warn", error: "error" };

function write(level, message, errOrData, extra) {
  if (!IS_DEV) return;
  try {
    const args = [`[${level}] ${String(message)}`];
    if (errOrData?.message) args.push(errOrData.message);
    else if (errOrData != null) args.push(errOrData);
    if (extra != null) args.push(extra);
    console[CONSOLE[level]](...args);
  } catch {
    // a logger nem dobhat
  }
}

export const log = {
  debug: (msg, data) => write("debug", msg, data),
  info: (msg, data) => write("info", msg, data),
  warn: (msg, errOrData, extra) => write("warn", msg, errOrData, extra),
  error: (msg, errOrData, extra) => write("error", msg, errOrData, extra),
};
