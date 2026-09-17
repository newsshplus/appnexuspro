import { useState, useEffect, useCallback, useRef } from "react";
import {
  getJsonCache,
  setJsonCache,
  getCacheString,
  setCacheString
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

  const [data, setData] = useState<T | null>(null);
  const [loading, setLoading] = useState(true);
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

  // Initial load - only run once on mount
  useEffect(() => {
    if (!enabled) {
      setLoading(false);
      return;
    }

    let isMounted = true;
    let cancelled = false;

    const init = async () => {
      setLoading(true);

      try {
        // 1. Try to get from persistent cache
        const cached = await getJsonCache<T>(fullKey);
        const timestamp = Number(await getCacheString(tsKey) || 0);

        if (isMounted && !cancelled && cached) {
          setData(cached);
          setLoading(false);
        }

        // 2. Decide if we need to fetch fresh data
        const isStale = !timestamp || (Date.now() - timestamp > maxAgeMs);

        if (!cancelled && (isStale || !cached)) {
          // Use debounce skip=false but only if not already fetching
          await refresh();
        }
      } catch (err) {
        console.error(`[useCachedData:${key}] init error`, err);
        if (isMounted && !cancelled) await refresh();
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
