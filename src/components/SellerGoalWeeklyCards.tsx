import { useMemo } from "react";
import { saleValue, isCountableSale } from "@/lib/salesRules";
import { AnimatedCard } from "./AnimatedComponents";
import { Progress } from "@/components/ui/progress";
import { Badge } from "@/components/ui/badge";
import { Target, Award, TrendingUp, CheckCircle2, Circle } from "lucide-react";
import { format, startOfMonth, endOfMonth, startOfWeek, addDays } from "date-fns";

interface SalesOrderMin {
  vendedora: string;
  data_pedido: string;
  categoria: string;
  canal: string;
  valor_sem_frete: number;
  valor_total: number;
  status: string;
  numero_pedido?: string;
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
  /** Quando "valor", os campos pct_start/media/top/bonus são um valor fixo em R$, não um percentual */
  tier_mode?: "pct" | "valor";
  thr_mode?: "pct" | "valor";
  thr_start?: number;
  thr_media?: number;
  thr_top?: number;
  thr_bonus?: number;
}

interface SellerGoalWeeklyCardsProps {
  sellerGoals: SellerGoal[];
  commissionRates: CommissionRate[];
  allData: SalesOrderMin[];
  year: number;
  month: number; // 0-indexed
  /** NFs faturadas que ainda aguardam validação do administrador (viram a linha "sem pendentes"). */
  pendingNfs?: Set<string>;
}

