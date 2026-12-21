// Ponte de canal: quando o lead veio pela API oficial (Meta), as etapas automáticas (pós-venda, cobrança, lista de espera,
// follow-up fora da janela de 24h, chamada perdida e avisos ao gestor) seguem pelo número direto (Evolution),
// avisando UMA vez que o atendimento continua por este número da empresa.
import { digitsOnly } from "./phone.ts";
import { getInboxSecrets } from "./inbox-secrets.ts";
import { sendWhatsAppMessage } from "./whatsapp-provider.ts";
import { addNote, customerFacts, loadTranscript, runBackground, summarize } from "./conversation-summary.ts";

export type BridgeConfig = { direct_inbox_id: string; official_number: string; direct_number: string };
export type SendTarget = { inbox: any; secrets: any; conversationId: string | null; phone: string };

const WINDOW_MS = 24 * 3600_000;

/** Janela de 24 h da API oficial: aberta enquanto o cliente falou nas últimas 24 h. */
export async function windowOpen(sb: any, conversationId: string): Promise<boolean> {
  const { data } = await sb.from("whatsapp_messages").select("created_at").eq("conversation_id", conversationId).eq("direction", "in").order("created_at", { ascending: false }).limit(1).maybeSingle();
  return !!data && Date.now() - new Date(data.created_at).getTime() < WINDOW_MS;
}

/**
 * Escolhe por onde enviar: o chatbot sempre começa pela API oficial e a conversa SÓ passa ao número direto quando o prazo
 * de troca de mensagens (24 h desde a última mensagem do cliente) expira. Caixa não oficial: segue pela própria caixa.
 */
export async function routeFor(sb: any, inbox: any, conv: { id: string; contact_phone: string; contact_name?: string | null }, cfg?: any): Promise<SendTarget | null> {
  if (inbox.provider !== "meta_cloud_api") return { inbox, secrets: await getInboxSecrets(sb, inbox), conversationId: conv.id, phone: digitsOnly(conv.contact_phone) };
  if (await windowOpen(sb, conv.id)) return { inbox, secrets: await getInboxSecrets(sb, inbox), conversationId: conv.id, phone: digitsOnly(conv.contact_phone) };
  return await bridgeFor(sb, inbox, conv.contact_phone, conv.contact_name ?? null, cfg, conv.id);
}

export async function loadConfig(sb: any): Promise<any> {
  const { data } = await sb.from("system_settings").select("value").eq("key", "daily_digest_config").maybeSingle();
  try { return JSON.parse(data?.value || "{}"); } catch (_) { return {}; }
}

