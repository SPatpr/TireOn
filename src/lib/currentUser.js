// =============================================================
// A bejelentkezett felhasználó azonosítója, szinkron módon elérhetően.
//
// Miért nem supabase.auth.getSession()? Lejárt token mellett, internet
// nélkül a getSession nem ad vissza munkamenetet – pont akkor, amikor az
// offline mérést a felhasználóhoz kellene kötni. Az App tartja karban.
// =============================================================

let currentUserId = null;

export const setCurrentUserId = (id) => {
  currentUserId = id ?? null;
};

export const getCurrentUserId = () => currentUserId;
