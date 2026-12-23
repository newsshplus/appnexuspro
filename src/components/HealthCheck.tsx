import { readAuto, readReach } from "@/hooks/useRotation";
import { useState, useEffect } from "react";
import { supabase } from "@/integrations/supabase/client";
import { edgeAuthHeaders, edgeFunctionUrl } from "@/integrations/supabase/config";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { CheckCircle2, XCircle, Loader2, RefreshCw, AlertTriangle } from "lucide-react";
import { Button } from "@/components/ui/button";
import { DB_REQUIREMENTS, readProbe } from "@/lib/db-requirements";

interface CheckResult {
  name: string;
  status: "ok" | "error" | "warning" | "pending";
  message: string;
  duration?: number;
}

const CRITICAL_TABLES = [
  "system_settings",
  "sales_orders",
  "seller_goals",
  "commission_rates",
  "seller_assignments",
  "ai_tokens",
  "user_roles",
  "profiles",
];

const CRITICAL_FUNCTIONS = [
  "system-auto-sync",
  "analyze-sales",
  "magento-sync-orders",
  "magento-sync",
  "magento-products",
  "sync-ai-models",
  "sync-freight-sheet",
  "analyze-goals",
  "check-product-links",
];

export function HealthCheck() {
  const [results, setResults] = useState<CheckResult[]>([]);
  const [running, setRunning] = useState(false);
  const [summary, setSummary] = useState<{ ok: number; error: number; warning: number }>({
    ok: 0,
    error: 0,
    warning: 0,
  });

  const runChecks = async () => {
    setRunning(true);
    setResults([]);
    const newResults: CheckResult[] = [];

    // 1. Check tables accessibility
    for (const table of CRITICAL_TABLES) {
      const start = Date.now();
      try {
        const { data, error } = await (supabase as any).from(table).select("*").limit(1);
        const duration = Date.now() - start;

        if (error) {
          if (error.code === "PGRST116" || error.message?.includes("no rows")) {
            newResults.push({
              name: `Table: ${table}`,
              status: "warning",
              message: "Acessível mas vazia",
              duration,
            });
          } else {
            newResults.push({
              name: `Table: ${table}`,
              status: "error",
              message: error.message || "Acesso negado",
              duration,
            });
          }
        } else {
          newResults.push({
            name: `Table: ${table}`,
            status: "ok",
            message: `${data?.length ?? 0} registros`,
            duration,
          });
        }
      } catch (e: any) {
        newResults.push({
          name: `Table: ${table}`,
          status: "error",
          message: e?.message || "Erro desconhecido",
          duration: Date.now() - start,
        });
      }
      setResults([...newResults]);
    }

    // 2. Check Edge Functions
    const accessToken = (await supabase.auth.getSession()).data.session?.access_token;
    for (const fn of CRITICAL_FUNCTIONS) {
      const start = Date.now();
      try {
        const controller = new AbortController();
        const timeoutId = setTimeout(() => controller.abort(), 5000);

        const response = await fetch(
          edgeFunctionUrl(fn),
          {
            method: "POST",
            // Com a autenticação obrigatória nas funções, a sonda precisa do token do usuário logado.
            headers: { ...edgeAuthHeaders({ "Content-Type": "application/json", "x-health-check": "1" }), ...(accessToken ? { Authorization: `Bearer ${accessToken}` } : {}) },
            body: JSON.stringify({}),
            signal: controller.signal,
          }
        );

        clearTimeout(timeoutId);
        const duration = Date.now() - start;

        // Função respondendo 500 com "could not find an appropriate entrypoint"
        // = código não implantado no self-hosted (não é problema de credencial).
        const probe = await response.clone().text().catch(() => "");
        if (/could not find an appropriate entrypoint|InvalidWorkerCreation/i.test(probe)) {
          newResults.push({
            name: `Function: ${fn}`,
            status: "error",
            message: "Não implantada no self-hosted (sem entrypoint)",
            duration,
          });
        } else if (response.status === 404) {
          newResults.push({
            name: `Function: ${fn}`,
            status: "error",
            message: "Não deployada (404)",
            duration,
          });
        } else if (response.status === 403) {
          newResults.push({
            name: `Function: ${fn}`,
            status: "error",
            message: "Acesso negado (403)",
            duration,
          });
        } else if (response.ok) {
          newResults.push({
            name: `Function: ${fn}`,
            status: "ok",
            message: `OK (${response.status})`,
            duration,
          });
        } else {
          newResults.push({
            name: `Function: ${fn}`,
            status: "warning",
            message: `Status ${response.status}`,
            duration,
          });
        }
      } catch (e: any) {
        newResults.push({
          name: `Function: ${fn}`,
          status: "error",
          message: e?.name === "AbortError" ? "Timeout (5s)" : e?.message || "Erro",
          duration: Date.now() - start,
        });
      }
      setResults([...newResults]);
    }

    // Registro automático de contatos e repasse de carrinhos: roda no servidor, sem tela, e falharia calado
    const autoStart = Date.now();
    try { const a = await readAuto(); newResults.push({ name: "Vendas: contato automático e repasse", status: a.status, message: a.text, duration: Date.now() - autoStart }); }
    catch (e: any) { newResults.push({ name: "Vendas: contato automático e repasse", status: "warning", message: e?.message || "Não foi possível ler", duration: Date.now() - autoStart }); }

    const reachStart = Date.now();
    try { const r = await readReach(); if (r.inboxes.length) newResults.push({ name: "WhatsApp: vendedores para o sorteio", status: r.empty.length ? "warning" : "ok", message: r.empty.length ? `Sem vendedor com permissão de envio: ${r.empty.join(", ")}. A conversa vai direto para o bolsão.` : "Todas as caixas têm quem receba", duration: Date.now() - reachStart }); }
    catch (e: any) { newResults.push({ name: "WhatsApp: vendedores para o sorteio", status: "warning", message: e?.message || "Não foi possível ler", duration: Date.now() - reachStart }); }

    // 3. Estrutura do banco: aponta qual SQL falta rodar (um recurso sem a tabela costuma falhar calado)
    const probes = await Promise.all(DB_REQUIREMENTS.map(async (q): Promise<CheckResult> => {
      const start = Date.now();
      const { error } = q.rpc
        ? await (supabase as any).rpc(q.rpc, q.args)
        : await (supabase as any).from(q.table).select(q.columns).limit(1);
      const st = readProbe(error);
      return {
        name: `Banco: ${q.feature}`, duration: Date.now() - start,
        status: st === "ok" ? "ok" : st === "ausente" ? "error" : "warning",
        message: st === "ok" ? "Estrutura pronta" : st === "ausente" ? (/^PGRST20[25]$/.test(String(error?.code || "")) ? `A API não encontrou. Rode ${q.doc}; se já rodou, reinicie o PostgREST na VPS` : `Falta rodar ${q.doc}`) : error?.message || "Não foi possível verificar",
      };
    }));
    newResults.push(...probes.sort((a, b) => Number(a.status === "ok") - Number(b.status === "ok")));
    setResults([...newResults]);

    // Calculate summary
    const ok = newResults.filter((r) => r.status === "ok").length;
    const error = newResults.filter((r) => r.status === "error").length;
    const warning = newResults.filter((r) => r.status === "warning").length;
    setSummary({ ok, error, warning });
    setRunning(false);
  };

  useEffect(() => {
    void runChecks();
  }, []);

  const getIcon = (status: CheckResult["status"]) => {
    switch (status) {
      case "ok":
        return <CheckCircle2 className="w-4 h-4 text-emerald-500" />;
      case "error":
        return <XCircle className="w-4 h-4 text-destructive" />;
      case "warning":
        return <AlertTriangle className="w-4 h-4 text-orange-500" />;
      default:
        return <Loader2 className="w-4 h-4 animate-spin" />;
    }
  };

  return (
    <Card className="w-full max-w-2xl mx-auto">
      <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
        <CardTitle className="text-lg font-mono">Diagnóstico do Sistema</CardTitle>
        <Button
          variant="ghost"
          size="sm"
          onClick={runChecks}
          disabled={running}
          className="gap-2"
        >
          <RefreshCw className={`w-4 h-4 ${running ? "animate-spin" : ""}`} />
          {running ? "Verificando..." : "Re-verificar"}
        </Button>
      </CardHeader>
      <CardContent>
        <div className="grid grid-cols-3 gap-2 mb-4">
          <div className="text-center p-2 rounded-lg bg-emerald-500/10">
            <p className="text-2xl font-bold text-emerald-500">{summary.ok}</p>
            <p className="text-xs text-muted-foreground">OK</p>
          </div>
          <div className="text-center p-2 rounded-lg bg-orange-500/10">
            <p className="text-2xl font-bold text-orange-500">{summary.warning}</p>
            <p className="text-xs text-muted-foreground">Avisos</p>
          </div>
          <div className="text-center p-2 rounded-lg bg-destructive/10">
            <p className="text-2xl font-bold text-destructive">{summary.error}</p>
            <p className="text-xs text-muted-foreground">Erros</p>
          </div>
        </div>

        <div className="space-y-1 max-h-[400px] overflow-y-auto">
          {results.map((r, i) => (
            <div
              key={i}
              className="flex flex-wrap items-center justify-between gap-x-2 p-2 rounded-md hover:bg-secondary/50 text-sm"
            >
              <div className="flex items-center gap-2 min-w-0">
                {getIcon(r.status)}
                <span className="font-mono text-xs truncate">{r.name}</span>
              </div>
              <div className="flex min-w-0 items-center gap-2 break-words">
                <span className="text-xs text-muted-foreground">{r.message}</span>
                {r.duration !== undefined && (
                  <span className="text-[10px] text-muted-foreground/60 font-mono">
                    {r.duration}ms
                  </span>
                )}
              </div>
            </div>
          ))}
          {results.length === 0 && running && (
            <p className="text-center text-muted-foreground py-4">
              Verificando sistema...
            </p>
          )}
        </div>
      </CardContent>
    </Card>
  );
}

export default HealthCheck;
