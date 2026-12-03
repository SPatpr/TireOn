// =============================================================
// AllReportsScreen – az összes elkészült jelentés, időszak-szűréssel
//
// A Jelentések képernyő csak a legutóbbiakat mutatja, a régebbiek
// itt kereshetők vissza a két dátumválasztóval (ettől – eddig).
//
// Dizájn: Master téma – #0A2342 háttér, fehér kártyák.
// =============================================================

import { MaterialCommunityIcons } from "@expo/vector-icons";
import DateTimePicker, { DateTimePickerAndroid } from "@react-native-community/datetimepicker";
import { useFocusEffect } from "@react-navigation/native";
import { useCallback, useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import {
  ActivityIndicator,
  FlatList,
  Platform,
  RefreshControl,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";

import { listAllReports } from "../api/reportAPI";
import BottomSheet from "../components/BottomSheet";
import ReportListItem from "../components/ReportListItem";
import { friendlyMessage } from "../lib/errorMessages";
import { reportMatchesPeriod } from "../lib/reportDateFilter";
import { formatDate } from "../lib/format";

const DARK = "#0A2342";

// Nyelvfüggő dátum (FIX-67) – a közös formázóból
const fmtDate = (date) => formatDate(date);

const DateField = ({ label, value, onPress, onClear }) => {
  const { t } = useTranslation();
  return (
  <View style={styles.dateField}>
    <TouchableOpacity style={styles.dateFieldMain} onPress={onPress} activeOpacity={0.7}>
      <MaterialCommunityIcons name="calendar-month-outline" size={20} color={DARK} />
      <View style={{ flex: 1 }}>
        <Text style={styles.dateFieldLabel}>{label}</Text>
        <Text style={[styles.dateFieldValue, !value && styles.dateFieldEmpty]} numberOfLines={1}>
          {value ? fmtDate(value) : t("allReports.pick")}
        </Text>
      </View>
    </TouchableOpacity>
    {value && (
      <TouchableOpacity onPress={onClear} hitSlop={10}>
        <MaterialCommunityIcons name="close-circle" size={18} color="#94a3b8" />
      </TouchableOpacity>
    )}
  </View>
  );
};

const AllReportsScreen = ({ navigation }) => {
  const { t, i18n } = useTranslation();
  const [reports, setReports] = useState([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState(null);

  const [fromDate, setFromDate] = useState(null);
  const [toDate, setToDate] = useState(null);

  // iOS-en lapon nyílik a naptár: melyik mezőt szerkeszti ("from" | "to") + a még nem mentett dátum
  const [activeField, setActiveField] = useState(null);
  const [draftDate, setDraftDate] = useState(new Date());

  // Visszatéréskor (pl. a részletes nézetből) a háttérben frissít, hogy a
  // lista és a görgetési pozíció megmaradjon.
  const load = useCallback(async (isRefresh = false) => {
    if (isRefresh) setRefreshing(true);
    try {
      setReports(await listAllReports());
      setError(null);
    } catch (err) {
      setError(friendlyMessage(err, "report.load"));
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, []);

  useFocusEffect(
    useCallback(() => {
      load();
    }, [load]),
  );

  const visibleReports = useMemo(
    () => reports.filter((r) => reportMatchesPeriod(r, fromDate, toDate)),
    [reports, fromDate, toDate],
  );
  const hasFilter = !!(fromDate || toDate);

  // A két határ nem keresztezheti egymást, jövőbeli dátum pedig nem választható
  const today = new Date();
  const limitsFor = (field) =>
    field === "from"
      ? { minimumDate: undefined, maximumDate: toDate ?? today }
      : { minimumDate: fromDate ?? undefined, maximumDate: today };

  const applyDate = (field, date) => (field === "from" ? setFromDate(date) : setToDate(date));

  const openPicker = (field) => {
    const current = field === "from" ? fromDate : toDate;
    const value = current ?? limitsFor(field).maximumDate;

    if (Platform.OS === "android") {
      DateTimePickerAndroid.open({
        mode: "date",
        value,
        ...limitsFor(field),
        onChange: (event, date) => {
          if (event.type === "set" && date) applyDate(field, date);
        },
      });
      return;
    }
    setDraftDate(value);
    setActiveField(field);
  };

  const confirmDraft = () => {
    applyDate(activeField, draftDate);
    setActiveField(null);
  };

  return (
    <SafeAreaView style={styles.container} edges={["top"]}>
      <View style={styles.header}>
        <TouchableOpacity onPress={() => navigation?.goBack()} style={styles.backBtn} hitSlop={10}>
          <MaterialCommunityIcons name="chevron-left" size={32} color="white" />
        </TouchableOpacity>
        <View style={styles.headerText}>
          <Text style={styles.headerTitle}>{t("allReports.title")}</Text>
          <Text style={styles.headerSubtitle}>{t("allReports.subtitle")}</Text>
        </View>
      </View>

      {loading ? (
        <View style={styles.center}>
          <ActivityIndicator size="large" color="#ffffff" />
        </View>
      ) : error && reports.length === 0 ? (
        <View style={styles.center}>
          <MaterialCommunityIcons name="alert-circle-outline" size={64} color="#ef4444" />
          <Text style={styles.errorTitle}>{t("allReports.unavailable")}</Text>
          <Text style={styles.errorText}>{error}</Text>
        </View>
      ) : (
        <>
          <View style={styles.filterArea}>
            <View style={styles.dateRow}>
              <DateField
                label={t("allReports.from")}
                value={fromDate}
                onPress={() => openPicker("from")}
                onClear={() => setFromDate(null)}
              />
              <DateField
                label={t("allReports.to")}
                value={toDate}
                onPress={() => openPicker("to")}
                onClear={() => setToDate(null)}
              />
            </View>
            <Text style={styles.resultCount}>
              {hasFilter
                ? t("allReports.hits", { n: visibleReports.length })
                : t("allReports.count", { n: reports.length })}
            </Text>
          </View>

          <FlatList
            data={visibleReports}
            keyExtractor={(r) => String(r.id)}
            renderItem={({ item }) => (
              <ReportListItem
                report={item}
                onPress={() => navigation?.navigate("ReportDetail", { reportId: item.id })}
              />
            )}
            contentContainerStyle={styles.list}
            showsVerticalScrollIndicator={false}
            refreshControl={
              <RefreshControl
                refreshing={refreshing}
                onRefresh={() => load(true)}
                tintColor="#fff"
              />
            }
            ListEmptyComponent={
              <View style={styles.emptyCard}>
                <MaterialCommunityIcons name="file-search-outline" size={36} color="#94a3b8" />
                <Text style={styles.emptyText}>
                  {hasFilter
                    ? t("allReports.emptyPeriod")
                    : t("allReports.emptyAll")}
                </Text>
              </View>
            }
          />
        </>
      )}

      {Platform.OS === "ios" && (
        <BottomSheet visible={activeField != null} onClose={() => setActiveField(null)}>
          <Text style={styles.sheetTitle}>{activeField === "from" ? t("allReports.from") : t("allReports.to")}</Text>
          {activeField != null && (
            <DateTimePicker
              mode="date"
              display="inline"
              locale={String(i18n.language || "hu").startsWith("en") ? "en-US" : "hu-HU"}
              themeVariant="light"
              accentColor={DARK}
              value={draftDate}
              {...limitsFor(activeField)}
              onChange={(_event, date) => date && setDraftDate(date)}
            />
          )}
          <TouchableOpacity style={styles.primaryBtn} onPress={confirmDraft} activeOpacity={0.85}>
            <Text style={styles.primaryBtnText}>{t("allReports.done")}</Text>
          </TouchableOpacity>
        </BottomSheet>
      )}
    </SafeAreaView>
  );
};

export default AllReportsScreen;

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: DARK },
  center: { flex: 1, justifyContent: "center", alignItems: "center", padding: 30 },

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
  headerTitle: { color: "white", fontSize: 22, fontWeight: "700", letterSpacing: 0.3 },
  headerSubtitle: {
    color: "#475569",
    fontSize: 11,
    textTransform: "uppercase",
    letterSpacing: 1.5,
    marginTop: 3,
  },

  filterArea: { paddingHorizontal: 16, paddingTop: 14, paddingBottom: 6 },
  dateRow: { flexDirection: "row", gap: 10 },
  dateField: {
    flex: 1,
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    backgroundColor: "#ffffff",
    borderRadius: 13,
    paddingHorizontal: 10,
    minHeight: 54,
  },
  dateFieldMain: { flex: 1, flexDirection: "row", alignItems: "center", gap: 8, paddingVertical: 8 },
  dateFieldLabel: { fontSize: 11, fontWeight: "700", color: "#64748b" },
  dateFieldValue: { fontSize: 13.5, fontWeight: "700", color: DARK, marginTop: 1 },
  dateFieldEmpty: { color: "#94a3b8", fontWeight: "500" },
  resultCount: { fontSize: 11.5, color: "#94a3b8", marginTop: 8, marginLeft: 4 },

  list: { paddingHorizontal: 16, paddingTop: 8, paddingBottom: 32 },

  sheetTitle: { fontSize: 16, fontWeight: "800", color: "#0f172a", marginBottom: 8 },
  primaryBtn: {
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: DARK,
    borderRadius: 13,
    paddingVertical: 13,
    marginTop: 8,
  },
  primaryBtnText: { color: "#ffffff", fontSize: 15, fontWeight: "700" },

  emptyCard: {
    backgroundColor: "#ffffff",
    borderRadius: 20,
    padding: 28,
    alignItems: "center",
    gap: 10,
  },
  emptyText: { fontSize: 13.5, color: "#64748b", textAlign: "center", lineHeight: 19 },

  errorTitle: { color: "white", fontSize: 20, fontWeight: "bold", marginTop: 16 },
  errorText: { color: "#94a3b8", fontSize: 14, textAlign: "center", marginTop: 8, lineHeight: 20 },
});
