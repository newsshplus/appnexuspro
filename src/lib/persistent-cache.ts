const MEMORY_CACHE = new Map<string, string>();

const DB_NAME = "nexus-persistent-cache";
const STORE_NAME = "entries";

export const AUTO_SYNC_LAST_COMPLETED_KEY = "nexus_auto_sync_last_completed_at";

const GLOBAL_REFRESH_KEY = "nexus_global_refresh_at";
/** "Atualizar Tudo" terminou: qualquer cache gravado antes deste instante é considerado velho em TODAS as telas (inclusive as que abrirem depois). */
export const markGlobalRefresh = () => { try { window.localStorage.setItem(GLOBAL_REFRESH_KEY, String(Date.now())); } catch { /* ignora */ } };
export const getGlobalRefreshAt = (): number => { try { return Number(window.localStorage.getItem(GLOBAL_REFRESH_KEY) || 0); } catch { return 0; } };

let dbPromise: Promise<IDBDatabase | null> | null = null;

const canUseStorage = () => typeof window !== "undefined";

const openCacheDb = (): Promise<IDBDatabase | null> => {
  if (!canUseStorage() || !("indexedDB" in window)) return Promise.resolve(null);
  if (dbPromise) return dbPromise;

  dbPromise = new Promise((resolve) => {
    const request = window.indexedDB.open(DB_NAME, 1);

    request.onupgradeneeded = () => {
      const db = request.result;
      if (!db.objectStoreNames.contains(STORE_NAME)) db.createObjectStore(STORE_NAME);
    };

    request.onsuccess = () => resolve(request.result);
    request.onerror = () => resolve(null);
    request.onblocked = () => resolve(null);
  });

  return dbPromise;
};

const idbGet = async (key: string): Promise<string | null> => {
  const db = await openCacheDb();
  if (!db) return null;

  return new Promise((resolve) => {
    const tx = db.transaction(STORE_NAME, "readonly");
    const request = tx.objectStore(STORE_NAME).get(key);
    request.onsuccess = () => resolve(typeof request.result === "string" ? request.result : null);
    request.onerror = () => resolve(null);
  });
};

const idbSet = async (key: string, value: string) => {
  const db = await openCacheDb();
  if (!db) return;

  await new Promise<void>((resolve) => {
    const tx = db.transaction(STORE_NAME, "readwrite");
    tx.objectStore(STORE_NAME).put(value, key);
    tx.oncomplete = () => resolve();
    tx.onerror = () => resolve();
    tx.onabort = () => resolve();
  });
};

const idbRemove = async (key: string) => {
  const db = await openCacheDb();
  if (!db) return;

  await new Promise<void>((resolve) => {
    const tx = db.transaction(STORE_NAME, "readwrite");
    tx.objectStore(STORE_NAME).delete(key);
    tx.oncomplete = () => resolve();
    tx.onerror = () => resolve();
    tx.onabort = () => resolve();
  });
};

export const getCacheStringSync = (key: string): string | null => {
  if (MEMORY_CACHE.has(key)) return MEMORY_CACHE.get(key) ?? null;
  if (!canUseStorage()) return null;

  try {
    const value = window.localStorage.getItem(key);
    if (value !== null) MEMORY_CACHE.set(key, value);
    return value;
  } catch {
    return null;
  }
};

export const getCacheString = async (key: string): Promise<string | null> => {
  const syncValue = getCacheStringSync(key);
  if (syncValue !== null) return syncValue;

  const idbValue = await idbGet(key);
  if (idbValue !== null) MEMORY_CACHE.set(key, idbValue);
  return idbValue;
};

export const setCacheString = (key: string, value: string) => {
  MEMORY_CACHE.set(key, value);

  if (canUseStorage()) {
    try {
      window.localStorage.setItem(key, value);
    } catch {
      // IndexedDB keeps large datasets available when localStorage quota is full.
    }
  }

  void idbSet(key, value);
};

export const removeCacheKey = (key: string) => {
  MEMORY_CACHE.delete(key);
  if (canUseStorage()) {
    try {
      window.localStorage.removeItem(key);
    } catch {
      // noop
    }
  }
  void idbRemove(key);
};

export const clearAllCaches = async () => {
  const cachedKeys = Array.from(MEMORY_CACHE.keys()).filter(
    (key) => key !== AUTO_SYNC_LAST_COMPLETED_KEY,
  );
  MEMORY_CACHE.clear();

  if (canUseStorage()) {
    try {
      cachedKeys.forEach((key) => window.localStorage.removeItem(key));
    } catch {
      // IndexedDB is still cleared when localStorage is unavailable.
    }
  }

  const db = await openCacheDb();
  if (!db) return;

  await new Promise<void>((resolve) => {
    const tx = db.transaction(STORE_NAME, "readwrite");
    tx.objectStore(STORE_NAME).clear();
    tx.oncomplete = () => resolve();
    tx.onerror = () => resolve();
    tx.onabort = () => resolve();
  });
};

export const getJsonCacheSync = <T,>(key: string): T | null => {
  const raw = getCacheStringSync(key);
  if (!raw) return null;

  try {
    return JSON.parse(raw) as T;
  } catch {
    removeCacheKey(key);
    return null;
  }
};

export const getJsonCache = async <T,>(key: string): Promise<T | null> => {
  const raw = await getCacheString(key);
  if (!raw) return null;

  try {
    return JSON.parse(raw) as T;
  } catch {
    removeCacheKey(key);
    return null;
  }
};

export const setJsonCache = (key: string, value: unknown) => {
  setCacheString(key, JSON.stringify(value));
};

export const listCacheKeysSync = (prefix: string): string[] => {
  const keys = new Set<string>();
  MEMORY_CACHE.forEach((_, key) => {
    if (key.startsWith(prefix)) keys.add(key);
  });

  if (canUseStorage()) {
    try {
      for (let i = 0; i < window.localStorage.length; i++) {
        const key = window.localStorage.key(i);
        if (key?.startsWith(prefix)) keys.add(key);
      }
    } catch {
      // noop
    }
  }

  return Array.from(keys);
};

export const isCacheOlderThanLastAutoSync = (cacheTsKey: string): boolean => {
  const lastAutoSync = getCacheStringSync(AUTO_SYNC_LAST_COMPLETED_KEY);
  if (!lastAutoSync) return false;

  const syncTime = Date.parse(lastAutoSync);
  if (!Number.isFinite(syncTime)) return false;

  const cacheTs = Number(getCacheStringSync(cacheTsKey) || 0);
  return !cacheTs || cacheTs < syncTime;
};