const fmt = (val: number) =>
  `R$ ${val.toLocaleString("pt-BR", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

const DEFAULT_THR = { start: 60, media: 80, top: 100, bonus: 101 };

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
      if (!weeks.some(w => w.start === startStr)) {
        weeks.push({ start: startStr, end: endStr });
      }
    }
    current = addDays(clampedStart, 7);
  }
  return weeks;
}

export default function SellerGoalWeeklyCards({
  sellerGoals,
  commissionRates,
  allData,
  year,
  month,
  pendingNfs,
}: SellerGoalWeeklyCardsProps) {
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

      const allVendedorSales = allData.filter(d => {
        const date = d.data_pedido?.substring(0, 10);
        if (!date || date < monthStart || date > monthEnd) return false;
        if (d.categoria === "Interna") return false;
        return d.vendedora === goal.vendedor;
      });

      const faturadas = allVendedorSales.filter(d => isCountableSale(d));
      const devolvidas = allVendedorSales.filter(d =>
        ["Devolvida", "Dev. Integ.", "Dev. Parc."].includes(d.status)
      );

      const filterCanal = (arr: typeof allVendedorSales) =>
        normalizedCanal
          ? arr.filter(d => {
              const cat = (d.categoria || "").trim().toLowerCase();
              const can = (d.canal || "").trim().toLowerCase();
              return cat === normalizedCanal || can === normalizedCanal;
            })
          : arr;

      const weekMeta = goal.meta_semanal || 0;
      const weekBonus = goal.bonus_semanal || 0;
      const meta = goal.meta_valor || 0;
      const todayStr = format(new Date(), "yyyy-MM-dd");

      const commMatch = commissionRates.find(
        c => c.vendedor === goal.vendedor && (c.canal || "").trim().toLowerCase() === normalizedCanal
      );
      const commDefault = commissionRates.find(
        c => c.vendedor === goal.vendedor && !(c.canal || "").trim()
      );
      const comm = commMatch || commDefault || null;

      // Calcula meta, semanas e comissão para um conjunto de faturadas (com ou sem as NFs pendentes de validação).
      const calc = (fats: typeof faturadas) => {
        // Para as metas semanais ainda usamos só faturadas (sem deduzir devolução semanal)
        const canalSales = filterCanal(fats);

        // Realizado = faturado válido do canal (devolução não abate da meta). % exato: 99,7% não vira "100%" e não bate a meta.
        const realizadoBruto = canalSales.reduce((sum, d) => sum + saleValue(d), 0);
        const realizado = realizadoBruto;
        const pct = meta > 0 ? (realizado / meta) * 100 : 0;
        const devRows = filterCanal(devolvidas);
        const totalDevolvido = devRows.reduce((sum, d) => sum + saleValue(d), 0);

        let totalWeekBonus = 0;
        const weekBreakdown = weeks.map(week => {
          const weekSales = canalSales.filter(d => {
            const date = d.data_pedido?.substring(0, 10);
            return !!date && date >= week.start && date <= week.end;
          });
          const weekReal = weekSales.reduce((sum, d) => sum + saleValue(d), 0);
          const hit = weekMeta > 0 && weekReal >= weekMeta;
          const wpct = weekMeta > 0 ? Math.round((weekReal / weekMeta) * 100) : 0;
          const falta = Math.max(0, weekMeta - weekReal);
          const isCurrent = todayStr >= week.start && todayStr <= week.end;
          const isFuture = todayStr < week.start;
          if (hit) totalWeekBonus += weekBonus;
          return { ...week, weekReal, hit, pct: wpct, falta, isCurrent, isFuture };
        });
        const weeksAchieved = weekBreakdown.filter(w => w.hit).length;

        const thrOf = (key: "start" | "media" | "top" | "bonus") => {
          const raw = comm ? comm[`thr_${key}` as keyof CommissionRate] : undefined;
          const num = raw == null ? NaN : Number(raw);
          return Number.isFinite(num) && num > 0 ? num : DEFAULT_THR[key];
        };
        const hitLevel = (key: "start" | "media" | "top" | "bonus") => {
          const level = thrOf(key);
          return comm?.thr_mode === "valor" ? realizado >= level : pct >= level;
        };

        let commissionPct = 0;
        let tierLabel = "Abaixo da meta";
        if (comm) {
          if (comm.pct_bonus > 0 && hitLevel("bonus")) { commissionPct = comm.pct_bonus; tierLabel = "🚀 Bônus"; }
          else if (comm.pct_top > 0 && hitLevel("top")) { commissionPct = comm.pct_top; tierLabel = "🏆 Top"; }
          else if (comm.pct_media > 0 && hitLevel("media")) { commissionPct = comm.pct_media; tierLabel = "⚡ Média"; }
          else if (comm.pct_start > 0 && hitLevel("start")) { commissionPct = comm.pct_start; tierLabel = "🔥 Start"; }
        }

        const isValorMode = comm?.tier_mode === "valor";
        const commissionValue = isValorMode ? commissionPct : (Math.max(0, realizado - totalDevolvido) * commissionPct) / 100; // devolução abate a comissão
        const totalGanho = commissionValue + totalWeekBonus;
        return { realizado, realizadoBruto, totalDevolvido, devNfs: [...new Set(devRows.map(d => String((d as any).numero_pedido ?? "").trim() || "sem NF"))], pct, weeksAchieved, totalWeekBonus, weekBreakdown, commissionPct, commissionValue, isValorMode, tierLabel, totalGanho };
      };

      const cur = calc(faturadas);
      // Visão "sem pendentes": desconsidera as NFs que ainda aguardam validação do administrador.
      const pendList = pendingNfs && pendingNfs.size > 0
        ? filterCanal(faturadas).filter(d => pendingNfs.has(String(d.numero_pedido ?? "").trim()))
        : [];
      const sem = pendList.length > 0
        ? calc(faturadas.filter(d => !pendingNfs!.has(String(d.numero_pedido ?? "").trim())))
        : null;
      const pendValor = pendList.reduce((sum, d) => sum + saleValue(d), 0);
      const pendNfs = [...new Set(pendList.map(d => String(d.numero_pedido ?? "").trim()))];

      return {
        vendedor: goal.vendedor,
        canal: goal.canal || "Geral",
        realizado: cur.realizado,
        meta,
        pct: cur.pct,
        weeksAchieved: cur.weeksAchieved,
        totalWeeks: cur.weekBreakdown.length,
        weekMeta,
        weekBonus,
        totalWeekBonus: cur.totalWeekBonus,
        weekBreakdown: cur.weekBreakdown,
        commissionPct: cur.commissionPct,
        commissionValue: cur.commissionValue,
        isValorMode: cur.isValorMode,
        tierLabel: cur.tierLabel,
        totalGanho: cur.totalGanho,
        totalDevolvido: cur.totalDevolvido,
        devNfs: cur.devNfs,
        sem,
        pendValor,
        pendNfs,
      };
    }).sort((a, b) => b.realizado - a.realizado);
  }, [sellerGoals, commissionRates, allData, year, month, pendingNfs]);

  if (summaries.length === 0) return null;

  const getMetaColor = (pct: number) => {
    if (pct >= 100) return { bg: "[&>div]:!bg-emerald-500", text: "text-emerald-500", badge: "bg-emerald-500/10 text-emerald-500 border-emerald-500/30" };
    if (pct >= 80) return { bg: "[&>div]:!bg-primary", text: "text-primary", badge: "bg-primary/10 text-primary border-primary/30" };
    if (pct >= 60) return { bg: "[&>div]:!bg-amber-500", text: "text-amber-500", badge: "bg-amber-500/10 text-amber-600 border-amber-500/30" };
    return { bg: "[&>div]:!bg-destructive", text: "text-destructive", badge: "bg-destructive/10 text-destructive border-destructive/30" };
  };

  return (
    <div className="space-y-3">
      <h3 className="text-xs font-mono uppercase tracking-widest text-muted-foreground flex items-center gap-2">
        <Award className="w-4 h-4 text-primary" /> Metas, Comissões & Bônus Semanais por Vendedor
      </h3>
      <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
        {summaries.map((s, i) => {
          const color = getMetaColor(s.pct);
          return (
            <AnimatedCard
              key={`${s.vendedor}-${s.canal}`}
              delay={i * 0.05}
              className="rounded-xl border border-border bg-card p-5 relative overflow-hidden group"
            >
              <div className="absolute inset-0 opacity-0 group-hover:opacity-100 transition-opacity duration-500 bg-gradient-to-br from-primary/5 to-transparent pointer-events-none" />

              <div className="flex justify-between items-start mb-4 relative z-10">
                <div>
                  <h4 className="text-sm font-bold text-foreground">{s.vendedor}</h4>
                  {s.canal !== "Geral" && (
                    <p className="text-[10px] text-muted-foreground mt-0.5 font-mono">Canal: {s.canal}</p>
                  )}
                </div>
                <Badge variant="outline" className={`text-[10px] font-bold shrink-0 ${color.badge}`}>
                  {s.tierLabel}
                </Badge>
              </div>

              <div className="space-y-4 relative z-10">
                {/* Meta mensal */}
                <div className="bg-secondary/30 p-3.5 rounded-lg border border-border/50">
                  <div className="flex justify-between items-center mb-2">
                    <span className="text-[10px] font-bold uppercase tracking-widest text-muted-foreground flex items-center gap-1.5">
                      <Target className="w-3 h-3" /> Meta Mensal
                    </span>
                    <span className={`font-bold font-mono text-xs ${color.text}`}>{s.pct.toFixed(1)}%</span>
                  </div>
                  <div className="flex justify-between text-xs mb-1.5">
                    <span className="font-mono text-muted-foreground">
                      {fmt(s.realizado)} <span className="opacity-50">/ {fmt(s.meta)}</span>
                    </span>
                    <span className="font-mono text-muted-foreground">
                      {s.pct >= 100 ? (
                        <span className="text-emerald-500 font-bold">Meta batida ✓</span>
                      ) : (
                        <>Faltam {fmt(s.meta - s.realizado)}</>
                      )}
                    </span>
                  </div>
                  <Progress value={Math.min(s.pct, 100)} className={`h-2 ${color.bg}`} />
                </div>

                {s.totalDevolvido > 0 && (
                  <div className="rounded-lg border border-destructive/40 bg-destructive/5 p-3 text-sm">
                    <span className="font-bold text-destructive">Devolvido (abatido da comissão): {fmt(s.totalDevolvido)}</span>
                    <span className="text-muted-foreground"> · NF {s.devNfs.slice(0, 6).join(", ")}{s.devNfs.length > 6 ? "…" : ""}</span>
                  </div>
                )}

                {/* Visão sem as NFs pendentes de validação: bate a meta? chega na comissão? */}
                {s.sem && (
                  <div className="rounded-lg border-2 border-amber-500/50 bg-amber-500/10 p-3.5 space-y-2">
                    <div className="flex items-center justify-between">
                      <span className="text-[11px] font-bold uppercase tracking-widest text-amber-700 dark:text-amber-400">Sem os pendentes</span>
                      <span className="text-xs font-mono font-bold text-amber-700 dark:text-amber-400">
                        − {fmt(s.pendValor)} em {s.pendNfs.length} NF{s.pendNfs.length !== 1 ? "s" : ""}
                      </span>
                    </div>
                    <div className="flex justify-between text-sm font-mono">
                      <span className="font-bold">{fmt(s.sem.realizado)} <span className="opacity-60 font-normal">/ {fmt(s.meta)}</span></span>
                      <span className="font-bold">{s.sem.pct.toFixed(1)}%</span>
                    </div>
                    <Progress value={Math.min(s.sem.pct, 100)} className="h-2 [&>div]:!bg-amber-500" />
                    <div className="flex flex-wrap items-center gap-2 text-xs">
                      <span className={`rounded px-2 py-0.5 font-bold ${s.sem.pct >= 100 ? "bg-emerald-500/15 text-emerald-600" : "bg-destructive/10 text-destructive"}`}>
                        {s.sem.pct >= 100 ? "Bate a meta ✓" : "Não bate a meta"}
                      </span>
                      <span className={`rounded px-2 py-0.5 font-bold ${s.sem.commissionPct > 0 ? "bg-emerald-500/15 text-emerald-600" : "bg-destructive/10 text-destructive"}`}>
                        {s.sem.commissionPct > 0 ? `Comissão: ${s.sem.tierLabel}` : "Sem comissão"}
                      </span>
                      <span className="ml-auto font-mono font-bold">A receber: {fmt(s.sem.totalGanho)}</span>
                    </div>
                    {s.tierLabel !== s.sem.tierLabel && (
                      <div className="text-xs font-semibold text-destructive">
                        ⚠ A faixa depende da validação: {s.tierLabel} → {s.sem.tierLabel}. NFs: {s.pendNfs.slice(0, 6).join(", ")}{s.pendNfs.length > 6 ? "…" : ""}
                      </div>
                    )}
                  </div>
                )}

                {/* Metas semanais */}
                {s.weekMeta > 0 && (
                  <div className="bg-secondary/30 p-3.5 rounded-lg border border-border/50">
                    <div className="flex justify-between items-center mb-2.5">
                      <span className="text-[10px] font-bold uppercase tracking-widest text-muted-foreground flex items-center gap-1.5">
                        <TrendingUp className="w-3 h-3" /> Metas Semanais
                      </span>
                      <span className="text-[10px] font-mono font-bold text-foreground">
                        {s.weeksAchieved}/{s.totalWeeks} batidas
                      </span>
                    </div>
                    <div className="flex items-center gap-1.5">
                      {s.weekBreakdown.map((w, wi) => (
                        <div
                          key={w.start}
                          title={`Semana ${wi + 1}: ${fmt(w.weekReal)} / ${fmt(s.weekMeta)}`}
                          className={`flex-1 flex items-center justify-center py-1.5 rounded-md text-[9px] font-bold gap-1 ${
                            w.hit
                              ? "bg-emerald-500/15 text-emerald-500"
                              : w.isCurrent
                                ? "bg-amber-500/15 text-amber-600 dark:text-amber-400"
                                : w.isFuture
                                  ? "bg-secondary text-muted-foreground/40"
                                  : "bg-secondary text-muted-foreground/60"
                          } ${w.isCurrent ? "ring-1 ring-amber-500/50" : ""}`}
                        >
                          {w.hit ? <CheckCircle2 className="w-3 h-3" /> : <Circle className="w-3 h-3" />}
                          S{wi + 1}
                        </div>
                      ))}
                    </div>

                    {/* Barra de progresso por semana, com realizado e falta */}
                    <div className="mt-2.5 space-y-2">
                      {s.weekBreakdown.map((w, wi) => (
                        <div key={w.start}>
                          <div className="flex items-center justify-between text-[10px] mb-1">
                            <span className={`font-mono ${w.isCurrent ? "font-bold text-foreground" : "text-muted-foreground"}`}>
                              S{wi + 1}
                              {w.isCurrent && <span className="ml-1 text-amber-600 dark:text-amber-400">(atual)</span>}
                            </span>
                            <span className="font-mono text-muted-foreground">
                              {fmt(w.weekReal)} <span className="opacity-50">/ {fmt(s.weekMeta)}</span>
                            </span>
                          </div>
                          <Progress
                            value={Math.min(w.pct, 100)}
                            className={`h-1.5 ${
                              w.hit
                                ? "[&>div]:!bg-emerald-500"
                                : w.isFuture
                                  ? "[&>div]:!bg-muted-foreground/20"
                                  : "[&>div]:!bg-amber-500"
                            }`}
                          />
                          <div className="mt-0.5 text-[9px] font-mono">
                            {w.hit ? (
                              <span className="text-emerald-500 font-bold">
                                Meta batida{s.weekBonus > 0 ? ` — bônus ${fmt(s.weekBonus)}` : ""}
                              </span>
                            ) : w.isFuture ? (
                              <span className="text-muted-foreground/60">Ainda não começou</span>
                            ) : (
                              <span className="text-amber-600 dark:text-amber-400">
                                Faltam {fmt(w.falta)} ({100 - w.pct > 0 ? 100 - w.pct : 0}%)
                              </span>
                            )}
                          </div>
                        </div>
                      ))}
                    </div>

                    {s.totalWeekBonus > 0 && (
                      <div className="mt-2 text-[10px] text-right">
                        <span className="text-muted-foreground uppercase tracking-wider mr-1">Bônus semanal:</span>
                        <span className="font-mono font-bold text-emerald-500">{fmt(s.totalWeekBonus)}</span>
                      </div>
                    )}
                  </div>
                )}

                {/* Comissão + total estimado */}
                <div className="pt-1 flex items-center justify-between">
                  <div className="text-[10px] text-muted-foreground">
                    {s.commissionPct > 0 ? (
                      s.isValorMode ? (
                        <>Comissão fixa da faixa: <span className="font-bold text-foreground">{fmt(s.commissionValue)}</span></>
                      ) : (
                        <>Comissão <span className="font-bold text-foreground">{s.commissionPct}%</span> ({fmt(s.commissionValue)})</>
                      )
                    ) : (
                      "Sem comissão na faixa atual"
                    )}
                  </div>
                  <div className="text-right">
                    <p className="text-[9px] font-mono uppercase text-muted-foreground">Total a Receber</p>
                    <p className="text-base font-mono font-bold text-accent">{fmt(s.totalGanho)}</p>
                  </div>
                </div>
              </div>
            </AnimatedCard>
          );
        })}
      </div>
    </div>
  );
}
