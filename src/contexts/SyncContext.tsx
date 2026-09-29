import React, { createContext, useContext, useState, useCallback, useRef } from "react";

interface SyncState {
  active: boolean;
  progress: number; // 0-100
  label: string;
  itemsProcessed: number;
  itemsTotal: number;
  refreshKey: number;
}

interface SyncContextType {
  sync: SyncState;
  startSync: (label: string, total?: number) => void;
  updateProgress: (pct: number, processed?: number) => void;
  endSync: (message?: string) => void;
}

const defaultSync: SyncState = { active: false, progress: 0, label: "", itemsProcessed: 0, itemsTotal: 0, refreshKey: 0 };

const SyncContext = createContext<SyncContextType>({
  sync: defaultSync,
  startSync: () => {},
  updateProgress: () => {},
  endSync: () => {},
});

export const SyncProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [sync, setSync] = useState<SyncState>(defaultSync);
  const timerRef = useRef<ReturnType<typeof setTimeout>>();
  const refreshKeyRef = useRef(0);

  const startSync = useCallback((label: string, total = 0) => {
    if (timerRef.current) clearTimeout(timerRef.current);
    // O updater do setState precisa ser puro: disparar o evento dentro dele
    // rodava o dispatch durante o render do React, o que fazia paginas
    // chamarem setState durante o render de outro componente.
    const nextKey = refreshKeyRef.current + 1;
    refreshKeyRef.current = nextKey;
    setSync({
      active: true,
      progress: 5,
      label,
      itemsProcessed: 0,
      itemsTotal: total,
      refreshKey: nextKey
    });
    window.dispatchEvent(new CustomEvent('global-data-refresh', { detail: { refreshKey: nextKey } }));
  }, []);

  const updateProgress = useCallback((pct: number, processed = 0) => {
    setSync(prev => ({
      ...prev,
      progress: Math.min(99, Math.max(prev.progress, pct)),
      itemsProcessed: processed || prev.itemsProcessed,
    }));
  }, []);

  const endSync = useCallback((_message?: string) => {
    setSync(prev => ({ ...prev, progress: 100 }));
    // Increased timeout to 3s to avoid premature reset while data is still being written
    timerRef.current = setTimeout(() => {
      setSync(prev => ({ ...defaultSync, refreshKey: prev.refreshKey }));
    }, 3000);
  }, []);

  return (
    <SyncContext.Provider value={{ sync, startSync, updateProgress, endSync }}>
      {children}
    </SyncContext.Provider>
  );
};

export const useSync = () => useContext(SyncContext);
