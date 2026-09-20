import { AnimatedCard } from "./AnimatedComponents";
import { CheckCircle, TrendingUp, Clock, AlertTriangle, CalendarRange, Target } from "lucide-react";
import { startOfWeek, endOfWeek, format, startOfMonth, endOfMonth } from "date-fns";

interface SellerPerformanceCardsProps {
  data: any[];
  goals?: any[];
}

const getBusinessDays = (start: Date, end: Date) => {
  let count = 0;
  const cur = new Date(start);
  cur.setHours(0, 0, 0, 0);
  const endToCompare = new Date(end);
  endToCompare.setHours(23, 59, 59, 999);

  while (cur <= endToCompare) {
    const dayOfWeek = cur.getDay();
    if (dayOfWeek !== 0 && dayOfWeek !== 6) count++;
    cur.setDate(cur.getDate() + 1);
  }
  return count;
};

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

  const totalMonthDays = getBusinessDays(monthStart, monthEnd);
  const passedMonthDays = getBusinessDays(monthStart, now);
  const remainingMonthDays = Math.max(0, totalMonthDays - passedMonthDays);
  const expectedMonthPct = totalMonthDays > 0 ? passedMonthDays / totalMonthDays : 1;

  const totalWeekDays = 5; // Assumindo segunda a sexta
  const passedWeekDays = getBusinessDays(weekStart, now);
  const remainingWeekDays = Math.max(0, totalWeekDays - passedWeekDays);
  const expectedWeekPct = totalWeekDays > 0 ? passedWeekDays / totalWeekDays : 1;

  const weekStartStr = format(weekStart, "yyyy-MM-dd");
  const weekEndStr = format(weekEnd, "yyyy-MM-dd");
  const monthStartStr = format(monthStart, "yyyy-MM-dd");
  const monthEndStr = format(monthEnd, "yyyy-MM-dd");

  const stats: Record<string, { faturado_mes: number; faturado_semana: number; pedidos: number }> = {};

  data.forEach((row: any) => {
    if (row.status && ["Cancelada", "Devolvida", "Dev. Integ.", "Dev. Parc."].includes(row.status)) return;
    const seller = row.representante || row.vendedora;
    if (!seller) return;

    const val = Number(row.valorSemFrete ?? row.valorItens ?? row.valor_sem_frete ?? row.valor_total ?? 0);
    const dia = String(row.data || row.data_pedido || "").slice(0, 10);

    if (!stats[seller]) {
      stats[seller] = { faturado_mes: 0, faturado_semana: 0, pedidos: 0 };
    }

    if (dia >= monthStartStr && dia <= monthEndStr) {
      stats[seller].faturado_mes += val;
      stats[seller].pedidos += 1;
    }
    if (dia >= weekStartStr && dia <= weekEndStr) {
      stats[seller].faturado_semana += val;
    }
  });

  const goalsMap = new Map<string, { meta: number; semanal: number }>();
  goals.forEach((g) => {
    const cur = goalsMap.get(g.vendedor) || { meta: 0, semanal: 0 };
    cur.meta += Number(g.meta_valor) || 0;
    cur.semanal += Number(g.meta_semanal) || 0;
    goalsMap.set(g.vendedor, cur);
  });

  const sellerStats = Object.entries(stats)
    .map(([name, s]) => {
      const goal = goalsMap.get(name);
      const metaMensal = goal?.meta || 0;
      const metaSemanal = goal?.semanal || metaMensal / 4;

      const pctMensal = metaMensal > 0 ? (s.faturado_mes / metaMensal) * 100 : 0;
      const faltaMensal = Math.max(0, metaMensal - s.faturado_mes);

      const pctSemanal = metaSemanal > 0 ? (s.faturado_semana / metaSemanal) * 100 : 0;
      const faltaSemanal = Math.max(0, metaSemanal - s.faturado_semana);

      let colorSemanal = "bg-destructive";
      let textSemanal = "text-destructive";
      if (pctSemanal >= 100) {
        colorSemanal = "bg-emerald-500";
        textSemanal = "text-emerald-500";
      } else if (metaSemanal > 0 && pctSemanal / 100 >= expectedWeekPct * 0.85) {
        colorSemanal = "bg-amber-500";
        textSemanal = "text-amber-500";
      }

      let colorMensal = "bg-destructive";
      let textMensal = "text-destructive";
      if (pctMensal >= 100) {
        colorMensal = "bg-emerald-500";
        textMensal = "text-emerald-500";
      } else if (metaMensal > 0 && pctMensal / 100 >= expectedMonthPct * 0.85) {
        colorMensal = "bg-amber-500";
        textMensal = "text-amber-500";
      }

      return {
        name,
        ...s,
        metaMensal,
        metaSemanal,
        pctMensal,
        faltaMensal,
        pctSemanal,
        faltaSemanal,
        colorSemanal,
        colorMensal,
        textSemanal,
        textMensal,
      };
    })
    .sort((a, b) => b.faturado_mes - a.faturado_mes);

  if (sellerStats.length === 0) return null;

  return (
    <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-6">
      {sellerStats.map((s, i) => (
        <AnimatedCard
          key={s.name}
          delay={i * 0.05}
          className="rounded-xl border border-border bg-card p-5 relative overflow-hidden group"
        >
          <div className="absolute inset-0 opacity-0 group-hover:opacity-100 transition-opacity duration-500 bg-gradient-to-br from-primary/5 to-transparent pointer-events-none" />

          <div className="flex justify-between items-start mb-5 relative z-10">
            <div>
              <h3 className="text-base font-bold text-foreground flex items-center gap-2">
                {s.name}
              </h3>
              <p className="text-[11px] text-muted-foreground font-mono mt-0.5">
                {s.pedidos} pedidos faturados no mês
              </p>
            </div>
            {s.pctMensal >= 100 ? (
              <div className="p-2 bg-emerald-500/10 rounded-full shrink-0" title="Meta Mensal Batida!">
                <CheckCircle className="w-5 h-5 text-emerald-500" />
              </div>
            ) : s.pctMensal >= 80 ? (
              <div className="p-2 bg-primary/10 rounded-full shrink-0" title="Bom ritmo mensal">
                <TrendingUp className="w-5 h-5 text-primary" />
              </div>
            ) : (
              <div className="p-2 bg-amber-500/10 rounded-full shrink-0" title="Atenção ao ritmo">
                <Clock className="w-5 h-5 text-amber-500" />
              </div>
            )}
          </div>

          <div className="space-y-4 relative z-10">
            {/* Meta Semanal */}
            <div className="bg-secondary/30 p-3.5 rounded-lg border border-border/50 space-y-3">
              <div className="flex items-center justify-between">
                <span className="text-[10px] font-mono uppercase tracking-widest text-muted-foreground flex items-center gap-1.5">
                  <Target className="w-3 h-3 text-primary" /> Meta Semanal
                </span>
                <span className="text-sm font-mono font-bold text-foreground">
                  {s.metaSemanal > 0 ? formatCurrency(s.metaSemanal) : "Não definida"}
                </span>
              </div>

              <div className="grid grid-cols-2 gap-2 text-xs">
                <div className="bg-background/50 p-2 rounded border border-border/30">
                  <p className="text-[9px] uppercase text-muted-foreground mb-0.5">
                    Já Atingido
                  </p>
                  <p className="font-mono font-bold text-foreground">
                    {formatCurrency(s.faturado_semana)}
                  </p>
                </div>
                <div className="bg-background/50 p-2 rounded border border-border/30">
                  <p className="text-[9px] uppercase text-muted-foreground mb-0.5">
                    Faltante
                  </p>
                  <p className="font-mono font-bold text-destructive">
                    {s.metaSemanal > 0 ? formatCurrency(s.faltaSemanal) : "—"}
                  </p>
                </div>
              </div>

              <div className="pt-1">
                <div className="flex justify-between items-center text-[10px] font-mono mb-1.5">
                  <span className="text-muted-foreground flex items-center gap-1">
                    <CalendarRange className="w-3 h-3" />
                    {remainingWeekDays} dias úteis restantes
                  </span>
                  <span className={`font-bold ${s.textSemanal}`}>
                    {s.metaSemanal > 0 ? `${s.pctSemanal.toFixed(1)}%` : "0%"}
                  </span>
                </div>
                <div className="h-1.5 w-full bg-background/80 rounded-full overflow-hidden border border-border/20">
                  <div
                    className={`h-full transition-all duration-700 ${s.colorSemanal}`}
                    style={{ width: `${Math.min(s.pctSemanal, 100)}%` }}
                  />
                </div>
              </div>
            </div>

            {/* Meta Mensal */}
            <div className="bg-secondary/30 p-3.5 rounded-lg border border-border/50 space-y-3">
              <div className="flex items-center justify-between">
                <span className="text-[10px] font-mono uppercase tracking-widest text-muted-foreground flex items-center gap-1.5">
                  <Target className="w-3 h-3 text-accent" /> Meta Mensal
                </span>
                <span className="text-sm font-mono font-bold text-foreground">
                  {s.metaMensal > 0 ? formatCurrency(s.metaMensal) : "Não definida"}
                </span>
              </div>

              <div className="grid grid-cols-2 gap-2 text-xs">
                <div className="bg-background/50 p-2 rounded border border-border/30">
                  <p className="text-[9px] uppercase text-muted-foreground mb-0.5">
                    Já Atingido
                  </p>
                  <p className="font-mono font-bold text-foreground">
                    {formatCurrency(s.faturado_mes)}
                  </p>
                </div>
                <div className="bg-background/50 p-2 rounded border border-border/30">
                  <p className="text-[9px] uppercase text-muted-foreground mb-0.5">
                    Faltante
                  </p>
                  <p className="font-mono font-bold text-destructive">
                    {s.metaMensal > 0 ? formatCurrency(s.faltaMensal) : "—"}
                  </p>
                </div>
              </div>

              <div className="pt-1">
                <div className="flex justify-between items-center text-[10px] font-mono mb-1.5">
                  <span className="text-muted-foreground flex items-center gap-1">
                    <CalendarRange className="w-3 h-3" />
                    {remainingMonthDays} dias úteis restantes
                  </span>
                  <span className={`font-bold ${s.textMensal}`}>
                    {s.metaMensal > 0 ? `${s.pctMensal.toFixed(1)}%` : "0%"}
                  </span>
                </div>
                <div className="h-1.5 w-full bg-background/80 rounded-full overflow-hidden border border-border/20">
                  <div
                    className={`h-full transition-all duration-700 ${s.colorMensal}`}
                    style={{ width: `${Math.min(s.pctMensal, 100)}%` }}
                  />
                </div>
              </div>
            </div>
          </div>
        </AnimatedCard>
      ))}
    </div>
  );
};
