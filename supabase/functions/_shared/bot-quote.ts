// Lista de materiais e recompra (regras puras): o robô monta um orçamento e, com um "sim", põe tudo no carrinho.
import type { CartItem } from "./chatbot-flow.ts";
import { isModelCode, searchTokens, stemWord, type MagentoCatalogProduct } from "./whatsapp-magento-catalog.ts";

export type ListItem = { quantity: number; term: string };
export type QuoteLine = { quantity: number; sku: string; name: string; price: number };
const plain = (t: unknown) => String(t ?? "").toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "");
const MEASURE = /^(?:kgs?|kilos?|quilos?|g|gramas?|mm|cm|m|mts?|metros?|v|volts?|w|watts?|kw|l|lts?|litros?|pol|polegadas?|hp|cv|a|ah|amperes?|bar|psi|ton|toneladas?|anos?|mes|meses|dias?|horas?|h|minutos?|vezes|parcelas?|reais|%|velocidades?|marchas)\b/;
const COURTESY = /^(?:oi|ola|bom dia|boa tarde|boa noite|tudo bem|obrigad\w*|valeu|att|segue|lista|orcamento|por favor|pf|favor|aguardo|preciso|quero|gostaria|pode)\b/;
const UNIT = "(?:unidades?|unids?|unds?|uns?|pecas?|peças?|pcs?|pçs?|caixas?|cxs?|pacotes?|pcts?|jogos?|kits?|pares|par)";

function readItem(raw: string): (ListItem & { counted: boolean }) | null {
  // Tira marcador, numeração ("1)", "2.") e o "preciso de" antes da quantidade.
  const t = raw.replace(/^\s*(?:[-•*–]+|\d{1,2}[).](?=\s))\s*/, "").replace(/^.{0,30}?\b(?:preciso(?: de)?|quero|queria|gostaria de|or[çc]amento de|cota[çc][aã]o de|separa|manda|me v[eê]|t[eê]m|quanto (?:custam?|ficam?|sai|saem))\s+(?=\d)/i, "").replace(/[\s.,;:!]+$/, "").trim();
  if (!t || /@|https?:|\d{5}-?\d{3}\b|\d{8,}/.test(t)) return null;
  const front = t.match(new RegExp(`^(\\d{1,3})\\s*(?:x\\s+|${UNIT}\\b\\.?\\s*)?(?:de\\s+)?(?=\\S)(.+)$`, "i"));
  if (front && /^\d{1,3}(?:\s|x\s)/i.test(t) && !MEASURE.test(plain(front[2]))) return { quantity: Number(front[1]), term: front[2].trim(), counted: true };
  const back = t.match(new RegExp(`^(.{3,}?)[\\s,:(–-]+(?:x\\s*(\\d{1,3})|(\\d{1,3})\\s*(?:x|${UNIT}))\\)?$`, "i"));
  if (back) return { quantity: Number(back[2] || back[3]), term: back[1].trim(), counted: true };
  return { quantity: 1, term: t, counted: false };
}

/** Lista com dois ou mais produtos e quantidades ("2 furadeiras, 5 discos de corte" ou um por linha). [] = não é lista. */
export function parseShoppingList(text: string): ListItem[] {
  const out: ListItem[] = []; let counted = 0;
  for (const line of String(text || "").split(/\n|;/)) {
    const parts = line.split(/,\s*(?=\d{1,3}\s*(?:x\s|\s))|\s+e\s+(?=\d{1,3}\s)/i).map((x) => x.trim()).filter(Boolean);
    for (const part of parts) {
      const item = readItem(part);
      if (!item || !(item.quantity >= 1) || item.term.length > 90 || !searchTokens(item.term).length) continue;
      if (!item.counted && (/[?:]\s*$/.test(part) || COURTESY.test(plain(item.term)))) continue;
      if (item.counted) counted++;
      out.push({ quantity: item.quantity, term: item.term.replace(/\?+$/, "").trim() });
    }
  }
  return counted >= 2 ? out : [];
}

