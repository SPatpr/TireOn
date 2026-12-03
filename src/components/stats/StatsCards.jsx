// =============================================================
// StatsCards – a Jármű statisztika képernyő kártyái
//
// "Buta" komponensek: minden adat és állapot a VehicleStatsScreen-ből
// jön props-ként, ezek csak rajzolnak és visszaszólnak.
// =============================================================

import { MaterialCommunityIcons } from "@expo/vector-icons";
import { StyleSheet, Text, TouchableOpacity, View } from "react-native";
import { useTranslation } from "react-i18next";
import { formatDate, formatNumber, yearSuffix } from "../../lib/format";
import { hapticSelect } from "../../lib/haptics";
import { BADGE, CARD_SHADOW, SURFACE, TEXT, TOUCH_MIN } from "../../theme/stats";
import { STATUS_TRIAD } from "../../theme/status";
import { SubtitlePlaceholder } from "./StatsSkeleton";
import TireBlueprint from "./TireBlueprint";

const RED = STATUS_TRIAD.critical;
const AMBER = STATUS_TRIAD.warning;
const TABULAR = { fontVariant: ["tabular-nums"] };
const KIND_ICON = { truck: "truck", trailer: "truck-trailer", car: "car" };

// ── Alapok ──────────────────────────────────────────────────

export const Card = ({ children, style }) => <View style={[styles.card, style]}>{children}</View>;

export const CardHeader = ({ title, right, subtitle }) => (
  <View style={{ marginBottom: 12 }}>
    <View style={styles.cardHeaderRow}>
      <Text style={styles.cardTitle}>{title}</Text>
      {!!right && <Text style={styles.cardRight}>{right}</Text>}
    </View>
    {!!subtitle && <Text style={styles.cardSubtitle}>{subtitle}</Text>}
  </View>
);

// Világos szegmens-váltó (Trendek mérőszám)
export const Segmented = ({ options, value, onChange, dotKey }) => (
  <View style={styles.seg}>
    {options.map((o) => {
      const active = o.key === value;
      return (
        <TouchableOpacity
          key={o.key}
          activeOpacity={0.85}
          onPress={() => {
            if (active) return;
            hapticSelect();
            onChange(o.key);
          }}
          style={[styles.segItem, active && styles.segItemOn]}
          accessibilityRole="button"
          accessibilityState={{ selected: active }}
          accessibilityLabel={o.label}
        >
          <MaterialCommunityIcons name={o.icon} size={18} color={active ? TEXT.navy : TEXT.secondary} accessible={false} importantForAccessibility="no" />
          <Text style={[styles.segText, active && { color: TEXT.navy }]}>{o.label}</Text>
          {dotKey === o.key && <View style={styles.segDot} />}
        </TouchableOpacity>
      );
    })}
  </View>
);

// ── Fejléc ──────────────────────────────────────────────────

export const StatsHeader = ({ subtitle, onBack }) => {
  const { t } = useTranslation();
  return (
    <View style={styles.header}>
      <TouchableOpacity
        onPress={onBack}
        style={styles.backBtn}
        accessibilityRole="button"
        accessibilityLabel={t("common.back")}
      >
        <MaterialCommunityIcons name="arrow-left" size={26} color="#fff" accessible={false} importantForAccessibility="no" />
      </TouchableOpacity>
      <View style={{ flex: 1 }}>
        <Text style={styles.headerTitle}>{t("stats.title")}</Text>
        {subtitle ? (
          <Text style={styles.headerSubtitle} numberOfLines={1}>{subtitle}</Text>
        ) : (
          <View style={{ marginTop: 6 }}><SubtitlePlaceholder /></View>
        )}
      </View>
    </View>
  );
};

// ── Összegzés kártya ────────────────────────────────────────

const Badge = ({ tone, icon, children }) => (
  <View style={[styles.badge, { backgroundColor: tone.bg, borderColor: tone.border }]}>
    {!!icon && <MaterialCommunityIcons name={icon} size={14} color={tone.text} accessible={false} importantForAccessibility="no" />}
    <Text style={[styles.badgeText, { color: tone.text }]}>{children}</Text>
  </View>
);

const FieldLabel = ({ children, color, icon }) => (
  <View style={{ flexDirection: "row", alignItems: "center", gap: 4 }}>
    {!!icon && <MaterialCommunityIcons name={icon} size={12} color={color} accessible={false} importantForAccessibility="no" />}
    <Text style={[styles.fieldLabel, color && { color }]}>{children}</Text>
  </View>
);

