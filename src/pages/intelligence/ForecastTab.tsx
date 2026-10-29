import { useEffect, useMemo, useState } from "react";
import { saleValue } from "@/lib/salesRules";
import { Target, TrendingUp, CalendarDays, Gauge } from "lucide-react";
import { Card } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { supabase } from "@/integrations/supabase/client";
import { toast } from "sonner";
import { forecastMonth, normalizeName, type PaceStatus } from "@/lib/intelligence/forecast";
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

interface Row { seller: string; goal: number; sales: { date: string; value: number }[] }

/** #6 — Previsão de fechamento da meta do mês, por vendedor e para a equipe. */
export default function ForecastTab() {
  const now = new Date();
  const [year, setYear] = useState(now.getFullYear());
  const [month, setMonth] = useState(now.getMonth() + 1);
  const [rows, setRows] = useState<Row[]>([]);
  const [loading, setLoading] = useState(true);
  const scope = useSellerScope();

  useEffect(() => {
    let alive = true;
    (async () => {
      setLoading(true);
      try {
        const start = `${year}-${String(month).padStart(2, "0")}-01`;
        const end = `${year}-${String(month).padStart(2, "0")}-${String(new Date(year, month, 0).getDate()).padStart(2, "0")}`;
        const [goals, sales] = await Promise.all([
          (supabase as any).from("seller_goals").select("vendedor, meta_valor").eq("mes", month).eq("ano", year).then((r: any) => { if (r.error) throw r.error; return r.data || []; }),
          fetchAll((from, to) => (supabase as any).from("sales_orders")
            .select("vendedora, data_pedido, categoria, valor_sem_frete, valor_total")
            .eq("is_faturavel", true).gte("data_pedido", start).lte("data_pedido", end).range(from, to)),
        ]);
        const map = new Map<string, Row>();
        const ensure = (name: string) => {
          const k = normalizeName(name);
          if (!map.has(k)) map.set(k, { seller: name.trim(), goal: 0, sales: [] });
          return map.get(k)!;
        };
        goals.forEach((g: any) => { ensure(g.vendedor).goal += Number(g.meta_valor || 0); });
        sales.forEach((s: any) => {
          if (s.categoria === "Interna" || !String(s.vendedora || "").trim()) return;
          ensure(s.vendedora).sales.push({ date: String(s.data_pedido).slice(0, 10), value: saleValue(s) });
        });
        if (alive) setRows([...map.values()]);
      } catch (e: any) { toast.error("Erro ao carregar previsão: " + (e?.message || e)); }
      finally { if (alive) setLoading(false); }
    })();
    return () => { alive = false; };
  }, [year, month]);

  const results = useMemo(() => rows
    .filter((r) => scope.canSee(r.seller))
    .map((r) => ({ seller: r.seller, f: forecastMonth({ year, month, today: now, goal: r.goal, sales: r.sales }) }))
    .sort((a, b) => b.f.projectedPct - a.f.projectedPct), [rows, year, month, scope.sellerName, scope.isAdmin]);

  const team = useMemo(() => {
    const all = rows.filter((r) => scope.canSee(r.seller));
    return forecastMonth({ year, month, today: now, goal: all.reduce((a, r) => a + r.goal, 0), sales: all.flatMap((r) => r.sales) });
  }, [rows, year, month, scope.sellerName, scope.isAdmin]);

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
