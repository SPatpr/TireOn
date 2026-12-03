// =============================================================
// VehicleStatsScreen – Jármű statisztika (egy jármű összes abroncsa)
//
// Belépés: EditVehicleModal "Statisztika" gomb (TruckScreen), a
// TiresScreen fejléc-ikonja és a DriverHome (sofőr, A5).
// Route: "VehicleStats", params: { vehicleId }
//
// Jogosultság: a szerver dönt (get_vehicle_stats → can_view_vehicle_stats).
// Jogosultság nélkül (pl. deep link) toast + vissza, adat nem jelenik meg.
//
// Állapot (képernyő szint): range · blueprintMode · metric ·
// selectedWheels · soloWheel · prevSelection · eventFilter.
// A számítás a lib/vehicleStats(.Model).js tiszta függvényeiben fut.
// =============================================================

import { useCallback, useEffect, useMemo, useState } from "react";
import { RefreshControl, ScrollView, StyleSheet, Text, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { useTranslation } from "react-i18next";
import DamageHotspot from "../components/stats/DamageHotspot";
import EventTimeline from "../components/stats/EventTimeline";
import ReplacementList from "../components/stats/ReplacementList";
import StatsSkeleton from "../components/stats/StatsSkeleton";
import TrendChart from "../components/stats/TrendChart";
import WearBars from "../components/stats/WearBars";
import WheelChipGroup from "../components/stats/WheelChip";
import { getStatsLayout } from "../components/stats/statsLayout";
import {
  Card, CardHeader, EmptyStateCard, ErrorCard, FilterBar, PressureAlert, PressureBanner,
  QuickButtons, RangePicker, Segmented, StatsHeader, StatusCard, SummaryCard, ThresholdLegend,
} from "../components/stats/StatsCards";
import { useToast } from "../components/ToastProvider";
import { getProfile } from "../api/profileApi";
import { getThresholds } from "../constants/tireConfig";
import useVehicleEvents from "../hooks/useVehicleEvents";
import useVehicleStats from "../hooks/useVehicleStats";
import { formatNumber } from "../lib/format";
import { hapticSelect } from "../lib/haptics";
import {
  damageHotspot, distribution, isTrailerType, rangeStart, trendSeries, worstPositions, worstTire,
} from "../lib/vehicleStats";
import {
  blueprintTires, buildPressureWarnings, buildReplacementRows, buildWearRows, chartSeries,
  complianceInfo, hasAnyMeasurement, hasOdometerFor, lastInspectionInfo, layoutTires, mergeMissed,
  missedInRange, timelineItem,
} from "../lib/vehicleStatsModel";
import { SURFACE, TEXT } from "../theme/stats";

const VehicleStatsScreen = ({ route, navigation }) => {
  const { t } = useTranslation();
  const toast = useToast();
  const vehicleId = route?.params?.vehicleId ?? null;

  // ── Képernyő-állapot ──
  const [range, setRange] = useState("90");
  const [blueprintMode, setBlueprintMode] = useState("mm");
  const [metric, setMetric] = useState("mm");
  const [selectedWheels, setSelectedWheels] = useState(null); // null = még nincs inicializálva
  const [soloWheel, setSoloWheel] = useState(null);
  const [prevSelection, setPrevSelection] = useState([]);
  const [eventFilter, setEventFilter] = useState("all");

  const stats = useVehicleStats(vehicleId, range);
  const model = stats.data;
  const showFull = !!model && hasAnyMeasurement(model);
  const events = useVehicleEvents(vehicleId, range, eventFilter, { enabled: showFull });

  // ── Navigáció ──
  const goBack = useCallback(() => {
    if (navigation?.canGoBack?.()) navigation.goBack();
    else navigation?.navigate?.("Main"); // deep link: nincs hová vissza → főoldal (járművek)
  }, [navigation]);

  // Jogosultság hiánya (szerver: 42501) → toast + vissza
  useEffect(() => {
    if (stats.denied) {
      toast.error(t("stats.noAccess"));
      goBack();
    }
  }, [stats.denied]); // eslint-disable-line react-hooks/exhaustive-deps

  // ── Származtatott adatok ──
  const vehicle = model?.vehicle ?? null;
  const layout = useMemo(() => getStatsLayout(vehicle ?? { type: "truck" }), [vehicle]);
  const kind = layout.kind;
  const vtype = vehicle?.type ?? "default";
  const thresholds = useMemo(
    () => ({ mm: getThresholds(vtype, "mm"), bar: getThresholds(vtype, "bar") }),
    [vtype],
  );
  const hasOdometer = hasOdometerFor(vehicle);
  const since = useMemo(() => rangeStart(range), [range, model]); // eslint-disable-line react-hooks/exhaustive-deps
  const now = useMemo(() => new Date(), [model]); // eslint-disable-line react-hooks/exhaustive-deps
  const allCodes = useMemo(() => layout.wheels.map((w) => w.code), [layout]);

  // Alapértelmezett kiválasztás: minden kerék (null = még nem módosított)
  const selected = selectedWheels ?? allCodes;

  const derived = useMemo(() => {
    if (!model) return null;
    const lt = layoutTires(model, layout);
    return {
      lastInspection: lastInspectionInfo(model, now),
      bpTires: blueprintTires(model, layout),
      lt,
      worst: worstTire(lt, thresholds.mm, thresholds.bar),
      worstCodes: worstPositions(lt, thresholds.mm),
      pressure: buildPressureWarnings(model, layout, now),
      replacements: buildReplacementRows(model, layout, thresholds.mm[0], now),
      wear: buildWearRows(model, layout, since),
      hotspot: damageHotspot(model.damage, since),
      compliance: complianceInfo(model, now),
    };
  }, [model, layout, thresholds, since, now]);

  const dist = useMemo(
    () => (derived ? distribution(derived.lt, blueprintMode, thresholds[blueprintMode]) : null),
    [derived, blueprintMode, thresholds],
  );

  const seriesByPos = useMemo(
    () => (model ? trendSeries(model.measurements, metric, since) : {}),
    [model, metric, since],
  );
  const series = useMemo(() => chartSeries(seriesByPos, layout, selected), [seriesByPos, layout, selected]);

  // ── Kerék-kiválasztás ──
  const onWheelPress = useCallback((code) => {
    hapticSelect();
    if (soloWheel === code) {
      setSelectedWheels(prevSelection);
      setSoloWheel(null);
      return;
    }
    if (soloWheel === null) setPrevSelection(selected);
    setSelectedWheels([code]);
    setSoloWheel(code);
  }, [soloWheel, prevSelection, selected]);

  const clearSolo = useCallback(() => {
    setSelectedWheels(prevSelection);
    setSoloWheel(null);
  }, [prevSelection]);

  const setSelection = useCallback((codes) => {
    setSoloWheel(null);
    setSelectedWheels(codes);
  }, []);

  const onToggleWheel = useCallback((code) => {
    setSoloWheel(null);
    setSelectedWheels((cur) => {
      const base = cur ?? allCodes;
      return base.includes(code) ? base.filter((c) => c !== code) : [...base, code];
    });
  }, [allCodes]);

  // ── Idővonal ──
  const isTrailer = isTrailerType(vehicle?.type);
  const timeline = useMemo(() => {
    if (!derived) return { items: [], counts: events.counts, total: 0 };
    const ctx = { t, labels: layout.labels, isTrailer, lateBySession: derived.compliance.lateBySession };
    const serverItems = events.items.map((ev) => timelineItem(ev, ctx));
    const missedN = missedInRange(derived.compliance.missed, since);
    const items = mergeMissed(serverItems, derived.compliance.missed, {
      since, filter: eventFilter, exhausted: events.exhausted, t,
    });
    const withMissed = eventFilter === "all" || eventFilter === "inspection";
    return {
      items,
      counts: {
        ...events.counts,
        all: (events.counts.all ?? 0) + missedN,
        inspection: (events.counts.inspection ?? 0) + missedN,
      },
      total: events.total + (withMissed ? missedN : 0),
    };
  }, [derived, events, layout, isTrailer, since, eventFilter, t]);

  const onRefresh = useCallback(() => {
    stats.refetch();
    if (showFull) events.reload();
  }, [stats, events, showFull]);

  // Kerék nélküli jármű (FIX-15): nincs mit mérni → a Kerekek kezelése felé
  const noWheels = !!model && (model.tires?.length ?? 0) === 0;
  const [role, setRole] = useState(null);
  useEffect(() => {
    let alive = true;
    getProfile()
      .then((p) => alive && setRole(p?.role ?? null))
      .catch(() => {});
    return () => { alive = false; };
  }, []);
  const openTires = useCallback(() => {
    if (!vehicle) return;
    navigation?.navigate?.("Tires", {
      vehicleId: vehicle.id,
      plateNumber: vehicle.plate_number,
      vehicleType: vehicle.type,
      axleCount: vehicle.axle_count,
      twinWheels: vehicle.twin_wheels ?? false,
      axleConfig: vehicle.axle_config ?? null,
      model: [vehicle.brand, vehicle.model].filter(Boolean).join(" ") || null,
      currentKm: vehicle.current_km ?? null,
    });
  }, [navigation, vehicle]);

  const openNewInspection = useCallback(() => {
    if (!vehicle) return;
    navigation?.navigate?.("NewInspection", {
      vehicleId: vehicle.id,
      plateNumber: vehicle.plate_number,
      vehicleType: vehicle.type,
      axleCount: vehicle.axle_count,
      twinWheels: vehicle.twin_wheels ?? false,
      axleConfig: vehicle.axle_config ?? null,
      model: [vehicle.brand, vehicle.model].filter(Boolean).join(" ") || null,
      currentKm: vehicle.current_km ?? null,
    });
  }, [navigation, vehicle]);

  // ── Renderelés ──
  const subtitle = vehicle
    ? [[vehicle.brand, vehicle.model].filter(Boolean).join(" "), vehicle.plate_number].filter(Boolean).join(" · ")
    : null;
  const rangeLabel = t(`stats.range.last${range === "all" ? "All" : range}`);
  const unit = metric === "mm" ? "mm" : "bar";
  const [critM, , goodM] = thresholds[metric];
  const pressureWarnings = derived?.pressure ?? [];
  const soloLabel = soloWheel ? layout.labels[soloWheel] ?? soloWheel : null;

  let body;
  if (stats.denied) {
    body = null;
  } else if (stats.loading && !model) {
    body = <StatsSkeleton />;
  } else if (stats.error && !model) {
    body = <ErrorCard onRetry={stats.retry} />;
  } else if (model) {
    body = (
      <>
        <SummaryCard
          vehicle={vehicle}
          kind={kind}
          hasOdometer={hasOdometer}
          lastInspection={derived.lastInspection}
        />

        {!showFull ? (
          <EmptyStateCard
            layout={layout}
            onNewInspection={openNewInspection}
            noWheels={noWheels}
            onManageWheels={role && role !== "driver" ? openTires : undefined}
          />
        ) : (
          <>
            <StatusCard
              layout={layout}
              tires={derived.bpTires}
              mode={blueprintMode}
              onModeChange={setBlueprintMode}
              thresholds={thresholds}
              selected={soloWheel}
              onWheelPress={onWheelPress}
              distribution={dist}
              worst={derived.worst}
            />

            {/* Trendek – profilmélység és nyomás egy kártyán */}
            <Card style={{ gap: 12 }}>
              <View style={styles.titleRow}>
                <Text style={styles.cardTitle}>{t("stats.trends.title")}</Text>
                <Text style={styles.cardRight}>{t("stats.trends.subtitle", { unit, range: rangeLabel })}</Text>
              </View>
              <Segmented
                value={metric}
                onChange={setMetric}
                dotKey={pressureWarnings.length ? "bar" : null}
                options={[
                  { key: "mm", icon: "arrow-collapse-vertical", label: t("stats.trends.metricMm") },
                  { key: "bar", icon: "gauge", label: t("stats.trends.metricBar") },
                ]}
              />
              <RangePicker value={range} onChange={setRange} />

              {metric === "mm" && pressureWarnings.length > 0 && (
                <PressureBanner label={pressureWarnings[0].label} onPress={() => setMetric("bar")} />
              )}
              {metric === "bar" && <PressureAlert warnings={pressureWarnings} />}
              {!!soloLabel && <FilterBar label={soloLabel} onClear={clearSolo} />}

              <ThresholdLegend crit={critM} good={goodM} unit={unit} />
              <TrendChart
                series={series}
                metric={metric}
                kind={kind}
                thresholds={thresholds[metric]}
                from={since}
                to={now}
                hasSelection={selected.length > 0}
              />

              <View style={styles.titleRow}>
                <Text style={styles.compareTitle}>{t("stats.trends.compare")}</Text>
                <Text style={styles.compareCount}>
                  {t("stats.trends.compareCount", { selected: selected.length, total: allCodes.length })}
                </Text>
              </View>
              <QuickButtons
                onAll={() => setSelection(allCodes)}
                onNone={() => setSelection([])}
                onWorst={() => setSelection(derived.worstCodes)}
              />
              <WheelChipGroup layout={layout} selected={selected} onToggle={onToggleWheel} />
            </Card>

            {/* Várható cserék */}
            <Card>
              <CardHeader
                title={t("stats.replacement.title")}
                subtitle={t(hasOdometer ? "stats.replacement.subtitleKm" : "stats.replacement.subtitleTime", {
                  crit: formatNumber(thresholds.mm[0], Number.isInteger(thresholds.mm[0]) ? 0 : 1),
                })}
              />
              <ReplacementList rows={derived.replacements} hasOdometer={hasOdometer} />
            </Card>

            {/* Kopási ütem */}
            <Card>
              <CardHeader
                title={t("stats.wear.title")}
                subtitle={t(derived.wear.perMonth ? "stats.wear.subtitleMonth" : "stats.wear.subtitleKm")}
              />
              <WearBars rows={derived.wear.rows} outlier={derived.wear.outlier} perMonth={derived.wear.perMonth} />
            </Card>

            {/* Események: sérülés-hotspot + idővonal */}
            <Card>
              <CardHeader
                title={t("stats.events.title")}
                subtitle={t("stats.events.damageSubtitle", { n: derived.hotspot.total, range: rangeLabel })}
              />
              <DamageHotspot hotspot={derived.hotspot} labels={layout.labels} totalPositions={allCodes.length} />
              <View style={styles.divider} />
              <View style={[styles.titleRow, { marginBottom: 12 }]}>
                <Text style={styles.cardTitle}>{t("stats.events.timeline")}</Text>
                <Text style={styles.cardRight}>{t("stats.events.timelineCount", { n: timeline.total })}</Text>
              </View>
              <EventTimeline
                items={timeline.items}
                counts={timeline.counts}
                filter={eventFilter}
                onFilterChange={setEventFilter}
                total={timeline.total}
                onLoadMore={events.loadMore}
              />
            </Card>
          </>
        )}
      </>
    );
  }

  return (
    <SafeAreaView style={styles.container} edges={["top"]}>
      <StatsHeader subtitle={subtitle} onBack={goBack} />
      <ScrollView
        contentContainerStyle={styles.scroll}
        refreshControl={
          <RefreshControl refreshing={stats.refreshing} onRefresh={onRefresh} tintColor="#fff" />
        }
      >
        {body}
      </ScrollView>
    </SafeAreaView>
  );
};

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: SURFACE.screen },
  scroll: { paddingHorizontal: 16, paddingTop: 8, paddingBottom: 40 },
  titleRow: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 8 },
  cardTitle: { fontSize: 17, fontWeight: "700", color: TEXT.navy },
  cardRight: { fontSize: 13, color: TEXT.secondary, flexShrink: 1, textAlign: "right" },
  compareTitle: { fontSize: 13, fontWeight: "700", color: TEXT.navy },
  compareCount: { fontSize: 12, color: TEXT.secondary },
  divider: { height: 1, backgroundColor: SURFACE.divider, marginVertical: 16, marginHorizontal: -16 },
});

export default VehicleStatsScreen;