export const SummaryCard = ({ vehicle, kind, hasOdometer, lastInspection }) => {
  const { t } = useTranslation();
  const title = [vehicle?.brand, vehicle?.model].filter(Boolean).join(" ") || vehicle?.plate_number || "—";
  const li = lastInspection;
  const overdue = !!li?.date && li.overdue;

  return (
    <Card>
      <View style={styles.summaryTop}>
        <View style={styles.kindTile}>
          <MaterialCommunityIcons name={KIND_ICON[kind] ?? "truck"} size={28} color={BADGE.type.text} accessible={false} importantForAccessibility="no" />
        </View>
        <View style={{ flex: 1, gap: 6 }}>
          <Text style={styles.summaryTitle} numberOfLines={2}>{title}</Text>
          <View style={styles.badgeRow}>
            {/* modell nélkül a cím már a rendszám – ne legyen kétszer */}
            {!!vehicle?.plate_number && title !== vehicle.plate_number && <Badge tone={BADGE.plate}>{vehicle.plate_number}</Badge>}
            <Badge tone={BADGE.type} icon={KIND_ICON[kind]}>{t(`stats.type.${kind}`)}</Badge>
            {!!vehicle?.year && (
              <Text style={styles.yearText}>{t("stats.summary.year", { year: yearSuffix(vehicle.year) })}</Text>
            )}
          </View>
        </View>
      </View>

      <View style={styles.summaryGrid}>
        <View style={styles.sub}>
          <FieldLabel>{t("stats.summary.odometer")}</FieldLabel>
          {hasOdometer ? (
            <Text style={[styles.subValue, TABULAR]}>
              {vehicle?.current_km != null ? `${formatNumber(vehicle.current_km)} km` : "—"}
            </Text>
          ) : (
            <>
              <Text style={styles.subValue}>—</Text>
              <Text style={styles.subNote}>{t("stats.summary.trailerNoOdometer")}</Text>
            </>
          )}
        </View>

        <View style={[styles.sub, overdue && styles.subOverdue]}>
          <FieldLabel color={overdue ? RED.solid : undefined} icon={overdue ? "alert" : undefined}>
            {t("stats.summary.lastInspection")}
          </FieldLabel>
          {li?.date ? (
            <>
              <Text style={[styles.subDate, TABULAR]}>{formatDate(li.date)}</Text>
              {overdue ? (
                <>
                  <Text style={styles.overdueText}>{t("stats.summary.daysAgoOverdue", { days: li.days })}</Text>
                  <Text style={styles.subNote}>{t("stats.summary.deadline", { days: li.intervalDays })}</Text>
                </>
              ) : (
                <Text style={styles.subMeta}>{t("stats.summary.daysAgo", { days: li.days })}</Text>
              )}
            </>
          ) : (
            <Text style={[styles.subDate, { color: TEXT.secondary }]}>{t("stats.summary.never")}</Text>
          )}
        </View>
      </View>
    </Card>
  );
};

// ── Abroncsok állapota kártya ───────────────────────────────

const StatusTile = ({ status, count }) => {
  const { t } = useTranslation();
  const tone = STATUS_TRIAD[status];
  return (
    <View style={[styles.tile, { backgroundColor: tone.bg }]}>
      <Text style={[styles.tileNum, TABULAR, { color: tone.solid }]}>{count}</Text>
      <Text style={[styles.tileLabel, { color: tone.solid }]} numberOfLines={1}>{t(`stats.status.${status}`)}</Text>
    </View>
  );
};

const StatusBadge = ({ status, kindLabel }) => {
  const { t } = useTranslation();
  if (!status) return null;
  const tone = STATUS_TRIAD[status];
  return (
    <View style={[styles.statusBadge, { backgroundColor: tone.bg }]}>
      <Text style={[styles.statusBadgeText, { color: tone.solid }]}>{`${t(`stats.status.${status}`)} · ${kindLabel}`}</Text>
    </View>
  );
};

