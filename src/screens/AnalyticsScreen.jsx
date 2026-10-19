// =============================================================
// AnalyticsScreen – Flotta Statisztika / Elemzés (prémium dark UI)
//
// Ez a képernyő SAJÁT, egyedi színpalettát használ (nem a globális
// Master/Employees témát) – szándékosan moody, "adattudós" hangulatú
// analitikai felület, a specifikáció szerint:
//   • Háttér: mély tengerészkék (#0a2342)
//   • Kártyák: analóg sötét árnyalatok (#0a3f42 / #0d0a42), 12px radius
//   • Triádikus kiemelő színek: bronz (warning), burgundi (critical),
//     olívazöld (good) – ÖSSZHANGBAN az app már bevezetett bright
//     státusz-triádjával (#ffb648 / #ff5169 / #36e2c6, blueprintCore.jsx),
//     hogy az ikonok/számok navy háttéren is jól olvashatók maradjanak.
//     A kérésben megadott sötét hexek a kártyák/jelvények/donut-szegmensek
//     TÖLTŐSZÍNEként szolgálnak, a bright párjuk az ikon/szöveg előtérszín.
//
// ADATFORRÁS: a get_fleet_analytics() RPC (analyticsAPI.getFleetAnalytics)
// szolgáltatja a valós, company_id-re szűrt adatokat (kopás-predikció az
// inspections idősorból). Amíg tölt / hiba esetén a lenti mockData a
// fallback, hogy a UI sose legyen üres; a "DEMO" jelvény csak ilyenkor látszik.
// =============================================================

import { MaterialCommunityIcons } from "@expo/vector-icons";
import { useFocusEffect } from "@react-navigation/native";
import { useCallback, useRef, useState } from "react";
import {
  ActivityIndicator,
  Animated,
  LayoutAnimation,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
  TouchableOpacity,
  useWindowDimensions,
  View,
} from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import Svg, { Circle, G } from "react-native-svg";
import { getFleetAnalytics } from "../api/analyticsAPI";
import { log } from "../lib/logger";

// (Korábban itt a UIManager.setLayoutAnimationEnabledExperimental(true)
// hívás engedélyezte a LayoutAnimation-t Androidon. Az SDK 55 óta kötelező
// új architektúrában ez alapból működik, a hívás pedig már csak egy üres
// függvény, ami figyelmeztetést ír ki – ezért kivettük.)

// ─────────────────────────────────────────────────────────────
// SZÍNPALETTA
// ─────────────────────────────────────────────────────────────
const BG = "#0a2342";
const CARD_TEAL = "#0a3f42";
const CARD_INDIGO = "#0d0a42";

const BRONZE = "#42290a";
const BURGUNDY = "#420a23";
const OLIVE = "#23420a";

// Bright előtér-párok (ikon/szöveg) – az app már bevezetett tire-status
// triádja, hogy a sötét jelvényeken belül is jól olvashatók maradjanak.
const BRONZE_BRIGHT = "#ffb648"; // warning
const BURGUNDY_BRIGHT = "#ff5169"; // critical
const OLIVE_BRIGHT = "#36e2c6"; // good

const TEXT_OFFWHITE = "#f8f9fa";
const TEXT_WHITE = "#ffffff";
const TEXT_MUTED = "rgba(248,249,250,0.55)";
const ACCENT_CYAN = "#39e6ff"; // app-wide semleges interaktív akcent

