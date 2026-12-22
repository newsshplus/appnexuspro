import { useDataVersion } from "@/lib/data-refresh";
import { useEffect, useMemo, useState } from "react";
import { fetchFaturamentoDiaVendedor, fetchFaturamentoSemanal, fetchFaturamentoVendedorCanal } from "@/lib/faturamentoApi";
import { saleValue } from "@/lib/salesRules";
import { Target, TrendingUp, CalendarDays, Gauge } from "lucide-react";
import { Card } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { supabase } from "@/integrations/supabase/client";
import { toast } from "sonner";
import { forecastMonth, normalizeName, type PaceStatus } from "@/lib/intelligence/forecast";
import { currentWeekGoals, ordersNeeded, samePointLastMonth, ticketBySeller, type WeekGoal } from "@/lib/intelligence/goalInsights";
import { useSellerScope } from "@/lib/intelligence/useSellerScope";
import { Empty, Kpi, Loading, brl, fetchAll, pct } from "./shared";

const MONTHS = ["Janeiro", "Fevereiro", "Março", "Abril", "Maio", "Junho", "Julho", "Agosto", "Setembro", "Outubro", "Novembro", "Dezembro"];
const STATUS: Record<PaceStatus, { label: string; cls: string }> = {
  batida: { label: "Meta batida", cls: "bg-emerald-500/15 text-emerald-600" },
  no_ritmo: { label: "No ritmo", cls: "bg-emerald-500/15 text-emerald-600" },
  atencao: { label: "Atenção", cls: "bg-amber-500/15 text-amber-600" },
  risco: { label: "Em risco", cls: "bg-rose-500/15 text-rose-600" },
  sem_meta: { label: "Sem meta", cls: "bg-muted text-muted-foreground" },
};

interface Extras { weeks: WeekGoal[]; ticket: Map<string, number>; prev: { seller: string; date: string; value: number }[] | null; proposals: Map<string, number> }
const NO_EXTRAS: Extras = { weeks: [], ticket: new Map(), prev: null, proposals: new Map() };
const dm = (iso: string) => iso.slice(0, 10).split("-").reverse().slice(0, 2).join("/");

interface Row { seller: string; goal: number; sales: { date: string; value: number }[] }

