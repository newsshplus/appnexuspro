// Contato feito por uma pessoa na conversa do WhatsApp ou no telefone do sistema entra sozinho no registro. Nada é enviado.
import { cleanPhone } from "./customer-keys.ts";
import { magentoPlatformOf } from "./magento-platform.ts";
import { CONTACT_ACTION, MARKETPLACE, buyersOf, dayOf, momentOf, type Buyer, type Purchase } from "./recovery.ts";
import { codesOf, readTouch, type Touch } from "./touches.ts";

const DAY = 86_400_000, GAP = 3 * DAY, QUIET = 6 * 3600_000;
export interface OpenCase { analysis: "carrinho" | "nao_pago" | "orcamento"; email: string; phone: string; at: number; /** Depois da compra, conversar não é recuperar. */ until: number | null }
export interface Talk { phone: string; userId: string; at: number; how: "whatsapp" | "ligacao"; /** A pessoa puxou a conversa, depois de 6 horas sem mensagens. */ started?: boolean }
/** DDD e 8 finais: o WhatsApp guarda muitos celulares sem o nono dígito. */
export const talkKey = (raw: unknown): string => { let d = String(raw ?? "").replace(/\D/g, "").replace(/^0+/, ""); if (d.length > 11 && d.startsWith("55")) d = d.slice(2); return d.length === 10 || d.length === 11 ? d.slice(0, 2) + d.slice(-8) : ""; };

/** Cliente na hora de recomprar no dia da conversa: a mesma regra da lista de Recuperação. */
export function dueOn(b: Buyer, at: number): "ritmo" | "segunda" | null {
  const day = dayOf(new Date(at).toISOString()), x = momentOf(b, day); if (!x || MARKETPLACE.test(b.email)) return null;
  if (x.ratio !== null) return x.ratio >= 1 ? "ritmo" : null; return x.since >= 30 && x.since <= 180 ? "segunda" : null;
}

/** Uma conversa de vários dias conta uma vez a cada 3 dias por pessoa, e não repete o que já foi marcado à mão. */
export function newContacts(cases: OpenCase[], talks: Talk[], had: Touch[], buyers: Buyer[] = []): { user_id: string; created_at: string; details: string }[] {
  const by = new Map<string, OpenCase[]>(), mails = new Map<string, Set<string>>();
  for (const c of cases) { const k = talkKey(c.phone); if (!k) continue; (by.get(k) ?? by.set(k, []).get(k)!).push(c); if (c.email && c.analysis !== "orcamento") (mails.get(k) ?? mails.set(k, new Set()).get(k)!).add(c.email.trim().toLowerCase()); }
  const clients = new Map<string, Buyer[]>(); for (const b of buyers) { const k = talkKey(b.phone); if (k) (clients.get(k) ?? clients.set(k, []).get(k)!).push(b); }
  const seen = new Map<string, number[]>(), slot = (user: string, analysis: string, code: string) => `${user}|${analysis}|${code}`;
  const mark = (user: string, analysis: string, codes: string[], at: number) => { for (const c of codes) for (const a of [analysis, "*"]) { const k = slot(user, a, c); (seen.get(k) ?? seen.set(k, []).get(k)!).push(at); } };
  for (const t of had) if (t.at && t.how !== "repassado" && t.how !== "agendado") mark(t.userId || "", t.analysis, t.codes, t.at);
  const out: { user_id: string; created_at: string; details: string }[] = [];
  for (const t of [...talks].sort((a, b) => a.at - b.at)) {
    // Telefone de mais de um cliente é da loja ou de um intermediário.
    const k = talkKey(t.phone); if (!t.userId || !k || (mails.get(k)?.size ?? 0) > 1) continue;
    const c = (by.get(k) || []).filter((x) => x.at <= t.at && (x.analysis !== "orcamento" || t.started) && t.at - x.at <= 30 * DAY && (x.until === null || t.at < x.until)).sort((a, b) => b.at - a.at)[0], own = clients.get(k), b = !c && t.started && own?.length === 1 ? own[0] : null, due = b && dueOn(b, t.at), analysis = c?.analysis || due; if (!analysis) continue;
    const codes = c ? codesOf({ email: c.email, phone: cleanPhone(c.phone) }) : codesOf({ key: b!.key, email: b!.email, phone: b!.phone }); if (!codes.length) continue;
    if (codes.some((x) => (seen.get(slot(t.userId, analysis === "carrinho" || analysis === "nao_pago" ? analysis : "*", x)) || []).some((at) => Math.abs(at - t.at) < GAP))) continue;
    mark(t.userId, analysis, codes, t.at);
    out.push({ user_id: t.userId, created_at: new Date(t.at).toISOString(), details: JSON.stringify({ c: codes[0], k: codes, a: analysis, s: "analise", h: t.how, p: 0, v: 0, auto: 1 }) });
  }
  return out;
}

