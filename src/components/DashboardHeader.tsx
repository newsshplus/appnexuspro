import { Moon, Sun, RefreshCw, CheckCircle2, XCircle, Loader2 } from "lucide-react";
import { edgeErrorMessage } from "@/lib/edgeError";
import { magentoResultFailure } from "@/lib/magento-result";
import { syncSalesSheet } from "@/services/salesSheetSync";
import { useState } from "react";
import { useTheme } from "@/hooks/useTheme";
import { useAuth } from "@/hooks/useAuth";
import NotificationsPanel from "@/components/NotificationsPanel";
import { toast } from "@/hooks/use-toast";
import { supabase } from "@/integrations/supabase/client";
import { useSync } from "@/contexts/SyncContext";
import { notifyDataChanged } from "@/lib/data-refresh";
import { AUTO_SYNC_LAST_COMPLETED_KEY, setCacheString } from "@/lib/persistent-cache";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription } from "@/components/ui/dialog";

type JobStatus = "pending" | "running" | "ok" | "error";
type JobLog = { label: string; status: JobStatus; message?: string; ms?: number };

type SyncJob = {
  label: string;
  /** Grava vendas no banco: só admin/gerente/quem tem Upload (os demais apenas leem o que já foi sincronizado). */
  needsUpload?: boolean;
  fn: string;
  body?: Record<string, unknown>;
  paginate?: (data: any, prevBody: Record<string, unknown>) => Record<string, unknown> | null;
  summarize?: (data: any) => string | undefined;
  /** Avisa as telas assim que termina, sem esperar os demais. */
  refreshNow?: boolean;
  // Tarefa executada no navegador (sem Edge Function), ex.: planilha de vendas.
  run?: () => Promise<string>;
};

const MAX_ITERATIONS = 80;

const ymd = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
// Período calculado no momento do clique (início do mês anterior até hoje): cobre virada de mês e pedidos que mudam de status.
const withDates = (body: Record<string, unknown>) => {
  const now = new Date();
  return JSON.parse(JSON.stringify(body).replace(/@FROM/g, ymd(new Date(now.getFullYear(), now.getMonth() - 1, 1))).replace(/@TO/g, ymd(now)));
};

export const SYNC_JOBS: SyncJob[] = [
  {
    label: "Planilha de vendas (Google Sheets)",
    needsUpload: true,
    refreshNow: true,
    fn: "(navegador)",
    run: async () => {
      // Só um usuário por vez consulta o Google Sheets; os demais reaproveitam o resultado já gravado.
      const { data: gate } = await supabase.functions.invoke("sync-coordinator", { body: { key: "sales_sheet", action: "begin", ttl_seconds: 300, force: true } });
      if (gate && gate.run === false) {
        return gate.reason === "fresh"
          ? "já atualizada há poucos minutos por outro usuário (sem nova consulta ao Google)"
          : "outro usuário está atualizando agora; os dados aparecem para todos ao terminar";
      }
      let ok = false;
      try {
        const r = await syncSalesSheet();
        if (!r.ok) throw new Error(r.message);
        ok = true;
        return r.message;
      } finally {
        await supabase.functions.invoke("sync-coordinator", { body: { key: "sales_sheet", action: "end", ok } }).catch(() => undefined);
      }
    },
  },
  {
    label: "Magento — pedidos (mês anterior até hoje)",
    fn: "magento-sync-orders",
    refreshNow: true,
    body: { startDate: "@FROM", endDate: "@TO", currentPage: 1, maxPages: 1 },
    paginate: (data, prev) => (data?.hasMore && data?.nextPage ? { ...prev, currentPage: data.nextPage } : null),
    summarize: (data) => (data?.skipped || data?.cached ? data?.message : data?.count != null ? `${data.count} pedidos no último lote${data.hasMore ? " — continuando" : ""}` : undefined),
  },
  {
    label: "Magento — pedidos, cotações e carrinhos",
    fn: "magento-sync",
    body: { startDate: "@FROM", endDate: "@TO", syncOrders: true, syncQuotes: true },
    softError: true,
    summarize: (data) => (data?.cached ? data?.message : data?.success === false ? data?.error || data?.message : `${data?.ordersCount ?? 0} pedidos, ${data?.quotesCount ?? 0} carrinhos${data?.warning ? `. ${data.warning}` : ""}`),
  },
  {
    label: "Magento — catálogo e estoque",
    fn: "magento-products",
    // Uma página por chamada: o catálogo inteiro de uma vez passava dos 60 s do servidor.
    body: { fetchAll: false, syncPage: true, page: 1, pageSize: 200 },
    paginate: (data, prev) => (Number(data?.total_pages) > Number(prev.page) ? { ...prev, page: Number(prev.page) + 1 } : null),
    summarize: (data) => {
      if (!data?.total_count) return undefined;
      const done = Math.min(Number(data.page) * Number(data.page_size), Number(data.total_count));
      return `${done} de ${data.total_count} produtos${data.stock_unread ? ` (${data.stock_unread} deste lote mantiveram o estoque anterior)` : ""}`;
    },
  },
  {
    label: "Sistema (atualização completa em lotes seguros)",
    fn: "system-auto-sync",
    // Executa o ciclo completo usando apenas o orquestrador do backend.
    body: { force: true, syncAll: true, source: "atualizar-tudo" },
    paginate: (data, prev) => data?.success !== false && data?.hasMore ? prev : null,
    summarize: (data) => {
      if (data?.started || data?.background) return "processamento iniciado em background";
      const results = Array.isArray(data?.results) ? data.results : [];
      if (!results.length) return data?.hasMore ? "ciclo ainda em processamento" : undefined;
      const current = results[results.length - 1];
      const ok = results.filter((r: any) => r.ok).length;
      const bad = results.filter((r: any) => !r.ok).length;
      return `${current?.label || "lote"}: ${ok} OK${bad ? `, ${bad} falha` : ""}${data?.hasMore ? " — continuando" : ""}`;
    },
  },
];

