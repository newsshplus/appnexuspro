import { AnimatedCard } from "./AnimatedComponents";
import { isCountableSale, saleValue } from "@/lib/salesRules";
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


  // Mesmo critério do Ranking de Vendas da War Room: um card por vendedor + canal da meta, só pedidos Faturada,
  // valor sem frete, e uma linha "sem meta" para o faturado que nenhuma meta cobre (assim tudo fecha com o total).
  const norm = (v: any) => String(v ?? "").trim().toLowerCase();
  const weekStartStr = formatYMD(wStart < mStart ? mStart : wStart);
  const weekEndRaw = new Date(wStart);
  weekEndRaw.setDate(wStart.getDate() + 5); // segunda a sábado
  const weekEndStr = formatYMD(weekEndRaw > mEnd ? mEnd : weekEndRaw);

  const sales = (Array.isArray(data) ? data : []).filter((row: any) => isCountableSale(row) && (row.representante || row.vendedora));
  const sellerOf = (row: any) => String(row.representante || row.vendedora);

  // Metas únicas por vendedor+canal (mantém a maior quando há duplicidade) e só com valor.
  const goalByKey = new Map<string, any>();
  (Array.isArray(goals) ? goals : [])
    .filter((g: any) => Number(g.meta_valor) > 0)
    .forEach((g: any) => {
      const key = `${g.vendedor}::${norm(g.canal)}`;
      const cur = goalByKey.get(key);
      if (!cur || Number(g.meta_valor) > Number(cur.meta_valor)) goalByKey.set(key, g);
    });
  const allGoals = Array.from(goalByKey.values());
  const sellersWithChannel = new Set(allGoals.filter((g) => norm(g.canal) !== "").map((g) => g.vendedor));
  const activeGoals = allGoals.filter((g) => norm(g.canal) !== "" || !sellersWithChannel.has(g.vendedor));

  const matchesGoal = (row: any, g: any) =>
    sellerOf(row) === g.vendedor && (!norm(g.canal) || norm(row.categoria) === norm(g.canal) || norm(row.canal) === norm(g.canal));

  type Stat = { name: string; canal: string; semMeta: boolean; pedidos: number; faturadoMes: number; faturadoSemana: number; metaMes: number; metaSem: number };
  const build = (rows: any[]) => {
    const orders = new Set<string>();
    let mes = 0, sem = 0;
    rows.forEach((row) => {
      const val = saleValue(row);
      const dia = String(row.data || row.data_pedido || "").slice(0, 10);
      mes += val;
      orders.add(String(row.numero_pedido || row.nota || row.id || Math.random()));
      if (dia && dia >= weekStartStr && dia <= weekEndStr) sem += val;
    });
    return { pedidos: orders.size, faturadoMes: mes, faturadoSemana: sem };
  };

  const goalCards: Stat[] = activeGoals.map((g: any) => {
    const metaMes = Number(g.meta_valor) || 0;
    return {
      name: g.vendedor, canal: String(g.canal || "").trim() || "Geral", semMeta: false,
      ...build(sales.filter((row: any) => matchesGoal(row, g))),
      metaMes,
      metaSem: Number(g.meta_semanal) || (metaMes > 0 ? metaMes / 4 : 0),
    };
  });

  const orphanMap = new Map<string, any[]>();
  sales.forEach((row: any) => {
    if (activeGoals.some((g: any) => matchesGoal(row, g))) return;
    const canal = String(row.canal || row.categoria || "Sem canal").trim();
    const k = `${sellerOf(row)}::${canal.toLowerCase()}`;
    orphanMap.set(k, [...(orphanMap.get(k) || []), row]);
  });
  const orphanCards: Stat[] = Array.from(orphanMap.entries()).map(([k, rows]) => ({
    name: k.split("::")[0],
    canal: String(rows[0].canal || rows[0].categoria || "Sem canal").trim(),
    semMeta: true, ...build(rows), metaMes: 0, metaSem: 0,
  }));

  const sellerStats = [...goalCards, ...orphanCards].map((c) => {
    const pctMes = c.metaMes > 0 ? (c.faturadoMes / c.metaMes) * 100 : 0;
    const pctSem = c.metaSem > 0 ? (c.faturadoSemana / c.metaSem) * 100 : 0;
    return {
      ...c, pctMes, pctSem,
      faltaMes: Math.max(0, c.metaMes - c.faturadoMes),
      faltaSem: Math.max(0, c.metaSem - c.faturadoSemana),
    };
  }).sort((a, b) => (a.semMeta === b.semMeta ? b.faturadoMes - a.faturadoMes : a.semMeta ? 1 : -1));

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
          <AnimatedCard key={`${s.name}::${s.canal}`} delay={i * 0.05} className="rounded-xl border border-border bg-card p-5 relative overflow-hidden group">
            <div className="absolute inset-0 opacity-0 group-hover:opacity-100 transition-opacity duration-500 bg-gradient-to-br from-primary/5 to-transparent pointer-events-none" />
            
            <div className="flex justify-between items-start mb-5 relative z-10">
              <div>
                <h3 className="text-sm font-bold text-foreground">{s.name} <span className="font-normal text-muted-foreground">· {s.canal}{s.semMeta ? " (sem meta)" : ""}</span></h3>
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
