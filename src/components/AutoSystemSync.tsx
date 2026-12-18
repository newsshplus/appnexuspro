import { useCallback, useEffect, useMemo, useRef } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { edgeErrorMessage } from "@/lib/edgeError";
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

// Auto-sync every 12h
const TWELVE_HOURS_MS = 12 * 60 * 60 * 1000;
const CLIENT_LOCK_KEY = "nexus_auto_sync_client_lock_until";

// Keys kept in sync with WarRoomPage/RelatoriosPage fetchers
const RELATORIOS_CACHE_KEY = "relatorios_sales_v5";
const RELATORIOS_CACHE_TS_KEY = "relatorios_sales_v5_ts";

// Debounce constants for realtime smart-triggers
const REALTIME_SALES_DEBOUNCE_MS = 8_000;   // batch rapid inserts
const REALTIME_WA_DEBOUNCE_MS   = 3_000;
const REALTIME_GOALS_DEBOUNCE_MS = 5_000;

const SALES_SELECT_FIELDS =
  "id,numero_pedido,data_pedido,vendedora,cliente,sku,descricao,quantidade," +
  "valor_unitario,valor_total,valor_sem_frete,valor_frete,status,empresa," +
  "canal,estado,cidade,forma_pagto,categoria,matriz_filial,tipo_cliente,icms_uf_destino";

interface SalesOrderCacheRow {
  id: string; numero_pedido: string; data_pedido: string; vendedora: string;
  cliente: string; sku?: string | null; descricao?: string | null;
  quantidade?: number | null; valor_unitario?: number | null;
  valor_total: number; valor_sem_frete: number; valor_frete: number;
  status: string; empresa: string; canal: string; estado: string;
  cidade: string; forma_pagto: string; categoria: string;
  matriz_filial: string; tipo_cliente: string; icms_uf_destino: number;
}

const readBackendLastSync = async (): Promise<string | null> => {
  const { data } = await (supabase as any)
    .from("system_settings").select("value")
    .eq("key", "system_auto_sync_last_completed_at").maybeSingle();
  return data?.value || null;
};

const waitForBackendSync = async (
  previousTimestamp: string | null,
  timeoutMs = 120_000,
  intervalMs = 5_000,
): Promise<boolean> => {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    await new Promise(resolve => setTimeout(resolve, intervalMs));
    const current = await readBackendLastSync();
    if (current && current !== previousTimestamp) return true;
  }
  return false;
};

