import { SITE_CHANNEL } from "./channelFit";
import { magentoPlatformOf } from "../../../supabase/functions/_shared/magento-platform";

export interface GaPages { pages: { path: string; users: number; views: number }[]; organic: { path: string; sessions: number }[]; carts: { path: string; adds: number }[] }
export interface FeedRow { product_id: string; title: string; link: string | null; price: number | null }
export type Cause = "estoque" | "carrinho" | "pagina";
export interface PageRow { path: string; link: string; sku: string; name: string; users: number; organic: number; adds: number; sold: number; other: number; expected: number; price: number; stock: number | null; cause: Cause; missing: number }
export interface TrafficView { noSale: PageRow[]; noGoogle: PageRow[]; users: number; matched: number; sold: number; rate: number; carts: boolean }

export function pathOf(url: string | null | undefined): string {
  let p = String(url || "").trim(); if (!p) return "";
  try { p = new URL(p, "https://x").pathname; } catch { p = p.split(/[?#]/)[0]; }
  try { p = decodeURIComponent(p); } catch { /* caminho com % solto: usa como veio */ }
  return p.toLowerCase().replace(/\/+$/, "") || "/";
}
/** Chance de vender `sold` ou menos quando o normal seria `mean`. */
export function atMost(sold: number, mean: number): number { let term = Math.exp(-mean), sum = term; for (let k = 1; k <= sold; k++) { term *= mean / k; sum += term; } return sum; }
const band = (v: number) => (v < 200 ? 0 : v < 800 ? 1 : v < 2500 ? 2 : 3);

/** Cruza as visitas de cada página de produto com as vendas do site no mesmo período. Produto caro é comparado com produto caro. */
export function seoTraffic(ga: GaPages, feed: FeedRow[], orders: any[], stock: Map<string, number | null>): TrafficView {
  const units = new Map<string, { site: number; other: number }>();
  for (const o of orders) { const site = magentoPlatformOf(o) === SITE_CHANNEL, skus = new Set<string>(((o.magento_order_items || []) as any[]).filter((i) => Number(i.row_total) > 0 && Number(i.qty_ordered) > 0).map((i) => String(i.sku || "").trim())); for (const s of skus) { const u = units.get(s) ?? { site: 0, other: 0 }; if (site) u.site++; else u.other++; units.set(s, u); } }
  const page = new Map<string, { link: string; skus: string[]; name: string; price: number }>();
  for (const f of feed) { const p = pathOf(f.link); if (!p || p === "/") continue; const g = page.get(p) ?? { link: f.link!, skus: [], name: f.title, price: Number(f.price) || 0 }; g.skus.push(String(f.product_id).trim()); page.set(p, g); }
  const add = <T,>(l: T[], v: (x: T) => number) => { const m = new Map<string, number>(); for (const x of l) { const p = pathOf((x as any).path); m.set(p, (m.get(p) || 0) + (v(x) || 0)); } return m; };
  const users = add(ga.pages, (x) => x.users), organic = add(ga.organic, (x) => x.sessions), adds = add(ga.carts, (x) => x.adds), carts = [...adds.values()].some((v) => v > 0);
  const rows = [...page].map(([path, g]) => {
    const u = g.skus.reduce((a, s) => { const x = units.get(s); return { site: a.site + (x?.site || 0), other: a.other + (x?.other || 0) }; }, { site: 0, other: 0 }), known = g.skus.map((s) => stock.get(s)).filter((q): q is number => q != null);
    return { path, link: g.link, sku: g.skus[0], name: g.name, users: users.get(path) || 0, organic: organic.get(path) || 0, adds: adds.get(path) || 0, sold: u.site, other: u.other, price: g.price, stock: known.length ? known.reduce((a, q) => a + q, 0) : null };
  });
  const seen = rows.filter((r) => r.users > 0), bands = [0, 1, 2, 3].map((b) => seen.filter((r) => band(r.price) === b && r.stock !== 0)), sum = (l: typeof rows, k: "users" | "sold") => l.reduce((a, r) => a + r[k], 0), rate = sum(seen, "users") ? sum(seen, "sold") / sum(seen, "users") : 0;
  // Faixa de preço com pouca venda não tem média confiável: usa a da loja.
  const rates = bands.map((l) => (sum(l, "sold") >= 5 && sum(l, "users") ? sum(l, "sold") / sum(l, "users") : rate));
  const full = seen.map((r): PageRow => { const expected = r.users * rates[band(r.price)]; return { ...r, expected, missing: Math.max(0, expected - r.sold) * r.price, cause: r.stock !== null && r.stock <= 0 ? "estoque" : r.adds >= Math.max(5, r.sold * 5) ? "carrinho" : "pagina" }; });
  // Só entra quando a diferença dificilmente é acaso (menos de 5% de chance).
  const noSale = full.filter((r) => r.expected >= 2 && r.sold < r.expected / 2 && atMost(r.sold, r.expected) < 0.05).sort((a, b) => b.missing - a.missing);
  const noGoogle = rows.filter((r) => r.sold + r.other >= 3 && r.organic < 5 && r.stock !== 0).map((r): PageRow => ({ ...r, expected: 0, missing: (r.sold + r.other) * r.price, cause: "pagina" })).sort((a, b) => b.sold + b.other - (a.sold + a.other));
  return { noSale, noGoogle, users: ga.pages.reduce((a, p) => a + p.users, 0), matched: seen.length, sold: sum(seen, "sold"), rate, carts };
}
