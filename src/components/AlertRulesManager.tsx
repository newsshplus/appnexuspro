import { useEffect, useState, useCallback } from "react";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Switch } from "@/components/ui/switch";
import { toast } from "@/hooks/use-toast";
import { Loader2, BellRing, Play, ShieldAlert } from "lucide-react";

type AlertRule = {
  id: string;
  tipo: string;
  nome: string;
  descricao: string | null;
  ativo: boolean;
  destinatario: string | null;
  last_run_at: string | null;
};

const TIPO_HINTS: Record<string, string> = {
  cambio:
    "Alerta legado — gerenciado pelo monitor-cambio. Ativar/desativar aqui apenas registra a intenção; os disparos reais continuam usando os números configurados em Câmbio.",
  estoque_critico: "Verifica produtos com menos de 7 dias de cobertura (giro dos últimos 60 dias).",
  rfm_em_risco: "Verifica clientes que entraram em Em Risco / Não Posso Perdê-lo desde a última checagem.",
  queda_vendas: "Compara os últimos 7 dias com a média semanal das 4 semanas anteriores, no total e por canal.",
  integracao_parada: "Avisa quando uma caixa do WhatsApp desconecta ou uma sincronização fica mais de 24 h parada.",
  proposta_grande: "Avisa quando uma proposta de valor alto passa de 1 dia sem pagamento.",
  concorrente_preco: "Avisa quando um concorrente fica 10% ou mais abaixo do nosso preço à vista. Usa as buscas do Monitor de Preços dos últimos 15 dias.",
  reclamacao_nova: "Verifica novas reclamações no Reclame Aqui desde a última checagem.",
};

