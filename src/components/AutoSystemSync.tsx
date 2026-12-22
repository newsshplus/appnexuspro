import { useCallback, useEffect, useRef } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { DATA_CHANGED, lastNotifyAt, notifyDataChanged } from "@/lib/data-refresh";
import { loadAllSales } from "@/lib/shared-sales";
import { edgeErrorMessage } from "@/lib/edgeError";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/hooks/useAuth";
import { useSalesFilter } from "@/hooks/useSalesFilter";
import { useSync } from "@/contexts/SyncContext";
import {
  AUTO_SYNC_LAST_COMPLETED_KEY,
  getCacheStringSync,
  setCacheString,
  listCacheKeysSync,
  removeCacheKey,
} from "@/lib/persistent-cache";

// Auto-sync every 12h
const TWELVE_HOURS_MS = 12 * 60 * 60 * 1000;
const CLIENT_LOCK_KEY = "nexus_auto_sync_client_lock_until";

// Espera juntar a rajada de alterações antes de avisar as telas, e não avisa mais de uma vez por minuto.
const REALTIME_SALES_DEBOUNCE_MS = 8_000;
const REALTIME_SALES_GAP_MS = 60_000;
const REALTIME_WA_DEBOUNCE_MS   = 3_000;
const REALTIME_GOALS_DEBOUNCE_MS = 5_000;
// Alterações que chegam logo após um aviso são o eco do que esta própria aba gravou.
const ECHO_MS = 4_000;
const SHARED_SIG_KEY = "nexus_shared_sync_sig";

