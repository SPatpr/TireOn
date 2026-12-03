// =============================================================
// TiresScreen – UNIVERZÁLIS gumiabroncs-diagnosztika (Controller)
//
// Mindig EZ a képernyő töltődik be a kerékadatokhoz. A route.params
// `vehicleType` alapján dinamikusan a megfelelő blueprintet rajzolja:
//   • truck            → <TruckBlueprint />   (6 kerék)
//   • car              → <CarBlueprint />     (4 kerék)
//   • trailer / trailer_*→ <TrailerBlueprint /> (4 kerék)
//
// A kerék-állapotok pozíció-kulcs szerint tárolódnak; a kattintás,
// a TireStatsModal mentés és a raktárból felszerelés mindkét típusnál
// azonos módon működik.
// =============================================================

import { MaterialCommunityIcons } from "@expo/vector-icons";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Alert, StyleSheet, Text, TouchableOpacity, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import {
  getStockTires,
  getTiresByVehicle,
  mountStockTire,
  rotateTires,
  unmountTireToWarehouse,
  updateTireData,
} from "../../api/tireAPI";
import EmptyTireActionModal from "../../components/EmptyTireActionModal";
import OdometerModal from "../../components/OdometerModal";
import RotateTireModal from "../../components/RotateTireModal";
import TireStatsModal from "../../components/TireStatsModal";
import { useToast } from "../../components/ToastProvider";
import { useTranslation } from "react-i18next";
import { getCompanySettings } from "../../api/companyAPI";
import { getProfile } from "../../api/profileApi";
import { canViewVehicleStats } from "../../lib/permissions";
import { hapticError, hapticSuccess } from "../../lib/haptics";
import WarehouseTireModal from "../../components/WarehouseTireModal";
import { DEFAULT_TIRE_LIMITS, parseMeasurement } from "../../lib/tireLimits";
import { ACC, getTireDisplayStatus, STATUS } from "./components/blueprintCore";
import TrailerBlueprint, {
  getTrailerDemo,
  getTrailerLayout,
  trailerTypeLabel,
} from "./components/TrailerBlueprint";
import TruckBlueprint, {
  DEMO_TIRES as TRUCK_DEMO,
  LABELS as TRUCK_LABELS,
  typeLabel as TRUCK_TYPE,
} from "./components/TruckBlueprint";
import CarBlueprint, {
  DEMO_TIRES as CAR_DEMO,
  LABELS as CAR_LABELS,
  typeLabel as CAR_TYPE,
} from "./components/CarBlueprint";
import { friendlyMessage } from "../../lib/errorMessages";
import { log } from "../../lib/logger";

// Kamion- és autó-konfiguráció statikus; a pótkocsié az axleCount alapján generálódik.
const TRUCK_CONFIG = {
  Blueprint: TruckBlueprint, labels: TRUCK_LABELS, demo: TRUCK_DEMO, typeLabel: TRUCK_TYPE,
};
const CAR_CONFIG = {
  Blueprint: CarBlueprint, labels: CAR_LABELS, demo: CAR_DEMO, typeLabel: CAR_TYPE,
};

