import { cleanPhone } from "@/lib/customer-segments";
import { MARKET, type LookSale } from "./lookalike";
import { phoneKey } from "./messages";

export interface Cohort { month: string; customers: number; value: number; d30: number | null; d90: number | null; d180: number | null }
export interface SecondBuy { key: string; name: string; phone: string; seller: string; lastDay: string; total: number; days: number }
export interface Retention { cohorts: Cohort[]; medianGap: number | null; newValue: number; backValue: number; due: SecondBuy[] }

const DAY = 86400000;
/** Dos clientes que compraram pela primeira vez em cada mês, quantos voltaram em 30, 90 e 180 dias. Volta = compra em outro dia. */
export function retention(rows: LookSale[], now = new Date(), months = 12): Retention {
  const today = Date.parse(now.toISOString().slice(0, 10));
  const people = new Map<string, { name: string; phone: string; seller: string; days: Map<string, number> }>();
  for (const r of rows) {
    const value = Number(r.valor_faturavel) || 0;
    if (value <= 0 || !r.data_pedido || MARKET.test(r.canal || "")) continue;
    const name = (r.nome_cliente || r.cliente || "").trim(), pk = phoneKey(r.customer_phone), key = pk.length === 8 ? pk : name.toLowerCase();
    if (!key) continue;
    const p = people.get(key) || { name, phone: "", seller: "", days: new Map() }, d = r.data_pedido.slice(0, 10);
    p.phone ||= cleanPhone(r.customer_phone); p.seller ||= (r.vendedora || "").trim();
    p.days.set(d, (p.days.get(d) || 0) + value); people.set(key, p);
  }
  const all = [...people].map(([key, p]) => { const ds = [...p.days].sort((a, b) => a[0].localeCompare(b[0])); const first = Date.parse(ds[0][0]); return { key, ...p, ds, first, gap: ds[1] ? (Date.parse(ds[1][0]) - first) / DAY : null }; });
  const from = new Date(Date.UTC(now.getFullYear(), now.getMonth() - months, 1)).toISOString().slice(0, 7);
  const cohorts: Cohort[] = [];
  const g = new Map<string, typeof all>();
  for (const p of all) { const m = p.ds[0][0].slice(0, 7); if (m >= from) (g.get(m) ?? g.set(m, []).get(m)!).push(p); }
  for (const [month, list] of [...g].sort((a, b) => b[0].localeCompare(a[0]))) {
    const [y, mo] = month.split("-").map(Number), end = Date.UTC(y, mo, 0);
    // Só mostra a taxa quando o mês inteiro já teve o prazo para voltar; antes disso ela pareceria baixa à toa.
    const rate = (n: number) => (today - end >= n * DAY ? (list.filter((p) => p.gap != null && p.gap <= n).length / list.length) * 100 : null);
    cohorts.push({ month, customers: list.length, value: list.reduce((a, p) => a + p.ds[0][1], 0), d30: rate(30), d90: rate(90), d180: rate(180) });
  }
  const gaps = all.map((p) => p.gap).filter((x): x is number => x != null).sort((a, b) => a - b);
  const medianGap = gaps.length >= 20 ? gaps[Math.floor(gaps.length / 2)] : null;
  let newValue = 0, backValue = 0;
  for (const p of all) for (const [d, v] of p.ds) if (today - Date.parse(d) <= 90 * DAY) { if (d === p.ds[0][0]) newValue += v; else backValue += v; }
  const due = medianGap == null ? [] : all.filter((p) => p.ds.length === 1 && p.phone).map((p) => ({ key: p.key, name: p.name, phone: p.phone, seller: p.seller, lastDay: p.ds[0][0], total: p.ds[0][1], days: Math.round((today - p.first) / DAY) }))
    .filter((p) => p.days >= Math.max(7, medianGap * 0.7) && p.days <= Math.max(14, medianGap * 1.5)).sort((a, b) => b.total - a.total);
  return { cohorts, medianGap, newValue, backValue, due };
}
