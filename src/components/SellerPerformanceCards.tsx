import { AnimatedCard } from "./AnimatedComponents";
import { Progress } from "@/components/ui/progress";
import { CheckCircle, TrendingUp, Clock } from "lucide-react";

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
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());

  const mStart = new Date(today.getFullYear(), today.getMonth(), 1);
  const mEnd = new Date(today.getFullYear(), today.getMonth() + 1, 0);

  const dayOfWeek = today.getDay();
  const diffToMonday = dayOfWeek === 0 ? -6 : 1 - dayOfWeek;
  const wStart = new Date(today);
  wStart.setDate(today.getDate() + diffToMonday);
  const wEnd = new Date(wStart);
  wEnd.setDate(wStart.getDate() + 6);

  const formatYMD = (d: Date) => {
    const y = d.getFullYear();
    const m = String(d.getMonth() + 1).padStart(2, "0");
    const day = String(d.getDate()).padStart(2, "0");
    return `${y}-${m}-${day}`;
  };

  const getBizDays = (start: Date, end: Date) => {
    let count = 0;
    const cur = new Date(start);
    while (cur <= end) {
      const d = cur.getDay();
      if (d !== 0 && d !== 6) count++;
      cur.setDate(cur.getDate() + 1);
    }
    return count;
  };

  const getRemainingBiz = (end: Date) => {
    const tomorrow = new Date(today);
    tomorrow.setDate(tomorrow.getDate() + 1);
    if (tomorrow > end) return 0;
    return getBizDays(tomorrow, end);
  };

  const mTotalBiz = getBizDays(mStart, mEnd);
  const mRem = getRemainingBiz(mEnd);
  const mExpectedPct = mTotalBiz > 0 ? (mTotalBiz - mRem) / mTotalBiz : 1;

  const wTotalBiz = getBizDays(wStart, wEnd);
  const wRem = getRemainingBiz(wEnd);
  const wExpectedPct = wTotalBiz > 0 ? (wTotalBiz - wRem) / wTotalBiz : 1;

  const weekStartStr = formatYMD(wStart);
  const weekEndStr = formatYMD(wEnd);

  const stats: Record<string, { faturadoMes: number; faturadoSemana: number; pedidos: number }> = {};

  if (Array.isArray(data)) {
    data.forEach((row: any) => {
      if (row.status && ["Cancelada", "Devolvida", "Dev. Integ.", "Dev. Parc."].includes(row.status)) return;
      const seller = row.representante || row.vendedora;
      if (!seller) return;

      const val = row.valorSemFrete ?? row.valorItens ?? row.valor_sem_frete ?? row.valor_total ?? 0;
      const dia = String(row.data || row.data_pedido || "").slice(0, 10);

      if (!stats[seller]) {
        stats[seller] = { faturadoMes: 0, faturadoSemana: 0, pedidos: 0 };
      }

      // O painel já recebe os dados do mês atual filtrados pela página pai.
      stats[seller].faturadoMes += val;
      stats[seller].pedidos += 1;

      if (dia && dia >= weekStartStr && dia <= weekEndStr) {
        stats[seller].faturadoSemana += val;
      }
    });
  }

  const goalsMap = new Map<string, { meta: number; semanal: number }>();
  if (Array.isArray(goals)) {
    goals.forEach(g => {
      const cur = goalsMap.get(g.vendedor) || { meta: 0, semanal: 0 };
      cur.meta += Number(g.meta_valor) || 0;
      cur.semanal += Number(g.meta_semanal) || 0;
      goalsMap.set(g.vendedor, cur);
    });
  }

  const sellerStats = Object.entries(stats).map(([name, s]) => {
    const goal = goalsMap.get(name);
    const metaMes = goal?.meta || 0;
    const metaSem = goal?.semanal || (metaMes > 0 ? metaMes / 4 : 0);

    const pctMes = metaMes > 0 ? (s.faturadoMes / metaMes) * 100 : 0;
    const faltaMes = Math.max(0, metaMes - s.faturadoMes);

    const pctSem = metaSem > 0 ? (s.faturadoSemana / metaSem) * 100 : 0;
    const faltaSem = Math.max(0, metaSem - s.faturadoSemana);

    return {
      name,
      pedidos: s.pedidos,
      faturadoMes: s.faturadoMes,
      metaMes,
      pctMes,
      faltaMes,
      faturadoSemana: s.faturadoSemana,
      metaSem,
      pctSem,
      faltaSem,
    };
  }).sort((a, b) => b.faturadoMes - a.faturadoMes);

  if (sellerStats.length === 0) return null;

  const getColorClass = (pct: number, expectedPct: number) => {
    if (pct >= 100) return { bg: "[&>div]:!bg-emerald-500", text: "text-emerald-500", icon: CheckCircle, title: "Meta Batida!" };
    if (pct >= (expectedPct * 100) * 0.85) return { bg: "[&>div]:!bg-amber-500", text: "text-amber-500", icon: TrendingUp, title: "Próximo ou no ritmo" };
    return { bg: "[&>div]:!bg-destructive", text: "text-destructive", icon: Clock, title: "Abaixo do ritmo necessário" };
  };

  return (
    <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
      {sellerStats.map((s, i) => {
        const mColor = getColorClass(s.pctMes, mExpectedPct);
        const wColor = getColorClass(s.pctSem, wExpectedPct);
        const MainIcon = mColor.icon;

        return (
          <AnimatedCard key={s.name} delay={i * 0.05} className="rounded-xl border border-border bg-card p-5 relative overflow-hidden group">
            <div className="absolute inset-0 opacity-0 group-hover:opacity-100 transition-opacity duration-500 bg-gradient-to-br from-primary/5 to-transparent pointer-events-none" />
            
            <div className="flex justify-between items-start mb-5 relative z-10">
              <div>
                <h3 className="text-sm font-bold text-foreground">{s.name}</h3>
                <p className="text-[11px] text-muted-foreground mt-0.5">{s.pedidos} pedidos faturados no período</p>
              </div>
              <div className={`p-1.5 rounded-full bg-secondary ${mColor.text}`} title={mColor.title}>
                <MainIcon className="w-4 h-4" />
              </div>
            </div>

            <div className="space-y-4 relative z-10">
              {/* Meta Semanal */}
              <div className="bg-secondary/30 p-3.5 rounded-lg border border-border/50">
                <div className="flex justify-between items-center mb-3">
                  <span className="text-[10px] font-bold uppercase tracking-widest text-muted-foreground">
                    Meta Semanal
                  </span>
                  <span className="text-[10px] bg-secondary px-2 py-0.5 rounded-full text-muted-foreground font-mono">
                    {wRem}d úteis rest.
                  </span>
                </div>
                <div className="flex justify-between text-xs mb-1.5">
                  <span className="font-mono text-muted-foreground">
                    {formatCurrency(s.faturadoSemana)} <span className="opacity-50">/ {formatCurrency(s.metaSem)}</span>
                  </span>
                  <span className={`font-bold font-mono ${wColor.text}`}>{s.pctSem.toFixed(1)}%</span>
                </div>
                <Progress value={Math.min(s.pctSem, 100)} className={`h-2 ${wColor.bg}`} />
                <div className="mt-2 text-[10px] text-right">
                  <span className="text-muted-foreground uppercase tracking-wider mr-1">Falta:</span>
                  <span className="font-mono font-bold text-foreground">{formatCurrency(s.faltaSem)}</span>
                </div>
              </div>

              {/* Meta Mensal */}
              <div className="bg-secondary/30 p-3.5 rounded-lg border border-border/50">
                <div className="flex justify-between items-center mb-3">
                  <span className="text-[10px] font-bold uppercase tracking-widest text-muted-foreground">
                    Meta Mensal
                  </span>
                  <span className="text-[10px] bg-secondary px-2 py-0.5 rounded-full text-muted-foreground font-mono">
                    {mRem}d úteis rest.
                  </span>
                </div>
                <div className="flex justify-between text-xs mb-1.5">
                  <span className="font-mono text-muted-foreground">
                    {formatCurrency(s.faturadoMes)} <span className="opacity-50">/ {formatCurrency(s.metaMes)}</span>
                  </span>
                  <span className={`font-bold font-mono ${mColor.text}`}>{s.pctMes.toFixed(1)}%</span>
                </div>
                <Progress value={Math.min(s.pctMes, 100)} className={`h-2 ${mColor.bg}`} />
                <div className="mt-2 text-[10px] text-right">
                  <span className="text-muted-foreground uppercase tracking-wider mr-1">Falta:</span>
                  <span className="font-mono font-bold text-foreground">{formatCurrency(s.faltaMes)}</span>
                </div>
              </div>
            </div>
          </AnimatedCard>
        );
      })}
    </div>
  );
};

export default SellerPerformanceCards;
