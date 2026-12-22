// Regras puras do robô: faixa de preço, cliente irritado, resposta repetida, link de pagamento e fila sem atendente.
const plain = (t: unknown) => String(t ?? "").toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "");

/* ---------- Faixa de preço ---------- */
export type PriceWish = { min: number | null; max: number | null; cheapest: boolean };
const N = "(\\d{1,3}(?:\\.\\d{3})+(?:,\\d{1,2})?|\\d+(?:[.,]\\d{1,2})?)(\\s*mil)?";
const value = (n: string, mil?: string) => { const v = Number(/\.\d{3}(?:\D|$)/.test(n) ? n.replace(/\./g, "").replace(",", ".") : n.replace(",", ".")); return mil ? v * 1000 : v; };
/** "furadeira até 300 reais", "entre R$ 200 e R$ 500", "a mais barata". Só conta com R$/reais, para não confundir com peso ou voltagem. */
export function priceWish(message: string): { wish: PriceWish; text: string } | null {
  let text = String(message || ""), min: number | null = null, max: number | null = null;
  const money = (m: RegExpMatchArray) => /r\$|\breais\b|\breal\b/i.test(m[0]);
  const range = text.match(new RegExp(`(?:\\bna faixa\\s+)?\\b(?:entre|de)\\s+(?:r\\$\\s*)?${N}\\s*(?:reais\\s*)?(?:e|a|at[eé])\\s+(?:r\\$\\s*)?${N}(?:\\s*(?:reais|real)\\b)?`, "i"));
  if (range && money(range)) { min = value(range[1], range[2]); max = value(range[3], range[4]); if (min > max) [min, max] = [max, min]; text = text.replace(range[0], " "); }
  else {
    const top = text.match(new RegExp(`(?:\\b(?:que custem?|que saia|por|de|gastar|pagar)\\s+)?(?:(?<![\\p{L}])at[eé]|no m[aá]ximo|menos de|abaixo de|inferior a)\\s+(?:uns\\s+)?(?:r\\$\\s*)?${N}(?:\\s*(?:reais|real)\\b)?`, "iu"));
    if (top && money(top)) { max = value(top[1], top[2]); text = text.replace(top[0], " "); }
  }
  // "Faz mais barato?" é pedido de desconto, não busca.
  const cheap = /\b(?:o|a|os|as|um|uma|qual|quais|tem|algum|alguma|opc[ao]o|modelo)\b.{0,40}\bmais (?:barat[oa]s?|em conta|economic[oa]s?)\b|\b(?:menor preco|mais em conta)\b/;
  const p = plain(text), cheapest = cheap.test(p) && !/\b(faz|fazem|fazer|consegue|deixa|melhora|abaixa|sai|desconto)\b/.test(p);
  if (cheapest) text = text.replace(/\b(?:mais (?:barat[oa]s?|em conta|econ[oô]mic[oa]s?)|(?:de|com|pelo|o)?\s*menor pre[cç]o)\b/gi, " ");
  if (!max && !cheapest) return null;
  return { wish: { min, max, cheapest }, text: text.replace(/\s+/g, " ").replace(/\s+([?!.,])/g, "$1").trim() };
}
const brl = (n: number) => n.toLocaleString("pt-BR", { style: "currency", currency: "BRL" });
/** À vista tem 10% de desconto: vale também o produto que cabe no valor pagando no Pix. */
export const inBudget = (price: number | null, w: PriceWish) => !!price && (w.max === null || price * 0.9 <= w.max + 0.005) && (w.min === null || price >= w.min);
/** Do mesmo tipo primeiro (nome começa pelo que foi pedido, para "furadeira" não trazer broca), depois na faixa, do mais barato ao mais caro. */
export function byBudget<T extends { name: string; price: number | null }>(list: T[], kind: string, w: PriceWish): { items: T[]; fits: boolean } {
  const stem = plain(kind).slice(0, Math.max(4, Math.min(6, kind.length - 1)));
  const same = stem ? list.filter((p) => plain(p.name).startsWith(stem)) : [];
  const priced = (same.length ? same : list).filter((p) => Number(p.price) > 0).sort((a, b) => a.price! - b.price!);
  const ok = priced.filter((p) => inBudget(p.price, w));
  return ok.length ? { items: ok, fits: true } : { items: priced, fits: false };
}
export function wishNote(w: PriceWish, products: { price: number | null }[]): string {
  if (!products.length) return "";
  const range = w.max === null ? "" : w.min === null ? `até ${brl(w.max)}` : `entre ${brl(w.min)} e ${brl(w.max)}`;
  if (range && !products.some((p) => inBudget(p.price, w))) return `FAIXA DE PREÇO: o cliente pediu ${range} e NENHUM produto localizado cabe nesse valor. Diz isso com clareza, apresenta o mais em conta dos dados e pergunta se serve.`;
  return `FAIXA DE PREÇO: ${range ? `o cliente pediu ${range}; os produtos abaixo cabem no valor (alguns só no preço à vista, então confere e avisa). ` : ""}Apresenta do mais em conta para o mais caro. Diz "o mais em conta que localizei", nunca "o mais barato da loja".`;
}

