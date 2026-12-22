// Regras puras: mensagem marcada pelo cliente, desconto, carrinho, pós-venda e volta ao estoque.
const plain = (t: unknown) => String(t ?? "").toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "");
const bare = (t: unknown) => plain(t).replace(/[^a-z0-9\s?]/g, " ").replace(/\s+/g, " ").trim();
const brl = (n: number) => n.toLocaleString("pt-BR", { style: "currency", currency: "BRL" });
const r2 = (n: number) => Math.round((n + Number.EPSILON) * 100) / 100;

/* ---------- Mensagem marcada ("respondendo a") ---------- */
export type Quoted = { id: string; text: string };
const str = (...v: unknown[]) => String(v.find((x) => (typeof x === "string" && x.trim()) || typeof x === "number") ?? "").trim();
/** Acha a mensagem marcada nos formatos das APIs (contextInfo.stanzaId, quoted, context.id da Meta, in_reply_to do Chatwoot). */
export function quotedFrom(...nodes: any[]): Quoted | null {
  for (const n of nodes) {
    if (!n || typeof n !== "object") continue;
    for (const c of [n.contextInfo, n.context_info, n.ContextInfo, n.quoted, n.quotedMessage, n.context, n.content_attributes, n]) {
      if (!c || typeof c !== "object") continue;
      const own = c !== n;
      const id = str(c.stanzaId, c.stanzaID, c.StanzaID, c.quotedMessageId, c.quotedMsgId, c.quotedId, c.in_reply_to_external_id, c.in_reply_to, own && c !== n.contextInfo ? c.id : "", own ? c.key?.id : "");
      if (!id) continue;
      const q = c.quotedMessage ?? c.quoted_message ?? c.message ?? c;
      return { id, text: str(q?.conversation, q?.extendedTextMessage?.text, q?.imageMessage?.caption, q?.videoMessage?.caption, c.text, c.body, c.caption).slice(0, 600) };
    }
  }
  return null;
}
/** SKU quando a mensagem marcada fala de UM produto só. */
export function skuIn(text: unknown): string {
  const all = new Set([...String(text ?? "").matchAll(/\bSKU[:\s]+([A-Za-z0-9][A-Za-z0-9._/-]*)/g)].map((m) => m[1].replace(/[.,]+$/, "")));
  return all.size === 1 ? [...all][0] : "";
}
/** "Quero esse", "tem em 220v?" sobre a mensagem marcada: a busca usa o produto dela. Frase longa fala por si. */
export function pointedText(text: string, quoted: string): string {
  const sku = skuIn(quoted), t = bare(text);
  return sku && t.split(" ").length <= 9 && !/\b(?:cade|pedido|rastre\w*|atendente|obrigad[oa]|nota)\b/.test(t) && !/@/.test(text) ? `${text} (SKU ${sku})` : text;
}
export const quotedNote = (text: string, quoted: string): string => `${text}\n(o cliente marcou esta mensagem ao responder: "${String(quoted).replace(/\s+/g, " ").trim().slice(0, 300)}")`;

