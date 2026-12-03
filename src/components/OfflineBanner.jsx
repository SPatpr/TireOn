// =============================================================
// OfflineBanner – perzisztens felső sáv, ami jelzi:
//   • ha nincs internet (a mérések a készüléken várakoznak)
//   • ha van net, de van függőben lévő mérés (szinkronizálás)
//   • ha egy mérést a szerver elutasított (koppintásra: újra / törlés)
// A felszinkronizálás AUTOMATIKUS: belépéskor / app-indításkor, a hálózat
// visszatértekor és az app előtérbe kerülésekor. Csak a bejelentkezett
// felhasználó saját mérései kerülnek sorra. A rendszer-státusz láthatósága
// (visibility of system status) terepi kulcs.
// =============================================================

import { MaterialCommunityIcons } from "@expo/vector-icons";
import { useCallback, useEffect, useState } from "react";
import { Alert, AppState, Pressable, StyleSheet, Text, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import {
  discardFailed,
  flushInspectionQueue,
  getQueueState,
  retryFailed,
  subscribeQueue,
} from "../lib/offlineQueue";
import { useNetworkStatus } from "../lib/useNetworkStatus";
import { useToast } from "./ToastProvider";
import { useTranslation } from "react-i18next";

const OfflineBanner = () => {
  const { t } = useTranslation();
  const insets = useSafeAreaInsets();
  const online = useNetworkStatus();
  const toast = useToast();
  const [{ pending, failed }, setQueue] = useState({ pending: 0, failed: [] });

  // A sor állapotának követése (kezdeti + minden változás)
  useEffect(() => {
    let active = true;
    const refresh = () => getQueueState().then((s) => active && setQueue(s));
    const unsub = subscribeQueue(refresh);
    refresh();
    return () => { active = false; unsub(); };
  }, []);

  const sync = useCallback(async () => {
    const { pending: waiting } = await getQueueState();
    if (waiting === 0) return;
    const res = await flushInspectionQueue();
    if (res.flushed > 0) toast.success(t("offline.synced", { n: res.flushed }));
    if (res.failed > 0) toast.error(t("offline.serverRejected", { n: res.failed }));
  }, [toast, t]);

  // Belépés / app-indítás / hálózat visszatérése, majd előtérbe kerülés
  useEffect(() => {
    if (!online) return undefined;
    sync();
    const sub = AppState.addEventListener("change", (state) => {
      if (state === "active") sync();
    });
    return () => sub.remove();
  }, [online, sync]);

  const resolveFailed = () => {
    const item = failed[0];
    if (!item) return;
    const what = item.plateNumber ?? t("offline.unknownVehicle");
    Alert.alert(
      t("offline.stuckTitle"),
      `${what} · ${item.odometer} km\n\n${item.error ?? t("offline.rejected")}`,
      [
        { text: t("offline.later"), style: "cancel" },
        {
          text: t("common.delete"),
          style: "destructive",
          onPress: () =>
            Alert.alert(t("offline.deleteTitle"), t("offline.deleteBody"), [
              { text: t("common.cancel"), style: "cancel" },
              { text: t("common.delete"), style: "destructive", onPress: () => discardFailed(item.id).catch(() => {}) },
            ]),
        },
        {
          text: t("offline.retry"),
          onPress: async () => {
            try {
              await retryFailed(item.id);
              if (online) await sync();
            } catch {
              toast.error(t("offline.retryFailed"));
            }
          },
        },
      ],
    );
  };

  const hasFailed = failed.length > 0;
  if (online && pending === 0 && !hasFailed) return null;

  const offline = !online;
  const bg = hasFailed ? "#5a1220" : offline ? "#7c4a03" : "#0e3a3f";
  const border = hasFailed ? "#ff5169" : offline ? "#ffb648" : "#39e6ff";
  const icon = hasFailed ? "alert-circle-outline" : offline ? "cloud-off-outline" : "cloud-sync-outline";
  const text = hasFailed
    ? t("offline.stuckBar", { n: failed.length })
    : offline
    ? pending > 0
      ? t("offline.offlinePending", { n: pending })
      : t("offline.offlineIdle")
    : t("offline.syncing", { n: pending });

  return (
    // A sáv a fejléc fölé lóg: csak a középső felirat koppintható, a szélek
    // átengedik az érintést (különben a fejléc vissza gombja nem működne)
    <View
      style={[
        styles.banner,
        { paddingTop: insets.top + 6, backgroundColor: bg, borderBottomColor: border },
      ]}
      pointerEvents={hasFailed ? "box-none" : "none"}
    >
      <Pressable
        style={styles.content}
        onPress={resolveFailed}
        disabled={!hasFailed}
        accessibilityRole={hasFailed ? "button" : undefined}
        accessibilityLabel={text}
      >
        <MaterialCommunityIcons name={icon} size={16} color={border} />
        <Text style={styles.text} numberOfLines={1}>{text}</Text>
      </Pressable>
    </View>
  );
};

export default OfflineBanner;

const styles = StyleSheet.create({
  banner: {
    position: "absolute",
    top: 0,
    left: 0,
    right: 0,
    zIndex: 1000,
    alignItems: "center",
    paddingBottom: 7,
    borderBottomWidth: 1,
  },
  content: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 8,
    maxWidth: "74%",
  },
  text: { color: "#f8f9fa", fontSize: 12.5, fontWeight: "700", flexShrink: 1 },
});
