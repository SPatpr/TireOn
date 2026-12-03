// =============================================================
// BottomSheet – újrahasználható, alulról felcsúszó lap (a központi
// „centered" modalok helyett). Előnyök terepen: a tartalom és a gombok a
// HÜVELYKUJJ-ZÓNÁBAN vannak, a billentyűzet nem takarja el a mezőket, és
// natívabb, ismerős mobil-minta.
//
// Szándékosan RN `Modal`-ra épül (nincs új nehéz függőség: reanimated/
// gesture-handler worklet-ek nélkül) – az animationType="slide" alulról
// csúsztat, ami bottom-sheet hatást ad.
//
// Props:
//   visible, onClose, children
//   scroll?   – a tartalmat görgethető ScrollView-ba teszi (hosszú lapokhoz)
//   dismissOnBackdrop? (default true) – a sötét háttérre bökve zár
// =============================================================

import {
  Keyboard,
  KeyboardAvoidingView,
  Modal,
  Platform,
  ScrollView,
  StyleSheet,
  TouchableWithoutFeedback,
  View,
} from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { CONTENT_MAX_WIDTH } from "../theme/layout";

const BottomSheet = ({
  visible,
  onClose,
  children,
  scroll = false,
  dismissOnBackdrop = true,
}) => {
  const insets = useSafeAreaInsets();

  const Body = scroll ? ScrollView : View;
  const bodyProps = scroll
    ? { keyboardShouldPersistTaps: "handled", showsVerticalScrollIndicator: false }
    : {};

  return (
    <Modal visible={visible} transparent animationType="slide" onRequestClose={onClose}>
      <KeyboardAvoidingView
        style={styles.flex}
        behavior={Platform.OS === "ios" ? "padding" : undefined}
      >
        {/* Háttér-scrim – rá bökve zár + billentyűzet becsuk */}
        <TouchableWithoutFeedback
          onPress={() => { Keyboard.dismiss(); if (dismissOnBackdrop) onClose?.(); }}
          accessible={false}
        >
          <View style={styles.scrim} />
        </TouchableWithoutFeedback>

        <View style={[styles.sheet, { paddingBottom: insets.bottom + 16 }]}>
          {/* Fogantyú-jelölés */}
          <View style={styles.handle} />
          <Body style={styles.body} {...bodyProps}>
            {children}
          </Body>
        </View>
      </KeyboardAvoidingView>
    </Modal>
  );
};

export default BottomSheet;

const styles = StyleSheet.create({
  flex: { flex: 1, justifyContent: "flex-end" },
  scrim: { ...StyleSheet.absoluteFill, backgroundColor: "rgba(0,8,20,0.6)" },
  sheet: {
    width: "100%",
    maxWidth: CONTENT_MAX_WIDTH, // FIX-68: tableten középen, max. 640 pt
    alignSelf: "center",
    backgroundColor: "#fff",
    borderTopLeftRadius: 24,
    borderTopRightRadius: 24,
    paddingHorizontal: 20,
    paddingTop: 8,
    maxHeight: "92%",
    shadowColor: "#000",
    shadowOffset: { width: 0, height: -4 },
    shadowOpacity: 0.2,
    shadowRadius: 16,
    elevation: 16,
  },
  handle: {
    alignSelf: "center",
    width: 40,
    height: 5,
    borderRadius: 3,
    backgroundColor: "#cbd5e1",
    marginBottom: 12,
    marginTop: 4,
  },
  body: {},
});
