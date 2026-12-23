// Cliente oculto: conversa simulada dentro da caixa do WhatsApp. O número usa a faixa 90, que não é de celular no Brasil:
// só por ele o envio reconhece a simulação, e nada sai para um telefone de verdade.
export const isMystery = (phone: unknown) => /^55\d{2}90\d{7}$/.test(String(phone ?? "").replace(/\D/g, ""));
export const mysteryPhone = (rand = Math.random) => `55${["11", "19", "21", "31", "41", "47", "48", "51", "62"][Math.floor(rand() * 9)]}90${String(Math.floor(rand() * 1e7)).padStart(7, "0")}`;
const NAMES = ["Marcos", "Patrícia", "Renato", "Cláudia", "Eduardo", "Simone", "Fábio", "Juliana", "Rogério", "Vanessa", "Leandro", "Adriana"];
export const mysteryName = (rand = Math.random) => NAMES[Math.floor(rand() * NAMES.length)];

export interface MysteryMsg { me: boolean; text: string; at: string; by?: string | null }
export interface MysteryRow { id?: string; direction: string; content: string | null; media_type?: string | null; created_at: string; sent_by?: string | null }
/** Só entra o que uma pessoa escreveu: resposta automática não conta para o vendedor. */
export const toTalk = (rows: MysteryRow[]): MysteryMsg[] => rows.filter((r) => r.direction === "in" || r.sent_by).map((r) => ({ me: r.direction === "out", text: String(r.content || "").trim() || `[enviou ${({ image: "uma imagem", video: "um vídeo", audio: "um áudio", document: "um documento" } as Record<string, string>)[r.media_type || ""] || "um arquivo"}]`, at: r.created_at, by: r.sent_by ?? null }));
/** Minutos até a primeira resposta e a espera típica entre a mensagem do cliente e a resposta. */
export function mysteryTimes(talk: MysteryMsg[]): { first: number | null; typical: number | null } {
  const waits: number[] = []; let since = "";
  for (const m of talk) { if (!m.me) since ||= m.at; else if (since) { waits.push((Date.parse(m.at) - Date.parse(since)) / 60_000); since = ""; } }
  const s = [...waits].sort((a, b) => a - b); return { first: waits.length ? Math.round(waits[0] * 10) / 10 : null, typical: s.length ? Math.round(s[Math.floor(s.length / 2)] * 10) / 10 : null };
}
/** Depois de 14 mensagens o cliente para: a conversa já dá para avaliar. */
export const MAX_CUSTOMER = 14;
export const customerTurn = (talk: MysteryMsg[]) => { const n = talk.filter((m) => !m.me).length; return !talk.length || !talk[talk.length - 1].me || n >= MAX_CUSTOMER ? "stop" : n >= MAX_CUSTOMER - 2 ? "close" : "go"; };
/** Resposta da IA que entregaria o teste não é enviada. */
export const cleanReply = (raw: string) => { const t = raw.replace(/^\s*(cliente)\s*:\s*/i, "").replace(/^["“]|["”]$/g, "").trim().slice(0, 600); return /\bIA\b/.test(t) || /intelig[eê]ncia artificial|simula[cç][aã]o|treino|cliente oculto|modelo de linguagem|assistente virtual/i.test(t) ? "" : t; };
