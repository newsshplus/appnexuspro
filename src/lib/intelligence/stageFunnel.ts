import { conversationResponses, median, type Msg } from "./responseTimes";
import { phoneKey } from "./messages";

/** Funil por etapa do MESMO cliente: conversa oficial e número direto com o mesmo telefone contam uma vez só. */
export interface FunnelConv { id: string; contact_phone: string | null; contact_name: string | null }
export interface FunnelOrder { id: string; whatsapp_conversation_id: string | null; customer_phone: string | null; customer_name?: string | null; created_at: string; status: string; total_value: number | null; seller_id: string | null }
export interface Journey { key: string; name: string; phone: string; firstAt: string; stage: number; repliedBy: string | null; sellerIds: string[]; value: number; toReply: number | null; toProposal: number | null; lastAt: string }
export interface Stage { label: string; n: number; stopped: Journey[]; rate: number | null }

export const STAGE_LABELS = ["Chamou no WhatsApp", "Foi respondido", "Continuou a conversa", "Recebeu proposta", "Pagou"];
const DEAD = /cancel|draft/;

export function buildJourneys(msgs: Msg[], convs: FunnelConv[], orders: FunnelOrder[]): Journey[] {
  const conv = new Map(convs.map((c) => [c.id, c]));
  const keyOf = (id: string) => { const k = phoneKey(conv.get(id)?.contact_phone); return k.length === 8 ? k : id; };
  const merged = msgs.map((m) => ({ ...m, conversation_id: keyOf(m.conversation_id) }));
  const byKey = new Map<string, Msg[]>();
  for (const m of merged) { const l = byKey.get(m.conversation_id); if (l) l.push(m); else byKey.set(m.conversation_id, [m]); }
  const contact = new Map<string, FunnelConv>();
  for (const c of convs) if (!contact.has(keyOf(c.id))) contact.set(keyOf(c.id), c);
  const byOrder = new Map<string, FunnelOrder[]>();
  for (const o of orders) {
    if (DEAD.test(o.status)) continue;
    const linked = o.whatsapp_conversation_id ? keyOf(o.whatsapp_conversation_id) : "";
    const k = byKey.has(linked) ? linked : phoneKey(o.customer_phone);
    const l = byOrder.get(k); if (l) l.push(o); else byOrder.set(k, [o]);
  }
  return conversationResponses(merged).map((r) => {
    const list = byKey.get(r.conversationId)!; // já ordenada por conversationResponses
    // Só proposta feita depois do contato: venda antiga não conta como resultado desta conversa.
    const os = (byOrder.get(r.conversationId) || []).filter((o) => o.created_at >= r.firstInboundAt).sort((a, b) => a.created_at.localeCompare(b.created_at));
    const paid = os.filter((o) => o.status === "paid");
    const wentOn = !!r.firstReplyAt && list.some((m) => m.direction === "in" && m.created_at > r.firstReplyAt!);
    const c = contact.get(r.conversationId);
    return {
      key: r.conversationId, name: c?.contact_name || c?.contact_phone || "Cliente", phone: c?.contact_phone || "", firstAt: r.firstInboundAt, lastAt: list[list.length - 1].created_at,
      stage: paid.length ? 4 : os.length ? 3 : wentOn ? 2 : r.firstReplyAt ? 1 : 0,
      repliedBy: r.repliedBy, sellerIds: [...new Set(os.map((o) => o.seller_id).filter(Boolean) as string[])],
      // Cliente com duas propostas abertas da mesma compra: vale a mais recente.
      value: paid.length ? paid.reduce((a, o) => a + Number(o.total_value || 0), 0) : Number(os[os.length - 1]?.total_value || 0),
      toReply: r.responseMinutes, toProposal: os.length ? (Date.parse(os[0].created_at) - Date.parse(r.firstInboundAt)) / 60000 : null,
    };
  });
}

/** Quem está numa etapa passou por todas as anteriores. "stopped" = quem parou ali. */
export function stageFunnel(js: Journey[]): { stages: Stage[]; worst: number | null; medianReply: number | null; medianProposal: number | null } {
  const stages: Stage[] = STAGE_LABELS.map((label, i) => {
    const n = js.filter((j) => j.stage >= i).length, prev = i ? js.filter((j) => j.stage >= i - 1).length : 0;
    return { label, n, rate: i && prev ? (n / prev) * 100 : null, stopped: js.filter((j) => j.stage === i).sort((a, b) => b.value - a.value || b.lastAt.localeCompare(a.lastAt)) };
  });
  // Etapa que mais perde clientes; com menos de 10 entrando não dá para afirmar nada.
  let worst: number | null = null;
  for (let i = 1; i < stages.length; i++) if (stages[i - 1].n >= 10 && stages[i - 1].n > stages[i].n && (worst == null || stages[i - 1].n - stages[i].n > stages[worst - 1].n - stages[worst].n)) worst = i;
  const nums = (f: (j: Journey) => number | null) => js.map(f).filter((x): x is number => x != null);
  return { stages, worst, medianReply: median(nums((j) => j.toReply)), medianProposal: median(nums((j) => j.toProposal)) };
}
