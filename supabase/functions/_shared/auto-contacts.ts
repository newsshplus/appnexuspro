// Contato feito por uma pessoa na conversa do WhatsApp ou no telefone do sistema entra sozinho no registro. Nada é enviado.
import { cleanPhone } from "./customer-keys.ts";
import { magentoPlatformOf } from "./magento-platform.ts";
import { CONTACT_ACTION } from "./recovery.ts";
import { codesOf, readTouch, type Touch } from "./touches.ts";

const DAY = 86_400_000, GAP = 3 * DAY;
export interface OpenCase { analysis: "carrinho" | "nao_pago"; email: string; phone: string; at: number; /** Depois da compra, conversar não é recuperar. */ until: number | null }
export interface Talk { phone: string; userId: string; at: number; how: "whatsapp" | "ligacao" }
/** DDD e 8 finais: o WhatsApp guarda muitos celulares sem o nono dígito. */
export const talkKey = (raw: unknown): string => { let d = String(raw ?? "").replace(/\D/g, "").replace(/^0+/, ""); if (d.length > 11 && d.startsWith("55")) d = d.slice(2); return d.length === 10 || d.length === 11 ? d.slice(0, 2) + d.slice(-8) : ""; };

/** Uma conversa de vários dias conta uma vez a cada 3 dias por pessoa, e não repete o que já foi marcado à mão. */
export function newContacts(cases: OpenCase[], talks: Talk[], had: Touch[]): { user_id: string; created_at: string; details: string }[] {
  const by = new Map<string, OpenCase[]>(), mails = new Map<string, Set<string>>();
  for (const c of cases) { const k = talkKey(c.phone); if (!k) continue; (by.get(k) ?? by.set(k, []).get(k)!).push(c); if (c.email) (mails.get(k) ?? mails.set(k, new Set()).get(k)!).add(c.email.trim().toLowerCase()); }
  const seen = new Map<string, number[]>(), slot = (user: string, analysis: string, code: string) => `${user}|${analysis}|${code}`;
  const mark = (user: string, analysis: string, codes: string[], at: number) => { for (const c of codes) { const k = slot(user, analysis, c); (seen.get(k) ?? seen.set(k, []).get(k)!).push(at); } };
  for (const t of had) if (t.at && t.how !== "repassado" && t.how !== "agendado") mark(t.userId || "", t.analysis, t.codes, t.at);
  const out: { user_id: string; created_at: string; details: string }[] = [];
  for (const t of [...talks].sort((a, b) => a.at - b.at)) {
    // Telefone de mais de um cliente é da loja ou de um intermediário.
    const k = talkKey(t.phone); if (!t.userId || !k || (mails.get(k)?.size ?? 0) > 1) continue;
    const c = (by.get(k) || []).filter((x) => x.at <= t.at && t.at - x.at <= 30 * DAY && (x.until === null || t.at < x.until)).sort((a, b) => b.at - a.at)[0]; if (!c) continue;
    const codes = codesOf({ email: c.email, phone: cleanPhone(c.phone) }); if (!codes.length) continue;
    if (codes.some((x) => (seen.get(slot(t.userId, c.analysis, x)) || []).some((at) => Math.abs(at - t.at) < GAP))) continue;
    mark(t.userId, c.analysis, codes, t.at);
    out.push({ user_id: t.userId, created_at: new Date(t.at).toISOString(), details: JSON.stringify({ c: codes[0], k: codes, a: c.analysis, s: "analise", h: t.how, p: 0, v: 0, auto: 1 }) });
  }
  return out;
}

async function pages(q: (a: number, b: number) => PromiseLike<{ data: any[] | null; error: any }>, max = 15): Promise<any[]> {
  const out: any[] = [];
  for (let i = 0; i < max; i++) { const { data, error } = await q(i * 1000, i * 1000 + 999); if (error) throw error; out.push(...(data || [])); if ((data || []).length < 1000) break; }
  return out;
}
export async function saveAutoContacts(sb: any, now = Date.now()): Promise<number> {
  const since = new Date(now - 30 * DAY).toISOString(), quiet = (what: string) => (e: any) => { console.error(`${what}:`, e?.message || e); return [] as any[]; };
  const [carts, orders, convs, calls, log] = await Promise.all([
    pages((a, b) => sb.from("abandoned_carts").select("id,customer_email,phone,updated_at,recovered_at").eq("source_type", "quote").not("phone", "is", null).gte("updated_at", since).order("id").range(a, b)),
    pages((a, b) => sb.from("magento_orders").select("id,customer_email,customer_phone,ship_phone,order_date,payment_method,shipping_method,source_platform").in("status", ["new", "pending", "pending_payment", "payment_review", "canceled", "cancelled"]).gte("order_date", since).order("id").range(a, b)),
    pages((a, b) => sb.from("whatsapp_conversations").select("id,contact_phone").gte("last_message_at", since).order("id").range(a, b)),
    pages((a, b) => sb.from("nexuspro_telephony_call_sessions").select("id,assigned_user_id,remote_party,started_at,answered_at,duration_seconds").eq("direction", "outbound").eq("status", "completed").gte("started_at", since).order("id").range(a, b)).catch(quiet("Chamadas não lidas")),
    pages((a, b) => sb.from("activity_logs").select("id,user_id,details,created_at").eq("action", CONTACT_ACTION).gte("created_at", new Date(now - 34 * DAY).toISOString()).order("id").range(a, b)),
  ]);
  const cases: OpenCase[] = [
    ...carts.map((c): OpenCase => ({ analysis: "carrinho", email: c.customer_email || "", phone: c.phone, at: Date.parse(c.updated_at), until: c.recovered_at ? Date.parse(c.recovered_at) : null })),
    ...orders.filter((o) => magentoPlatformOf(o) === "Site").map((o): OpenCase => ({ analysis: "nao_pago", email: o.customer_email || "", phone: cleanPhone(o.customer_phone) || o.ship_phone || "", at: Date.parse(o.order_date), until: null })),
  ];
  const wanted = new Set(cases.map((c) => talkKey(c.phone)).filter(Boolean)), phones = new Map(convs.filter((c) => wanted.has(talkKey(c.contact_phone))).map((c) => [String(c.id), String(c.contact_phone)])), ids = [...phones.keys()], talks: Talk[] = [];
  // Só mensagem escrita por uma pessoa: a do robô não tem autor.
  for (let i = 0; i < ids.length; i += 50) for (const m of await pages((a, b) => sb.from("whatsapp_messages").select("id,conversation_id,sent_by,created_at,status").in("conversation_id", ids.slice(i, i + 50)).eq("direction", "out").not("sent_by", "is", null).gte("created_at", since).order("id").range(a, b))) if (m.status !== "failed") talks.push({ phone: phones.get(String(m.conversation_id))!, userId: m.sent_by, at: Date.parse(m.created_at), how: "whatsapp" });
  // Sem a hora em que atenderam, a duração inclui o tempo chamando: só ligação mais longa conta.
  for (const c of calls) if (wanted.has(talkKey(c.remote_party)) && Number(c.duration_seconds) >= (c.answered_at ? 10 : 45)) talks.push({ phone: c.remote_party, userId: c.assigned_user_id, at: Date.parse(c.started_at), how: "ligacao" });
  const rows = newContacts(cases, talks, log.map(readTouch).filter((t): t is Touch => !!t));
  for (let i = 0; i < rows.length; i += 200) { const { error } = await sb.from("activity_logs").insert(rows.slice(i, i + 200).map((r) => ({ ...r, action: CONTACT_ACTION, page: "automatico" }))); if (error) throw error; }
  return rows.length;
}
