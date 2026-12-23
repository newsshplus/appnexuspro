import { magentoPlatformOf } from "../../../supabase/functions/_shared/magento-platform";
import { skuKey } from "./lot8";

/** O que fica parado nos carrinhos, comparado com o que se vende no site no mesmo período. */
export interface CartLite { id: string; customer_email: string | null; items: { sku?: string; name?: string; price?: number | string; qty?: number | string }[] | null; updated_at: string | null; recovered_at: string | null }
export interface SiteSale { customer_email?: string | null; order_date: string; source_platform?: string | null; payment_method?: string | null; shipping_method?: string | null; magento_order_items?: { sku: string | null }[] | null }
export type Why = "sem_estoque" | "preco_caiu" | "nao_vende" | "acima";
export interface StuckProduct { sku: string; name: string; carts: number; value: number; bought: number; stock: number | null; /** Preço do carrinho e o de hoje, quando o de hoje é menor. */ price: [number, number] | null; why: Why[]; ids: string[] }
/** Preço e saldo de hoje no site. `sells`: o que o site aceita vender mesmo com saldo zero. */
export interface SiteNow { price: Map<string, number>; qty: Map<string, number>; sells?: Set<string> }
export const isOut = (sku: string, cat: SiteNow): boolean => cat.qty.has(sku) && cat.qty.get(sku)! <= 0 && !cat.sells?.has(sku);
/** Só vale como motivo uma queda de 3% ou mais: menos que isso é arredondamento. */
const fell = (was: number, today: number) => today > 0 && was > 0 && today <= was * 0.97;
export interface CartNews { /** Produtos que faltam no site. */ out: string[]; drops: { name: string; was: number; now: number }[]; /** Faltavam e voltaram depois do carrinho. */ back: string[] }
/** O que mudou no site desde que o cliente montou o carrinho. */
export function cartNews(items: CartLite["items"], cat: SiteNow | null | undefined, back: Record<string, string> = {}, at?: string | null): CartNews {
  const r: CartNews = { out: [], drops: [], back: [] }; if (!cat) return r;
  const day = at ? new Date(Date.parse(at) - 3 * 3600_000).toISOString().slice(0, 10) : "9999";
  for (const i of items || []) { const k = skuKey(i.sku), name = i.name || k, was = num(i.price), now = cat.price.get(k) || 0; if (!k) continue; if (isOut(k, cat)) { if (!r.out.includes(name)) r.out.push(name); continue; } if (back[k] >= day && !r.back.includes(name)) r.back.push(name); if (fell(was, now) && !r.drops.some((d) => d.name === name)) r.drops.push({ name, was, now }); }
  return r;
}
const money = (v: number) => v.toLocaleString("pt-BR", { style: "currency", currency: "BRL" });
/** Frase verdadeira para a mensagem ao cliente. Vazia quando nada mudou. */
export function newsText(n: CartNews): string {
  const list = (l: string[]) => (l.length > 1 ? `${l.slice(0, -1).join(", ")} e ${l[l.length - 1]}` : l[0]);
  return [n.back.length ? `${list(n.back)} ${n.back.length > 1 ? "voltaram" : "voltou"} ao estoque.` : "", n.drops.length ? `Boa notícia: desde que você montou o carrinho, o preço baixou. ${n.drops.map((d) => `${d.name}: de ${money(d.was)} por ${money(d.now)}`).join("; ")}.` : "", n.out.length ? `No momento, ${list(n.out)} ${n.out.length > 1 ? "estão" : "está"} sem estoque. Posso avisar quando voltar ou indicar um parecido.` : ""].filter(Boolean).join(" ");
}
/** Novidade do carrinho na lista de recuperação. Nas outras origens não há preço do dia para comparar. */
export const leadNews = (l: { source: string; items?: CartLite["items"]; at?: string }, cat: SiteNow | null | undefined, back?: Record<string, string>): CartNews => cartNews(l.source === "carrinho" ? l.items ?? null : null, cat, back, l.at);
export const MIN_CARTS = 3;
const DAY = 86_400_000, num = (v: unknown) => Number(v) || 0;

export function stuckProducts(carts: CartLite[], sales: SiteSale[], cat: SiteNow | null, now = Date.now()): { list: StuckProduct[]; since: number; usual: number | null; carts: number; value: number } {
  // O carrinho do último dia ainda pode virar compra sozinho.
  const at = (c: CartLite) => Date.parse(c.updated_at || ""), old = carts.filter((c) => at(c) <= now - DAY), since = old.reduce((a, c) => Math.min(a, at(c)), now);
  const open = old.filter((c) => !c.recovered_at && at(c) >= now - 30 * DAY), start = Math.max(since, now - 30 * DAY);
  const by = new Map<string, StuckProduct & { who: Set<string>; prices: number[] }>();
  for (const c of open) {
    const seen = new Set<string>();
    for (const i of c.items || []) {
      const k = skuKey(i.sku), price = num(i.price); if (!k) continue;
      const p = by.get(k) ?? { sku: k, name: i.name || k, carts: 0, value: 0, bought: 0, stock: null, price: null, why: [], ids: [], who: new Set<string>(), prices: [] }; by.set(k, p);
      p.value += price * (num(i.qty) || 1); if (price > 0) p.prices.push(price); if (!seen.has(k)) { seen.add(k); p.ids.push(c.id); p.who.add((c.customer_email || c.id).trim().toLowerCase()); }
    }
  }
  // Só o site: quem compra no marketplace não passa por este carrinho.
  const buyers = new Map<string, Set<string>>();
  sales.forEach((o, n) => { if (Date.parse(o.order_date) < start || magentoPlatformOf(o) !== "Site") return; for (const i of o.magento_order_items || []) { const k = skuKey(i.sku); if (k) (buyers.get(k) ?? buyers.set(k, new Set()).get(k)!).add((o.customer_email || `#${n}`).trim().toLowerCase()); } });
  const stopped = [...by.values()].reduce((a, p) => a + p.who.size, 0), bought = [...buyers.values()].reduce((a, s) => a + s.size, 0), usual = bought && stopped + bought >= 30 ? stopped / (stopped + bought) : null;
  const list = [...by.values()].map(({ who, prices, ...p }): StuckProduct => {
    const b = buyers.get(p.sku)?.size || 0, n = who.size + b, stock = cat?.qty.has(p.sku) ? cat.qty.get(p.sku)! : null, today = cat?.price.get(p.sku) || 0, was = [...prices].sort((x, y) => x - y)[Math.floor((prices.length - 1) / 2)] || 0, why: Why[] = [];
    if (cat && isOut(p.sku, cat)) why.push("sem_estoque");
    const drop = fell(was, today); if (drop && !why.length) why.push("preco_caiu");
    // Com poucos casos qualquer produto parece ruim: exige diferença que dificilmente é acaso.
    if (usual !== null && who.size >= MIN_CARTS) { if (n >= 5 && (who.size - n * usual) / Math.sqrt(n * usual * (1 - usual)) >= 2) why.push(b ? "acima" : "nao_vende"); }
    return { ...p, carts: who.size, bought: b, stock, price: drop ? [was, today] : null, why };
  }).filter((p) => p.carts >= MIN_CARTS || p.why.length);
  const rank = (p: StuckProduct) => (p.why.length ? 1 : 0);
  return { list: list.sort((a, b) => rank(b) - rank(a) || b.value - a.value || b.carts - a.carts), since: start, usual, carts: open.length, value: [...by.values()].reduce((a, p) => a + p.value, 0) };
}
