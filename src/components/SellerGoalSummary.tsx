import { useMemo } from "react";
import { Card, CardHeader, CardTitle, CardContent } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Target, Award, TrendingUp, DollarSign } from "lucide-react";
import { format, startOfMonth, endOfMonth, startOfWeek, addDays, differenceInWeeks } from "date-fns";

interface SalesOrderMin {
  vendedora: string;
  data_pedido: string;
  categoria: string;
  canal: string;
  valor_sem_frete: number;
  valor_total: number;
  status: string;
}

interface SellerGoal {
  vendedor: string;
  meta_valor: number;
  meta_semanal: number;
  bonus_semanal: number;
  canal: string;
}

interface CommissionRate {
  vendedor: string;
  canal: string;
  percentual: number;
  pct_start: number;
  pct_media: number;
  pct_top: number;
  pct_bonus: number;
}

interface SellerGoalSummaryProps {
  sellerGoals: SellerGoal[];
  commissionRates: CommissionRate[];
  allData: SalesOrderMin[];
  year: number;
  month: number; // 0-indexed
}

const fmt = (val: number) =>
  `R$ ${val.toLocaleString("pt-BR", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

function getWeeksInMonth(year: number, month: number) {
  const monthStart = startOfMonth(new Date(year, month, 1));
  const monthEnd = endOfMonth(monthStart);
  const weeks: Array<{ start: string; end: string }> = [];
  let current = monthStart;
  while (current <= monthEnd) {
    const weekStart = startOfWeek(current, { weekStartsOn: 1 });
    const weekEnd = addDays(weekStart, 5);
    const clampedStart = weekStart < monthStart ? monthStart : weekStart;
    const clampedEnd = weekEnd > monthEnd ? monthEnd : weekEnd;
    if (clampedStart <= clampedEnd) {
      const startStr = format(clampedStart, "yyyy-MM-dd");
      const endStr = format(clampedEnd, "yyyy-MM-dd");
      const alreadyExists = weeks.some(w => w.start === startStr);
      if (!alreadyExists) {
        weeks.push({ start: startStr, end: endStr });
      }
    }
    current = addDays(clampedStart, 7);
  }
  return weeks;
}

export default function SellerGoalSummary({
  sellerGoals,
  commissionRates,
  allData,
  year,
  month,
}: SellerGoalSummaryProps) {
  const summaries = useMemo(() => {
    const monthStart = format(startOfMonth(new Date(year, month, 1)), "yyyy-MM-dd");
    const monthEnd = format(endOfMonth(new Date(year, month, 1)), "yyyy-MM-dd");
    const weeks = getWeeksInMonth(year, month);

    const goalsBySellerChannel = new Map<string, SellerGoal>();
    sellerGoals
      .filter(g => (g.meta_valor || 0) > 0)
      .forEach(g => {
        const channelKey = (g.canal || "").trim().toLowerCase();
        const key = `${g.vendedor}::${channelKey}`;
        const existing = goalsBySellerChannel.get(key);
        if (!existing || (g.meta_valor || 0) > (existing.meta_valor || 0)) {
          goalsBySellerChannel.set(key, g);
        }
      });

    return Array.from(goalsBySellerChannel.values()).map(goal => {
      const normalizedCanal = (goal.canal || "").trim().toLowerCase();

      // Monthly sales
      const vendedorSales = allData.filter(d => {
        const date = d.data_pedido?.substring(0, 10);
        if (!date || date < monthStart || date > monthEnd) return false;
        if (d.categoria === "Interna") return false;
        if (d.status !== "Faturada") return false;
        return d.vendedora === goal.vendedor;
      });

      const canalSales = normalizedCanal
        ? vendedorSales.filter(d => {
            const cat = (d.categoria || "").trim().toLowerCase();
            const can = (d.canal || "").trim().toLowerCase();
            return cat === normalizedCanal || can === normalizedCanal;
          })
        : vendedorSales;

      const realizado = canalSales.reduce(
        (sum, d) => sum + (d.valor_sem_frete ?? d.valor_total ?? 0),
        0
      );
      const meta = goal.meta_valor || 0;
      const pct = meta > 0 ? Math.round((realizado / meta) * 100) : 0;

      // Weekly goals achieved count
      let weeksAchieved = 0;
      let totalWeekBonus = 0;
      const weekMeta = goal.meta_semanal || 0;
      const weekBonus = goal.bonus_semanal || 0;

      if (weekMeta > 0) {
        for (const week of weeks) {
          const weekSales = canalSales.filter(d => {
            const date = d.data_pedido?.substring(0, 10);
            if (!date) return false;
            return date >= week.start && date <= week.end;
          });
          const weekReal = weekSales.reduce(
            (sum, d) => sum + (d.valor_sem_frete ?? d.valor_total ?? 0),
            0
          );
          if (weekReal >= weekMeta) {
            weeksAchieved++;
            totalWeekBonus += weekBonus;
          }
        }
      }

      // Commission calculation
      const commMatch = commissionRates.find(
        c =>
          c.vendedor === goal.vendedor &&
          (c.canal || "").trim().toLowerCase() === normalizedCanal
      );
      const commDefault = commissionRates.find(
        c => c.vendedor === goal.vendedor && !(c.canal || "").trim()
      );
      const comm = commMatch || commDefault || null;

      let commissionPct = 0;
      let tierLabel = "Abaixo";
      if (comm) {
        if (comm.pct_bonus > 0 && pct > 100) {
          commissionPct = comm.pct_bonus;
          tierLabel = "🚀 Bônus";
        } else if (comm.pct_top > 0 && pct >= 100) {
          commissionPct = comm.pct_top;
          tierLabel = "🏆 Top";
        } else if (comm.pct_media > 0 && pct >= 80) {
          commissionPct = comm.pct_media;
          tierLabel = "⚡ Média";
        } else if (comm.pct_start > 0 && pct >= 60) {
          commissionPct = comm.pct_start;
          tierLabel = "🔥 Start";
        } else {
          tierLabel = "🏃 Abaixo";
        }
      }

      const commissionValue = comm?.tier_mode === "valor"
        ? commissionPct
        : (realizado * commissionPct) / 100;

      const totalGanho = commissionValue + totalWeekBonus;

      return {
        vendedor: goal.vendedor,
        canal: goal.canal || "Geral",
        realizado,
        meta,
        pct,
        weeksAchieved,
        totalWeeks: weeks.length,
        weekMeta,
        weekBonus,
        totalWeekBonus,
        commissionPct,
        commissionValue,
        tierLabel,
        totalGanho,
        tierMode: comm?.tier_mode || "pct",
      };
    }).sort((a, b) => b.realizado - a.realizado);
  }, [sellerGoals, commissionRates, allData, year, month]);

  if (summaries.length === 0) {
    return null;
  }

  return (
    <div className="space-y-3">
      <h3 className="text-xs font-mono uppercase tracking-widest text-muted-foreground flex items-center gap-2">
        <Award className="w-4 h-4 text-primary" /> Resumo de Metas Atingidas por Vendedor
      </h3>
      <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-3">
        {summaries.map(s => {
          const metaBatida = s.pct >= 100;
          return (
            <Card
              key={`${s.vendedor}-${s.canal}`}
              className={`border transition-all hover:shadow-lg ${
                metaBatida
                  ? "border-accent/40 bg-accent/5"
                  : "border-border bg-card"
              }`}
            >
              <CardHeader className="pb-2">
                <div className="flex items-center justify-between">
                  <CardTitle className="text-sm font-bold text-foreground flex items-center gap-2">
                    <Target className="w-4 h-4 text-primary" />
                    {s.vendedor}
                  </CardTitle>
                  <Badge
                    variant="outline"
                    className={`text-[10px] font-bold ${
                      metaBatida
                        ? "bg-accent/10 text-accent border-accent/30"
                        : s.pct >= 80
                          ? "bg-primary/10 text-primary border-primary/30"
                          : s.pct >= 60
                            ? "bg-yellow-500/10 text-yellow-600 border-yellow-500/30"
                            : "bg-destructive/10 text-destructive border-destructive/30"
                    }`}
                  >
                    {s.pct}% da meta
                  </Badge>
                </div>
                {s.canal !== "Geral" && (
                  <span className="text-[10px] font-mono text-muted-foreground">
                    Canal: {s.canal}
                  </span>
                )}
              </CardHeader>
              <CardContent className="space-y-3 pt-0">
                {/* Texto descritivo no formato solicitado */}
                <div className="text-xs leading-relaxed text-muted-foreground space-y-1.5">
                  <p>
                    <span className="font-semibold text-foreground">{s.vendedor}</span>{" "}
                    vendeu{" "}
                    <span className="font-bold text-primary">{fmt(s.realizado)}</span>{" "}
                    de uma meta de{" "}
                    <span className="font-semibold text-foreground">{fmt(s.meta)}</span>.
                  </p>

                  {s.commissionPct > 0 && (
                    <p className="flex items-center gap-1">
                      <DollarSign className="w-3 h-3 text-accent shrink-0" />
                      Com este valor, na faixa{" "}
                      <span className="font-semibold">{s.tierLabel}</span>
                      {s.tierMode === "valor" ? (
                        <>, ganha <span className="font-bold text-accent">{fmt(s.commissionValue)}</span> de comissão.</>
                      ) : (
                        <> ({s.commissionPct}%), ganha{" "}
                        <span className="font-bold text-accent">{fmt(s.commissionValue)}</span> de comissão.</>
                      )}
                    </p>
                  )}

                  {s.weekMeta > 0 && (
                    <p className="flex items-center gap-1">
                      <TrendingUp className="w-3 h-3 text-primary shrink-0" />
                      Atingiu{" "}
                      <span className="font-bold text-foreground">
                        {s.weeksAchieved} de {s.totalWeeks}
                      </span>{" "}
                      meta(s) semanal(is)
                      {s.totalWeekBonus > 0 && (
                        <>, ganhando{" "}
                        <span className="font-bold text-accent">{fmt(s.totalWeekBonus)}</span>{" "}
                        em bônus semanais</>
                      )}
                      .
                    </p>
                  )}
                </div>

                {/* Total */}
                <div className="pt-2 border-t border-border/50 flex items-center justify-between">
                  <span className="text-[10px] font-mono uppercase text-muted-foreground">
                    Total Estimado
                  </span>
                  <span className="text-sm font-mono font-bold text-accent">
                    {fmt(s.totalGanho)}
                  </span>
                </div>
              </CardContent>
            </Card>
          );
        })}
      </div>
    </div>
  );
}
