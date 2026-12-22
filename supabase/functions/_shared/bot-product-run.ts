import { comparedIndexes } from "./bot-price.ts";
import { asksUse, picksOne, pickedFrom, usageText, asksCode, asksIncluded, asksRestock, includedText, restockText, askedParts, asksBetter, betterText, betterThan, partsText, asksPrice, priceText, asksBrand, asksDifference, brandText, differenceText, asksCheaper, asksPhoto, asksSpec, asksStock, asksWhichVoltage, buysNow, cheaperText, cheaperThan, NO_CHEAPER, pickedMany, photoText, specText, stockText, voltageNote, voltageText } from "./bot-product.ts";
import { parseOffer } from "./bot-pick.ts";
import { voltageAsk } from "./bot-price.ts";
import { skuIn } from "./bot-sale.ts";
import { acceptQuote } from "./bot-quote-run.ts";
import { productUrl } from "./bot-sibling.ts";
import type { CartItem } from "./chatbot-flow.ts";
import { searchMagentoCatalog, type MagentoCatalogProduct } from "./whatsapp-magento-catalog.ts";

export type ProductAnswer = { kind: string; reply: string; cart?: CartItem[]; shown?: string[]; photo?: { product: MagentoCatalogProduct; link: string }; handoff?: string };
const CHEAP = { min: null, max: null, cheapest: true };

