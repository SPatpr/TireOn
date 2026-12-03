// =============================================================
// RotateTireModal – kerékforgatás / áthelyezés cél-pozíció választó
//
// "Buta" komponens: csak listáz és visszaszól (onConfirm), a tényleges
// API-hívást és a blueprint frissítését a szülő (TiresScreen) végzi.
//
//   • üres pozíció   → "Áthelyezés" (a kerék átkerül oda)
//   • foglalt pozíció→ "Csere" (a két kerék helyet cserél)
// =============================================================

import { MaterialCommunityIcons } from "@expo/vector-icons";
import {
  Alert,
  ScrollView,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from "react-native";
import BottomSheet from "./BottomSheet";
import { Trans, useTranslation } from "react-i18next";

const RotateTireModal = ({
  visible,
  onClose,
  sourcePos,        // forrás pozíció-kulcs (pl. "FL")
  sourceLabel,      // forrás pozíció felirata (pl. "Bal első")
  tires,            // { posKey: tire|null } – a TiresScreen állapota
  labels,           // { posKey: label }
  onConfirm,        // (targetPos) => void
  isRotating = false,
  onUnmount = null,
}) => {
  const { t } = useTranslation();
  const targets = Object.keys(labels ?? {}).filter((pos) => pos !== sourcePos);

  const handleUnmount = () => {
    if (isRotating) return;
    Alert.alert(
      t("tireSheet.unmountTitle"),
      t("tireSheet.unmountAsk", { label: sourceLabel ?? sourcePos }),
      [
        { text: t("common.cancel"), style: "cancel" },
        { text: t("tireSheet.toWarehouse"), style: "destructive", onPress: () => onUnmount?.() },
      ]
    );
  };

  const handlePick = (pos) => {
    if (isRotating) return;
    const occupied = !!tires?.[pos];
    const targetLabel = labels?.[pos] ?? pos;
    Alert.alert(
      occupied ? t("tireSheet.swapTitle") : t("tireSheet.moveTitle"),
      occupied
        ? t("tireSheet.swapAsk", { a: sourceLabel, b: targetLabel })
        : t("tireSheet.moveAsk", { a: sourceLabel, b: targetLabel }),
      [
        { text: t("common.cancel"), style: "cancel" },
        { text: occupied ? t("tireSheet.swap") : t("tireSheet.move"), onPress: () => onConfirm(pos) },
      ]
    );
  };

  return (
    <BottomSheet visible={visible} onClose={onClose} dismissOnBackdrop={!isRotating}>
      <View style={styles.content}>
          {/* FEJLÉC */}
          <View style={styles.header}>
            <View style={{ flex: 1 }}>
              <Text style={styles.title}>{t("tireSheet.rotateTitle")}</Text>
              <Text style={styles.subtitle}>
                <Trans
                  i18nKey="tireSheet.source"
                  values={{ label: sourceLabel ?? sourcePos }}
                  components={{ b: <Text style={styles.subtitleStrong} /> }}
                />
              </Text>
            </View>
            <TouchableOpacity onPress={onClose} style={styles.closeBtn} hitSlop={12}>
              <Text style={styles.closeX}>✕</Text>
            </TouchableOpacity>
          </View>

          {/* RAKTÁRBA HELYEZÉS – alternatíva a cserének/áthelyezésnek */}
          {onUnmount && (
            <>
              <TouchableOpacity
                style={[styles.warehouseRow, isRotating && { opacity: 0.5 }]}
                onPress={handleUnmount}
                disabled={isRotating}
                activeOpacity={0.8}
              >
                <View style={styles.warehouseIcon}>
                  <MaterialCommunityIcons name="warehouse" size={20} color="#0369a1" />
                </View>
                <View style={{ flex: 1 }}>
                  <Text style={styles.warehouseLabel}>{t("tireSheet.warehouseLabel")}</Text>
                  <Text style={styles.warehouseMeta}>{t("tireSheet.warehouseMeta")}</Text>
                </View>
                <MaterialCommunityIcons name="tray-arrow-down" size={20} color="#0369a1" />
              </TouchableOpacity>

              <Text style={styles.orLabel}>{t("tireSheet.orPick")}</Text>
            </>
          )}

          <ScrollView style={{ maxHeight: 340 }} showsVerticalScrollIndicator={false}>
            {targets.map((pos) => {
              const tire = tires?.[pos] ?? null;
              const occupied = !!tire;
              return (
                <TouchableOpacity
                  key={pos}
                  style={[styles.row, isRotating && { opacity: 0.5 }]}
                  onPress={() => handlePick(pos)}
                  disabled={isRotating}
                  activeOpacity={0.7}
                >
                  {/* Pozíció ikon */}
                  <View style={[styles.posIcon, occupied ? styles.posIconFull : styles.posIconEmpty]}>
                    <MaterialCommunityIcons
                      name={occupied ? "tire" : "circle-outline"}
                      size={20}
                      color={occupied ? "#0A2342" : "#94a3b8"}
                    />
                  </View>

                  {/* Pozíció adatai */}
                  <View style={{ flex: 1 }}>
                    <Text style={styles.posLabel}>{labels?.[pos] ?? pos}</Text>
                    <Text style={styles.posMeta}>
                      {occupied
                        ? `${tire.pressure != null ? `${tire.pressure} bar` : "– bar"} · ${tire.tread != null ? `${tire.tread} mm` : "– mm"}`
                        : t("tireSheet.emptyPos")}
                    </Text>
                  </View>

                  {/* Művelet-jelvény */}
                  <View style={[styles.badge, occupied ? styles.badgeSwap : styles.badgeMove]}>
                    <MaterialCommunityIcons
                      name={occupied ? "swap-horizontal" : "arrow-right"}
                      size={13}
                      color={occupied ? "#b45309" : "#0369a1"}
                    />
                    <Text style={[styles.badgeText, { color: occupied ? "#b45309" : "#0369a1" }]}>
                      {occupied ? t("tireSheet.swap") : t("tireSheet.move")}
                    </Text>
                  </View>
                </TouchableOpacity>
              );
            })}
          </ScrollView>

          {isRotating && (
            <View style={styles.rotatingNote}>
              <Text style={styles.rotatingText}>{t("tireSheet.rotating")}</Text>
            </View>
          )}
      </View>
    </BottomSheet>
  );
};

export default RotateTireModal;

const styles = StyleSheet.create({
  content: { paddingBottom: 4 },
  // Raktárba helyezés – kiemelt alternatíva (cián akcent, nem a szürke sorok közt)
  warehouseRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    paddingVertical: 12,
    paddingHorizontal: 12,
    borderRadius: 14,
    borderWidth: 1.5,
    borderColor: "#7dd3fc",
    backgroundColor: "rgba(3,105,161,0.06)",
    marginBottom: 12,
  },
  warehouseIcon: {
    width: 40, height: 40, borderRadius: 11,
    backgroundColor: "rgba(3,105,161,0.10)",
    alignItems: "center", justifyContent: "center",
  },
  warehouseLabel: { fontSize: 15, fontWeight: "800", color: "#0A2342" },
  warehouseMeta: { fontSize: 12, color: "#64748b", marginTop: 1 },
  orLabel: {
    fontSize: 12, color: "#94a3b8", fontWeight: "700",
    textTransform: "uppercase", letterSpacing: 0.4, marginBottom: 6, marginLeft: 2,
  },
  header: {
    flexDirection: "row",
    alignItems: "flex-start",
    marginBottom: 14,
  },
  title: { fontSize: 19, fontWeight: "bold", color: "#0A2342" },
  subtitle: { fontSize: 12.5, color: "#64748b", marginTop: 3 },
  subtitleStrong: { fontWeight: "800", color: "#0A2342" },
  closeBtn: {
    width: 28,
    height: 28,
    borderRadius: 14,
    backgroundColor: "#f1f5f9",
    alignItems: "center",
    justifyContent: "center",
  },
  closeX: { fontSize: 14, color: "#64748b", fontWeight: "700" },
  row: {
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    paddingVertical: 11,
    borderTopWidth: 1,
    borderTopColor: "#f1f5f9",
  },
  posIcon: {
    width: 38,
    height: 38,
    borderRadius: 10,
    alignItems: "center",
    justifyContent: "center",
  },
  posIconFull: { backgroundColor: "#e8eef7" },
  posIconEmpty: { backgroundColor: "#f8fafc", borderWidth: 1, borderColor: "#e2e8f0" },
  posLabel: { fontSize: 15, fontWeight: "700", color: "#0A2342" },
  posMeta: { fontSize: 12, color: "#94a3b8", marginTop: 1, fontVariant: ["tabular-nums"] },
  badge: {
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
    paddingHorizontal: 9,
    paddingVertical: 5,
    borderRadius: 999,
  },
  badgeSwap: { backgroundColor: "rgba(217,119,6,0.10)" },
  badgeMove: { backgroundColor: "rgba(3,105,161,0.08)" },
  badgeText: { fontSize: 11.5, fontWeight: "800" },
  rotatingNote: {
    marginTop: 12,
    paddingVertical: 10,
    borderRadius: 10,
    backgroundColor: "#f1f5f9",
    alignItems: "center",
  },
  rotatingText: { color: "#64748b", fontSize: 13, fontWeight: "600" },
});
