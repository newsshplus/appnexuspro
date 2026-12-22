import { asksCheaper, asksPhoto, asksStock, asksWhichVoltage, cheaperText, cheaperThan, NO_CHEAPER, pickedMany, photoText, stockText, voltageNote, voltageText } from "./bot-product.ts";
import { acceptQuote } from "./bot-quote-run.ts";
import { productUrl } from "./bot-sibling.ts";
import type { CartItem } from "./chatbot-flow.ts";
import { searchMagentoCatalog, type MagentoCatalogProduct } from "./whatsapp-magento-catalog.ts";

export type ProductAnswer = { kind: string; reply: string; cart?: CartItem[]; shown?: string[]; photo?: { product: MagentoCatalogProduct; link: string }; handoff?: string };
const CHEAP = { min: null, max: null, cheapest: true };

async function cheaper(sb: any, base: MagentoCatalogProduct): Promise<MagentoCatalogProduct[] | null> {
  const words = base.name.replace(/[^\p{L}\p{N}\s]/gu, " ").split(/\s+/).filter((w) => w.length >= 3 && !/\d/.test(w) && !/^(?:para|com|sem|dos|das)$/i.test(w));
  if (!words.length) return null;
  // Duas palavras primeiro: "Serra Mármore" não pode virar "Serra Copo".
  for (const q of [...new Set([words.slice(0, 2).join(" "), words[0]])]) {
    const r = await searchMagentoCatalog(sb, q, CHEAP);
    if (!r.available) return null;
    const list = cheaperThan(base, r.products);
    if (list.length) return list;
  }
  return [];
}
/** Resposta direta sobre o produto em conversa. `sku` vazio = não dá para saber qual; `shown` = opções mostradas por último. */
export async function productAnswer(sb: any, o: { text: string; sku: () => Promise<string>; shown: () => Promise<string[]>; cart: () => Promise<CartItem[]>; said: string; waitlist: boolean }): Promise<ProductAnswer | null> {
  if (pickedMany(o.text, 2) || pickedMany(o.text, 3) || pickedMany(o.text, 5)) {
    const seen = await o.shown(), at = pickedMany(o.text, seen.length);
    if (!at) return null;
    const skus = at.map((i) => seen[i]), done = await acceptQuote(sb, skus.map((sku) => ({ sku, quantity: 1 })), await o.cart(), Date.now() + 15_000);
    return done ? { kind: "pick_many", reply: voltageNote(done.cart, skus) + done.reply, cart: done.cart } : null;
  }
  const cheap = asksCheaper(o.text), photo = asksPhoto(o.text), stock = asksStock(o.text), volt = asksWhichVoltage(o.text);
  if (!cheap && !photo && !stock && !volt) return null;
  const sku = await o.sku(), p = sku ? (await searchMagentoCatalog(sb, sku)).products.find((x) => x.sku === sku) : null;
  if (!p?.price) return null;
  if (cheap) {
    if (o.said.includes(NO_CHEAPER)) return null;
    const list = await cheaper(sb, p);
    if (!list || (!list.length && p.inStock !== true)) return null;
    return { kind: "cheaper", reply: cheaperText(p, list), shown: list.map((x) => x.sku) };
  }
  if (p.inStock === false) return stock ? { kind: "stock", reply: `${p.name} (SKU ${p.sku}) está sem estoque no momento.\n\n${o.waitlist ? "Se quiser, escreva *me avisa* que eu te chamo quando voltar. Ou me diga o que precisa" : "Me diga o que você precisa"} que eu procuro uma opção parecida.` } : null;
  if (p.inStock !== true) return null;
  if (stock) {
    if (stock.quantity && (p.stockQty === null || p.stockQty < stock.quantity)) return { kind: "large_quantity", reply: "Vou confirmar essa quantidade com um vendedor. ", handoff: `Quantidade grande: ${stock.quantity}x ${p.name} (SKU ${p.sku}). Confirmar disponibilidade.` };
    return { kind: "stock", reply: stockText(p, stock.quantity) };
  }
  if (volt) { const reply = voltageText(p); return reply ? { kind: "voltage", reply } : null; }
  const link = await productUrl(sb, p.sku);
  return link ? { kind: "photo", reply: photoText(p, link, false), photo: { product: p, link } } : null;
}
