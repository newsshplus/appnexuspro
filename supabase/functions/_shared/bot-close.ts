// Regras puras: conferência da resposta da IA (link, estoque, prazo, dado pessoal), frete, troca de voltagem e fechamento do pedido.
import { acceptsQuote } from "./bot-quote.ts";
import { conditions, volts } from "./bot-price.ts";
const plain = (t: unknown) => String(t ?? "").toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "");
const bare = (t: unknown) => plain(t).replace(/[^a-z0-9\s]/g, " ").replace(/\s+/g, " ").trim();
const brl = (n: number) => n.toLocaleString("pt-BR", { style: "currency", currency: "BRL" });

/* ---------- Conferência da resposta ---------- */
export const FREIGHT_NOTE = "O valor do frete e o prazo de entrega aparecem no site quando você informa o CEP.";
type Known = { products: { sku: string; name: string; inStock?: boolean | null; details?: string }[]; links?: (string | null | undefined)[]; known?: string[]; customer?: string[] };
const cleanUrl = (u: string) => u.replace(/[.,;:!?)\]*_]+$/, "").replace(/\/$/, "").toLowerCase();
/** Tira da resposta o que a IA não tem como saber. `reply` null = não sobrou resposta segura. */
export function guardFacts(reply: string, o: Known): { reply: string | null; fixed: string[] } {
  const fixed: string[] = [], knownText = [...(o.known || []), ...(o.links || [])].join("\n"), knownPlain = plain(knownText), mine = plain((o.customer || []).join("\n"));
  const urls = new Set([...knownText.matchAll(/https?:\/\/[^\s<>"']+/gi)].map((m) => cleanUrl(m[0])));
  const cited = o.products.filter((p) => reply.includes(p.sku) || bare(reply).includes(bare(p.name))), one = cited.length === 1 ? cited[0] : !cited.length && o.products.length === 1 ? o.products[0] : null;
  const links = [...new Set((o.links || []).filter(Boolean))], real = links.length === 1 && o.products.length === 1 ? links[0]! : "";
  const digits = (t: string) => t.replace(/\D/g, ""), knownDigits = digits(knownText + mine), told = `${knownPlain}\n${mine}`, specs = `${knownPlain}\n${o.products.map((p) => plain(p.details)).join("\n")}`;
  let freight = false;
  const confirm = new Set<string>();
  const sentence = (raw: string): string => {
    let s = raw;
    s = s.replace(/https?:\/\/[^\s<>"']+/gi, (u) => {
      if (urls.has(cleanUrl(u))) return u;
      fixed.push("link"); return real || "";
    });
    // "Veja:" sem o link não diz nada.
    if (s !== raw && !real && bare(s).split(" ").length <= 5) return "";
    // Quantidade em estoque nunca sai.
    const counted = s.replace(/\b(rest\w+|sobr\w+)\s+(?:apenas |s[oó] |somente )?\d{1,5}\s*(?:unidades?|pe[cç]as?|unid?\.?)/gi, "$1 poucas unidades")
      .replace(/\b\d{1,5}\s*(?:unidades?|pe[cç]as?|unid?\.?)\s+(?=(?:em|no) estoque|dispon[ií]ve)/gi, "");
    if (counted !== s) { fixed.push("quantidade"); s = counted; }
    const p = plain(s), no = /\b(?:nao|sem|nenhum\w*|esgotad\w*|acabou)\b/.test(p);
    if (one?.inStock === false && !no && !/\?/.test(s) && /\b(?:em estoque|no estoque|pronta entrega|disponive(?:l|is))\b/.test(p)) { fixed.push("estoque"); return `${one.name} está sem estoque no momento.`; }
    const about = /\b(?:entreg\w*|chega\w*|receb\w*|frete\w*|envi\w*|despach\w*)\b/.test(p);
    const promise = p.match(/\b(?:(?:\d{1,2}|um|dois|tres|quatro|cinco|sete|dez)(?: ?(?:a|ou|-) ?\d{1,2})? ?(?:dias?|horas?|semanas?)(?: uteis)?|amanha|(?:frete|entrega) (?:e |sai )?gratis|frete gratuito)\b/);
    if (about && promise && !no && !/\?/.test(s) && (/grat/.test(promise[0]) || !knownPlain.includes(promise[0]))) { fixed.push("prazo"); freight = true; return ""; }
    // Garantia, telefone, endereço e horário só saem se a loja escreveu em algum lugar.
    const time = p.match(/\b\d{1,3} ?(?:meses|mes|anos?|dias)\b/)?.[0];
    if (/\bgarantia\b/.test(p) && time && !/\?/.test(s)) {
      const same = [time, ...(/^12 ?mes/.test(time) ? ["1 ano"] : /^1 ?ano/.test(time) ? ["12 meses"] : [])];
      if (!same.some((t) => new RegExp(`(?<!\\d)${t.replace(" ", " ?")}`).test(specs))) { fixed.push("garantia"); confirm.add("a garantia"); return ""; }
    }
    const phone = s.match(/\(\d{2}\)\s?9?\s?\d{4}[-\s]?\d{4}|\b\d{2}\s9?\d{4}-\d{4}\b|\b0800[\s-]?\d{3}[\s-]?\d{3,4}\b/)?.[0];
    if (phone && !knownDigits.includes(digits(phone))) { fixed.push("telefone"); confirm.add("o telefone"); return ""; }
    const street = p.match(/\b(?:rua|avenida|av\.?|rodovia|travessa|alameda) (?:[a-z.]+ ){0,5}?(?=[a-z.]*,? ?(?:n[.o]* ?)?\d)[a-z.]*/)?.[0].replace(/[ ,.]+$/, "");
    if (street && !told.includes(street)) { fixed.push("endereço"); confirm.add("o endereço"); return ""; }
    const clock = /\b(?:atend\w*|abert\w*|abr\w+|funciona\w*|fecha\w*|horario)\b/.test(p) ? p.match(/\b(?:das|as|ate|a partir das) (\d{1,2}(?:h\d{0,2}|:\d{2}| horas))\b/)?.[1] : null;
    if (clock && !/\?/.test(s) && !told.includes(clock)) { fixed.push("horário"); confirm.add("o horário"); return ""; }
    for (const m of s.matchAll(/\b\d{3}\.\d{3}\.\d{3}-\d{2}\b|\b\d{2}\.\d{3}\.\d{3}\/\d{4}-\d{2}\b|[\w.%+-]+@[\w-]+\.[\w.-]*\w/g)) if (!mine.includes(plain(m[0])) && !knownPlain.includes(plain(m[0]))) { fixed.push("dado pessoal"); return ""; }
    return s;
  };
  let out = String(reply || "").split("\n").map((l) => l.split(/(?<=[.!?])\s+(?=[^\d\s])/).map(sentence).filter((s) => s.trim()).join(" ")).join("\n");
  if (!fixed.length) return { reply, fixed };
  out = out.replace(/[ \t]+([.,!?])/g, "$1").replace(/[ \t]{2,}/g, " ").replace(/^[ \t]*[*•-]?[ \t]*(?:[^\n]{0,40}:)?[ \t]*$/gm, (l) => (/\S.*:/.test(l) && !fixed.includes("link") ? l : "")).replace(/\n{3,}/g, "\n\n").trim();
  if (freight && !/\bcep\b/i.test(out)) {
    // A pergunta continua por último.
    const ask = out.match(/(?:^|\n+|(?<=[.!?]) )([^\n.!?]+\?)\s*$/);
    out = (ask ? `${out.slice(0, ask.index).trim()}\n\n${FREIGHT_NOTE}\n\n${ask[1].trim()}` : `${out}\n\n${FREIGHT_NOTE}`).trim();
  }
  if (confirm.size) {
    const note = `Para confirmar ${[...confirm].join(" e ")}, escreva *atendente* que eu chamo nossa equipe.`, ask = out.match(/(?:^|\n+|(?<=[.!?]) )([^\n.!?]+\?)\s*$/);
    out = (ask ? `${out.slice(0, ask.index).trim()}\n\n${note}\n\n${ask[1].trim()}` : `${out}\n\n${note}`).trim();
  }
  return { reply: bare(out).length >= 15 ? out : null, fixed };
}

/* ---------- Frete e prazo ---------- */
/** A loja não tem frete grátis: resposta fixa, sem passar pela IA. */
export const asksFreeFreight = (text: string): boolean => {
  const t = bare(text);
  return t.split(" ").length <= 14 && !/\b(?:pedido|comprei|quanto custa|preco)\b/.test(t) && /\b(?:frete|entrega|envio) (?:e |eh |sai |fica |seria )?(?:gratis|gratuit[oa]|de graca)\b|\bsem (?:cobrar |pagar |custo de )?frete\b|\b(?:frete|entrega) por conta (?:de voces|da loja)\b/.test(t);
};
/** "Quanto fica o frete?", "entregam em Joinville?", "qual o prazo de entrega?". Junto com pergunta de produto, segue para a IA. */
/** "Entrega hoje?", "preciso pra amanhã", "qual transportadora?": o prazo só o site sabe. "Quando chega?" sozinho pode ser de um pedido feito. */
export function asksDeadline(text: string): boolean {
  const t = bare(text), day = "(?:hoje|amanha|essa semana|esta semana|segunda|terca|quarta|quinta|sexta|sabado|domingo|(?:o |a )?(?:natal|ano novo|dia d[aeo]s? \\w+|dia \\d{1,2}|fim de semana|fim do mes|feriado))";
  if (!t || t.split(" ").length > 12 || /\b(?:pedido|compr(?:ei|amos|ou)|rastre\w*|atras\w*|nao chegou|ainda|estoque|lig(?:a|ar|ue)|cham\w+|abert\w*|abre\w*|atend\w*|orcamento|resposta|nota)\b/.test(t)) return false;
  return new RegExp(`\\b(?:entregam?|enviam?|mandam?|chega|despacham?)\\b.{0,25}\\b${day}\\b|\\bchega(?:ria|ra)? (?:antes d[aeo]|ate|pra|para) ${day}\\b|\\b(?:preciso|quero|precisava)\\b.{0,20}\\b(?:para|pra|ate) ${day}$`).test(t)
    || /\b(?:qual|quais|que) (?:e )?(?:a |as )?transportadoras?\b|\b(?:chega|entregam?) em quantos dias\b|\bquando chega se (?:eu )?(?:comprar|pedir)\b|\bqual (?:e )?(?:o )?(?:prazo(?: (?:de|da|para|pra) (?:a )?(?:entrega\w*|chegar|envio))?|tempo de entrega)(?: (?:aqui|ate|para|pra|em|no|na)\b.*)?$/.test(t);
}
export function asksFreight(text: string): boolean {
  const t = bare(text);
  if (asksDeadline(text)) return true;
  if (!t || t.split(" ").length > 16 || /\b(?:pedido|compr(?:ei|amos|ou)|rastre\w*|atras\w*|quanto custa|preco|tem|vende\w*|procuro|preciso|quero|nao chegou|ainda|troca\w*|devol\w*|garantia|internaciona(?:l|is)|exterior|portugal|paraguai|argentina|uruguai|estados unidos|europa|angola)\b/.test(t)) return false;
  return /\bfrete\b|\bprazo (?:de|da|para|pra) (?:a )?entrega\b|\b(?:voces |vcs )?(?:entregam?|enviam?|mandam?) (?:em|para|pra|no|na|pro|aqui|ate|todo)\b|\bfaz(?:em)? entregas?\b|\bem quantos dias (?:chega|entrega\w*)\b|\bquanto tempo (?:demora|leva)(?: (?:para|pra) (?:chegar|entregar)| a entrega)\b/.test(t);
}
export function freightText(o: { name?: string; link?: string | null; cart?: boolean; free?: boolean; date?: boolean }): string {
  const how = o.cart
    ? "Eu deixo seu carrinho pronto na loja; lá você informa o CEP e já vê o valor e o prazo para o seu endereço, antes de pagar.\n\nQuer que eu monte o pedido?"
    : o.link
    ? `É só abrir o produto, colocar no carrinho e informar o CEP:\n${o.link}\n\nQuer que eu ajude com mais alguma coisa ${o.name ? `sobre ${o.name}` : "desse produto"}?`
    : "É só colocar o produto no carrinho e informar o CEP.\n\nQual produto você quer? Eu te mando o link.";
  return `${o.free ? "Não temos frete grátis. " : ""}${o.date ? "A data depende do seu endereço e da transportadora, então não consigo prometer um dia por aqui. " : ""}${FREIGHT_NOTE} 🚚\n\n${how}`;
}

/* ---------- "Preciso em 110V" ---------- */
const V_FILLER = /^(?:nao|sim|oi|ola|e|eh|mas|a|o|as|os|um|uma|em|de|do|da|no|na|para|pra|por|esse|essa|este|esta|dele|dela|desse|dessa|mesmo|mesma|produto|modelo|versao|voces|vcs?|voce|tem|teria|existe|ha|quero|queria|preciso|precisa|gostaria|seria|tinha|ser|minha|meu|tomada|casa|aqui|voltagem|volts?|v|so|favor|obrigad[oa]|\d{3}v?)$/;
/** Voltagem que o cliente pede para o produto em conversa. null = não é isso ou citou outro produto. */
export function wantsVoltage(text: string): "110" | "220" | "380" | null {
  const t = bare(text), v = volts(text);
  return v.length === 1 && t.split(" ").length <= 14 && t.split(" ").every((w) => V_FILLER.test(w)) ? v[0] as "110" | "220" | "380" : null;
}
export const withoutVoltage = (name: string): string => name.replace(/\b(?:110|115|120|127|220|230|240|380)\s*(?:\/\s*(?:110|127|220|380)\s*)?(?:v|volts?)\b/gi, " ").replace(/\s*[-–(/]\s*(?=$|\))|\(\s*\)/g, " ").replace(/\s+/g, " ").trim();
export function siblingText(p: { sku: string; name: string; price: number }, quantity: number): string {
  return `Temos sim: ${p.name} (SKU ${p.sku}).\n\nEstá por *${brl(p.price)}* a prazo, ${conditions(p.price)}.\n\nQuer que eu coloque ${quantity} no seu carrinho?`;
}

/* ---------- Fechar o pedido ---------- */
export const EMAIL_FOR_ORDER = "Para montar seu pedido, me informe o e-mail";
/** O cliente mandou fechar? "Sim" para "quer acrescentar mais ou posso montar?" é ambíguo e fica com a IA. */
export function wantsCheckout(text: string, last: string, gaveEmail = false, before: string[] = []): boolean {
  const t = bare(text.replace(/\S+@\S+/g, " ")), said = String(last || ""); // e-mail e "pode montar" na mesma leva
  if (gaveEmail && said.includes(EMAIL_FOR_ORDER)) return true;
  if (said.startsWith("Só para conferir o e-mail") && before.slice(-3).some((b) => b.includes(EMAIL_FOR_ORDER)) && acceptsQuote(text)) return true;
  if (!t || /\?/.test(text) || t.split(" ").length > 9 || /\b(?:mas|menos|tira\w*|troca\w*|muda\w*|coloca\w*|acrescent\w*|adicion\w*|inclu\w*|depois|amanha|desconto|ainda nao|\d+)\b/.test(t)) return false;
  if (/^(?:nao )?(?:sim |ok |isso |entao |ja )?(?:pode |quero |vamos |bora |vou |queria )?(?:montar?|fechar?|finaliza\w*|concluir|gera\w*) ?(?:(?:o |meu |esse |a )?(?:pedido|compra|carrinho|tudo))?(?: (?:por favor|pfv|pf|obrigad[oa]))?$/.test(t)) return true;
  const asked = /(?:posso montar o pedido|siga com o pedido|monte o pedido(?: para voce)?)\?\s*$/.test(plain(said));
  if (!asked) return false;
  if (/^(?:nao )?(?:e )?(?:so isso|mais nada|so|somente isso|pode|pode sim|pode ser|pode seguir|pode montar sim)(?: (?:mesmo|obrigad[oa]|pode|pode montar|pode fechar|por favor))?$/.test(t)) return true;
  return /(?:siga com|monte) o pedido/.test(plain(said).slice(-60)) && acceptsQuote(text);
}
/** "Sim" para "Quer que eu siga com o pedido?" falando de um produto só, ainda fora do carrinho. */
export function skuToFollow(last: unknown): { sku: string; quantity: number }[] {
  const t = String(last ?? ""), skus = [...new Set([...t.matchAll(/\(SKU ([^()]+)\)/g)].map((m) => m[1].trim()))];
  return /Quer que eu siga com o pedido\?\s*$/.test(t) && skus.length === 1 ? [{ sku: skus[0], quantity: 1 }] : [];
}
