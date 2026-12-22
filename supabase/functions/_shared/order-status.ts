// Regras (sem rede) do aviso de pedido por WhatsApp: etapa do pedido, texto escrito para o cliente, rastreio e o que avisar.

import type { Lookup } from "./carriers.ts";

export const ORDER_NOTICE_MARK = "📦 *Pedido";
export const ORDER_ASK = "Para localizar seu pedido, me diga o número dele e o e-mail usado na compra";

export type Stage = "aguardando_pagamento" | "analise" | "pago" | "separacao" | "enviado" | "entregue" | "cancelado" | "estornado";
export type TrackStage = "postado" | "em_transito" | "saiu_entrega" | "entregue" | "retirada" | "problema";
export type Track = { key: string; link: string; code: string; carrier: string; nf?: string; lookups?: Lookup[] };
export type WatchState = {
  i: number;            // entity_id no Magento
  s?: Stage | null;     // última etapa conhecida
  c: number;            // último comentário já tratado
  t?: string;           // rastreio já informado
  e?: TrackStage;       // situação na transportadora
  ev?: string;          // último movimento lido
  k?: number;           // última consulta na transportadora
  m: number;            // última conferência
  b?: 1;                // já existia quando o aviso foi ligado (não cobra passado)
  v?: string;           // conversa usada
  d?: number;           // encerrado em
  x?: number;           // tentativas de envio
  em?: 1;               // o e-mail deste aviso já saiu; falta só o WhatsApp
};

const RANK: Record<Stage, number> = { aguardando_pagamento: 0, analise: 1, pago: 2, separacao: 3, enviado: 4, entregue: 5, cancelado: 9, estornado: 9 };
export const isFinal = (s?: Stage | null) => s === "entregue" || s === "cancelado" || s === "estornado";

const norm = (v: unknown) => String(v ?? "").toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "");

/** Etapa em linguagem de cliente. Status próprios da loja são lidos pelo nome; o resto, pelo "state" padrão do Magento. */
export function stageOf(order: { status?: string; state?: string }): Stage | null {
  const st = norm(order.status).replace(/[_-]+/g, " ");
  if (/fraud|fraude/.test(st)) return null; // suspeita de fraude nunca é dita ao cliente
  if (/cancel/.test(st)) return "cancelado";
  if (/estorn|reembols|refund|closed/.test(st)) return "estornado";
  if (/nao entreg|tentativa/.test(st)) return "enviado";
  if (/entregue|delivered/.test(st)) return "entregue";
  if (/enviad|despachad|em transito|transporte|shipped|complete/.test(st)) return "enviado";
  if (/separa|prepar|picking|faturad|expedi/.test(st)) return "separacao";
  if (/analise|review|holded/.test(st)) return "analise";
  if (/aguard|pendente|pending/.test(st)) return "aguardando_pagamento";
  if (/pago|paid|aprovad|processing|processando/.test(st)) return "pago";
  const byState: Record<string, Stage> = { new: "aguardando_pagamento", pending_payment: "aguardando_pagamento", payment_review: "analise", holded: "analise", processing: "pago", complete: "enviado", closed: "estornado", canceled: "cancelado" };
  return byState[String(order.state || "").toLowerCase()] ?? null;
}

export function isMarketplace(order: any): boolean {
  const x = order?.extension_attributes || {};
  if (x.amazon_order_id || x.ml_order_id || x.meli_order_id || x.magalu_order_id) return true;
  const ship = x.shipping_assignments?.[0]?.shipping?.method || "";
  return /mercado ?livre|mercadolivre|amazon|magalu|magazine|shopee|americanas|b2w|tiktok/.test(norm(`${order?.shipping_description} ${ship} ${order?.payment?.method}`));
}

