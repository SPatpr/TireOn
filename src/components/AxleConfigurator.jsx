// =============================================================
// AxleConfigurator – saját tengelykiosztás összeállítása
//
// A felhasználó EGY kapcsolóval dönti el, hogy a pótkocsi egyes vagy
// ikerkerekes – ez az ÖSSZES tengelyre egyszerre érvényes. A ritka vegyes
// pótkocsihoz (pl. iker + egyes) a tengelyenkénti beállítás egy lenyíló
// részben érhető el. Az eredmény AZONNAL látszik egy sematikus rajzon.
//
// KULCS: az előnézet UGYANABBÓL a getTrailerLayout() függvényből dolgozik,
// mint a nagy tervrajz (TrailerBlueprint). Nincs második, elcsúszni képes
// geometria – amit itt összerak, pontosan azt kapja az abroncs-kezelőben is.
//
// Kimenet (onChange): [{ wheels_per_side: 1|2 }, ...] – ez megy a
// vehicles.axle_config oszlopba, és ez az igazságforrás.
//
// Props:
//   value     – a jelenlegi konfiguráció (tömb)
//   onChange  – (config) => void
//   disabled? – szerkeszthetetlen állapot
// =============================================================

import { MaterialCommunityIcons } from "@expo/vector-icons";
import { useState } from "react";
import { StyleSheet, Text, TouchableOpacity, View } from "react-native";
import Svg, { Circle, G, Line, Rect } from "react-native-svg";

import {
  MAX_AXLES,
  MIN_AXLES,
  getTrailerLayout,
  normalizeAxleConfig,
  totalWheels,
} from "../screens/tires/components/TrailerBlueprint";

const DARK = "#0A2342";
const ACCENT = "#39e6ff";

// ─────────────────────────────────────────────────────────────
// Sematikus előnézet – a NAGY tervrajz geometriájából kicsinyítve.
// Csak a tengelyeket és a kerekeket rajzolja; a részletek (vonórúd,
// plató) itt csak zavarnának.
// ─────────────────────────────────────────────────────────────
const AxlePreview = ({ config }) => {
  const { positions, axleYs, axleTwin } = getTrailerLayout(config);

  // A nagy tervrajz viewBoxából csak a tengelyek sávját vágjuk ki
  const pad = 46;
  const top = Math.min(...axleYs) - pad;
  const bottom = Math.max(...axleYs) + pad;

  return (
    <View style={styles.preview}>
      <Svg
        viewBox={`0 ${top} 450 ${bottom - top}`}
        preserveAspectRatio="xMidYMid meet"
        style={{ width: "100%", height: "100%" }}
      >
        {/* Hossztartók – hogy legyen mihez viszonyítani */}
        <Line x1="198" y1={top} x2="198" y2={bottom} stroke="rgba(150,190,234,0.30)" strokeWidth={1.2} />
        <Line x1="252" y1={top} x2="252" y2={bottom} stroke="rgba(150,190,234,0.30)" strokeWidth={1.2} />

        {axleYs.map((y, i) => {
          const [x1, x2] = axleTwin[i] ? [46, 404] : [70, 380];
          return (
            <G key={`ax-${y}`}>
              <Line
                x1={x1} y1={y} x2={x2} y2={y}
                stroke="rgba(228,241,255,0.86)" strokeWidth={2.2} strokeLinecap="round"
              />
              <Circle cx="225" cy={y} r="3" fill={ACCENT} />
            </G>
          );
        })}

        {Object.entries(positions).map(([id, pos]) => (
          <Rect
            key={id}
            x={pos.x} y={pos.y} width={24} height={58} rx={4}
            fill="#12202f" stroke={ACCENT} strokeWidth={1.2}
          />
        ))}
      </Svg>
    </View>
  );
};