// ─────────────────────────────────────────────────────────────
// MOCK ADATOK – fejlesztési fázis, valós DB-kötés előtt
// TODO: cserélni egy getFleetAnalytics()-szerű Supabase lekérdezésre,
// amikor a képernyő valós adatokat kap (ld. getManagerDashboard mintát).
// ─────────────────────────────────────────────────────────────
const mockData = {
  fleetHealthScore: 88, // %
  totalTires: 166,
  statusBreakdown: [
    { key: "good", label: "Megfelelő", count: 142, dark: OLIVE, bright: OLIVE_BRIGHT, icon: "check-circle" },
    { key: "warning", label: "Korrigálandó", count: 21, dark: BRONZE, bright: BRONZE_BRIGHT, icon: "alert" },
    { key: "critical", label: "Kritikus", count: 3, dark: BURGUNDY, bright: BURGUNDY_BRIGHT, icon: "alert-octagon" },
  ],
  urgentAlerts: [
    { id: "a1", title: "Alacsony nyomás", plate: "ABC-123" },
    { id: "a2", title: "Kritikus profilmélység", plate: "XYZ-789" },
    { id: "a3", title: "Sérült abroncs", plate: "DEF-456" },
  ],
  upcomingReplacements: [
    { id: "r1", plate: "ABC-123", position: "Bal első", treadMm: 2.8, dueInKm: 420, urgency: "critical" },
    { id: "r2", plate: "XYZ-789", position: "Jobb hátsó (külső)", treadMm: 4.1, dueInKm: 1150, urgency: "warning" },
    { id: "r3", plate: "DEF-456", position: "Bal hátsó (belső)", treadMm: 5.6, dueInKm: 2400, urgency: "warning" },
    { id: "r4", plate: "GHI-321", position: "Jobb első", treadMm: 7.2, dueInKm: 4800, urgency: "good" },
  ],
  frequentDamageSpots: [
    { id: "d1", position: "Jobb hátsó (belső)", count: 7 },
    { id: "d2", position: "Bal első", count: 5 },
    { id: "d3", position: "Jobb első", count: 3 },
    { id: "d4", position: "Bal hátsó (külső)", count: 2 },
  ],
};

const URGENCY_META = {
  critical: { label: "Sürgős", dark: BURGUNDY, bright: BURGUNDY_BRIGHT, icon: "alert-octagon-outline" },
  warning: { label: "Hamarosan", dark: BRONZE, bright: BRONZE_BRIGHT, icon: "clock-alert-outline" },
  good: { label: "Tervezhető", dark: OLIVE, bright: OLIVE_BRIGHT, icon: "calendar-check-outline" },
};

const healthTone = (score) => {
  if (score >= 80) return { dark: OLIVE, bright: OLIVE_BRIGHT, label: "Stabil flotta" };
  if (score >= 55) return { dark: BRONZE, bright: BRONZE_BRIGHT, label: "Figyelmet igényel" };
  return { dark: BURGUNDY, bright: BURGUNDY_BRIGHT, label: "Kritikus állapot" };
};

// ─────────────────────────────────────────────────────────────
// Körkörös egészség-pontszám (SVG progress ring)
// ─────────────────────────────────────────────────────────────
const HealthRing = ({ score, size = 132, strokeWidth = 13 }) => {
  const r = (size - strokeWidth) / 2;
  const cx = size / 2;
  const cy = size / 2;
  const circumference = 2 * Math.PI * r;
  const clamped = Math.max(0, Math.min(100, score));
  const dashoffset = circumference * (1 - clamped / 100);
  const tone = healthTone(clamped);

  return (
    <View style={{ width: size, height: size }}>
      <Svg width={size} height={size}>
        <G originX={cx} originY={cy} rotation={-90}>
          <Circle
            cx={cx}
            cy={cy}
            r={r}
            stroke="rgba(255,255,255,0.08)"
            strokeWidth={strokeWidth}
            fill="none"
          />
          <Circle
            cx={cx}
            cy={cy}
            r={r}
            stroke={tone.bright}
            strokeWidth={strokeWidth}
            strokeDasharray={`${circumference} ${circumference}`}
            strokeDashoffset={dashoffset}
            strokeLinecap="round"
            fill="none"
          />
        </G>
      </Svg>
      <View style={styles.ringCenter} pointerEvents="none">
        <Text style={[styles.ringPercent, { color: tone.bright }]}>{clamped}%</Text>
        <Text style={styles.ringLabel}>egészség</Text>
      </View>
    </View>
  );
};

