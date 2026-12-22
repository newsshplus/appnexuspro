// Retorno marcado pelo cliente ("me chama amanhã às 10h"). Uma linha por conversa em system_settings, só com o horário.
import { loadConfig, routeFor } from "./channel-bridge.ts";
import { addNote } from "./conversation-summary.ts";
import { deliverText, optedOut } from "./customer-target.ts";

const PRE = "bot_reminder:";
export async function setReminder(sb: any, conversationId: string, at: number, tries = 0): Promise<void> {
  const { error } = await sb.from("system_settings").upsert({ key: PRE + conversationId, value: JSON.stringify({ at, tries }) }, { onConflict: "key" });
  if (error) throw new Error("Não foi possível marcar o retorno: " + error.message);
}
export async function clearReminder(sb: any, conversationId: string): Promise<void> { await sb.from("system_settings").delete().eq("key", PRE + conversationId); }
export async function pendingReminders(sb: any): Promise<Map<string, { at: number; tries: number }>> {
  const { data, error } = await sb.from("system_settings").select("key, value").like("key", `${PRE}%`).limit(1000);
  if (error) throw new Error("Não foi possível ler os retornos marcados: " + error.message);
  const out = new Map<string, { at: number; tries: number }>();
  for (const r of data || []) { try { const v = JSON.parse(r.value); if (Number(v.at)) out.set(String(r.key).slice(PRE.length), { at: Number(v.at), tries: Number(v.tries) || 0 }); } catch { /* linha inválida */ } }
  return out;
}

/** Do que falavam: carrinho aberto ou último produto mostrado. */
async function topic(sb: any, id: string): Promise<string> {
  const { data: cart } = await sb.from("whatsapp_shopping_carts").select("items, status").eq("conversation_id", id).maybeSingle();
  if (Array.isArray(cart?.items) && cart.items.length && cart.status !== "closed") return `Seu carrinho continua guardado:\n${cart.items.map((i: any) => `• ${i.quantity}x ${i.name}`).join("\n")}\n\nQuer que eu siga com o pedido?`;
  const { data: shown } = await sb.from("whatsapp_card_sends").select("skus").eq("conversation_id", id).eq("ok", true).order("created_at", { ascending: false }).limit(1).maybeSingle();
  const { data: p } = shown?.skus?.[0] ? await sb.from("google_feed_products").select("title").eq("product_id", shown.skus[0]).maybeSingle() : { data: null };
  return p?.title ? `Estávamos falando de ${p.title}. Quer continuar?` : "Podemos continuar de onde paramos?";
}

export async function reminderRound(sb: any): Promise<{ sent: number; dropped: number }> {
  const out = { sent: 0, dropped: 0 }, started = Date.now(), hour = new Date(started - 3 * 3600_000).getUTCHours();
  if (hour < 8 || hour >= 20) return out;
  const due = [...await pendingReminders(sb)].filter(([, r]) => r.at <= started).sort((a, b) => a[1].at - b[1].at).slice(0, 20);
  const cfg = due.length ? await loadConfig(sb) : null;
  for (const [id, r] of due) {
    if (Date.now() - started > 35_000) break;
    // Quem apaga a linha é quem envia: duas rodadas ao mesmo tempo não mandam em dobro.
    const { data: mine } = await sb.from("system_settings").delete().eq("key", PRE + id).select("key");
    if (!mine?.length) continue;
    try {
      const { data: conv } = await sb.from("whatsapp_conversations").select("id, inbox_id, contact_phone, contact_name, status, assigned_to, handoff_status").eq("id", id).maybeSingle();
      if (!conv || conv.status !== "open") { out.dropped++; continue; }
      if (conv.assigned_to || conv.handoff_status === "pending") { await addNote(sb, id, "manual", "⏰ O cliente pediu para ser chamado agora. O robô não enviou nada porque a conversa está com a equipe."); out.dropped++; continue; }
      const { data: last } = await sb.from("whatsapp_messages").select("created_at").eq("conversation_id", id).eq("direction", "in").order("created_at", { ascending: false }).limit(1).maybeSingle();
      if ((last && started - Date.parse(last.created_at) < 5 * 60_000) || await optedOut(sb, conv.contact_phone, [id])) { out.dropped++; continue; }
      const { data: inbox } = await sb.from("whatsapp_inboxes").select("*").eq("id", conv.inbox_id).maybeSingle();
      const target = inbox && (!inbox.status || inbox.status === "connected" || inbox.provider === "meta_cloud_api") ? await routeFor(sb, inbox, conv, cfg) : null;
      const first = String(conv.contact_name || "").trim().split(/\s+/)[0];
      if (target?.conversationId && await deliverText(sb, target, `Olá${first ? `, ${first}` : ""}! Você pediu para eu te chamar, então estou aqui. 😊\n\n${await topic(sb, id)}`)) out.sent++;
      else if (r.tries < 3) await setReminder(sb, id, Date.now() + 30 * 60_000, r.tries + 1);
      else { await addNote(sb, id, "manual", "⏰ O cliente pediu para ser chamado, mas o envio automático falhou. Chame-o manualmente."); out.dropped++; }
    } catch (e) {
      console.error("[bot-reminder]", id, e);
      if (r.tries < 3) await setReminder(sb, id, Date.now() + 30 * 60_000, r.tries + 1).catch(() => {});
    }
  }
  return out;
}
