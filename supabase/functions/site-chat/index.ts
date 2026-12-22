// Chat de vendas com IA para o site (Magento/Hyvä). Endpoint PÚBLICO (chamado pelo navegador do cliente da loja):
// a chave pública identifica a loja, a origem do pedido é validada contra as origens permitidas da loja,
// e tudo o que é sensível (Magento, IA) fica só no servidor. Reaproveita o mesmo cérebro do chatbot do WhatsApp.
import { serve } from "https://deno.land/std@0.168.0/http/server.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
import { resolveAiRoute } from "../_shared/ai-route.ts";
import { buildCandidates, chatWithFailover } from "../_shared/ai-providers.ts";
import { conditions, guardPrices } from "../_shared/bot-price.ts";
import { cartSummary, changeCart } from "../_shared/chatbot-flow.ts";
import { searchMagentoCatalog } from "../_shared/whatsapp-magento-catalog.ts";
import { buildCatalogContext } from "../_shared/whatsapp-catalog-context.ts";
import { buildBotSystem, buildBotUserPrompt, extractCustomerContact, findHumanHandoffRequest, parseChatbotDecision } from "../_shared/whatsapp-chatbot.ts";

const MAX_MESSAGE = 1500;
const MAX_PER_SESSION_HOUR = 60;

const corsFor = (origin: string | null) => ({
  "Access-Control-Allow-Origin": origin || "null",
  "Access-Control-Allow-Headers": "content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Access-Control-Max-Age": "600",
  "Vary": "Origin",
});
const reply = (body: unknown, status: number, origin: string | null) =>
  new Response(JSON.stringify(body), { status, headers: { ...corsFor(origin), "Content-Type": "application/json" } });

const normOrigin = (o: string) => String(o || "").trim().replace(/\/+$/, "").toLowerCase();
const isUuid = (v: unknown) => /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(String(v || ""));