async function sameKind(sb: any, base: MagentoCatalogProduct, kind: "power" | "other"): Promise<MagentoCatalogProduct[]> {
  const words = base.name.replace(/[^\p{L}\p{N}\s]/gu, " ").split(/\s+/).filter((w) => w.length >= 3 && !/\d/.test(w) && !/^(?:para|com|sem|dos|das)$/i.test(w));
  for (const q of [...new Set([words.slice(0, 2).join(" "), words[0]])].filter(Boolean)) {
    const r = await searchMagentoCatalog(sb, q), list = r.available ? betterThan(base, r.products, kind) : [];
    if (list.length) return list;
  }
  return [];
}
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
export async function productAnswer(sb: any, o: { text: string; sku: () => Promise<string>; shown: () => Promise<string[]>; cart: () => Promise<CartItem[]>; said: string; page?: string; waitlist: boolean; clientSaid: string[]; botSaid: string[] }): Promise<ProductAnswer | null> {
  if (pickedMany(o.text, 2) || pickedMany(o.text, 3) || pickedMany(o.text, 5)) {
    const seen = await o.shown(), at = pickedMany(o.text, seen.length);
    if (!at) return null;
    const skus = at.map((i) => seen[i]), done = await acceptQuote(sb, skus.map((sku) => ({ sku, quantity: 1 })), await o.cart(), Date.now() + 15_000);
    return done ? { kind: "pick_many", reply: voltageNote(done.cart, skus) + done.reply, cart: done.cart } : null;
  }
  if (asksDifference(o.text)) {
    const seen = await o.shown(), at = comparedIndexes(o.text, seen.length);
    if (!at) return null;
    const list = (await Promise.all(at.map(async (i) => (await searchMagentoCatalog(sb, seen[i])).products.find((x) => x.sku === seen[i])))).filter((p): p is MagentoCatalogProduct => !!p?.price);
    const reply = list.length === at.length ? differenceText(list) : null;
    return reply ? { kind: "difference", reply } : null;
  }
  const brand = asksBrand(o.text);
  if (brand) {
    const r = await searchMagentoCatalog(sb, brand);
    if (!r.available) return null;
    const own = r.products.filter((p) => p.name.toLowerCase().normalize("NFD").replace(/[^a-z0-9]/g, "").includes(brand.replace(" ", ""))), list = own.filter((p) => p.inStock === true && Number(p.price) > 0).slice(0, 3);
    // Achou a marca mas nada confirmado em estoque nos primeiros: pode haver mais, segue para a IA.
    return own.length && !list.length ? null : { kind: "brand", reply: brandText(brand, list), shown: list.map((p) => p.sku) };
  }
  if (picksOne(o.text, 5)) {
    const seen = await o.shown(), pick = picksOne(o.text, seen.length);
    if (pick) {
      const list = await Promise.all(seen.map(async (sku) => (await searchMagentoCatalog(sb, sku)).products.find((x) => x.sku === sku)));
      const full = list.filter((p): p is NonNullable<typeof p> => !!p), p = full.length === list.length ? pickedFrom(full, pick) : null;
      if (p?.inStock === false) return { kind: "restock", reply: restockText(p, o.waitlist) };
      if (p?.price && p.inStock === true) return { kind: "picked", reply: priceText(p, false), shown: [p.sku] };
    }
  }
  const use = asksUse(o.text);
  if (use) {
    const sku = await o.sku(), p = sku ? (await searchMagentoCatalog(sb, sku)).products.find((x) => x.sku === sku) : null;
    const reply = p?.price && p.inStock === true ? usageText(p, use) : null;
    return reply ? { kind: "use", reply } : null;
  }
  // Só vale para o produto da última fala do robô; oferta feita ("Quer que eu coloque 2?") tem caminho próprio.
  const offer = parseOffer(o.said), asked = offer.length > 1 ? null : buysNow(o.text);
  // Com oferta feita, "quero 2" muda a quantidade; "sim" e "pode colocar" seguem a quantidade oferecida.
  const buy = asked && offer.length && asked === 1 && !/\b(?:1|uma?)\b/i.test(o.text) ? null : asked, buySku = buy ? offer[0]?.sku || await o.sku() : "";
  if (buy && buySku && (offer.length || buySku === (skuIn(o.said) || o.page))) {
    const cart = await o.cart(), p = cart.some((i) => i.sku === buySku) ? null : (await searchMagentoCatalog(sb, buySku)).products.find((x) => x.sku === buySku);
    if (p?.inStock === false) return { kind: "restock", reply: restockText(p, o.waitlist) };
    if (!p?.price || p.inStock !== true) return null;
    if (p.stockQty === null || p.stockQty < buy) return { kind: "large_quantity", reply: "Vou confirmar essa quantidade com um vendedor. ", handoff: `Quantidade grande: ${buy}x ${p.name} (SKU ${p.sku}). Confirmar disponibilidade.` };
    const ask = voltageAsk(p, buy, o.clientSaid, o.botSaid);
    if (ask) return { kind: "voltage", reply: ask };
    const done = await acceptQuote(sb, [{ sku: buySku, quantity: buy }], cart, Date.now() + 12_000);
    return done ? { kind: "add", reply: done.reply, cart: done.cart } : null;
  }
  const back = asksRestock(o.text), noun = back ? null : asksIncluded(o.text), code = !back && !noun && asksCode(o.text);
  if (back || noun || code) {
    const sku = await o.sku(), p = sku ? (await searchMagentoCatalog(sb, sku)).products.find((x) => x.sku === sku) : null;
    if (!p) return null;
    if (code) return { kind: "code", reply: `O código é *${p.sku}*: ${p.name}.\n\nPosso ajudar com mais alguma coisa desse produto?` };
    if (noun) { const reply = p.inStock === true && p.price ? includedText(p, noun) : null; return reply ? { kind: "included", reply } : null; }
    if (back === "date") return p.inStock === false ? { kind: "restock", reply: restockText(p, o.waitlist) } : null;
    const list = await sameKind(sb, p, "other");
    return list.length ? { kind: "other_options", reply: betterText(p, list, "other"), shown: list.map((x) => x.sku) } : null;
  }
  const parts = askedParts(o.text), better = parts ? null : asksBetter(o.text);
  if (parts || better) {
    const sku = await o.sku(), p = sku ? (await searchMagentoCatalog(sb, sku)).products.find((x) => x.sku === sku) : null;
    if (!p?.price || p.inStock === null) return null;
    if (parts) { const reply = partsText(p, parts); return reply ? { kind: "many_questions", reply } : null; }
    const list = await sameKind(sb, p, better!);
    return list.length ? { kind: "other_options", reply: betterText(p, list, better!), shown: list.map((x) => x.sku) } : null;
  }
  const cheap = asksCheaper(o.text), photo = asksPhoto(o.text), stock = asksStock(o.text), volt = asksWhichVoltage(o.text), spec = cheap || photo || stock || volt ? null : asksSpec(o.text), price = cheap || photo || stock || volt || spec !== null ? null : asksPrice(o.text);
  if (!cheap && !photo && !stock && !volt && spec === null && !price) return null;
  const sku = await o.sku(), p = sku ? (await searchMagentoCatalog(sb, sku)).products.find((x) => x.sku === sku) : null;
  if (!p?.price) return null;
  if (spec !== null) { const reply = specText(p, spec); return reply ? { kind: "spec", reply } : null; }
  if (cheap) {
    if (o.said.includes(NO_CHEAPER)) return null;
    const list = await cheaper(sb, p);
    if (!list || (!list.length && p.inStock !== true)) return null;
    return { kind: "cheaper", reply: cheaperText(p, list), shown: list.map((x) => x.sku) };
  }
  if (p.inStock === false) return stock || price ? { kind: "stock", reply: `${p.name} (SKU ${p.sku}) está sem estoque no momento.\n\n${o.waitlist ? "Se quiser, escreva *me avisa* que eu te chamo quando voltar. Ou me diga o que precisa" : "Me diga o que você precisa"} que eu procuro uma opção parecida.` } : null;
  if (p.inStock !== true) return null;
  if (price) return { kind: "price", reply: priceText(p, price.freight) };
  if (stock) {
    if (stock.quantity && (p.stockQty === null || p.stockQty < stock.quantity)) return { kind: "large_quantity", reply: "Vou confirmar essa quantidade com um vendedor. ", handoff: `Quantidade grande: ${stock.quantity}x ${p.name} (SKU ${p.sku}). Confirmar disponibilidade.` };
    return { kind: "stock", reply: stockText(p, stock.quantity) };
  }
  if (volt) { const reply = voltageText(p, o.text); return reply ? { kind: "voltage", reply } : null; }
  const link = await productUrl(sb, p.sku);
  return link ? { kind: "photo", reply: photoText(p, link, false), photo: { product: p, link } } : null;
}
