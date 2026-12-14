import { withAuth } from "../_shared/guard.ts";
import { serve } from "https://deno.land/std@0.168.0/http/server.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
import { getInboxSecrets } from "../_shared/inbox-secrets.ts";
import { resolveAiRoute } from "../_shared/ai-route.ts";
import { sendWhatsAppMessage } from "../_shared/whatsapp-provider.ts";
import { canAutoReply, findHumanHandoffRequest, parseChatbotDecision } from "../_shared/whatsapp-chatbot.ts";
import { isCatalogQuestion, searchMagentoCatalog } from "../_shared/whatsapp-magento-catalog.ts";
import { formatFeedContext, formatMagentoContext, searchFeedProducts } from "../_shared/whatsapp-catalog-context.ts";
import { recordWhatsAppMetric } from "../_shared/whatsapp-telemetry.ts";

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), {
  status, headers: { "Content-Type": "application/json" },
});

async function markRun(sb: any, id: string, status: string, extra: Record<string, unknown> = {}) {
  const completedAt = new Date();
  const { data: current } = await sb.from("whatsapp_bot_runs").select("created_at").eq("id", id).maybeSingle();
  const durationMs = current?.created_at ? Math.max(0, completedAt.getTime() - new Date(current.created_at).getTime()) : null;
  await sb.from("whatsapp_bot_runs").update({
    status, duration_ms: durationMs, ...extra, completed_at: completedAt.toISOString(),
  }).eq("id", id);
}

