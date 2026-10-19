// =============================================================
// ToastProvider – nem-blokkoló visszajelzés (Snackbar) a blokkoló
// Alert.alert helyett az ISMÉTELT terepi műveletekhez. A típushoz kötött
// haptikát is kiváltja, így a felhasználó oda-nem-nézve is érzi a sikert.
//
// Használat:  const toast = useToast();  toast.success("Mérés elmentve");
// Típusok:    success | error | warning | info
// =============================================================

import { createContext, useCallback, useContext, useMemo, useState } from "react";
import { StyleSheet, Text, View } from "react-native";
import { Snackbar } from "react-native-paper";
import { MaterialCommunityIcons } from "@expo/vector-icons";
import { hapticError, hapticSuccess, hapticWarning } from "../lib/haptics";

const ToastCtx = createContext(null);

const TYPES = {
  success: { color: "#36e2c6", icon: "check-circle", haptic: hapticSuccess },
  error:   { color: "#ff5169", icon: "alert-circle", haptic: hapticError },
  warning: { color: "#ffb648", icon: "cloud-off-outline", haptic: hapticWarning },
  info:    { color: "#39e6ff", icon: "information", haptic: null },
};

export const ToastProvider = ({ children }) => {
  const [state, setState] = useState({ visible: false, message: "", type: "info", action: null });

  const show = useCallback((message, type = "info", options = {}) => {
    const meta = TYPES[type] ?? TYPES.info;
    meta.haptic?.();
    // Ha épp látszik egy toast, gyorsan lecseréljük (nincs torlódás)
    setState({ visible: true, message, type, action: options.action ?? null });
  }, []);

  const hide = useCallback(() => setState((s) => ({ ...s, visible: false })), []);

  const api = useMemo(
    () => ({
      show,
      success: (m, o) => show(m, "success", o),
      error: (m, o) => show(m, "error", o),
      warning: (m, o) => show(m, "warning", o),
      info: (m, o) => show(m, "info", o),
    }),
    [show]
  );

  const meta = TYPES[state.type] ?? TYPES.info;

  return (
    <ToastCtx.Provider value={api}>
      {children}
      <Snackbar
        visible={state.visible}
        onDismiss={hide}
        duration={state.type === "error" ? 5000 : 2800}
        action={state.action ? { label: state.action.label, onPress: state.action.onPress } : undefined}
        style={styles.snackbar}
        wrapperStyle={styles.wrapper}
      >
        <View style={styles.row}>
          <MaterialCommunityIcons name={meta.icon} size={20} color={meta.color} />
          <Text style={styles.text}>{state.message}</Text>
        </View>
      </Snackbar>
    </ToastCtx.Provider>
  );
};

export const useToast = () => {
  const ctx = useContext(ToastCtx);
  if (!ctx) {
    // Biztonságos no-op, ha valamiért provider nélkül hívnák
    return { show: () => {}, success: () => {}, error: () => {}, warning: () => {}, info: () => {} };
  }
  return ctx;
};

const styles = StyleSheet.create({
  wrapper: { bottom: 80 }, // az alsó tab-sáv fölött
  snackbar: { backgroundColor: "#0e1a2e", borderRadius: 12, marginHorizontal: 12 },
  row: { flexDirection: "row", alignItems: "center", gap: 10 },
  text: { color: "#f8f9fa", fontSize: 14, fontWeight: "600", flexShrink: 1 },
});
