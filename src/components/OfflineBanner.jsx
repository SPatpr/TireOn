// =============================================================
// OfflineBanner – perzisztens felső sáv, ami jelzi:
//   • ha nincs internet (a mérések a készüléken várakoznak)
//   • ha van net, de van függőben lévő mérés (szinkronizálás)
// Emellett a hálózat visszatértekor AUTOMATIKUSAN felszinkronizálja a
// sort, és Toasttal jelzi az eredményt. A rendszer-státusz láthatósága
// (visibility of system status) terepi kulcs.
// =============================================================

import { MaterialCommunityIcons } from "@expo/vector-icons";
import { useEffect, useRef, useState } from "react";
import { StyleSheet, Text, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import {
  flushInspectionQueue,
  getQueueCount,
  subscribeQueue,
} from "../lib/offlineQueue";
import { useNetworkStatus } from "../lib/useNetworkStatus";
import { useToast } from "./ToastProvider";

const OfflineBanner = () => {
  const insets = useSafeAreaInsets();
  const online = useNetworkStatus();
  const toast = useToast();
  const [pending, setPending] = useState(0);
  const wasOnline = useRef(online);

  // A sor méretének követése (subscribe + kezdeti + hálózat-váltáskor)
  useEffect(() => {
    const unsub = subscribeQueue(setPending);
    getQueueCount().then(setPending);
    return unsub;
  }, []);

  useEffect(() => {
    getQueueCount().then(setPending);
  }, [online]);

  // Reconnect → automatikus szinkron
  useEffect(() => {
    const cameOnline = online && !wasOnline.current;
    wasOnline.current = online;
    if (cameOnline) {
      (async () => {
        const count = await getQueueCount();
        if (count > 0) {
          const { flushed } = await flushInspectionQueue();
          if (flushed > 0) toast.success(`${flushed} mérés szinkronizálva`);
        }
      })();
    }
  }, [online, toast]);

  if (online && pending === 0) return null;

  const offline = !online;
  const bg = offline ? "#7c4a03" : "#0e3a3f";
  const border = offline ? "#ffb648" : "#39e6ff";
  const icon = offline ? "cloud-off-outline" : "cloud-sync-outline";
  const text = offline
    ? pending > 0
      ? `Nincs internet · ${pending} mérés a készüléken várakozik`
      : "Nincs internet · az adatok a készüléken mentődnek"
    : `Szinkronizálás… (${pending} várakozó mérés)`;

  return (
    <View
      style={[
        styles.banner,
        { paddingTop: insets.top + 6, backgroundColor: bg, borderBottomColor: border },
      ]}
      pointerEvents="none"
    >
      <MaterialCommunityIcons name={icon} size={16} color={border} />
      <Text style={styles.text} numberOfLines={1}>{text}</Text>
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
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 8,
    paddingBottom: 7,
    paddingHorizontal: 14,
    borderBottomWidth: 1,
  },
  text: { color: "#f8f9fa", fontSize: 12.5, fontWeight: "700", flexShrink: 1 },
});
