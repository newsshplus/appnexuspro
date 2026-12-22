// Regras puras: parar mensagens, desistência, agradecimento, retorno marcado e pedido de nota fiscal.
const plain = (t: unknown) => String(t ?? "").toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "");
const bare = (t: unknown) => plain(t).replace(/[^a-z0-9\s?]/g, " ").replace(/\s+/g, " ").trim();

/* ---------- Parar mensagens ---------- */
const STOP_WORD = /^(?:sair|parar?|stop|remover|descadastrar|descadastro)$/;
const STOP_PHRASE = /\b(?:nao (?:me )?(?:mand(?:e|em|a|ar)|envi(?:e|em|a|ar))|para(?:r|m)? de (?:me )?(?:mandar|enviar)|pare(?:m)? de (?:me )?(?:mandar|enviar))\b.{0,12}\b(?:mais )?(?:mensage(?:m|ns)|msgs?|nada|propagandas?|promoc\w*)\b|\b(?:tira|tire|remov\w*|exclu\w*|apag\w*)\b.{0,15}\b(?:meu|o|esse) (?:numero|contato|telefone)\b|\bnao quero (?:mais )?receber(?: (?:mais )?(?:mensage\w*|msgs?|avisos?|nada|propagandas?|ofertas?|promoc\w*|isso|contato)\b| mais$|$)/;
/** "Quero parar de receber mensagens", "me tira da lista", "não me mandem mais nada". */
const STOP_MORE = /^(?:(?:oi|ola|por favor|eu|quero|queria|gostaria de|como faco (?:para|pra)|favor|pode|podem|ja|voces)\s)*(?:(?:parar|parem|para|pare|deixar) de (?:receber|me enviar|me mandar|enviar|mandar)\b.{0,25}\b(?:mensage\w*|msgs?|avisos?|propagandas?|ofertas?|promoc\w+|isso|nada)|(?:me )?(?:tira|tire|tirem|remove|remova|removam|retira|retire|retirem|exclui|excluam|exclua|sair|descadastr\w+|cancelar)(?: (?:o )?(?:meu )?(?:numero|contato|cadastro|inscricao))? (?:d[ae]ss?[ae]|dest[ae]|d[ae]) (?:lista|grupo|transmissao|mensagens|avisos|propagandas?)|nao (?:quero|desejo|gostaria de) (?:mais )?receber (?:mais )?(?:mensage\w*|msgs?|avisos?|propagandas?|ofertas?|promoc\w+|nada)|nao me (?:mand|envi)(?:a|e|em|ar) mais (?:nada|mensage\w*|msgs?|avisos?|propagandas?|ofertas?|promoc\w+))(?: (?:de voces|dessa loja|da loja|por favor|obrigad[oa]|aqui|por aqui|no whatsapp|mais))*$/;
export const wantsOut = (text: string): boolean => { const t = bare(text).replace(/\?/g, "").trim(); return STOP_WORD.test(t) || STOP_PHRASE.test(t) || STOP_MORE.test(t); };
export const wantsBack = (text: string): boolean => /\bvolt(?:ar|o|e|em)\b.{0,12}\b(?:a )?(?:receber|mandar|enviar)\b/.test(bare(text));
/** Desistiu desta compra: o robô não cobra retorno, mas o cliente continua podendo receber avisos. */
export const gaveUp = (text: unknown): boolean => /\b(?:(?:ja )?compr(?:ei|amos) (?:em|de|com|na|no) outr[oa]s?|nao tenho (?:mais )?interesse|perdi o interesse|nao quero mais|desisti(?:mos)?|deixa (?:pra|para) la|fica (?:pra|para) (?:a )?proxima|nao vou (?:mais )?(?:querer|levar|comprar))\b/.test(bare(text));