/** DDD + 8 últimos dígitos: ignora 55 e o 9º dígito. Comparar só os 8 finais poderia acertar outra pessoa de outro DDD. */
export function phoneKey(raw: unknown): string {
  let d = String(raw ?? "").replace(/\D/g, "").replace(/^0+/, "");
  if (d.length >= 12 && d.startsWith("55")) d = d.slice(2);
  return d.length === 10 || d.length === 11 ? d.slice(0, 2) + d.slice(-8) : "";
}
export function orderPhones(order: any): string[] {
  const ship = order?.extension_attributes?.shipping_assignments?.[0]?.shipping?.address;
  return [order?.billing_address?.telephone, ship?.telephone].filter(Boolean).map(String);
}
export const orderBelongsTo = (order: any, phone: string) => { const k = phoneKey(phone); return !!k && orderPhones(order).some((p) => phoneKey(p) === k); };

/* ---------- Rastreio ---------- */

const URL_RE = /https?:\/\/[^\s<>"'|]+/gi;
const CORREIOS_RE = /\b[A-Z]{2}\d{9}[A-Z]{2}\b/;
const correiosLink = (code: string) => `https://rastreamento.correios.com.br/app/index.php?objeto=${code}`;

export const plainText = (v: unknown) => String(v ?? "")
  .replace(/<a\b[^>]*href=["']([^"']+)["'][^>]*>([\s\S]*?)<\/a>/gi, (_m, h, t) => (String(t).includes(h) ? t : `${t} ${h}`))
  .replace(/<br\s*\/?>|<\/p>/gi, "\n").replace(/<[^>]+>/g, " ").replace(/&nbsp;/g, " ").replace(/&amp;/g, "&")
  .replace(/[ \t]+/g, " ").replace(/\s*\n\s*/g, "\n").trim();

/** Link ou código escrito pelo vendedor (no envio ou no comentário do pedido). */
export function trackFromText(text: string, carrier = "", isTrackField = false): Track | null {
  const clean = plainText(text);
  const mentions = isTrackField || /rastre|tracking|transportad|acompanh|entrega|envio|enviad|despach|postad|objeto/i.test(clean);
  const link = (clean.match(URL_RE) || []).map((u) => u.replace(/[).,;]+$/, ""))
    .find((u) => mentions || /rastre|track|correios|ssw\.inf|jadlog|braspress|loggi|melhorrastreio|melhorenvio/i.test(u));
  const correios = clean.toUpperCase().match(CORREIOS_RE)?.[0] || "";
  if (link) return { key: link, link, code: correios, carrier };
  if (correios) return { key: correios, link: correiosLink(correios), code: correios, carrier: carrier || "Correios" };
  if (isTrackField && clean) return { key: clean.slice(0, 80), link: "", code: clean.slice(0, 80), carrier };
  const named = clean.match(/(?:c[oó]digo(?: de rastre\w*)?|rastre\w*|tracking)\s*(?:n[º°o.]*\s*)?[:#-]\s*([A-Z0-9][A-Z0-9.-]{5,39})/i)?.[1];
  if (named && /\d/.test(named) && !/^\d{44}$/.test(named)) return { key: named, link: "", code: named, carrier };
  return null;
}

/** Marca o comentário criado pelo próprio aviso por e-mail, para ele nunca ser relido como recado ou rastreio. */
const MAIL_MARK = "Atualização automática do pedido";
/** Mesmo aviso do WhatsApp em texto simples. Sem emoji: bancos antigos do Magento recusam. */
export const mailText = (notice: string) => `${MAIL_MARK}\n\n${notice.replace(/\p{Extended_Pictographic}|\uFE0F|\u200D/gu, "").replace(/\*/g, "")
  .replace("é só responder aqui", "fale com a nossa equipe").replace("responda aqui que nossa equipe verifica", "fale com a nossa equipe").replace(/avisamos você por aqui/g, "avisamos você")
  .split("\n").map((l) => l.trim()).join("\n").trim()}`;

type History = { id: number; text: string; toCustomer: boolean; checkout: boolean };
// Anotações automáticas do Magento e dos meios de pagamento: não são recado do vendedor.
const SYSTEM_NOTE = /^(PGM\b|Pagar\.?me|Webhook|Invoice|Fatura criada|Pedido (pago|pendente)|Pagamento (recebido|aprovado|pendente)|Captured|Authorized|Registered|Order(ed)? |Notified|Notificad|IPN|Transaction|Transa[cç][aã]o|The |Refunded|We refunded|Canceled|Cancelado pelo sistema|Status (alterado|changed)|Mercado ?Pago|PIX\b|Boleto (gerado|emitido))/i;

export function historiesOf(order: any): History[] {
  const created = Date.parse(String(order?.created_at || "").replace(" ", "T") + "Z");
  return (Array.isArray(order?.status_histories) ? order.status_histories : []).filter((h: any) => h?.comment && !plainText(h.comment).startsWith(MAIL_MARK))
    .map((h: any) => {
      const text = plainText(h.comment);
      const at = Date.parse(String(h.created_at || "").replace(" ", "T") + "Z");
      return {
        id: Number(h.entity_id) || 0, text,
        toCustomer: (Number(h.is_visible_on_front) === 1 || Number(h.is_customer_notified) === 1) && !SYSTEM_NOTE.test(text),
        checkout: Number.isFinite(at) && Number.isFinite(created) && at - created < 120_000, // observação do próprio cliente na compra
      };
    }).filter((h: History) => h.text).sort((a: History, b: History) => a.id - b.id);
}

export function trackOf(order: any, shipmentTracks: any[] = []): Track | null {
  for (const t of [...shipmentTracks].reverse()) {
    const hit = trackFromText(String(t?.track_number || ""), String(t?.title || ""), true);
    if (hit) return hit;
  }
  for (const h of historiesOf(order).reverse()) { if (h.checkout) continue; const hit = trackFromText(h.text); if (hit) return hit; }
  return null;
}
export const nfeKeyOf = (order: any): string => historiesOf(order).map((h) => h.text.replace(/[\s.]/g, "").match(/(?<!\d)\d{44}(?!\d)/)?.[0]).filter(Boolean).pop() || "";

/** Recado do vendedor sem a parte do rastreio/NF-e (que já sai em linha própria). */
export function customerNote(text: string, track: Track | null): string {
  let t = text;
  if (track) t = t.split(track.key).join("");
  t = t.replace(/chave\s*nf-?e\s*:?\s*\d{44}/gi, "").replace(/\b\d{44}\b/g, "")
    .split(/\n|\s\|\s/).map((l) => l.replace(/^\s*\|+|\|+\s*$/g, "").trim())
    .filter((l) => l && !/^((link|c[oó]digo)( de| do)?\s*)?(rastre\w*|tracking)?\s*[:#-]*$/i.test(l)).join("\n");
  return t.trim().slice(0, 600);
}

/* ---------- O que avisar ---------- */

const STAGE_TEXT: Record<Stage, string> = {
  aguardando_pagamento: "Recebemos seu pedido! Assim que o pagamento for confirmado, avisamos você por aqui.",
  analise: "Seu pedido está em análise. Assim que for liberado, avisamos você por aqui.",
  pago: "Pagamento confirmado! ✅ Já vamos preparar seu pedido.",
  separacao: "Seu pedido está sendo preparado para envio.",
  enviado: "Seu pedido foi enviado! 🚚",
  entregue: "Seu pedido foi entregue! 🎉 Esperamos que goste.",
  cancelado: "Seu pedido foi cancelado. Se ficou alguma dúvida ou quiser refazer a compra, é só responder aqui.",
  estornado: "Seu pedido foi encerrado e o valor, estornado. O prazo para aparecer depende da forma de pagamento.",
};
export const STAGE_LABEL: Record<Stage, string> = {
  aguardando_pagamento: "aguardando pagamento", analise: "em análise", pago: "pagamento confirmado", separacao: "em preparação",
  enviado: "enviado", entregue: "entregue", cancelado: "cancelado", estornado: "encerrado, com estorno",
};
export const TRACK_LABEL: Record<TrackStage, string> = {
  postado: "coletado pela transportadora", em_transito: "em trânsito", saiu_entrega: "saiu para entrega", entregue: "entregue",
  retirada: "aguardando retirada", problema: "houve um imprevisto na entrega",
};
const TRACK_TEXT: Record<TrackStage, string> = {
  postado: "A transportadora já está com o seu pedido.", em_transito: "Seu pedido está a caminho. 🚚",
  saiu_entrega: "Seu pedido saiu para entrega! 🚚 Deixe alguém para receber.", entregue: "A transportadora informou que seu pedido foi entregue! 🎉",
  retirada: "Seu pedido está disponível para retirada na transportadora.",
  problema: "A transportadora registrou um imprevisto na entrega. Se precisar de ajuda, responda aqui que nossa equipe verifica.",
};

export type Reading = { stage: TrackStage; event: string } | null;
export type Plan = { next: WatchState; text: string | null };

const trackLines = (t: Track) => [t.link ? `Acompanhe por aqui: ${t.link}` : t.code ? `Código de rastreio: ${t.code}` : "", t.nf ? `Nota fiscal: ${t.nf}` : "", t.link && t.code ? `Código: ${t.code}` : "", t.carrier && !/^custom$/i.test(t.carrier) ? `Transportadora: ${t.carrier}` : ""].filter(Boolean).join("\n");

/**
 * Compara o pedido com o que já foi avisado. Pedido antigo visto pela primeira vez só é memorizado.
 * `explicit`: o vendedor acabou de escrever pelo Nexus, então o último recado e o rastreio saem mesmo em pedido antigo.
 */
export function planNotice(order: any, track: Track | null, prev: WatchState | null, opts: { now: number; since: number; firstName?: string; reading?: Reading; explicit?: boolean }): Plan {
  const stage = stageOf(order);
  const notes = historiesOf(order);
  const lastId = notes.length ? notes[notes.length - 1].id : 0;
  const createdAt = Date.parse(String(order.created_at).replace(" ", "T") + "Z") || 0;
  const isNew = createdAt >= Math.max(opts.since, opts.now - 3 * 86400_000);
  const next: WatchState = { ...(prev || { i: Number(order.entity_id) }), i: Number(order.entity_id), s: stage ?? prev?.s ?? null, c: Math.max(prev?.c || 0, lastId), m: opts.now, ...(track ? { t: track.key } : {}) };
  if (opts.reading) { next.e = opts.reading.stage; next.ev = opts.reading.event; }
  if (isFinal(next.s) || next.e === "entregue" || (createdAt && opts.now - createdAt > 45 * 86400_000)) next.d = prev?.d ?? opts.now; else delete next.d;

  let base = prev;
  if (!prev && opts.explicit) base = { i: next.i, s: stage, c: notes.length > 1 ? notes[notes.length - 2].id : 0, m: 0, b: 1 };
  else if (!prev && !isNew) { next.b = 1; return { next, text: null }; }

  const parts: string[] = [];
  const news = !!stage && stage !== base?.s && (!base?.s || RANK[stage] > RANK[base.s]);
  const doneByCarrier = base?.e === "entregue" && (stage === "enviado" || stage === "entregue");
  if (news && !doneByCarrier) parts.push(STAGE_TEXT[stage!]);
  const live = !isFinal(stage);
  if (opts.reading && live && opts.reading.stage !== base?.e && !(base?.b && !base.e && ["postado", "em_transito"].includes(opts.reading.stage))) {
    parts.push(TRACK_TEXT[opts.reading.stage] + (opts.reading.event ? `\nÚltimo movimento: ${opts.reading.event}` : ""));
  }
  if (track && track.key !== base?.t && (live || stage === "entregue")) parts.push(trackLines(track));
  for (const h of notes) {
    if (h.id <= (base?.c || 0) || !h.toCustomer || h.checkout) continue;
    const note = customerNote(h.text, track);
    if (note) parts.push(`Recado da loja: ${note}`);
  }
  if (!parts.length) return { next, text: null };
  const hi = opts.firstName ? `Olá, ${opts.firstName}! ` : "Olá! ";
  return { next, text: `${ORDER_NOTICE_MARK} ${order.increment_id}*\n\n${hi}${parts.join("\n\n")}` };
}

/** Resposta a "cadê meu pedido?". */
export function orderAnswer(order: any, track: Track | null, reading: Reading): string {
  const stage = stageOf(order);
  const day = String(order.created_at || "").slice(0, 10).split("-").reverse().join("/");
  const lines = [`${ORDER_NOTICE_MARK} ${order.increment_id}*${day ? ` (${day})` : ""}`, "", `Situação: ${stage ? STAGE_LABEL[stage] : "em processamento"}.`];
  if (!isFinal(stage)) {
    if (reading) lines.push(`Na transportadora: ${TRACK_LABEL[reading.stage]}.${reading.event ? `\nÚltimo movimento: ${reading.event}` : ""}`);
    if (track) lines.push(trackLines(track));
    else if (stage === "enviado") lines.push("O rastreio ainda não foi informado no pedido.");
  }
  lines.push("", "Se precisar de algo mais sobre ele, é só escrever *atendente* que eu chamo nossa equipe.");
  return lines.join("\n");
}

/** O cliente está perguntando por um pedido que JÁ fez (não por prazo ou frete de uma compra futura). */
/** "Qual o número do meu pedido?": não adianta pedir só o número de volta. */
export const asksOrderNumber = (text: string): boolean => /\bqual (?:e |eh )?(?:o )?numero (?:do|da) (?:meu |minha )?(?:pedido|compra)\b/.test(norm(text));
export const WHERE_NUMBER = "O número está no e-mail de confirmação da compra e na sua conta no site, em Meus pedidos. ";
export function asksAboutOrder(text: string): boolean {
  const t = norm(text);
  if (/\b(rastreio|rastreamento|rastrear)\b/.test(t)) return true;
  // "Pedido 100012345", só com o número.
  if (/\b(pedido|compra)\b.*\b\d{8,12}\b/.test(t) && t.split(/\s+/).length <= 9 && !/\b(cancel\w*|troc\w*|devol\w*|nota|nf|pag\w*|boleto|pix|link|endereco|repet\w*|igual|mesm[oa]|defeito|errad\w*|quebrad\w*|reembols\w*|estorn\w*)\b/.test(t)) return true;
  if (asksOrderNumber(text)) return true;
  // "Ainda não chegou", "meu pedido atrasou", "não recebi minha encomenda".
  if (t.split(/\s+/).length <= 14 && !/\b(?:quebrad\w*|errad\w*|defeito|faltando|cancel\w*|reembols\w*|estorn\w*|nota|nf|boleto|pix|link|e-?mail|orcamento|resposta|retorno|estoque|codigo|senha|foto|mensagem)\b/.test(t)
    && (/^(?:(?:oi|ola|bom dia|boa tarde|boa noite|mas|e|ate agora|ate hoje|o produto|a mercadoria|a furadeira)[\s,]+)*(?:ainda )?nao (?:chegou|entregaram|recebi)(?: (?:ainda|nada|ate agora|ate hoje|aqui|o (?:meu )?produto))*[\s.!?]*$/.test(t)
      || /\b(?:pedido|compra|encomenda|entrega|mercadoria)\b.{0,25}\b(?:atras(?:ou|o|ada|ado|ando)|nao (?:chegou|veio|foi entregue)|demorou|demorando)\b|\bnao (?:recebi|chegou|entregaram)\b.{0,15}\b(?:meu|minha) (?:pedido|compra|encomenda|entrega|mercadoria)\b/.test(t))) return true;
  const mine = /\b(meu|minha|o|do|da) (pedido|compra|encomenda|entrega|mercadoria)\b|\bpedido (n|numero|#)?\s*\d{5,}/.test(t);
  return mine && /\b(cade|onde|status|situacao|andamento|chegou|chega|chegar|enviad\w*|enviaram|despach\w*|saiu|postad\w*|atrasad\w*|demorand\w*|previsao|acompanhar|pago|aprovad\w*|confirmad\w*|entregue)\b/.test(t);
}
export const orderNumbers = (text: string): string[] => [...new Set((String(text || "").match(/(?<![\d@.])#?\d{5,12}(?![\d@])/g) || []).map((n) => n.replace("#", "")))].slice(0, 3);
