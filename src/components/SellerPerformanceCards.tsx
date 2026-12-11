import { AnimatedCard } from "./AnimatedComponents";
import { isCountableSale, isReturnSale, saleValue } from "@/lib/salesRules";
import { usePendingNfs } from "@/hooks/usePendingNfs";
import { useCommissionRates } from "@/hooks/useCommissionRates";
import { findCommission, tierFor, returnsTotal } from "@/lib/payout";
import { Progress } from "@/components/ui/progress";
import { CheckCircle, TrendingUp, Clock } from "lucide-react";

export interface SellerPerformanceCardsProps {
  data: any[];
  goals?: any[];
  variant?: "overview" | "detailed";
}

export const SellerPerformanceCards = ({ data, goals = [], variant = "detailed" }: SellerPerformanceCardsProps) => {
  const pendingNfs = usePendingNfs(data);
  const commissionRates = useCommissionRates();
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

  const monthStartStr = formatYMD(mStart);
  const todayStr = formatYMD(today);
  const sales = (Array.isArray(data) ? data : []).filter((row: any) => {
    if (!isCountableSale(row) || !(row.representante || row.vendedora)) return false;
    const date = String(row.data || row.data_pedido || "").slice(0, 10);
    return date >= monthStartStr && date <= todayStr;
  });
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

  type Extra = {
    pendValor: number; pendNfs: string[];
    atual: { liquido: number; pct: number; label: string; atingiu: boolean; aReceber: number; bate: boolean };
    sem: { liquido: number; pct: number; label: string; atingiu: boolean; aReceber: number; bate: boolean };
  };
  type Stat = { name: string; canal: string; semMeta: boolean; pedidos: number; faturadoMes: number; faturadoSemana: number; metaMes: number; metaSem: number; extra?: Extra };
  const build = (rows: any[]) => {
    const orders = new Set<string>();
    let mes = 0, sem = 0;
    rows.forEach((row) => {
      const val = saleValue(row);
      const dia = String(row.data || row.data_pedido || "").slice(0, 10);
      mes += val;
      const orderId = String(row.numero_pedido || row.nota || "").trim();
      if (orderId) orders.add(orderId);
      if (dia && dia >= weekStartStr && dia <= weekEndStr) sem += val;
    });
    return { pedidos: orders.size, faturadoMes: mes, faturadoSemana: sem };
  };

  const goalCards: Stat[] = activeGoals.map((g: any) => {
    const metaMes = Number(g.meta_valor) || 0;
    const rows = sales.filter((row: any) => matchesGoal(row, g));
    const built = build(rows);
    // As pendências e devoluções também ficam limitadas ao mês corrente.
    const pendRows = rows.filter((r: any) => pendingNfs.has(String(r.numero_pedido ?? "").trim()));
    const pendValor = pendRows.reduce((sum: number, r: any) => sum + saleValue(r), 0);
    const devs = returnsTotal((Array.isArray(data) ? data : []).filter((r: any) => {
      if (!isReturnSale(r) || !matchesGoal(r, g)) return false;
      const date = String(r.data || r.data_pedido || "").slice(0, 10);
      return date >= monthStartStr && date <= todayStr;
    }));
    const comm = findCommission(commissionRates, g.vendedor, String(g.canal || ""));
    const mk = (liquido: number) => { const t = tierFor(comm, liquido, metaMes, devs); return { liquido, pct: t.pctMeta, label: t.label, atingiu: t.atingiu, aReceber: t.valor, bate: t.bateMeta }; };
    const extra: Extra = {
      pendValor, pendNfs: [...new Set(pendRows.map((r: any) => String(r.numero_pedido ?? "").trim()))],
      atual: mk(built.faturadoMes), sem: mk(built.faturadoMes - pendValor),
    };
    return {
      name: g.vendedor, canal: String(g.canal || "").trim() || "Geral", semMeta: false,
      ...built,
      metaMes,
      metaSem: Number(g.meta_semanal) || (metaMes > 0 ? metaMes / 4 : 0),
      extra,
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

  if (variant === "overview") {
    return (
      <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-3 gap-3">
        {sellerStats.map((seller) => (
          <div key={`${seller.name}::${seller.canal}`} className="nexus-panel rounded-xl p-4">
            <div className="flex items-start justify-between gap-3 mb-3">
              <div className="min-w-0">
                <h3 className="font-semibold text-sm text-foreground truncate">{seller.name}</h3>
                <p className="text-xs text-muted-foreground truncate">{seller.canal}{seller.semMeta ? " · sem meta definida" : ""}</p>
              </div>
              <span className="text-xs rounded-full bg-secondary px-2 py-1 text-muted-foreground">{seller.pedidos} pedidos</span>
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <p className="text-[10px] uppercase tracking-wider text-muted-foreground">Esta semana</p>
                <p className="mt-1 text-base font-semibold font-mono text-foreground">{formatCurrency(seller.faturadoSemana)}</p>
              </div>
              <div>
                <p className="text-[10px] uppercase tracking-wider text-muted-foreground">Este mês</p>
                <p className="mt-1 text-base font-semibold font-mono text-foreground">{formatCurrency(seller.faturadoMes)}</p>
              </div>
            </div>
            <div className="mt-3 pt-3 border-t border-border flex items-center justify-between gap-2">
              <span className="text-xs text-muted-foreground">Meta mensal atingida</span>
              <span className={`text-sm font-bold font-mono ${seller.pctMes >= 100 ? "text-emerald-600" : "text-primary"}`}>
                {seller.metaMes > 0 ? `${seller.pctMes.toFixed(1)}%` : "Sem meta"}
              </span>
            </div>
          </div>
        ))}
      </div>
    );
  }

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

              {/* Atual × sem pendentes de validação: bate a meta? chega na comissão? quanto recebe? */}
              {s.extra && (s.extra.pendNfs.length > 0 || s.extra.atual.aReceber > 0) && (
                <div className="space-y-2">
                  <div className="rounded-lg border p-3 text-sm">
                    <div className="text-xs font-bold uppercase text-muted-foreground mb-1">Atual (todas as NFs)</div>
                    <div className="font-mono">Realizado <b>{formatCurrency(s.extra.atual.liquido)}</b> · <b>{s.extra.atual.pct.toFixed(1)}%</b> da meta</div>
                    <div className="mt-1 flex flex-wrap items-center gap-2">
                      <span className={`rounded px-2 py-0.5 text-xs font-bold ${s.extra.atual.bate ? "bg-emerald-500/15 text-emerald-600" : "bg-destructive/10 text-destructive"}`}>{s.extra.atual.bate ? "Bate a meta ✓" : "Não bate a meta"}</span>
                      <span className="text-xs">Faixa: <b>{s.extra.atual.label}</b></span>
                      <span className="ml-auto font-mono font-bold">A receber: {formatCurrency(s.extra.atual.aReceber)}</span>
                    </div>
                  </div>
                  {s.extra.pendNfs.length > 0 && (
                    <div className="rounded-lg border-2 border-amber-500/50 bg-amber-500/10 p-3 text-sm">
                      <div className="flex items-center justify-between mb-1">
                        <span className="text-xs font-bold uppercase text-amber-700 dark:text-amber-400">Sem os pendentes de validação</span>
                        <span className="text-xs font-mono font-bold text-amber-700 dark:text-amber-400">− {formatCurrency(s.extra.pendValor)} em {s.extra.pendNfs.length} NF{s.extra.pendNfs.length !== 1 ? "s" : ""}</span>
                      </div>
                      <div className="font-mono">Realizado <b>{formatCurrency(s.extra.sem.liquido)}</b> · <b>{s.extra.sem.pct.toFixed(1)}%</b> da meta</div>
                      <div className="mt-1 flex flex-wrap items-center gap-2">
                        <span className={`rounded px-2 py-0.5 text-xs font-bold ${s.extra.sem.bate ? "bg-emerald-500/15 text-emerald-600" : "bg-destructive/10 text-destructive"}`}>{s.extra.sem.bate ? "Bate a meta ✓" : "Não bate a meta"}</span>
                        <span className={`rounded px-2 py-0.5 text-xs font-bold ${s.extra.sem.atingiu ? "bg-emerald-500/15 text-emerald-600" : "bg-destructive/10 text-destructive"}`}>{s.extra.sem.atingiu ? `Comissão: ${s.extra.sem.label}` : "Sem comissão"}</span>
                        <span className="ml-auto font-mono font-bold">A receber: {formatCurrency(s.extra.sem.aReceber)}</span>
                      </div>
                      {s.extra.atual.label !== s.extra.sem.label && (
                        <div className="mt-1 text-xs font-semibold text-destructive">⚠ A faixa depende da validação: {s.extra.atual.label} → {s.extra.sem.label}</div>
                      )}
                    </div>
                  )}
                  <div className="text-[11px] text-muted-foreground">Meta pelo faturado; a comissão estimada do canal abate as devoluções (sem bônus semanal).</div>
                </div>
              )}
            </div>
          </AnimatedCard>
        );
      })}
    </div>
  );
};

export default SellerPerformanceCards;