/* ---------- Agradecimento e figurinha ---------- */
/** "Obrigado", "valeu", "👍": a conversa terminou. Com "sim", número ou pergunta junto, continua com a IA. */
export function isCourtesy(text: string, lastReply: string): boolean {
  const raw = String(text || "").trim(), t = bare(raw);
  if (!raw || t.length > 60 || /\?|\d/.test(t)) return false;
  if (!t) return !/\?/.test(lastReply) && /^(?:\p{Extended_Pictographic}|\p{Emoji_Modifier}|\uFE0F|\u200D|[\s.!])+$/u.test(raw);
  if (/\b(?:mas|so|sim|pode|quero|manda|queria|tem|qual|quanto|nao)\b/.test(t) && !/^nao (?:muito )?obrigad[oa]$/.test(t)) return false;
  const thanks = /^(?:(?:ok|okay|certo|beleza|blz|show|perfeito|otimo|entendi|ta bom|tudo bem|muito|nao|por enquanto|e so isso|era so isso|so isso|fico no aguardo|aguardo|bom dia|boa tarde|boa noite|gratidao|abracos?|tchau|ate mais|ate logo|valeu|vlw|obrigad[oa]|obg|brigad[oa]|agradeco|pela atencao|pela ajuda|por tudo|viu|amigo|amiga)\s*)+$/;
  const closes = /\b(?:valeu|vlw|obrigad[oa]|obg|brigad[oa]|agradeco|gratidao|tchau|ate mais|ate logo)\b/.test(t);
  return thanks.test(t) && (closes || (!/\?/.test(lastReply) && !/^(?:bom dia|boa tarde|boa noite|tudo bem)/.test(t)));
}
export const BYE = "Por nada! 😊 Qualquer coisa, é só me chamar por aqui.";
export const isSticker = (m: { media_type?: string | null; content?: string | null }): boolean => m.media_type === "sticker" || /^\[sticker\]$/i.test(String(m.content || "").trim());
export const isUnreadable = (m: { media_type?: string | null; content?: string | null }): boolean => m.media_type === "video" || /^\[(?:v[ií]deo|localiza[cç][aã]o|contat?c?to|m[ií]dia|mensagem)\]$/i.test(String(m.content || "").trim());

/* ---------- Retorno marcado ---------- */
const DAY = 86400_000, BR = 3 * 3600_000;
const WEEK = ["domingo", "segunda", "terca", "quarta", "quinta", "sexta", "sabado"];
const ASK = /\b(?:me (?:chama|chame|chamar|lembra|lembre|lembrar|procura|procure|procurar|manda (?:uma )?(?:mensagem|msg)|retorna|retorne|retornar)|(?:pode|podes|podem) me (?:chamar|lembrar|procurar|retornar)|entr[ae]r? em contato (?:comigo|novamente|de novo)|fal[ae]r? comigo|volt[ae]r? a falar)\b/;
/** "Me chama amanhã às 10h", "me lembra dia 5". Devolve o instante, sempre entre 8h e 19h30 de Brasília. Ligação e vendedor ficam com uma pessoa. */
export function callbackAt(text: string, now = Date.now()): { at: number; label: string } | null {
  const t = plain(text).replace(/\s+/g, " ");
  if (!ASK.test(t) || /\b(?:lig(?:a|ue|ar|acao)|telefon\w*|atendente|vendedora?|consultora?|estoque|chegar|baixar)\b/.test(t)) return null;
  const local = new Date(now - BR), today = Date.UTC(local.getUTCFullYear(), local.getUTCMonth(), local.getUTCDate());
  const count = (s: string) => ({ um: 1, uma: 1, dois: 2, duas: 2, tres: 3, quatro: 4, cinco: 5, seis: 6, sete: 7, quinze: 15 } as Record<string, number>)[s] ?? Number(s);
  let day: number | null = null, minute: number | null = null, m: RegExpMatchArray | null;
  if ((m = t.match(/\b(?:daqui a|daqui|em|depois de)\s+(\d{1,2}|uma?|dois|duas|tres|quatro|cinco|seis|sete|quinze)\s+(minutos?|min|horas?|dias?|semanas?|mes(?:es)?)\b/))) {
    const n = count(m[1]);
    if (/^(?:min|hora)/.test(m[2])) { const ms = now - BR + n * (m[2].startsWith("h") ? 3600_000 : 60_000), d = new Date(ms); day = Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate()); minute = d.getUTCHours() * 60 + d.getUTCMinutes(); }
    else day = today + n * (m[2].startsWith("d") ? 1 : m[2].startsWith("s") ? 7 : 30) * DAY;
  } else if (/\bdepois de amanha\b/.test(t)) day = today + 2 * DAY;
  else if (/\bamanha\b/.test(t)) day = today + DAY;
  else if (/\b(?:hoje|mais tarde|depois do almoco)\b/.test(t)) day = today;
  else if ((m = t.match(/\bdia (\d{1,2})(?:\s*(?:\/|de)\s*(\d{1,2}|janeiro|fevereiro|marco|abril|maio|junho|julho|agosto|setembro|outubro|novembro|dezembro))?\b/))) {
    const d = Number(m[1]), names = ["janeiro", "fevereiro", "marco", "abril", "maio", "junho", "julho", "agosto", "setembro", "outubro", "novembro", "dezembro"];
    const month = m[2] ? (names.indexOf(m[2]) >= 0 ? names.indexOf(m[2]) : Number(m[2]) - 1) : null;
    for (let i = 0; i < 13 && day === null; i++) { const c = Date.UTC(local.getUTCFullYear(), local.getUTCMonth() + i, d), x = new Date(c); if (x.getUTCDate() === d && c >= today && (month === null || x.getUTCMonth() === month)) day = c; }
  } else if ((m = t.match(/\b(domingo|segunda|terca|quarta|quinta|sexta|sabado)\b/))) day = today + (((WEEK.indexOf(m[1]) - local.getUTCDay() + 6) % 7) + 1) * DAY;
  else if (/\b(?:semana que vem|proxima semana)\b/.test(t)) day = today + (((1 - local.getUTCDay() + 6) % 7) + 1) * DAY;
  else if (/\b(?:mes que vem|proximo mes)\b/.test(t)) day = Date.UTC(local.getUTCFullYear(), local.getUTCMonth() + 1, 1);
  if (day === null) return null;
  if (minute === null) {
    const h = t.match(/\b(?:as|a partir das|la pelas|umas)\s+(\d{1,2})(?:\s*(?:h|:|horas?)\s*(\d{2})?)?\b/) || t.match(/\b(\d{1,2})\s*(?:h(?:oras?)?|:)\s*(\d{2})?\b/);
    if (h && Number(h[1]) < 24) { let hour = Number(h[1]); if (hour < 12 && (hour < 7 || /\b(?:da|de|a) (?:tarde|noite)\b/.test(t))) hour += 12; minute = hour * 60 + Number(h[2] || 0); }
    else if (/\b(?:noite|fim do dia|final do dia)\b/.test(t)) minute = 18 * 60;
    else if (/\b(?:tarde|depois do almoco)\b/.test(t)) minute = 14 * 60;
    else minute = 9 * 60;
    if (day === today && !h && now > day + BR + minute * 60_000 - 1800_000) minute = local.getUTCHours() * 60 + local.getUTCMinutes() + 180;
  }
  minute = Math.min(19 * 60 + 30, Math.max(8 * 60, minute));
  const at = day + BR + minute * 60_000;
  if (at < now + 5 * 60_000 || at > now + 92 * DAY) return null;
  const d = new Date(day), dd = `${String(d.getUTCDate()).padStart(2, "0")}/${String(d.getUTCMonth() + 1).padStart(2, "0")}`;
  const name = day === today ? "hoje" : day === today + DAY ? `amanhã, ${dd}` : `${["domingo", "segunda-feira", "terça-feira", "quarta-feira", "quinta-feira", "sexta-feira", "sábado"][d.getUTCDay()]}, ${dd}`;
  return { at, label: `${name}, por volta das ${Math.floor(minute / 60)}h${minute % 60 ? String(minute % 60).padStart(2, "0") : ""}` };
}

