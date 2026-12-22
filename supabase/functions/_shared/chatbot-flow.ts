// Regras puras do chatbot (sem rede e sem Deno): iguais para TODAS as APIs de WhatsApp e testadas em src/lib/chatbot-flow.test.ts.
import { conditions } from "./bot-price.ts";

export type FlowMessage = { id?: string; direction: string; content?: string | null; media_type?: string | null; media_url?: string | null; created_at?: string };
export type CartItem = { sku: string; name: string; quantity: number; unit_price?: number | null };

const squash = (v: unknown, max: number) => String(v ?? "").replace(/\s+/g, " ").trim().slice(0, max);

/* ---------- Anúncio (Click to WhatsApp) ---------- */

export type AdInfo = { title?: unknown; description?: unknown; link?: unknown; image?: unknown; id?: unknown; clickId?: unknown };

/** Monta o bloco de anúncio no formato que parseAdReferral entende; "" se não houver nada útil. */
export function buildAdBlock(ad: AdInfo | null | undefined): string {
  if (!ad) return "";
  const title = squash(ad.title, 200);
  const description = String(ad.description ?? "").replace(/\r/g, "").replace(/\n{2,}/g, "\n").trim().slice(0, 1500);
  if (!title && !description && !ad.link && !ad.clickId) return "";
  return [
    "📢 Contato veio de um anúncio",
    `• Título: ${title}`,
    `• Descrição: ${description}`,
    `• Link do anúncio: ${squash(ad.link, 500)}`,
    ...(/^https:\/\//.test(String(ad.image ?? "")) ? [`• Imagem do anúncio: ${squash(ad.image, 900)}`] : []),
    `• ID do anúncio: ${squash(ad.id, 80)}`,
    `• Click ID (ctwa_clid): ${squash(ad.clickId, 300)}`,
  ].join("\n");
}

/** API oficial da Meta: message.referral. */
export function adFromMetaReferral(referral: any): string {
  if (!referral || typeof referral !== "object") return "";
  return buildAdBlock({ title: referral.headline, description: referral.body, link: referral.source_url, image: referral.image_url || referral.thumbnail_url, id: referral.source_id, clickId: referral.ctwa_clid });
}

/** Demais APIs (AstraCall, CHCall, Evolution, GoEvolution): contextInfo.externalAdReply. Prévia comum de link não é anúncio. */
export function adFromContext(...nodes: any[]): string {
  for (const node of nodes) {
    const ctx = node?.contextInfo ?? node?.context_info ?? node;
    const ad = ctx?.externalAdReply ?? ctx?.external_ad_reply ?? ctx?.externalAdReplyInfo;
    if (!ad || typeof ad !== "object") continue;
    const isAd = ad.showAdAttribution === true || String(ad.sourceType || "").toLowerCase() === "ad" || ad.ctwaClid || ad.sourceId || ad.sourceID;
    if (!isAd) continue;
    return buildAdBlock({ title: ad.title, description: ad.body, link: ad.sourceUrl ?? ad.sourceURL, image: ad.originalImageUrl ?? ad.originalImageURL ?? ad.thumbnailUrl ?? ad.thumbnailURL, id: ad.sourceId ?? ad.sourceID, clickId: ad.ctwaClid });
  }
  return "";
}

/** Junta o anúncio ao texto do cliente (sem duplicar quando a API já mandou o bloco no texto). */
export function withAdBlock(text: string, block: string): string {
  if (!block || /contato veio de um an[uú]ncio|ctwa_clid/i.test(text)) return text;
  return `${block}\n\n${text}`.trim();
}

const AD_BLOCK = /(?:📢\s*)?Contato veio de um an[uú]ncio[\s\S]*?(?:Click ID[^\n]*(?:\n|$)|$)/i;
/** Só o que o cliente escreveu (sem o texto do anúncio, que pode ter palavras como "cancelar"). */
export const withoutAdBlock = (text: string): string => String(text || "").replace(AD_BLOCK, "").trim();
export const adImageUrl = (text: string): string => (String(text || "").match(/Imagem do an[uú]ncio:\s*(https:\/\/\S+)/i) || [])[1] || "";

/* ---------- Resposta de botão ---------- */

/** Botões dos cards levam o SKU no id ("quero:SKU"): o texto passa a dizer qual produto o cliente escolheu. */
export function buttonReplyText(id: unknown, title: unknown): string {
  const label = String(title ?? "").trim();
  const m = String(id ?? "").match(/^quero:(.{1,100})$/);
  return m ? `Quero este produto (SKU ${m[1].trim()})` : label;
}

/** Procura a resposta de botão/lista nos formatos usados pelas APIs não oficiais. */
export function buttonReplyFrom(message: any, data: any = {}): string {
  const m = message || {};
  let native: any = {};
  try { native = JSON.parse(m.interactiveResponseMessage?.nativeFlowResponseMessage?.paramsJson || "{}"); } catch { native = {}; }
  const id = m.buttonsResponseMessage?.selectedButtonId ?? m.templateButtonReplyMessage?.selectedId ?? m.listResponseMessage?.singleSelectReply?.selectedRowId
    ?? native.id ?? data.selectedButtonId ?? data.buttonId ?? data.selectedId ?? data.selectedRowId;
  const title = m.buttonsResponseMessage?.selectedDisplayText ?? m.templateButtonReplyMessage?.selectedDisplayText ?? m.listResponseMessage?.title
    ?? m.interactiveResponseMessage?.body?.text ?? native.display_text ?? data.selectedDisplayText ?? data.buttonText;
  return id || title ? buttonReplyText(id, title) : "";
}

/* ---------- Foto e áudio lidos pela IA ---------- */

const PLACEHOLDER = /^\[(?:image|imagem|imagem recebido pelo chcall|audio|áudio|áudio recebido pelo chcall|video|vídeo|document|documento|ficheiro|sticker|localiza[cç][aã]o|contat?c?to|m[ií]dia)[^\]]*\]$/i;
const PHOTO = /\[foto lida: ([^\]|]*)(?:\|([^\]]*))?\]/i;
const AUDIO = /^\[áudio transcrito\]\s*/i;

