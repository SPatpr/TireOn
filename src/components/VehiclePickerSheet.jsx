// =============================================================
// VehiclePickerSheet – több hozzárendelt járműnél: melyiket méri a sofőr?
// „Buta” komponens: a választást onSelect-en adja vissza, a szülő navigál.
// Kerék nélküli jármű látszik, de nem választható (nincs mit mérni).
// =============================================================

import { MaterialCommunityIcons } from "@expo/vector-icons";
import { useTranslation } from "react-i18next";
import { StyleSheet, Text, TouchableOpacity, View } from "react-native";
import { enumLabel } from "../constans";
import { modelName, vehicleIcon } from "../lib/driverVehicles";
import { formatDate } from "../lib/format";
import BottomSheet from "./BottomSheet";

const NAVY = "#0A2342";

const VehiclePickerSheet = ({ visible, vehicles, onSelect, onClose }) => {
  // lng: a hook nyelve – az enumLabel ezt kapja, így nyelvváltáskor biztosan friss (FIX-67)
  const { t, i18n } = useTranslation();
  const lng = i18n?.language;
  const list = vehicles ?? [];
  // Offline másolatban nincs mérési idő → a sort sem írjuk ki
  const knowsDates = list.some((v) => v.lastMeasuredAt !== undefined);

  const statusText = (v) => {
    if (v.hasWheels === false) return t("driverHome.noWheels");
    if (!knowsDates) return null;
    return v.lastMeasuredAt
      ? t("driverHome.lastMeasured", { date: formatDate(v.lastMeasuredAt) })
      : t("driverHome.neverMeasured");
  };

  return (
    <BottomSheet visible={visible} onClose={onClose} scroll>
      <Text style={styles.title}>{t("driverHome.pickTitle")}</Text>
      {knowsDates && <Text style={styles.sub}>{t("driverHome.pickSub")}</Text>}
      {list.map((v) => {
        const disabled = v.hasWheels === false;
        const status = statusText(v);
        return (
          <TouchableOpacity
            key={v.id}
            style={[styles.row, disabled && styles.rowDisabled]}
            activeOpacity={0.8}
            disabled={disabled}
            onPress={() => onSelect?.(v)}
            accessibilityRole="button"
            accessibilityState={{ disabled }}
            accessibilityLabel={[v.plate_number, status].filter(Boolean).join(", ")}
          >
            <View style={styles.iconBox}>
              <MaterialCommunityIcons name={vehicleIcon(v.type)} size={26} color="#fff" />
            </View>
            <View style={styles.info}>
              <Text style={styles.plate}>{v.plate_number || t("fleet.noPlate")}</Text>
              <Text style={styles.meta} numberOfLines={1}>
                {[enumLabel("vehicle_type", v.type, lng), modelName(v)].filter(Boolean).join(" · ")}
              </Text>
              {!!status && <Text style={styles.meta}>{status}</Text>}
            </View>
            {!disabled && <MaterialCommunityIcons name="chevron-right" size={24} color={NAVY} />}
          </TouchableOpacity>
        );
      })}
    </BottomSheet>
  );
};

export default VehiclePickerSheet;

const styles = StyleSheet.create({
  title: { fontSize: 20, fontWeight: "800", color: NAVY },
  sub: { fontSize: 13, color: "#64748b", marginTop: 2 },
  row: {
    flexDirection: "row",
    alignItems: "center",
    gap: 14,
    minHeight: 76,
    padding: 12,
    marginTop: 12,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: "#e2e8f0",
    backgroundColor: "#f8fafc",
  },
  rowDisabled: { opacity: 0.5 },
  iconBox: {
    width: 48,
    height: 48,
    borderRadius: 14,
    backgroundColor: NAVY,
    alignItems: "center",
    justifyContent: "center",
  },
  info: { flex: 1 },
  plate: { fontSize: 17, fontWeight: "800", color: "#0f172a", letterSpacing: 0.5 },
  meta: { fontSize: 13, color: "#64748b", marginTop: 2 },
});
