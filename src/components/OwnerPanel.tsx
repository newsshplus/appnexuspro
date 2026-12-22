import { startLoading, useOnDataChanged } from "@/lib/data-refresh";
import { useCallback, useEffect, useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { AlertTriangle, CalendarRange, RefreshCw, Target, TrendingUp, Wallet } from "lucide-react";
import { Card } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { supabase } from "@/integrations/supabase/client";
import { fetchFaturamentoVendedorCanal, fetchPainelVendas } from "@/lib/faturamentoApi";
import { businessDays, forecastMonth, type DailySale } from "@/lib/intelligence/forecast";
import { channelMoves, companyForecast, monthOutlook } from "@/lib/intelligence/companyForecast";
import OwnerDecisions from "@/components/OwnerDecisions";
import { Empty, Kpi, Loading, brl, fetchAll, pct } from "@/pages/intelligence/shared";

const db = supabase as any;
const M = ["Jan", "Fev", "Mar", "Abr", "Mai", "Jun", "Jul", "Ago", "Set", "Out", "Nov", "Dez"];
const p2 = (n: number) => String(n).padStart(2, "0");
const iso = (d: Date) => `${d.getFullYear()}-${p2(d.getMonth() + 1)}-${p2(d.getDate())}`;
const label = (k: string) => `${M[Number(k.slice(5)) - 1]}/${k.slice(2, 4)}`;
const signed = (v: number) => `${v >= 0 ? "+" : "−"}${Math.abs(Math.round(v))}%`;

interface Pending { text: string; href: string; bad: boolean }
interface Data { daily: DailySale[]; goal: number | null; orders: number; canal: any[]; canalPrev: any[]; cutPrev: string; pending: Pending[]; failed: string[] }

async function loadPending(): Promise<{ pending: Pending[]; failed: string[] }> {
  const ago = (ms: number) => new Date(Date.now() - ms).toISOString();
  const day = 86400000;
  const r = await Promise.allSettled([
    fetchAll<any>((a, b) => db.from("pdv_orders").select("id,total_value").in("status", ["sent", "awaiting_payment"]).lt("created_at", ago(2 * day)).gte("created_at", ago(30 * day)).order("id").range(a, b)),
    db.from("whatsapp_conversations").select("id", { count: "exact", head: true }).eq("status", "open").gt("unread_count", 0).lt("last_message_at", ago(3600000)).then((x: any) => { if (x.error) throw x.error; return x.count || 0; }),
    db.from("whatsapp_inboxes").select("name,status").then((x: any) => { if (x.error) throw x.error; return x.data || []; }),
    db.from("whatsapp_postsale_surveys").select("id", { count: "exact", head: true }).lte("rating", 3).gte("answered_at", ago(7 * day)).then((x: any) => { if (x.error) throw x.error; return x.count || 0; }),
  ]);
  const names = ["orçamentos", "conversas", "caixas do WhatsApp", "pós-venda"];
  const pending: Pending[] = [];
  const val = (i: number): any => (r[i].status === "fulfilled" ? (r[i] as PromiseFulfilledResult<any>).value : null);
  const q = val(0), c = val(1), inb = val(2), low = val(3);
  if (q?.length) pending.push({ text: `${q.length} orçamento(s) sem pagamento há mais de 2 dias, somando ${brl(q.reduce((a: number, o: any) => a + (Number(o.total_value) || 0), 0))}`, href: "/vendas?tab=cobrar-orcamentos", bad: false });
  if (c) pending.push({ text: `${c} cliente(s) esperando resposta há mais de 1 h`, href: "/vendas?tab=atendimento", bad: true });
  (inb || []).filter((i: any) => i.status && i.status !== "connected").forEach((i: any) => pending.push({ text: `Caixa do WhatsApp "${i.name}" desconectada`, href: "/admin", bad: true }));
  if (low) pending.push({ text: `${low} nota(s) baixa(s) no pós-venda em 7 dias`, href: "/vendas?tab=atendimento", bad: true });
  return { pending, failed: names.filter((_, i) => r[i].status === "rejected") };
}

/** Visão do dono: como está o mês, para onde vão os próximos e o que pede decisão. Vendas e metas vêm prontas das funções oficiais. */
export default function OwnerPanel() {
  const [data, setData] = useState<Data | null>(null);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(true);

  const load = useCallback(async () => {
    setLoading(startLoading()); setError("");
    try {
      const now = new Date(), y = now.getFullYear(), m = now.getMonth();
      const elapsed = businessDays(y, m + 1).filter((d) => d <= iso(now)).length;
      const prev = new Date(y, m - 1, 1), prevBiz = businessDays(prev.getFullYear(), prev.getMonth() + 1);
      const cutPrev = elapsed >= prevBiz.length ? iso(new Date(y, m, 0)) : elapsed > 0 ? prevBiz[elapsed - 1] : iso(prev);
      const [hist, cur, before, goals, pend] = await Promise.all([
        fetchPainelVendas(iso(new Date(y, m - 25, 1)), iso(now)), fetchPainelVendas(iso(new Date(y, m, 1)), iso(now)), fetchPainelVendas(iso(prev), cutPrev),
        fetchFaturamentoVendedorCanal(y, m + 1).catch(() => null), loadPending(),
      ]);
      setData({
        daily: ((hist as any)?.por_dia || []).map((d: any) => ({ date: String(d.dia), value: Number(d.faturado) || 0 })),
        goal: goals ? goals.filter((g) => g.tem_meta).reduce((a, g) => a + Number(g.meta_valor || 0), 0) : null,
        orders: Number((cur as any)?.pedidos_faturados) || 0, canal: (cur as any)?.por_canal || [], canalPrev: (before as any)?.por_canal || [], cutPrev,
        ...pend, failed: [...pend.failed, ...(goals ? [] : ["metas"])],
      });
    } catch (e: any) { setError(e?.message || String(e)); }
    finally { setLoading(false); }
  }, []);
  useEffect(() => { void load(); }, [load]);
  useOnDataChanged(load);

  const v = useMemo(() => {
    if (!data) return null;
    const now = new Date(), y = now.getFullYear(), m = now.getMonth(), k = `${y}-${p2(m + 1)}`;
    const f = forecastMonth({ year: y, month: m + 1, today: now, goal: data.goal || 0, sales: data.daily.filter((d) => d.date.startsWith(k)) });
    const moves = channelMoves(data.canal, data.canalPrev);
    const prevKey = iso(new Date(y, m - 1, 1)).slice(0, 7);
    const before = data.daily.filter((d) => d.date.startsWith(prevKey) && d.date <= data.cutPrev).reduce((a, d) => a + d.value, 0);
    const ly = data.daily.filter((d) => d.date.startsWith(`${y - 1}-${p2(m + 1)}`)).reduce((a, d) => a + d.value, 0);
    return { f, moves, before, ly, month: monthOutlook(data.daily, now), next: companyForecast(data.daily, now) };
  }, [data]);

  if (loading && !data) return <Loading />;
  if (error || !data || !v) return <Empty>Não foi possível carregar o painel{error ? `: ${error}` : ""}. <button className="underline" onClick={() => void load()}>Tentar de novo</button></Empty>;
  const { f, moves, before, ly, next, month } = v;
  const worst = moves.filter((x) => x.diff < 0).slice(0, 4), best = [...moves].reverse().filter((x) => x.diff > 0).slice(0, 4);
  const move = (x: (typeof moves)[number]) => (
    <p key={x.canal} className="flex justify-between gap-2"><span className="truncate">{x.canal}</span><span className="shrink-0 font-mono">{brl(x.now)} <b className={x.diff < 0 ? "text-rose-600" : "text-emerald-600"}>{x.pct == null ? "novo" : signed(x.pct)}</b></span></p>);

  return (
    <div className="space-y-3">
      <div className="flex items-center justify-between gap-2"><p className="text-xs text-muted-foreground">Vendas faturadas pela regra oficial, sem vendas internas.</p>
        <Button size="sm" variant="outline" disabled={loading} onClick={() => void load()}><RefreshCw className={`mr-1 h-3.5 w-3.5 ${loading ? "animate-spin" : ""}`} />Atualizar</Button></div>
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-2 sm:gap-3">
        <Kpi icon={Wallet} label="Faturado no mês" value={brl(f.realized)} sub={`${data.orders} pedidos · ticket ${brl(data.orders ? f.realized / data.orders : 0)}`} />
        <Kpi icon={TrendingUp} label="Deve fechar em" value={brl(month?.value ?? f.projected)} sub={month ? `entre ${brl(month.low)} e ${brl(month.high)}` : `entre ${brl(f.projectedLow)} e ${brl(f.projectedHigh)}`} />
        <Kpi icon={Target} label="Meta da equipe" value={f.goal ? pct(f.attainmentPct) : "—"} sub={f.goal ? `de ${brl(f.goal)} · projeção ${pct(f.projectedPct)}` : data.goal == null ? "metas indisponíveis agora" : "sem meta no mês"} tone={f.goal ? (f.projectedPct >= 100 ? "text-emerald-600" : f.projectedPct < 85 ? "text-rose-600" : "text-amber-600") : ""} />
        <Kpi icon={CalendarRange} label="Contra o mês passado" value={before > 0 ? signed((f.realized / before - 1) * 100) : "—"} sub={before > 0 ? `${brl(before)} no mesmo nº de dias úteis${ly > 0 ? ` · ${brl(ly)} no mês inteiro de ${new Date().getFullYear() - 1}` : ""}` : "sem vendas no mês passado"} tone={before > 0 ? (f.realized >= before ? "text-emerald-600" : "text-rose-600") : ""} />
      </div>

      {month && <p className="text-xs text-muted-foreground">{month.errorPct !== null ? `A previsão do mês foi testada neste mesmo ponto em ${month.tested} mês(es) já fechado(s) e errou em média ${pct(month.errorPct)}. É esse erro que define a faixa.` : "Ainda não há meses fechados para medir o erro da previsão; a faixa usa 25%."} {month.method === "ritmo" ? "Conta feita pelo ritmo de vendas do mês." : "Conta feita pelo mesmo mês do ano passado, que errou menos que o ritmo."} A projeção da meta continua com o cálculo de sempre.</p>}

      <OwnerDecisions daily={data.daily} />

      <Card className="p-3 space-y-2 text-sm">
        <h3 className="font-bold flex items-center gap-2"><AlertTriangle className="h-4 w-4 text-amber-600" />Pede atenção agora</h3>
        {data.pending.length === 0 && data.failed.length === 0 && <p className="text-muted-foreground">Nada pendente nos pontos verificados.</p>}
        {data.pending.map((p) => <Link key={p.text} to={p.href} className="flex items-center justify-between gap-2 rounded-md border p-2 hover:bg-muted/50"><span className={p.bad ? "font-medium" : ""}>{p.text}</span><span className="shrink-0 text-xs text-primary">Abrir</span></Link>)}
        {data.failed.length > 0 && <p className="text-xs text-muted-foreground">Não consegui verificar: {data.failed.join(", ")}. Veja Admin &gt; Diagnóstico.</p>}
      </Card>

      <div className="grid gap-3 lg:grid-cols-2">
        <Card className="p-3 space-y-2 text-xs">
          <h3 className="text-sm font-bold">Canais contra o mesmo ponto do mês passado</h3>
          {moves.length === 0 && <p className="text-muted-foreground">Sem vendas para comparar.</p>}
          {worst.length > 0 && <div className="space-y-1"><p className="font-semibold text-muted-foreground">Caíram</p>{worst.map(move)}</div>}
          {best.length > 0 && <div className="space-y-1"><p className="font-semibold text-muted-foreground">Cresceram</p>{best.map(move)}</div>}
        </Card>
        <Card className="p-3 space-y-2 text-xs">
          <h3 className="text-sm font-bold">Previsão dos próximos meses</h3>
          {!next ? <p className="text-muted-foreground">Ainda faltam pelo menos 3 meses fechados de vendas para prever.</p> : (
            <>
              {next.months.map((x) => <p key={x.month} className="flex justify-between gap-2"><b>{label(x.month)}</b><span className="font-mono">{brl(x.value)} <span className="text-muted-foreground">({brl(x.low)} a {brl(x.high)})</span></span></p>)}
              <p className="text-[11px] text-muted-foreground">{next.method === "ano_anterior"
                ? `Mesmo mês do ano passado, ajustado pelo ritmo dos últimos 3 meses (${signed(next.growthPct || 0)}).${next.errorPct != null ? ` Testada em ${next.tested} mês(es) já fechado(s), errou em média ${pct(next.errorPct)}.` : " Ainda sem meses suficientes para medir o erro."}`
                : "Média dos 3 últimos meses fechados: falta histórico do ano anterior para considerar a época do ano."}</p>
            </>)}
        </Card>
      </div>
    </div>
  );
}