const WorstTire = ({ worst, labels }) => {
  const { t } = useTranslation();
  if (!worst) return null;
  const valueColor = (s) => (s ? STATUS_TRIAD[s].solid : TEXT.muted);
  return (
    <View style={[styles.sub, { marginTop: 12, gap: 10 }]}>
      <FieldLabel>{t("stats.worst.label")}</FieldLabel>
      <View style={styles.cardHeaderRow}>
        <Text style={styles.worstName} numberOfLines={1}>{labels[worst.position] ?? worst.position}</Text>
        <Badge tone={BADGE.plate}>{worst.position}</Badge>
      </View>
      <View style={{ flexDirection: "row", gap: 24 }}>
        <Text style={[styles.worstValue, TABULAR, { color: valueColor(worst.mmStatus) }]}>
          {worst.mm != null ? formatNumber(worst.mm, 1) : "—"}
          <Text style={styles.worstUnit}> mm</Text>
        </Text>
        <Text style={[styles.worstValue, TABULAR, { color: valueColor(worst.barStatus) }]}>
          {worst.bar != null ? formatNumber(worst.bar, 1) : "—"}
          <Text style={styles.worstUnit}> bar</Text>
        </Text>
      </View>
      <View style={styles.badgeRow}>
        <StatusBadge status={worst.mmStatus} kindLabel={t("stats.worst.tread")} />
        <StatusBadge status={worst.barStatus} kindLabel={t("stats.worst.pressure")} />
        {worst.hasDamage && (
          <View style={[styles.statusBadge, { backgroundColor: RED.bg, flexDirection: "row", gap: 4 }]}>
            <MaterialCommunityIcons name="alert-octagon" size={14} color={RED.solid} accessible={false} importantForAccessibility="no" />
            <Text style={[styles.statusBadgeText, { color: RED.solid }]}>{t("stats.worst.damaged")}</Text>
          </View>
        )}
      </View>
    </View>
  );
};

export const StatusCard = ({
  layout, tires, mode, onModeChange, thresholds, selected, onWheelPress, distribution, worst,
}) => {
  const { t } = useTranslation();
  return (
    <Card>
      <CardHeader
        title={t("stats.blueprint.title")}
        right={t("stats.blueprint.positions", { count: layout.wheels.length })}
      />
      <TireBlueprint
        layout={layout}
        tires={tires}
        mode={mode}
        onModeChange={onModeChange}
        thresholds={thresholds}
        selected={selected}
        onWheelPress={onWheelPress}
      />
      <View style={styles.tiles}>
        {["good", "warning", "critical"].map((s) => (
          <StatusTile key={s} status={s} count={distribution[s]} />
        ))}
      </View>
      <WorstTire worst={worst} labels={layout.labels} />
    </Card>
  );
};

// ── Trendek kártya darabjai ─────────────────────────────────

export const RangePicker = ({ value, onChange }) => {
  const { t } = useTranslation();
  return (
    <View style={styles.rangeRow}>
      {["30", "90", "365", "all"].map((r) => {
        const active = r === value;
        return (
          <TouchableOpacity
            key={r}
            activeOpacity={0.85}
            onPress={() => {
              if (active) return;
              hapticSelect();
              onChange(r);
            }}
            style={[styles.rangeBtn, active ? styles.rangeOn : styles.rangeOff]}
            accessibilityRole="button"
            accessibilityState={{ selected: active }}
          >
            <Text style={[styles.rangeText, active && styles.rangeTextOn]}>{t(`stats.range.${r}`)}</Text>
          </TouchableOpacity>
        );
      })}
    </View>
  );
};

export const FilterBar = ({ label, onClear }) => {
  const { t } = useTranslation();
  return (
    <View style={styles.filterBar}>
      <MaterialCommunityIcons name="filter-variant" size={18} color={BADGE.type.text} accessible={false} importantForAccessibility="no" />
      <Text style={styles.filterText} numberOfLines={1}>{t("stats.trends.filtered", { pos: label })}</Text>
      <TouchableOpacity
        onPress={onClear}
        style={styles.filterClear}
        accessibilityRole="button"
        accessibilityLabel={t("stats.trends.clearFilter")}
      >
        <MaterialCommunityIcons name="close" size={16} color={BADGE.type.text} accessible={false} importantForAccessibility="no" />
        <Text style={styles.filterClearText}>{t("stats.trends.clearFilter")}</Text>
      </TouchableOpacity>
    </View>
  );
};

export const PressureBanner = ({ label, onPress }) => {
  const { t } = useTranslation();
  return (
    <TouchableOpacity
      activeOpacity={0.85}
      onPress={onPress}
      style={styles.pressureBanner}
      accessibilityRole="button"
    >
      <MaterialCommunityIcons name="alert" size={18} color={AMBER.solid} accessible={false} importantForAccessibility="no" />
      <Text style={styles.pressureBannerText} numberOfLines={1}>{t("stats.trends.pressureBanner", { pos: label })}</Text>
      <MaterialCommunityIcons name="chevron-right" size={20} color={AMBER.solid} accessible={false} importantForAccessibility="no" />
    </TouchableOpacity>
  );
};

