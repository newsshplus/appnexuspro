// "Cadê meu pedido?": localiza o pedido de quem está na conversa e monta a resposta com status e trajeto.
import { magentoApi, type MagentoApi } from "./magento-orders.ts";
import { invoiceText } from "./bot-talk.ts";
import { freightOf, loadCarriers, orderTrack } from "./freight-track.ts";
import { nfeKeyOf, orderAnswer, orderBelongsTo, orderNumbers, phoneKey, STAGE_LABEL, stageOf } from "./order-status.ts";
import { readTracking } from "./order-tracking.ts";

export type OrderReply = { kind: "found"; text: string } | { kind: "ask" } | { kind: "unavailable" };

/** Nota fiscal da compra: só pedido do telefone da conversa, ou número E e-mail certos. */
export async function answerInvoice(sb: any, conversation: { id: string; contact_phone: string }, text: string, email: string): Promise<{ kind: "found"; text: string } | { kind: "no_key"; order: string } | { kind: "ask" }> {
  const typed = orderNumbers(text);
  const mine = (o: any) => orderBelongsTo(o, conversation.contact_phone) || (typed.includes(String(o.increment_id)) && !!email && String(o.customer_email || "").toLowerCase() === email.toLowerCase());
  const order = await findOrder(sb, await magentoApi(sb), conversation, typed, email, mine);
  if (!order) return { kind: "ask" };
  const key = nfeKeyOf(order);
  return key ? { kind: "found", text: invoiceText(String(order.increment_id), key) } : { kind: "no_key", order: String(order.increment_id) };
}

/** Pedido do telefone desta conversa, para a equipe já receber a troca ou o cancelamento com os dados. */
export async function orderForService(sb: any, conversation: { id: string; contact_phone: string }, text: string): Promise<{ number: string; stage: string; items: string } | null> {
  const mine = (o: any) => orderBelongsTo(o, conversation.contact_phone), typed = orderNumbers(text);
  const order = await findOrder(sb, await magentoApi(sb), conversation, typed, "", mine);
  if (!order) return null;
  const stage = stageOf(order);
  return { number: String(order.increment_id), stage: stage ? STAGE_LABEL[stage] : "", items: (order.items || []).filter((i: any) => !i.parent_item_id).slice(0, 5).map((i: any) => `${Math.max(1, Math.floor(Number(i.qty_ordered) || 1))}x ${String(i.name || i.sku).slice(0, 60)}`).join("; ") };
}

/** Última compra feita pelo telefone desta conversa (canceladas não contam). */
export async function lastOrderItems(sb: any, conversation: { id: string; contact_phone: string }): Promise<{ sku: string; name: string; quantity: number }[]> {
  const order = await findOrder(sb, await magentoApi(sb), conversation, [], "", (o) => orderBelongsTo(o, conversation.contact_phone) && !["cancelado", "estornado"].includes(String(stageOf(o))));
  return (order?.items || []).filter((i: any) => !i.parent_item_id && i.sku).map((i: any) => ({ sku: String(i.sku), name: String(i.name || i.sku), quantity: Math.max(1, Math.floor(Number(i.qty_ordered) || 1)) }));
}

async function findOrder(sb: any, api: MagentoApi, conversation: { id: string; contact_phone: string }, typed: string[], email: string, mine: (o: any) => boolean): Promise<any> {
  const phone = conversation.contact_phone, tail = phoneKey(phone).slice(-8);
  if (typed.length) return (await api.orders([["increment_id", typed.join(","), "in"]], { size: 3 })).find(mine) || null;
  const numbers = new Set<string>();
  const { data: pdv } = await sb.from("pdv_orders").select("magento_order_id").eq("whatsapp_conversation_id", conversation.id).not("magento_order_id", "is", null).order("created_at", { ascending: false }).limit(3);
  for (const r of pdv || []) numbers.add(String(r.magento_order_id));
  const { data: st } = await sb.from("system_settings").select("value").eq("key", "order_watch_state").maybeSingle();
  try { for (const [n, w] of Object.entries<any>(JSON.parse(st?.value || "{}").orders || {})) if (w.v === conversation.id) numbers.add(n); } catch { /* sem memória */ }
  if (tail) {
    const { data: sales } = await sb.from("sales_orders").select("requisicao_parceiro, customer_phone").ilike("customer_phone", `%${tail}`).not("requisicao_parceiro", "is", null).order("data_pedido", { ascending: false }).limit(6);
    for (const r of sales || []) if (phoneKey(r.customer_phone) === phoneKey(phone)) numbers.add(String(r.requisicao_parceiro).trim());
  }
  const found = numbers.size ? (await api.orders([["increment_id", [...numbers].slice(0, 10).join(","), "in"]], { size: 10 })).filter(mine) : [];
  if (email) found.push(...(await api.orders([["customer_email", email, "eq"]], { size: 5 })).filter(mine));
  return found.sort((a: any, b: any) => String(b.created_at).localeCompare(String(a.created_at)))[0] || null;
}

/** Só mostra pedido cujo telefone é o da conversa, ou quando o cliente informa número E e-mail certos. */
export async function answerAboutOrder(sb: any, conversation: { id: string; contact_phone: string }, text: string, email: string, totalMs: number): Promise<OrderReply> {
  let api: MagentoApi;
  const until = Date.now() + totalMs;
  try {
    api = await magentoApi(sb);
    const phone = conversation.contact_phone;
    const typed = orderNumbers(text);
    const mine = (o: any) => orderBelongsTo(o, phone) || (typed.includes(String(o.increment_id)) && !!email && String(o.customer_email || "").toLowerCase() === email.toLowerCase());
    const order = await findOrder(sb, api, conversation, typed, email, mine);
    if (!order) return { kind: "ask" };
    const [tracks, freight, carriers] = await Promise.all([api.tracks([Number(order.entity_id)]), freightOf(sb, [String(order.increment_id)]), loadCarriers(sb)]);
    const track = orderTrack(order, tracks.get(Number(order.entity_id)) || [], freight, carriers);
    const room = until - Date.now();
    const reading = room > 8000 ? await readTracking(sb, track, nfeKeyOf(order), Math.min(15_000, room)) : null;
    return { kind: "found", text: orderAnswer(order, track, reading) };
  } catch (e) { console.error("[order-lookup]", e); return { kind: "unavailable" }; }
}