async function recordHandoff(sb: any, inboxId: string, conversation: any, runId: string, reason: string, sourceText = "") {
  const now = new Date().toISOString();
  const { data: teamId, error: routeError } = await sb.rpc("route_whatsapp_conversation_team", { _inbox_id: inboxId, _message: sourceText });
  if (routeError) throw new Error("Não foi possível determinar a fila de atendimento: " + routeError.message);
  const { error } = await sb.from("whatsapp_conversations").update({
    assigned_team_id: teamId || null,
    bot_paused_until: null,
    handoff_status: "pending",
    handoff_reason: reason.slice(0, 500),
    handoff_requested_at: now,
    handoff_resolved_at: null,
    handoff_resolved_by: null,
  }).eq("id", conversation.id).eq("inbox_id", inboxId);
  if (error) throw new Error("Não foi possível registar a transferência: " + error.message);
  const { error: eventError } = await sb.from("whatsapp_handoff_events").insert({
    organization_id: conversation.organization_id,
    inbox_id: inboxId,
    conversation_id: conversation.id,
    bot_run_id: runId,
    event_type: "requested",
    reason: reason.slice(0, 500),
  });
  if (eventError) throw new Error("Não foi possível guardar o histórico da transferência: " + eventError.message);
  await recordWhatsAppMetric(sb, {
    organizationId: conversation.organization_id, inboxId, conversationId: conversation.id,
    botRunId: runId, eventType: "bot_handoff", eventKey: "bot_handoff:" + runId,
    metadata: { reason: reason.slice(0, 500) },
  });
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
      sb.from("whatsapp_conversations").select("id, inbox_id, organization_id, contact_phone, contact_name, assigned_to, status, bot_paused_until, handoff_status").eq("id", conversation_id).eq("inbox_id", inbox_id).maybeSingle(),
      sb.from("whatsapp_messages").select("id, direction, content, media_type, created_at").eq("id", inbound_message_id).eq("conversation_id", conversation_id).maybeSingle(),
    ]);

    if (!inbox || !conversation || !inbound || inbound.direction !== "in") return json({ error: "Evento de entrada inválido." }, 404);
    if (!inbox.bot_enabled) return json({ ok: true, skipped: "bot_disabled" });
    if (conversation.status !== "open" || conversation.assigned_to || conversation.handoff_status === "pending") return json({ ok: true, skipped: "human_owned" });
    if (conversation.bot_paused_until && new Date(conversation.bot_paused_until).getTime() > Date.now()) {
      return json({ ok: true, skipped: "bot_paused" });
    }

    const { data: run, error: runError } = await sb.from("whatsapp_bot_runs").insert({
      inbox_id, conversation_id, inbound_message_id, status: "processing", provider: inbox.provider,
    }).select("id").single();
    if (runError?.code === "23505") return json({ ok: true, duplicate: true });
    if (runError || !run) throw runError || new Error("Não foi possível iniciar a execução do chatbot.");
    runId = run.id;
    await recordWhatsAppMetric(sb, {
      organizationId: inbox.organization_id, inboxId, conversationId: conversation_id,
      botRunId: runId, eventType: "bot_started", eventKey: "bot_started:" + runId,
      provider: inbox.provider,
    });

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
      const reason = "Pedido de atendimento humano: " + requestedHandoff;
      await recordHandoff(sb, inbox_id, conversation, runId, reason, incomingText);
      await markRun(sb, runId, "handoff", { handoff_reason: reason });
      return json({ ok: true, handoff: true, reason: "human_requested" });
    }

    const { data: messages } = await sb.from("whatsapp_messages")
      .select("direction, content, media_type, created_at")
      .eq("conversation_id", conversation_id)
      .order("created_at", { ascending: false }).limit(14);
    const transcript = (messages || []).reverse().map((message: any) =>
      `${message.direction === "in" ? "CLIENTE" : "ATENDIMENTO"}: ${message.content || "[" + (message.media_type || "mídia") + "]"}`
    ).join("\n");

    const { data: shoppingCart } = await sb.from("whatsapp_shopping_carts").select("items, status, checkout_order_id")
      .eq("conversation_id", conversation_id).maybeSingle();
    let cartItems: any[] = Array.isArray(shoppingCart?.items) ? shoppingCart.items : [];
    let checkoutOrderId: string | null = null;

    const catalogQuestion = isCatalogQuestion(inbound.content || "");
    let catalogProducts: any[] = [];
    let catalogContext = "";
    if (catalogQuestion) {
      const catalog = await searchMagentoCatalog(sb, String(inbound.content || ""));
      if (!catalog.configured || !catalog.available || catalog.products.length === 0) {
        const reason = !catalog.configured ? "Consulta de produto sem integração Magento configurada." : !catalog.available ? "Não foi possível consultar o catálogo Magento em tempo real." : "Nenhum produto correspondente foi confirmado no catálogo Magento.";
        await recordHandoff(sb, inbox_id, conversation, runId, reason, incomingText);
        await markRun(sb, runId, "handoff", { handoff_reason: reason });
        return json({ ok: true, handoff: true, reason: "catalog_lookup_unavailable" });
      }
      catalogProducts = catalog.products;
      const feedProducts = await searchFeedProducts(sb, catalog.products.map((product) => product.sku), String(inbound.content || ""));
      catalogContext = `DADOS DO MAGENTO (tempo real: preço, stock, disponibilidade):\n${formatMagentoContext(catalog.products)}`;
      if (feedProducts.length) catalogContext += `\n\nDADOS DO FEED XML (descrição, marca, categoria, GTIN, link; NÃO use preço nem stock do feed):\n${formatFeedContext(feedProducts)}`;
    }

    const route = await resolveAiRoute(sb, "copy", "openai/gpt-oss-120b");
    if (!route.apiKey) throw new Error("Nenhuma chave de IA está configurada na rota de texto.");
    await sb.from("whatsapp_bot_runs").update({ model: route.model }).eq("id", runId);
    const systemPrompt = String(inbox.bot_system_prompt || "").trim();
    const system = [
      "És o assistente virtual de atendimento de uma distribuidora brasileira de ferramentas e peças.",
      "Responde em português do Brasil, com linguagem natural, clara e curta.",
      "Nunca inventes preço, stock, prazo, garantia, desconto, política ou estado de pedido. O preço guardado no carrinho é apenas informativo e pode estar desactualizado; o valor final é o do checkout Magento.",
      "Não solicites dados bancários, senhas, códigos de autenticação ou documentos sensíveis.",
      "Se exigir negociação, reclamação, confirmação de pagamento, cancelamento ou decisão humana, marca handoff=true. Pedido para gerar link de checkout deve usar cart_action=checkout, sem afirmar que o pagamento foi feito.",
      "Se não tiveres certeza suficiente, marca handoff=true. Não afirmes que uma ação foi realizada se não foi.",
      "Devolve exclusivamente um JSON com as chaves reply, handoff, reason, confidence, cart_action, sku e quantity.",
      "cart_action só pode ser none, add_item ou checkout. Usa add_item apenas quando o cliente pedir claramente para adicionar/comprar um produto e o SKU existir exactamente no catálogo fornecido. Nunca inventes SKUs.",
      "Usa checkout apenas quando o cliente pedir para fechar/finalizar a compra e existir carrinho com itens. Se houver ambiguidade, usa none e pergunta o que falta.",
      "quantity deve ser um inteiro entre 1 e 100. Não afirmes que adicionaste itens ou criaste pedido antes da confirmação do sistema.",
      systemPrompt,
    ].filter(Boolean).join("\n");
    const prompt = `Cliente: ${conversation.contact_name || "não identificado"}
Mensagem recebida: ${inbound.content || "[" + (inbound.media_type || "mídia") + "]"}

Histórico recente:
${transcript}

CATÁLOGO MAGENTO CONSULTADO EM TEMPO REAL:
${catalogContext || "Não foi necessária consulta ao catálogo."}

CARRINHO ACTUAL (dados persistidos):
${JSON.stringify(cartItems)}
Estado do carrinho: ${shoppingCart?.status || "vazio"}

Quando houver dados de catálogo, usa exclusivamente os dados fornecidos. Nunca inventes preço, SKU, stock ou características. Se o produto não estiver confirmado, não adiciones. Devolve cart_action=add_item e o SKU exacto apenas quando houver correspondência inequívoca. Para finalizar, devolve cart_action=checkout. Se puderes responder com segurança, escreve uma resposta breve. Se precisares de intervenção humana, usa handoff=true.`;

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
    await sb.from("whatsapp_bot_runs").update({
      confidence: decision?.confidence ?? null,
      input_tokens: Number.isFinite(Number(aiData?.usage?.prompt_tokens)) ? Number(aiData.usage.prompt_tokens) : null,
      output_tokens: Number.isFinite(Number(aiData?.usage?.completion_tokens)) ? Number(aiData.usage.completion_tokens) : null,
    }).eq("id", runId);
    if (decision && !decision.handoff && decision.cartAction === "add_item") {
      const selected = catalogProducts.find((product) => product.sku === decision.sku);
      const product = selected;
      const quantity = decision.quantity;
      const existingItem = product ? cartItems.find((item) => item.sku === product.sku) : null;
      const requestedTotal = quantity + Number(existingItem?.quantity || 0);
      if (!Number.isInteger(quantity) || quantity < 1 || quantity > 100) {
        decision.handoff = true;
        decision.reason = "Quantidade inválida. É necessária confirmação do cliente.";
      } else if (!product || !product.sku) {
        decision.handoff = true;
        decision.reason = "Produto não identificado de forma inequívoca no catálogo Magento.";
      } else if (product.inStock !== true || product.stockQty === null || product.stockQty < requestedTotal) {
        decision.handoff = true;
        decision.reason = product.inStock === false ? "Produto sem stock confirmado no Magento." : "Stock insuficiente ou não confirmado pelo Magento.";
      } else {
        cartItems = existingItem
          ? cartItems.map((item) => item.sku === product.sku ? { ...item, quantity: requestedTotal } : item)
          : [...cartItems, { sku: product.sku, name: product.name, quantity, unit_price: product.price }];
        const { error: cartError } = await sb.from("whatsapp_shopping_carts").upsert({
          organization_id: inbox.organization_id,
          inbox_id,
          conversation_id,
          customer_name: conversation.contact_name || "Cliente WhatsApp",
          customer_phone: conversation.contact_phone,
          items: cartItems,
          status: "active",
          checkout_order_id: null,
          updated_at: new Date().toISOString(),
        }, { onConflict: "conversation_id" });
        if (cartError) throw new Error("Não foi possível guardar o carrinho: " + cartError.message);
        decision.reply = `Adicionei ${quantity} unidade(s) de ${product.name} (SKU ${product.sku}) ao seu carrinho. Quer acrescentar mais algum produto ou finalizar a compra?`;
      }
    }

    if (decision && !decision.handoff && decision.cartAction === "checkout") {
      if (!cartItems.length) {
        decision.reply = "Ainda não há produtos no seu carrinho. Diga qual produto e quantidade deseja adicionar.";
      } else {
        let checkout: any = null;
        if (shoppingCart?.status === "checkout_created" && shoppingCart.checkout_order_id) {
          const { data: previousOrder } = await sb.from("pdv_orders").select("id, payment_link, total_value")
            .eq("id", shoppingCart.checkout_order_id).maybeSingle();
          if (previousOrder?.payment_link) {
            checkout = { pdv_order_id: previousOrder.id, checkout_url: previousOrder.payment_link, total_value: previousOrder.total_value };
          }
        }
        if (!checkout) {
          const checkoutResponse = await fetch(`${Deno.env.get("SUPABASE_URL")}/functions/v1/magento-pdv`, {
            method: "POST",
            headers: { Authorization: `Bearer ${serviceKey}`, apikey: serviceKey, "Content-Type": "application/json" },
            body: JSON.stringify({
              action: "create_whatsapp_checkout_link",
              whatsapp_conversation_id: conversation_id,
              organization_id: inbox.organization_id,
              customer: { name: conversation.contact_name || "Cliente WhatsApp", phone: conversation.contact_phone },
              items: cartItems.map((item) => ({ sku: item.sku, name: item.name, quantity: item.quantity })),
            }),
            signal: AbortSignal.timeout(30000),
          });
          checkout = await checkoutResponse.json().catch(() => ({}));
          if (!checkoutResponse.ok || !checkout?.ok || !checkout?.pdv_order_id || !checkout?.checkout_url) {
            throw new Error(checkout?.error || "O Magento não confirmou a criação da proposta no PDV.");
          }
          const { error: cartUpdateError } = await sb.from("whatsapp_shopping_carts").update({
            status: "checkout_created",
            checkout_order_id: checkout.pdv_order_id,
            updated_at: new Date().toISOString(),
          }).eq("conversation_id", conversation_id);
          if (cartUpdateError) throw new Error("Proposta criada, mas não foi possível actualizar o carrinho: " + cartUpdateError.message);
        }
        checkoutOrderId = checkout.pdv_order_id;
        decision.reply = `A sua proposta foi criada no PDV com os valores confirmados pelo Magento. Total: ${Number(checkout.total_value).toLocaleString("pt-BR", { style: "currency", currency: "BRL" })}. Para concluir o pagamento, aceda ao link seguro: ${checkout.checkout_url}

O pedido só será considerado pago após confirmação do Magento.`;
      }
    }

    if (!canAutoReply(decision)) {
      const reason = decision?.reason || "A IA não conseguiu responder com confiança suficiente.";
      await recordHandoff(sb, inbox_id, conversation, runId, reason, incomingText);
      await markRun(sb, runId, "handoff", { handoff_reason: reason });
      return json({ ok: true, handoff: true, reason: "low_confidence_or_sensitive" });
    }

    const [{ data: latestBeforeSend }, { data: currentConversation }, { data: currentInbox }] = await Promise.all([
      sb.from("whatsapp_messages").select("id, direction").eq("conversation_id", conversation_id)
        .order("created_at", { ascending: false }).limit(1).maybeSingle(),
      sb.from("whatsapp_conversations").select("assigned_to, status, bot_paused_until, handoff_status")
        .eq("id", conversation_id).maybeSingle(),
      sb.from("whatsapp_inboxes").select("bot_enabled").eq("id", inbox_id).maybeSingle(),
    ]);
    if (!currentInbox?.bot_enabled || currentConversation?.status !== "open" || currentConversation?.assigned_to || currentConversation?.handoff_status === "pending"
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

    if (checkoutOrderId) {
      const { error: orderUpdateError } = await sb.from("pdv_orders").update({
        status: "sent",
        sent_via_whatsapp_at: new Date().toISOString(),
        whatsapp_conversation_id: conversation_id,
        updated_at: new Date().toISOString(),
      }).eq("id", checkoutOrderId);
      if (orderUpdateError) console.error("[whatsapp-chatbot] proposta criada mas estado de envio não actualizado:", orderUpdateError.message);
    }
    await markRun(sb, runId, "sent", { response_message_id: sentMessage.id });
    await recordWhatsAppMetric(sb, {
      organizationId: inbox.organization_id, inboxId, conversationId: conversation_id,
      botRunId: runId, messageId: sentMessage.id, eventType: "bot_sent",
      eventKey: "bot_sent:" + sentMessage.id, provider: inbox.provider,
      metadata: { confidence: decision.confidence, model: route.model },
    });
    return json({ ok: true, sent: true, message_id: sentMessage.id });
  } catch (error) {
    console.error("[whatsapp-chatbot]", error);
    if (runId) {
      const sb = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);
      const errorMessage = error instanceof Error ? error.message.slice(0, 500) : String(error).slice(0, 500);
      await markRun(sb, runId, "failed", { error_message: errorMessage });
      const { data: failedRun } = await sb.from("whatsapp_bot_runs").select("inbox_id, conversation_id").eq("id", runId).maybeSingle();
      if (failedRun) {
        const { data: failedInbox } = await sb.from("whatsapp_inboxes").select("organization_id, provider").eq("id", failedRun.inbox_id).maybeSingle();
        if (failedInbox) await recordWhatsAppMetric(sb, {
          organizationId: failedInbox.organization_id, inboxId: failedRun.inbox_id, conversationId: failedRun.conversation_id,
          botRunId: runId, eventType: "bot_failed", eventKey: "bot_failed:" + runId,
          provider: failedInbox.provider, metadata: { error: errorMessage },
        });
      }
    }
    return json({ error: error instanceof Error ? error.message : "Erro interno no chatbot." }, 500);
  }
}));
