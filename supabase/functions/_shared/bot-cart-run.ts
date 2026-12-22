import { addsItem, swapsItem } from "./bot-cart.ts";
import { pickForTerm, QUOTE_LIST } from "./bot-quote.ts";
import { buildQuote } from "./bot-quote-run.ts";
import { cartSummary, changeCart, type CartItem } from "./chatbot-flow.ts";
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

/** Outro produto no carrinho ou troca de um pelo outro. null = não é isso, ou não achou com certeza: segue o atendimento. */
export async function cartChange(sb: any, text: string, cart: CartItem[]): Promise<{ kind: string; reply: string; cart?: CartItem[] } | null> {
  const swap = swapsItem(text, cart), old = swap && cart.find((i) => i.sku === swap.sku);
  if (swap && old) {
    const found = await searchMagentoCatalog(sb, swap.term), hit = pickForTerm(found.products.filter((p) => p.sku !== old.sku), swap.term, old.quantity), p = hit?.product;
    if (!p?.price || hit!.others || p.inStock !== true || Number(p.stockQty) < old.quantity) return null;
    const next = changeCart(changeCart(cart, "remove_item", { sku: old.sku, name: old.name, price: null }, 0), "add_item", p, old.quantity);
    return { kind: "cart_swap", cart: next, reply: `Pronto, troquei ${old.name} por ${p.name} (SKU ${p.sku}).\n\n${cartSummary(next)}\n\nQuer mudar mais alguma coisa ou posso montar o pedido?` };
  }
  const add = addsItem(text);
  if (!add) return null;
  const quote = await buildQuote(sb, QUOTE_LIST, [add], Date.now() + 12_000);
  return quote ? { kind: "cart_add", reply: quote } : null;
}