/** Só aceita produto que bate de verdade com o pedido: medida e código exatos, e quase todas as palavras no nome. */
export function pickForTerm(products: MagentoCatalogProduct[], term: string, quantity: number): { product: MagentoCatalogProduct; others: boolean } | null {
  const words = searchTokens(term).map(plain);
  if (!words.length) return null;
  const fits = products.filter((p) => {
    const name = plain(p.name), sku = plain(p.sku), tight = name.replace(/\s+/g, "");
    const has = (w: string) => /\d/.test(w) ? sku === w || (isModelCode(w) && sku.includes(w)) || new RegExp(`(?<![\\d.,])${w.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}(?!\\d)`).test(tight) : name.includes(stemWord(w)) || sku.includes(w);
    const text = words.filter((w) => !/\d/.test(w));
    return words.filter((w) => /\d/.test(w)).every(has) && (!text.length || text.filter(has).length / text.length >= 0.7);
  });
  if (!fits.length) return null;
  const enough = (p: MagentoCatalogProduct) => p.inStock === true && Number(p.stockQty) >= quantity;
  return { product: fits.find(enough) || fits[0], others: fits.length > 1 };
}

export const QUOTE_LIST = "📋 *Orçamento da sua lista*", QUOTE_AGAIN = "📋 *Sua última compra, com os preços de hoje*";
const brl = (n: number) => n.toLocaleString("pt-BR", { style: "currency", currency: "BRL" });
const r2 = (n: number) => Math.round((n + Number.EPSILON) * 100) / 100;

export function quoteText(title: string, lines: QuoteLine[], missing: string[], short: string[], others: boolean): string {
  const total = r2(lines.reduce((s, l) => s + l.price * l.quantity, 0));
  return [
    `${title}\n\n${lines.map((l) => `• ${l.quantity}x ${l.name} (SKU ${l.sku}): ${brl(r2(l.price * l.quantity))}`).join("\n")}`,
    `Total: *${brl(total)}* a prazo, em até 10x no cartão, ou *${brl(r2(total * 0.9))}* no Pix/boleto. O frete é calculado no site.`,
    short.length ? `Sem estoque suficiente agora: ${short.join("; ")}.` : "",
    missing.length ? `Não localizei: ${missing.join("; ")}. Se me disser a marca, o modelo ou mandar uma foto, procuro de novo.` : "",
    `${others ? "Alguns itens têm mais de um modelo, então confira se são esses. " : ""}Posso colocar tudo no carrinho?`,
  ].filter(Boolean).join("\n\n");
}
export function parseQuote(text: unknown): { quantity: number; sku: string }[] {
  const t = String(text ?? "");
  if (!t.startsWith(QUOTE_LIST) && !t.startsWith(QUOTE_AGAIN)) return [];
  return [...t.matchAll(/^• (\d{1,3})x .+ \(SKU ([^()]+)\): R\$/gm)].map((m) => ({ quantity: Number(m[1]), sku: m[2].trim() }));
}
/** "Sim" sem ressalva. Qualquer mudança ("sim, mas tira o disco") segue para a conversa normal. */
export function acceptsQuote(text: string): boolean {
  const t = plain(text).replace(/[^\p{L}\p{N}?\s]/gu, " ").replace(/\s+/g, " ").trim();
  return t.split(" ").length <= 8 && !/\?|\d|\b(nao|mas|menos|so|somente|apenas|tira|tirar|troca|trocar|sem|muda|mudar|outr[oa]s?|depois|espera|desconto|exceto)\b/.test(t)
    && /^(sim|s|ss|pode|podes|isso|ok|okay|claro|quero|confirmo|confirmado|coloca|colocar|adiciona|fechado|fecha|perfeito|certo|beleza|blz|bora|com certeza|tudo certo|esta certo|ta certo)\b/.test(t);
}
export function asksReorder(text: string): boolean {
  const t = plain(text);
  if (/\b(cancel\w*|defeito|errad\w*|troca\w*|devol\w*|garantia|cade|rastre\w*|chegou|nota)\b/.test(t)) return false;
  return /\brepet\w*\b.{0,25}\b(pedido|compra)\b/.test(t)
    || /\b(mesm[oa]s?|iguais|igual)\b.{0,30}\b(ultim[oa]|outra vez|vez passada|de sempre|que comprei|que pedi)\b/.test(t)
    || /\b(comprar|pedir|quero)\b.{0,25}\b(de novo|novamente)\b.{0,25}\b(que comprei|que pedi|ultim[oa]|pedido|compra)\b/.test(t)
    || /\b(refazer|fazer de novo)\b.{0,15}\b(pedido|compra)\b/.test(t);
}
export const asCart = (items: { sku: string; name: string; quantity: number; price: number | null }[]): CartItem[] => items.map((i) => ({ sku: i.sku, name: i.name, quantity: i.quantity, unit_price: i.price }));