/** Horário da última atualização de qualquer setor. Quem não é admin não lê system_settings: pergunta ao servidor. */
const readSharedSignature = async (): Promise<string> => {
  const { data, error } = await supabase.functions.invoke("sync-coordinator", { body: { action: "status" } });
  return error ? "" : String(data?.signature || "");
};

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
  const { filterReady } = useSalesFilter();
  const { startSync, updateProgress, endSync } = useSync();
  const queryClient = useQueryClient();
  const runningRef = useRef(false);

  // Debounce timer refs for realtime triggers
  const salesDebounceRef  = useRef<ReturnType<typeof setTimeout>>();
  const waDebounceRef     = useRef<ReturnType<typeof setTimeout>>();
  const goalsDebounceRef  = useRef<ReturnType<typeof setTimeout>>();

  // React Query do app inteiro: as telas abertas buscam de novo e as outras ficam marcadas para buscar ao abrir.
  useEffect(() => {
    const onChange = (e: Event) => {
      void queryClient.invalidateQueries();
      // Quem atualizou vai trocar de setor em seguida: já deixa as vendas novas baixadas.
      if ((e as CustomEvent).detail?.origin === "sync") void loadAllSales().catch(() => undefined);
    };
    window.addEventListener(DATA_CHANGED, onChange);
    return () => window.removeEventListener(DATA_CHANGED, onChange);
  }, [queryClient]);

  // Cópias antigas das vendas que nenhuma tela lia e ocupavam o armazenamento do navegador.
  useEffect(() => {
    ["warroom_v5_all", "relatorios_sales_v5", ...listCacheKeysSync("warroom_v5_"), ...listCacheKeysSync("relatorios_sales_v5"), ...listCacheKeysSync("relatorios_sales_cache_v4")].forEach(removeCacheKey);
  }, []);

  // ──────────────────────────────────────────────────────────────────────────
  // DADOS COMPARTILHADOS (estilo Power BI): quando QUALQUER usuário atualiza, todos os outros
  // recebem os valores novos sem clicar em nada. Lê só uma "assinatura" leve (horas da última
  // atualização no servidor) e, se mudou, recarrega os caches a partir do banco (sem tocar no Magento).
  // ──────────────────────────────────────────────────────────────────────────
  const sharedBusyRef = useRef(false);
  const checkSharedFreshness = useCallback(async () => {
    if (!user || !accessReady || !filterReady || sharedBusyRef.current || document.hidden) return;
    sharedBusyRef.current = true;
    try {
      const sig = await readSharedSignature();
      if (!sig) return;
      const previous = getCacheStringSync(SHARED_SIG_KEY);
      setCacheString(SHARED_SIG_KEY, sig);
      // Relê só o banco compartilhado (nunca Magento/Google). O atraso evita todos os usuários no mesmo segundo.
      if (previous !== sig) {
        await new Promise((resolve) => setTimeout(resolve, previous ? Math.random() * 5_000 : 500));
        notifyDataChanged("remote");
      }
    } catch (err) {
      console.warn("[shared-sync] verificação ignorada:", err);
    } finally {
      sharedBusyRef.current = false;
    }
  }, [user, accessReady, filterReady]);

  // O que esta aba acabou de sincronizar já está nas telas: guarda o horário para não reler tudo de novo.
  useEffect(() => {
    const onChange = (e: Event) => {
      if ((e as CustomEvent).detail?.origin !== "sync") return;
      void readSharedSignature().then((sig) => { if (sig) setCacheString(SHARED_SIG_KEY, sig); }).catch(() => undefined);
    };
    window.addEventListener(DATA_CHANGED, onChange);
    return () => window.removeEventListener(DATA_CHANGED, onChange);
  }, []);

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

    let started = false;
    try {
      const backendLastSync = await readBackendLastSync();
      if (backendLastSync) setCacheString(AUTO_SYNC_LAST_COMPLETED_KEY, backendLastSync);

      const backendSyncTime = backendLastSync ? Date.parse(backendLastSync) : 0;
      const needsBackendSync = !backendSyncTime || now - backendSyncTime >= TWELVE_HOURS_MS;

      if (needsBackendSync) {
        started = true;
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
        notifyDataChanged("sync");
      } else {
        const localSyncTime = Date.parse(getCacheStringSync(AUTO_SYNC_LAST_COMPLETED_KEY) || "");
        if (!Number.isFinite(localSyncTime) || localSyncTime < backendSyncTime) {
          setCacheString(AUTO_SYNC_LAST_COMPLETED_KEY, backendLastSync!);
        }
      }

    } catch (err) {
      console.warn("[auto-sync] falhou", err);
    } finally {
      if (started) endSync();
      runningRef.current = false;
      setCacheString(CLIENT_LOCK_KEY, String(Date.now() + 10 * 60 * 1000));
    }
  }, [accessReady, filterReady, startSync, updateProgress, endSync, user]);

  // ──────────────────────────────────────────────────────────────────────────
  // REALTIME: watch key tables and trigger targeted refreshes automatically
  // ──────────────────────────────────────────────────────────────────────────
  useEffect(() => {
    if (!user || !accessReady) return;

    // 1. New/updated sales orders → avisa as telas (com espera)
    const salesChannel = supabase
      .channel("nexus-realtime-sales")
      .on("postgres_changes", { event: "*", schema: "public", table: "sales_orders" }, () => {
        const at = Date.now();
        if (at - lastNotifyAt() < ECHO_MS) return;
        clearTimeout(salesDebounceRef.current);
        salesDebounceRef.current = setTimeout(() => {
          if (at > lastNotifyAt()) notifyDataChanged("remote");
        }, Math.max(REALTIME_SALES_DEBOUNCE_MS, lastNotifyAt() + REALTIME_SALES_GAP_MS - at));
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

    // 3. Metas e comissões alteradas por outro usuário
    const onGoals = () => {
      const at = Date.now();
      if (at - lastNotifyAt() < ECHO_MS) return;
      clearTimeout(goalsDebounceRef.current);
      goalsDebounceRef.current = setTimeout(() => { if (at > lastNotifyAt()) notifyDataChanged("remote"); }, REALTIME_GOALS_DEBOUNCE_MS);
    };
    const goalsChannel = supabase
      .channel("nexus-realtime-goals")
      .on("postgres_changes", { event: "*", schema: "public", table: "seller_goals" }, onGoals)
      .on("postgres_changes", { event: "*", schema: "public", table: "commission_rates" }, onGoals)
      .subscribe();

    return () => {
      supabase.removeChannel(salesChannel);
      supabase.removeChannel(waChannel);
      supabase.removeChannel(goalsChannel);
      clearTimeout(salesDebounceRef.current);
      clearTimeout(waDebounceRef.current);
      clearTimeout(goalsDebounceRef.current);
    };
  }, [user, accessReady, queryClient]);

  // ──────────────────────────────────────────────────────────────────────────
  // SCHEDULE: initial boot (10s delay) + every 12h
  // ──────────────────────────────────────────────────────────────────────────
  useEffect(() => {
    if (!user || !accessReady || !filterReady) return;

    const initialTimer = window.setTimeout(() => void runAutoSync(), 10_000);
    const interval = window.setInterval(() => void runAutoSync(), TWELVE_HOURS_MS);

    return () => {
      window.clearTimeout(initialTimer);
      window.clearInterval(interval);
    };
  }, [accessReady, filterReady, runAutoSync, user]);

  return null;
}
