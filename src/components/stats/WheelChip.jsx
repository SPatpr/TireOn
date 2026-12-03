// =============================================================
// WheelChip + WheelChipGroup – kerék-kiválasztás az összehasonlításhoz
//
// Minden érintés AZONNAL frissít (nincs "Alkalmaz"), haptikával.
// ≤ 8 pozíció: flexWrap sor teljes névvel. 8 fölött: tengelyenként
// csoportosítva, 4 oszlopos rácsban, tengely-rész nélküli felirattal.
// =============================================================

import { StyleSheet, Text, TouchableOpacity, View } from "react-native";
import Svg, { Line } from "react-native-svg";
import { useTranslation } from "react-i18next";
import { hapticSelect } from "../../lib/haptics";
import { TEXT, TOUCH_MIN, wheelStyle } from "../../theme/stats";
import { shortWheelLabel } from "./statsLayout";

const GROUP_THRESHOLD = 8;

// 14×3-as vonalminta a kerék színével és vonalstílusával
export const LineSwatch = ({ index, faded = false, width = 14 }) => {
  const { color, dash } = wheelStyle(index);
  return (
    <Svg width={width} height={3} opacity={faded ? 0.45 : 1}>
      <Line x1={0} y1={1.5} x2={width} y2={1.5} stroke={color} strokeWidth={3} strokeDasharray={dash} />
    </Svg>
  );
};

// stacked: a csík a felirat fölött (keskeny rácsban így a teljes szélesség a feliraté – FIX-02)
export const WheelChip = ({ label, index, selected, onPress, style, stacked = false }) => (
  <TouchableOpacity
    activeOpacity={0.8}
    onPress={() => {
      hapticSelect();
      onPress?.();
    }}
    style={[styles.chip, stacked && styles.chipStacked, selected ? styles.chipOn : styles.chipOff, style]}
    accessibilityRole="checkbox"
    accessibilityState={{ checked: selected }}
    accessibilityLabel={label}
  >
    <LineSwatch index={index} faded={!selected} width={stacked ? 22 : 14} />
    <Text
      style={[styles.chipText, stacked && styles.chipTextStacked, selected && styles.chipTextOn]}
      numberOfLines={stacked ? 2 : 1}
    >
      {label}
    </Text>
  </TouchableOpacity>
);

// layout: getStatsLayout() · selected: string[] · onToggle(code)
const WheelChipGroup = ({ layout, selected, onToggle }) => {
  const { t } = useTranslation();
  const isSel = (code) => selected.includes(code);

  if (layout.wheels.length <= GROUP_THRESHOLD) {
    return (
      <View style={styles.wrap}>
        {layout.wheels.map((wh) => (
          <WheelChip
            key={wh.code}
            label={wh.label}
            index={layout.indexOf(wh.code)}
            selected={isSel(wh.code)}
            onPress={() => onToggle(wh.code)}
          />
        ))}
      </View>
    );
  }

  return (
    <View style={styles.groups}>
      {layout.axles.map((axle) => (
        <View key={axle.index}>
          <Text style={styles.groupLabel}>{t("stats.trends.axleGroup", { n: axle.index })}</Text>
          <View style={styles.grid}>
            {axle.wheels.map((wh) => (
              <WheelChip
                key={wh.code}
                label={shortWheelLabel(wh.label)}
                index={layout.indexOf(wh.code)}
                selected={isSel(wh.code)}
                onPress={() => onToggle(wh.code)}
                style={styles.gridChip}
                stacked
              />
            ))}
          </View>
        </View>
      ))}
    </View>
  );
};

const styles = StyleSheet.create({
  wrap: { flexDirection: "row", flexWrap: "wrap", gap: 8 },
  groups: { gap: 12 },
  groupLabel: {
    fontSize: 11, fontWeight: "700", letterSpacing: 1, textTransform: "uppercase",
    color: TEXT.muted, marginBottom: 6,
  },
  grid: { flexDirection: "row", flexWrap: "wrap", gap: 6 },
  // 4 oszlop: (100% − 3 × 6 gap) / 4
  gridChip: { width: "23.5%", paddingHorizontal: 6, justifyContent: "center" },
  chip: {
    minHeight: TOUCH_MIN, paddingHorizontal: 12, borderRadius: 12, borderWidth: 1,
    flexDirection: "row", alignItems: "center", gap: 8,
  },
  chipOff: { backgroundColor: "#f8fafc", borderColor: "#e2e8f0" },
  chipOn: { backgroundColor: "#0A2342", borderColor: "#0A2342" },
  chipText: { fontSize: 13, fontWeight: "600", color: TEXT.mid, flexShrink: 1 },
  chipTextOn: { color: "#fff" },
  chipStacked: { flexDirection: "column", gap: 5, paddingVertical: 7 },
  chipTextStacked: { fontSize: 12, textAlign: "center" },
});

export default WheelChipGroup;
