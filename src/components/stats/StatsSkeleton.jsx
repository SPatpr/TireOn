// =============================================================
// StatsSkeleton – betöltési állapot a navy háttéren
//
// A valós kártyák arányaival; opacity-pulzus 0,5 ↔ 1, 1,2 s (Reanimated).
// =============================================================

import { useEffect } from "react";
import { StyleSheet, View } from "react-native";
import Animated, {
  Easing, useAnimatedStyle, useSharedValue, withRepeat, withTiming,
} from "react-native-reanimated";

const Block = ({ h, w = "100%", dark = false, style }) => (
  <View style={[styles.block, { height: h, width: w }, dark && styles.blockDark, style]} />
);

const StatsSkeleton = () => {
  const o = useSharedValue(0.5);
  useEffect(() => {
    o.value = withRepeat(withTiming(1, { duration: 1200, easing: Easing.inOut(Easing.ease) }), -1, true);
  }, [o]);
  const pulse = useAnimatedStyle(() => ({ opacity: o.value }));

  return (
    <Animated.View style={pulse}>
      {/* Összegzés */}
      <View style={styles.card}>
        <View style={{ flexDirection: "row", gap: 12, alignItems: "center" }}>
          <Block h={52} w={52} style={{ borderRadius: 14 }} />
          <View style={{ flex: 1, gap: 8 }}>
            <Block h={18} w="70%" />
            <Block h={12} w="50%" />
          </View>
        </View>
        <View style={{ flexDirection: "row", gap: 10 }}>
          <Block h={72} style={{ flex: 1, borderRadius: 14 }} w="auto" />
          <Block h={72} style={{ flex: 1, borderRadius: 14 }} w="auto" />
        </View>
      </View>

      {/* Abroncsok állapota */}
      <View style={styles.card}>
        <Block h={16} w="45%" />
        <Block h={260} dark style={{ borderRadius: 16 }} />
        <View style={{ flexDirection: "row", gap: 8 }}>
          {[0, 1, 2].map((i) => <Block key={i} h={64} w="auto" style={{ flex: 1, borderRadius: 14 }} />)}
        </View>
      </View>

      {/* Trendek */}
      <View style={styles.card}>
        <Block h={16} w="35%" />
        <Block h={40} style={{ borderRadius: 15 }} />
        <Block h={184} style={{ borderRadius: 12 }} />
      </View>
    </Animated.View>
  );
};

// Az alcím helyére a fejlécben (140×10)
export const SubtitlePlaceholder = () => <View style={styles.subtitle} />;

const styles = StyleSheet.create({
  card: { backgroundColor: "rgba(255,255,255,0.06)", borderRadius: 20, padding: 16, marginBottom: 16, gap: 12 },
  block: { backgroundColor: "rgba(255,255,255,0.09)", borderRadius: 8 },
  blockDark: { backgroundColor: "rgba(7,15,32,0.55)" },
  subtitle: { width: 140, height: 10, borderRadius: 5, backgroundColor: "rgba(255,255,255,0.10)", marginTop: 6 },
});

export default StatsSkeleton;