export default function AutoSystemSync() {
  const { user, accessReady } = useAuth();
  const { filterSales, canSeeAll, allowedSellers, filterReady } = useSalesFilter();
  const { startSync, updateProgress, endSync } = useSync();
  const queryClient = useQueryClient();
  const runningRef = useRef(false);

  // Debounce timer refs for realtime triggers
  const salesDebounceRef  = useRef<ReturnType<typeof setTimeout>>();
  const waDebounceRef     = useRef<ReturnType<typeof setTimeout>>();
  const goalsDebounceRef  = useRef<ReturnType<typeof setTimeout>>();

  const allowedScopeKey = useMemo(() => {
    if (canSeeAll) return "all";
    return (allowedSellers || []).map((s) => s.trim().toLowerCase()).sort().join("|") || "none";
  }, [canSeeAll, allowedSellers]);

  // ──────────────────────────────────────────────────────────────────────────
  // CORE: rebuild the sales cache from DB and broadcast to all pages
  // ──────────────────────────────────────────────────────────────────────────
  const refreshSalesCaches = useCallback(async () => {
    if (!filterReady) return;

    startSync("Atualizando cache de vendas");
    try {
      await new Promise(resolve => setTimeout(resolve, 2000));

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

        allRows.push(...(data as unknown as SalesOrderCacheRow[]));
        from += 1000;
        batchCount++;
        updateProgress(Math.min(85, batchCount * 20), allRows.length);
        await new Promise((resolve) => setTimeout(resolve, 0)); // respiro p/ o navegador (menu e toques continuam responsivos no celular)
        if (data.length < 1000) break;
      }

      await new Promise((resolve) => setTimeout(resolve, 0));
      const filtered = filterSales(allRows);
      await new Promise((resolve) => setTimeout(resolve, 0));
      const nowTs = String(Date.now());
      const warRoomCacheKey = `warroom_v5_${allowedScopeKey}`;

      setJsonCache(warRoomCacheKey, filtered);
      setCacheString(`warroom_v5_ts_${allowedScopeKey}`, nowTs);
      setJsonCache(RELATORIOS_CACHE_KEY, filtered);
      setCacheString(RELATORIOS_CACHE_TS_KEY, nowTs);
      setCacheString("rel_vendedoras", JSON.stringify(
        [...new Set(filtered.map((d) => d.vendedora).filter(Boolean))]
      ));

      window.dispatchEvent(new CustomEvent("nexus:sales-cache-updated"));
      updateProgress(100, filtered.length);
    } finally {
      endSync();
    }
  }, [allowedScopeKey, endSync, filterReady, filterSales, queryClient, startSync, updateProgress]);

  // ──────────────────────────────────────────────────────────────────────────
  // HELPER: invalidate auxiliary caches (metas, transportadoras, whatsapp…)
  // so all pages reload their own data on next access
  // ──────────────────────────────────────────────────────────────────────────
  const invalidateAuxCaches = useCallback(() => {
    // React Query caches — every page that queries these will re-fetch
    queryClient.invalidateQueries({ queryKey: ["seller-goals"] });
    queryClient.invalidateQueries({ queryKey: ["commission-rates"] });
    queryClient.invalidateQueries({ queryKey: ["magento-orders"] });
    queryClient.invalidateQueries({ queryKey: ["freight-records"] });
    queryClient.invalidateQueries({ queryKey: ["abandoned-carts"] });
    queryClient.invalidateQueries({ queryKey: ["whatsapp-inboxes"] });
    queryClient.invalidateQueries({ queryKey: ["whatsapp-messages"] });
    queryClient.invalidateQueries({ queryKey: ["sales-orders"] });
    queryClient.invalidateQueries({ queryKey: ["transportadoras"] });
    queryClient.invalidateQueries({ queryKey: ["nf-records"] });
    queryClient.invalidateQueries({ queryKey: ["ai-models"] });

    // useCachedData persistent caches — bump the timestamp so they re-fetch on next read
    // Each page uses keys like "nexus_cache_v5_<key>_ts"
    const staleTs = String(0); // force stale
    const auxKeys = [
      "metas_page", "relatorio_pagamento", "warroom_goals",
      "seller_goals_all", "commission_rates",
      "freight_sheet", "transportadoras_catalog",
      "whatsapp_inbox", "abandoned_carts",
    ];
    auxKeys.forEach(k => setCacheString(`nexus_cache_v5_ts_${k}`, staleTs));

    // Broadcast so any page currently open refreshes immediately
    window.dispatchEvent(new CustomEvent("nexus:force-refresh-all"));
    window.dispatchEvent(new CustomEvent("global-data-refresh"));
  }, [queryClient]);

  // ──────────────────────────────────────────────────────────────────────────
  // DADOS COMPARTILHADOS (estilo Power BI): quando QUALQUER usuário atualiza, todos os outros
  // recebem os valores novos sem clicar em nada. Lê só uma "assinatura" leve (horas da última
  // atualização no servidor) e, se mudou, recarrega os caches a partir do banco (sem tocar no Magento).
  // ──────────────────────────────────────────────────────────────────────────
  const SHARED_SIG_KEY = "nexus_shared_sync_sig";
  const sharedBusyRef = useRef(false);
  const checkSharedFreshness = useCallback(async () => {
    if (!user || !accessReady || !filterReady || sharedBusyRef.current || document.hidden) return;
    sharedBusyRef.current = true;
    try {
      const { data } = await (supabase as any)
        .from("system_settings").select("key,value")
        .or("key.eq.system_auto_sync_last_completed_at,key.like.sync_guard_%_last_at");
      const sig = (data || []).map((r: any) => `${r.key}=${r.value}`).sort().join("|");
      if (!sig) return;
      const previous = getCacheStringSync(SHARED_SIG_KEY);
      setCacheString(SHARED_SIG_KEY, sig);
      // Primeira abertura neste aparelho (sem assinatura local) ou atualização feita por outro usuário/PC:
      // recarrega SÓ do banco compartilhado (nunca chama Magento/Google), então abrir o sistema já mostra os valores mais recentes.
      if (previous !== sig) {
        // Atraso aleatório: evita que todos os usuários recarreguem o banco no mesmo segundo.
        await new Promise((resolve) => setTimeout(resolve, previous ? Math.random() * 15_000 : 500));
        invalidateAuxCaches();
        await refreshSalesCaches();
      }
    } catch (err) {
      console.warn("[shared-sync] verificação ignorada:", err);
    } finally {
      sharedBusyRef.current = false;
    }
  }, [user, accessReady, filterReady, invalidateAuxCaches, refreshSalesCaches]);

  useEffect(() => {
    if (!user || !accessReady || !filterReady) return;
    void checkSharedFreshness();
    const timer = setInterval(() => void checkSharedFreshness(), 60_000);
    const onVisible = () => { if (!document.hidden) void checkSharedFreshness(); };
    document.addEventListener("visibilitychange", onVisible);
    window.addEventListener("focus", onVisible);
    return () => {
      clearInterval(timer);
      document.removeEventListener("visibilitychange", onVisible);
      window.removeEventListener("focus", onVisible);
    };
  }, [user, accessReady, filterReady, checkSharedFreshness]);

  // ──────────────────────────────────────────────────────────────────────────
  // MAIN AUTO-SYNC CYCLE
  // ──────────────────────────────────────────────────────────────────────────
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
      const needsBackendSync = !backendSyncTime || now - backendSyncTime >= TWELVE_HOURS_MS;

      if (needsBackendSync) {
        startSync("Sincronização automática do sistema", 4);
        const previousTimestamp = backendLastSync;

        try {
          const { data, error } = await supabase.functions.invoke("system-auto-sync", {
            body: { source: "client" },
          });
          if (error) throw new Error(await edgeErrorMessage(error));
          if (data?.error || data?.success === false) throw new Error(data?.error || data?.message || "Atualização automática não confirmada.");
          const completedAt = (data as any)?.completedAt;
          if (completedAt) setCacheString(AUTO_SYNC_LAST_COMPLETED_KEY, completedAt);
        } catch (err: any) {
          const msg = err?.message || "";
          const isTimeout = /timeout|abort|504|gateway/i.test(msg);
          if (isTimeout) {
            console.info("[auto-sync] client timeout, polling backend...");
            updateProgress(30);
            const finished = await waitForBackendSync(previousTimestamp, 120_000, 5_000);
            if (finished) {
              const newTs = await readBackendLastSync();
              if (newTs) setCacheString(AUTO_SYNC_LAST_COMPLETED_KEY, newTs);
            } else {
              throw err;
            }
          } else {
            throw err;
          }
        }

        updateProgress(50);
        window.dispatchEvent(new CustomEvent("nexus:system-sync-completed"));
      } else {
        const localSyncTime = Date.parse(getCacheStringSync(AUTO_SYNC_LAST_COMPLETED_KEY) || "");
        if (!Number.isFinite(localSyncTime) || localSyncTime < backendSyncTime) {
          setCacheString(AUTO_SYNC_LAST_COMPLETED_KEY, backendLastSync!);
        }
      }

      await refreshSalesCaches();
      invalidateAuxCaches();
    } catch (err) {
      console.warn("[auto-sync] falhou", err);
    } finally {
      runningRef.current = false;
      setCacheString(CLIENT_LOCK_KEY, String(Date.now() + 10 * 60 * 1000));
    }
  }, [accessReady, filterReady, refreshSalesCaches, invalidateAuxCaches, startSync, updateProgress, user]);

  // ──────────────────────────────────────────────────────────────────────────
  // REALTIME: watch key tables and trigger targeted refreshes automatically
  // ──────────────────────────────────────────────────────────────────────────
  useEffect(() => {
    if (!user || !accessReady) return;

    // 1. New/updated sales orders → rebuild sales cache (debounced)
    const salesChannel = supabase
      .channel("nexus-realtime-sales")
      .on("postgres_changes", { event: "*", schema: "public", table: "sales_orders" }, () => {
        clearTimeout(salesDebounceRef.current);
        salesDebounceRef.current = setTimeout(() => {
          console.info("[realtime] sales_orders changed → rebuilding cache");
          void refreshSalesCaches();
        }, REALTIME_SALES_DEBOUNCE_MS);
      })
      .subscribe();

    // 2. WhatsApp messages → notify inbox pages
    const waChannel = supabase
      .channel("nexus-realtime-whatsapp")
      .on("postgres_changes", { event: "INSERT", schema: "public", table: "whatsapp_messages" }, () => {
        clearTimeout(waDebounceRef.current);
        waDebounceRef.current = setTimeout(() => {
          console.info("[realtime] whatsapp_messages new message");
          queryClient.invalidateQueries({ queryKey: ["whatsapp-messages"] });
          queryClient.invalidateQueries({ queryKey: ["whatsapp-inboxes"] });
          window.dispatchEvent(new CustomEvent("nexus:whatsapp-new-message"));
        }, REALTIME_WA_DEBOUNCE_MS);
      })
      .subscribe();

    // 3. Seller goals / commission rates → invalidate metas/pagamento caches
    const goalsChannel = supabase
      .channel("nexus-realtime-goals")
      .on("postgres_changes", { event: "*", schema: "public", table: "seller_goals" }, () => {
        clearTimeout(goalsDebounceRef.current);
        goalsDebounceRef.current = setTimeout(() => {
          console.info("[realtime] seller_goals changed");
          queryClient.invalidateQueries({ queryKey: ["seller-goals"] });
          setCacheString("nexus_cache_v5_ts_metas_page", String(0));
          setCacheString("nexus_cache_v5_ts_relatorio_pagamento", String(0));
          window.dispatchEvent(new CustomEvent("global-data-refresh"));
        }, REALTIME_GOALS_DEBOUNCE_MS);
      })
      .on("postgres_changes", { event: "*", schema: "public", table: "commission_rates" }, () => {
        clearTimeout(goalsDebounceRef.current);
        goalsDebounceRef.current = setTimeout(() => {
          console.info("[realtime] commission_rates changed");
          queryClient.invalidateQueries({ queryKey: ["commission-rates"] });
          setCacheString("nexus_cache_v5_ts_metas_page", String(0));
          window.dispatchEvent(new CustomEvent("global-data-refresh"));
        }, REALTIME_GOALS_DEBOUNCE_MS);
      })
      .subscribe();

    return () => {
      supabase.removeChannel(salesChannel);
      supabase.removeChannel(waChannel);
      supabase.removeChannel(goalsChannel);
      clearTimeout(salesDebounceRef.current);
      clearTimeout(waDebounceRef.current);
      clearTimeout(goalsDebounceRef.current);
    };
  }, [user, accessReady, queryClient, refreshSalesCaches]);

  // ──────────────────────────────────────────────────────────────────────────
  // SCHEDULE: initial boot (10s delay) + every 12h
  // Also listen for manual "system-sync-completed" to rebuild caches
  // ──────────────────────────────────────────────────────────────────────────
  useEffect(() => {
    if (!user || !accessReady || !filterReady) return;

    const initialTimer = window.setTimeout(() => void runAutoSync(), 10_000);
    const interval = window.setInterval(() => void runAutoSync(), TWELVE_HOURS_MS);

    const onSystemSyncCompleted = () => void refreshSalesCaches();
    window.addEventListener("nexus:system-sync-completed", onSystemSyncCompleted);

    // Nao escutar "nexus:force-refresh-all" aqui: esse evento e emitido pela
    // propria invalidateAuxCaches(), e reagir a ele causava recursao infinita
    // (Maximum call stack size exceeded). Quem precisa reagir sao os hooks
    // useCachedData das paginas, que ja escutam o evento.

    return () => {
      window.clearTimeout(initialTimer);
      window.clearInterval(interval);
      window.removeEventListener("nexus:system-sync-completed", onSystemSyncCompleted);
    };
  }, [accessReady, filterReady, refreshSalesCaches, runAutoSync, invalidateAuxCaches, user]);

  return null;
}