// ─────────────────────────────────────────────────────────────
// Állapot-donut (state breakdown) – SVG multi-szegmens gyűrű
// ─────────────────────────────────────────────────────────────
const StatusDonut = ({ segments, total, size = 176, strokeWidth = 24 }) => {
  const r = (size - strokeWidth) / 2;
  const cx = size / 2;
  const cy = size / 2;
  const circumference = 2 * Math.PI * r;
  const safeTotal = Math.max(1, total);
  const GAP = 3; // vékony légrés a szegmensek között (dataviz spec: surface gap)

  let cumulative = 0;
  const arcs = segments.map((s) => {
    const pct = s.count / safeTotal;
    const visible = Math.max(0, pct * circumference - GAP);
    const gap = circumference - visible;
    const offset = -cumulative * circumference;
    cumulative += pct;
    return { ...s, visible, gap, offset, pct };
  });

  return (
    <View style={{ alignItems: "center" }}>
      <View style={{ width: size, height: size }}>
        <Svg width={size} height={size}>
          <G originX={cx} originY={cy} rotation={-90}>
            {arcs.map((a) => (
              <Circle
                key={a.key}
                cx={cx}
                cy={cy}
                r={r}
                stroke={a.dark}
                strokeWidth={strokeWidth}
                strokeDasharray={`${a.visible} ${a.gap}`}
                strokeDashoffset={a.offset}
                strokeLinecap="butt"
                fill="none"
              />
            ))}
          </G>
        </Svg>
        <View style={styles.ringCenter} pointerEvents="none">
          <Text style={styles.donutTotal}>{total}</Text>
          <Text style={styles.ringLabel}>kerék</Text>
        </View>
      </View>

      {/* Legend – MINDIG ikon + felirat + szám (soha nem csak szín) */}
      <View style={styles.legendRow}>
        {arcs.map((a) => (
          <View key={a.key} style={styles.legendItem}>
            <View style={[styles.legendDot, { backgroundColor: a.dark, borderColor: a.bright }]}>
              <MaterialCommunityIcons name={a.icon} size={11} color={a.bright} />
            </View>
            <Text style={styles.legendLabel}>{a.label}</Text>
            <Text style={[styles.legendValue, { color: a.bright }]}>
              {a.count} <Text style={styles.legendPct}>· {Math.round(a.pct * 100)}%</Text>
            </Text>
          </View>
        ))}
      </View>
    </View>
  );
};

// ─────────────────────────────────────────────────────────────
// Accordion szekció (lenyíló lista)
// ─────────────────────────────────────────────────────────────
const AccordionSection = ({ title, icon, count, children, defaultOpen = false }) => {
  const [open, setOpen] = useState(defaultOpen);
  const rotateAnim = useRef(new Animated.Value(defaultOpen ? 1 : 0)).current;

  const toggle = () => {
    LayoutAnimation.configureNext(LayoutAnimation.Presets.easeInEaseOut);
    Animated.timing(rotateAnim, {
      toValue: open ? 0 : 1,
      duration: 220,
      useNativeDriver: true,
    }).start();
    setOpen((o) => !o);
  };

  const rotate = rotateAnim.interpolate({ inputRange: [0, 1], outputRange: ["0deg", "180deg"] });

  return (
    <View style={styles.accordionCard}>
      <TouchableOpacity style={styles.accordionHeader} onPress={toggle} activeOpacity={0.75}>
        <View style={styles.accordionIconBox}>
          <MaterialCommunityIcons name={icon} size={19} color={TEXT_OFFWHITE} />
        </View>
        <Text style={styles.accordionTitle} numberOfLines={1}>{title}</Text>
        {count != null && (
          <View style={styles.accordionCountPill}>
            <Text style={styles.accordionCountText}>{count}</Text>
          </View>
        )}
        <Animated.View style={{ transform: [{ rotate }] }}>
          <MaterialCommunityIcons name="chevron-down" size={22} color={TEXT_MUTED} />
        </Animated.View>
      </TouchableOpacity>

      {open && <View style={styles.accordionBody}>{children}</View>}
    </View>
  );
};

