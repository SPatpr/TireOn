// =============================================================
// Adatfeltöltési fegyelem (compliance) adat-rétege.
//
// A get_driver_compliance() Postgres RPC-t hívja, amely a választott
// ütem (napi/heti/havi) szerint időszakokra bontja a vizsgált ablakot,
// és munkatársanként megadja, hány időszakban volt egyáltalán feltöltés.
//
// A "rendszeresség" mérőszáma tehát NEM a mérések darabszáma, hanem:
//   compliance_rate = aktív időszakok / elvárt időszakok * 100
// Így az számít jól teljesítőnek, aki FOLYAMATOSAN tölt fel, nem az,
// aki egyszer bepótol 40 kereket.
//
// Az RPC csak a cégvezetésnek (owner/admin/manager) felel – sofőr
// hívásra hibát dob, ezt a képernyő "hozzáférés megtagadva" nézetként
// kezeli.
// =============================================================

import { supabase } from "../lib/supabase";

// Ütem-metaadatok. A ragozott alakokat SZÁNDÉKOSAN kiírjuk, nem toldalékot
// fűzünk a tőhöz – a "hét" ragozása eltér a "nap"/"hónap" mintától.
export const CADENCES = [
  {
    key: "daily", label: "Napi", unit: "nap",
    perLabel: "naponta", fromWord: "napból", periodWord: "napon",
    defaultPeriods: 30,
  },
  {
    key: "weekly", label: "Heti", unit: "hét",
    perLabel: "hetente", fromWord: "hétből", periodWord: "héten",
    defaultPeriods: 12,
  },
  {
    key: "monthly", label: "Havi", unit: "hónap",
    perLabel: "havonta", fromWord: "hónapból", periodWord: "hónapban",
    defaultPeriods: 6,
  },
];

export const cadenceMeta = (key) =>
  CADENCES.find((c) => c.key === key) ?? CADENCES[0];

// A Postgres timestamp (időzóna nélküli, UTC) → Date. Safari/Hermes is
// megbízhatóan parse-olja, ha explicit "Z"-vel adjuk át.
const toDate = (value) => {
  if (!value) return null;
  const raw = String(value);
  // Az idősor "bucket"-je csak dátum (2026-08-01), a timestamp-ek teljesek
  const iso = /^\d{4}-\d{2}-\d{2}$/.test(raw)
    ? `${raw}T00:00:00Z`
    : raw.endsWith("Z")
      ? raw
      : `${raw}Z`;
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? null : d;
};

export async function getDriverCompliance(cadence = "daily", periods = null) {
  const { data, error } = await supabase.rpc("get_driver_compliance", {
    p_cadence: cadence,
    p_periods: periods,
  });
  if (error) throw new Error(error.message || "A kimutatás lekérése sikertelen.");

  const totals = data?.totals ?? {};

  return {
    cadence: data?.cadence ?? cadence,
    periods: data?.periods ?? cadenceMeta(cadence).defaultPeriods,
    periodFrom: toDate(data?.period_from),
    periodTo: toDate(data?.period_to),
    totals: {
      staff:        totals.staff ?? 0,
      activeStaff:  totals.active_staff ?? 0,
      silentStaff:  totals.silent_staff ?? 0,
      inspections:  totals.inspections ?? 0,
      avgRate:      totals.avg_compliance_rate ?? 0,
    },
    // A szerver már a leggyengébb teljesítővel kezdve rendezte a listát –
    // szándékosan, mert a vezetőt az érdekli, kinél kell beavatkozni.
    staff: (data?.staff ?? []).map((s) => ({
      id:              s.id,
      name:            s.full_name || "Névtelen munkatárs",
      role:            s.role ?? "driver",
      avatarUrl:       s.avatar_url ?? null,
      phone:           s.phone_number ?? null,
      plate:           s.plate ?? null,
      inspectionCount: s.inspection_count ?? 0,
      activePeriods:   s.active_periods ?? 0,
      expectedPeriods: s.expected_periods ?? 0,
      rate:            s.compliance_rate ?? 0,
      lastUpload:      toDate(s.last_upload),
      daysSinceLast:   s.days_since_last ?? null,
      status:          s.status ?? "critical",
    })),
    timeline: (data?.timeline ?? []).map((t) => ({
      bucket:  toDate(t.bucket),
      count:   t.count ?? 0,
      drivers: t.drivers ?? 0,
    })),
  };
}
