// Produto que faltava e voltou: avisa quem atende os clientes que o deixaram no carrinho. Só produto e data são guardados, nunca o cliente.
import { bell, brDay } from "./rotation.ts";

export const STOCK_KEY = "sales_cart_stock", BACK_DAYS = 14;
const DAY = 86_400_000, up = (s: unknown) => String(s ?? "").trim().toUpperCase();
/** `out`: em falta desde. `back`: voltou em. */
export interface CartStock { out: Record<string, string>; back: Record<string, string> }
export function parseStock(raw: unknown): CartStock { try { const d = JSON.parse(String(raw || "{}")) || {}; return { out: d.out || {}, back: d.back || {} }; } catch { return { out: {}, back: {} }; } }
export async function readStock(sb: any): Promise<CartStock> { const { data, error } = await sb.from("system_settings").select("value").eq("key", STOCK_KEY).limit(1); if (error) throw error; return parseStock(data?.[0]?.value); }

/** `inCarts`: produtos dos carrinhos abertos. `now`: saldo lido; produto que não veio na leitura fica como estava. */
export function nextStock(prev: CartStock, inCarts: Set<string>, stock: Map<string, { qty: number; sells: boolean }>, now = Date.now()): { next: CartStock; returned: string[] } {
  const today = brDay(now), limit = brDay(now - BACK_DAYS * DAY), next: CartStock = { out: {}, back: {} }, returned: string[] = [];
  for (const [k, d] of Object.entries(prev.back)) if (d >= limit) next.back[k] = d;
  for (const k of inCarts) {
    const s = stock.get(k), was = prev.out[k];
    if (!s) { if (was) next.out[k] = was; continue; }
    if (s.qty <= 0 && !s.sells) { next.out[k] = was || today; delete next.back[k]; }
    else if (was && s.qty > 0) { next.back[k] = today; returned.push(k); }
  }
  return { next, returned };
}
export interface StockCart { items: { sku?: string; name?: string }[] | null; updated_at: string; assigned_seller_id: string | null }
/** Por pessoa: quantos carrinhos têm um produto que voltou, e quais produtos. Sem vendedor vai para a chave vazia. */
export function returnedBy(carts: StockCart[], returned: string[]): Map<string, { carts: number; names: string[] }> {
  const m = new Map<string, { carts: number; names: string[] }>(), set = new Set(returned);
  for (const c of carts) {
    const hit = (c.items || []).filter((i) => set.has(up(i.sku))); if (!hit.length) continue;
    const id = c.assigned_seller_id || "", r = m.get(id) ?? { carts: 0, names: [] }; m.set(id, r); r.carts++;
    for (const i of hit) { const n = i.name || up(i.sku); if (!r.names.includes(n)) r.names.push(n); }
  }
  return m;
}
export async function trackStock(sb: any, now = Date.now()): Promise<number> {
  const carts: StockCart[] = [], since = new Date(now - 30 * DAY).toISOString();
  for (let i = 0; i < 5; i++) { const { data, error } = await sb.from("abandoned_carts").select("id,items,updated_at,assigned_seller_id").eq("source_type", "quote").is("recovered_at", null).gte("updated_at", since).order("id").range(i * 1000, i * 1000 + 999); if (error) throw error; carts.push(...(data || [])); if ((data || []).length < 1000) break; }
  const raw = [...new Set(carts.flatMap((c) => (c.items || []).map((i) => String(i.sku ?? "").trim())).filter(Boolean))]; if (!raw.length) return 0;
  const stock = new Map<string, { qty: number; sells: boolean }>();
  for (let i = 0; i < raw.length; i += 100) { const { data, error } = await sb.from("magento_inventory").select("sku,qty,is_in_stock").in("sku", raw.slice(i, i + 100)); if (error) throw error; for (const s of data || []) if (s.qty !== null) stock.set(up(s.sku), { qty: Number(s.qty) || 0, sells: s.is_in_stock === true }); }
  const { next, returned } = nextStock(await readStock(sb), new Set(raw.map(up)), stock, now);
  const { error } = await sb.from("system_settings").upsert({ key: STOCK_KEY, value: JSON.stringify(next) }, { onConflict: "key" }); if (error) throw error;
  if (!returned.length) return 0;
  const { data: a, error: e } = await sb.from("user_roles").select("user_id").eq("role", "admin").limit(20); if (e) throw e;
  const bosses = [...new Set((a || []).map((x: any) => String(x.user_id)))] as string[]; if (!bosses[0]) return returned.length;
  for (const [id, r] of returnedBy(carts, returned)) for (const to of id ? [id] : bosses)
    await bell(sb, bosses[0], to, "Produto que faltava voltou", `${r.carts} ${r.carts === 1 ? "carrinho aberto tem" : "carrinhos abertos têm"} produto que voltou ao estoque: ${r.names.slice(0, 3).join(", ")}${r.names.length > 3 ? ` e mais ${r.names.length - 3}` : ""}. ${id ? "" : "Estes carrinhos estão sem vendedor. "}Avise os clientes em Vendas > Inteligência > Carrinhos prioritários.`);
  return returned.length;
}
