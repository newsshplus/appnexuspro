// Contato deixado no chat do site: vira conversa na caixa do WhatsApp, na fila da equipe, com o histórico em nota interna.
// O telefone vem de um chat público e não foi confirmado, então nada é enviado ao cliente por aqui.
import { showPhone } from "./bot-lead.ts";
import { loadConfig } from "./channel-bridge.ts";
import { addNote } from "./conversation-summary.ts";
import { conversationsOf } from "./customer-target.ts";
import { assignHandoff } from "./handoff-assign.ts";
import { normalizeBrPhone } from "./phone.ts";

const usable = (i: any) => !!i && (!i.status || i.status === "connected" || i.provider === "meta_cloud_api");
/** Contato novo nasce no número direto: na API oficial o vendedor não consegue iniciar conversa sem modelo aprovado. */
async function leadInbox(sb: any, organizationId: string | null): Promise<any> {
  const cfg = await loadConfig(sb);
  const { data } = await sb.from("whatsapp_inboxes").select("*").order("created_at", { ascending: true });
  const list = (data || []).filter((i: any) => usable(i) && (!organizationId || i.organization_id === organizationId));
  const by = (id: unknown) => list.find((i: any) => id && i.id === id && i.provider !== "meta_cloud_api");
  return by(cfg.bridge_direct_inbox_id) || by(cfg.cart_recovery_inbox_id) || list.find((i: any) => i.provider !== "meta_cloud_api" && i.bot_enabled) || list.find((i: any) => i.provider !== "meta_cloud_api") || list[0] || null;
}
async function openConversation(sb: any, organizationId: string | null, phone: string): Promise<any> {
  const inbox = await leadInbox(sb, organizationId);
  if (!inbox) throw new Error("Nenhuma caixa de WhatsApp disponível para receber o contato do site.");
  const columns = "id, inbox_id, organization_id, contact_phone, contact_name, status, assigned_to, handoff_status";
  const known = (await conversationsOf(sb, phone, inbox))[0];
  if (known) return (await sb.from("whatsapp_conversations").select(columns).eq("id", known.id).maybeSingle()).data;
  const { data, error } = await sb.from("whatsapp_conversations").upsert({
    organization_id: inbox.organization_id, inbox_id: inbox.id, contact_phone: normalizeBrPhone(phone), contact_name: "Cliente do site", status: "open",
  }, { onConflict: "inbox_id,contact_phone" }).select(columns).single();
  if (error || !data) throw new Error("Não foi possível abrir a conversa do contato: " + (error?.message || "sem retorno"));
  return data;
}

export type SiteLead = { phone: string; reason: string; sector?: string; transcript: string; cart: { quantity: number; name: string; sku: string }[]; email?: string | null; pageUrl?: string };
export async function saveSiteLead(sb: any, organizationId: string | null, lead: SiteLead): Promise<void> {
  const conv = await openConversation(sb, organizationId, lead.phone), now = new Date().toISOString();
  await addNote(sb, conv.id, "handoff_summary", [
    `🌐 Contato do CHAT DO SITE. Telefone digitado pelo visitante, ainda não confirmado: ${showPhone(lead.phone)}.`,
    `Motivo: ${lead.reason || "pediu atendimento"}`,
    lead.email ? `E-mail informado: ${lead.email}` : "",
    lead.cart.length ? `Carrinho no chat: ${lead.cart.map((i) => `${i.quantity}x ${i.name} (SKU ${i.sku})`).join(", ")}` : "",
    lead.pageUrl ? `Página: ${lead.pageUrl}` : "",
    `\nÚltimas mensagens:\n${lead.transcript}`,
  ].filter(Boolean).join("\n").slice(0, 4000));
  // Já está com um vendedor ou na fila: a nota basta.
  const busy = conv.status === "open" && (conv.assigned_to || conv.handoff_status === "pending");
  const { error } = await sb.from("whatsapp_conversations").update({ status: "open", last_message_at: now, last_message_preview: `🌐 Chat do site: ${lead.reason || "pediu atendimento"}`.slice(0, 120) }).eq("id", conv.id);
  if (error) throw new Error("Não foi possível atualizar a conversa: " + error.message);
  if (busy) return;
  await assignHandoff(sb, conv.inbox_id, conv.id, `Chat do site: ${lead.reason || "pediu atendimento"}`, lead.transcript, lead.sector || "vendas");
  await sb.from("whatsapp_handoff_events").insert({ organization_id: conv.organization_id, inbox_id: conv.inbox_id, conversation_id: conv.id, bot_run_id: null, event_type: "requested", reason: `Chat do site: ${lead.reason}`.slice(0, 500) });
}
/** Lista de espera do produto esgotado: o aviso sai pela rotina que já existe. */
export async function saveSiteNotice(sb: any, organizationId: string | null, phone: string, p: { sku: string; name: string }): Promise<void> {
  const conv = await openConversation(sb, organizationId, phone);
  const { error } = await sb.from("whatsapp_product_waitlist").upsert({
    organization_id: conv.organization_id, inbox_id: conv.inbox_id, conversation_id: conv.id, contact_name: conv.contact_name === "Cliente do site" ? null : conv.contact_name, contact_phone: conv.contact_phone,
    sku: p.sku, product_name: p.name, quantity: 1, status: "waiting", notified_at: null,
  }, { onConflict: "conversation_id,sku" });
  if (error) throw new Error("Lista de espera: " + error.message);
  await addNote(sb, conv.id, "manual", `🌐 Pelo chat do site, pediu aviso quando ${p.name} (SKU ${p.sku}) voltar ao estoque.`);
}