// warnings: buildPressureWarnings() – az első a fő, a többi felsorolva
export const PressureAlert = ({ warnings }) => {
  const { t } = useTranslation();
  if (!warnings?.length) return null;
  const [first, ...rest] = warnings;
  return (
    <View style={styles.pressureAlert}>
      <MaterialCommunityIcons name="alert" size={22} color={AMBER.solid} accessible={false} importantForAccessibility="no" />
      <View style={{ flex: 1, gap: 4 }}>
        <Text style={styles.pressureTitle}>{t("stats.pressureLoss.title", { pos: first.label })}</Text>
        <Text style={styles.pressureBody}>
          {t("stats.pressureLoss.body", {
            n: first.drops,
            from: formatNumber(first.from, 1),
            min: formatNumber(first.min, 1),
          })}
          {rest.length ? ` ${t("stats.pressureLoss.others", { list: rest.map((w) => w.label).join(", ") })}` : ""}
        </Text>
      </View>
    </View>
  );
};

export const ThresholdLegend = ({ crit, good, unit }) => {
  const { t } = useTranslation();
  const fmt = (v) => formatNumber(v, Number.isInteger(v) ? 0 : 1);
  return (
    <View style={styles.legend}>
      <View style={styles.legendItem}>
        <View style={styles.legendDash}>
          {[0, 1, 2].map((i) => <View key={i} style={styles.legendDashSeg} />)}
        </View>
        <Text style={styles.legendText}>{t("stats.trends.legendCritical", { value: fmt(crit), unit })}</Text>
      </View>
      <View style={styles.legendItem}>
        <View style={styles.legendGood} />
        <Text style={styles.legendText}>{t("stats.trends.legendGood", { value: fmt(good), unit })}</Text>
      </View>
    </View>
  );
};

export const QuickButtons = ({ onAll, onNone, onWorst }) => {
  const { t } = useTranslation();
  const items = [
    [t("stats.trends.all"), onAll, 1],
    [t("stats.trends.none"), onNone, 1.2],
    [t("stats.trends.worstOnly"), onWorst, 2],
  ];
  return (
    <View style={styles.quickRow}>
      {items.map(([label, onPress, flex]) => (
        <TouchableOpacity
          key={label}
          activeOpacity={0.85}
          onPress={() => {
            hapticSelect();
            onPress();
          }}
          style={[styles.quickBtn, { flex }]}
          accessibilityRole="button"
        >
          <Text style={styles.quickText} numberOfLines={1}>{label}</Text>
        </TouchableOpacity>
      ))}
    </View>
  );
};

// ── Üres és hiba-állapot ────────────────────────────────────

// noWheels (FIX-15): kerék nélküli járműnél nincs mit mérni – a gomb a
// Kerekek kezelése képernyőre visz (onManageWheels), sofőrnél nincs gomb
export const EmptyStateCard = ({ layout, onNewInspection, noWheels = false, onManageWheels }) => {
  const { t } = useTranslation();
  const onPress = noWheels ? onManageWheels : onNewInspection;
  return (
    <Card style={{ gap: 14 }}>
      <TireBlueprint layout={layout} stub thresholds={{ mm: [0, 0, 0], bar: [0, 0, 0] }} />
      <View style={{ alignItems: "center", gap: 8 }}>
        <View style={styles.emptyIcon}>
          <MaterialCommunityIcons name="clipboard-plus-outline" size={28} color={BADGE.type.text} accessible={false} importantForAccessibility="no" />
        </View>
        <Text style={styles.emptyTitle}>{t(noWheels ? "stats.empty.noWheelsTitle" : "stats.empty.title")}</Text>
        <Text style={styles.emptyBody}>
          {t(noWheels ? (onManageWheels ? "stats.empty.noWheelsBody" : "stats.empty.noWheelsDriver") : "stats.empty.body")}
        </Text>
      </View>
      {!!onPress && (
        <TouchableOpacity
          activeOpacity={0.85}
          onPress={onPress}
          style={[styles.primaryBtn, { height: 52 }]}
          accessibilityRole="button"
        >
          <MaterialCommunityIcons name={noWheels ? "tire" : "clipboard-check"} size={20} color="#fff" accessible={false} importantForAccessibility="no" />
          <Text style={[styles.primaryText, { fontSize: 16 }]}>{t(noWheels ? "stats.empty.noWheelsCta" : "stats.empty.cta")}</Text>
        </TouchableOpacity>
      )}
    </Card>
  );
};