export default function AlertRulesManager() {
  const [rules, setRules] = useState<AlertRule[]>([]);
  const [loading, setLoading] = useState(false);
  const [savingId, setSavingId] = useState<string | null>(null);
  const [running, setRunning] = useState(false);
  const [drafts, setDrafts] = useState<Record<string, { destinatario: string }>>({});

  const load = useCallback(async () => {
    setLoading(true);
    const { data, error } = await (supabase as any)
      .from("alert_rules")
      .select("id,tipo,nome,descricao,ativo,destinatario,last_run_at")
      .order("tipo");
    setLoading(false);
    if (error) {
      toast({ title: "Erro ao carregar regras", description: error.message, variant: "destructive" });
      return;
    }
    const list = (data || []) as AlertRule[];
    setRules(list);
    const d: Record<string, { destinatario: string }> = {};
    list.forEach((r) => (d[r.id] = { destinatario: r.destinatario || "" }));
    setDrafts(d);
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const saveRule = async (rule: AlertRule, changes: Partial<AlertRule>) => {
    setSavingId(rule.id);
    const { data: userData } = await supabase.auth.getUser();
    const payload: any = { ...changes, configurado_por: userData.user?.id || null };
    const { error } = await (supabase as any).from("alert_rules").update(payload).eq("id", rule.id);
    setSavingId(null);
    if (error) {
      toast({ title: "Falha ao salvar", description: error.message, variant: "destructive" });
      return;
    }
    toast({ title: "Regra atualizada" });
    void load();
  };

  const addCompetitorRule = async () => {
    setSavingId("novo");
    const { error } = await (supabase as any).from("alert_rules").insert({ tipo: "concorrente_preco", nome: "Concorrente mais barato", descricao: TIPO_HINTS.concorrente_preco, ativo: false, state: {} });
    setSavingId(null);
    if (error) { toast({ title: "Não foi possível adicionar", description: error.message, variant: "destructive" }); return; }
    toast({ title: "Alerta adicionado", description: "Ligue a chave para começar a receber." });
    void load();
  };

  const runNow = async () => {
    setRunning(true);
    try {
      const { data, error } = await supabase.functions.invoke("check-alert-conditions", { body: {} });
      if (error) throw error;
      const report = (data as any)?.report || [];
      const fired = report.filter((r: any) => r.triggered).length;
      const failed = report.filter((r: any) => r.triggered && r.delivered === false).length;
      const errors = report.filter((r: any) => r.error);
      toast({
        title: failed ? "Alerta gerado, mas não entregue" : errors.length ? "Alguma regra falhou" : "Verificação concluída",
        description: failed
          ? `${failed} aviso(s) sem entrega. Confira o destinatário e a caixa de envio em Resumo diário.`
          : errors.length ? errors.map((r: any) => `${r.tipo}: ${r.error}`).join(" · ").slice(0, 300)
          : `${report.length} regra(s) verificada(s) · ${fired} disparo(s)`,
        variant: failed || errors.length ? "destructive" : undefined,
      });
      void load();
    } catch (e: any) {
      toast({ title: "Falha na verificação", description: e?.message || "Erro", variant: "destructive" });
    } finally {
      setRunning(false);
    }
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
        <div>
          <h3 className="text-sm font-mono font-bold text-foreground flex items-center gap-2">
            <BellRing className="w-4 h-4 text-primary" /> Central de Alertas
          </h3>
          <p className="text-xs text-muted-foreground mt-1">
            Ligue/desligue cada tipo de alerta e defina o destinatário do WhatsApp. Múltiplos números separados por vírgula.
          </p>
        </div>
        <Button variant="outline" size="sm" onClick={runNow} disabled={running || loading} className="gap-1.5">
          {running ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Play className="w-3.5 h-3.5" />}
          Verificar agora
        </Button>
      </div>

      {loading && rules.length === 0 ? (
        <div className="flex items-center gap-2 text-xs text-muted-foreground">
          <Loader2 className="w-3.5 h-3.5 animate-spin" /> Carregando…
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
          {rules.length > 0 && !rules.some((r) => r.tipo === "concorrente_preco") && (
            <div className="rounded-lg border border-dashed border-border p-4 space-y-2">
              <p className="text-sm font-semibold">Concorrente mais barato</p>
              <p className="text-[11px] text-muted-foreground leading-tight">{TIPO_HINTS.concorrente_preco}</p>
              <Button size="sm" variant="outline" disabled={!!savingId} onClick={() => void addCompetitorRule()}>Adicionar alerta</Button>
            </div>
          )}
          {rules.map((rule) => {
            const draft = drafts[rule.id] || { destinatario: "" };
            const isLegacy = rule.tipo === "cambio";
            return (
              <div key={rule.id} className="rounded-lg border border-border bg-card p-4 space-y-3">
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0">
                    <div className="text-sm font-semibold flex items-center gap-2">
                      {rule.nome}
                      {isLegacy && (
                        <span className="text-[10px] font-mono px-1.5 py-0.5 rounded bg-amber-500/10 text-amber-600 border border-amber-500/20 flex items-center gap-1">
                          <ShieldAlert className="w-3 h-3" /> LEGADO
                        </span>
                      )}
                    </div>
                    <p className="text-[11px] text-muted-foreground mt-1 leading-tight">
                      {rule.descricao || TIPO_HINTS[rule.tipo] || ""}
                    </p>
                  </div>
                  <Switch
                    checked={rule.ativo}
                    disabled={savingId === rule.id}
                    onCheckedChange={(v) => saveRule(rule, { ativo: v })}
                  />
                </div>

                {!isLegacy && (
                  <div className="space-y-1.5">
                    <label className="text-[11px] font-mono text-muted-foreground">
                      Destinatário WhatsApp
                    </label>
                    <div className="flex gap-2">
                      <Input
                        placeholder="Ex: 5548999990000, 5548988887777"
                        value={draft.destinatario}
                        onChange={(e) =>
                          setDrafts((prev) => ({
                            ...prev,
                            [rule.id]: { destinatario: e.target.value },
                          }))
                        }
                        className="h-8 text-xs font-mono"
                      />
                      <Button
                        size="sm"
                        variant="outline"
                        onClick={() => saveRule(rule, { destinatario: draft.destinatario.trim() || null })}
                        disabled={savingId === rule.id || draft.destinatario === (rule.destinatario || "")}
                      >
                        Salvar
                      </Button>
                    </div>
                    <p className="text-[10px] text-muted-foreground">
                      Vazio = usa a lista global de Câmbio ou, se ela estiver desligada, os telefones do resumo diário.
                    </p>
                  </div>
                )}

                <div className="text-[10px] font-mono text-muted-foreground">
                  Última checagem:{" "}
                  {rule.last_run_at
                    ? new Date(rule.last_run_at).toLocaleString("pt-BR", { timeZone: "America/Sao_Paulo" })
                    : "—"}
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
