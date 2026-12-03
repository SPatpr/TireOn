// =============================================================
// useVehicleStats – a statisztika-képernyő fő adata
//
// Az időtáv a lekérdezés kulcsának része (range → since). Egyszerű
// memóriabeli cache járművenként + időtávonként: időtáv-váltáskor a
// már látott adat azonnal megjelenik, a háttérben frissül.
// (Tartós cache – C2 – később.)
// =============================================================

import { useCallback, useEffect, useRef, useState } from "react";
import { StatsAccessError, getVehicleStats } from "../api/statsAPI";
import { rangeStart } from "../lib/vehicleStats";
import { normalizeStats } from "../lib/vehicleStatsModel";

const cache = new Map();
export const clearVehicleStatsCache = () => cache.clear();

export default function useVehicleStats(vehicleId, range) {
  const key = `${vehicleId}:${range}`;
  const [state, setState] = useState(() => ({
    data: cache.get(key) ?? null,
    loading: !cache.has(key),
    refreshing: false,
    error: null,
    denied: false,
  }));
  const reqId = useRef(0);

  const load = useCallback(async ({ refresh = false } = {}) => {
    if (vehicleId === null || vehicleId === undefined) return;
    const id = ++reqId.current;
    const cached = cache.get(key) ?? null;
    // Időtáv-váltáskor az előző adat látszik tovább, amíg az új megjön
    // (nincs skeleton-villanás); skeleton csak a legelső betöltésnél.
    setState((s) => ({
      ...s,
      data: cached ?? s.data,
      loading: !cached && !s.data,
      refreshing: refresh,
      error: null,
    }));
    try {
      const raw = await getVehicleStats(vehicleId, rangeStart(range));
      const data = normalizeStats(raw);
      cache.set(key, data);
      if (id === reqId.current) setState({ data, loading: false, refreshing: false, error: null, denied: false });
    } catch (error) {
      if (id !== reqId.current) return;
      setState((s) => ({
        ...s,
        loading: false,
        refreshing: false,
        error,
        denied: error instanceof StatsAccessError,
      }));
    }
  }, [vehicleId, range, key]);

  useEffect(() => {
    load();
  }, [load]);

  const refetch = useCallback(() => load({ refresh: true }), [load]);
  const retry = useCallback(() => load(), [load]);

  return { ...state, refetch, retry };
}
