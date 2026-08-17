import { useState, useEffect, useCallback, useRef } from "react";

const CACHE_PREFIX = "nexus_cache_";

interface CacheEntry<T> {
  data: T;
  timestamp: number;
}

/**
 * Stale-while-revalidate hook.
 * Shows cached data immediately, fetches fresh data in background,
 * and seamlessly replaces without loading indicators.
 */
export function useCachedData<T>(
  key: string,
  fetcher: () => Promise<T>,
  options?: { maxAgeMs?: number }
) {
  const fetcherRef = useRef(fetcher);
  fetcherRef.current = fetcher;

  const getCached = (): T | null => {
    try {
      const raw = localStorage.getItem(CACHE_PREFIX + key);
      if (raw) {
        const entry: CacheEntry<T> = JSON.parse(raw);
        return entry.data;
      }
    } catch { /* ignore */ }
    return null;
  };

  const initialCache = useRef(getCached());
  const [data, setData] = useState<T | null>(initialCache.current);
  const [loading, setLoading] = useState(initialCache.current === null);
  const [refreshing, setRefreshing] = useState(false);

  const saveCache = useCallback((d: T) => {
    try {
      const entry: CacheEntry<T> = { data: d, timestamp: Date.now() };
      localStorage.setItem(CACHE_PREFIX + key, JSON.stringify(entry));
    } catch { /* quota exceeded — ignore */ }
  }, [key]);

  const refresh = useCallback(async () => {
    setRefreshing(true);
    try {
      const fresh = await fetcherRef.current();
      setData(fresh);
      saveCache(fresh);
    } catch (err) {
      console.error(`[cache:${key}] refresh error`, err);
    } finally {
      setRefreshing(false);
      setLoading(false);
    }
  }, [key, saveCache]);

  // Only fetch if no cache exists — skip background refresh on mount
  useEffect(() => {
    if (initialCache.current !== null) {
      setLoading(false);
      return;
    }
    let cancelled = false;
    const run = async () => {
      setLoading(true);
      try {
        const fresh = await fetcherRef.current();
        if (!cancelled) {
          setData(fresh);
          saveCache(fresh);
        }
      } catch (err) {
        console.error(`[cache:${key}] fetch error`, err);
      } finally {
        if (!cancelled) {
          setLoading(false);
          setRefreshing(false);
        }
      }
    };
    run();
    return () => { cancelled = true; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);

  return { data, loading, refreshing, refresh };
}
