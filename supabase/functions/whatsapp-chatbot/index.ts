import { withAuth } from "../_shared/guard.ts";
import { serve } from "https://deno.land/std@0.168.0/http/server.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
import { getInboxSecrets } from "../_shared/inbox-secrets.ts";
import { resolveAiRoute } from "../_shared/ai-route.ts";
import { sendWhatsAppMessage } from "../_shared/whatsapp-provider.ts";
import { buildBotSystem, buildBotUserPrompt, normalizeAdReferral, canAutoReply, extractCustomerContact, findHumanHandoffRequest, parseChatbotDecision } from "../_shared/whatsapp-chatbot.ts";
import { fetchImageAsDataUrl, identifyProductImage } from "../_shared/whatsapp-image-identify.ts";
import { buildCatalogContext, catalogHandoffReason } from "../_shared/whatsapp-catalog-context.ts";
import { buildProductCards, classifySector, linksText, loadSectors, matchSector } from "../_shared/whatsapp-handoff-routing.ts";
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

async function recordHandoff(sb: any, inboxId: string, conversation: any, runId: string, reason: string, sourceText = "", sectorName = "") {
  const now = new Date().toISOString();
  // Setor: 1) o que a IA entendeu pela conversa; 2) palavras-chave sobre as últimas mensagens do cliente; 3) setor padrão.
  let teamId: string | null = null;
  if (sectorName) teamId = matchSector(await loadSectors(sb, inboxId), sectorName)?.id || null;
  if (!teamId) {
    const { data: recent } = await sb.from("whatsapp_messages").select("content").eq("conversation_id", conversation.id)
      .eq("direction", "in").order("created_at", { ascending: false }).limit(8);
    const context = [sourceText, ...(recent || []).map((m: any) => String(m.content || ""))].join(" \n ");
    const { data: routed, error: routeError } = await sb.rpc("route_whatsapp_conversation_team", { _inbox_id: inboxId, _message: context });
    if (routeError) throw new Error("Não foi possível determinar a fila de atendimento: " + routeError.message);
    teamId = routed || null;
  }
  // Primeiro atendente do setor (menos conversas abertas); sem setor/atendente, vai direto ao bolsão.
  let autoAssignee: string | null = null;
  if (teamId) {
    try {
      const { data: picked } = await sb.rpc("pick_whatsapp_team_member", { _team_id: teamId });
      if (picked) autoAssignee = String(picked);
    } catch (_) { /* cai no bolsão */ }
  }
  const base = {
    assigned_team_id: teamId,
    ...(autoAssignee ? { assigned_to: autoAssignee } : {}),
    bot_paused_until: null,
    handoff_status: autoAssignee ? "accepted" : "pending",
    handoff_reason: reason.slice(0, 500),
    handoff_requested_at: now,
    handoff_resolved_at: null,
    handoff_resolved_by: null,
  };
  let { error } = await sb.from("whatsapp_conversations").update({
    ...base, assigned_at: now, in_pool: !autoAssignee, escalation_tried: [],
  }).eq("id", conversation.id).eq("inbox_id", inboxId);
  if (error && /assigned_at|in_pool|escalation_tried/.test(error.message || "")) {
    ({ error } = await sb.from("whatsapp_conversations").update(base).eq("id", conversation.id).eq("inbox_id", inboxId));
  }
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
  // Nota privada para o vendedor: o que o cliente quer e o que o robô já tratou (não bloqueia a transferência).
  {
    const { loadTranscript, summarize, customerFacts, addNote, runBackground } = await import("../_shared/conversation-summary.ts");
    await runBackground((async () => {
    const t = await loadTranscript(sb, conversation.id, 30);
    const note = await summarize(sb, { transcript: t.text, origin: `🤖 Passagem do robô para atendimento humano. Motivo: ${reason.slice(0, 200)}`, facts: await customerFacts(sb, conversation.contact_phone || ""), purpose: "Resuma para o vendedor que vai assumir esta conversa o que o cliente quer e o que o robô já tratou." });
    await addNote(sb, conversation.id, "handoff_summary", note);
    })());
  }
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
      sb.from("whatsapp_messages").select("id, direction, content, media_type, media_url, created_at").eq("id", inbound_message_id).eq("conversation_id", conversation_id).maybeSingle(),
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
      const sectors = await loadSectors(sb, inbox_id);
      const { data: recentAll } = await sb.from("whatsapp_messages").select("direction, content").eq("conversation_id", conversation_id)
        .order("created_at", { ascending: false }).limit(12);
      const convoText = (recentAll || []).reverse().map((m: any) => `${m.direction === "in" ? "CLIENTE" : "ATENDIMENTO"}: ${m.content || ""}`).join("\n");
      const sectorName = await classifySector(sb, sectors, convoText);
      await recordHandoff(sb, inbox_id, conversation, runId, reason, incomingText, sectorName);
      await markRun(sb, runId, "handoff", { handoff_reason: reason });
      return json({ ok: true, handoff: true, reason: "human_requested", sector: sectorName || null });
    }

    const { data: messages } = await sb.from("whatsapp_messages")
      .select("direction, content, media_type, created_at")
      .eq("conversation_id", conversation_id)
      .order("created_at", { ascending: false }).limit(14);
    let transcript = (messages || []).reverse().map((message: any) =>
      `${message.direction === "in" ? "CLIENTE" : "ATENDIMENTO"}: ${message.content || "[" + (message.media_type || "mídia") + "]"}`
    ).join("\n");
    try {
      const { data: nts } = await sb.from("whatsapp_conversation_notes").select("content").eq("conversation_id", conversation_id).eq("kind", "manual").order("created_at", { ascending: false }).limit(3);
      if (nts?.length) transcript = `(Notas internas da equipe sobre este cliente, não revele ao cliente)\n${nts.map((n: any) => "- " + String(n.content).slice(0, 300)).join("\n")}\n\n${transcript}`;
    } catch { /* sem notas */ }
    // Conversa continuada pelo número direto (ponte): traz o histórico da conversa na API oficial para o bot não recomeçar do zero.
    try {
      const { data: br } = await sb.from("whatsapp_channel_bridges").select("official_inbox_id,phone_tail").eq("direct_conversation_id", conversation_id).maybeSingle();
      if (br?.official_inbox_id) {
        const { data: official } = await sb.from("whatsapp_conversations").select("id").eq("inbox_id", br.official_inbox_id).ilike("contact_phone", `%${br.phone_tail}`).limit(1).maybeSingle();
        if (official) {
          const { data: prev } = await sb.from("whatsapp_messages").select("direction, content, media_type").eq("conversation_id", official.id).order("created_at", { ascending: false }).limit(12);
          const old = (prev || []).reverse().map((m: any) => `${m.direction === "in" ? "CLIENTE" : "ATENDIMENTO"}: ${m.content || "[" + (m.media_type || "mídia") + "]"}`).join("\n");
          if (old) transcript = `(Histórico anterior, pelo número oficial)\n${old}\n(Atendimento continuado pelo número direto da empresa)\n${transcript}`;
        }
      }
    } catch { /* sem ponte */ }

    const contact = extractCustomerContact(
      (messages || []).filter((m: any) => m.direction === "in").map((m: any) => String(m.content || "")),
    );

    const { data: shoppingCart } = await sb.from("whatsapp_shopping_carts").select("items, status, checkout_order_id")
      .eq("conversation_id", conversation_id).maybeSingle();
    let cartItems: any[] = Array.isArray(shoppingCart?.items) ? shoppingCart.items : [];
    let checkoutOrderId: string | null = null;

    let catalogProducts: any[] = [];
    let catalogContext = "";
    // Foto enviada pelo cliente: identifica o produto por visão e procura o mais parecido no catálogo.
    let imageInfo: { description: string; queries: string[] } | null = null;
    if (inbound.media_type === "image" && inbound.media_url) {
      try {
        const dataUrl = await fetchImageAsDataUrl(String(inbound.media_url));
        if (dataUrl) { const id = await identifyProductImage(sb, dataUrl, String(inbound.content || "")); if (id.ok) imageInfo = { description: id.description, queries: id.queries }; }
      } catch (_) { /* segue sem a imagem */ }
    }
    const catalog = await buildCatalogContext(sb, String(inbound.content || "") || (imageInfo ? "[imagem enviada pelo cliente]" : ""), (messages || []).filter((m: any) => m.direction === "in").map((m: any) => String(m.content || "")).slice(0, -1), imageInfo, "whatsapp");
    if (catalog.asked) {
      const reason = catalogHandoffReason(catalog);
      if (reason) {
        await recordHandoff(sb, inbox_id, conversation, runId, reason, incomingText);
        await markRun(sb, runId, "handoff", { handoff_reason: reason });
        return json({ ok: true, handoff: true, reason: "catalog_lookup_unavailable" });
      }
    }
    catalogProducts = catalog.magento.products;
    catalogContext = catalog.context;

    // Cadastro pelo e-mail informado (dados mínimos e seguros; falha aqui não derruba o atendimento).
    let customerContext = "";
    if (contact.email) {
      try {
        const lk = await fetch(`${Deno.env.get("SUPABASE_URL")}/functions/v1/magento-pdv`, {
          method: "POST",
          headers: { Authorization: `Bearer ${serviceKey}`, apikey: serviceKey, "Content-Type": "application/json" },
          body: JSON.stringify({ action: "whatsapp_customer_lookup", email: contact.email }),
          signal: AbortSignal.timeout(15000),
        });
        const info = await lk.json().catch(() => ({}));
        if (info?.ok && info.registered) {
          const a = info.address;
          customerContext = `CADASTRO ENCONTRADO. Primeiro nome: ${info.first_name || "não informado"}. ` + (a
            ? `Endereço de entrega cadastrado (resumido): ${[a.street, a.city, a.state].filter(Boolean).join(", ")}${a.postcode_last3 ? ` (CEP final ${a.postcode_last3})` : ""}. Peça ao cliente para confirmar se é este.`
            : "Sem endereço cadastrado: oriente que ele informe no checkout.");
        } else if (info?.ok) {
          customerContext = "E-MAIL SEM CADASTRO NA LOJA: explique que no link ele poderá criar o cadastro e informar o endereço; confirme se o e-mail está correto.";
        } else {
          customerContext = "Cadastro não pôde ser consultado agora: peça para o cliente conferir o endereço no link.";
        }
      } catch (_) { customerContext = "Cadastro não pôde ser consultado agora: peça para o cliente conferir o endereço no link."; }
    }

    const route = await resolveAiRoute(sb, "copy", "openai/gpt-oss-120b");
    if (!route.apiKey) throw new Error("Nenhuma chave de IA está configurada na rota de texto.");
    await sb.from("whatsapp_bot_runs").update({ model: route.model }).eq("id", runId);
    const systemPrompt = String(inbox.bot_system_prompt || "").trim();
    const sectorList = await loadSectors(sb, inbox_id);
    const system = buildBotSystem(systemPrompt, sectorList.map((x) => ({ name: x.name, keywords: x.keywords })));
    const prompt = buildBotUserPrompt({
      contactName: conversation.contact_name || "não identificado",
      message: inbound.content || "[" + (inbound.media_type || "mídia") + "]",
      transcript,
      catalogContext,
      cartItems,
      cartStatus: shoppingCart?.status || "vazio",
      customerContext,
    });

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

    if (decision && !decision.handoff && decision.cartAction === "waitlist") {
      const wl = catalogProducts.find((product) => product.sku === decision.sku);
      if (!wl || wl.inStock !== false) {
        decision.cartAction = "none"; // só entra na lista produto confirmado SEM estoque no Magento
      } else {
        const { error: wlError } = await sb.from("whatsapp_product_waitlist").upsert({
          organization_id: inbox.organization_id, inbox_id, conversation_id,
          contact_name: conversation.contact_name || null, contact_phone: conversation.contact_phone,
          sku: wl.sku, product_name: wl.name, quantity: decision.quantity >= 1 ? decision.quantity : 1, status: "waiting",
          notified_at: null,
        }, { onConflict: "conversation_id,sku" });
        if (wlError) console.error("[whatsapp-chatbot] lista de espera", wlError.message);
        else if (!/avis/i.test(decision.reply)) decision.reply = `Combinado! Vou te avisar por aqui assim que ${wl.name} voltar ao estoque.`;
      }
    }

    if (decision && !decision.handoff && decision.cartAction === "checkout") {
      if (!cartItems.length) {
        decision.reply = "Ainda não há produtos no seu carrinho. Diga qual produto e quantidade deseja adicionar.";
      } else if (!contact.email) {
        decision.reply = "Para montar seu pedido, me informe o e-mail do seu cadastro na loja (o mesmo que você usa no site). Assim deixo o carrinho pronto na sua conta e você só entra, confere o frete e finaliza o pagamento.";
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
              customer: {
                name: conversation.contact_name || "Cliente WhatsApp",
                phone: conversation.contact_phone,
                email: contact.email || undefined,
                address_data: contact.postcode ? { postcode: contact.postcode } : undefined,
              },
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
        decision.reply = `Pronto! Deixei seu carrinho montado na loja (produtos: ${cartItems.map((i) => `${i.quantity}x ${i.name}`).join(", ")}). Subtotal: ${Number(checkout.total_value).toLocaleString("pt-BR", { style: "currency", currency: "BRL" })}, sem o frete.

É só entrar com o seu login por este link seguro, conferir o endereço, escolher o frete e finalizar o pagamento: ${checkout.checkout_url}

O pedido só é considerado pago após a confirmação da loja.`;
      }
    }

    if (!canAutoReply(decision)) {
      const reason = decision?.reason || "A IA não conseguiu responder com confiança suficiente.";
      await recordHandoff(sb, inbox_id, conversation, runId, reason, incomingText, decision?.sector || "");
      await markRun(sb, runId, "handoff", { handoff_reason: reason });
      return json({ ok: true, handoff: true, reason: "low_confidence_or_sensitive", sector: decision?.sector || null });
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

    // Cards de produtos: carrossel (até 3 envios); se já foi mostrado o mesmo conjunto ou o carrossel falhar, vai em links.
    let cardPlan: { mode: "carousel" | "links"; cards: any[]; links: any[] } | null = null;
    if (decision.showCards && !decision.handoff) {
      const built = buildProductCards(catalogProducts, catalog.feed || []);
      if (built.links.length) {
        let prev: any[] = [];
        try {
          const { data: prevRows } = await sb.from("whatsapp_card_sends").select("kind, skus, ok")
            .eq("conversation_id", conversation_id).order("created_at", { ascending: false }).limit(10);
          prev = prevRows || [];
        } catch (_) { /* tabela ausente: trata como primeiro envio */ }
        const wanted = built.links.map((l) => l.sku).sort().join(",");
        const sameBefore = prev.some((r) => r.kind === "carousel" && r.ok && [...(r.skus || [])].sort().join(",") === wanted);
        const carousels = prev.filter((r) => r.kind === "carousel" && r.ok).length;
        const canCarousel = ["astracall_api", "chcall_api"].includes(inbox.provider) && built.cards.length > 0 && carousels < 3 && !sameBefore;
        cardPlan = { mode: canCarousel ? "carousel" : "links", cards: built.cards, links: built.links };
        if (cardPlan.mode === "links") {
          decision.reply = `${decision.reply}\n\n${linksText(cardPlan.links)}\n\nOs links abriram direitinho para você? Se preferir, me diga qual quer que eu já separo no carrinho.`.slice(0, 3500);
        }
      }
    }

    const deliver = async (content: string, interactive?: any) => {
      const r = await sendWhatsAppMessage({
        provider: inbox.provider, inbox: { evolution_api_url: inbox.evolution_api_url, instance_name: inbox.instance_name },
        secrets, phone: conversation.contact_phone, content, interactive: interactive || null,
      });
      const t = await r.text();
      let d: any = {}; try { d = t ? JSON.parse(t) : {}; } catch { d = {}; }
      if (!r.ok) return { ok: false as const, error: d?.error || d?.message || `Falha (${r.status}).` };
      const ext = String(d?.messages?.[0]?.id || d?.key?.id || d?.data?.key?.id || "");
      await sb.from("whatsapp_messages").insert({
        conversation_id, inbox_id, organization_id: inbox.organization_id,
        direction: "out", content, status: "sent", external_message_id: ext || null, sent_by: null,
      });
      return { ok: true as const };
    };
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
    if (cardPlan) {
      try {
        if (cardPlan.mode === "carousel") {
          const sentCards = await deliver("[Carrossel de produtos] " + cardPlan.cards.map((c) => c.title).join(" | "), {
            kind: "carousel", body: "Separei estas opções para você 👇",
            cards: cardPlan.cards.map((c) => ({
              imageUrl: c.imageUrl, title: c.title, body: c.body,
              buttons: [{ id: "ver:" + c.sku, text: "Ver produto", type: "cta_url", value: c.link }, { id: "quero:" + c.sku, text: "Quero este", type: "quick_reply" }],
            })),
          });
          await sb.from("whatsapp_card_sends").insert({ conversation_id, kind: "carousel", skus: cardPlan.links.map((l) => l.sku), ok: sentCards.ok });
          if (sentCards.ok) {
            await deliver("Os cards chegaram aí? 😊 Se não apareceram, me avisa que eu te mando os links dos produtos.");
          } else {
            await deliver(`Não consegui mostrar os cards, então te mando os links:\n\n${linksText(cardPlan.links)}\n\nConseguiu abrir os links?`);
            await sb.from("whatsapp_card_sends").insert({ conversation_id, kind: "links", skus: cardPlan.links.map((l) => l.sku), ok: true });
          }
        } else {
          await sb.from("whatsapp_card_sends").insert({ conversation_id, kind: "links", skus: cardPlan.links.map((l) => l.sku), ok: true });
        }
      } catch (cardError) { console.error("[whatsapp-chatbot] cards:", cardError); }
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