// ─────────────────────────────────────────────────────────────
// FŐ KÉPERNYŐ
// ─────────────────────────────────────────────────────────────
const AnalyticsScreen = ({ navigation }) => {
  const { width: windowWidth } = useWindowDimensions();
  const PAGE_PADDING = 20;
  const pageWidth = windowWidth - PAGE_PADDING * 2;
  const [activePage, setActivePage] = useState(0);

  const onPagerScrollEnd = (e) => {
    const page = Math.round(e.nativeEvent.contentOffset.x / pageWidth);
    setActivePage(page);
  };

  // Valós adat (get_fleet_analytics RPC); amíg tölt / hiba esetén a mockData
  // marad, hogy a UI sose legyen üres. isLive → a "DEMO" jelvényt elrejti.
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);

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
  const maxDamageCount = Math.max(1, ...d.frequentDamageSpots.map((x) => x.count), 1);

  return (
    <SafeAreaView style={styles.container} edges={["top"]}>
      {/* FEJLÉC */}
      <View style={styles.header}>
        <TouchableOpacity onPress={() => navigation?.goBack()} style={styles.backBtn} hitSlop={10}>
          <MaterialCommunityIcons name="chevron-left" size={30} color={TEXT_WHITE} />
        </TouchableOpacity>
        <View style={styles.headerText}>
          <View style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
            <Text style={styles.headerTitle}>Statisztika</Text>
            {loading ? (
              <ActivityIndicator size="small" color={ACCENT_CYAN} />
            ) : !isLive ? (
              <View style={styles.mockPill}>
                <Text style={styles.mockPillText}>DEMO</Text>
              </View>
            ) : null}
          </View>
          <Text style={styles.headerSubtitle}>Flotta-elemzés és riasztások</Text>
        </View>
        <MaterialCommunityIcons name="chart-donut" size={22} color={ACCENT_CYAN} />
      </View>

      <ScrollView
        contentContainerStyle={styles.scroll}
        showsVerticalScrollIndicator={false}
        refreshControl={
          <RefreshControl refreshing={refreshing} onRefresh={() => load(true)} tintColor="#fff" />
        }
      >
        {/* ── SWIPEABLE FEJLÉC: egészség-pontszám + sürgősségi riasztások ── */}
        <ScrollView
          horizontal
          pagingEnabled
          decelerationRate="fast"
          snapToInterval={pageWidth}
          showsHorizontalScrollIndicator={false}
          onMomentumScrollEnd={onPagerScrollEnd}
          style={{ marginHorizontal: -PAGE_PADDING }}
          contentContainerStyle={{ paddingHorizontal: PAGE_PADDING }}
        >
          {/* 1. lap – Flotta Egészségügyi Pontszám */}
          <View style={[styles.pagerCard, { width: pageWidth, backgroundColor: CARD_TEAL }]}>
            <Text style={styles.pagerCardTitle}>Flotta Egészségügyi Pontszám</Text>
            <View style={styles.pagerCardBody}>
              <HealthRing score={d.fleetHealthScore} />
              <View style={{ flex: 1, marginLeft: 18 }}>
                <Text style={styles.pagerCardHint}>{healthTone(d.fleetHealthScore).label}</Text>
                <Text style={styles.pagerCardSub}>
                  A pontszám a nyomás, a profilmélység és a sérülésjelentések összesítéséből számol.
                </Text>
              </View>
            </View>
          </View>

          {/* 2. lap – Sürgősségi riasztások */}
          <View style={[styles.pagerCard, { width: pageWidth, backgroundColor: CARD_INDIGO }]}>
            <Text style={styles.pagerCardTitle}>Sürgősségi riasztások</Text>
            <View style={styles.alertHero}>
              <View style={[styles.alertHeroBadge, { backgroundColor: BURGUNDY, borderColor: BURGUNDY_BRIGHT }]}>
                <MaterialCommunityIcons name="alert-octagon" size={26} color={BURGUNDY_BRIGHT} />
              </View>
              <View>
                <Text style={[styles.alertHeroNumber, { color: BURGUNDY_BRIGHT }]}>
                  {d.urgentAlerts.length}
                </Text>
                <Text style={styles.pagerCardHint}>azonnali beavatkozást igényel</Text>
              </View>
            </View>
            {d.urgentAlerts.slice(0, 2).map((a) => (
              <Text key={a.id} style={styles.alertHeroItem} numberOfLines={1}>
                • {a.title} <Text style={{ color: TEXT_MUTED }}>({a.plate})</Text>
              </Text>
            ))}
          </View>
        </ScrollView>

        {/* Lapozó-pontok */}
        <View style={styles.dotsRow}>
          {[0, 1].map((i) => (
            <View key={i} style={[styles.dot, activePage === i && styles.dotActive]} />
          ))}
        </View>

        {/* ── ÁLLAPOT-MEGOSZLÁS DONUT ── */}
        <View style={[styles.card, { backgroundColor: CARD_TEAL, alignItems: "center" }]}>
          <Text style={styles.cardTitle}>Kerekek állapot szerint</Text>
          <StatusDonut segments={d.statusBreakdown} total={d.totalTires} />
        </View>

        {/* ── ACCORDION: Közeledő abroncscserék ── */}
        <AccordionSection
          title="Közeledő abroncscserék"
          icon="tire"
          count={d.upcomingReplacements.length}
          defaultOpen
        >
          {d.upcomingReplacements.length === 0 ? (
            <Text style={styles.emptyHint}>
              Nincs elég ellenőrzési adat a predikcióhoz (kerekenként legalább 2 mérés kell).
            </Text>
          ) : (
            d.upcomingReplacements.map((item, i) => {
              const meta = URGENCY_META[item.urgency] ?? URGENCY_META.good;
              // Esedékesség szövege: valós adatnál nap/dátum, mocknál km
              const dueText =
                item.dueInKm != null
                  ? `~${item.dueInKm.toLocaleString("hu-HU")} km múlva`
                  : item.daysLeft != null
                  ? `~${item.daysLeft} nap múlva${item.dueDate ? ` (${item.dueDate})` : ""}`
                  : "becslés folyamatban";
              return (
                <View key={item.id} style={[styles.rowItem, i > 0 && styles.rowDivider]}>
                  <View style={[styles.rowIconBox, { backgroundColor: meta.dark, borderColor: meta.bright }]}>
                    <MaterialCommunityIcons name={meta.icon} size={17} color={meta.bright} />
                  </View>
                  <View style={{ flex: 1 }}>
                    <Text style={styles.rowTitle}>
                      {item.plate} <Text style={styles.rowTitleMuted}>· {item.position}</Text>
                    </Text>
                    <Text style={styles.rowSub}>
                      {item.treadMm != null ? `${item.treadMm} mm profil · ` : ""}{dueText} esedékes
                    </Text>
                  </View>
                  <Text style={[styles.rowBadgeText, { color: meta.bright }]}>{meta.label}</Text>
                </View>
              );
            })
          )}
        </AccordionSection>

        {/* ── ACCORDION: Leggyakoribb sérülési pontok ── */}
        <AccordionSection
          title="Leggyakoribb sérülési pontok"
          icon="chart-bar"
          count={d.frequentDamageSpots.length}
        >
          {d.frequentDamageSpots.length === 0 ? (
            <Text style={styles.emptyHint}>Még nincs rögzített sérülési esemény.</Text>
          ) : (
            d.frequentDamageSpots.map((item, i) => (
              <View key={item.id} style={[styles.damageRow, i > 0 && styles.rowDivider]}>
                <View style={styles.damageTop}>
                  <Text style={styles.rowTitle}>{item.position}</Text>
                  <Text style={[styles.rowBadgeText, { color: BURGUNDY_BRIGHT }]}>{item.count} eset</Text>
                </View>
                <View style={styles.barTrack}>
                  <View
                    style={[
                      styles.barFill,
                      { width: `${Math.round((item.count / maxDamageCount) * 100)}%` },
                    ]}
                  />
                </View>
              </View>
            ))
          )}
        </AccordionSection>

        <View style={{ height: 24 }} />
      </ScrollView>
    </SafeAreaView>
  );
};

