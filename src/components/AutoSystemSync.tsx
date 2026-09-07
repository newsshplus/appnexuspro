import { useCallback, useEffect, useMemo, useRef } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/hooks/useAuth";
import { useSalesFilter } from "@/hooks/useSalesFilter";
import { useSync } from "@/contexts/SyncContext";
import {
  AUTO_SYNC_LAST_COMPLETED_KEY,
  getCacheStringSync,
  setCacheString,
  setJsonCache,
} from "@/lib/persistent-cache";

const ONE_HOUR_MS = 60 * 60 * 1000;
const FOUR_HOURS_MS = 4 * 60 * 60 * 1000;
const CLIENT_LOCK_KEY = "nexus_auto_sync_client_lock_until";
const RELATORIOS_CACHE_KEY = "relatorios_sales_v5";
const RELATORIOS_CACHE_TS_KEY = "relatorios_sales_v5_ts";
const SALES_SELECT_FIELDS = "id,numero_pedido,data_pedido,vendedora,cliente,sku,descricao,quantidade,valor_unitario,valor_total,valor_sem_frete,valor_frete,status,empresa,canal,estado,cidade,forma_pagto,categoria,matriz_filial,tipo_cliente,icms_uf_destino";

interface SalesOrderCacheRow {
  id: string;
  numero_pedido: string;
  data_pedido: string;
  vendedora: string;
  cliente: string;
  sku?: string | null;
  descricao?: string | null;
  quantidade?: number | null;
  valor_unitario?: number | null;
  valor_total: number;
  valor_sem_frete: number;
  valor_frete: number;
  status: string;
  empresa: string;
  canal: string;
  estado: string;
  cidade: string;
  forma_pagto: string;
  categoria: string;
  matriz_filial: string;
  tipo_cliente: string;
  icms_uf_destino: number;
}

const readBackendLastSync = async (): Promise<string | null> => {
  const { data } = await (supabase as any)
    .from("system_settings")
    .select("value")
    .eq("key", "system_auto_sync_last_completed_at")
    .maybeSingle();

  return data?.value || null;
};

export default function AutoSystemSync() {
  const { user, accessReady } = useAuth();
  const { filterSales, canSeeAll, allowedSellers, filterReady } = useSalesFilter();
  const { startSync, updateProgress, endSync } = useSync();
  const queryClient = useQueryClient();
  const runningRef = useRef(false);

  const allowedScopeKey = useMemo(() => {
    if (canSeeAll) return "all";
    return (allowedSellers || []).map((seller) => seller.trim().toLowerCase()).sort().join("|") || "none";
  }, [canSeeAll, allowedSellers]);

  const refreshSalesCaches = useCallback(async () => {
    if (!filterReady) return;

    startSync("Atualizando cache de vendas");
    try {
      const allRows: SalesOrderCacheRow[] = [];
      let from = 0;
      let batchCount = 0;

      while (true) {
        const { data, error } = await supabase
          .from("sales_orders")
          .select(SALES_SELECT_FIELDS)
          .range(from, from + 999);

        if (error) throw error;
        if (!data || data.length === 0) break;

        allRows.push(...(data as SalesOrderCacheRow[]));
        from += 1000;
        batchCount++;
        updateProgress(Math.min(90, batchCount * 20), allRows.length);
        if (data.length < 1000) break;
      }

      const filtered = filterSales(allRows);
      const nowTs = String(Date.now());
      const warRoomCacheKey = `warroom_v5_${allowedScopeKey}`;
      const warRoomCacheTsKey = `warroom_v5_ts_${allowedScopeKey}`;

      setJsonCache(warRoomCacheKey, filtered);
      setCacheString(warRoomCacheTsKey, nowTs);
      setJsonCache(RELATORIOS_CACHE_KEY, filtered);
      setCacheString(RELATORIOS_CACHE_TS_KEY, nowTs);
      setCacheString("rel_vendedoras", JSON.stringify([...new Set(filtered.map((d) => d.vendedora).filter(Boolean))]));

      // Payment, Goals, and Comission data often depend on same Sales records but usually for specific months.
      // We don't force-refresh every possible month key here to avoid massive IO,
      // but the general update event below will trigger individual page reloads if they are mounted.

      window.dispatchEvent(new CustomEvent("nexus:sales-cache-updated"));
      await queryClient.invalidateQueries();
      updateProgress(100, filtered.length);
    } finally {
      endSync();
    }
  }, [allowedScopeKey, endSync, filterReady, filterSales, queryClient, startSync, updateProgress]);

  const runAutoSync = useCallback(async () => {
    if (!user || !accessReady || !filterReady || runningRef.current) return;

    const now = Date.now();
    const lockUntil = Number(getCacheStringSync(CLIENT_LOCK_KEY) || 0);
    if (lockUntil > now) return;

    runningRef.current = true;
    setCacheString(CLIENT_LOCK_KEY, String(now + 20 * 60 * 1000));

    try {
      const backendLastSync = await readBackendLastSync();
      if (backendLastSync) setCacheString(AUTO_SYNC_LAST_COMPLETED_KEY, backendLastSync);

      const backendSyncTime = backendLastSync ? Date.parse(backendLastSync) : 0;
      const localSyncTime = Date.parse(getCacheStringSync(AUTO_SYNC_LAST_COMPLETED_KEY) || "");
      const needsBackendSync = !backendSyncTime || now - backendSyncTime >= FOUR_HOURS_MS;

      if (needsBackendSync) {
        startSync("Sincronização automática do sistema", 4);
        // Fire-and-forget seguro: dispara apenas um lote por vez no orquestrador.
        // O ciclo completo avança no backend sem manter uma requisição longa aberta.
        void supabase.functions
          .invoke("system-auto-sync", { body: { source: "client" } })
          .then(({ data }) => {
            const completedAt = (data as any)?.completedAt;
            if (completedAt) setCacheString(AUTO_SYNC_LAST_COMPLETED_KEY, completedAt);
            window.dispatchEvent(new CustomEvent("nexus:system-sync-completed"));
          })
          .catch((err) => {
            console.info("[auto-sync] timeout do cliente, backend segue processando", err?.message);
          });
      } else if (!Number.isFinite(localSyncTime) || localSyncTime < backendSyncTime) {
        setCacheString(AUTO_SYNC_LAST_COMPLETED_KEY, backendLastSync!);
      }

      await refreshSalesCaches();
    } catch (err) {
      console.warn("[auto-sync] falhou", err);
    } finally {
      runningRef.current = false;
      setCacheString(CLIENT_LOCK_KEY, String(Date.now() + 10 * 60 * 1000));
    }
  }, [accessReady, filterReady, refreshSalesCaches, startSync, user]);

  useEffect(() => {
    if (!user || !accessReady || !filterReady) return;

    const initialTimer = window.setTimeout(() => void runAutoSync(), 10_000);
    const interval = window.setInterval(() => void runAutoSync(), FOUR_HOURS_MS);
    const refreshAfterManualSync = () => void refreshSalesCaches();
    window.addEventListener("nexus:system-sync-completed", refreshAfterManualSync);

    return () => {
      window.clearTimeout(initialTimer);
      window.clearInterval(interval);
      window.removeEventListener("nexus:system-sync-completed", refreshAfterManualSync);
    };
  }, [accessReady, filterReady, refreshSalesCaches, runAutoSync, user]);

  return null;
}