export const isPlaceholder = (text: unknown): boolean => PLACEHOLDER.test(String(text ?? "").trim());
/** Texto que o próprio cliente escreveu junto da mídia (legenda). */
export const captionOf = (text: unknown): string => { const t = String(text ?? "").replace(PHOTO, "").trim(); return isPlaceholder(t) ? "" : t; };
export function photoNote(caption: string, label: string, details: string): string {
  const safe = (v: string, max: number) => squash(String(v ?? "").replace(/[\][|]/g, " "), max);
  return `${caption ? caption + "\n" : ""}[foto lida: ${safe(label, 100) || "não identificada"} | ${safe(details, 500)}]`;
}
export const audioNote = (transcript: string): string => `[áudio transcrito] ${squash(transcript, 1500)}`;
export const isMediaRead = (text: unknown): boolean => PHOTO.test(String(text ?? "")) || AUDIO.test(String(text ?? ""));
/** Texto para busca no catálogo: a foto já lida vira o nome do produto e o áudio vira a fala. */
const SLANG: Record<string, string> = { qto: "quanto", qnto: "quanto", qnt: "quanto", qts: "quantos", qtos: "quantos", qtas: "quantas", qdo: "quando", qnd: "quando", hj: "hoje", amnh: "amanhã", vlr: "valor", prc: "preço", estoq: "estoque", estq: "estoque", pgto: "pagamento", pagto: "pagamento", desct: "desconto", dsct: "desconto", tbm: "também", ñ: "não", naum: "não", entrg: "entrega", garant: "garantia", q: "que" };
/** Abreviação de conversa vira a palavra inteira. Não mexe em código nem em medida ("Q 10", "qnt-20"). */
export const unslang = (text: string): string => String(text || "").replace(/(?<![\p{L}\p{N}@./-])(\p{L}{1,6})(?![\p{L}\p{N}@/-]|\s?\d|\.\p{L})/gu, (w) => (w === w.toUpperCase() && w.length === 1 ? w : SLANG[w.toLowerCase()] || w));
function searchable(text: unknown): string {
  const t = String(text ?? "").replace(AUDIO, "");
  const photo = t.match(PHOTO);
  if (!photo) return t;
  const label = photo[1].trim();
  return label && label !== "não identificada" ? `quanto custa ${label}` : captionOf(t);
}
export const searchableText = (text: unknown): string => unslang(searchable(text));