/** Para um contato de caixa Meta, devolve o destino de envio pelo número direto (introduzindo-se uma vez). null = ponte não configurada/indisponível. */
export async function bridgeFor(sb: any, metaInbox: any, contactPhone: string, contactName: string | null, cfg?: any, metaConversationId?: string): Promise<SendTarget | null> {
  try {
    cfg = cfg ?? await loadConfig(sb);
    if (!cfg.bridge_enabled || !cfg.bridge_direct_inbox_id || cfg.bridge_direct_inbox_id === metaInbox.id) return null;
    const { data: direct } = await sb.from("whatsapp_inboxes").select("*").eq("id", cfg.bridge_direct_inbox_id).maybeSingle();
    if (!direct || direct.provider === "meta_cloud_api" || (direct.status && direct.status !== "connected")) return null;
    const phone = digitsOnly(contactPhone), tail = phone.slice(-8);
    if (tail.length < 8) return null;
    const secrets = await getInboxSecrets(sb, direct);

    const { data: conv } = await sb.from("whatsapp_conversations").upsert({
      organization_id: direct.organization_id, inbox_id: direct.id, contact_phone: phone,
      ...(contactName ? { contact_name: contactName } : {}), status: "open",
    }, { onConflict: "inbox_id,contact_phone" }).select("id").single();
    if (!conv) return null;

    // Herda o atendente/setor da conversa oficial: a resposta do cliente cai no mesmo vendedor, não no bot.
    if (metaConversationId) {
      const { data: src } = await sb.from("whatsapp_conversations").select("assigned_to,assigned_team_id,handoff_status,in_pool").eq("id", metaConversationId).maybeSingle();
      if (src?.assigned_to) await sb.from("whatsapp_conversations").update({ assigned_to: src.assigned_to, assigned_team_id: src.assigned_team_id, handoff_status: src.handoff_status === "pending" ? "accepted" : src.handoff_status, assigned_at: new Date().toISOString() }).eq("id", conv.id).is("assigned_to", null);
    }

    const { data: known } = await sb.from("whatsapp_channel_bridges").select("id").eq("phone_tail", tail).maybeSingle();
    if (!known) {
      // Trava anti-bloqueio: limite de apresentações novas por hora no número direto (as etapas tentam de novo no próximo ciclo).
      const cap = Math.max(1, Number(cfg.bridge_max_per_hour) || 20);
      const { count: recent } = await sb.from("whatsapp_channel_bridges").select("id", { count: "exact", head: true }).gte("introduced_at", new Date(Date.now() - 3600_000).toISOString());
      if ((recent ?? 0) >= cap) return null;
      const first = String(contactName || "").trim().split(/\s+/)[0];
      const official = cfg.bridge_official_number ? ` (${cfg.bridge_official_number})` : "";
      const text = `Olá${first ? " " + first : ""}! Você entrou em contato com a gente pelo nosso número oficial${official}. Estamos dando continuidade ao seu atendimento por este número, que é o contato direto da empresa. 😊`;
      const resp = await sendWhatsAppMessage({ provider: direct.provider || "evolution_api", inbox: direct, secrets, phone, content: text });
      if (!resp.ok) return null;
      await sb.from("whatsapp_messages").insert({ conversation_id: conv.id, inbox_id: direct.id, organization_id: direct.organization_id, direction: "out", content: text, status: "sent", sent_by: null });
      await sb.from("whatsapp_channel_bridges").insert({ phone_tail: tail, official_inbox_id: metaInbox.id, direct_inbox_id: direct.id, direct_conversation_id: conv.id, contact_name: contactName });
      // Copia o carrinho do chatbot para a conversa nova (o cliente não recomeça a compra).
      if (metaConversationId) {
        try {
          const { data: cart } = await sb.from("whatsapp_shopping_carts").select("*").eq("conversation_id", metaConversationId).maybeSingle();
          if (cart && cart.status === "active") {
            const { id: _id, created_at: _c, updated_at: _u, ...rest } = cart;
            await sb.from("whatsapp_shopping_carts").upsert({ ...rest, conversation_id: conv.id, inbox_id: direct.id }, { onConflict: "conversation_id" });
          }
        } catch (_) { /* carrinho opcional */ }
      }
      // Nota privada: de onde o lead veio e o que aconteceu antes (histórico da conversa anterior).
      await runBackground((async () => {
        const src = metaConversationId ? await loadTranscript(sb, metaConversationId) : { text: "", count: 0, first: null, last: null };
        const when = src.first ? new Date(new Date(src.first).getTime() - 3 * 3600_000).toLocaleDateString("pt-BR", { timeZone: "UTC" }) : "data não registrada";
        const origin = `📌 Origem: este lead entrou em contato pelo número OFICIAL (${metaInbox.name || "API oficial"}${cfg.bridge_official_number ? ", " + cfg.bridge_official_number : ""}) em ${when}. O prazo de 24 h da Meta expirou, então o atendimento continua por este número direto. Conversa anterior: ${src.count} mensagem(ns).`;
        const note = await summarize(sb, { transcript: src.text, origin, facts: await customerFacts(sb, phone), purpose: "Resuma para o vendedor o que aconteceu na conversa anterior com este cliente, para que ele continue o atendimento sem perguntar tudo de novo." });
        await addNote(sb, conv.id, "bridge_summary", note, metaConversationId ?? null);
        if (metaConversationId) await addNote(sb, metaConversationId, "bridge_summary", `➡️ Atendimento continuado pelo número direto (${direct.name || "caixa direta"}) após expirar o prazo de 24 h.`, conv.id);
      })());
      await new Promise((r) => setTimeout(r, 1500 + Math.random() * 1500));
    }
    return { inbox: direct, secrets, conversationId: conv.id, phone };
  } catch (e) { console.error("[channel-bridge]", e); return null; }
}

/** Envia texto ao gestor: se a caixa configurada é a oficial (Meta) e há ponte, usa o número direto (sem a regra das 24 h). */
export async function sendToManagers(sb: any, cfg: any, text: string): Promise<number> {
  if (!cfg.inbox_id || !(cfg.phones || []).length) return 0;
  const { data: inbox } = await sb.from("whatsapp_inboxes").select("*").eq("id", cfg.inbox_id).maybeSingle();
  if (!inbox) return 0;
  if (inbox.provider === "meta_cloud_api" && cfg.bridge_enabled && cfg.bridge_direct_inbox_id) {
    // Gestor com janela aberta na oficial recebe pela oficial; sem janela, pelo número direto.
    const { data: direct } = await sb.from("whatsapp_inboxes").select("*").eq("id", cfg.bridge_direct_inbox_id).maybeSingle();
    if (direct && direct.provider !== "meta_cloud_api") {
      const mSecrets = await getInboxSecrets(sb, inbox), dSecrets = await getInboxSecrets(sb, direct);
      let n = 0;
      for (const phone of cfg.phones) {
        const tail = digitsOnly(phone).slice(-8);
        const { data: conv } = await sb.from("whatsapp_conversations").select("id").eq("inbox_id", inbox.id).ilike("contact_phone", `%${tail}`).limit(1).maybeSingle();
        const open = conv ? await windowOpen(sb, conv.id) : false;
        const r = open ? await sendWhatsAppMessage({ provider: inbox.provider, inbox, secrets: mSecrets, phone, content: text })
                       : await sendWhatsAppMessage({ provider: direct.provider || "evolution_api", inbox: direct, secrets: dSecrets, phone, content: text });
        if (r.ok) n++;
      }
      return n;
    }
  }
  const secrets = await getInboxSecrets(sb, inbox);
  let n = 0;
  for (const phone of cfg.phones) { const r = await sendWhatsAppMessage({ provider: inbox.provider || "evolution_api", inbox, secrets, phone, content: text }); if (r.ok) n++; }
  return n;
}
