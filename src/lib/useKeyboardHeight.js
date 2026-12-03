// =============================================================
// useKeyboardHeight – a nyitott billentyűzet által eltakart magasság (pt)
//
// Miért kell: az Expo SDK 54+ / RN 0.81+ Androidon kötelezően edge-to-edge
// (az app a teljes kijelzőre rajzol), ezért a rendszer a billentyűzet
// megjelenésekor NEM méretezi át az ablakot (az „adjustResize” hatástalan),
// és a KeyboardAvoidingView behavior={undefined} mellett a billentyűzet
// egyszerűen rácsúszik a tartalomra (FIX-69: belépés gomb, mérés-varázsló).
//
// A magasságot a billentyűzet teteje és a kijelző alja közti távolságból
// számoljuk (screen.height − screenY): ez a navigációs sávot is tartalmazza,
// amit a jelentett `height` eszköztől függően kihagyhat.
//
// useAndroidKeyboardPadding(): csak Androidon ad értéket – iOS-en a meglévő
// KeyboardAvoidingView behavior="padding" kezeli (nincs dupla emelés).
// =============================================================

import { useEffect, useState } from "react";
import { Dimensions, Keyboard, Platform } from "react-native";

export const keyboardInset = (e, screenHeight = Dimensions.get("screen").height) => {
  const reported = e?.endCoordinates?.height ?? 0;
  const top = e?.endCoordinates?.screenY;
  const fromTop = typeof top === "number" && top > 0 ? screenHeight - top : 0;
  return Math.max(0, Math.round(Math.max(reported, fromTop)));
};

export const useKeyboardHeight = () => {
  const [height, setHeight] = useState(0);
  useEffect(() => {
    const ios = Platform.OS === "ios";
    const show = Keyboard.addListener(ios ? "keyboardWillShow" : "keyboardDidShow", (e) =>
      setHeight(keyboardInset(e)),
    );
    const hide = Keyboard.addListener(ios ? "keyboardWillHide" : "keyboardDidHide", () => setHeight(0));
    return () => { show.remove(); hide.remove(); };
  }, []);
  return height;
};

export const useAndroidKeyboardPadding = () => {
  const height = useKeyboardHeight();
  return Platform.OS === "android" ? height : 0;
};