export const runJob = async (job: SyncJob, onUpdate: (patch: Partial<JobLog>) => void) => {
  const started = Date.now();
  let body = withDates(job.body ?? {});
  let lastData: any = null;
  if (job.run) {
    try {
      const message = await job.run();
      onUpdate({ status: "ok", message, ms: Date.now() - started });
    } catch (err: any) {
      onUpdate({ status: "error", message: err?.message || String(err), ms: Date.now() - started });
    }
    return;
  }
  try {
    for (let i = 0; i < MAX_ITERATIONS; i++) {
      console.log(`[Sync] Invoking function: ${job.fn}`, { body });
      const { data, error } = await supabase.functions.invoke(job.fn, { body });
      if (error) throw new Error(await edgeErrorMessage(error));
      const failure = job.fn.startsWith("magento-")
        ? magentoResultFailure(data)
        : data?.error || (data?.success === false ? data?.message || "O servidor não concluiu a atualização." : null);
      if (failure) throw new Error(await edgeErrorMessage({ message: failure }));
      lastData = data;
      onUpdate({
        status: "running",
        message: job.summarize?.(data) || `lote ${i + 1} processado`,
        ms: Date.now() - started,
      });

      if (!job.paginate) break;
      const nextBody = job.paginate(data, body);
      if (!nextBody) break;
      if (i === MAX_ITERATIONS - 1) throw new Error("A atualização atingiu o limite de lotes sem terminar. Execute novamente para continuar; a conclusão ainda não foi confirmada.");
      body = nextBody;
    }

    onUpdate({
      status: "ok",
      message: job.summarize?.(lastData) || "processamento confirmado pelo servidor",
      ms: Date.now() - started,
    });
  } catch (err: any) {
    const message = err?.message || String(err);
    onUpdate({
      status: "error",
      message,
      ms: Date.now() - started,
    });
  }
};