const TiresScreen = ({ navigation, route }) => {
  const toast = useToast();
  const { t, i18n } = useTranslation();
  const plateNumber = route?.params?.plateNumber || "ABC-123";
  const vehicleId = route?.params?.vehicleId ?? null;
  const vehicleType = route?.params?.vehicleType ?? "default";
  const model = route?.params?.model || null;
  const readOnly = route?.params?.readOnly ?? false; // sofőr: csak olvasás
  const focusPosition = route?.params?.focusPosition ?? null; // riasztásból érkezve (FIX-24)
  const currentKm = route?.params?.currentKm ?? null; // odométer-validációhoz
  const isTrailer = (vehicleType ?? "").startsWith("trailer");

  // Jármű statisztika ikon a fejlécben (A5): a cég flagje + szerepkör dönt
  const [canStats, setCanStats] = useState(false);
  useEffect(() => {
    let alive = true;
    (async () => {
      try {
        const profile = await getProfile();
        const settings = await getCompanySettings(profile?.company_id ?? null);
        if (alive) setCanStats(!!vehicleId && canViewVehicleStats(profile?.role, settings));
      } catch {
        if (alive) setCanStats(false);
      }
    })();
    return () => { alive = false; };
  }, [vehicleId]);
  const axleCount = isTrailer ? Math.min(3, Math.max(1, Number(route?.params?.axleCount) || 2)) : null;
  // Ikerkerék: oldalanként 2-2 kerék (csak pótkocsinál értelmezett)
  const twinWheels = isTrailer ? !!route?.params?.twinWheels : false;
  // A tengelykiosztás az elsődleges; nélküle a régi két mezőre esünk vissza
  const axleConfig = isTrailer ? route?.params?.axleConfig ?? null : null;
  const axleSpec = axleConfig ?? axleCount;

  // Pótkocsinál a config (kerékpozíciók, feliratok, demo) a tengelyszámból
  // generálódik; useMemo tartja stabilan (a loadTires függ tőle).
  const config = useMemo(() => {
    if (isTrailer) {
      const layout = getTrailerLayout(axleSpec, twinWheels);
      return {
        Blueprint: TrailerBlueprint,
        labels: layout.labels,
        demo: getTrailerDemo(axleSpec, twinWheels),
        typeLabel: () => trailerTypeLabel(axleSpec, twinWheels),
      };
    }
    return vehicleType === "car" ? CAR_CONFIG : TRUCK_CONFIG;
    // i18n.language: nyelvváltáskor a pótkocsi-feliratok is újraépülnek
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isTrailer, axleSpec, twinWheels, vehicleType, i18n.language]);
  const Blueprint = config.Blueprint;

  const [tires, setTires] = useState(config.demo);
  const [selectedId, setSelectedId] = useState(null);
  const [modalVisible, setModalVisible] = useState(false);
  const [isSaving, setIsSaving] = useState(false);
  const [colorMode, setColorMode] = useState("pressure"); // "pressure" | "tread"

  // Üres pozíció választómenü + raktári lista
  const [emptyPos, setEmptyPos] = useState(null);
  const [choiceVisible, setChoiceVisible] = useState(false);
  const [warehouseVisible, setWarehouseVisible] = useState(false);
  const [stockTires, setStockTires] = useState([]);
  const [stockLoading, setStockLoading] = useState(false);

  // Kerékforgatás (rotáció / helycsere)
  const [rotateSource, setRotateSource] = useState(null); // forrás pozíció-kulcs
  const [rotateVisible, setRotateVisible] = useState(false);
  const [isRotating, setIsRotating] = useState(false);

  // Új mérés – odométer-modal
  const [odometerVisible, setOdometerVisible] = useState(false);

  const selectedTire = selectedId ? tires[selectedId] : null;

  const loadTires = useCallback(async () => {
    if (!vehicleId) return;
    try {
      const rows = await getTiresByVehicle(vehicleId);
      setTires(() => {
        // Friss alap: a típushoz tartozó MINDEN pozíció üres (null)
        const next = Object.keys(config.labels).reduce((acc, pos) => {
          acc[pos] = null;
          return acc;
        }, {});
        rows.forEach((row) => {
          const pos = row.position;
          if (pos in next) {
            const bar = row.current_bar != null ? parseFloat(row.current_bar) : null;
            const mm  = row.current_mm  != null ? parseFloat(row.current_mm)  : null;
            next[pos] = {
              id: pos,
              position: config.labels[pos] ?? pos,
              pressure: bar,
              tread: mm,
              status: row.operational_status ?? "good",
              has_damage: !!row.has_damage,
              mileage: row.accumulated_mileage ?? 0,
              // Azonosító adatok a „Kerék adatai” lapra (FIX-33)
              brand: row.brand ?? null,
              model: row.model ?? null,
              size: row.size ?? null,
              serial: row.serial_number ?? null,
              dot: row.dot_number ?? null,
              lastInspection: row.last_inspection_date ?? null,
            };
          }
        });
        return next;
      });
    } catch (err) {
      log.error("Tire load error", err);
    }
  }, [vehicleId, config]);

  useEffect(() => { loadTires(); }, [loadTires]);

  // Riasztásról érkezve (FIX-24): a betöltés után EGYSZER megnyitjuk az
  // érintett kerék lapját – ettől a rajzon is kiemelt lesz
  const focusedRef = useRef(null);
  useEffect(() => {
    if (!focusPosition || focusedRef.current === focusPosition) return;
    if (!tires?.[focusPosition]) return;
    focusedRef.current = focusPosition;
    setSelectedId(focusPosition);
    setModalVisible(true);
  }, [focusPosition, tires]);

  // Visszatéréskor (pl. AddTire képernyőről) frissítünk
  useEffect(() => {
    const unsub = navigation?.addListener?.("focus", loadTires);
    return unsub;
  }, [navigation, loadTires]);

  const counts = Object.values(tires).reduce(
    (acc, t) => {
      const ds = getTireDisplayStatus(t, colorMode, vehicleType);
      if (ds === "good") acc.ok++;
      else if (ds === "warning") acc.warn++;
      else if (ds === "critical") acc.crit++;
      return acc;
    },
    { ok: 0, warn: 0, crit: 0 }
  );

  const handleTirePress = (tireId) => {
    if (!tires[tireId]) {
      if (readOnly) return; // sofőr nem vehet fel kereket
      setEmptyPos(tireId);
      setChoiceVisible(true);
      return;
    }
    setSelectedId(tireId);
    setModalVisible(true);
  };

  const handleAddNew = () => {
    const pos = emptyPos;
    setChoiceVisible(false);
    setEmptyPos(null);
    navigation?.navigate("AddTire", { vehicleId, plateNumber, position: pos, vehicleType, axleCount, twinWheels, axleConfig });
  };

  const handleChooseFromStock = async () => {
    setChoiceVisible(false);
    setWarehouseVisible(true);
    setStockLoading(true);
    try {
      setStockTires(await getStockTires());
    } catch (err) {
      log.error("Stock load error", err);
      setStockTires([]);
    } finally {
      setStockLoading(false);
    }
  };

  // FIX-31: a raktári listában egy koppintás eddig azonnal felszerelte a
  // gumit – most előbb rákérdezünk (a modal „buta” marad, a döntés itt van)
  const confirmMountStock = (stockTire) => {
    const pos = emptyPos;
    if (!pos || !stockTire) return;
    const name =
      [stockTire.brand, stockTire.model].filter(Boolean).join(" ") ||
      stockTire.serial_number ||
      t("tires.selectedTire");
    Alert.alert(
      t("tires.mountTitle"),
      `${t("tires.mountAsk", { pos: config.labels[pos] ?? pos })}\n${name}${stockTire.size ? ` · ${stockTire.size}` : ""}`,
      [
        { text: t("common.cancel"), style: "cancel" },
        { text: t("tires.mount"), onPress: () => handleMountStock(stockTire) },
      ],
    );
  };

  const handleMountStock = async (stockTire) => {
    const pos = emptyPos;
    if (!pos) return;
    try {
      if (vehicleId) await mountStockTire(stockTire.id, vehicleId, pos);
      const bar = stockTire.current_bar != null ? parseFloat(stockTire.current_bar) : null;
      const mm  = stockTire.current_mm  != null ? parseFloat(stockTire.current_mm)  : null;
      setTires((prev) => ({
        ...prev,
        [pos]: {
          id: pos,
          position: config.labels[pos] ?? pos,
          pressure: bar,
          tread: mm,
          status: stockTire.operational_status ?? "good",
          brand: stockTire.brand ?? null,
          model: stockTire.model ?? null,
          size: stockTire.size ?? null,
          serial: stockTire.serial_number ?? null,
          dot: stockTire.dot_number ?? null,
          lastInspection: null,
        },
      }));
      hapticSuccess();
      toast.success("Gumi felszerelve");
    } catch (err) {
      log.error("Mount stock error", err);
      hapticError();
      toast.error(friendlyMessage(err, "tire.mount"));
    } finally {
      setWarehouseVisible(false);
      setEmptyPos(null);
    }
  };

  const handleModalClose = () => {
    setModalVisible(false);
    setSelectedId(null);
  };

  // ── ÚJ MÉRÉS ──
  // Az odométer-modal elmentette a current_km-et (→ Delta-trigger), majd
  // átnavigálunk a kerék-varázslóra az odométert továbbadva (initialOdometer),
  // így a varázsló egyből a kerekeknél indul.
  const handleOdometerSaved = (km) => {
    setOdometerVisible(false);
    navigation?.navigate("NewInspection", {
      vehicleId,
      plateNumber,
      vehicleType,
      axleCount,
      twinWheels,
      axleConfig,
      model,
      currentKm: km,
      initialOdometer: km,
    });
  };

  // ── KERÉKFORGATÁS ──
  // A TireStatsModal "buta": csak visszaszól ide, mi nyitjuk a választót.
  const handleRotateRequest = (tirePos) => {
    if (!tirePos) return;
    setModalVisible(false);
    setSelectedId(null);
    setRotateSource(tirePos);
    setRotateVisible(true);
  };

  const handleRotateConfirm = async (targetPos) => {
    const fromPos = rotateSource;
    if (!fromPos || !targetPos) return;
    setIsRotating(true);
    try {
      if (vehicleId) {
        // Atomikus áthelyezés/csere az adatbázisban (rotate_tires RPC)
        await rotateTires(vehicleId, fromPos, targetPos);
        await loadTires(); // a blueprint azonnal a friss DB-állapotot mutatja
      } else {
        // Demo mód (nincs vehicleId): lokális csere, hogy a UI működjön
        setTires((prev) => {
          const next = { ...prev };
          const a = prev[fromPos] ? { ...prev[fromPos], id: targetPos, position: config.labels[targetPos] ?? targetPos } : null;
          const b = prev[targetPos] ? { ...prev[targetPos], id: fromPos, position: config.labels[fromPos] ?? fromPos } : null;
          next[targetPos] = a;
          next[fromPos] = b;
          return next;
        });
      }
      setRotateVisible(false);
      setRotateSource(null);
      hapticSuccess();
      toast.success(t("tires.moved"));
    } catch (err) {
      hapticError();
      toast.error(friendlyMessage(err, "tire.rotate"));
    } finally {
      setIsRotating(false);
    }
  };

  // ── LESZERELÉS RAKTÁRBA ──
  // A rotációs modal "Raktárba helyezés" opciója: a forrás-kereket leveszi
  // a járműről és visszateszi a készletbe (naplózással), majd frissül a blueprint.
  const handleRotateUnmount = async () => {
    const fromPos = rotateSource;
    if (!fromPos) return;
    setIsRotating(true);
    try {
      if (vehicleId) {
        await unmountTireToWarehouse(vehicleId, fromPos);
        await loadTires(); // a pozíció üressé válik a friss DB-állapot szerint
      } else {
        // Demo mód (nincs vehicleId): lokális eltávolítás
        setTires((prev) => ({ ...prev, [fromPos]: null }));
      }
      setRotateVisible(false);
      setRotateSource(null);
      hapticSuccess();
      toast.success(t("tires.toStock"));
    } catch (err) {
      hapticError();
      toast.error(friendlyMessage(err, "tire.unmount"));
    } finally {
      setIsRotating(false);
    }
  };

  const handleSave = async ({ id, pressure, tread, hasDamage, damageBase64 }) => {
    setIsSaving(true);
    try {
      if (vehicleId) {
        await updateTireData(vehicleId, id, { pressure, tread, hasDamage, damageBase64 });
      }
      const bar = parseMeasurement(pressure);
      const mm  = parseMeasurement(tread);
      setTires((prev) => ({
        ...prev,
        [id]: { ...prev[id], pressure: bar, tread: mm, has_damage: !!hasDamage },
      }));
      setModalVisible(false);
      setSelectedId(null);
      hapticSuccess(); // tapintható „mentve" – a blueprinten ismételt művelet
      toast.success(t("tires.saved"));
    } catch (err) {
      log.error("Tire save error", err);
      hapticError();
      toast.error(friendlyMessage(err, "tire.update"));
    } finally {
      setIsSaving(false);
    }
  };

  return (
    <SafeAreaView style={styles.container}>
      {/* FEJLÉC – dinamikus modell + típus */}
      <View style={styles.header}>
        <TouchableOpacity
          onPress={() => navigation?.goBack()}
          style={styles.backBtn}
          accessibilityRole="button"
          accessibilityLabel={t("common.back")}
        >
          <MaterialCommunityIcons name="chevron-left" size={32} color="white" />
        </TouchableOpacity>
        {/* FIX-21: cím = rendszám, alcím = típus (max. 2 sor), a számlálók a
            cím alatt – eddig a fogaskerék alá csúsztak, a cím csonkult */}
        <View style={styles.headerTextContainer}>
          <Text style={styles.headerTitle} numberOfLines={1}>{plateNumber || model}</Text>
          <Text style={styles.headerSubtitle} numberOfLines={2}>
            {[plateNumber && model && model !== plateNumber ? model : null, config.typeLabel()]
              .filter(Boolean)
              .join(" · ")}
          </Text>
          <View style={styles.counts}>
            {[
              { key: "ok",   color: STATUS.good.color,     count: counts.ok },
              { key: "warn", color: STATUS.warning.color,  count: counts.warn },
              { key: "crit", color: STATUS.critical.color, count: counts.crit },
            ].map(({ key, color, count }) => (
              <View key={key} style={styles.countItem}>
                <View style={[styles.pip, { backgroundColor: color }]} />
                <Text style={styles.countText}>{count}</Text>
              </View>
            ))}
          </View>
        </View>
        {canStats && (
          <TouchableOpacity
            onPress={() => navigation?.navigate("VehicleStats", { vehicleId })}
            style={styles.statsBtn}
            accessibilityRole="button"
            accessibilityLabel={t("tires.vehicleStats")}
          >
            <MaterialCommunityIcons name="chart-line" size={22} color="#39e6ff" />
          </TouchableOpacity>
        )}
        {/* hely a globális fogaskerék-gombnak, hogy ne takarjon semmit */}
        <View style={styles.fabGap} />
      </View>

      {/* MÓD VÁLTÓ – nyomás (bar) vs. profilmélység (mm) */}
      <View style={styles.modeBar}>
        {[
          { key: "pressure", label: "bar", icon: "gauge" },
          { key: "tread",    label: "mm",  icon: "ruler" },
        ].map(({ key, label, icon }) => {
          const isActive = colorMode === key;
          return (
            <TouchableOpacity
              key={key}
              style={[styles.modeChip, isActive && styles.modeChipActive]}
              onPress={() => setColorMode(key)}
              activeOpacity={0.7}
            >
              <View style={[styles.modeDot, isActive && styles.modeDotActive]} />
              <MaterialCommunityIcons name={icon} size={16} color={isActive ? ACC : "rgba(255,255,255,0.35)"} />
              <Text style={[styles.modeLabel, isActive && styles.modeLabelActive]}>{label}</Text>
            </TouchableOpacity>
          );
        })}
      </View>

      {/* ÚJ MÉRÉS INDÍTÁSA – a jármű adatlapjának belépési pontja a méréshez.
          Csak a cégvezetésnek (nem read-only); a sofőr a saját kezdőlapjáról indít. */}
      {!readOnly && vehicleId && (
        <TouchableOpacity
          style={styles.inspectBtn}
          activeOpacity={0.85}
          onPress={() => setOdometerVisible(true)}
        >
          <MaterialCommunityIcons name="clipboard-list-outline" size={20} color="#fff" />
          <Text style={styles.inspectBtnText}>{t("tires.newInspection")}</Text>
          <MaterialCommunityIcons name="arrow-right" size={18} color={ACC} />
        </TouchableOpacity>
      )}

      {/* DINAMIKUS BLUEPRINT (truck vagy trailer) */}
      <View style={styles.blueprintContainer}>
        <Blueprint
          tires={tires}
          colorMode={colorMode}
          vehicleType={vehicleType}
          axleCount={axleCount}
          twinWheels={twinWheels}
          axleConfig={axleConfig}
          selectedId={selectedId}
          onTirePress={handleTirePress}
        />
      </View>

      <TireStatsModal
        visible={modalVisible}
        onClose={handleModalClose}
        tire={selectedTire}
        onSave={handleSave}
        isSaving={isSaving}
        limits={DEFAULT_TIRE_LIMITS}
        readOnly={readOnly}
        onRotate={handleRotateRequest}
      />

      <RotateTireModal
        visible={rotateVisible}
        sourcePos={rotateSource}
        sourceLabel={rotateSource ? config.labels[rotateSource] : null}
        tires={tires}
        labels={config.labels}
        onConfirm={handleRotateConfirm}
        onUnmount={handleRotateUnmount}
        isRotating={isRotating}
        onClose={() => { if (!isRotating) { setRotateVisible(false); setRotateSource(null); } }}
      />

      <EmptyTireActionModal
        visible={choiceVisible}
        position={emptyPos}
        positionLabel={emptyPos ? config.labels[emptyPos] : null}
        onChooseFromStock={handleChooseFromStock}
        onAddNew={handleAddNew}
        onClose={() => { setChoiceVisible(false); setEmptyPos(null); }}
      />

      <WarehouseTireModal
        visible={warehouseVisible}
        positionLabel={emptyPos ? config.labels[emptyPos] : null}
        tires={stockTires}
        loading={stockLoading}
        onSelect={confirmMountStock}
        onClose={() => { setWarehouseVisible(false); setEmptyPos(null); }}
      />

      <OdometerModal
        visible={odometerVisible}
        vehicleId={vehicleId}
        plateNumber={plateNumber}
        currentKm={currentKm}
        onSaved={handleOdometerSaved}
        onClose={() => setOdometerVisible(false)}
      />

      {/* GUMI HOZZÁADÁSA – FAB; sofőr (read-only) nem látja */}
      {!readOnly && (
        <TouchableOpacity
          style={styles.fab}
          onPress={() => navigation?.navigate("AddTire", { vehicleId, plateNumber, vehicleType, axleCount, twinWheels, axleConfig })}
          activeOpacity={0.8}
          accessibilityRole="button"
          accessibilityLabel={t("tires.addTire")}
        >
          <MaterialCommunityIcons name="plus" size={28} color="white" />
        </TouchableOpacity>
      )}

      {/* JELMAGYARÁZAT */}
      <View style={styles.legendContainer}>
        {[
          { color: STATUS.good.color,     label: t("tires.legendGood") },
          { color: STATUS.warning.color,  label: t("tires.legendWarn") },
          { color: STATUS.critical.color, label: t("tires.legendCrit") },
        ].map(({ color, label }) => (
          <View key={label} style={styles.legendItem}>
            <View style={[styles.legendDot, { backgroundColor: color }]} />
            <Text style={styles.legendText}>{label}</Text>
          </View>
        ))}
      </View>
    </SafeAreaView>
  );
};

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: "#070f20" },
  header: {
    flexDirection: "row",
    alignItems: "center",
    paddingHorizontal: 16,
    paddingTop: 16,
    paddingBottom: 18,
    borderBottomWidth: 1,
    borderBottomColor: "rgba(255,255,255,0.03)",
  },
  backBtn: { marginRight: 10 },
  headerTextContainer: { flex: 1, justifyContent: "center" },
  headerTitle: { color: "white", fontSize: 22, fontWeight: "700", letterSpacing: 0.5 },
  headerSubtitle: {
    color: "#475569",
    fontSize: 11,
    textTransform: "uppercase",
    letterSpacing: 1.2,
    marginTop: 3,
  },
  fabGap: { width: 52 },
  statsBtn: { width: 44, height: 44, alignItems: "center", justifyContent: "center", marginRight: 4 },
  counts: { flexDirection: "row", gap: 12, alignItems: "center", marginTop: 6 },
  countItem: { flexDirection: "row", alignItems: "center", gap: 5 },
  pip: { width: 7, height: 7, borderRadius: 3.5 },
  countText: { fontFamily: "monospace", fontSize: 12, color: "#9fc2e8" },
  modeBar: {
    flexDirection: "row",
    justifyContent: "center",
    gap: 12,
    paddingVertical: 10,
    backgroundColor: "#070f20",
  },
  // Új mérés indítása – prémium CTA (sötét felületen a FAB-tónus, cián kerettel)
  inspectBtn: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 10,
    marginHorizontal: 16,
    marginBottom: 10,
    height: 50,
    borderRadius: 14,
    backgroundColor: "#1e3a5f",
    borderWidth: 1,
    borderColor: "rgba(57,230,255,0.35)",
    shadowColor: "#000",
    shadowOffset: { width: 0, height: 3 },
    shadowOpacity: 0.3,
    shadowRadius: 6,
    elevation: 5,
  },
  inspectBtnText: { color: "#fff", fontSize: 15.5, fontWeight: "800", letterSpacing: 0.3 },
  modeChip: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    paddingHorizontal: 14,
    paddingVertical: 6,
    borderRadius: 20,
    borderWidth: 1,
    borderColor: "rgba(255,255,255,0.08)",
    backgroundColor: "rgba(255,255,255,0.04)",
  },
  modeChipActive: { borderColor: ACC, backgroundColor: "rgba(57,230,255,0.08)" },
  modeDot: { width: 6, height: 6, borderRadius: 3, backgroundColor: "rgba(255,255,255,0.2)" },
  modeDotActive: {
    backgroundColor: ACC,
    shadowColor: ACC,
    shadowOffset: { width: 0, height: 0 },
    shadowOpacity: 0.9,
    shadowRadius: 4,
    elevation: 4,
  },
  modeLabel: { fontSize: 13, fontWeight: "700", color: "rgba(255,255,255,0.35)", letterSpacing: 0.5 },
  modeLabelActive: { color: ACC },
  blueprintContainer: { flex: 1 },
  legendContainer: {
    flexDirection: "row",
    justifyContent: "space-around",
    paddingVertical: 20,
    backgroundColor: "#040a14",
    borderTopWidth: 1,
    borderTopColor: "rgba(255,255,255,0.02)",
  },
  legendItem: { flexDirection: "row", alignItems: "center" },
  legendDot: { width: 8, height: 8, borderRadius: 4, marginRight: 8 },
  legendText: { color: "#475569", fontSize: 13, fontWeight: "600" },
  fab: {
    position: "absolute",
    bottom: 90,
    right: 20,
    width: 54,
    height: 54,
    borderRadius: 27,
    backgroundColor: "#0A2342",
    alignItems: "center",
    justifyContent: "center",
    shadowColor: "#000",
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.35,
    shadowRadius: 8,
    elevation: 6,
  },
});

export default TiresScreen;