/* ---------- Nota fiscal ---------- */
/** Quer a nota de uma compra feita. "Vocês emitem nota?" é dúvida de quem ainda vai comprar. */
export function asksInvoice(text: string): boolean {
  const t = bare(text);
  if (/\b(?:emite\w*|emitir|vem com|vai com|com nota|sem nota|tem nota|dao nota|cnpj|errad\w*|corrig\w*|troca\w*)\b/.test(t)) return false;
  return /\b(?:manda|mande|mandar|envia|envie|enviar|cade|segunda via|2 via|preciso d[ae]|quero a|gostaria da|consigo a|nao recebi|nao veio|chave d[ae]|baixar|acessar|onde (?:esta|encontro|pego|vejo))\b.{0,30}\b(?:nota(?: fiscal)?|nf ?e?|danfe|xml)\b/.test(t);
}
export const invoiceNumber = (key: string): string => /^\d{44}$/.test(key) ? String(Number(key.slice(25, 34))) : "";
export function invoiceText(order: string, key: string): string {
  return `🧾 *Nota fiscal do pedido ${order}*\n\nNúmero: ${invoiceNumber(key)}\nChave de acesso:\n${key}\n\nPara ver a nota, abra www.nfe.fazenda.gov.br, escolha "Consultar NF-e" e cole a chave.\n\nSe precisar do arquivo em PDF ou XML, escreva *atendente* que a equipe envia.`;
}

/* ---------- Cliente que já comprou ---------- */
/** Resumo para a IA, sem valores nem dados de cadastro. */
export function knownCustomer(rows: { numero_pedido?: unknown; data_pedido?: unknown; descricao?: unknown }[]): string {
  if (!rows.length) return "";
  const orders = new Set(rows.map((r) => String(r.numero_pedido))), last = [...rows].sort((a, b) => String(b.data_pedido).localeCompare(String(a.data_pedido)));
  const names = [...new Set(last.map((r) => String(r.descricao || "").trim()).filter(Boolean))].slice(0, 4);
  const [y, mo] = String(last[0].data_pedido || "").slice(0, 7).split("-");
  return `CLIENTE JÁ COMPROU NA LOJA por este telefone: ${orders.size} pedido(s)${y && mo ? `, o último em ${mo}/${y}` : ""}.${names.length ? ` Comprou: ${names.join("; ")}.` : ""} Trata como cliente conhecido: na primeira resposta, agradece por voltar em poucas palavras. Usa as compras só quando ajudarem na recomendação (acessório, reposição, compatibilidade); não recites a lista e não digas que ele é novo.`;
}