const DashboardHeader = ({ title, subtitle }: { title: string; subtitle: string }) => {
  const { theme, toggleTheme } = useTheme();
  const [refreshing, setRefreshing] = useState(false);
  const [logs, setLogs] = useState<JobLog[]>([]);
  const [logOpen, setLogOpen] = useState(false);
  const { startSync, updateProgress, endSync } = useSync();
  const { canUpload } = useAuth();

  const onRefresh = async () => {
    if (refreshing) return;
    setRefreshing(true);

    // As telas são avisadas assim que a planilha e os pedidos entram, sem esperar catálogo e estoque, e de novo no final.

    const jobs = SYNC_JOBS.filter((j) => canUpload || !j.needsUpload);
    const initial: JobLog[] = jobs.map((j) => ({ label: j.label, status: "pending" }));
    setLogs(initial);
    setLogOpen(true);

    startSync("Iniciando atualização completa do sistema");

    let completed = 0;
    const updateAt = (idx: number, patch: Partial<JobLog>) => {
      setLogs((prev) => {
        const next = [...prev];
        next[idx] = { ...next[idx], ...patch };
        return next;
      });
    };

    const tasks = jobs.map((job, idx) => {
      updateAt(idx, { status: "running" });
      return runJob(job, (patch) => updateAt(idx, patch)).finally(() => {
        completed += 1;
        if (job.refreshNow && completed < jobs.length) notifyDataChanged("sync");
        updateProgress(Math.max(5, Math.round((completed / jobs.length) * 100)));
      });
    });

    try {
      await Promise.allSettled(tasks);
      const completedAt = new Date().toISOString();
      setCacheString(AUTO_SYNC_LAST_COMPLETED_KEY, completedAt);

      notifyDataChanged("sync");

      // Ler estado final para toast (setLogs é assíncrono; usamos updater p/ ler último valor)
      setLogs((prev) => {
        const failed = prev.filter((l) => l.status === "error").length;
        const ok = prev.filter((l) => l.status === "ok").length;
        toast({
          title: failed ? "Atualização com falhas" : "Atualização concluída",
          description: failed
            ? `${failed} disparo com falha. Veja o log de sincronização.`
            : "A atualização completa foi processada em lotes seguros, sem chamadas pesadas diretas pela tela.",
          variant: failed ? "destructive" : undefined,
        });
        return prev;
      });
    } finally {
      endSync();
      setRefreshing(false);
    }
  };

  const iconFor = (s: JobStatus) => {
    if (s === "ok") return <CheckCircle2 className="w-4 h-4 text-emerald-500" />;
    if (s === "error") return <XCircle className="w-4 h-4 text-destructive" />;
    if (s === "running") return <Loader2 className="w-4 h-4 animate-spin text-primary" />;
    return <div className="w-4 h-4 rounded-full border border-muted-foreground/40" />;
  };

  return (
    <>
      <header className="flex items-center justify-between mb-4 sm:mb-10 gap-2 sm:gap-4">
        <div className="min-w-0">
          <h1 className="text-xl sm:text-3xl font-bold tracking-tight text-foreground">{title}</h1>
          <p className="hidden sm:block text-sm text-muted-foreground mt-1.5 font-medium">{subtitle}</p>
        </div>
        <div className="flex shrink-0 items-center gap-1 sm:gap-3 sm:bg-card sm:border sm:border-border sm:p-1.5 rounded-2xl sm:shadow-sm">
          <button
            onClick={onRefresh}
            disabled={refreshing}
            className={`flex items-center gap-2 px-3.5 py-3 sm:py-2 rounded-lg bg-primary text-primary-foreground text-xs font-medium tracking-tight hover:bg-primary/90 disabled:opacity-60 transition-all duration-200 hover-lift ${refreshing ? "animate-pulse-glow" : ""}`}
            title="Sincroniza todos os módulos do sistema"
            aria-label="Atualizar tudo"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${refreshing ? "animate-spin" : ""}`} />
            <span className="hidden sm:inline">{refreshing ? "Sincronizando..." : "Atualizar Tudo"}</span>
          </button>
          {logs.length > 0 && (
            <button
              onClick={() => setLogOpen(true)}
              className="px-2.5 py-2 rounded-lg text-xs text-muted-foreground hover:text-primary hover:bg-secondary transition"
              title="Ver log da última sincronização"
            >
              Log
            </button>
          )}
          <div className="hidden sm:block w-px h-6 bg-border mx-1" />
          <button
            onClick={toggleTheme}
            className="hidden sm:block p-2.5 rounded-xl hover:bg-secondary transition-all duration-300 text-muted-foreground hover:text-primary active:scale-95"
            title={theme === "light" ? "Modo escuro" : "Modo claro"}
          >
            {theme === "light" ? <Moon className="w-5 h-5" /> : <Sun className="w-5 h-5" />}
          </button>
          <div className="hidden sm:block w-px h-6 bg-border mx-1" />
          <NotificationsPanel />
        </div>
      </header>

      <Dialog open={logOpen} onOpenChange={setLogOpen}>
        <DialogContent className="max-w-lg">
          <DialogHeader>
            <DialogTitle>Log de Sincronização</DialogTitle>
            <DialogDescription>
              Pedidos e catálogo são atualizados em lotes. Deixe esta janela aberta até terminar.
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-2 max-h-[60vh] overflow-y-auto">
            {logs.map((log, i) => (
              <div
                key={i}
                className="flex items-start gap-3 p-3 rounded-lg border border-border bg-card/50"
              >
                <div className="mt-0.5">{iconFor(log.status)}</div>
                <div className="flex-1 min-w-0">
                  <div className="text-sm font-medium text-foreground break-words">{log.label}</div>
                  {log.message && (
                    <div
                      className={`text-xs mt-0.5 ${
                        log.status === "error" ? "text-destructive" : "text-muted-foreground"
                      }`}
                    >
                      {log.message}
                    </div>
                  )}
                </div>
                {typeof log.ms === "number" && (
                  <span className="text-[10px] font-mono text-muted-foreground shrink-0">
                    {(log.ms / 1000).toFixed(1)}s
                  </span>
                )}
              </div>
            ))}
          </div>
        </DialogContent>
      </Dialog>
    </>
  );
};

export { DashboardHeader };
export default DashboardHeader;
