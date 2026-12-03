// =============================================================
// Kereső-összevetés (FIX-78): kis/nagybetű-, ékezet- és írásjel-független.
//
// • ékezetek: „kogel” megtalálja a „Kögel”-t (NFD-bontás, a mellékjelek el)
// • iOS „okos” írásjelek: a billentyűzet ’ ‘ “ ” – — jeleit az egyenes
//   megfelelőjükre cseréljük („O’Brien” = „O'Brien”)
// • a szóközök összevonódnak
// =============================================================

const SMART = { "‘": "'", "’": "'", "‛": "'", "′": "'", "“": '"', "”": '"', "–": "-", "—": "-" };

export const foldText = (value) =>
  String(value ?? "")
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/[‘’‛′“”–—]/g, (c) => SMART[c])
    .toLowerCase()
    .replace(/\s+/g, " ")
    .trim();

// Üres keresés mindenre illeszkedik; különben bármely mező tartalmazza.
export const matchesQuery = (query, fields) => {
  const q = foldText(query);
  if (!q) return true;
  return (fields ?? []).some((f) => f != null && foldText(f).includes(q));
};
