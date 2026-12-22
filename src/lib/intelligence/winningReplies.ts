/** O que as conversas que viraram venda têm de diferente. Olha só o que foi dito ANTES da proposta, para comparar pagas e não pagas em pé de igualdade. */
export interface ReplyMsg { direction: "in" | "out"; content: string | null; created_at: string; media_type?: string | null }
export interface ReplyConversation { id: string; paid: boolean; customer: string | null; messages: ReplyMsg[] }
export interface OrderLite { whatsapp_conversation_id: string | null; status: string; created_at: string; customer_name: string | null }

export interface TraitResult { key: string; label: string; withN: number; withRate: number; withoutN: number; withoutRate: number; diff: number; signal: boolean }
export interface PhraseResult { text: string; uses: number; rate: number }

const norm = (s: string) => s.toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "");
const RX: [string, string, RegExp][] = [
  ["prazo", "Falou de prazo ou entrega", /\b(prazo|entrega|entregamos|chega em|dias uteis|envio|frete)\b/],
  ["pagamento", "Explicou formas de pagamento", /\b(pix|parcel\w*|boleto|cartao|sem juros|a vista)\b/],
  ["desconto", "Ofereceu desconto", /\b(desconto|cupom|condicao especial|promocao)\b/],
  ["garantia", "Falou de garantia ou nota fiscal", /\b(garantia|nota fiscal|original|procedencia)\b/],
  ["estoque", "Confirmou estoque", /\b(em estoque|pronta entrega|disponivel|temos sim)\b/],
];

/** Uma conversa por linha: paga se algum pedido foi pago. Proposta aberta há menos de 7 dias ainda pode fechar e fica de fora. */
export function pickConversations(orders: OrderLite[], now = new Date()) {
  const m = new Map<string, { id: string; paid: boolean; open: boolean; at: string; customer: string | null }>();
  for (const o of orders) {
    const id = o.whatsapp_conversation_id;
    if (!id) continue;
    const c = m.get(id) || { id, paid: false, open: false, at: o.created_at, customer: o.customer_name };
    if (o.status === "paid") c.paid = true;
    else if (now.getTime() - Date.parse(o.created_at) < 7 * 86400000) c.open = true;
    if (o.created_at < c.at) c.at = o.created_at;
    m.set(id, c);
  }
  return [...m.values()].filter((c) => c.paid || !c.open);
}

function traitsOf(c: ReplyConversation): Record<string, boolean> | null {
  const msgs = [...c.messages].sort((a, b) => a.created_at.localeCompare(b.created_at));
  const out = msgs.filter((m) => m.direction === "out");
  if (!out.length) return null;
  const text = norm(out.map((m) => m.content || "").join("\n"));
  const first = norm(String(c.customer || "").trim().split(/\s+/)[0] || "");
  const firstIn = msgs.find((m) => m.direction === "in");
  const reply = firstIn && out.find((m) => m.created_at > firstIn.created_at);
  const r: Record<string, boolean> = {
    rapida: !!(firstIn && reply && Date.parse(reply.created_at) - Date.parse(firstIn.created_at) <= 5 * 60000),
    nome: first.length >= 3 && text.split(/[^a-z0-9]+/).includes(first),
    pergunta: out.some((m) => (m.content || "").replace(/https?:\/\/\S+/g, "").includes("?")),
    midia: out.some((m) => !!m.media_type && m.media_type !== "text"),
  };
  for (const [k, , rx] of RX) r[k] = rx.test(text);
  return r;
}

const LABELS: Record<string, string> = {
  rapida: "Respondeu a 1ª mensagem em até 5 min", nome: "Chamou o cliente pelo nome", pergunta: "Fez pergunta ao cliente", midia: "Mandou foto, vídeo, áudio ou arquivo",
  ...Object.fromEntries(RX.map(([k, l]) => [k, l])),
};

export function winningTraits(convs: ReplyConversation[]): TraitResult[] {
  const rows = convs.map((c) => ({ paid: c.paid, t: traitsOf(c) })).filter((r): r is { paid: boolean; t: Record<string, boolean> } => !!r.t);
  return Object.keys(LABELS).map((key) => {
    const w = rows.filter((r) => r.t[key]), o = rows.filter((r) => !r.t[key]);
    const p1 = w.length ? w.filter((r) => r.paid).length / w.length : 0, p2 = o.length ? o.filter((r) => r.paid).length / o.length : 0;
    const p = rows.length ? rows.filter((r) => r.paid).length / rows.length : 0;
    const se = w.length && o.length ? Math.sqrt(p * (1 - p) * (1 / w.length + 1 / o.length)) : 0;
    // Só chama de sinal com 10+ conversas de cada lado e diferença que dificilmente é acaso (95%).
    const signal = w.length >= 10 && o.length >= 10 && se > 0 && Math.abs(p1 - p2) / se >= 1.96;
    return { key, label: LABELS[key], withN: w.length, withRate: p1 * 100, withoutN: o.length, withoutRate: p2 * 100, diff: (p1 - p2) * 100, signal };
  }).sort((a, b) => Number(b.signal) - Number(a.signal) || b.diff - a.diff);
}

/** Mensagens que o time repete em 5 conversas ou mais, com a taxa de venda. Links, códigos e telefones ficam de fora. */
export function winningPhrases(convs: ReplyConversation[], min = 5, limit = 12): PhraseResult[] {
  const m = new Map<string, { text: string; ids: Set<string>; paid: number }>();
  for (const c of convs) for (const x of c.messages) {
    const text = (x.content || "").trim();
    if (x.direction !== "out" || text.length < 15 || text.length > 400 || /https?:\/\/|www\.|\d{4,}/.test(text)) continue;
    const first = norm(String(c.customer || "").trim().split(/\s+/)[0] || "");
    const key = norm(text).split(/[^a-z0-9]+/).filter((w) => w && !(first.length >= 3 && w === first)).join(" ");
    if (key.length < 12) continue;
    const shown = first.length >= 3 ? text.split(/(\s+)/).map((w) => (norm(w).replace(/[^a-z0-9]/g, "") === first ? "" : w)).join("").replace(/\s+([,.!?])/g, "$1").replace(/ {2,}/g, " ").trim() : text;
    const p = m.get(key) || { text: shown, ids: new Set<string>(), paid: 0 };
    if (!p.ids.has(c.id)) { p.ids.add(c.id); if (c.paid) p.paid++; }
    m.set(key, p);
  }
  return [...m.values()].filter((p) => p.ids.size >= min).map((p) => ({ text: p.text, uses: p.ids.size, rate: (p.paid / p.ids.size) * 100 }))
    .sort((a, b) => b.rate - a.rate || b.uses - a.uses).slice(0, limit);
}