/* ---------- Mensagens em sequência ---------- */

/** Mensagens do cliente desde a última resposta (em ordem): "oi" + foto + "tem esse?" são um pedido só. */
export function lastBurst<T extends FlowMessage>(chronological: T[], max = 6): T[] {
  const out: T[] = [];
  for (let i = chronological.length - 1; i >= 0 && out.length < max; i--) {
    if (chronological[i].direction !== "in") break;
    out.unshift(chronological[i]);
  }
  return out;
}

/** A mensagem da sequência que fala do produto: anúncio, depois pergunta de catálogo, depois a última com texto. */
export function pickCatalogText(texts: string[], isQuestion: (t: string) => boolean, isAd: (t: string) => boolean): string {
  const clean = texts.map((t) => t.trim()).filter((t) => t && !isPlaceholder(t));
  const last = [...clean].reverse();
  return last.find(isQuestion) || last.find(isAd) || last[0] || "";
}

/* ---------- O que a foto mostra ---------- */

export type PhotoKind = "produto" | "etiqueta" | "print" | "comprovante" | "nota_fiscal" | "defeito" | "outro";
export function photoKind(value: unknown): PhotoKind {
  const v = String(value ?? "").toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/[\s-]+/g, "_");
  return (["produto", "etiqueta", "print", "comprovante", "nota_fiscal", "defeito", "outro"] as PhotoKind[]).find((k) => v.startsWith(k)) || "produto";
}
/** Fotos que pedem uma pessoa: dinheiro, nota e defeito nunca são decididos pelo robô. */
export function photoHandoffReason(kind: PhotoKind): string | null {
  if (kind === "comprovante") return "Cliente enviou um comprovante de pagamento: conferir no financeiro.";
  if (kind === "nota_fiscal") return "Cliente enviou uma nota fiscal ou boleto: conferir com a equipe.";
  if (kind === "defeito") return "Cliente enviou foto de produto com defeito ou avaria: tratar com garantia/SAC.";
  return null;
}

export type VisualMatch = { sku: string; match: "igual" | "parecido" | "diferente"; reason: string };
/** Lê a comparação visual; ignora SKUs que não foram enviados para comparar. */
export function parseVisualMatches(raw: string, skus: string[]): VisualMatch[] {
  const m = String(raw || "").match(/\{[\s\S]*\}/);
  if (!m) return [];
  try {
    const list = JSON.parse(m[0])?.comparacao;
    if (!Array.isArray(list)) return [];
    const seen = new Set<string>();
    return list.map((x: any) => ({ sku: String(x?.sku ?? "").trim(), match: String(x?.resultado ?? "").toLowerCase().trim(), reason: squash(x?.motivo, 160) }))
      .filter((x: any) => skus.includes(x.sku) && ["igual", "parecido", "diferente"].includes(x.match) && !seen.has(x.sku) && seen.add(x.sku)) as VisualMatch[];
  } catch { return []; }
}
/** Iguais primeiro, depois parecidos e não comparados; os visualmente diferentes saem. */
export function orderByVisual<T extends { sku: string }>(products: T[], matches: VisualMatch[]): T[] {
  const rank = (sku: string) => { const m = matches.find((x) => x.sku === sku)?.match; return m === "igual" ? 0 : m === "parecido" ? 1 : m === "diferente" ? 9 : 2; };
  return products.filter((p) => rank(p.sku) < 9).sort((a, b) => rank(a.sku) - rank(b.sku));
}

