import type { FaturamentoSemanal, FaturamentoVendedorCanal } from "@/lib/faturamentoApi";
import { businessDays, normalizeName, type DailySale } from "./forecast";

/** Leituras de apoio à meta. Metas, percentuais e bônus vêm prontos das funções oficiais; aqui nada disso é recalculado. */
export interface WeekGoal { vendedor: string; canal: string; ini: string; fim: string; faturado: number; meta: number; bonus: number; falta: number; bateu: boolean }

export function currentWeekGoals(rows: FaturamentoSemanal[], todayIso: string): WeekGoal[] {
  return rows.filter((r) => Number(r.meta_semanal) > 0 && r.semana_ini <= todayIso && todayIso <= r.semana_fim)
    .map((r) => ({
      vendedor: r.vendedor, canal: r.canal, ini: r.semana_ini, fim: r.semana_fim, faturado: Number(r.faturado) || 0, meta: Number(r.meta_semanal),
      bonus: Number(r.bonus_semanal) || 0, bateu: !!r.bateu, falta: Math.max(0, Number(r.meta_semanal) - (Number(r.faturado) || 0)),
    })).sort((a, b) => Number(a.bateu) - Number(b.bateu) || a.falta - b.falta);
}

/** Quanto o mês anterior tinha vendido no mesmo ponto (mesmo número de dias úteis decorridos). */
export function samePointLastMonth(prevSales: DailySale[], year: number, month: number, elapsedBizDays: number): number | null {
  if (elapsedBizDays <= 0) return null;
  const py = month === 1 ? year - 1 : year, pm = month === 1 ? 12 : month - 1;
  const biz = businessDays(py, pm);
  const cutoff = elapsedBizDays >= biz.length ? "9999-12-31" : biz[elapsedBizDays - 1];
  return prevSales.filter((s) => s.date <= cutoff).reduce((a, s) => a + s.value, 0);
}

export function ticketBySeller(rows: FaturamentoVendedorCanal[]): Map<string, number> {
  const acc = new Map<string, { v: number; n: number }>();
  for (const r of rows) { const k = normalizeName(r.vendedor), a = acc.get(k) || { v: 0, n: 0 }; a.v += Number(r.faturado) || 0; a.n += Number(r.pedidos) || 0; acc.set(k, a); }
  return new Map([...acc].filter(([, a]) => a.n > 0 && a.v > 0).map(([k, a]) => [k, a.v / a.n]));
}

export const ordersNeeded = (gap: number, ticket: number | undefined) => (gap > 0 && ticket && ticket > 0 ? Math.ceil(gap / ticket) : null);
