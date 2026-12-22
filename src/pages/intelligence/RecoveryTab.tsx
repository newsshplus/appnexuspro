import { useEffect, useMemo, useState } from "react";
import { Bell, CheckCircle2, RefreshCw, Target, TrendingUp, Users } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import RecoveryLeads, { SOURCE_LABEL } from "@/components/RecoveryLeads";
import { useRecovery } from "@/hooks/useRecovery";
import { supabase } from "@/integrations/supabase/client";
import { edgeErrorMessage } from "@/lib/edgeError";
import type { Source } from "../../../supabase/functions/_shared/recovery";
import { Empty, Kpi, Loading, brl } from "./shared";

const one = (v: number) => v.toLocaleString("pt-BR", { maximumFractionDigits: 1 });

/** Aviso só quando há problema: carrinho que não chega faria a lista parecer completa sem estar. */
function cartsNote(raw?: string): string {
  let s: any; try { s = JSON.parse(raw || ""); } catch { return "Os carrinhos ainda não foram conferidos. Toque em Atualizar Tudo para buscar do Magento."; }
  if (s.error) return s.error;
  if (Date.now() - Date.parse(s.at) > 2 * 86_400_000) return `Os carrinhos não são atualizados desde ${new Date(s.at).toLocaleDateString("pt-BR")}. Toque em Atualizar Tudo.`;
  return s.found ? "" : "O Magento respondeu sem nenhum carrinho com e-mail.";
}