/* ---------- Desconto ---------- */
export const DISCOUNT_MARK = "já tem *10% de desconto*";
const FILLER = /^(?:tem|tens|teria|voce|voces|vcs?|algum|alguma|um|uma|mais|da|dar|de|do|no|na|nos|o|a|os|as|e|eh|pra|para|por|mim|me|ai|nao|se|eu|levar|comprar|fechar|hoje|agora|pagar|pagando|pix|vista|avista|boleto|dinheiro|consegue|conseguem|consigo|faz|fazem|fazer|fazia|pode|podem|melhor|melhora|melhorar|preco|valor|precinho|esse|este|isso|nele|nesse|neste|dele|desse|deste|descontinho|desconto|descontos|cupom|cupons|barato|menos|caro|ta|esta|achei|muito|negocia|negociar|negociacao|abaixa|abaixar|baixar|quanto|qual|sai|deixa|deixar|ultimo|ok|oi|ola|bom|boa|dia|tarde|noite|reais|r|rs|site|loja|primeira|compra|promocional|codigo|existe|ha|obrigad[oa]|favor|so|com|que|vai|amigo|amiga|produto|\d+)$/;
/** Pedido de desconto sobre o que já está na conversa. Citou um produto, segue para o catálogo. `offer` = valor que propôs. */
export function asksDiscount(text: string): { offer: number | null } | null {
  const t = bare(text).replace(/\?/g, " ").replace(/\s+/g, " ").trim();
  // "Tem promoção?", "tem desconto se levar 2?".
  if (/^(?:(?:e|esta|ta|tem|teem|voces|vcs|ela|ele|esse|essa|item|produto|com|alguma?|em|na|de|hoje|agora|nela|nele|nessa|nesse)\s)*(?:promo\w*|oferta)(?: (?:nela|nele|nessa|nesse|hoje|agora|pra|para|ela|ele|esse|essa|produto|item))*$/.test(t)
    || /^(?:(?:e|tem|voces|vcs|fazem?|faz|da|dao|rola)\s)*(?:algum )?desconto (?:se (?:eu )?(?:levar|comprar|pegar)|levando|comprando|pegando|na compra de|pra|para|em) [2-4](?: (?:unidades?|pecas?|juntas?|delas|deles))*$/.test(t)) return { offer: null };
  // "Me vê um desconto aí", "dá pra fazer 280 à vista?", "fecho por 250".
  const cash = t.match(/^(?:(?:e|se|entao|da|pra|para|consegue|voces?|vcs?|pode|eu|te)\s)*(?:fazer|faz|fazem|fecho|pago|fecha|fechamos|levo por) (?:por |em |a |r )*(?:\d{2,6}|\d{1,3}(?: \d{2,3})+)(?: \d{2})?(?: (?:reais|a vista|no pix|avista|no dinheiro|hoje|agora|nela|nele|nessa|nesse))*$/);
  if (cash && !/\b(?:unidades?|x|vezes)\b/.test(t)) { const v = plain(text).match(/(\d{1,3}(?:\.\d{3})+|\d+)(?:,(\d{2}))?/)!; return { offer: Number(v[1].replace(/\./g, "") + "." + (v[2] || "0")) }; }
  if (/^(?:(?:e|ai|entao|por favor|voces?|vcs?|nao|consegue|consegue[mn]?|pode|da|pra|para)\s)*(?:me )?(?:ve|da|arruma|arrumar|consegue|consegue[mn]?|rola|tem como|faz) (?:um |uma |algum )?(?:desconto|descontinho|precinho|chorinho)(?: (?:ai|pra mim|para mim|nela|nele|nisso|por favor|bom|legal|camarada))*$/.test(t)) return { offer: null };
  if (!/\b(?:descont\w+|cupo(?:m|ns)|negocia\w*|(?:abaixa|abaixar|baixar|melhora|melhorar) (?:o |esse |um pouco o )?(?:preco|valor)|(?:faz|fazem|fazer|consegue|deixa|sai) (?:um pouco )?mais barato|faz(?:em|er)? por (?:r )?\d+|faz(?:em|er)? (?:um )?(?:preco|precinho) (?:melhor|bom)|melhor preco|ultimo preco)\b/.test(t)) return null;
  if (t.split(" ").some((w) => !FILLER.test(w))) return null;
  const m = plain(text).match(/\bpor\s*(?:r\$\s*)?(\d{1,3}(?:\.\d{3})+|\d+)(?:,(\d{2}))?/);
  return { offer: m ? Number(m[1].replace(/\./g, "") + "." + (m[2] || "0")) : null };
}
/** Mostra a condição que a loja já dá; o 10% do Pix é o mesmo das demais mensagens. */
export function discountText(what: string, price: number): string {
  return `Pagando no Pix ou boleto você ${DISCOUNT_MARK}: ${what} sai de ${brl(r2(price))} por *${brl(r2(price * 0.9))}*.\n\nNo cartão dá para dividir em até 10x de ${brl(r2(price / 10))}. O frete é calculado no site.\n\nQuer que eu siga com o pedido?`;
}