/* ---------- Carrinho ---------- */

/** add soma, set troca a quantidade, remove tira. Devolve uma lista nova. */
export function changeCart(items: CartItem[], action: "add_item" | "set_quantity" | "remove_item", product: { sku: string; name: string; price?: number | null }, quantity: number): CartItem[] {
  const current = items.find((i) => i.sku === product.sku);
  if (action === "remove_item") return items.filter((i) => i.sku !== product.sku);
  const total = action === "add_item" ? quantity + Number(current?.quantity || 0) : quantity;
  return current
    ? items.map((i) => (i.sku === product.sku ? { ...i, quantity: total, ...(product.price ? { unit_price: product.price } : {}) } : i))
    : [...items, { sku: product.sku, name: product.name, quantity: total, unit_price: product.price ?? null }];
}

const brl = (n: number) => n.toLocaleString("pt-BR", { style: "currency", currency: "BRL" });
/** Resumo do carrinho para o cliente. O total só aparece quando todos os itens têm preço. */
export function cartSummary(items: CartItem[]): string {
  if (!items.length) return "Seu carrinho está vazio.";
  const lines = items.map((i) => `• ${i.quantity}x ${i.name}`);
  const priced = items.every((i) => Number(i.unit_price) > 0);
  const total = Math.round(items.reduce((s, i) => s + Number(i.unit_price || 0) * i.quantity, 0) * 100) / 100;
  return `🛒 Seu carrinho:\n${lines.join("\n")}${priced ? `\nTotal: *${brl(total)}* a prazo (sem o frete), ${conditions(total)}` : ""}`;
}

/** SKU que o cliente ou o atendimento já citou na conversa: impede o robô de usar um código inventado. */
export function skuWasShown(sku: string, transcript: string, items: CartItem[] = []): boolean {
  if (!sku) return false;
  if (items.some((i) => i.sku === sku)) return true;
  const esc = sku.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  return new RegExp(`(^|[^A-Za-z0-9-])${esc}($|[^A-Za-z0-9-])`, "i").test(transcript);
}

/** Aviso de que uma pessoa vai continuar: quem recebeu isto está esperando NÓS, não deve receber cobrança de retorno. */
export const HANDOFF_NOTICE = "Já estou passando seu atendimento para a nossa equipe";

/** Primeira linha do lembrete de carrinho do site. */
export const CART_NOTICE_MARK = "🛒 *Seu carrinho no site*";

/* ---------- Recuperação de carrinho e de lead ---------- */

export type FollowupContext = { items?: CartItem[]; checkoutUrl?: string | null; product?: { name: string; link?: string | null } | null };
/** Mensagem de retomada: respeita o texto configurado e acrescenta o carrinho ou o produto que o cliente viu. */
export function followupText(template: string, name: string, ctx: FollowupContext): string {
  const cart = ctx.items?.length ? ctx.items.map((i) => `• ${i.quantity}x ${i.name}`).join("\n") : "";
  const product = ctx.product?.name ? `${ctx.product.name}${ctx.product.link ? `\n${ctx.product.link}` : ""}` : "";
  const usesToken = /\{(carrinho|produto|link)\}/i.test(template);
  let text = String(template || "").replace(/\{nome\}/gi, name).replace(/\{carrinho\}/gi, cart).replace(/\{produto\}/gi, ctx.product?.name || (ctx.items?.[0]?.name ?? "")).replace(/\{link\}/gi, ctx.checkoutUrl || ctx.product?.link || "");
  text = text.replace(/[ \t]{2,}/g, " ").replace(/[ \t]+([,!.?])/g, "$1").trim();
  if (!text || usesToken) return text;
  if (cart) return `${text}\n\nSeu carrinho continua guardado:\n${cart}${ctx.checkoutUrl ? `\n\nPara finalizar, é só abrir: ${ctx.checkoutUrl}` : "\n\nQuer que eu já monte o pedido para você?"}`;
  return product ? `${text}\n\nVocê estava vendo: ${product}` : text;
}
