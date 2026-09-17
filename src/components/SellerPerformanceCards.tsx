import React, { useMemo } from "react";
import { AnimatedCard } from "./AnimatedComponents";
import { Progress } from "@/components/ui/progress";
import { CheckCircle, TrendingUp, Clock, CalendarRange } from "lucide-react";
import { startOfWeek, endOfWeek, format } from "date-fns";

interface SellerPerformanceCardsProps {
  data: any[];
  goals?: any[];
}

export const SellerPerformanceCards: React.FC<SellerPerformanceCardsProps> = ({ data, goals = [] }) => {
  const formatCurrency = (val: number) => {
    return val.toLocaleString("pt-BR", {
      style: "currency",
      currency: "BRL",
    });
  };

  const weekStart = useMemo(() => format(startOfWeek(new Date(), { weekStartsOn: 1 }), "yyyy-MM-dd"), []);
  const weekEnd = useMemo(() => format(endOfWeek(new Date(), { weekStartsOn: 1 }), "yyyy-MM-dd"), []);

  const sellerStats = useMemo(() => {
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
      if (dia && dia >= weekStart && dia <= weekEnd) stats[seller].semana += val;
    });

    const goalsMap = new Map<string, { meta: number; semanal: number }>();
    goals.forEach(g => {
      const cur = goalsMap.get(g.vendedor) || { meta: 0, semanal: 0 };
      cur.meta += Number(g.meta_valor) || 0;
      cur.semanal += Number(g.meta_semanal) || 0;
      goalsMap.set(g.vendedor, cur);
    });

    return Object.entries(stats).map(([name, s]) => {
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
  }, [data, goals, weekStart, weekEnd]);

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
            ) : s.pct >= 80 ? (
              <div className="p-1.5 bg-primary/10 rounded-full" title="Quase lá">
                <TrendingUp className="w-4 h-4 text-primary" />
              </div>
            ) : (
              <div className="p-1.5 bg-amber-500/10 rounded-full" title="Atenção ao ritmo">
                <Clock className="w-4 h-4 text-amber-500" />
              </div>
            )}
          </div>

          <div className="space-y-4 relative z-10">
            <div>
              <div className="flex justify-between text-xs mb-1.5">
                <span className="text-muted-foreground">Progresso da Meta</span>
                <span className="font-bold text-primary">{s.pct.toFixed(1)}%</span>
              </div>
              <Progress value={Math.min(s.pct, 100)} className="h-2" />
            </div>

            <div className="grid grid-cols-2 gap-3 pt-2">
              <div>
                <p className="text-[10px] uppercase tracking-wider text-muted-foreground mb-1">Faturado</p>
                <p className="text-sm font-mono font-bold text-foreground">{formatCurrency(s.faturado)}</p>
              </div>
              <div>
                <p className="text-[10px] uppercase tracking-wider text-muted-foreground mb-1">Meta Mensal</p>
                <p className="text-sm font-mono font-bold text-foreground">{s.meta > 0 ? formatCurrency(s.meta) : "Não definida"}</p>
              </div>
              <div>
                <p className="text-[10px] uppercase tracking-wider text-muted-foreground mb-1">Falta p/ Meta</p>
                <p className="text-sm font-mono font-bold text-destructive">{s.meta > 0 ? formatCurrency(s.falta) : "—"}</p>
              </div>
              <div>
                <p className="text-[10px] uppercase tracking-wider text-muted-foreground mb-1">Ticket Médio</p>
                <p className="text-sm font-mono font-bold text-foreground">{formatCurrency(s.ticket)}</p>
              </div>
              <div className="col-span-2 bg-secondary/30 p-2.5 rounded-lg mt-1 flex justify-between items-center border border-border/50">
                <p className="text-[10px] uppercase tracking-wider text-muted-foreground">Meta Semanal (Proporcional)</p>
                <p className="text-xs font-mono font-bold text-primary">{s.metaSemanal > 0 ? formatCurrency(s.metaSemanal) : "—"}</p>
              </div>
            </div>
          </div>
        </AnimatedCard>
      ))}
    </div>
  );
};
