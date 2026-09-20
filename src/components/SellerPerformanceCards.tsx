import { AnimatedCard } from "./AnimatedComponents";
import { CheckCircle, TrendingUp, Clock } from "lucide-react";
import { startOfWeek, endOfWeek, format, differenceInBusinessDays, startOfMonth, endOfMonth } from "date-fns";

interface SellerPerformanceCardsProps {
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

  const today = new Date();
  const weekStart = startOfWeek(today, { weekStartsOn: 1 });
  const weekEnd = endOfWeek(today, { weekStartsOn: 1 });
  const monthStart = startOfMonth(today);
  const monthEnd = endOfMonth(today);

  const weekDaysTotal = Math.max(1, differenceInBusinessDays(weekEnd, weekStart) + 1);
  const weekDaysPassed = Math.max(0, differenceInBusinessDays(today, weekStart) + 1);
  const weekDaysLeft = Math.max(0, weekDaysTotal - weekDaysPassed);

  const monthDaysTotal = Math.max(1, differenceInBusinessDays(monthEnd, monthStart) + 1);
  const monthDaysPassed = Math.max(0, differenceInBusinessDays(today, monthStart) + 1);
  const monthDaysLeft = Math.max(0, monthDaysTotal - monthDaysPassed);

  const expectedWeekPct = (weekDaysPassed / weekDaysTotal) * 100;
  const expectedMonthPct = (monthDaysPassed / monthDaysTotal) * 100;

  const getProgressColor = (pct: number, expected: number) => {
    if (pct >= 100) return "bg-emerald-500";
    if (pct >= expected * 0.9) return "bg-amber-500";
    return "bg-destructive";
  };

  const statsMap: Record<string, { faturado: number; pedidos: number; semana: number }> = {};
  const wStartStr = format(weekStart, "yyyy-MM-dd");
  const wEndStr = format(weekEnd, "yyyy-MM-dd");

  data.forEach((row: any) => {
    if (row.status && ["Cancelada", "Devolvida", "Dev. Integ.", "Dev. Parc."].includes(row.status)) return;
    const seller = row.representante || row.vendedora;
    if (!seller) return;

    const val = row.valorSemFrete ?? row.valorItens ?? row.valor_sem_frete ?? row.valor_total ?? 0;
    const dia = String(row.data || row.data_pedido || "").slice(0, 10);

    if (!statsMap[seller]) {
      statsMap[seller] = { faturado: 0, pedidos: 0, semana: 0 };
    }
    statsMap[seller].faturado += val;
    statsMap[seller].pedidos += 1;
    if (dia && dia >= wStartStr && dia <= wEndStr) statsMap[seller].semana += val;
  });

  const goalsMap = new Map<string, { meta: number; semanal: number }>();
  goals.forEach(g => {
    const cur = goalsMap.get(g.vendedor) || { meta: 0, semanal: 0 };
    cur.meta += Number(g.meta_valor) || 0;
    cur.semanal += Number(g.meta_semanal) || 0;
    goalsMap.set(g.vendedor, cur);
  });

  const sellerStats = Object.entries(statsMap).map(([name, s]) => {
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
              <p className="text-xs text-muted-foreground mt-0.5">{s.pedidos} pedidos | Ticket {formatCurrency(s.ticket)}</p>
            </div>
            {s.pct >= 100 ? (
              <div className="p-1.5 bg-emerald-500/10 rounded-full" title="Meta Batida!">
                <CheckCircle className="w-4 h-4 text-emerald-500" />
              </div>
            ) : s.pct >= expectedMonthPct * 0.9 ? (
              <div className="p-1.5 bg-amber-500/10 rounded-full" title="No Ritmo">
                <TrendingUp className="w-4 h-4 text-amber-500" />
              </div>
            ) : (
              <div className="p-1.5 bg-destructive/10 rounded-full" title="Abaixo do Ritmo">
                <Clock className="w-4 h-4 text-destructive" />
              </div>
            )}
          </div>

          <div className="space-y-4 relative z-10">
            <div className="space-y-1.5">
              <div className="flex justify-between text-xs mb-1">
                <span className="text-muted-foreground font-bold">META MENSAL</span>
                <span className="text-muted-foreground text-[10px]">{monthDaysLeft} dias úteis rest.</span>
              </div>
              <div className="grid grid-cols-3 gap-2 mb-1 text-[10px]">
                <div>
                  <span className="block text-muted-foreground">Total</span>
                  <span className="font-bold">{formatCurrency(s.meta)}</span>
                </div>
                <div>
                  <span className="block text-muted-foreground">Atingido</span>
                  <span className="font-bold text-primary">{formatCurrency(s.faturado)}</span>
                </div>
                <div>
                  <span className="block text-muted-foreground">Falta</span>
                  <span className="font-bold text-destructive">{formatCurrency(s.falta)}</span>
                </div>
              </div>
              <div className="flex items-center gap-2">
                <div className="w-full bg-secondary h-2 rounded-full overflow-hidden">
                  <div className={`h-full ${getProgressColor(s.pct, expectedMonthPct)}`} style={{ width: `${Math.min(s.pct, 100)}%` }} />
                </div>
                <span className="text-xs font-bold w-10 text-right">{s.pct.toFixed(0)}%</span>
              </div>
            </div>

            <div className="space-y-1.5 pt-3 border-t border-border/50">
              <div className="flex justify-between text-xs mb-1">
                <span className="text-muted-foreground font-bold">META SEMANAL</span>
                <span className="text-muted-foreground text-[10px]">{weekDaysLeft} dias úteis rest.</span>
              </div>
              <div className="grid grid-cols-3 gap-2 mb-1 text-[10px]">
                <div>
                  <span className="block text-muted-foreground">Total</span>
                  <span className="font-bold">{formatCurrency(s.metaSemanal)}</span>
                </div>
                <div>
                  <span className="block text-muted-foreground">Atingido</span>
                  <span className="font-bold text-primary">{formatCurrency(s.semana)}</span>
                </div>
                <div>
                  <span className="block text-muted-foreground">Falta</span>
                  <span className="font-bold text-destructive">{formatCurrency(s.faltaSemana)}</span>
                </div>
              </div>
              <div className="flex items-center gap-2">
                <div className="w-full bg-secondary h-2 rounded-full overflow-hidden">
                  <div className={`h-full ${getProgressColor(s.pctSemana, expectedWeekPct)}`} style={{ width: `${Math.min(s.pctSemana, 100)}%` }} />
                </div>
                <span className="text-xs font-bold w-10 text-right">{s.pctSemana.toFixed(0)}%</span>
              </div>
            </div>
          </div>
        </AnimatedCard>
      ))}
    </div>
  );
};