export default AnalyticsScreen;

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: BG },

  header: {
    flexDirection: "row",
    alignItems: "center",
    paddingHorizontal: 16,
    paddingTop: 12,
    paddingBottom: 14,
    borderBottomWidth: 1,
    borderBottomColor: "rgba(255,255,255,0.05)",
  },
  backBtn: { marginRight: 8 },
  headerText: { flex: 1 },
  headerTitle: { color: TEXT_WHITE, fontSize: 24, fontWeight: "700", letterSpacing: 0.5 },
  headerSubtitle: {
    color: TEXT_MUTED,
    fontSize: 11,
    textTransform: "uppercase",
    letterSpacing: 1.5,
    marginTop: 3,
  },
  mockPill: {
    backgroundColor: "rgba(57,230,255,0.14)",
    borderWidth: 1,
    borderColor: "rgba(57,230,255,0.4)",
    borderRadius: 8,
    paddingHorizontal: 7,
    paddingVertical: 2,
  },
  mockPillText: { color: ACCENT_CYAN, fontSize: 9.5, fontWeight: "800", letterSpacing: 0.8 },

  scroll: { padding: 20, paddingBottom: 12 },

  // Pager kártyák (swipeable header)
  pagerCard: { borderRadius: 12, padding: 18, marginRight: 0 },
  pagerCardTitle: { color: TEXT_OFFWHITE, fontSize: 14, fontWeight: "800", marginBottom: 14, letterSpacing: 0.2 },
  pagerCardBody: { flexDirection: "row", alignItems: "center" },
  pagerCardHint: { color: TEXT_OFFWHITE, fontSize: 15, fontWeight: "700", marginBottom: 6 },
  pagerCardSub: { color: TEXT_MUTED, fontSize: 12.5, lineHeight: 17 },

  alertHero: { flexDirection: "row", alignItems: "center", gap: 14, marginBottom: 14 },
  alertHeroBadge: {
    width: 54, height: 54, borderRadius: 16,
    alignItems: "center", justifyContent: "center", borderWidth: 1.5,
  },
  alertHeroNumber: { fontSize: 32, fontWeight: "800", fontVariant: ["tabular-nums"], lineHeight: 34 },
  alertHeroItem: { color: TEXT_OFFWHITE, fontSize: 13, marginTop: 4, fontWeight: "600" },

  dotsRow: { flexDirection: "row", justifyContent: "center", gap: 6, marginTop: 12, marginBottom: 18 },
  dot: { width: 6, height: 6, borderRadius: 3, backgroundColor: "rgba(255,255,255,0.18)" },
  dotActive: { backgroundColor: ACCENT_CYAN, width: 18 },

  // Donut kártya
  card: { borderRadius: 12, padding: 18, marginBottom: 16 },
  cardTitle: { color: TEXT_OFFWHITE, fontSize: 16, fontWeight: "800", marginBottom: 14, alignSelf: "flex-start" },

  ringCenter: {
    position: "absolute",
    top: 0, left: 0, right: 0, bottom: 0,
    alignItems: "center",
    justifyContent: "center",
  },
  ringPercent: { fontSize: 27, fontWeight: "800", fontVariant: ["tabular-nums"] },
  ringLabel: { color: TEXT_MUTED, fontSize: 10.5, textTransform: "uppercase", letterSpacing: 1, marginTop: 1 },
  donutTotal: { color: TEXT_WHITE, fontSize: 26, fontWeight: "800", fontVariant: ["tabular-nums"] },

  legendRow: { width: "100%", marginTop: 16, gap: 10 },
  legendItem: { flexDirection: "row", alignItems: "center", gap: 10 },
  legendDot: {
    width: 22, height: 22, borderRadius: 7, borderWidth: 1.5,
    alignItems: "center", justifyContent: "center",
  },
  legendLabel: { flex: 1, color: TEXT_OFFWHITE, fontSize: 13.5, fontWeight: "600" },
  legendValue: { fontSize: 13.5, fontWeight: "800", fontVariant: ["tabular-nums"] },
  legendPct: { color: TEXT_MUTED, fontWeight: "600" },

  // Accordion
  accordionCard: { backgroundColor: CARD_TEAL, borderRadius: 12, marginBottom: 14, overflow: "hidden" },
  accordionHeader: { flexDirection: "row", alignItems: "center", gap: 12, padding: 16 },
  accordionIconBox: {
    width: 38, height: 38, borderRadius: 11,
    backgroundColor: "rgba(255,255,255,0.06)",
    alignItems: "center", justifyContent: "center",
  },
  accordionTitle: { flex: 1, color: TEXT_OFFWHITE, fontSize: 15, fontWeight: "800", letterSpacing: 0.2 },
  accordionCountPill: {
    backgroundColor: "rgba(255,255,255,0.08)",
    borderRadius: 10, paddingHorizontal: 9, paddingVertical: 3,
  },
  accordionCountText: { color: TEXT_OFFWHITE, fontSize: 11.5, fontWeight: "800" },
  accordionBody: { paddingHorizontal: 16, paddingBottom: 14 },

  // Sorok (accordion tartalom)
  rowItem: { flexDirection: "row", alignItems: "center", gap: 12, paddingVertical: 11 },
  rowDivider: { borderTopWidth: 1, borderTopColor: "rgba(255,255,255,0.06)" },
  rowIconBox: {
    width: 34, height: 34, borderRadius: 10, borderWidth: 1.5,
    alignItems: "center", justifyContent: "center",
  },
  rowTitle: { color: TEXT_OFFWHITE, fontSize: 14, fontWeight: "700" },
  rowTitleMuted: { color: TEXT_MUTED, fontWeight: "500" },
  rowSub: { color: TEXT_MUTED, fontSize: 11.5, marginTop: 2 },
  rowBadgeText: { fontSize: 11.5, fontWeight: "800" },

  emptyHint: { color: TEXT_MUTED, fontSize: 13, lineHeight: 18, paddingVertical: 8 },
  damageRow: { paddingVertical: 11 },
  damageTop: { flexDirection: "row", justifyContent: "space-between", alignItems: "center", marginBottom: 7 },
  barTrack: {
    height: 6, borderRadius: 3, backgroundColor: "rgba(255,255,255,0.08)", overflow: "hidden",
  },
  barFill: { height: "100%", borderRadius: 3, backgroundColor: BURGUNDY_BRIGHT, minWidth: 6 },
});