serve(async (req) => {
  const origin = req.headers.get("origin");
  if (req.method === "OPTIONS") return new Response(null, { status: 204, headers: corsFor(origin) });
  if (req.method !== "POST") return reply({ error: "Método não suportado." }, 405, origin);

  try {
    const url = Deno.env.get("SUPABASE_URL") || "";
    const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") || "";
    if (!url || !serviceKey) return reply({ error: "Serviço não configurado." }, 503, origin);
    const sb = createClient(url, serviceKey);

    const body = await req.json().catch(() => ({}));
    const key = String(body?.key || "").trim();
    if (!key) return reply({ error: "Chave da loja ausente." }, 400, origin);

    const { data: store } = await sb.from("site_chat_stores").select("*").eq("public_key", key).maybeSingle();
    if (!store || !store.enabled) return reply({ error: "Chat indisponível." }, 404, origin);
    const allowed: string[] = (store.allowed_origins || []).map(normOrigin);
    if (!origin || !allowed.includes(normOrigin(origin))) return reply({ error: "Origem não autorizada para este chat." }, 403, origin);

    const widgetConfig = {
      title: store.title, subtitle: store.subtitle, color: store.primary_color,
      position: store.position, greeting: store.greeting,
    };
    if (body?.action === "config") return reply({ ok: true, config: widgetConfig }, 200, origin);

    const message = String(body?.message || "").trim().slice(0, MAX_MESSAGE);
    if (!message) return reply({ error: "Escreva uma mensagem." }, 400, origin);
    const sessionId = isUuid(body?.session_id) ? String(body.session_id) : crypto.randomUUID();
    const page = body?.page && typeof body.page === "object" ? body.page : {};
    const pageUrl = String(page.url || "").slice(0, 500);
    const pageSku = String(page.sku || "").trim().slice(0, 80);

    // Sessão (pertence a esta loja; nunca reaproveita sessão de outra loja).
    const { data: existing } = await sb.from("site_chat_sessions").select("*").eq("id", sessionId).maybeSingle();
    if (existing && existing.store_id !== store.id) return reply({ error: "Sessão inválida." }, 403, origin);
    const session = existing || { id: sessionId, store_id: store.id, cart: [], contact_email: null, messages_count: 0, handoff: false, checkout_order_id: null };
    if (!existing) await sb.from("site_chat_sessions").insert({ id: sessionId, store_id: store.id, page_url: pageUrl });

    // Limite simples por sessão/hora.
    const since = new Date(Date.now() - 3600_000).toISOString();
    const { count } = await sb.from("site_chat_messages").select("id", { count: "exact", head: true }).eq("session_id", sessionId).eq("role", "user").gte("created_at", since);
    if ((count || 0) >= MAX_PER_SESSION_HOUR) return reply({ ok: true, reply: "Recebi muitas mensagens em pouco tempo. Aguarde um instante e continue por aqui, ou fale com a nossa equipe.", handoff: false }, 200, origin);

    const { data: past } = await sb.from("site_chat_messages").select("role, content").eq("session_id", sessionId).order("id", { ascending: false }).limit(12);
    const history = (past || []).reverse() as { role: "user" | "assistant"; content: string }[];
    await sb.from("site_chat_messages").insert({ session_id: sessionId, store_id: store.id, role: "user", content: message, meta: { page_url: pageUrl, sku: pageSku || null } });

    // Pedido de atendente: responde sem chamar a IA.
    if (findHumanHandoffRequest(message)) {
      const text = "Claro! Vou chamar um especialista da nossa equipe. Para agilizar, deixe aqui seu WhatsApp ou e-mail e o que você precisa.";
      await sb.from("site_chat_messages").insert({ session_id: sessionId, store_id: store.id, role: "assistant", content: text, meta: { handoff: true } });
      await sb.from("site_chat_sessions").update({ handoff: true, last_at: new Date().toISOString(), messages_count: (session.messages_count || 0) + 1 }).eq("id", sessionId);
      return reply({ ok: true, session_id: sessionId, reply: text, handoff: true, cart: session.cart || [] }, 200, origin);
    }

    const userMessages = history.filter((h) => h.role === "user").map((h) => h.content);
    // Produto que o cliente está vendo na página: entra como contexto da conversa.
    const catalogHistory = pageSku ? [`produto ${pageSku}`, ...userMessages] : userMessages;
    const catalog = await buildCatalogContext(sb, message, catalogHistory, null, "site");

    const contact = extractCustomerContact([...userMessages, message]);
    const email = contact.email || session.contact_email || null;
    let customerContext = "";
    if (email) {
      try {
        const lk = await fetch(`${url}/functions/v1/magento-pdv`, {
          method: "POST",
          headers: { Authorization: `Bearer ${serviceKey}`, apikey: serviceKey, "Content-Type": "application/json" },
          body: JSON.stringify({ action: "whatsapp_customer_lookup", email }),
          signal: AbortSignal.timeout(15000),
        });
        const info = await lk.json().catch(() => ({}));
        if (info?.ok && info.registered) {
          const a = info.address;
          customerContext = `CADASTRO ENCONTRADO. Primeiro nome: ${info.first_name || "não informado"}. ` + (a
            ? `Endereço de entrega cadastrado (resumido): ${[a.street, a.city, a.state].filter(Boolean).join(", ")}${a.postcode_last3 ? ` (CEP final ${a.postcode_last3})` : ""}. Peça ao cliente para confirmar se é este.`
            : "Sem endereço cadastrado: oriente que ele informe no checkout.");
        } else if (info?.ok) customerContext = "E-MAIL SEM CADASTRO NA LOJA: explique que no link ele poderá criar o cadastro e informar o endereço; confirme se o e-mail está correto.";
        else customerContext = "Cadastro não pôde ser consultado agora: peça para o cliente conferir o endereço no link.";
      } catch (_) { customerContext = "Cadastro não pôde ser consultado agora: peça para o cliente conferir o endereço no link."; }
    }

    const transcript = history.map((h) => `${h.role === "assistant" ? "ATENDIMENTO" : "CLIENTE"}: ${h.content}`).join("\n") || "Sem histórico.";
    const pageNote = pageSku ? `\n(O cliente está vendo na página o produto SKU ${pageSku}${page.title ? ` — ${String(page.title).slice(0, 120)}` : ""}.)` : "";
    const userPrompt = buildBotUserPrompt({
      contactName: "cliente do site", message: message + pageNote, transcript, catalogContext: catalog.context,
      cartItems: session.cart || [], cartStatus: (session.cart || []).length ? "active" : "vazio", customerContext,
    });
    const system = buildBotSystem(String(store.system_prompt || ""));

    const route = await resolveAiRoute(sb, "copy", "openai/gpt-oss-120b");
    const candidates = await buildCandidates(sb, `${route.provider}/${route.model}`);
    let raw = "";
    for (const jsonMode of [true, false]) {
      const result = await chatWithFailover(candidates, {
        max_tokens: Math.max(1500, Math.min(route.maxTokens || 700, 2500)), temperature: 0.2,
        ...(jsonMode ? { response_format: { type: "json_object" } } : {}),
        messages: [{ role: "system", content: system }, { role: "user", content: userPrompt }],
      }, 25_000);
      if (result.ok) {
        const c = result.data?.choices?.[0]?.message?.content;
        raw = typeof c === "string" ? c : Array.isArray(c) ? c.map((x: any) => x?.text || "").join("") : "";
        if (raw.trim()) break;
      }
    }
    const decision = parseChatbotDecision(raw);
    if (!decision) {
      const fallback = "Não consegui responder agora. Pode repetir ou, se preferir, chamo um especialista da nossa equipe.";
      await sb.from("site_chat_messages").insert({ session_id: sessionId, store_id: store.id, role: "assistant", content: fallback, meta: { error: "sem_resposta_ia" } });
      return reply({ ok: true, session_id: sessionId, reply: fallback, handoff: false, cart: session.cart || [] }, 200, origin);
    }

    // Carrinho (mesmas validações do WhatsApp; stock sempre do Magento em tempo real).
    let cart: any[] = Array.isArray(session.cart) ? session.cart : [];
    let checkoutUrl: string | null = null;
    if (!decision.handoff && decision.cartAction === "none") {
      const checked = guardPrices(decision.reply, { products: catalog.magento.products, cart, known: [String(store.system_prompt || ""), ...history.filter((h) => h.role === "assistant").map((h) => h.content)] });
      if (checked.reply) decision.reply = checked.reply;
      else { decision.handoff = true; decision.reason = "Valor não confirmado no Magento."; decision.reply = "Vou confirmar esse valor com a nossa equipe. Se quiser, deixe seu WhatsApp ou e-mail."; }
    }
    if (!decision.handoff && decision.cartAction === "waitlist") {
      // O chat do site ainda não tem lista de espera: encaminha para a equipe em vez de prometer um aviso automático.
      decision.handoff = true;
      decision.reason = "Cliente quer ser avisado quando o produto sem estoque voltar.";
      decision.reply = "Anotei seu interesse! Vou passar para a nossa equipe, que te avisa assim que o produto voltar ao estoque.";
    }
    if (!decision.handoff && (decision.cartAction === "set_quantity" || decision.cartAction === "remove_item")) {
      const inCart = cart.find((i) => i.sku === decision.sku);
      if (!inCart) decision.reply = `${cartSummary(cart)}\n\nQual desses itens você quer alterar?`;
      else if (decision.cartAction === "remove_item") {
        cart = changeCart(cart, "remove_item", inCart, 0);
        decision.reply = `Pronto, tirei ${inCart.name}.\n\n${cartSummary(cart)}`;
      } else {
        const product = (await searchMagentoCatalog(sb, inCart.sku)).products.find((p) => p.sku === inCart.sku);
        if (decision.quantity < 1 || !product || product.inStock !== true || product.stockQty === null || product.stockQty < decision.quantity) { decision.handoff = true; decision.reason = "Estoque insuficiente ou não confirmado."; }
        else { cart = changeCart(cart, "set_quantity", product, decision.quantity); decision.reply = `Pronto, agora são ${decision.quantity}x ${product.name}.\n\n${cartSummary(cart)}`; }
      }
    }
    if (!decision.handoff && decision.cartAction === "add_item") {
      const product = catalog.magento.products.find((p) => p.sku === decision.sku);
      const qty = decision.quantity;
      const existingItem = product ? cart.find((i) => i.sku === product.sku) : null;
      const total = qty + Number(existingItem?.quantity || 0);
      if (!Number.isInteger(qty) || qty < 1 || qty > 100) { decision.handoff = true; decision.reason = "Quantidade inválida."; }
      else if (!product?.sku) { decision.handoff = true; decision.reason = "Produto não identificado de forma inequívoca."; }
      else if (product.inStock !== true || product.stockQty === null || product.stockQty < total) { decision.handoff = true; decision.reason = "Estoque insuficiente ou não confirmado."; }
      else {
        cart = existingItem ? cart.map((i) => i.sku === product.sku ? { ...i, quantity: total } : i) : [...cart, { sku: product.sku, name: product.name, quantity: qty, unit_price: product.price }];
        decision.reply = `Adicionei ${qty} unidade(s) de ${product.name} (SKU ${product.sku}) ao seu carrinho. Quer acrescentar mais algum produto ou finalizar a compra?`;
      }
    }
    if (!decision.handoff && decision.cartAction === "checkout") {
      if (!cart.length) decision.reply = "Ainda não há produtos no seu carrinho. Diga qual produto e quantidade deseja adicionar.";
      else if (!email) decision.reply = "Para montar seu pedido, me informe o e-mail do seu cadastro na loja (o mesmo que você usa no site). Assim deixo o carrinho pronto na sua conta e você só entra, confere o frete e finaliza o pagamento.";
      else {
        const orgId = store.organization_id || (await sb.from("whatsapp_inboxes").select("organization_id").limit(1).maybeSingle()).data?.organization_id;
        const r = await fetch(`${url}/functions/v1/magento-pdv`, {
          method: "POST",
          headers: { Authorization: `Bearer ${serviceKey}`, apikey: serviceKey, "Content-Type": "application/json" },
          body: JSON.stringify({
            action: "create_whatsapp_checkout_link", whatsapp_conversation_id: sessionId, organization_id: orgId,
            customer: { name: "Cliente do site", phone: "00000000000", email, address_data: contact.postcode ? { postcode: contact.postcode } : undefined },
            items: cart.map((i) => ({ sku: i.sku, name: i.name, quantity: i.quantity })),
          }),
          signal: AbortSignal.timeout(30000),
        });
        const checkout: any = await r.json().catch(() => ({}));
        if (!r.ok || !checkout?.ok || !checkout?.checkout_url) { decision.handoff = true; decision.reason = `Falha ao criar o checkout: ${String(checkout?.error || r.status).slice(0, 160)}`; }
        else {
          checkoutUrl = String(checkout.checkout_url);
          await sb.from("site_chat_sessions").update({ checkout_order_id: checkout.pdv_order_id || null }).eq("id", sessionId);
          decision.reply = `Pronto! Deixei seu carrinho montado na loja (produtos: ${cart.map((i) => `${i.quantity}x ${i.name}`).join(", ")}). Subtotal: ${Number(checkout.total_value).toLocaleString("pt-BR", { style: "currency", currency: "BRL" })} a prazo, sem o frete: ${conditions(Number(checkout.total_value))}.\n\nÉ só entrar com o seu login por este link seguro, conferir o endereço, escolher o frete e finalizar o pagamento: ${checkoutUrl}\n\nO pedido só é considerado pago após a confirmação da loja.`;
        }
      }
    }

    const handoff = decision.handoff || decision.confidence < 0.6;
    const finalText = handoff && !decision.reply
      ? "Vou chamar um especialista da nossa equipe para te ajudar com isso. Se quiser, deixe seu WhatsApp ou e-mail."
      : decision.reply;
    await sb.from("site_chat_messages").insert({ session_id: sessionId, store_id: store.id, role: "assistant", content: finalText, meta: { handoff, reason: decision.reason, confidence: decision.confidence, cart_action: decision.cartAction } });
    await sb.from("site_chat_sessions").update({
      cart, contact_email: email, handoff: handoff || session.handoff, last_at: new Date().toISOString(),
      messages_count: (session.messages_count || 0) + 2, page_url: pageUrl || session.page_url || null,
    }).eq("id", sessionId);
    return reply({ ok: true, session_id: sessionId, reply: finalText, handoff, cart, checkout_url: checkoutUrl }, 200, origin);
  } catch (error) {
    console.error("[site-chat]", error);
    return reply({ error: "Não foi possível responder agora." }, 500, origin);
  }
});
