// Regras puras da Central de Alertas (sem rede), para poderem ser testadas.
export const inStock = (availability: string | null | undefined, flag?: boolean | null) =>
  flag === true || /^\s*in[\s_-]?stock\s*$/i.test(String(availability || ""));

export interface SalesWindow { total: number; canais: Record<string, number> }
/** Converte o retorno da função oficial fn_painel_vendas; nada é recalculado. */
export function toWindow(p: any): SalesWindow {
  const canais: Record<string, number> = {};
  for (const c of p?.por_canal ?? []) canais[String(c.canal)] = (canais[String(c.canal)] || 0) + (Number(c.faturado) || 0);
  return { total: (p?.por_dia ?? []).reduce((a: number, d: any) => a + (Number(d.faturado) || 0), 0), canais };
}

export interface Drop { key: string; label: string; now: number; usual: number; pct: number }
/** Última semana contra a média semanal das 4 anteriores. Canal pequeno (menos de 5% do total) não vira alerta. */
export function salesDrops(last7: SalesWindow, prev28: SalesWindow, minPct = 30): Drop[] {
  const out: Drop[] = [];
  const test = (key: string, label: string, now: number, usual: number) => {
    if (usual <= 0) return;
    const pct = (1 - now / usual) * 100;
    if (pct >= minPct) out.push({ key, label, now, usual, pct: Math.round(pct) });
  };
  const weekly = prev28.total / 4;
  test("total", "Total da empresa", last7.total, weekly);
  for (const [c, v] of Object.entries(prev28.canais)) if (v / 4 >= weekly * 0.05) test(`canal:${c}`, c, last7.canais[c] || 0, v / 4);
  return out;
}

/** Não repete o mesmo aviso antes de `days` dias. */
export function coolDown<T extends { key: string }>(items: T[], fired: Record<string, string> | undefined, now: Date, days: number) {
  const limit = now.getTime() - days * 86400_000;
  const kept = Object.fromEntries(Object.entries(fired || {}).filter(([, at]) => Date.parse(at) > limit));
  const fresh = items.filter((i) => !kept[i.key]);
  for (const i of fresh) kept[i.key] = now.toISOString();
  return { fresh, fired: kept };
}

export interface Complaint { key: string; empresa: string; titulo: string }
/** Reclamações reais dos retratos do Reclame Aqui (cada linha guarda uma lista em `complaints`). */
export function listComplaints(rows: any[]): Complaint[] {
  const out = new Map<string, Complaint>();
  for (const r of rows) for (const c of Array.isArray(r?.complaints) ? r.complaints : []) {
    const titulo = String(c?.titulo || c?.title || "").trim();
    const id = String(c?.id || c?.url || c?.link || titulo).trim();
    if (!id) continue;
    const empresa = String(r.company_name || r.company_query || "").trim();
    out.set(`${empresa}|${id}`, { key: `${empresa}|${id}`, empresa, titulo: titulo || id });
  }
  return [...out.values()];
}

/** Propostas abertas de 1 a 30 dias, com valor de pelo menos 3x a mediana das propostas do período. */
export function bigStalled(orders: any[], now: Date) {
  const vals = orders.map((o) => Number(o.total_value) || 0).filter((v) => v > 0).sort((a, b) => a - b);
  if (vals.length < 10) return [];
  const m = Math.floor(vals.length / 2), median = vals.length % 2 ? vals[m] : (vals[m - 1] + vals[m]) / 2;
  return orders.filter((o) => {
    const age = (now.getTime() - Date.parse(o.created_at)) / 86400_000;
    return ["sent", "awaiting_payment"].includes(o.status) && age >= 1 && age <= 30 && Number(o.total_value) >= median * 3;
  }).sort((a, b) => Number(b.total_value) - Number(a.total_value))
    .map((o) => ({ key: String(o.id), name: o.customer_name || "Cliente", seller: o.seller_name || "sem vendedor", value: Number(o.total_value), days: Math.floor((now.getTime() - Date.parse(o.created_at)) / 86400_000) }));
}

export interface PriceGap { key: string; name: string; ours: number; theirs: number; store: string; pct: number }
/** Produtos em que o concorrente está pelo menos `minPct`% mais barato. Preço velho não conta, e menos da metade do nosso costuma ser outro produto. */
export function competitorGaps(rows: any[], now: Date, minPct = 10, maxDays = 15): PriceGap[] {
  const best = new Map<string, PriceGap>();
  for (const r of rows) {
    const ours = Number(r.our_price) || 0, theirs = Number(r.competitor_price) || 0;
    if (ours <= 0 || theirs < ours / 2 || !(now.getTime() - Date.parse(r.last_check_at) <= maxDays * 86400_000)) continue;
    const pct = Math.round((1 - theirs / ours) * 100), key = String(r.sku || "").trim().toUpperCase();
    if (!key || pct < minPct || (best.get(key)?.theirs ?? Infinity) <= theirs) continue;
    best.set(key, { key, name: String(r.product_name || key).split("\n")[0].slice(0, 60), ours, theirs, store: String(r.competitor_name || "concorrente").split(" — ")[0], pct });
  }
  return [...best.values()].sort((a, b) => b.pct - a.pct);
}
