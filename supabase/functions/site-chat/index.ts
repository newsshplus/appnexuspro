// Chat de vendas com IA para o site (Magento/Hyvä). Endpoint PÚBLICO (chamado pelo navegador do cliente da loja):
// a chave pública identifica a loja, a origem do pedido é validada contra as origens permitidas da loja,
// e tudo o que é sensível (Magento, IA) fica só no servidor. Reaproveita o mesmo cérebro do chatbot do WhatsApp.
import { serve } from "https://deno.land/std@0.168.0/http/server.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
import { resolveAiRoute } from "../_shared/ai-route.ts";
import { buildCandidates, chatWithFailover } from "../_shared/ai-providers.ts";
import { asksHours, cartEdit, hoursText, plainAnswer } from "../_shared/bot-cart.ts";
import { freshCart } from "../_shared/bot-cart-run.ts";
import { productAnswer } from "../_shared/bot-product-run.ts";
import { shownSkus } from "../_shared/bot-product.ts";
import { asksFreeFreight, asksFreight, freightText, FREIGHT_NOTE, guardFacts, siblingText, skuToFollow, wantsCheckout, wantsVoltage } from "../_shared/bot-close.ts";
import { productUrl, siblingInVoltage } from "../_shared/bot-sibling.ts";
import { asksPayment, conditions, guardPrices, paymentText, voltageAsk } from "../_shared/bot-price.ts";
import { asksBusiness, asksMath, businessData, BUSINESS_ASK, businessText, clientTexts, emailAsk, emailFix, mathText, parseOffer } from "../_shared/bot-pick.ts";
import { asksDiscount, cartCommand, DISCOUNT_MARK, discountText, skuIn } from "../_shared/bot-sale.ts";
import { loadFaq, loadTeamHours, matchFaq, storeContext, teamReturns } from "../_shared/bot-knowledge.ts";
import { acceptsQuote, parseQuote, parseShoppingList, QUOTE_LIST } from "../_shared/bot-quote.ts";
import { acceptQuote, buildQuote } from "../_shared/bot-quote-run.ts";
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

    // Mesmas respostas diretas do WhatsApp: contas e condições feitas pelo sistema, sem depender da IA.
    const faqList = await loadFaq(sb), faq = matchFaq(faqList, message);
    const said = String([...history].reverse().find((h) => h.role === "assistant")?.content || "");
    let cartNow: any[] = Array.isArray(session.cart) ? session.cart : [], cartNote = "";
    const aboutCart = !!cartCommand(message) || !!asksDiscount(message) || !!asksMath(message) || asksPayment(message) || wantsCheckout(message, said, !!extractCustomerContact([message]).email, history.filter((h) => h.role === "assistant").map((h) => h.content));
    if (cartNow.length && aboutCart) { const fresh = await freshCart(sb, cartNow); cartNow = fresh.items; session.cart = cartNow; cartNote = fresh.note ? `${fresh.note}\n\n` : ""; }
    const cartTotal = cartNow.length && cartNow.every((i) => Number(i.unit_price) > 0) ? cartNow.reduce((s, i) => s + Number(i.unit_price) * Number(i.quantity), 0) : 0;
    const answer = async (text: string, o: { cart?: any[]; handoff?: boolean; reason?: string } = {}) => {
      const next = o.cart || cartNow, email = emailFix(message) ? null : extractCustomerContact([message]).email;
      await sb.from("site_chat_messages").insert({ session_id: sessionId, store_id: store.id, role: "assistant", content: text, meta: { handoff: !!o.handoff, reason: o.reason || "", direct: true } });
      await sb.from("site_chat_sessions").update({
        cart: next, handoff: !!o.handoff || session.handoff, last_at: new Date().toISOString(), messages_count: (session.messages_count || 0) + 2, page_url: pageUrl || session.page_url || null,
        ...(email ? { contact_email: email } : {}),
      }).eq("id", sessionId);
      return reply({ ok: true, session_id: sessionId, reply: text, handoff: !!o.handoff, cart: next }, 200, origin);
    };
    const lastSku = skuIn([...history].reverse().find((h) => h.role === "assistant" && /\bSKU\b/.test(h.content))?.content) || pageSku;
    const lastProduct = async () => lastSku ? (await searchMagentoCatalog(sb, lastSku)).products.find((p) => p.sku === lastSku && p.price && p.inStock === true) || null : null;
    const seller = "Vou chamar um vendedor da nossa equipe. Para ele falar com você, deixe aqui seu WhatsApp.";

    const cartAsk = cartCommand(message), fix = emailFix(message);
    if (cartAsk === "clear") return await answer("Pronto, esvaziei seu carrinho.\n\nQuer procurar outro produto?", { cart: [] });
    if (cartAsk) return await answer(cartNow.length ? `${cartNote}${cartSummary(cartNow)}\n\nQuer mudar alguma coisa ou posso montar o pedido?` : "Seu carrinho está vazio por aqui. 🛒\n\nQual produto você procura?");
    const edit = cartEdit(message, cartNow, /carrinho/i.test(said)), item = edit && cartNow.find((i) => i.sku === edit.sku);
    if (edit && item) {
      const p = edit.quantity > item.quantity ? (await searchMagentoCatalog(sb, edit.sku)).products.find((x) => x.sku === edit.sku) : null;
      if (edit.quantity > item.quantity && (p?.inStock !== true || Number(p.stockQty) < edit.quantity)) return await answer(`Preciso confirmar essa quantidade. ${seller}`, { handoff: true, reason: `Quantidade grande: ${edit.quantity}x ${item.name} (SKU ${item.sku})` });
      const after = changeCart(cartNow, edit.quantity ? "set_quantity" : "remove_item", { sku: item.sku, name: item.name, price: p?.price }, edit.quantity);
      return await answer(`${edit.quantity ? `Pronto, agora são ${edit.quantity}x ${item.name}.` : `Pronto, tirei ${item.name}.`}\n\n${cartSummary(after)}\n\n${after.length ? "Quer mudar mais alguma coisa ou posso montar o pedido?" : "Quer que eu procure outro produto para você?"}`, { cart: after });
    }
    if (fix && !history.some((h) => h.role === "assistant" && h.content.includes(fix.typed))) return await answer(emailAsk(fix));
    const company = said.includes(BUSINESS_ASK) ? businessData(message) : null;
    if (company) return await answer(`Recebi os dados! ${seller}`, { handoff: true, reason: "Compra para empresa" });
    if (!faq.sure) {
      if (asksHours(message)) { const h = await loadTeamHours(sb), text = h ? hoursText(h, teamReturns(h), /feriado/i.test(message)) : ""; if (text) return await answer(text); }
      if (asksBusiness(message)) return await answer(businessText);
      if (asksDiscount(message)) {
        if (history.some((h) => h.role === "assistant" && h.content.includes(DISCOUNT_MARK))) return await answer(`Além dessa condição, quem pode avaliar é um vendedor. ${seller}`, { handoff: true, reason: "Cliente insiste em desconto" });
        const p = cartTotal ? null : await lastProduct();
        if (cartTotal || p) return await answer(p ? discountText(`${p.name} (SKU ${p.sku})`, p.price!) : cartNote + discountText("seu carrinho", cartTotal));
      }
      const math = asksMath(message);
      if (math) {
        if (cartTotal && !math.quantity) return await answer(cartNote + mathText("Seu carrinho", cartTotal, 1, math.times, false));
        const p = await lastProduct(), q = math.quantity || 1;
        if (p && p.stockQty !== null && p.stockQty < q) return await answer(`Preciso confirmar essa quantidade. ${seller}`, { handoff: true, reason: `Quantidade grande: ${q}x ${p.name} (SKU ${p.sku})` });
        if (p) return await answer(mathText(`${p.name} (SKU ${p.sku})`, p.price!, q, math.times, true));
      }
      const volt = wantsVoltage(message), quantity = parseOffer(said)[0]?.quantity || 1, other = volt && lastSku ? await siblingInVoltage(sb, lastSku, volt, quantity) : null;
      if (other) return await answer(siblingText({ sku: other.sku, name: other.name, price: other.price! }, quantity));
      const about = await productAnswer(sb, { text: message, sku: async () => lastSku, said, waitlist: false, shown: async () => shownSkus(said), cart: async () => cartNow });
      if (about?.handoff) return await answer(`Preciso confirmar essa quantidade. ${seller}`, { handoff: true, reason: about.handoff });
      if (about) return await answer(about.reply, { cart: about.cart });
      if ((asksFreeFreight(message) || (asksFreight(message) && !said.includes(FREIGHT_NOTE)))) return await answer(freightText(cartNow.length ? { cart: true, free: asksFreeFreight(message) } : { free: asksFreeFreight(message), link: await productUrl(sb, lastSku) }));
      if (asksPayment(message)) { const p = cartTotal ? null : await lastProduct(); return await answer(cartNote + paymentText(p ? `${p.name} (SKU ${p.sku})` : "Seu carrinho", p?.price || cartTotal || null)); }
    }
    const offered = [...parseQuote(said), ...parseOffer(said), ...skuToFollow(said)], list = parseShoppingList(message), until = Date.now() + 20_000;
    if (offered.length && acceptsQuote(message)) { const done = await acceptQuote(sb, offered, cartNow, until); if (done) return await answer(done.reply, { cart: done.cart }); }
    else if (list.length > 15) return await answer(`Recebi sua lista! Como são muitos itens, um vendedor monta o orçamento completo. ${seller}`, { handoff: true, reason: "Lista grande" });
    else if (list.length) { const quote = await buildQuote(sb, QUOTE_LIST, list, until); if (quote) return await answer(quote); }

    const userMessages = history.filter((h) => h.role === "user").map((h) => h.content);
    // Produto que o cliente está vendo na página: entra como contexto da conversa.
    const catalogHistory = pageSku ? [`produto ${pageSku}`, ...userMessages] : userMessages;
    const catalog = await buildCatalogContext(sb, message, catalogHistory, null, "site");

    const contact = extractCustomerContact(clientTexts([...history.map((h) => ({ direction: h.role === "assistant" ? "out" : "in", content: h.content })), { direction: "in", content: message }], (t) => t));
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
      storeContext: storeContext(faq.items, teamReturns(await loadTeamHours(sb))),
    });
    const system = buildBotSystem(String(store.system_prompt || ""));

    const route = await resolveAiRoute(sb, "copy", "openai/gpt-oss-120b");
    const candidates = await buildCandidates(sb, `${route.provider}/${route.model}`);
    const closing = cartNow.length > 0 && wantsCheckout(message, said, !!extractCustomerContact([message]).email, history.filter((h) => h.role === "assistant").map((h) => h.content));
    let raw = closing ? '{"reply":"ok","confidence":1,"cart_action":"checkout"}' : "";
    for (const jsonMode of closing ? [] : [true, false]) {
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
    let decision = parseChatbotDecision(raw);
    const plainReply = !decision && catalog.asked ? plainAnswer(catalog.magento.products) : null;
    if (plainReply) decision = { reply: plainReply, handoff: false, reason: "Respondido sem a IA.", confidence: 1, cartAction: "none", sku: "", sector: "", showCards: false, quantity: 0 };
    if (!decision) {
      const fallback = "Não consegui responder agora. Pode repetir ou, se preferir, chamo um especialista da nossa equipe.";
      await sb.from("site_chat_messages").insert({ session_id: sessionId, store_id: store.id, role: "assistant", content: fallback, meta: { error: "sem_resposta_ia" } });
      return reply({ ok: true, session_id: sessionId, reply: fallback, handoff: false, cart: session.cart || [] }, 200, origin);
    }

    // Carrinho (mesmas validações do WhatsApp; stock sempre do Magento em tempo real).
    let cart: any[] = Array.isArray(session.cart) ? session.cart : [];
    let checkoutUrl: string | null = null;
    if (!decision.handoff && decision.cartAction === "none") {
      const known = [...faq.items.map((f) => f.a), String(store.system_prompt || ""), ...history.filter((h) => h.role === "assistant").map((h) => h.content)];
      const checked = guardPrices(decision.reply, { products: catalog.magento.products, cart, known });
      const facts = checked.reply ? guardFacts(checked.reply, { products: catalog.magento.products, links: catalog.feed.map((f) => f.link), known, customer: [...userMessages, message] }) : null;
      if (facts?.reply) decision.reply = facts.reply;
      else { decision.handoff = true; decision.reason = "Resposta da IA sem dado confirmado."; decision.reply = "Vou confirmar isso com a nossa equipe. Se quiser, deixe seu WhatsApp ou e-mail."; }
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
      let askVolt: string | null = null;
      const product = catalog.magento.products.find((p) => p.sku === decision.sku);
      const qty = decision.quantity;
      const existingItem = product ? cart.find((i) => i.sku === product.sku) : null;
      const total = qty + Number(existingItem?.quantity || 0);
      if (!Number.isInteger(qty) || qty < 1 || qty > 100) { decision.handoff = true; decision.reason = "Quantidade inválida."; }
      else if (!product?.sku) { decision.handoff = true; decision.reason = "Produto não identificado de forma inequívoca."; }
      else if (product.inStock !== true || product.stockQty === null || product.stockQty < total) { decision.handoff = true; decision.reason = "Estoque insuficiente ou não confirmado."; }
      else if (!existingItem && (askVolt = voltageAsk(product, qty, [...userMessages, message], history.filter((h) => h.role === "assistant").map((h) => h.content)))) decision.reply = askVolt;
      else {
        cart = existingItem ? cart.map((i) => i.sku === product.sku ? { ...i, quantity: total } : i) : [...cart, { sku: product.sku, name: product.name, quantity: qty, unit_price: product.price }];
        decision.reply = `Adicionei ${qty}x ${product.name}.\n\n${cartSummary(cart)}\n\nQuer acrescentar mais algum produto ou posso montar o pedido?`;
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
