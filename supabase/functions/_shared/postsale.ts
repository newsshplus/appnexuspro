// Pós-venda: reconhece a resposta do cliente à pesquisa (nota 1-5), agradece, registra o comentário e avisa o gestor se a nota for baixa.
import { digitsOnly } from "./phone.ts";
import { getInboxSecrets } from "./inbox-secrets.ts";
import { sendWhatsAppMessage } from "./whatsapp-provider.ts";

export function parseRating(text: string): number | null {
  const m = String(text || "").trim().toLowerCase().match(/^(?:nota\s*)?([1-5])(?:\s*(?:\/\s*5|estrelas?|pontos?))?\s*[.!)]*(?:\s|$)/);
  return m ? Number(m[1]) : null;
}

async function reply(sb: any, inbox: any, conv: any, text: string) {
  const resp = await sendWhatsAppMessage({ provider: inbox.provider || "evolution_api", inbox, secrets: await getInboxSecrets(sb, inbox), phone: digitsOnly(conv.contact_phone), content: text });
  await sb.from("whatsapp_messages").insert({ conversation_id: conv.id, inbox_id: inbox.id, organization_id: inbox.organization_id, direction: "out", content: text, status: resp.ok ? "sent" : "failed", sent_by: null });
  await sb.from("whatsapp_conversations").update({ last_message_at: new Date().toISOString(), last_message_preview: text.slice(0, 120) }).eq("id", conv.id);
}

async function alertManager(sb: any, text: string) {
  const { data: row } = await sb.from("system_settings").select("value").eq("key", "daily_digest_config").maybeSingle();
  let cfg: any = {}; try { cfg = JSON.parse(row?.value || "{}"); } catch (_) { /* vazio */ }
  if (!cfg.inbox_id || !(cfg.phones || []).length) return;
  const { data: inbox } = await sb.from("whatsapp_inboxes").select("*").eq("id", cfg.inbox_id).maybeSingle();
  if (!inbox) return;
  const secrets = await getInboxSecrets(sb, inbox);
  for (const phone of cfg.phones) await sendWhatsAppMessage({ provider: inbox.provider || "evolution_api", inbox, secrets, phone, content: text });
}

/** true = a mensagem era resposta da pesquisa e já foi tratada (o chatbot não deve responder). */
export async function handleSurveyReply(sb: any, inboxId: string, conversationId: string, messageId: string): Promise<boolean> {
  try {
    const { data: survey } = await sb.from("whatsapp_postsale_surveys").select("*").eq("conversation_id", conversationId)
      .in("status", ["sent", "awaiting_comment"]).gte("sent_at", new Date(Date.now() - 7 * 86400_000).toISOString()).order("sent_at", { ascending: false }).limit(1).maybeSingle();
    if (!survey) return false;
    const { data: msg } = await sb.from("whatsapp_messages").select("content,media_type").eq("id", messageId).maybeSingle();
    const text = String(msg?.content || "").trim();
    if (!text) return false;
    const [{ data: inbox }, { data: conv }] = await Promise.all([
      sb.from("whatsapp_inboxes").select("*").eq("id", inboxId).maybeSingle(),
      sb.from("whatsapp_conversations").select("id,contact_phone,contact_name").eq("id", conversationId).maybeSingle(),
    ]);
    if (!inbox || !conv) return false;
    const first = String(conv.contact_name || "").split(" ")[0];

    if (survey.status === "sent") {
      const rating = parseRating(text);
      if (!rating) return false; // conversa normal: deixa o fluxo seguir (a pesquisa continua válida por 7 dias)
      const low = rating <= 3;
      await sb.from("whatsapp_postsale_surveys").update({ rating, status: low ? "awaiting_comment" : "answered", answered_at: new Date().toISOString() }).eq("id", survey.id);
      await reply(sb, inbox, conv, low
        ? `${first ? first + ", s" : "S"}into muito que não tenha sido uma boa experiência. 😔 Pode me contar rapidinho o que aconteceu? Vou cuidar disso pessoalmente.`
        : `Muito obrigado${first ? ", " + first : ""}! 🙌 Ficamos felizes em atender você. Qualquer coisa, é só chamar!`);
      if (low) await alertManager(sb, `⚠️ *Avaliação baixa no pós-venda*\nCliente: ${conv.contact_name || conv.contact_phone}\nPedido: ${survey.order_number}\nNota: ${rating}/5\n(o comentário, se vier, aparece em Atendimento > Pós-venda)`);
      return true;
    }
    // awaiting_comment: a próxima mensagem é o comentário
    await sb.from("whatsapp_postsale_surveys").update({ comment: text.slice(0, 1000), status: "answered" }).eq("id", survey.id);
    await reply(sb, inbox, conv, `Obrigado por contar${first ? ", " + first : ""}. Já passei para a nossa equipe e vamos entrar em contato para resolver. 🙏`);
    await alertManager(sb, `📝 *Comentário de avaliação baixa*\nCliente: ${conv.contact_name || conv.contact_phone}\nPedido: ${survey.order_number} (nota ${survey.rating}/5)\n"${text.slice(0, 500)}"`);
    await sb.from("whatsapp_conversations").update({ handoff_status: "pending", handoff_requested_at: new Date().toISOString() }).eq("id", conversationId).is("assigned_to", null);
    return true;
  } catch (e) { console.error("[postsale] resposta da pesquisa", e); return false; }
}