const AxleConfigurator = ({ value, onChange, disabled = false }) => {
  const config = normalizeAxleConfig(value ?? []);
  const wheels = totalWheels(config);

  const emit = (next) => {
    if (disabled) return;
    onChange?.(next);
  };

  const setAxleCount = (n) => {
    const target = Math.min(MAX_AXLES, Math.max(MIN_AXLES, n));
    if (target === config.length) return;
    const next =
      target > config.length
        ? // új tengely az UTOLSÓ mintájára (a legvalószínűbb szándék)
          [
            ...config,
            ...Array.from({ length: target - config.length }, () => ({
              wheels_per_side: config[config.length - 1]?.wheels_per_side ?? 1,
            })),
          ]
        : config.slice(0, target);
    emit(next);
  };

  const setWheels = (index, wheelsPerSide) => {
    emit(config.map((a, i) => (i === index ? { wheels_per_side: wheelsPerSide } : a)));
  };

  // Közös kerék-típus: ha minden tengely egyforma, az az aktív; vegyesnél egyik sem
  const allSame = config.every((a) => a.wheels_per_side === config[0]?.wheels_per_side);
  const commonWheels = allSame ? config[0]?.wheels_per_side : null;

  // EGY gomb → az ÖSSZES tengely
  const setAllWheels = (wheelsPerSide) => {
    emit(config.map(() => ({ wheels_per_side: wheelsPerSide })));
  };

  // A tengelyenkénti beállítás alapból rejtett; vegyes kiosztásnál nyitva
  // indul, hogy látszódjon, miért nincs kiválasztva a közös kapcsoló
  const [showPerAxle, setShowPerAxle] = useState(!allSame);

  return (
    <View style={disabled && styles.disabled}>
      {/* ── TENGELYSZÁM ── */}
      <View style={styles.counterRow}>
        <View style={{ flex: 1 }}>
          <Text style={styles.sectionLabel}>Tengelyek száma</Text>
          <Text style={styles.hint}>Összesen {wheels} kerék</Text>
        </View>
        <View style={styles.stepper}>
          <TouchableOpacity
            style={[styles.stepBtn, config.length <= MIN_AXLES && styles.stepBtnOff]}
            onPress={() => setAxleCount(config.length - 1)}
            disabled={disabled || config.length <= MIN_AXLES}
          >
            <MaterialCommunityIcons name="minus" size={20} color={DARK} />
          </TouchableOpacity>
          <Text style={styles.stepValue}>{config.length}</Text>
          <TouchableOpacity
            style={[styles.stepBtn, config.length >= MAX_AXLES && styles.stepBtnOff]}
            onPress={() => setAxleCount(config.length + 1)}
            disabled={disabled || config.length >= MAX_AXLES}
          >
            <MaterialCommunityIcons name="plus" size={20} color={DARK} />
          </TouchableOpacity>
        </View>
      </View>

      {/* ── KERÉK-TÍPUS – EGY kapcsoló, az ÖSSZES tengelyre ── */}
      <Text style={styles.sectionLabel}>Kerék-típus (minden tengelyen)</Text>
      <View style={styles.bigSegment}>
        {[1, 2].map((w) => {
          const active = commonWheels === w;
          return (
            <TouchableOpacity
              key={w}
              style={[styles.bigSegmentBtn, active && styles.segmentBtnActive]}
              onPress={() => setAllWheels(w)}
              disabled={disabled}
              activeOpacity={0.8}
              accessibilityRole="button"
              accessibilityState={{ selected: active }}
            >
              <Text style={[styles.bigSegmentTitle, active && styles.segmentTextActive]}>
                {w === 1 ? "Egyes" : "Iker"}
              </Text>
              <Text style={[styles.bigSegmentSub, active && styles.bigSegmentSubActive]}>
                {w === 1 ? "oldalanként 1 kerék" : "oldalanként 2 kerék"}
              </Text>
            </TouchableOpacity>
          );
        })}
      </View>
      {commonWheels == null ? (
        <Text style={styles.mixedHint}>
          Vegyes kiosztás – a tengelyek eltérnek. Egy gombnyomással egységesítheted.
        </Text>
      ) : null}

      {/* ── TENGELYENKÉNTI FINOMHANGOLÁS (ritka: vegyes pótkocsi) ── */}
      <TouchableOpacity
        style={styles.perAxleToggle}
        onPress={() => setShowPerAxle((v) => !v)}
        disabled={disabled}
        activeOpacity={0.7}
      >
        <Text style={styles.perAxleToggleText}>Tengelyenkénti beállítás</Text>
        <MaterialCommunityIcons
          name={showPerAxle ? "chevron-up" : "chevron-down"}
          size={18}
          color="#64748b"
        />
      </TouchableOpacity>

      {showPerAxle
        ? config.map((axle, i) => (
            <View key={`axle-row-${i}`} style={styles.axleRow}>
              <Text style={styles.axleName}>{i + 1}. tengely</Text>
              <View style={styles.segment}>
                {[1, 2].map((w) => {
                  const active = axle.wheels_per_side === w;
                  return (
                    <TouchableOpacity
                      key={w}
                      style={[styles.segmentBtn, active && styles.segmentBtnActive]}
                      onPress={() => setWheels(i, w)}
                      disabled={disabled}
                      activeOpacity={0.8}
                    >
                      <Text style={[styles.segmentText, active && styles.segmentTextActive]}>
                        {w === 1 ? "Egyes" : "Iker"}
                      </Text>
                    </TouchableOpacity>
                  );
                })}
              </View>
            </View>
          ))
        : null}

      {/* ── ÉLŐ ELŐNÉZET ── */}
      <Text style={styles.sectionLabel}>Előnézet</Text>
      <AxlePreview config={config} />
    </View>
  );
};

