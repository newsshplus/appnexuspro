import type { CartItem } from "./chatbot-flow.ts";
import { searchMagentoCatalog, type MagentoCatalogProduct } from "./whatsapp-magento-catalog.ts";

export type FreshCart = { items: CartItem[]; changed: boolean; note: string; missing: string[] };
/** Confere no Magento o preço e o estoque do que está guardado. Consulta que falha mantém o item como estava. */
export async function freshCart(sb: any, items: CartItem[], ms = 9000): Promise<FreshCart> {
  const until = Date.now() + ms, found: (MagentoCatalogProduct | null | undefined)[] = items.map(() => undefined);
  let next = 0;
  await Promise.all(Array.from({ length: 4 }, async () => {
    while (next < items.length && Date.now() < until) {
      const i = next++;
      const r = await Promise.race([searchMagentoCatalog(sb, items[i].sku), new Promise<null>((ok) => setTimeout(() => ok(null), Math.max(0, until - Date.now())))]).catch(() => null);
      if (r?.configured && r.available) found[i] = r.products.find((p) => p.sku === items[i].sku) || null;
    }
  }));
  const notes: string[] = [], missing: string[] = [];
  let changed = false;
  const out = items.map((item, i) => {
    const p = found[i];
    if (p === undefined) return item;
    if (!p || p.inStock === false) { missing.push(item.name); notes.push(`⚠️ ${item.name} está sem estoque no momento.`); return item; }
    if (p.stockQty !== null && p.stockQty < item.quantity) { missing.push(item.name); notes.push(`⚠️ Não temos ${item.quantity} unidades de ${item.name} em estoque agora.`); }
    if (!p.price || Math.abs(Number(item.unit_price || 0) - p.price) < 0.01) return item;
    changed = true;
    if (Number(item.unit_price) > 0) notes.push(`O preço de ${item.name} foi atualizado no site: agora está por ${p.price.toLocaleString("pt-BR", { style: "currency", currency: "BRL" })}.`);
    return { ...item, unit_price: p.price };
  });
  return { items: out, changed, note: notes.join("\n"), missing };
}