/* ---------- Carrinho ---------- */
export function cartCommand(text: string): "show" | "clear" | null {
  const t = bare(text);
  if (t.split(" ").length > 12 || /\bnao\b/.test(t)) return null;
  if (/\b(?:limp\w+|esvazi\w+|zer(?:a|ar|e)|apag\w+|cancel\w+|exclu\w+)\b.{0,20}\bcarrinho\b|^(?:pode |quero )?(?:tira|tirar|remove|remover|apaga|apagar) tudo\b(?! ?\?)/.test(t)) return "clear";
  if (/\b(?:adicion\w*|coloc\w*|bota\w*|poe|tira\w*|remov\w*|separ\w*|finaliz\w*|fech\w*|link|site|frete|recuper\w*)\b/.test(t)) return null;
  if (/\b(?:o que (?:tem|esta|ficou)|(?:me )?(?:mostra|mostre|manda|ver)|quero ver|como (?:esta|ficou)|qual|quanto)\b.{0,25}\bcarrinho(?= ?\??$| ate agora| agora| hoje)|^(?:meu )?carrinho ?\??$/.test(t)) return "show";
  if (/^(?:e )?quanto (?:deu|ficou|fica|da|esta|vai dar|vai ficar) (?:o total|tudo|no total|ao todo|ate agora)\b|^qual (?:o|e o) (?:valor )?total\b/.test(t)) return "show";
  return null;
}

/* ---------- Pós-venda ---------- */
export type AfterSale = { kind: "cancelar" | "troca" | "problema" | "endereco"; label: string };
export function afterSale(text: string): AfterSale | null {
  const t = bare(text);
  if (/\b(?:carrinho|se (?:der|vier|chegar|quebrar|estragar|nao servir|eu nao)|caso)\b/.test(t)) return null;
  const bought = /\b(?:pedido|compra|comprei|recebi|chegou|veio|entreg\w*|encomenda)\b/.test(t);
  if (/\b(?:reembols\w*|estorn\w*)\b/.test(t) || (/\bcancel\w*\b/.test(t) && bought)) return { kind: "cancelar", label: "cancelamento ou estorno" };
  if (/\b(?:mudar|mude|trocar|troca|alterar|altera|corrigir|corrige|errei|errado)\b.{0,25}\bendereco\b|\bendereco\b.{0,25}\berrado\b/.test(t) && (bought || /\bentrega\b/.test(t))) return { kind: "endereco", label: "mudança de endereço" };
  if (/\b(?:veio|vieram|chegou|chegaram|recebi)\b.{0,40}\b(?:errad[oa]s?|quebrad[oa]s?|defeito|danificad[oa]s?|amassad[oa]s?|trincad[oa]s?|faltando|incomplet[oa]s?|diferentes?|outro produto|sem (?:a|o|as|os) \w+)\b|\b(?:parou de (?:funcionar|ligar)|(?:deu|apresentou|esta com|ta com|com) (?:um )?defeito|(?:que )?comprei .{0,40}nao (?:liga|funciona))\b/.test(t)) return { kind: "problema", label: "produto com problema" };
  if (/\b(?:quero|queria|preciso|gostaria de|gostaria|vou|como faco (?:para|pra)|posso)\b.{0,20}\b(?:devolver|fazer (?:a|uma) (?:troca|devolucao))\b|\b(?:quero|queria|preciso|gostaria de|vou)\b.{0,12}\btrocar\b/.test(t) && bought) return { kind: "troca", label: "troca ou devolução" };
  return null;
}
export function afterSaleReply(s: AfterSale, order: { number: string; stage: string } | null): string {
  const found = order ? `Localizei seu pedido ${order.number}${order.stage ? ` (${order.stage})` : ""}. ` : "";
  const first = s.kind === "problema" ? "Sinto muito por isso, vamos resolver. " : "Entendi. ";
  const ask = [
    order ? "" : "o número do pedido, o e-mail da compra",
    s.kind === "problema" ? "uma foto do produto e da etiqueta, e o que aconteceu" : s.kind === "troca" ? "o motivo e uma foto do produto" : s.kind === "endereco" ? "o endereço novo completo, com CEP" : "o motivo",
  ].filter(Boolean).join(" e ");
  return `${first}${found}Para adiantar, mande por aqui ${ask}.\n\n`;
}

/* ---------- Voltou ao estoque ---------- */
export const BACK_MARK = "voltou ao estoque. 🎉";
export function backText(first: string, name: string, sku: string, price: number | null, quantity: number): string {
  const p = price && price > 0 ? `\n\nEstá por *${brl(r2(price))}* a prazo, em até 10x, ou *${brl(r2(price * 0.9))}* no Pix/boleto.` : "";
  return `${first ? `Olá ${first}! ` : "Olá! "}Boa notícia: ${name} (SKU ${sku}) ${BACK_MARK}${p}\n\nQuer que eu coloque ${quantity} no seu carrinho?`;
}