async function pages(q: (a: number, b: number) => PromiseLike<{ data: any[] | null; error: any }>, max = 15): Promise<any[]> {
  const out: any[] = [];
  for (let i = 0; i < max; i++) { const { data, error } = await q(i * 1000, i * 1000 + 999); if (error) throw error; out.push(...(data || [])); if ((data || []).length < 1000) break; }
  return out;
}
export async function saveAutoContacts(sb: any, now = Date.now(), /** Vendas já lidas: só com elas a recompra é conferida. */ sales: Purchase[] = []): Promise<number> {
  const since = new Date(now - 30 * DAY).toISOString(), quiet = (what: string) => (e: any) => { console.error(`${what}:`, e?.message || e); return [] as any[]; };
  const [carts, orders, quotes, convs, calls, log] = await Promise.all([
    pages((a, b) => sb.from("abandoned_carts").select("id,customer_email,phone,updated_at,recovered_at").eq("source_type", "quote").not("phone", "is", null).gte("updated_at", since).order("id").range(a, b)),
    pages((a, b) => sb.from("magento_orders").select("id,customer_email,customer_phone,ship_phone,order_date,payment_method,shipping_method,source_platform").in("status", ["new", "pending", "pending_payment", "payment_review", "canceled", "cancelled"]).gte("order_date", since).order("id").range(a, b)),
    pages((a, b) => sb.from("pdv_orders").select("id,customer_email,customer_phone,created_at,paid_at").in("status", ["sent", "awaiting_payment", "paid"]).gte("created_at", new Date(now - 31 * DAY).toISOString()).order("id").range(a, b)).catch(quiet("Orçamentos não lidos")),
    pages((a, b) => sb.from("whatsapp_conversations").select("id,contact_phone,last_message_at").gte("last_message_at", since).order("id").range(a, b)),
    pages((a, b) => sb.from("nexuspro_telephony_call_sessions").select("id,assigned_user_id,remote_party,started_at,answered_at,duration_seconds").eq("direction", "outbound").eq("status", "completed").gte("started_at", since).order("id").range(a, b)).catch(quiet("Chamadas não lidas")),
    pages((a, b) => sb.from("activity_logs").select("id,user_id,details,created_at").eq("action", CONTACT_ACTION).gte("created_at", new Date(now - 34 * DAY).toISOString()).order("id").range(a, b)),
  ]);
  const cases: OpenCase[] = [
    ...carts.map((c): OpenCase => ({ analysis: "carrinho", email: c.customer_email || "", phone: c.phone, at: Date.parse(c.updated_at), until: c.recovered_at ? Date.parse(c.recovered_at) : null })),
    ...orders.filter((o) => magentoPlatformOf(o) === "Site").map((o): OpenCase => ({ analysis: "nao_pago", email: o.customer_email || "", phone: cleanPhone(o.customer_phone) || o.ship_phone || "", at: Date.parse(o.order_date), until: null })),
    // No primeiro dia a conversa ainda é a do próprio orçamento, não a retomada.
    ...quotes.map((q): OpenCase => ({ analysis: "orcamento", email: q.customer_email || "", phone: q.customer_phone || "", at: Date.parse(q.created_at) + DAY, until: q.paid_at ? Date.parse(q.paid_at) : null })),
  ], buyers = [...buyersOf(sales).values()], clients = new Set(buyers.map((b) => talkKey(b.phone)).filter(Boolean)), week = now - 7 * DAY;
  const wanted = new Set(cases.map((c) => talkKey(c.phone)).filter(Boolean)), phones = new Map(convs.filter((c) => wanted.has(talkKey(c.contact_phone)) || (clients.has(talkKey(c.contact_phone)) && Date.parse(c.last_message_at) >= week)).map((c) => [String(c.id), String(c.contact_phone)])), ids = [...phones.keys()], talks: Talk[] = [];
  // Só mensagem escrita por uma pessoa: a do robô não tem autor.
  for (let i = 0; i < ids.length; i += 50) {
    const last = new Map<string, number>(), part = ids.slice(i, i + 50);
    const msgs = await pages((a, b) => sb.from("whatsapp_messages").select("id,conversation_id,direction,sent_by,created_at,status").in("conversation_id", part).gte("created_at", since).order("id").range(a, b));
    for (const m of msgs.map((x) => ({ ...x, at: Date.parse(x.created_at) })).sort((a, b) => a.at - b.at)) {
      if (m.status === "failed") continue; const id = String(m.conversation_id), prev = last.get(id); last.set(id, m.at);
      if (m.direction === "out" && m.sent_by) talks.push({ phone: phones.get(id)!, userId: m.sent_by, at: m.at, how: "whatsapp", started: prev === undefined || m.at - prev >= QUIET });
    }
  }
  // Sem a hora em que atenderam, a duração inclui o tempo chamando: só ligação mais longa conta.
  for (const c of calls) if ((wanted.has(talkKey(c.remote_party)) || clients.has(talkKey(c.remote_party))) && Number(c.duration_seconds) >= (c.answered_at ? 10 : 45)) talks.push({ phone: c.remote_party, userId: c.assigned_user_id, at: Date.parse(c.started_at), how: "ligacao", started: true });
  const rows = newContacts(cases, talks, log.map(readTouch).filter((t): t is Touch => !!t), buyers.filter((b) => b.phone));
  for (let i = 0; i < rows.length; i += 200) { const { error } = await sb.from("activity_logs").insert(rows.slice(i, i + 200).map((r) => ({ ...r, action: CONTACT_ACTION, page: "automatico" }))); if (error) throw error; }
  return rows.length;
}
