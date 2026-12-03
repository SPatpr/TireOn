// A csomag példányát olvassuk közvetlenül (mint a lib/format, lib/positionLabel):
// a "./i18n" modulon át futás közben elavult nyelvet kaptunk (FIX-67)
import i18n from "i18next";

export const ENUM_LABELS = {
  hu: {
    user_role: {
      owner: "Tulajdonos",
      admin: "Adminisztrátor",
      driver: "Sofőr",
      manager: "Telephelyvezető",
    },
    tire_status: {
      mounted: "Felszerelve",
      stored: "Raktáron",
      disposed: "Selejtezve",
      damaged: "Sérült",
    },
    vehicle_status: {
      active: "Aktív",
      inactive: "Üzemen kívül",
      maintenance: "Szervizben",
    },
    vehicle_type: {
      truck: "Nyergesvontató",
      trailer: "Pótkocsi",
      trailer_1: "Félpótkocsi",
      trailer_2: "Megaspace pótkocsi",
      trailer_3: "Speciális pótkocsi",
      car: "Személyautó",
    },
  },
  en: {
    user_role: {
      owner: "Owner",
      admin: "Administrator",
      driver: "Driver",
      manager: "Manager",
    },
    tire_status: {
      mounted: "Mounted",
      stored: "In Storage",
      disposed: "Disposed",
      damaged: "Damaged",
    },
    vehicle_status: {
      active: "Active",
      inactive: "Out of service",
      maintenance: "In maintenance",
    },
    vehicle_type: {
      truck: "Tractor unit",
      trailer: "Trailer",
      trailer_1: "Semi-trailer",
      trailer_2: "Megaspace trailer",
      trailer_3: "Special trailer",
      car: "Car",
    },
  },
};

// Nyelv-érzékeny ENUM-címke. Az aktív i18n nyelvet olvassa; a useTranslation
// hookot használó komponensek nyelvváltáskor újrarenderelnek → reaktív.
// A komponensek a useTranslation() nyelvét adják át (lng) – így a felirat a
// hookkal együtt frissül nyelvváltáskor; nélküle a csomag aktuális nyelve.
export const enumLabel = (category, value, lng) => {
  const lang = String(lng || i18n.language || "hu").slice(0, 2);
  return (
    ENUM_LABELS[lang]?.[category]?.[value] ??
    ENUM_LABELS.hu?.[category]?.[value] ??
    value
  );
};
