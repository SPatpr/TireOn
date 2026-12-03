// E-mail cím a beviteli mezőkből: a (billentyűzet-kiegészítés által hagyott)
// szóközök és a nagybetűk ne akadályozzák a belépést, meghívást.
export const normalizeEmail = (email) => String(email ?? "").trim().toLowerCase();

export const isValidEmail = (email) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(normalizeEmail(email));
