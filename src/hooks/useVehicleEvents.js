// =============================================================
// useVehicleEvents – lapozott idővonal (10-esével)
//
// Időtáv- vagy szűrőváltáskor újraindul (az első 10 elem); a
// loadMore a következő 10-et kéri le offsettel és hozzáfűzi.
// =============================================================

import { useCallback, useEffect, useRef, useState } from "react";
import { getVehicleEvents } from "../api/statsAPI";
import { rangeStart } from "../lib/vehicleStats";

export const EVENT_PAGE = 10;

const EMPTY_COUNTS = { all: 0, inspection: 0, mount: 0, rotation: 0, damage: 0 };

export default function useVehicleEvents(vehicleId, range, filter, { enabled = true } = {}) {
  const [state, setState] = useState({ items: [], counts: EMPTY_COUNTS, total: 0, loading: false, error: null });
  const reqId = useRef(0);
  const itemsRef = useRef([]);

  const fetchPage = useCallback(async (offset) => {
    const id = ++reqId.current;
    setState((s) => ({ ...s, loading: true, error: null }));
    try {
      const res = await getVehicleEvents(vehicleId, {
        since: rangeStart(range), type: filter, limit: EVENT_PAGE, offset,
      });
      if (id !== reqId.current) return;
      const items = offset === 0 ? res.items : [...itemsRef.current, ...res.items];
      itemsRef.current = items;
      setState({ items, counts: res.counts, total: res.total, loading: false, error: null });
    } catch (error) {
      if (id === reqId.current) setState((s) => ({ ...s, loading: false, error }));
    }
  }, [vehicleId, range, filter]);

  useEffect(() => {
    if (!enabled || vehicleId === null || vehicleId === undefined) return;
    itemsRef.current = [];
    fetchPage(0);
  }, [fetchPage, enabled, vehicleId]);

  const loadMore = useCallback(() => {
    if (state.loading || itemsRef.current.length >= state.total) return;
    fetchPage(itemsRef.current.length);
  }, [fetchPage, state.loading, state.total]);

  const reload = useCallback(() => {
    itemsRef.current = [];
    return fetchPage(0);
  }, [fetchPage]);

  return {
    ...state,
    exhausted: state.items.length >= state.total,
    loadMore,
    reload,
  };
}
