export interface Shipment { supplier: string; order: string; paid: string; shipped: string; arrived: string }
export interface PriceGroup { currency: string; mixed: boolean; items: { supplier: string; unit: number | null }[] }
export interface Part { key: "prazo" | "constancia" | "preco" | "devolucao"; label: string; note: number; fact: string }
export interface Late { order: string; days: number; usual: number }
export interface SupplierRow { supplier: string; orders: number; note: number | null; parts: Part[]; late: Late[] }

const DAY = 86_400_000, id = (s: string) => s.trim().toUpperCase().replace(/\s+/g, " ");
const day = (s: string): number | null => { const m = String(s || "").match(/^(\d{2})\/(\d{2})\/(\d{4})/); return m ? Math.floor(Date.UTC(+m[3], +m[2] - 1, +m[1]) / DAY) : null; };
const mid = (l: number[]) => { const s = [...l].sort((a, b) => a - b), n = s.length; return n % 2 ? s[(n - 1) / 2] : (s[n / 2 - 1] + s[n / 2]) / 2; };
const clip = (v: number) => Math.round(Math.max(0, Math.min(10, v)) * 10) / 10;
/** 5 é a média entre os fornecedores; metade do valor de referência vale 7,5. */
const against = (own: number, ref: number) => clip(ref > 0 ? 5 + (5 * (ref - own)) / ref : 5);
const num = (v: number, d = 0) => v.toLocaleString("pt-BR", { maximumFractionDigits: d });

/** Nota de cada fornecedor só com o que a planilha e as vendas mostram. O transporte de navio não entra: não depende da fábrica. */
export function supplierScore(ships: Shipment[], prices: PriceGroup[], sold: { supplier: string; sold: number; returned: number }[], now = new Date()): SupplierRow[] {
  const today = Math.floor(now.getTime() / DAY), m = new Map<string, { orders: number; made: number[]; open: { order: string; days: number }[]; over: number[]; sold: number; returned: number }>();
  const at = (s: string) => m.get(id(s)) ?? m.set(id(s), { orders: 0, made: [], open: [], over: [], sold: 0, returned: 0 }).get(id(s))!;
  for (const s of ships) {
    if (!s.supplier.trim()) continue; const g = at(s.supplier), p = day(s.paid), e = day(s.shipped); g.orders++;
    if (p === null) continue;
    if (e !== null && e <= today) { if (e - p >= 3 && e - p <= 400) g.made.push(e - p); } else if (!s.arrived && today - p > 0 && today - p <= 400) g.open.push({ order: s.order, days: today - p });
  }
  for (const g of prices) {
    const l = g.items.filter((i) => (i.unit ?? 0) > 0), low = new Map<string, number>(); if (g.mixed) continue;
    for (const i of l) low.set(id(i.supplier), Math.min(low.get(id(i.supplier)) ?? Infinity, i.unit!));
    if (low.size < 2) continue; const best = Math.min(...low.values());
    // Mais que o dobro costuma ser outro modelo com nome parecido, não um fornecedor caro.
    if (Math.max(...low.values()) > best * 2) continue;
    for (const [s, v] of low) at(s).over.push((v / best - 1) * 100);
  }
  for (const s of sold) { const g = at(s.supplier); g.sold += s.sold; g.returned += s.returned; }
  const all = [...m.values()], timed = all.filter((g) => g.made.length >= 3), spread = (l: number[]) => { const c = mid(l); return l.reduce((a, x) => a + Math.abs(x - c), 0) / l.length; };
  const refTime = timed.length >= 2 ? mid(timed.map((g) => mid(g.made))) : null, refSpread = timed.length >= 2 ? mid(timed.map((g) => spread(g.made))) : null, allSold = all.reduce((a, g) => a + g.sold, 0), allBack = all.reduce((a, g) => a + g.returned, 0);
  return [...m].map(([supplier, g]): SupplierRow => {
    const parts: Part[] = [], usual = g.made.length >= 3 ? mid(g.made) : null;
    if (usual !== null && refTime !== null) parts.push({ key: "prazo", label: "Prazo", note: against(usual, refTime), fact: `${num(usual)} dias do pagamento ao embarque (média geral: ${num(refTime)})` });
    if (usual !== null && refSpread) parts.push({ key: "constancia", label: "Cumpre o ritmo", note: against(spread(g.made), refSpread), fact: `varia ${num(spread(g.made))} dias para mais ou para menos` });
    if (g.over.length >= 3) { const o = g.over.reduce((a, x) => a + x, 0) / g.over.length; parts.push({ key: "preco", label: "Preço", note: clip(10 - o / 5), fact: `${num(o, 1)}% acima do mais barato em ${g.over.length} produtos comparáveis` }); }
    if (allBack >= 5 && g.sold >= 30) { const r = (g.returned / g.sold) * 100, ref = (allBack / allSold) * 100; parts.push({ key: "devolucao", label: "Devolução", note: against(r, ref), fact: `${num(r, 1)}% devolvidos (média geral: ${num(ref, 1)}%)` }); }
    const wait = usual ?? refTime;
    return { supplier, orders: g.orders, parts, note: parts.length >= 2 ? Math.round((parts.reduce((a, p) => a + p.note, 0) / parts.length) * 10) / 10 : null, late: wait === null ? [] : g.open.filter((o) => o.days > wait * 1.25 && o.days - wait >= 7).map((o) => ({ ...o, usual: wait })).sort((a, b) => b.days - a.days) };
  }).filter((r) => r.orders > 0 || r.parts.length).sort((a, b) => (b.note ?? -1) - (a.note ?? -1) || b.orders - a.orders);
}