export default AxleConfigurator;

const styles = StyleSheet.create({
  disabled: { opacity: 0.45 },

  sectionLabel: {
    fontSize: 12,
    fontWeight: "700",
    color: "#64748b",
    textTransform: "uppercase",
    letterSpacing: 0.7,
    marginTop: 16,
    marginBottom: 8,
  },
  hint: { fontSize: 12.5, color: "#64748b", textTransform: "none", letterSpacing: 0 },


  // A közös kerék-típus kapcsoló – szándékosan nagy, mert ez a fő döntés
  bigSegment: {
    flexDirection: "row",
    gap: 6,
    backgroundColor: "#f1f5f9",
    borderRadius: 14,
    padding: 4,
    borderWidth: 1,
    borderColor: "#e2e8f0",
  },
  bigSegmentBtn: {
    flex: 1,
    paddingVertical: 12,
    borderRadius: 11,
    alignItems: "center",
  },
  bigSegmentTitle: { fontSize: 16, fontWeight: "800", color: "#64748b" },
  bigSegmentSub: { fontSize: 11.5, color: "#94a3b8", marginTop: 2 },
  bigSegmentSubActive: { color: "rgba(255,255,255,0.75)" },
  mixedHint: { fontSize: 12, color: "#b45309", marginTop: 8, lineHeight: 17 },

  perAxleToggle: {
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
    marginTop: 14,
    paddingVertical: 4,
    alignSelf: "flex-start",
  },
  perAxleToggleText: { fontSize: 13, fontWeight: "700", color: "#64748b" },

  counterRow: { flexDirection: "row", alignItems: "center", gap: 12 },
  stepper: {
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
    backgroundColor: "#f1f5f9",
    borderRadius: 12,
    borderWidth: 1,
    borderColor: "#e2e8f0",
    padding: 4,
  },
  stepBtn: {
    width: 38,
    height: 38,
    borderRadius: 9,
    backgroundColor: "#ffffff",
    alignItems: "center",
    justifyContent: "center",
  },
  stepBtnOff: { opacity: 0.35 },
  stepValue: {
    minWidth: 30,
    textAlign: "center",
    fontSize: 17,
    fontWeight: "800",
    color: DARK,
    fontVariant: ["tabular-nums"],
  },

  axleRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 12,
    paddingVertical: 7,
  },
  axleName: { fontSize: 14.5, fontWeight: "600", color: "#0f172a" },
  segment: {
    flexDirection: "row",
    gap: 4,
    backgroundColor: "#f1f5f9",
    borderRadius: 10,
    padding: 3,
    borderWidth: 1,
    borderColor: "#e2e8f0",
  },
  segmentBtn: { paddingHorizontal: 16, paddingVertical: 7, borderRadius: 8 },
  segmentBtnActive: { backgroundColor: DARK },
  segmentText: { fontSize: 13, fontWeight: "700", color: "#64748b" },
  segmentTextActive: { color: "#ffffff" },

  preview: {
    height: 200,
    backgroundColor: DARK,
    borderRadius: 14,
    paddingVertical: 10,
    marginBottom: 4,
  },
});