/* ---------- Ficha técnica ---------- */
/** Descrição do Magento em texto simples. */
export function plainDetails(...html: string[]): string {
  const seen = new Set<string>();
  return html.map((h) => String(h || "").replace(/<(style|script)\b[\s\S]*?<\/\1>/gi, " ").replace(/<\/(?:p|li|tr|div|h\d)>|<br\s*\/?>/gi, "\n").replace(/<[^>]+>/g, " ")
    .replace(/&([a-z])(acute|grave|circ|tilde|cedil|uml);/gi, (_m, l, k) => (l + ({ acute: "\u0301", grave: "\u0300", circ: "\u0302", tilde: "\u0303", cedil: "\u0327", uml: "\u0308" } as Record<string, string>)[k.toLowerCase()]).normalize("NFC")).replace(/&nbsp;/gi, " ").replace(/&amp;/gi, "&").replace(/&quot;/gi, '"').replace(/&lt;/gi, "<").replace(/&gt;/gi, ">").replace(/&#(\d+);/g, (_m, c) => String.fromCodePoint(Math.min(Number(c), 0x10ffff))).replace(/\{\{[^}]*\}\}/g, " "))
    .join("\n").split("\n").map((l) => l.replace(/\s+/g, " ").trim()).filter((l) => l && !seen.has(l) && seen.add(l)).join("\n").slice(0, 4000);
}

/* ---------- Cliente irritado e robô repetindo ---------- */
export const PRIORITY = "🔴 PRIORIDADE:";
const UPSET = /\b(palhacada|descaso|falta de respeito|desrespeito|que vergonha|uma vergonha|que absurdo|um absurdo|ridiculo|pessimo (?:atendimento|servico)|atendimento (?:pessimo|horrivel|ruim|lixo)|pior (?:loja|atendimento|empresa)|(?:ninguem|voces nao|vcs nao|nao) (?:me )?respond(?:e|em)|(?:ja|to|estou) (?:cansad[oa]|cheio|de saco cheio)|ja (?:falei|disse|pedi|perguntei) (?:\S+\s+){0,3}?(?:\d+|duas|tres|varias|mil) vezes|nunca mais (?:compro|volto)|me enganaram|fui enganad[oa]|voce nao (?:entende|entendeu|ajuda)|nao (?:ta|esta) (?:me )?(?:entendendo|ajudando)|idiotas?|incompetentes?|merda)\b/;
export const isUpset = (text: string): boolean => UPSET.test(plain(text).replace(/[^a-z0-9\s]/g, " ").replace(/\s+/g, " ")) && !/\babsurdo de (?:bom|barato)\b/.test(plain(text));
/* "Não foi isso que perguntei": uma chance de explicar; na segunda, uma pessoa assume. */
export const MISS_TEXT = "Desculpe, entendi errado. 😅\n\nMe explique de outro jeito, por favor: qual produto você procura ou qual é a sua dúvida? Se preferir falar com uma pessoa, escreva *atendente*.";
export const MISS_REASON = "Robô não entendeu o cliente duas vezes seguidas.";
export const missedIt = (text: string): boolean => /^(?:mas |nao |oi |entao )*(?:nao (?:foi|era|e|eh) (?:isso|isto|bem isso)(?: (?:o )?que (?:eu )?(?:perguntei|pedi|falei|disse|quero|queria|quis dizer|estou (?:perguntando|falando|procurando)))?|(?:voce |vc |voces |vcs )?nao (?:respondeu|respondeste|entendeu|entenderam)(?: (?:o que )?(?:a |o |eu )?(?:minha pergunta|pergunta|perguntei|pedi|que (?:eu )?(?:perguntei|pedi)))?|nada a ver|entendeu errado|(?:a )?resposta errada)(?: nao| ne)?$/.test(plain(text).replace(/[^a-z0-9\s]/g, " ").replace(/\s+/g, " ").trim());
const bag = (t: string) => new Set(plain(t).replace(/[^a-z0-9\s]/g, " ").split(/\s+/).filter((w) => w.length > 2));
/** A resposta é praticamente a mesma de uma das últimas: insistir só irrita. */
export function repeatsItself(reply: string, previous: string[]): boolean {
  const a = bag(reply);
  if (a.size < 6) return false;
  return previous.some((p) => { const b = bag(p); let same = 0; for (const w of a) if (b.has(w)) same++; return b.size > 0 && same / (a.size + b.size - same) >= 0.9; });
}

/* ---------- Pagamento ---------- */
export function asksPayLink(text: string, lastReply = ""): boolean {
  const t = plain(text);
  const trouble = /\blink\b.{0,40}\b(de novo|novamente|outra vez|expir\w*|venc\w*|nao (?:abr\w*|funciona|chegou|vai|entra))\b|\b(manda|mande|envia|envie|reenvia|cade|perdi|nao recebi|nao (?:abr\w*|consigo abrir)|preciso d[oe])\b.{0,30}\blink\b|\bnao (?:consigo|consegui|estou conseguindo|to conseguindo)\b.{0,20}\b(pagar|finalizar|concluir|fechar)\b/.test(t);
  return trouble && (/\b(pag\w*|pedido|compra|carrinho|finaliz\w*|conclu\w*|checkout)\b/.test(t) || /entrar com o seu login por este link/i.test(lastReply));
}
/** "Já fiz o pedido", "finalizei a compra": concluiu no site, mas não falou de pagamento. */
export const saysDone = (text: string): boolean => /^(?:(?:oi|ola|ok|pronto|ja|acabei de|eu|bom dia|boa tarde|boa noite)\s)*(?:fiz|finalizei|conclui|fechei|finalizar|concluir|fazer) (?:o |a |meu |minha )?(?:pedido|compra)(?: (?:no site|agora|la|pelo site|aqui|obrigad[oa]))*$/.test(plain(text).replace(/[^a-z0-9\s]/g, " ").replace(/\s+/g, " ").trim()) && !/^(?:fazer|finalizar|concluir)/.test(plain(text).trim());
export function saysPaid(text: string): boolean {
  const t = plain(text);
  return !/\b(nao|ainda nao|se eu|quando|antes de|depois que|como)\b.{0,15}\b(paguei|pago|pagar|fiz)\b/.test(t) && !/\bpaguei (?:caro|mais|menos)\b/.test(t)
    && /\b(ja paguei|paguei|acabei de pagar|(?:ja )?(?:fiz|mandei|enviei) o (?:pix|pagamento)|(?:pagamento|pix) (?:feito|realizado|efetuado|enviado))\b/.test(t);
}

/* ---------- Fila sem atendente ---------- */
export const QUEUE_NOTICE = "Sua mensagem continua na fila da nossa equipe";
export const wantsBot = (text: string): boolean => /^\s*(?:o |com o )?robo\s*[.!]*\s*$|\b(continuar|continua|seguir|voltar|falar|pode ser)\b.{0,20}\b(robo|assistente|bot)\b/.test(plain(text));
export function queueText(returns: string | null, offer: boolean): string {
  return `${QUEUE_NOTICE}. ${returns ? `O atendimento volta ${returns}.` : "Assim que alguém ficar livre, continua com você por aqui."}${offer ? "\n\nSe quiser adiantar, escreva *continuar com o robô* e eu sigo te ajudando com produtos, preços e pedidos." : ""}`;
}