/** Recuperação e vendas futuras: quem abordar, com a chance tirada do histórico da loja, e o que cada contato trouxe. */
export default function RecoveryTab() {
  const { leads, result, team, register, isAdmin, loading, error, future, test, enough, share, failed, refresh } = useRecovery();
  const [source, setSource] = useState<Source | "">("");
  const [show, setShow] = useState(30);
  const [busy, setBusy] = useState(false);
  const [names, setNames] = useState<Record<string, string>>({});
  const [carts, setCarts] = useState("");
  useEffect(() => {
    if (!isAdmin) return;
    void (supabase as any).from("system_settings").select("value").eq("key", "magento_carts_status").maybeSingle().then(({ data, error: e }: any) => { if (!e) setCarts(cartsNote(data?.value)); });
    void (supabase as any).from("seller_assignments").select("user_id,seller_name").then(({ data }: any) => setNames(Object.fromEntries((data || []).map((s: any) => [s.user_id, s.seller_name]))));
  }, [isAdmin]);
  const counts = useMemo(() => { const m: Partial<Record<Source, number>> = {}; leads.forEach((l) => { m[l.source] = (m[l.source] || 0) + 1; }); return m; }, [leads]);
  const list = source ? leads.filter((l) => l.source === source) : leads;

  const alertTeam = async () => {
    setBusy(true);
    try {
      const { data, error: e } = await supabase.functions.invoke("daily-digest", { body: { action: "recovery_alerts" } });
      if (e) throw new Error(await edgeErrorMessage(e));
      const r = data as { sent: number; skipped?: string };
      if (r.skipped) toast.info(`Nada enviado: ${r.skipped}.`); else toast.success(r.sent ? `${r.sent} pessoa(s) avisada(s) no sino.` : "Nenhum vendedor com cliente para recuperar hoje.");
    } catch (e) { toast.error(e instanceof Error ? e.message : "Não foi possível avisar os vendedores."); } finally { setBusy(false); }
  };

  if (loading) return <Loading />;
  if (error) return <div className="p-3 sm:p-6"><Empty>Não foi possível montar a lista: {error.message}</Empty></div>;
  return (
    <div className="p-3 sm:p-6 space-y-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <h2 className="text-lg font-black flex items-center gap-2"><Target className="h-5 w-5 text-primary" /> Recuperação e vendas futuras</h2>
          <p className="text-xs text-muted-foreground">Carrinhos, pedidos sem pagamento, orçamentos e clientes na hora de recomprar em uma lista só, sem repetir cliente. Quem já comprou sai sozinho. A ordem é pelo valor que cada um deve trazer.</p>
        </div>
        <div className="flex gap-2">
          {isAdmin && <Button size="sm" variant="outline" className="h-8 gap-1 text-xs" disabled={busy} onClick={() => void alertTeam()}><Bell className="h-3.5 w-3.5" /> Avisar vendedores</Button>}
          <Button size="sm" variant="outline" className="h-8" aria-label="Atualizar" onClick={() => void refresh()}><RefreshCw className="h-4 w-4" /></Button>
        </div>
      </div>
      {failed.length > 0 && <p className="text-xs text-amber-600">Não foi possível ler: {failed.join(", ")}. A lista pode estar incompleta.</p>}
      {carts && <p className="text-xs text-amber-600 break-words">{carts}</p>}
      {share !== undefined && <p className={`text-xs ${share < 50 ? "text-amber-600" : "text-muted-foreground"}`}>{Math.round(share)}% das vendas têm e-mail ou telefone do cliente. A planilha não traz contato: ele vem do pedido do Magento ligado à venda.{share < 50 && " As demais entram na previsão, mas não na lista. Use Importar histórico em Curva ABC para trazer os pedidos antigos."}</p>}
      {!enough && <p className="text-xs text-amber-600">O histórico de vendas ainda é curto para prever recompra. São precisos pelo menos 7 meses de pedidos com e-mail ou telefone do cliente.</p>}

      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <Kpi icon={Users} label="Para contatar" value={leads.length} sub={`${brl(leads.reduce((a, l) => a + l.expected, 0))} esperados em 30 dias`} />
        <Kpi icon={TrendingUp} label="Próximos 30 dias" value={future && enough ? brl(future.expected) : "—"} sub={future && enough ? `cerca de ${Math.round(future.buyers)} de ${future.people} clientes que já compraram` : "sem histórico suficiente"} />
        <Kpi icon={Target} label="Erro da previsão" value={test ? `${Math.round(test.errorPct)}%` : "—"} sub={test ? `média dos últimos ${test.months} período(s) de 30 dias` : "ainda não dá para testar"} />
        <Kpi icon={CheckCircle2} label="Vendas após contato" value={brl(result?.revenue)} sub={`${result?.bought || 0} de ${result?.contacted || 0} clientes contatados`} tone={result?.revenue ? "text-emerald-600" : undefined} />
      </div>

      <Card className="p-3 space-y-1.5 text-xs">
        <h3 className="text-sm font-black">Dá para confiar?</h3>
        {test ? <p>A previsão foi testada nos últimos {test.months} período(s) de 30 dias usando só o que se sabia antes de cada um: previu {brl(test.expected)} por período e aconteceram {brl(test.real)}. Entre os 20% de clientes com maior chance estavam {Math.round(test.topShare)}% dos que compraram.</p> : <p>Ainda não há meses suficientes para testar a previsão contra o que aconteceu.</p>}
        <p className="text-muted-foreground">Conta só clientes que já compraram, sem os novos. A meta e o faturamento não mudam: aqui eles são apenas lidos.</p>
      </Card>

      <Card className="p-3 space-y-1.5 text-xs">
        <h3 className="text-sm font-black">O contato está dando resultado?</h3>
        {!result?.contacted ? <p>Nenhum contato registrado ainda. Use E-mail ou Ligar na lista abaixo e as compras feitas até 30 dias depois aparecem aqui.</p>
          : !result.closed ? <p>{result.contacted} cliente(s) contatado(s). A comparação aparece quando os primeiros completarem 30 dias.</p>
          : <p>De {result.closed} contatos com 30 dias completos, {result.closedBought} compraram. Pelo histórico, sem contato especial, seriam cerca de {one(result.closedExpected)}.{result.closed < 30 && " Com menos de 30 contatos, a diferença ainda pode ser acaso."}</p>}
        {team.map((r) => <div key={r.id} className="flex justify-between gap-3"><span className="min-w-0 break-words">{names[r.id] || "Usuário sem vendedor vinculado"}</span><span className="shrink-0 text-muted-foreground">{r.bought} de {r.contacted} compraram · {brl(r.revenue)}</span></div>)}
      </Card>

      <div className="flex flex-wrap gap-2">
        <Button size="sm" variant={source ? "outline" : "default"} className="h-8 text-xs" onClick={() => { setSource(""); setShow(30); }}>Todos ({leads.length})</Button>
        {(Object.keys(SOURCE_LABEL) as Source[]).filter((s) => counts[s]).map((s) => <Button key={s} size="sm" variant={source === s ? "default" : "outline"} className="h-8 text-xs" onClick={() => { setSource(s); setShow(30); }}>{SOURCE_LABEL[s]} ({counts[s]})</Button>)}
      </div>
      {list.length === 0 ? <Empty>Nenhum cliente para recuperar agora.</Empty> : <RecoveryLeads leads={list.slice(0, show)} register={register} showSeller={isAdmin} />}
      {list.length > show && <Button variant="outline" size="sm" className="w-full" onClick={() => setShow((n) => n + 30)}>Mostrar mais ({list.length - show})</Button>}
      <p className="text-[11px] text-muted-foreground">Quem recebeu contato fica 15 dias fora da lista. O registro guarda só um código do cliente, sem nome, e-mail ou telefone.</p>
    </div>
  );
}
