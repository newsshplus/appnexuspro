import type { SoldRow } from "./productMoves";

/** Compara o último dia e a última semana com o padrão da própria loja. Só aponta o que foge demais para ser acaso. */
export interface Sale { data_pedido: string; canal: string | null; vendedora: string | null; status_class: string; valor_sem_frete: number | null }
export interface Anomaly { id: string; kind: "venda" | "canal" | "vendedor" | "devolucao" | "produto" | "preco" | "estoque"; title: string; detail: string; now: number; low: number; high: number; good: boolean; weight: number }
export interface AnomalyView { day: string; stale: number; list: Anomaly[]; checked: number }
const DAY = 86_400_000, num = (s: string) => Math.floor(Date.parse(s.slice(0, 10)) / DAY), iso = (n: number) => new Date(n * DAY).toISOString().slice(0, 10), WEEKS = 12;
const median = (l: number[]) => { const s = [...l].sort((a, b) => a - b), m = s.length >> 1; return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2; };
/** Faixa normal: mediana e desvio mediano resistem a um dia fora da curva no histórico. */
export function normalRange(history: number[], width = 3): { mid: number; low: number; high: number } | null {
  if (history.length < 8) return null;
  const mid = median(history); if (!(mid > 0)) return null;
  const spread = Math.max(median(history.map((v) => Math.abs(v - mid))) * 1.4826, mid * 0.1);
  return { mid, low: Math.max(0, mid - width * spread), high: mid + width * spread };
}
const money = (v: number) => v.toLocaleString("pt-BR", { style: "currency", currency: "BRL", maximumFractionDigits: 0 }), n0 = (v: number) => Math.round(v).toLocaleString("pt-BR");

export function anomalies(sales: Sale[], items: SoldRow[], stock: Map<string, number | null>, now = new Date()): AnomalyView | null {
  const today = num(now.toLocaleDateString("sv-SE")), sold = sales.filter((s) => s.status_class === "faturada" && Number(s.valor_sem_frete) > 0 && num(s.data_pedido) < today);
  if (!sold.length) return null;
  const last = sold.reduce((a, s) => Math.max(a, num(s.data_pedido)), 0), list: Anomaly[] = []; let checked = 0;
  const check = (id: string, kind: Anomaly["kind"], label: string, value: number, history: number[], usual: string, fmt = money, upIsGood = true) => {
    const r = normalRange(history); if (!r) return; checked++;
    if (value >= r.low && value <= r.high) return;
    const up = value > r.high;
    list.push({ id, kind, title: `${label}: ${fmt(value)}, ${up ? "acima" : "abaixo"} do normal`, detail: `${usual} costuma ficar entre ${fmt(r.low)} e ${fmt(r.high)}.`, now: value, low: r.low, high: r.high, good: up === upIsGood, weight: Math.abs(value - r.mid) });
  };
  const sum = (rows: Sale[], from: number, to: number) => rows.reduce((a, s) => { const d = num(s.data_pedido); return d >= from && d <= to ? a + (Number(s.valor_sem_frete) || 0) : a; }, 0);
  // Semana sem nenhuma venda é feriado ou falta de dado, não padrão.
  const past = (rows: Sale[], size: number) => Array.from({ length: WEEKS }, (_, i) => sum(rows, last - 7 * (i + 1) - size + 1, last - 7 * (i + 1)));
  const weekday = new Date(last * DAY).toLocaleDateString("pt-BR", { weekday: "long", timeZone: "UTC" });
  check("dia", "venda", "Venda do dia", sum(sold, last, last), past(sold, 1).filter((v) => v > 0), `Nas últimas ${WEEKS} semanas, ${weekday}`);
  const group = (key: "canal" | "vendedora") => { const m = new Map<string, Sale[]>(); for (const s of sold) { const k = s[key]?.trim(); if (k) (m.get(k) ?? m.set(k, []).get(k)!).push(s); } return m; };
  for (const [k, rows] of group("canal")) check(`c:${k}`, "canal", `${k} em 7 dias`, sum(rows, last - 6, last), past(rows, 7).filter((v) => v > 0), "Por semana,");
  for (const [k, rows] of group("vendedora")) check(`v:${k}`, "vendedor", `${k} em 7 dias`, sum(rows, last - 6, last), past(rows, 7).filter((v) => v > 0), "Por semana,");
  const back = sales.filter((s) => s.status_class !== "faturada" && Number(s.valor_sem_frete) > 0); check("dev", "devolucao", "Cancelado e devolvido em 7 dias", sum(back, last - 6, last), past(back, 7), "Por semana,", money, false);

  const by = new Map<string, { name: string; q: number; v: number; bq: number; bv: number }>(), end = items.reduce((a, r) => { const d = num(r.data_pedido); return d < today ? Math.max(a, d) : a; }, 0);
  for (const r of items) {
    const d = num(r.data_pedido), sku = String(r.sku || "").trim(), q = Number(r.quantidade) || 0, v = Number(r.valor_faturavel) || 0; if (!sku || !(q > 0) || d > end || d <= end - 7 - 7 * WEEKS) continue;
    const g = by.get(sku) ?? { name: "", q: 0, v: 0, bq: 0, bv: 0 }; g.name ||= String(r.descricao || sku); if (d > end - 7) { g.q += q; g.v += v; } else { g.bq += q; g.bv += v; } by.set(sku, g);
  }
  for (const [sku, g] of by) {
    const usual = g.bq / WEEKS, st = stock.get(sku); checked++;
    // Poisson: 4 desvios, porque são muitos produtos conferidos de uma vez.
    if (g.q >= 5 && g.q > usual + 4 * Math.sqrt(Math.max(usual, 1))) list.push({ id: `p:${sku}`, kind: "produto", title: `${g.name}: ${n0(g.q)} vendidos em 7 dias`, detail: `Costuma vender ${usual < 1 ? "menos de 1" : n0(usual)} por semana.${st == null ? "" : ` Estoque: ${n0(st)}.`}`, now: g.q, low: 0, high: usual, good: true, weight: g.v });
    if (g.q >= 3 && g.bq >= 6 && g.v > 0 && g.bv > 0) { const p = g.v / g.q, b = g.bv / g.bq; if (p < b * 0.75) list.push({ id: `$:${sku}`, kind: "preco", title: `${g.name}: saiu por ${money(p)}`, detail: `O preço médio era ${money(b)}. Confira se o preço ou o desconto está certo.`, now: p, low: b * 0.75, high: b, good: false, weight: (b - p) * g.q }); }
    if (st != null && st <= 0 && usual >= 2) list.push({ id: `e:${sku}`, kind: "estoque", title: `${g.name}: acabou no estoque`, detail: `Vendia ${n0(usual)} por semana, perto de ${money(g.bv / WEEKS)}.`, now: 0, low: usual, high: usual, good: false, weight: g.bv / WEEKS });
  }
  return { day: iso(last), stale: today - last, checked, list: list.sort((a, b) => Number(a.good) - Number(b.good) || b.weight - a.weight) };
}