export const ErrorCard = ({ onRetry }) => {
  const { t } = useTranslation();
  return (
    <Card style={{ alignItems: "center", gap: 12, paddingVertical: 24 }}>
      <MaterialCommunityIcons name="cloud-off-outline" size={36} color={TEXT.muted} accessible={false} importantForAccessibility="no" />
      <Text style={styles.emptyTitle}>{t("stats.loadError")}</Text>
      <TouchableOpacity
        activeOpacity={0.85}
        onPress={onRetry}
        style={[styles.primaryBtn, { alignSelf: "stretch" }]}
        accessibilityRole="button"
      >
        <MaterialCommunityIcons name="refresh" size={20} color="#fff" accessible={false} importantForAccessibility="no" />
        <Text style={styles.primaryText}>{t("stats.retry")}</Text>
      </TouchableOpacity>
    </Card>
  );
};

const styles = StyleSheet.create({
  card: {
    backgroundColor: SURFACE.card,
    borderRadius: 20,
    padding: 16,
    marginBottom: 16,
    ...CARD_SHADOW,
  },
  cardHeaderRow: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 8 },
  cardTitle: { fontSize: 17, fontWeight: "700", color: TEXT.navy, flexShrink: 1 },
  cardRight: { fontSize: 13, color: TEXT.secondary },
  cardSubtitle: { fontSize: 13, color: TEXT.secondary, marginTop: 2 },

  header: { flexDirection: "row", alignItems: "center", gap: 8, paddingHorizontal: 8, paddingVertical: 8 },
  backBtn: { width: TOUCH_MIN, height: TOUCH_MIN, alignItems: "center", justifyContent: "center" },
  headerTitle: { fontSize: 24, fontWeight: "700", color: "#fff" },
  headerSubtitle: {
    fontSize: 11, fontWeight: "600", letterSpacing: 1.5, textTransform: "uppercase",
    color: TEXT.onDarkSecondary, marginTop: 2,
  },

  summaryTop: { flexDirection: "row", alignItems: "center", gap: 12 },
  kindTile: {
    width: 52, height: 52, borderRadius: 14, backgroundColor: BADGE.type.bg,
    alignItems: "center", justifyContent: "center",
  },
  summaryTitle: { fontSize: 20, fontWeight: "700", color: TEXT.primary },
  badgeRow: { flexDirection: "row", flexWrap: "wrap", alignItems: "center", gap: 6 },
  badge: {
    flexDirection: "row", alignItems: "center", gap: 4, borderWidth: 1, borderRadius: 8,
    paddingVertical: 2, paddingHorizontal: 8,
  },
  badgeText: { fontSize: 13, fontWeight: "700" },
  yearText: { fontSize: 13, color: TEXT.secondary },
  summaryGrid: { flexDirection: "row", gap: 10, marginTop: 14 },
  sub: {
    flex: 1, backgroundColor: SURFACE.sub, borderWidth: 1, borderColor: SURFACE.subBorder,
    borderRadius: 14, padding: 12, gap: 4,
  },
  subOverdue: { backgroundColor: RED.bg, borderColor: "rgba(220,38,38,0.35)" },
  fieldLabel: { fontSize: 11, fontWeight: "700", letterSpacing: 1, textTransform: "uppercase", color: TEXT.muted },
  subValue: { fontSize: 18, fontWeight: "700", color: TEXT.primary },
  subDate: { fontSize: 16, fontWeight: "700", color: TEXT.primary },
  subMeta: { fontSize: 13, color: TEXT.secondary },
  subNote: { fontSize: 12, color: TEXT.secondary },
  overdueText: { fontSize: 13, fontWeight: "700", color: RED.solid },

  tiles: { flexDirection: "row", gap: 8, marginTop: 12 },
  tile: { flex: 1, borderRadius: 14, padding: 12, gap: 2 },
  tileNum: { fontSize: 28, fontWeight: "800" },
  tileLabel: { fontSize: 12, fontWeight: "600" },
  worstName: { fontSize: 17, fontWeight: "700", color: TEXT.primary, flexShrink: 1 },
  worstValue: { fontSize: 24, fontWeight: "800" },
  worstUnit: { fontSize: 14, fontWeight: "600" },
  statusBadge: { borderRadius: 8, paddingVertical: 3, paddingHorizontal: 8, alignItems: "center" },
  statusBadgeText: { fontSize: 13, fontWeight: "700" },

  seg: { flexDirection: "row", backgroundColor: SURFACE.faint, borderRadius: 15, padding: 4, gap: 4 },
  segItem: {
    flex: 1, height: 40, borderRadius: 12, flexDirection: "row", alignItems: "center",
    justifyContent: "center", gap: 6,
  },
  segItemOn: {
    backgroundColor: "#fff", shadowColor: "#000", shadowOffset: { width: 0, height: 1 },
    shadowOpacity: 0.12, shadowRadius: 3, elevation: 2,
  },
  segText: { fontSize: 14, fontWeight: "700", color: TEXT.secondary },
  segDot: { width: 8, height: 8, borderRadius: 4, backgroundColor: AMBER.solid },

  rangeRow: { flexDirection: "row", gap: 6 },
  rangeBtn: { flex: 1, height: TOUCH_MIN, borderRadius: 12, alignItems: "center", justifyContent: "center" },
  rangeOn: { backgroundColor: TEXT.navy },
  rangeOff: { backgroundColor: SURFACE.sub, borderWidth: 1, borderColor: SURFACE.subBorder },
  rangeText: { fontSize: 13, fontWeight: "600", color: TEXT.mid },
  rangeTextOn: { color: "#fff", fontWeight: "700" },

  filterBar: {
    flexDirection: "row", alignItems: "center", gap: 8, minHeight: TOUCH_MIN, paddingLeft: 12,
    backgroundColor: BADGE.type.bg, borderWidth: 1, borderColor: BADGE.type.border, borderRadius: 12,
  },
  filterText: { flex: 1, fontSize: 13, fontWeight: "600", color: BADGE.type.text },
  filterClear: {
    flexDirection: "row", alignItems: "center", gap: 4, minHeight: TOUCH_MIN, paddingHorizontal: 12,
  },
  filterClearText: { fontSize: 13, fontWeight: "600", color: BADGE.type.text },

  pressureBanner: {
    flexDirection: "row", alignItems: "center", gap: 8, minHeight: TOUCH_MIN, paddingHorizontal: 12,
    backgroundColor: AMBER.bg, borderRadius: 12,
  },
  pressureBannerText: { flex: 1, fontSize: 13, fontWeight: "600", color: AMBER.solid },
  pressureAlert: {
    flexDirection: "row", gap: 10, padding: 12, borderRadius: 14, backgroundColor: AMBER.bg,
    borderWidth: 1, borderColor: "rgba(180,83,9,0.25)",
  },
  pressureTitle: { fontSize: 14, fontWeight: "700", color: TEXT.primary },
  pressureBody: { fontSize: 13, color: TEXT.mid, lineHeight: 18 },

  legend: { flexDirection: "row", flexWrap: "wrap", gap: 16 },
  legendItem: { flexDirection: "row", alignItems: "center", gap: 6 },
  legendDash: { width: 16, flexDirection: "row", justifyContent: "space-between" },
  legendDashSeg: { width: 4, height: 1.5, backgroundColor: RED.solid },
  legendGood: { width: 12, height: 8, borderRadius: 2, backgroundColor: STATUS_TRIAD.good.bg },
  legendText: { fontSize: 11, color: TEXT.secondary },

  quickRow: { flexDirection: "row", gap: 6 },
  quickBtn: {
    height: TOUCH_MIN, borderRadius: 12, backgroundColor: SURFACE.faint,
    alignItems: "center", justifyContent: "center", paddingHorizontal: 6,
  },
  quickText: { fontSize: 13, fontWeight: "600", color: TEXT.navy },

  emptyIcon: {
    width: 56, height: 56, borderRadius: 28, backgroundColor: BADGE.type.bg,
    alignItems: "center", justifyContent: "center",
  },
  emptyTitle: { fontSize: 18, fontWeight: "700", color: TEXT.navy, textAlign: "center" },
  emptyBody: { fontSize: 14, color: TEXT.secondary, textAlign: "center", lineHeight: 20 },
  primaryBtn: {
    height: 48, borderRadius: 15, backgroundColor: TEXT.navy, flexDirection: "row",
    alignItems: "center", justifyContent: "center", gap: 8,
  },
  primaryText: { fontSize: 15, fontWeight: "700", color: "#fff" },
});
