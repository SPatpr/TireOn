// =============================================================
// Az app pillanatnyi nyelve a szerver felé (FIX-67: angol e-mailek és push-ok)
//
// A push-token, a meghívó és a jelentés-levél ezzel küldi el, milyen nyelven
// kérjük az üzenetet. Csak 'hu' vagy 'en' lehet (a DB CHECK is ezt engedi).
// =============================================================

import i18next from "i18next";

export const appLanguage = () => (String(i18next.language || "hu").slice(0, 2) === "en" ? "en" : "hu");

// A language oszlop a migráció előtt még hiányozhat: ilyenkor a művelet
// nyelv nélkül fut újra (és a szerver magyarul küld) – a régi séma alatt
// sem törik el semmi.
export const isMissingLanguageColumn = (error) =>
  !!error && /language/i.test(`${error.message ?? ""} ${error.details ?? ""} ${error.hint ?? ""}`);
