import { withAuth } from "../_shared/guard.ts";
import { serve } from "https://deno.land/std@0.168.0/http/server.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
import { getInboxSecrets } from "../_shared/inbox-secrets.ts";
import { resolveAiRoute } from "../_shared/ai-route.ts";
import { sendWhatsAppMessage } from "../_shared/whatsapp-provider.ts";
import { canAutoReply, findHumanHandoffRequest, parseChatbotDecision } from "../_shared/whatsapp-chatbot.ts";
import { isCatalogQuestion, searchMagentoCatalog } from "../_shared/whatsapp-magento-catalog.ts";

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), {
  status, headers: { "Content-Type": "application/json" },
});

async function markRun(sb: any, id: string, status: string, extra: Record<string, unknown> = {}) {
  await sb.from("whatsapp_bot_runs").update({
    status, ...extra, completed_at: new Date().toISOString(),
  }).eq("id", id);
}

serve(withAuth("user", async (req) => {
  if (req.method !== "POST") return json({ error: "Método não suportado." }, 405);

  const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") || "";
  const token = (req.headers.get("Authorization") || "").replace(/^Bearer\s+/i, "").trim();
  if (!serviceKey || token !== serviceKey) return json({ error: "Apenas chamadas internas são permitidas." }, 403);

  let runId = "";
  try {
    const { inbox_id, conversation_id, inbound_message_id } = await req.json();
    if (!inbox_id || !conversation_id || !inbound_message_id) {
      return json({ error: "inbox_id, conversation_id e inbound_message_id são obrigatórios." }, 400);
    }

    const sb = createClient(Deno.env.get("SUPABASE_URL")!, serviceKey);
    const [{ data: inbox }, { data: conversation }, { data: inbound }] = await Promise.all([
      sb.from("whatsapp_inboxes").select("id, organization_id, provider, evolution_api_url, instance_name, bot_enabled, bot_system_prompt").eq("id", inbox_id).maybeSingle(),
      sb.from("whatsapp_conversations").select("id, inbox_id, contact_phone, contact_name, assigned_to, status, bot_paused_until").eq("id", conversation_id).eq("inbox_id", inbox_id).maybeSingle(),
      sb.from("whatsapp_messages").select("id, direction, content, media_type, created_at").eq("id", inbound_message_id).eq("conversation_id", conversation_id).maybeSingle(),
    ]);

    if (!inbox || !conversation || !inbound || inbound.direction !== "in") return json({ error: "Evento de entrada inválido." }, 404);
    if (!inbox.bot_enabled) return json({ ok: true, skipped: "bot_disabled" });
    if (conversation.status !== "open" || conversation.assigned_to) return json({ ok: true, skipped: "human_owned" });
    if (conversation.bot_paused_until && new Date(conversation.bot_paused_until).getTime() > Date.now()) {
      return json({ ok: true, skipped: "bot_paused" });
    }

    const { data: run, error: runError } = await sb.from("whatsapp_bot_runs").insert({
      inbox_id, conversation_id, inbound_message_id, status: "processing",
    }).select("id").single();
    if (runError?.code === "23505") return json({ ok: true, duplicate: true });
    if (runError || !run) throw runError || new Error("Não foi possível iniciar a execução do chatbot.");
    runId = run.id;

    const { data: latest } = await sb.from("whatsapp_messages")
      .select("id, direction, content, media_type, created_at")
      .eq("conversation_id", conversation_id)
      .order("created_at", { ascending: false }).limit(1).maybeSingle();
    if (!latest || latest.id !== inbound_message_id) {
      await markRun(sb, runId, "skipped", { handoff_reason: "Mensagem já não é a mais recente." });
      return json({ ok: true, skipped: "stale_message" });
    }

    const incomingText = String(inbound.content || "").toLowerCase();
    const requestedHandoff = findHumanHandoffRequest(incomingText);
    if (requestedHandoff) {
      await sb.from("whatsapp_conversations").update({
        bot_paused_until: new Date(Date.now() + 24 * 60 * 60 * 1000).toISOString(),
      }).eq("id", conversation_id);
      await markRun(sb, runId, "handoff", { handoff_reason: "Pedido de atendimento humano: " + requestedHandoff });
      return json({ ok: true, handoff: true, reason: "human_requested" });
    }

    const { data: messages } = await sb.from("whatsapp_messages")
      .select("direction, content, media_type, created_at")
      .eq("conversation_id", conversation_id)
      .order("created_at", { ascending: false }).limit(14);
    const transcript = (messages || []).reverse().map((message: any) =>
      `${message.direction === "in" ? "CLIENTE" : "ATENDIMENTO"}: ${message.content || "[" + (message.media_type || "mídia") + "]"}`
    ).join("\n");

    const catalogQuestion = isCatalogQuestion(inbound.content || "");
    let catalogContext = "";
    if (catalogQuestion) {
      const catalog = await searchMagentoCatalog(sb, String(inbound.content || ""));
      if (!catalog.configured || !catalog.available || catalog.products.length === 0) {
        await sb.from("whatsapp_conversations").update({
          bot_paused_until: new Date(Date.now() + 24 * 60 * 60 * 1000).toISOString(),
        }).eq("id", conversation_id);
        await markRun(sb, runId, "handoff", {
          handoff_reason: !catalog.configured ? "Consulta de produto sem integração Magento configurada." : !catalog.available ? "Não foi possível consultar o catálogo Magento em tempo real." : "Nenhum produto correspondente foi confirmado no catálogo Magento.",
        });
        return json({ ok: true, handoff: true, reason: "catalog_lookup_unavailable" });
      }
      catalogContext = catalog.products.map((product) => `SKU: ${product.sku} | Produto: ${product.name} | Preço Magento: ${product.price === null ? "não informado" : `${product.price} (moeda não informada)`} | Stock confirmado: ${product.stockQty === null ? "não consultado" : product.stockQty} | Disponibilidade: ${product.inStock === null ? "não confirmada" : product.inStock ? "em stock" : "sem stock"}`).join("\n");
    }

    const route = await resolveAiRoute(sb, "copy", "openai/gpt-oss-120b");
    if (!route.apiKey) throw new Error("Nenhuma chave de IA está configurada na rota de texto.");
    const systemPrompt = String(inbox.bot_system_prompt || "").trim();
    const system = [
      "És o assistente virtual de atendimento de uma distribuidora brasileira de ferramentas e peças.",
      "Responde em português do Brasil, com linguagem natural, clara e curta.",
      "Nunca inventes preço, stock, prazo, garantia, desconto, política ou estado de pedido.",
      "Não solicites dados bancários, senhas, códigos de autenticação ou documentos sensíveis.",
      "Se a pergunta exigir consulta a sistemas, negociação, reclamação, pagamento, cancelamento ou decisão humana, marca handoff=true.",
      "Se não tiveres certeza suficiente, marca handoff=true. Não afirmes que uma ação foi realizada se não foi.",
      "Devolve exclusivamente um JSON com as chaves reply, handoff, reason e confidence.",
      systemPrompt,
    ].filter(Boolean).join("\n");
    const prompt = `Cliente: ${conversation.contact_name || "não identificado"}\nMensagem recebida: ${inbound.content || "[" + (inbound.media_type || "mídia") + "]"}\n\nHistórico recente:\n${transcript}\n\nCATÁLOGO MAGENTO CONSULTADO EM TEMPO REAL:\n${catalogContext || "Não foi necessária consulta ao catálogo."}\n\nQuando houver dados de catálogo, responde usando exclusivamente os dados fornecidos. Nunca inventes preço, SKU, stock ou características. Se a informação não estiver presente, usa handoff=true. Se puderes responder com segurança, escreve uma resposta breve. Se precisares de intervenção humana, não escrevas resposta ao cliente e usa handoff=true.`;

    const response = await fetch(route.apiUrl, {
      method: "POST",
      headers: { Authorization: `Bearer ${route.apiKey}`, "Content-Type": "application/json" },
      body: JSON.stringify({
        model: route.model, max_tokens: Math.min(route.maxTokens || 700, 900),
        temperature: 0.2,
        messages: [{ role: "system", content: system }, { role: "user", content: prompt }],
      }),
      signal: AbortSignal.timeout(25000),
    });
    if (!response.ok) throw new Error(`Serviço de IA indisponível (${response.status}).`);
    const aiData = await response.json();
    const decision = parseChatbotDecision(String(aiData?.choices?.[0]?.message?.content || ""));
    if (!canAutoReply(decision)) {
      await sb.from("whatsapp_conversations").update({
        bot_paused_until: new Date(Date.now() + 24 * 60 * 60 * 1000).toISOString(),
      }).eq("id", conversation_id);
      await markRun(sb, runId, "handoff", {
        handoff_reason: decision?.reason || "A IA não conseguiu responder com confiança suficiente.",
      });
      return json({ ok: true, handoff: true, reason: "low_confidence_or_sensitive" });
    }

    const [{ data: latestBeforeSend }, { data: currentConversation }, { data: currentInbox }] = await Promise.all([
      sb.from("whatsapp_messages").select("id, direction").eq("conversation_id", conversation_id)
        .order("created_at", { ascending: false }).limit(1).maybeSingle(),
      sb.from("whatsapp_conversations").select("assigned_to, status, bot_paused_until")
        .eq("id", conversation_id).maybeSingle(),
      sb.from("whatsapp_inboxes").select("bot_enabled").eq("id", inbox_id).maybeSingle(),
    ]);
    if (!currentInbox?.bot_enabled || currentConversation?.status !== "open" || currentConversation?.assigned_to
      || (currentConversation?.bot_paused_until && new Date(currentConversation.bot_paused_until).getTime() > Date.now())
      || latestBeforeSend?.id !== inbound_message_id || latestBeforeSend?.direction !== "in") {
      await markRun(sb, runId, "skipped", { handoff_reason: "A conversa mudou ou foi assumida por uma pessoa antes do envio." });
      return json({ ok: true, skipped: "conversation_changed_before_send" });
    }

    const secrets = await getInboxSecrets(sb, inbox);
    const sendResponse = await sendWhatsAppMessage({
      provider: inbox.provider,
      inbox: { evolution_api_url: inbox.evolution_api_url, instance_name: inbox.instance_name },
      secrets,
      phone: conversation.contact_phone,
      content: decision.reply,
    });
    const sendText = await sendResponse.text();
    let sendData: any = {};
    try { sendData = sendText ? JSON.parse(sendText) : {}; } catch { sendData = { raw: sendText.slice(0, 500) }; }
    if (!sendResponse.ok) throw new Error(sendData?.error || sendData?.message || `Falha no provider WhatsApp (${sendResponse.status}).`);

    const externalId = String(sendData?.messages?.[0]?.id || sendData?.key?.id || sendData?.data?.key?.id || "");
    const { data: sentMessage, error: saveError } = await sb.from("whatsapp_messages").insert({
      conversation_id, inbox_id, organization_id: inbox.organization_id,
      direction: "out", content: decision.reply, status: "sent",
      external_message_id: externalId || null, sent_by: null,
    }).select("id").single();
    if (saveError) throw saveError;

    await markRun(sb, runId, "sent", { response_message_id: sentMessage.id });
    return json({ ok: true, sent: true, message_id: sentMessage.id });
  } catch (error) {
    console.error("[whatsapp-chatbot]", error);
    if (runId) {
      const sb = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);
      await markRun(sb, runId, "failed", { error_message: error instanceof Error ? error.message.slice(0, 500) : String(error).slice(0, 500) });
    }
    return json({ error: error instanceof Error ? error.message : "Erro interno no chatbot." }, 500);
  }
}));
