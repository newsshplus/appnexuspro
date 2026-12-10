import { useState, useEffect, useCallback, useRef } from "react";
import {
  getJsonCache,
  setJsonCache,
  getCacheString,
  setCacheString,
  getGlobalRefreshAt
} from "@/lib/persistent-cache";

const CACHE_PREFIX = "nexus_cache_v5_";
const CACHE_TS_PREFIX = "nexus_cache_v5_ts_";

// Module-level debounce tracker to prevent same-key fetches racing each other
const lastFetchTimestamps: Record<string, number> = {};
const MIN_FETCH_INTERVAL = 500;

/**
 * Stale-while-revalidate hook with persistent storage (IndexedDB + localStorage).
 * Shows cached data immediately, fetches fresh data in background if stale,
 * and seamlessly replaces without loading indicators if data exists.
 */
export function useCachedData<T>(
  key: string,
  fetcher: () => Promise<T>,
  options?: {
    maxAgeMs?: number;
    enabled?: boolean;
    onSuccess?: (data: T) => void;
  }
) {
  const { maxAgeMs = 12 * 60 * 60 * 1000, enabled = true, onSuccess } = options || {};

  const fetcherRef = useRef(fetcher);
  fetcherRef.current = fetcher;
  const onSuccessRef = useRef(onSuccess);
  onSuccessRef.current = onSuccess;

  // Start as true only if there's no cache yet — checked synchronously from memory/localStorage
  const hasSyncCache = (() => {
    try { return !!window?.localStorage?.getItem(CACHE_PREFIX + key); } catch { return false; }
  })();
  const [data, setData] = useState<T | null>(null);
  // Don't show a spinner if we expect to have cached data — show it immediately on mount
  const [loading, setLoading] = useState(!hasSyncCache);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<Error | null>(null);

  const fullKey = CACHE_PREFIX + key;
  const tsKey = CACHE_TS_PREFIX + key;

  const refresh = useCallback(async (force = false, skipDebounce = false) => {
    if (!enabled) return;

    // Debounce: avoid rapid successive fetches for the same key
    const now = Date.now();
    if (!skipDebounce) {
      const lastTs = lastFetchTimestamps[key] || 0;
      if (now - lastTs < MIN_FETCH_INTERVAL && !force) {
        return;
      }
    }
    lastFetchTimestamps[key] = now;

    setRefreshing(true);
    try {
      const fresh = await fetcherRef.current();
      setData(fresh);
      setError(null);

      // Save to persistent cache
      await setJsonCache(fullKey, fresh);
      await setCacheString(tsKey, String(Date.now()));

      onSuccessRef.current?.(fresh);
    } catch (err: any) {
      console.error(`[useCachedData:${key}] refresh error`, err);
      setError(err instanceof Error ? err : new Error(String(err)));
    } finally {
      setRefreshing(false);
      setLoading(false);
    }
  }, [key, fullKey, tsKey, enabled]);

  // Initial load - stale-while-revalidate: show cache immediately, fetch fresh in background
  useEffect(() => {
    if (!enabled) {
      setLoading(false);
      return;
    }

    let isMounted = true;
    let cancelled = false;

    const init = async () => {
      try {
        // 1. Try localStorage first (synchronous, zero latency) for instant paint
        let cached: T | null = null;
        try {
          const raw = window?.localStorage?.getItem(fullKey);
          if (raw) cached = JSON.parse(raw) as T;
        } catch { /* ignore */ }

        // 2. If not in localStorage, check IndexedDB (slower but larger capacity)
        if (!cached) {
          cached = await getJsonCache<T>(fullKey);
        }

        if (isMounted && !cancelled && cached) {
          setData(cached);
          setLoading(false); // paint immediately with cached data
        }

        // 3. Check if stale — fetch in background without blocking the UI
        const timestamp = Number(await getCacheString(tsKey) || 0);
        // Também é velho se foi gravado antes do último "Atualizar Tudo" (vale para telas abertas depois dele).
        const isStale = !timestamp || (Date.now() - timestamp > maxAgeMs) || timestamp < getGlobalRefreshAt();

        if (!cancelled && (isStale || !cached)) {
          await refresh(false, true);
        }
      } catch (err) {
        console.error(`[useCachedData:${key}] init error`, err);
        if (isMounted && !cancelled) await refresh(false, true);
      } finally {
        if (isMounted && !cancelled) setLoading(false);
      }
    };

    init();

    return () => {
      cancelled = true;
      isMounted = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [fullKey, tsKey, enabled, maxAgeMs]);

  // Stable refresh reference that won't change between renders
  const refreshRef = useRef(refresh);
  useEffect(() => {
    refreshRef.current = refresh;
  });

  useEffect(() => {
    const handleGlobalRefresh = () => {
      refreshRef.current(true, true);
    };
    window.addEventListener("global-data-refresh", handleGlobalRefresh);
    window.addEventListener("nexus:force-refresh-all", handleGlobalRefresh);
    return () => {
      window.removeEventListener("global-data-refresh", handleGlobalRefresh);
      window.removeEventListener("nexus:force-refresh-all", handleGlobalRefresh);
    };
  }, []);

  return {
    data,
    loading,
    refreshing,
    error,
    refresh: useCallback(() => refreshRef.current(true), []),
  };
}
