// Consulta o Magento para montar o orçamento da lista, repetir a última compra e colocar o orçamento aceito no carrinho.
import { changeCart, cartSummary, type CartItem } from "./chatbot-flow.ts";
import { pickForTerm, quoteText, type ListItem, type QuoteLine } from "./bot-quote.ts";
import { searchMagentoCatalog, type MagentoCatalogProduct } from "./whatsapp-magento-catalog.ts";

async function each<T>(list: T[], until: number, run: (x: T, i: number) => Promise<void>) {
  let next = 0;
  await Promise.all(Array.from({ length: 4 }, async () => { while (next < list.length && Date.now() < until) { const i = next++; await run(list[i], i); } }));
}
const wait = (ms: number) => new Promise<null>((r) => setTimeout(() => r(null), Math.max(0, ms)));

/** null = não deu para montar nada (segue o atendimento normal). `exact`: termos já são SKUs. */
export async function buildQuote(sb: any, title: string, items: (ListItem & { name?: string })[], until: number, exact = false): Promise<string | null> {
  const found: ({ line?: QuoteLine; short?: string; others?: boolean } | undefined)[] = items.map(() => undefined);
  await each(items, until, async (it, i) => {
    const r = await Promise.race([searchMagentoCatalog(sb, it.term), wait(until - Date.now())]);
    if (!r?.available) return;
    const hit = exact ? r.products.filter((p) => p.sku === it.term).map((product) => ({ product, others: false }))[0] : pickForTerm(r.products, it.term, it.quantity);
    if (!hit || !hit.product.price) return;
    const p = hit.product;
    found[i] = p.inStock === true && Number(p.stockQty) >= it.quantity
      ? { line: { quantity: it.quantity, sku: p.sku, name: p.name, price: p.price! }, others: hit.others } : { short: `${it.quantity}x ${p.name}` };
  });
  const lines: QuoteLine[] = [];
  for (const f of found) if (f?.line) { const same = lines.find((l) => l.sku === f.line!.sku); if (same) same.quantity += f.line.quantity; else lines.push({ ...f.line }); }
  if (!lines.length) return null;
  return quoteText(title, lines, items.filter((_x, i) => !found[i]).map((x) => x.name || x.term), found.flatMap((f) => f?.short ? [f.short] : []), found.some((f) => f?.others));
}

/** Confere de novo cada item antes de pôr no carrinho. */
export async function acceptQuote(sb: any, wanted: { sku: string; quantity: number }[], cart: CartItem[], until: number): Promise<{ cart: CartItem[]; reply: string } | null> {
  const ok: (MagentoCatalogProduct | undefined)[] = wanted.map(() => undefined);
  await each(wanted, until, async (w, i) => {
    const p = (await Promise.race([searchMagentoCatalog(sb, w.sku), wait(until - Date.now())]))?.products.find((x) => x.sku === w.sku);
    const total = w.quantity + Number(cart.find((c) => c.sku === w.sku)?.quantity || 0);
    if (p?.inStock === true && Number(p.stockQty) >= total && p.price) ok[i] = p;
  });
  if (!ok.some(Boolean)) return null;
  let next = cart; const out: string[] = [];
  wanted.forEach((w, i) => { if (ok[i]) next = changeCart(next, "add_item", ok[i]!, w.quantity); else out.push(`SKU ${w.sku}`); });
  return { cart: next, reply: `Pronto, coloquei no carrinho.${out.length ? ` Ficou de fora por falta de confirmação do estoque: ${out.join(", ")}.` : ""}\n\n${cartSummary(next)}\n\nQuer acrescentar mais algum produto ou posso montar o pedido?` };
}
