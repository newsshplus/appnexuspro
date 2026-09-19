import { AnimatedCard } from "./AnimatedComponents";
import { CheckCircle, TrendingUp, Clock, AlertTriangle } from "lucide-react";
import { startOfWeek, endOfWeek, startOfMonth, endOfMonth, differenceInDays, format } from "date-fns";

export interface SellerPerformanceCardsProps {
  data: any[];
  goals?: any[];
}

export const SellerPerformanceCards = ({ data, goals = [] }: SellerPerformanceCardsProps) => {
  const formatCurrency = (val: number) => {
    return val.toLocaleString("pt-BR", {
      style: "currency",
      currency: "BRL",
    });
  };

  const now = new Date();
  
  const weekStart = startOfWeek(now, { weekStartsOn: 1 });
  const weekEnd = endOfWeek(now, { weekStartsOn: 1 });
  const monthStart = startOfMonth(now);
  const monthEnd = endOfMonth(now);

  const weekStartStr = format(weekStart, "yyyy-MM-dd");
  const weekEndStr = format(weekEnd, "yyyy-MM-dd");

  const daysInWeek = differenceInDays(weekEnd, weekStart) + 1;
  const elapsedWeek = differenceInDays(now, weekStart) + 1;
  const expectedWeekPct = Math.min(1, Math.max(0, elapsedWeek / daysInWeek)) * 100;

  const daysInMonth = differenceInDays(monthEnd, monthStart) + 1;
  const elapsedMonth = differenceInDays(now, monthStart) + 1;
  const expectedMonthPct = Math.min(1, Math.max(0, elapsedMonth / daysInMonth)) * 100;

  const getProgressColor = (actualPct: number, expectedPct: number) => {
    if (actualPct >= 100) return "bg-emerald-500";
    if (actualPct >= expectedPct) return "bg-emerald-400";
    if (actualPct >= expectedPct * 0.8) return "bg-amber-400";
    return "bg-rose-500";
  };

  const stats: Record<string, { faturado: number; pedidos: number; semana: number }> = {};

  data.forEach((row: any) => {
    if (row.status && ["Cancelada", "Devolvida", "Dev. Integ.", "Dev. Parc."].includes(row.status)) return;
    const seller = row.representante || row.vendedora;
    if (!seller) return;

    const val = row.valorSemFrete ?? row.valorItens ?? row.valor_sem_frete ?? row.valor_total ?? 0;
    const dia = String(row.data || row.data_pedido || "").slice(0, 10);

    if (!stats[seller]) {
      stats[seller] = { faturado: 0, pedidos: 0, semana: 0 };
    }
    stats[seller].faturado += val;
    stats[seller].pedidos += 1;
    if (dia && dia >= weekStartStr && dia <= weekEndStr) stats[seller].semana += val;
  });

  const goalsMap = new Map<string, { meta: number; semanal: number }>();
  goals.forEach(g => {
    const cur = goalsMap.get(g.vendedor) || { meta: 0, semanal: 0 };
    cur.meta += Number(g.meta_valor) || 0;
    cur.semanal += Number(g.meta_semanal) || 0;
    goalsMap.set(g.vendedor, cur);
  });

  const sellerStats = Object.entries(stats).map(([name, s]) => {
    const goal = goalsMap.get(name);
    const meta = goal?.meta || 0;
    const metaSemanal = goal?.semanal || (meta / 4);
    const pct = meta > 0 ? (s.faturado / meta) * 100 : 0;
    const falta = Math.max(0, meta - s.faturado);
    const ticket = s.pedidos > 0 ? s.faturado / s.pedidos : 0;
    const pctSemana = metaSemanal > 0 ? (s.semana / metaSemanal) * 100 : 0;
    const faltaSemana = Math.max(0, metaSemanal - s.semana);

    return {
      name,
      faturado: s.faturado,
      pedidos: s.pedidos,
      ticket,
      meta,
      metaSemanal,
      pct,
      falta,
      semana: s.semana,
      pctSemana,
      faltaSemana,
    };
  }).sort((a, b) => b.faturado - a.faturado);

  if (sellerStats.length === 0) return null;

  return (
    <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
      {sellerStats.map((s, i) => (
        <AnimatedCard key={s.name} delay={i * 0.05} className="rounded-xl border border-border bg-card p-5 relative overflow-hidden group">
          <div className="absolute inset-0 opacity-0 group-hover:opacity-100 transition-opacity duration-500 bg-gradient-to-br from-primary/5 to-transparent pointer-events-none" />
          
          <div className="flex justify-between items-start mb-4 relative z-10">
            <div>
              <h3 className="text-sm font-bold text-foreground">{s.name}</h3>
              <p className="text-xs text-muted-foreground mt-0.5">{s.pedidos} pedidos faturados</p>
            </div>
            {s.pct >= 100 ? (
              <div className="p-1.5 bg-emerald-500/10 rounded-full" title="Meta Batida!">
                <CheckCircle className="w-4 h-4 text-emerald-500" />
              </div>
            ) : s.pct >= expectedMonthPct ? (
              <div className="p-1.5 bg-emerald-400/10 rounded-full" title="No ritmo ideal">
                <TrendingUp className="w-4 h-4 text-emerald-400" />
              </div>
            ) : s.pct >= expectedMonthPct * 0.8 ? (
              <div className="p-1.5 bg-amber-500/10 rounded-full" title="Atenção ao ritmo">
                <Clock className="w-4 h-4 text-amber-500" />
              </div>
            ) : (
              <div className="p-1.5 bg-rose-500/10 rounded-full" title="Abaixo do ritmo">
                <AlertTriangle className="w-4 h-4 text-rose-500" />
              </div>
            )}
          </div>

          <div className="space-y-4 relative z-10">
            {/* Mensal */}
            <div>
              <div className="flex justify-between text-xs mb-1.5">
                <span className="text-muted-foreground">Progresso Mensal</span>
                <span className="font-bold text-foreground">{s.pct.toFixed(1)}%</span>
              </div>
              <div className="h-2 w-full bg-secondary rounded-full overflow-hidden relative">
                <div 
                  className={`h-full transition-all duration-500 ${getProgressColor(s.pct, expectedMonthPct)}`} 
                  style={{ width: `${Math.min(s.pct, 100)}%` }} 
                />
                <div 
                  className="absolute top-0 bottom-0 w-0.5 bg-foreground/30 z-10" 
                  style={{ left: `${expectedMonthPct}%` }}
                  title={`Progresso ideal: ${expectedMonthPct.toFixed(1)}%`}
                />
              </div>
            </div>

            {/* Semanal */}
            <div>
              <div className="flex justify-between text-xs mb-1.5">
                <span className="text-muted-foreground">Progresso Semanal</span>
                <span className="font-bold text-foreground">{s.pctSemana.toFixed(1)}%</span>
              </div>
              <div className="h-2 w-full bg-secondary rounded-full overflow-hidden relative">
                <div 
                  className={`h-full transition-all duration-500 ${getProgressColor(s.pctSemana, expectedWeekPct)}`} 
                  style={{ width: `${Math.min(s.pctSemana, 100)}%` }} 
                />
                <div 
                  className="absolute top-0 bottom-0 w-0.5 bg-foreground/30 z-10" 
                  style={{ left: `${expectedWeekPct}%` }}
                  title={`Progresso ideal na semana: ${expectedWeekPct.toFixed(1)}%`}
                />
              </div>
            </div>

            <div className="grid grid-cols-2 gap-3 pt-3 border-t border-border/50">
              <div>
                <p className="text-[10px] uppercase tracking-wider text-muted-foreground mb-1">Mês: Faturado</p>
                <p className="text-xs font-mono font-bold text-foreground">{formatCurrency(s.faturado)}</p>
              </div>
              <div>
                <p className="text-[10px] uppercase tracking-wider text-muted-foreground mb-1">Mês: Falta</p>
                <p className="text-xs font-mono font-bold text-destructive">{s.meta > 0 ? formatCurrency(s.falta) : "—"}</p>
              </div>
              
              <div>
                <p className="text-[10px] uppercase tracking-wider text-muted-foreground mb-1">Semana: Faturado</p>
                <p className="text-xs font-mono font-bold text-foreground">{formatCurrency(s.semana)}</p>
              </div>
              <div>
                <p className="text-[10px] uppercase tracking-wider text-muted-foreground mb-1">Semana: Falta</p>
                <p className="text-xs font-mono font-bold text-destructive">{s.metaSemanal > 0 ? formatCurrency(s.faltaSemana) : "—"}</p>
              </div>

              <div className="col-span-2 flex justify-between items-center bg-secondary/30 p-2.5 rounded-lg border border-border/50 mt-1">
                <div>
                  <p className="text-[10px] uppercase tracking-wider text-muted-foreground">Ticket Médio (Mês)</p>
                  <p className="text-xs font-mono font-bold text-foreground mt-0.5">{formatCurrency(s.ticket)}</p>
                </div>
                <div className="text-right">
                  <p className="text-[10px] uppercase tracking-wider text-muted-foreground">Meta Mensal</p>
                  <p className="text-xs font-mono font-bold text-primary mt-0.5">{s.meta > 0 ? formatCurrency(s.meta) : "Não definida"}</p>
                </div>
              </div>
            </div>
          </div>
        </AnimatedCard>
      ))}
    </div>
  );
};