/** #6 — Previsão de fechamento da meta do mês, por vendedor e para a equipe. */
export default function ForecastTab() {
  const now = new Date();
  const [year, setYear] = useState(now.getFullYear());
  const [month, setMonth] = useState(now.getMonth() + 1);
  const [rows, setRows] = useState<Row[]>([]);
  const [loading, setLoading] = useState(true);
  const live = useDataVersion();
  const scope = useSellerScope();

  useEffect(() => {
    let alive = true;
    (async () => {
      setLoading(live.start());
      try {
        const start = `${year}-${String(month).padStart(2, "0")}-01`;
        const end = `${year}-${String(month).padStart(2, "0")}-${String(new Date(year, month, 0).getDate()).padStart(2, "0")}`;
        const [goals, sales] = await Promise.all([
          fetchFaturamentoVendedorCanal(year, month),
          fetchFaturamentoDiaVendedor(start, end),
        ]);
        const map = new Map<string, Row>();
        const ensure = (name: string) => {
          const k = normalizeName(name);
          if (!map.has(k)) map.set(k, { seller: name.trim(), goal: 0, sales: [] });
          return map.get(k)!;
        };
        // Metas pela função oficial (a mesma do Ranking e do Pagamento): meta repetida do mesmo canal conta uma vez.
        goals.filter((g) => g.tem_meta).forEach((g) => { ensure(g.vendedor).goal += Number(g.meta_valor || 0); });
        sales.forEach((s) => { ensure(s.vendedor).sales.push({ date: s.dia, value: s.faturado }); });
        if (alive) setRows([...map.values()]);
      } catch (e: any) { toast.error("Erro ao carregar previsão: " + (e?.message || e)); }
      finally { if (alive) setLoading(false); }
    })();
    return () => { alive = false; };
  }, [year, month, live.version]);

  // Apoio à meta (mês atual): só leitura das funções oficiais. Se algo falhar, a previsão acima continua igual.
  const isCurrent = year === now.getFullYear() && month === now.getMonth() + 1;
  const [extras, setExtras] = useState<Extras>(NO_EXTRAS);
  useEffect(() => {
    let alive = true;
    setExtras(NO_EXTRAS);
    if (!isCurrent) return;
    (async () => {
      const py = month === 1 ? year - 1 : year, pm = month === 1 ? 12 : month - 1, p2 = (n: number) => String(n).padStart(2, "0");
      const [w, t, p, o] = await Promise.allSettled([
        fetchFaturamentoSemanal(year, month), fetchFaturamentoVendedorCanal(year, month),
        fetchFaturamentoDiaVendedor(`${py}-${p2(pm)}-01`, `${py}-${p2(pm)}-${p2(new Date(py, pm, 0).getDate())}`),
        fetchAll<any>((a, b) => (supabase as any).from("pdv_orders").select("id, seller_name, total_value").in("status", ["sent", "awaiting_payment"]).gte("created_at", new Date(Date.now() - 30 * 86400000).toISOString()).order("id").range(a, b), 5000),
      ]);
      if (!alive) return;
      const t0 = new Date(), today = `${t0.getFullYear()}-${p2(t0.getMonth() + 1)}-${p2(t0.getDate())}`;
      const proposals = new Map<string, number>();
      if (o.status === "fulfilled") o.value.forEach((x: any) => { const k = normalizeName(x.seller_name); if (k) proposals.set(k, (proposals.get(k) || 0) + Number(x.total_value || 0)); });
      setExtras({
        weeks: w.status === "fulfilled" ? currentWeekGoals(w.value, today) : [], ticket: t.status === "fulfilled" ? ticketBySeller(t.value) : new Map(),
        prev: p.status === "fulfilled" ? p.value.map((x) => ({ seller: x.vendedor, date: x.dia, value: x.faturado })) : null, proposals,
      });
    })();
    return () => { alive = false; };
  }, [year, month, isCurrent, live.version]);

  const results = useMemo(() => rows
    .filter((r) => scope.canSee(r.seller))
    .map((r) => ({ seller: r.seller, f: forecastMonth({ year, month, today: now, goal: r.goal, sales: r.sales }) }))
    .sort((a, b) => b.f.projectedPct - a.f.projectedPct), [rows, year, month, scope.sellerName, scope.isAdmin]);

  const team = useMemo(() => {
    const all = rows.filter((r) => scope.canSee(r.seller));
    return forecastMonth({ year, month, today: now, goal: all.reduce((a, r) => a + r.goal, 0), sales: all.flatMap((r) => r.sales) });
  }, [rows, year, month, scope.sellerName, scope.isAdmin]);

  const weeks = extras.weeks.filter((w) => scope.canSee(w.vendedor));
  const lastMonth = extras.prev ? samePointLastMonth(extras.prev.filter((s) => scope.canSee(s.seller)), year, month, team.elapsedBizDays) : null;
  const plan = results.filter((r) => r.f.goal > 0 && r.f.gap > 0).map((r) => {
    const k = normalizeName(r.seller);
    return { seller: r.seller, gap: r.f.gap, orders: ordersNeeded(r.f.gap, extras.ticket.get(k)), ticket: extras.ticket.get(k), open: extras.proposals.get(k) || 0 };
  });
  const atRisk = results.filter((r) => r.f.status === "risco" || r.f.status === "atencao");

  return (
    <div className="p-3 sm:p-6 space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-lg font-black flex items-center gap-2"><Target className="h-5 w-5 text-primary" /> Previsão de fechamento do mês</h2>
          <p className="text-xs text-muted-foreground">Projeção pelo ritmo recente (60%) e do mês (40%) em dias úteis. A faixa mostra o cenário pessimista e o otimista.</p>
        </div>
        <div className="flex gap-2">
          <select value={month} onChange={(e) => setMonth(Number(e.target.value))} className="h-8 text-xs rounded border bg-background px-2">{MONTHS.map((m, i) => <option key={m} value={i + 1}>{m}</option>)}</select>
          <select value={year} onChange={(e) => setYear(Number(e.target.value))} className="h-8 text-xs rounded border bg-background px-2">{[now.getFullYear() - 1, now.getFullYear()].map((y) => <option key={y}>{y}</option>)}</select>
        </div>
      </div>

      {loading ? <Loading /> : (
        <>
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
            <Kpi icon={Target} label="Realizado / meta" value={brl(team.realized)} sub={`meta ${brl(team.goal)} · ${pct(team.attainmentPct)}`} />
            <Kpi icon={TrendingUp} label="Projeção de fechamento" value={brl(team.projected)} sub={`${brl(team.projectedLow)} a ${brl(team.projectedHigh)}`} tone={team.projectedPct >= 100 ? "text-emerald-600" : team.projectedPct >= 85 ? "text-amber-600" : "text-rose-600"} />
            <Kpi icon={Gauge} label="Precisa vender por dia útil" value={brl(team.requiredDaily)} sub={`ritmo atual ${brl(team.dailyRate)}/dia`} />
            <Kpi icon={CalendarDays} label="Dias úteis" value={`${team.elapsedBizDays}/${team.totalBizDays}`} sub={`${team.remainingBizDays} restantes`} />
          </div>

          {atRisk.length > 0 && (
            <Card className="p-3 border-amber-500/40 text-xs">
              <b>Atenção:</b> {atRisk.map((r) => `${r.seller} (${pct(r.f.projectedPct)} da meta)`).join(" · ")}
            </Card>
          )}

          {isCurrent && lastMonth != null && lastMonth > 0 && (
            <Card className="p-3 text-xs">Neste mesmo ponto do mês passado ({team.elapsedBizDays} dias úteis) as vendas somavam <b>{brl(lastMonth)}</b>. Agora: <b className={team.realized >= lastMonth ? "text-emerald-600" : "text-rose-600"}>{brl(team.realized)} ({team.realized >= lastMonth ? "+" : ""}{pct((team.realized / lastMonth - 1) * 100)})</b>.</Card>
          )}
          {isCurrent && weeks.length > 0 && (
            <Card className="p-3 space-y-2 text-xs">
              <h3 className="text-sm font-black">Meta desta semana ({dm(weeks[0].ini)} a {dm(weeks[0].fim)})</h3>
              {weeks.map((w) => (
                <div key={`${w.vendedor}|${w.canal}`} className="flex flex-wrap justify-between gap-2 border-b pb-1 last:border-0">
                  <span><b>{w.vendedor}</b>{w.canal && ` · ${w.canal}`}</span>
                  <span className="font-mono">{brl(w.faturado)} de {brl(w.meta)}</span>
                  <span className={w.bateu ? "text-emerald-600 font-bold" : ""}>{w.bateu ? "Batida" : `Faltam ${brl(w.falta)}`}{w.bonus > 0 && ` · bônus ${brl(w.bonus)}`}</span>
                </div>))}
            </Card>
          )}
          {isCurrent && plan.length > 0 && (
            <Card className="p-3 space-y-2 text-xs">
              <h3 className="text-sm font-black">O que falta para cada um chegar na meta</h3>
              {plan.map((p) => (
                <p key={p.seller}><b>{p.seller}</b>: faltam {brl(p.gap)}{p.orders != null && p.ticket ? `, cerca de ${p.orders} pedido(s) no ticket atual de ${brl(p.ticket)}` : ""}. {p.open > 0 ? `Tem ${brl(p.open)} em propostas abertas (${pct((p.open / p.gap) * 100)} do que falta)${p.open < p.gap ? ": precisa de novas oportunidades além delas" : ": fechar as propostas já resolve"}.` : "Sem propostas abertas no PDV."}</p>))}
            </Card>
          )}

          {results.length === 0 ? <Empty>Nenhuma meta ou venda faturada neste mês.</Empty> : (
            <Card className="overflow-x-auto">
              <table className="w-full text-xs">
                <thead className="text-left text-muted-foreground border-b">
                  <tr><th className="p-2">Vendedor</th><th className="p-2 text-right">Realizado</th><th className="p-2 text-right">Meta</th><th className="p-2 w-40">Progresso</th><th className="p-2 text-right">Projeção</th><th className="p-2 text-right">Faixa</th><th className="p-2 text-right">Precisa/dia</th><th className="p-2">Status</th></tr>
                </thead>
                <tbody>
                  {results.map(({ seller, f }) => (
                    <tr key={seller} className="border-b last:border-0">
                      <td className="p-2 font-bold">{seller}</td>
                      <td className="p-2 text-right font-mono">{brl(f.realized)}</td>
                      <td className="p-2 text-right font-mono">{f.goal ? brl(f.goal) : "—"}</td>
                      <td className="p-2">
                        <div className="h-2 rounded bg-muted overflow-hidden relative">
                          <div className="absolute inset-y-0 left-0 bg-primary/30" style={{ width: `${Math.min(100, f.projectedPct)}%` }} />
                          <div className="absolute inset-y-0 left-0 bg-primary" style={{ width: `${Math.min(100, f.attainmentPct)}%` }} />
                        </div>
                        <span className="text-[10px] text-muted-foreground">{pct(f.attainmentPct)} feito · {pct(f.projectedPct)} projetado</span>
                      </td>
                      <td className="p-2 text-right font-mono font-bold">{brl(f.projected)}</td>
                      <td className="p-2 text-right font-mono text-muted-foreground">{brl(f.projectedLow)}–{brl(f.projectedHigh)}</td>
                      <td className="p-2 text-right font-mono">{f.status === "batida" ? "—" : brl(f.requiredDaily)}</td>
                      <td className="p-2"><Badge variant="outline" className={STATUS[f.status].cls}>{STATUS[f.status].label}</Badge></td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </Card>
          )}
        </>
      )}
    </div>
  );
}
