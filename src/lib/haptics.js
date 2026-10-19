// =============================================================
// Haptika-helper – tapintható visszajelzés terepi (zajos, kesztyűs,
// oda-nem-néző) használathoz. Minden hívás hibatűrő: ha az eszköz nem
// támogatja a haptikát, csendben nem történik semmi.
// =============================================================

import * as Haptics from "expo-haptics";

// Sikeres művelet (mérés mentve, kerék kész)
export const hapticSuccess = () => {
  try { Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success); } catch {}
};

// Hiba / elutasított bevitel
export const hapticError = () => {
  try { Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error); } catch {}
};

// Figyelmeztetés (pl. offline mentés)
export const hapticWarning = () => {
  try { Haptics.notificationAsync(Haptics.NotificationFeedbackType.Warning); } catch {}
};

// Könnyű koppanás (lépés-váltás, „Tovább" a varázslóban)
export const hapticTap = () => {
  try { Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light); } catch {}
};

// Közepes koppanás (megerősítő akció)
export const hapticSelect = () => {
  try { Haptics.selectionAsync(); } catch {}
};
