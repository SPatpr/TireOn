// =============================================================
// AnalyticsScreen – Flotta Statisztika
//
// Ugyanaz a vizuális nyelv, mint az Új mérés képernyő és a kerékjelölő:
// sötétkék kártyák (theme/colors.js), cián akcentus, felülnézeti
// mini kamion-ábra a cserelistában (WheelMiniMap).
//
// Felépítés (egy görgethető oszlop):
//   fejléc → egészségpontszám (gyűrű + állapotcímke + akciósor)
//   → sürgősségi riasztások (ha van) → kerekek állapot szerint (sáv)
//   → Közelgő abroncscserék (szűrő chipek, mini térkép) → sérülési pontok
//
// ADATFORRÁS: a get_fleet_analytics() RPC (analyticsAPI.getFleetAnalytics).
// Amíg tölt / hiba esetén a lenti mockData a fallback; a „DEMO” jelvény
// csak ilyenkor látszik. Az adatlogika és a küszöbök változatlanok.
// =============================================================

import { MaterialCommunityIcons } from "@expo/vector-icons";
import { useFocusEffect } from "@react-navigation/native";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import {
  ActivityIndicator,
  Animated,
  Easing,
  LayoutAnimation,
  Pressable,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import Svg, { Circle, G } from "react-native-svg";

import { getFleetAnalytics } from "../api/analyticsAPI";
import WheelMiniMap from "../components/stats/WheelMiniMap";
import { formatDate, formatNumber } from "../lib/format";
import { log } from "../lib/logger";
import { wheelPositionText } from "../lib/positionLabel";
import { useReduceMotion } from "../lib/useReduceMotion";
import { COLORS, STATE_COLORS, TYPE } from "../theme/colors";

// ─────────────────────────────────────────────────────────────
// MOCK ADATOK – fallback betöltés közben / hiba esetén
// ─────────────────────────────────────────────────────────────
const mockData = {
  fleetHealthScore: 88,
  totalTires: 166,
  statusBreakdown: [
    { key: "good", count: 142 },
    { key: "warning", count: 21 },
    { key: "critical", count: 3 },
  ],
  urgentAlerts: [
    { id: "a1", title: "Alacsony nyomás", plate: "ABC-123" },
    { id: "a2", title: "Kritikus profilmélység", plate: "XYZ-789" },
  ],
  upcomingReplacements: [
    { id: "r1", plate: "ABC-123", positionCode: "FL", vehicleType: "truck", treadMm: 2.8, method: "km", dueInKm: 0, isNow: true, urgencyLevel: "now" },
    { id: "r2", plate: "XYZ-789", positionCode: "RR1", vehicleType: "truck", treadMm: 4.1, method: "km", dueInKm: 1100, urgencyLevel: "urgent" },
    { id: "r3", plate: "DEF-456", positionCode: "T3_LO", vehicleType: "trailer", treadMm: 5.6, method: "time", daysLeft: 60, urgencyLevel: "soon" },
  ],
  frequentDamageSpots: [
    { id: "d1", positionCode: "RR1", count: 7 },
    { id: "d2", positionCode: "FL", count: 5 },
  ],
};

// ─────────────────────────────────────────────────────────────
// Megjelenítési táblák
// ─────────────────────────────────────────────────────────────
// A szerver magyar riasztás-címei → i18n-kulcs (mint a kezdőlapon)
const ALERT_TITLE_KEYS = {
  "Alacsony nyomás": "alerts.lowPressure",
  "Kritikus profilmélység": "alerts.criticalTread",
  "Sérült abroncs": "alerts.damaged",
  "Szervizben": "alerts.maintenance",
  "Kritikus profil és nyomás": "alerts.criticalBoth",
};

// Fordítási kulcsok – a megjelenítéskor t()-vel (nyelvváltáskor is friss)
const STATE_LABELS = { good: "analytics.good", warning: "analytics.warning", critical: "analytics.critical" };

// Az RPC urgency_level-je: now | urgent | soon | planned
const URGENCY = {
  now: { label: "analytics.now", tone: STATE_COLORS.critical, rank: 0 },
  urgent: { label: "analytics.urgent", tone: STATE_COLORS.warning, rank: 1 },
  soon: { label: "analytics.soon", tone: STATE_COLORS.soon, rank: 2 },
  // A design nem tartalmazza, de az RPC visszaadhatja (> 120 nap / sok km)
  planned: { label: "analytics.planned", tone: STATE_COLORS.good, rank: 3 },
};
const FILTERS = ["now", "urgent", "soon", "planned"];
const COLLAPSED_ROWS = 5;

// Régebbi / mock sorok: a szint a meglévő urgency + isNow mezőkből
const levelOf = (item) => {
  if (item?.urgencyLevel && URGENCY[item.urgencyLevel]) return item.urgencyLevel;
  if (item?.isNow) return "now";
  if (item?.urgency === "critical") return "urgent";
  if (item?.urgency === "warning") return "soon";
  return "planned";
};

// A küszöbök a korábbi healthTone-ból változatlanul (80 / 55)
const healthTone = (score) => {
  if (score >= 80) return { key: "good", label: "analytics.stable" };
  if (score >= 55) return { key: "warning", label: "analytics.needsAttention" };
  return { key: "critical", label: "analytics.criticalState" };
};

const posText = (item) => (item?.positionCode ? wheelPositionText(item.positionCode) : item?.position ?? "—");

// ─────────────────────────────────────────────────────────────
// Egészséggyűrű (react-native-svg) – 120 × 120, r 52, vastagság 12
// ─────────────────────────────────────────────────────────────
const AnimatedCircle = Animated.createAnimatedComponent(Circle);
const RING = { size: 120, r: 52, stroke: 12 };
const CIRC = 2 * Math.PI * RING.r;

const HealthRing = ({ score, color, reduceMotion }) => {
  const { t } = useTranslation();
  const clamped = Math.max(0, Math.min(100, Math.round(score)));
  const progress = useRef(new Animated.Value(reduceMotion ? clamped : 0)).current;

  useEffect(() => {
    if (reduceMotion) {
      progress.stopAnimation();
      progress.setValue(clamped);
      return;
    }
    Animated.timing(progress, {
      toValue: clamped,
      duration: 600,
      easing: Easing.out(Easing.cubic),
      useNativeDriver: false,
    }).start();
  }, [clamped, reduceMotion, progress]);

  const offset = progress.interpolate({ inputRange: [0, 100], outputRange: [CIRC, 0] });
  const c = RING.size / 2;

  return (
    <View
      style={{ width: RING.size, height: RING.size }}
      accessible
      accessibilityRole="image"
      accessibilityLabel={t("analytics.healthA11y", { n: clamped })}
    >
      <Svg width={RING.size} height={RING.size}>
        <G originX={c} originY={c} rotation={-90}>
          <Circle cx={c} cy={c} r={RING.r} stroke={COLORS.surface2} strokeWidth={RING.stroke} fill="none" />
          {clamped > 0 && (
            <AnimatedCircle
              cx={c}
              cy={c}
              r={RING.r}
              stroke={color}
              strokeWidth={RING.stroke}
              strokeDasharray={`${CIRC} ${CIRC}`}
              strokeDashoffset={offset}
              strokeLinecap="round"
              fill="none"
            />
          )}
        </G>
      </Svg>
      <View style={styles.ringCenter} pointerEvents="none">
        <Text style={styles.ringPercent}>{clamped}%</Text>
        <Text style={styles.ringLabel}>{t("analytics.health")}</Text>
      </View>
    </View>
  );
};

// ─────────────────────────────────────────────────────────────
// Szegmentált állapotsáv (a donut helyett)
// ─────────────────────────────────────────────────────────────
const SegmentBar = ({ segments }) => {
  const { t } = useTranslation();
  const visible = segments.filter((s) => s.count > 0);
  const label = segments.map((s) => `${s.count} ${t(STATE_LABELS[s.key]).toLowerCase()}`).join(", ");
  return (
    <View style={styles.segBar} accessible accessibilityRole="image" accessibilityLabel={label}>
      {visible.length === 0 ? (
        <View style={[styles.seg, { flex: 1, backgroundColor: COLORS.surface2 }]} />
      ) : (
        visible.map((s) => (
          <View key={s.key} style={[styles.seg, { flex: s.count, backgroundColor: STATE_COLORS[s.key].main }]} />
        ))
      )}
    </View>
  );
};

// ─────────────────────────────────────────────────────────────
// Lenyitható kártya (vezérelt: open + onToggle)
// ─────────────────────────────────────────────────────────────
const CollapsibleCard = ({ title, count, open, onToggle, reduceMotion, children, onLayout }) => {
  const { t } = useTranslation();
  const rot = useRef(new Animated.Value(open ? 1 : 0)).current;

  useEffect(() => {
    if (reduceMotion) {
      rot.setValue(open ? 1 : 0);
      return;
    }
    Animated.timing(rot, { toValue: open ? 1 : 0, duration: 220, useNativeDriver: true }).start();
  }, [open, reduceMotion, rot]);

  const rotate = rot.interpolate({ inputRange: [0, 1], outputRange: ["0deg", "180deg"] });

  const toggle = () => {
    if (!reduceMotion) LayoutAnimation.configureNext(LayoutAnimation.Presets.easeInEaseOut);
    onToggle();
  };

  return (
    <View style={styles.collapsible} onLayout={onLayout}>
      <Pressable
        onPress={toggle}
        style={({ pressed }) => [styles.collapsibleHeader, pressed && styles.pressed]}
        accessibilityRole="button"
        accessibilityState={{ expanded: open }}
        accessibilityLabel={t("analytics.itemsA11y", { title, n: count })}
      >
        <Text style={styles.collapsibleTitle}>{title}</Text>
        {count != null && (
          <View style={styles.countBadge}>
            <Text style={styles.countBadgeText}>{count}</Text>
          </View>
        )}
        <View style={{ flex: 1 }} />
        <Animated.View style={{ transform: [{ rotate }] }}>
          <MaterialCommunityIcons name="chevron-down" size={24} color={COLORS.muted} />
        </Animated.View>
      </Pressable>
      {open && <View style={styles.collapsibleBody}>{children}</View>}
    </View>
  );
};

// ─────────────────────────────────────────────────────────────
// Cserelista sora
// ─────────────────────────────────────────────────────────────
const ReplacementRow = ({ item }) => {
  const { t } = useTranslation();
  const level = levelOf(item);
  const u = URGENCY[level];
  const position = posText(item);
  const approx = item.dueDate ? ` · ≈ ${formatDate(item.dueDate)}` : "";
  const due = item.isNow || level === "now"
    ? `${t("analytics.dueNow")}${approx}`
    : item.method === "km" && item.dueInKm != null
    ? `~${formatNumber(item.dueInKm)} km${approx}`
    : item.daysLeft != null || item.method === "time"
    ? `${t("analytics.timeBased")}${approx}`
    : t("analytics.estimating");

  return (
    <View style={styles.replRow}>
      <WheelMiniMap
        vehicleType={item.vehicleType}
        highlightId={item.positionCode}
        color={u.tone.main}
        accessibilityLabel={`${item.plate}, ${position.replace(" · ", " ")}`}
      />
      <View style={{ flex: 1, minWidth: 0 }}>
        <Text style={styles.replPlate} numberOfLines={1}>{item.plate}</Text>
        <Text style={styles.replPos}>{position}</Text>
        <Text style={styles.replMeta}>
          {item.treadMm != null && (
            <Text style={[styles.replTread, level === "now" && { color: STATE_COLORS.critical.text }]}>
              {formatNumber(item.treadMm, 1)} mm
            </Text>
          )}
          {item.treadMm != null ? " · " : ""}
          {due}
        </Text>
      </View>
      <View style={[styles.urgencyPill, { backgroundColor: u.tone.pill }]}>
        <Text style={[styles.urgencyPillText, { color: u.tone.text }]}>{t(u.label).toUpperCase()}</Text>
      </View>
    </View>
  );
};

// ─────────────────────────────────────────────────────────────
// FŐ KÉPERNYŐ
// ─────────────────────────────────────────────────────────────
const AnalyticsScreen = ({ navigation }) => {
  const { t } = useTranslation();
  const reduceMotion = useReduceMotion();
  const scrollRef = useRef(null);
  const replY = useRef(0);

  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);

  const [replOpen, setReplOpen] = useState(true);
  const [damageOpen, setDamageOpen] = useState(false);
  const [filter, setFilterState] = useState("all");
  const [showAll, setShowAll] = useState(false);

  const load = useCallback(async (isRefresh = false) => {
    if (isRefresh) setRefreshing(true);
    try {
      const res = await getFleetAnalytics();
      setData(res);
    } catch (err) {
      log.warn("getFleetAnalytics hiba", err);
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, []);

  useFocusEffect(useCallback(() => { load(); }, [load]));

  const isLive = data != null;
  const d = data ?? mockData;

  const tone = healthTone(d.fleetHealthScore ?? 0);
  const toneColors = STATE_COLORS[tone.key];
  const total = d.totalTires ?? 0;
  const segments = ["good", "warning", "critical"].map((key) => ({
    key,
    count: d.statusBreakdown?.find((s) => s.key === key)?.count ?? 0,
  }));
  const criticalCount = segments[2].count;

  // Rendezés: sürgősség (Azonnal → Sürgős → Hamarosan), azon belül az RPC
  // esedékesség szerinti sorrendje (stabil rendezés)
  const replacements = useMemo(
    () =>
      (d.upcomingReplacements ?? [])
        .map((item, i) => ({ item, i, rank: URGENCY[levelOf(item)].rank }))
        .sort((a, b) => a.rank - b.rank || a.i - b.i)
        .map((x) => x.item),
    [d.upcomingReplacements]
  );
  const counts = useMemo(() => {
    const c = { now: 0, urgent: 0, soon: 0, planned: 0 };
    replacements.forEach((r) => { c[levelOf(r)] += 1; });
    return c;
  }, [replacements]);

  const filtered = filter === "all" ? replacements : replacements.filter((r) => levelOf(r) === filter);
  const canCollapse = filter === "all" && filtered.length > COLLAPSED_ROWS;
  const rows = canCollapse && !showAll ? filtered.slice(0, COLLAPSED_ROWS) : filtered;

  const setFilter = (f) => {
    setFilterState(f);
    setShowAll(false);
  };

  const goToCritical = () => {
    setFilter("now");
    setReplOpen(true);
    requestAnimationFrame(() => {
      scrollRef.current?.scrollTo({ y: Math.max(0, replY.current - 12), animated: !reduceMotion });
    });
  };

  const maxDamage = Math.max(1, ...(d.frequentDamageSpots ?? []).map((x) => x.count ?? 0));

  return (
    <SafeAreaView style={styles.container} edges={["top"]}>
      {/* ── FEJLÉC ── */}
      <View style={styles.header}>
        <Pressable
          onPress={() => navigation?.goBack()}
          style={({ pressed }) => [styles.backBtn, pressed && styles.pressed]}
          accessibilityRole="button"
          accessibilityLabel={t("common.back")}
        >
          <MaterialCommunityIcons name="chevron-left" size={30} color={COLORS.text} />
        </Pressable>
        <View style={{ flex: 1 }}>
          <View style={styles.titleRow}>
            <Text style={styles.headerTitle} accessibilityRole="header">{t("analytics.title")}</Text>
            {loading ? (
              <ActivityIndicator size="small" color={COLORS.accent} />
            ) : !isLive ? (
              <View style={styles.mockPill}>
                <Text style={styles.mockPillText}>DEMO</Text>
              </View>
            ) : null}
          </View>
          <Text style={styles.headerSubtitle}>{t("analytics.subtitle")}</Text>
        </View>
      </View>

      <ScrollView
        ref={scrollRef}
        contentContainerStyle={styles.scroll}
        showsVerticalScrollIndicator={false}
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={() => load(true)} tintColor="#fff" />}
      >
        {/* ── FLOTTA EGÉSZSÉGPONTSZÁM ── */}
        <View style={styles.card}>
          <Text style={styles.sectionLabel}>{t("analytics.healthScore")}</Text>
          <View style={styles.healthRow}>
            <HealthRing score={d.fleetHealthScore ?? 0} color={toneColors.main} reduceMotion={reduceMotion} />
            <View style={{ flex: 1 }}>
              <View style={[styles.statePill, { backgroundColor: toneColors.pill }]}>
                <Text style={[styles.statePillText, { color: toneColors.text }]}>{t(tone.label).toUpperCase()}</Text>
              </View>
              <Text style={styles.healthHint}>{t("analytics.healthHint")}</Text>
            </View>
          </View>

          {criticalCount > 0 && (
            <View style={styles.actionRow}>
              <View style={styles.actionIcon}>
                <MaterialCommunityIcons name="exclamation-thick" size={18} color={STATE_COLORS.critical.text} />
              </View>
              <Text style={styles.actionText}>
                <Text style={styles.actionStrong}>{t("analytics.criticalWheels", { n: criticalCount })}</Text> {t("analytics.hurtsMost")}
              </Text>
              <Pressable
                onPress={goToCritical}
                hitSlop={8}
                style={({ pressed }) => [styles.actionLink, pressed && styles.pressed]}
                accessibilityRole="link"
                accessibilityLabel={t("analytics.viewA11y")}
              >
                <Text style={styles.actionLinkText}>{t("analytics.view")}</Text>
              </Pressable>
            </View>
          )}
        </View>

        {/* ── SÜRGŐSSÉGI RIASZTÁSOK (a régi carousel 2. lapja) ── */}
        {(d.urgentAlerts?.length ?? 0) > 0 && (
          <View style={styles.card}>
            <Text style={styles.sectionLabel}>{t("analytics.urgentAlerts")}</Text>
            <View style={styles.bigNumberRow}>
              <Text style={[styles.bigNumber, { color: STATE_COLORS.critical.text }]}>{d.urgentAlerts.length}</Text>
              <Text style={styles.bigNumberUnit}>{t("analytics.needsAction")}</Text>
            </View>
            {d.urgentAlerts.slice(0, 3).map((a, i) => (
              <View key={a.id} style={[styles.alertRow, i === 0 && { marginTop: 4 }]}>
                <View style={[styles.alertDot, { backgroundColor: STATE_COLORS.critical.main }]} />
                <Text style={styles.alertTitle} numberOfLines={1}>
                  {t(ALERT_TITLE_KEYS[a.title] ?? "", a.title)} <Text style={styles.alertPlate}>· {a.plate}</Text>
                </Text>
              </View>
            ))}
          </View>
        )}

        {/* ── KEREKEK ÁLLAPOT SZERINT ── */}
        <View style={styles.card}>
          <Text style={styles.sectionLabel}>{t("analytics.byStatus")}</Text>
          <View style={styles.bigNumberRow}>
            <Text style={styles.bigNumber}>{formatNumber(total)}</Text>
            <Text style={styles.bigNumberUnit}>{t("analytics.wheels")}</Text>
          </View>
          <SegmentBar segments={segments} />
          <View style={{ marginTop: 8 }}>
            {segments.map((s, i) => (
              <View key={s.key} style={[styles.legendRow, i > 0 && styles.divider]}>
                <View style={[styles.swatch, { backgroundColor: STATE_COLORS[s.key].main }]} />
                <Text style={styles.legendLabel}>{t(STATE_LABELS[s.key])}</Text>
                <Text style={[styles.legendCount, { color: STATE_COLORS[s.key].text }]}>{s.count}</Text>
                <Text style={styles.legendPct}>{total > 0 ? Math.round((s.count / total) * 100) : 0}%</Text>
              </View>
            ))}
          </View>
        </View>

        {/* ── KÖZELGŐ ABRONCSCSERÉK ── */}
        <CollapsibleCard
          title={t("analytics.upcoming")}
          count={replacements.length}
          open={replOpen}
          onToggle={() => setReplOpen((o) => !o)}
          reduceMotion={reduceMotion}
          onLayout={(e) => { replY.current = e.nativeEvent.layout.y; }}
        >
          {replacements.length === 0 ? (
            <Text style={styles.emptyHint}>
              {t("analytics.noPrediction")}
            </Text>
          ) : (
            <>
              <View style={styles.chips}>
                {["all", ...FILTERS].map((f) => {
                  const n = f === "all" ? replacements.length : counts[f];
                  // A „Tervezhető” chip csak akkor, ha van ilyen tétel
                  if (f === "planned" && n === 0) return null;
                  const selected = filter === f;
                  const label = f === "all" ? t("analytics.all") : t(URGENCY[f].label);
                  return (
                    <Pressable
                      key={f}
                      onPress={() => setFilter(f)}
                      hitSlop={4}
                      style={[styles.chip, selected ? styles.chipActive : styles.chipIdle]}
                      accessibilityRole="button"
                      accessibilityState={{ selected }}
                      accessibilityLabel={`${label}, ${n}`}
                    >
                      <Text style={[styles.chipText, { color: selected ? COLORS.onAccent : COLORS.text2 }]}>
                        {label} · {n}
                      </Text>
                    </Pressable>
                  );
                })}
              </View>

              {rows.length === 0 ? (
                <Text style={styles.emptyHint}>{t("analytics.noneAtLevel")}</Text>
              ) : (
                rows.map((item) => <ReplacementRow key={item.id} item={item} />)
              )}

              {canCollapse && (
                <Pressable
                  onPress={() => {
                    if (!reduceMotion) LayoutAnimation.configureNext(LayoutAnimation.Presets.easeInEaseOut);
                    setShowAll((v) => !v);
                  }}
                  style={({ pressed }) => [styles.moreBtn, pressed && styles.pressed]}
                  accessibilityRole="button"
                  accessibilityState={{ expanded: showAll }}
                >
                  <Text style={styles.moreBtnText}>
                    {showAll ? t("analytics.less") : t("analytics.showAll", { n: filtered.length })}
                  </Text>
                </Pressable>
              )}

              {/* FIX-54: a kevés mérésű kerekek ne maradjanak ki „némán” */}
              <Text style={[styles.emptyHint, styles.listNote]}>
                {t("analytics.listNote", { n: replacements.length })}
              </Text>
            </>
          )}
        </CollapsibleCard>

        {/* ── LEGGYAKORIBB SÉRÜLÉSI PONTOK ── */}
        <CollapsibleCard
          title={t("analytics.damageSpots")}
          count={d.frequentDamageSpots?.length ?? 0}
          open={damageOpen}
          onToggle={() => setDamageOpen((o) => !o)}
          reduceMotion={reduceMotion}
        >
          {(d.frequentDamageSpots?.length ?? 0) === 0 ? (
            <Text style={styles.emptyHint}>{t("analytics.noDamage")}</Text>
          ) : (
            d.frequentDamageSpots.map((item, i) => (
              <View key={item.id} style={[styles.damageRow, i > 0 && styles.divider]}>
                <View style={styles.damageTop}>
                  <Text style={styles.damageTitle}>{posText(item)}</Text>
                  <Text style={styles.damageCount}>{item.count} eset</Text>
                </View>
                <View style={styles.barTrack}>
                  <View style={[styles.barFill, { width: `${Math.round((item.count / maxDamage) * 100)}%` }]} />
                </View>
              </View>
            ))
          )}
        </CollapsibleCard>

        <View style={{ height: 24 }} />
      </ScrollView>
    </SafeAreaView>
  );
};

export default AnalyticsScreen;

const SIDE = 24;

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: COLORS.bg },
  pressed: { opacity: 0.7 },

  // Fejléc
  header: { flexDirection: "row", alignItems: "center", paddingHorizontal: SIDE - 12, paddingTop: 8, paddingBottom: 12 },
  backBtn: { width: 44, height: 44, alignItems: "center", justifyContent: "center", marginRight: 4 },
  titleRow: { flexDirection: "row", alignItems: "center", gap: 8 },
  headerTitle: { ...TYPE.screenTitle, color: COLORS.text },
  headerSubtitle: { color: COLORS.muted, fontSize: 14, marginTop: 2 },
  mockPill: {
    backgroundColor: STATE_COLORS.soon.pill,
    borderRadius: 8,
    paddingHorizontal: 7,
    paddingVertical: 2,
  },
  mockPillText: { color: COLORS.accent, fontSize: 10, fontWeight: "800", letterSpacing: 0.8 },

  scroll: { paddingHorizontal: SIDE, paddingTop: 8, paddingBottom: 12 },

  // Kártya
  card: {
    backgroundColor: COLORS.card,
    borderWidth: 1,
    borderColor: COLORS.cardBorder,
    borderRadius: 22,
    padding: 20,
    marginBottom: 16,
  },
  sectionLabel: { ...TYPE.sectionLabel, color: COLORS.accent, marginBottom: 14 },
  divider: { borderTopWidth: 1, borderTopColor: COLORS.cardBorder },

  // Egészség
  healthRow: { flexDirection: "row", alignItems: "center", gap: 18 },
  ringCenter: {
    position: "absolute",
    top: 0, left: 0, right: 0, bottom: 0,
    alignItems: "center",
    justifyContent: "center",
  },
  ringPercent: { ...TYPE.bigNumber, color: COLORS.text },
  ringLabel: { color: COLORS.muted, fontSize: 10, fontWeight: "700", letterSpacing: 1.2, marginTop: 1 },
  statePill: { alignSelf: "flex-start", borderRadius: 8, paddingHorizontal: 9, paddingVertical: 5, marginBottom: 10 },
  statePillText: { fontSize: 11, fontWeight: "800", letterSpacing: 0.4 },
  healthHint: { color: COLORS.muted, fontSize: 13, lineHeight: 13 * 1.45 },

  actionRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    marginTop: 18,
    paddingTop: 14,
    borderTopWidth: 1,
    borderTopColor: COLORS.cardBorder,
  },
  actionIcon: {
    width: 32, height: 32, borderRadius: 10,
    backgroundColor: STATE_COLORS.critical.pill,
    alignItems: "center", justifyContent: "center",
  },
  actionText: { flex: 1, color: COLORS.text2, fontSize: 14 },
  actionStrong: { color: COLORS.text, fontWeight: "800" },
  actionLink: { minHeight: 44, minWidth: 44, justifyContent: "center", paddingHorizontal: 4 },
  actionLinkText: { color: COLORS.accent, fontSize: 15, fontWeight: "700" },

  // Nagy szám
  bigNumberRow: { flexDirection: "row", alignItems: "baseline", gap: 8, marginBottom: 14 },
  bigNumber: { ...TYPE.bigNumber, color: COLORS.text },
  bigNumberUnit: { color: COLORS.muted, fontSize: 15, fontWeight: "600", flexShrink: 1 },

  // Riasztások
  alertRow: { flexDirection: "row", alignItems: "center", gap: 10, paddingVertical: 5 },
  alertDot: { width: 6, height: 6, borderRadius: 3 },
  alertTitle: { flex: 1, color: COLORS.text, fontSize: 14, fontWeight: "600" },
  alertPlate: { color: COLORS.muted, fontWeight: "600" },

  // Állapotsáv + sorok
  segBar: { flexDirection: "row", height: 14, gap: 3 },
  seg: { minWidth: 6, borderRadius: 5 },
  legendRow: { flexDirection: "row", alignItems: "center", gap: 12, paddingVertical: 12 },
  swatch: { width: 10, height: 18, borderRadius: 3 },
  legendLabel: { flex: 1, color: COLORS.text, fontSize: 15, fontWeight: "600" },
  legendCount: { fontSize: 17, fontWeight: "800", fontVariant: ["tabular-nums"] },
  legendPct: { width: 44, textAlign: "right", color: COLORS.muted, fontSize: 14, fontVariant: ["tabular-nums"] },

  // Lenyitható
  collapsible: {
    backgroundColor: COLORS.card,
    borderWidth: 1,
    borderColor: COLORS.cardBorder,
    borderRadius: 22,
    paddingVertical: 8,
    paddingHorizontal: 16,
    marginBottom: 16,
    overflow: "hidden",
  },
  collapsibleHeader: { minHeight: 60, flexDirection: "row", alignItems: "center", gap: 10 },
  collapsibleTitle: { ...TYPE.cardTitle, color: COLORS.text, flexShrink: 1 },
  countBadge: { backgroundColor: COLORS.surface2, borderRadius: 10, paddingHorizontal: 9, paddingVertical: 3 },
  countBadgeText: { color: COLORS.text, fontSize: 13, fontWeight: "800", fontVariant: ["tabular-nums"] },
  collapsibleBody: { paddingBottom: 8 },

  // Chipek
  chips: { flexDirection: "row", flexWrap: "wrap", gap: 8, marginBottom: 8 },
  chip: { minHeight: 36, borderRadius: 18, paddingHorizontal: 14, justifyContent: "center", borderWidth: 1 },
  chipActive: { backgroundColor: COLORS.accent, borderColor: COLORS.accent },
  chipIdle: { backgroundColor: "transparent", borderColor: COLORS.chipBorder },
  chipText: { fontSize: 13, fontWeight: "700" },

  // Cserelista sor
  replRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    paddingVertical: 12,
    paddingHorizontal: 4,
    borderTopWidth: 1,
    borderTopColor: COLORS.cardBorder,
  },
  replPlate: { ...TYPE.rowTitle, color: COLORS.text },
  replPos: { ...TYPE.rowSecondary, color: COLORS.text2, marginTop: 2 },
  replMeta: { ...TYPE.rowTertiary, color: COLORS.muted, marginTop: 3 },
  replTread: { fontWeight: "800", color: COLORS.text },
  urgencyPill: { borderRadius: 8, paddingHorizontal: 8, paddingVertical: 5 },
  urgencyPillText: { fontSize: 11, fontWeight: "800", letterSpacing: 0.4 },

  moreBtn: {
    height: 48,
    borderRadius: 14,
    backgroundColor: COLORS.surface2,
    alignItems: "center",
    justifyContent: "center",
    marginTop: 8,
  },
  moreBtnText: { color: COLORS.text, fontSize: 14, fontWeight: "700" },

  emptyHint: { color: COLORS.muted, fontSize: 13, lineHeight: 18, paddingVertical: 8 },
  listNote: { fontSize: 12, lineHeight: 17, marginTop: 8, borderTopWidth: 1, borderTopColor: COLORS.cardBorder },

  // Sérülési pontok
  damageRow: { paddingVertical: 12 },
  damageTop: { flexDirection: "row", justifyContent: "space-between", alignItems: "center", marginBottom: 8, gap: 12 },
  damageTitle: { ...TYPE.rowTitle, color: COLORS.text, flexShrink: 1 },
  damageCount: { fontSize: 13, fontWeight: "800", color: STATE_COLORS.critical.text },
  barTrack: { height: 6, borderRadius: 3, backgroundColor: COLORS.surface2, overflow: "hidden" },
  barFill: { height: "100%", borderRadius: 3, backgroundColor: STATE_COLORS.critical.main, minWidth: 6 },
});
