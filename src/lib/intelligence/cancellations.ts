import { withCustomerKeys } from "@/lib/customer-segments";

export interface CancelSale { id: string; numero_pedido: string; data_pedido: string; nome_cliente: string | null; cliente: string | null; canal: string | null; categoria: string | null; forma_pagto: string | null; vendedora: string | null; status_class: string; valor_sem_frete: number | null; requisicao_parceiro: string | null; observacoes: string | null }
export interface CancelGroup { name: string; lost: number; orders: number; pct: number }
export interface Cancelled { id: string; order: string; date: string; name: string; channel: string; kind: "cancelada" | "devolvida"; value: number; back: number; note: string; ref: string }
export interface CancelView { list: Cancelled[]; value: number; back: number; ratePct: number; channel: CancelGroup[]; payment: CancelGroup[]; seller: CancelGroup[]; months: { month: string; pct: number; value: number }[] }
const t = (v: unknown) => String(v ?? "").trim(), v = (r: CancelSale) => Number(r.valor_sem_frete) || 0;
/**
 * Cancelamentos e devoluções com o valor que ficou perdido de verdade: se o mesmo cliente comprou de novo em até 60 dias
 * (o pedido refeito, por exemplo), a parte recomprada é descontada.
 */
export function cancellations(rows: CancelSale[], from: string): CancelView {
  const ok = rows.filter((r) => t(r.categoria).toLowerCase() !== "interna"), keyed = withCustomerKeys(ok.map((r) => ({ key: "", name: t(r.nome_cliente || r.cliente), phone: "", email: "", r })));
  const buys = new Map<string, { d: number; left: number }[]>();
  for (const k of keyed) if (k.r.status_class === "faturada" && v(k.r) > 0) (buys.get(k.key) ?? buys.set(k.key, []).get(k.key)!).push({ d: Date.parse(k.r.data_pedido.slice(0, 10)), left: v(k.r) });
  const list: Cancelled[] = [];
  for (const k of [...keyed].sort((a, b) => a.r.data_pedido.localeCompare(b.r.data_pedido))) {
    const { r } = k; if ((r.status_class !== "cancelada" && r.status_class !== "devolvida") || r.data_pedido.slice(0, 10) < from || v(r) <= 0) continue;
    const d = Date.parse(r.data_pedido.slice(0, 10)); let back = 0;
    // Cada nova compra só compensa um cancelamento uma vez.
    for (const b of buys.get(k.key) || []) if (b.d >= d && b.d <= d + 60 * 86_400_000 && back < v(r)) { const use = Math.min(b.left, v(r) - back); b.left -= use; back += use; }
    list.push({ id: r.id, order: r.numero_pedido, date: r.data_pedido.slice(0, 10), name: k.name, channel: t(r.canal || r.categoria) || "Não informado", kind: r.status_class, value: v(r), back, note: t(r.observacoes), ref: t(r.requisicao_parceiro) });
  }
  const lost = new Map(list.map((l) => [l.id, l.value - l.back])), base = ok.filter((r) => r.data_pedido.slice(0, 10) >= from && ["faturada", "cancelada", "devolvida"].includes(r.status_class));
  const by = (name: (r: CancelSale) => string) => {
    const m = new Map<string, { lost: number; orders: number; bad: number; all: number }>();
    for (const r of base) { const k = name(r) || "Não informado", g = m.get(k) ?? { lost: 0, orders: 0, bad: 0, all: 0 }; g.all += v(r); if (lost.has(r.id)) { g.orders++; g.bad += v(r); g.lost += lost.get(r.id)!; } m.set(k, g); }
    return [...m].map(([k, g]) => ({ name: k, lost: g.lost, orders: g.orders, pct: g.all ? (g.bad / g.all) * 100 : 0 })).filter((g) => g.orders).sort((a, b) => b.lost - a.lost);
  };
  const value = list.reduce((a, l) => a + l.value, 0), all = base.reduce((a, r) => a + v(r), 0);
  return {
    list: list.sort((a, b) => b.value - b.back - (a.value - a.back)), value, back: list.reduce((a, l) => a + l.back, 0), ratePct: all ? (value / all) * 100 : 0,
    channel: by((r) => t(r.canal || r.categoria)), payment: by((r) => t(r.forma_pagto)), seller: by((r) => t(r.vendedora)),
    months: [...new Set(base.map((r) => r.data_pedido.slice(0, 7)))].sort().map((month) => { const m = base.filter((r) => r.data_pedido.startsWith(month)), bad = m.filter((r) => lost.has(r.id)).reduce((a, r) => a + v(r), 0), sum = m.reduce((a, r) => a + v(r), 0); return { month, value: bad, pct: sum ? (bad / sum) * 100 : 0 }; }),
  };
}
