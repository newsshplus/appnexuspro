export interface Msg { conversation_id: string; direction: "in" | "out"; created_at: string; sent_by: string | null }

export interface ConversationResponse {
  conversationId: string;
  firstInboundAt: string;
  firstReplyAt: string | null;
  responseMinutes: number | null;   // da 1ª mensagem do cliente até a 1ª resposta nossa
  repliedBy: string | null;
  unansweredMinutes: number | null; // cliente falou por último e ninguém respondeu
}

/**
 * Para cada conversa: tempo até a primeira resposta e se há mensagem do cliente sem resposta.
 * Considera apenas conversas iniciadas pelo cliente dentro do período (a 1ª mensagem do período é "in").
 */
export function conversationResponses(msgs: Msg[], now = new Date()): ConversationResponse[] {
  const byConv = new Map<string, Msg[]>();
  for (const m of msgs) {
    const list = byConv.get(m.conversation_id) || [];
    list.push(m); byConv.set(m.conversation_id, list);
  }
  const out: ConversationResponse[] = [];
  for (const [conversationId, list] of byConv) {
    list.sort((a, b) => a.created_at.localeCompare(b.created_at));
    const firstIn = list.find((m) => m.direction === "in");
    if (!firstIn) continue;
    const reply = list.find((m) => m.direction === "out" && m.created_at > firstIn.created_at);
    const last = list[list.length - 1];
    out.push({
      conversationId,
      firstInboundAt: firstIn.created_at,
      firstReplyAt: reply?.created_at ?? null,
      responseMinutes: reply ? (new Date(reply.created_at).getTime() - new Date(firstIn.created_at).getTime()) / 60000 : null,
      repliedBy: reply?.sent_by ?? null,
      unansweredMinutes: last.direction === "in" ? (now.getTime() - new Date(last.created_at).getTime()) / 60000 : null,
    });
  }
  return out;
}

export const median = (xs: number[]) => {
  if (!xs.length) return null;
  const s = [...xs].sort((a, b) => a - b);
  const m = Math.floor(s.length / 2);
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
};

export function fmtMinutes(min: number | null): string {
  if (min == null) return "—";
  if (min < 1) return "<1 min";
  if (min < 60) return `${Math.round(min)} min`;
  if (min < 1440) return `${(min / 60).toFixed(1)} h`;
  return `${(min / 1440).toFixed(1)} d`;
}
