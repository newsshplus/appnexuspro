import { abVariant } from "../../../supabase/functions/_shared/broadcast-ab";
import { phoneKey } from "./messages";

export interface BrRecipient { phone: string; sent_at: string }
export interface BrReply { phone: string; at: string; content: string | null }
export interface BrOrder { customer_phone: string | null; created_at: string; status: string; total_value: number | null }
export interface VariantResult { sent: number; replied: number; optOut: number; buyers: number; value: number; rate: number }
const OUT = /^\s*(sair|parar|stop|cancelar|remover|n[aã]o quero( mais)?)\s*[.!]?\s*$/i;
const DAY = 86400000;

/** Resposta em até 3 dias e proposta paga criada em até 15 dias depois do envio. Pedido de saída não conta como resposta. */
export function broadcastResult(recipients: BrRecipient[], replies: BrReply[], orders: BrOrder[], ab: boolean) {
  const group = <T,>(xs: T[], key: (x: T) => string) => { const m = new Map<string, T[]>(); for (const x of xs) { const k = key(x); const l = m.get(k); if (l) l.push(x); else m.set(k, [x]); } return m; };
  const rep = group(replies, (r) => phoneKey(r.phone)), ord = group(orders.filter((o) => o.status === "paid"), (o) => phoneKey(o.customer_phone));
  const calc = (rs: BrRecipient[]): VariantResult => {
    const v = { sent: rs.length, replied: 0, optOut: 0, buyers: 0, value: 0, rate: 0 };
    for (const r of rs) {
      const k = phoneKey(r.phone), t = Date.parse(r.sent_at), within = (at: string, d: number) => { const x = Date.parse(at); return x >= t && x <= t + d * DAY; };
      const got = (rep.get(k) || []).filter((x) => within(x.at, 3));
      if (got.some((x) => OUT.test(x.content || ""))) v.optOut++; else if (got.length) v.replied++;
      const os = (ord.get(k) || []).filter((o) => within(o.created_at, 15));
      if (os.length) { v.buyers++; v.value += os.reduce((a, o) => a + Number(o.total_value || 0), 0); }
    }
    v.rate = v.sent ? (v.replied / v.sent) * 100 : 0;
    return v;
  };
  const total = calc(recipients);
  if (!ab) return { total, a: null, b: null, winner: null as "A" | "B" | null };
  const a = calc(recipients.filter((r) => abVariant(r.phone) === "A")), b = calc(recipients.filter((r) => abVariant(r.phone) === "B"));
  // Só declara vencedora com 30+ envios de cada lado e diferença que dificilmente é acaso (95%).
  const p = total.rate / 100, se = a.sent && b.sent ? Math.sqrt(p * (1 - p) * (1 / a.sent + 1 / b.sent)) : 0, z = se ? (a.rate - b.rate) / 100 / se : 0;
  return { total, a, b, winner: a.sent >= 30 && b.sent >= 30 && Math.abs(z) >= 1.96 ? (z > 0 ? "A" as const : "B" as const) : null };
}
