import { withAuth } from "../_shared/guard.ts";
import { serve } from "https://deno.land/std@0.168.0/http/server.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
import { resolveAiRoute } from "../_shared/ai-route.ts";
import { buildCandidates, chatWithFailover } from "../_shared/ai-providers.ts";
import { addAlternatives, buildCatalogContext, catalogHandoffReason } from "../_shared/whatsapp-catalog-context.ts";
import { cartSummary, changeCart, photoHandoffReason, skuWasShown } from "../_shared/chatbot-flow.ts";
import { isUpset, missedIt, MISS_TEXT } from "../_shared/bot-care.ts";
import { afterSale, asksDiscount, cartCommand, DISCOUNT_MARK, discountText, skuIn } from "../_shared/bot-sale.ts";
import { asksHours, cartEdit, hoursText, plainAnswer } from "../_shared/bot-cart.ts";
import { helpAnswer, missingFact } from "../_shared/bot-help.ts";
import { cartChange } from "../_shared/bot-cart-run.ts";
import { productAnswer } from "../_shared/bot-product-run.ts";
import { shownSkus } from "../_shared/bot-product.ts";
import { unslang } from "../_shared/chatbot-flow.ts";
import { asksDeadline, asksFreeFreight, asksFreight, freightText, FREIGHT_NOTE, guardFacts, skuToFollow } from "../_shared/bot-close.ts";
import { asksPayment, conditions, guardPrices, paymentText, voltageAsk } from "../_shared/bot-price.ts";
import { asksBusiness, asksMath, businessText, emailAsk, emailFix, mathText, parseOffer } from "../_shared/bot-pick.ts";
import { asksInvoice, BYE, callbackAt, isCourtesy, wantsOut } from "../_shared/bot-talk.ts";
import { loadFaq, loadTeamHours, matchFaq, storeContext, teamReturns } from "../_shared/bot-knowledge.ts";
import { acceptsQuote, parseQuote, parseShoppingList, QUOTE_LIST } from "../_shared/bot-quote.ts";
import { acceptQuote, buildQuote } from "../_shared/bot-quote-run.ts";
import { searchMagentoCatalog } from "../_shared/whatsapp-magento-catalog.ts";
import { compareWithCatalog, identifyProductImage } from "../_shared/whatsapp-image-identify.ts";
import { extractCustomerContact, buildBotSystem, buildBotUserPrompt, normalizeAdReferral, findHumanHandoffRequest, parseChatbotDecision } from "../_shared/whatsapp-chatbot.ts";

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), {
  status,
  headers: { "Content-Type": "application/json" },
});

type TestMessage = { role: "user" | "assistant"; content: string };

const guardedHandler = withAuth("admin", async (req) => {
  if (req.method !== "POST") return json({ error: "Método não suportado." }, 405);

  try {
    const body = await req.json();
    const imageData = typeof body?.image === "string" && /^data:image\/(jpeg|png|webp);base64,/.test(body.image) && body.image.length < 6_000_000 ? body.image : "";
    const message = unslang(String(body?.message || "").trim().slice(0, 2000)) || (imageData ? "[imagem enviada pelo cliente]" : "");
    const systemPrompt = String(body?.system_prompt || "").trim().slice(0, 8000);
    let simCart: any[] = (Array.isArray(body?.cart) ? body.cart : []).slice(0, 30)
      .map((i: any) => ({ sku: String(i?.sku || ""), name: String(i?.name || ""), quantity: Number(i?.quantity) || 0, unit_price: Number(i?.unit_price) || 0 }))
      .filter((i: any) => i.sku && i.quantity > 0);
    const history = (Array.isArray(body?.history) ? body.history : [])
      .slice(-12)
      .map((item: TestMessage) => ({
        role: item?.role === "assistant" ? "assistant" : "user",
        content: String(item?.content || "").trim().slice(0, 2000),
      }))
      .filter((item: TestMessage) => item.content);

    if (!message) return json({ error: "Escreva uma mensagem para testar." }, 400);

    const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") || "";
    const supabaseUrl = Deno.env.get("SUPABASE_URL") || "";
    if (!serviceKey || !supabaseUrl) return json({ error: "Serviço de IA não está configurado." }, 503);

    // Leitura apenas da configuração da rota de IA. Nenhuma conversa, mensagem,
    // carrinho, pedido, inbox ou execução do chatbot é criada ou alterada.
    const sb = createClient(supabaseUrl, serviceKey);
    const route = await resolveAiRoute(sb, "copy", "openai/gpt-oss-120b");
    if (!route.apiKey) return json({ error: "Não existe uma chave de IA disponível na rota de texto." }, 503);

    // Mesmas instruções e mesmo formato de mensagem do atendimento real (somente não executa envio, gravação, carrinho ou pedido).
    const system = buildBotSystem(systemPrompt);

    // Mesmo contexto de catálogo do chatbot real (Magento em tempo real + feed XML), apenas leitura.
    let imageInfo: Awaited<ReturnType<typeof identifyProductImage>> | null = null;
    if (imageData) imageInfo = await identifyProductImage(sb, imageData, message.startsWith("[imagem") ? "" : message);
    const photoReason = imageInfo?.kind ? photoHandoffReason(imageInfo.kind) : null;
    if (photoReason) return json({ ok: true, simulated: true, persisted: false, sent_to_whatsapp: false, model: "-", provider: "-", reply: `(O atendimento real passaria para uma pessoa: ${photoReason})`, handoff: true, reason: photoReason, confidence: 1, cart_action: "none", cart: simCart, image: { ok: true, description: imageInfo!.description, error: null } });
    if (!imageData && (afterSale(message) || cartCommand(message) === "clear" || !findHumanHandoffRequest(message))) {
      const quoted = [...parseQuote([...history].reverse().find((h: TestMessage) => h.role === "assistant")?.content), ...parseOffer([...history].reverse().find((h: TestMessage) => h.role === "assistant")?.content), ...skuToFollow([...history].reverse().find((h: TestMessage) => h.role === "assistant")?.content)], list = parseShoppingList(message), until = Date.now() + 30_000;
      const direct = (reply: string, handoff = false) => json({ ok: true, simulated: true, persisted: false, sent_to_whatsapp: false, model: "-", provider: "-", reply, handoff, reason: handoff ? "Passa para uma pessoa" : "", confidence: 1, cart_action: "none", cart: simCart, catalog: { asked: true, magento_products: 0, feed_products: 0 } });
      const said = String([...history].reverse().find((h: TestMessage) => h.role === "assistant")?.content || ""), back = callbackAt(message);
      if (wantsOut(message)) return direct("(O atendimento real tiraria este cliente das mensagens automáticas e confirmaria.)");
      if (isCourtesy(message, said)) return direct(said === BYE ? "(Sem resposta: a conversa já foi encerrada.)" : BYE);
      if (back) return direct(`Combinado! Te chamo ${back.label}. ⏰ (no simulador nada é agendado)`);
      if (asksInvoice(message)) return direct("(O atendimento real buscaria a nota do pedido feito pelo telefone do cliente.)");
      const service = afterSale(message), cartAsk = cartCommand(message);
      if (service) return direct(`(Pós-venda, ${service.label}: o atendimento real localiza o pedido e passa para a equipe com os dados.)`, true);
      if (cartAsk === "clear") simCart = [];
      if (cartAsk) return direct(`${cartSummary(simCart)}\n\n${simCart.length ? "Quer mudar alguma coisa ou posso montar o pedido?" : "Qual produto você procura?"}`);
      const edit = cartEdit(message, simCart, /carrinho/i.test(said) || (simCart.length === 1 && skuIn(said) === simCart[0].sku));
      if (edit) { simCart = simCart.map((i) => (i.sku === edit.sku ? { ...i, quantity: edit.quantity } : i)).filter((i) => i.quantity > 0); return direct(`Pronto, carrinho atualizado.\n\n${cartSummary(simCart)}`); }
      if (asksHours(message) && !matchFaq(await loadFaq(sb), message).sure) { const h = await loadTeamHours(sb), text = h ? hoursText(h, teamReturns(h), /feriado/i.test(message)) : ""; if (text) return direct(text); }
      const change = await cartChange(sb, message, simCart);
      if (change?.cart) simCart = change.cart as typeof simCart;
      if (change) return direct(change.reply);
      const fix = emailFix(message), math = asksMath(message);
      if (fix && !said.includes(fix.typed)) return direct(emailAsk(fix));
      if (asksBusiness(message)) return direct(businessText);
      if (math && !math.quantity && simCart.length && simCart.every((i) => i.unit_price > 0)) return direct(mathText("Seu carrinho", simCart.reduce((s, i) => s + i.unit_price * i.quantity, 0), 1, math.times, false));
      const help = helpAnswer(message, { remind: true, bot: history.filter((h: TestMessage) => h.role === "assistant").map((h: TestMessage) => h.content) });
      if (help && !matchFaq(await loadFaq(sb), message).sure) return direct(help.handoff ? `${help.reply}(O atendimento real passaria para uma pessoa: ${help.handoff})` : help.reply, !!help.handoff);
      const storeFaq = await loadFaq(sb), missing = matchFaq(storeFaq, message).sure ? null : missingFact(message, [systemPrompt, ...storeFaq.map((f) => `${f.q} ${f.a}`)].join("\n"));
      if (missing) return direct(missing.reply);
      const about = matchFaq(await loadFaq(sb), message).sure ? null : await productAnswer(sb, { text: message, said, waitlist: true, clientSaid: [...history.filter((h: TestMessage) => h.role !== "assistant").map((h: TestMessage) => h.content), message], botSaid: history.filter((h: TestMessage) => h.role === "assistant").map((h: TestMessage) => h.content), sku: async () => skuIn([...history].reverse().find((h: TestMessage) => h.role === "assistant" && /\bSKU\b/.test(h.content))?.content), shown: async () => shownSkus(said), cart: async () => simCart });
      if (about?.cart) simCart = about.cart as typeof simCart;
      if (about) return direct(about.handoff ? `(${about.handoff} O atendimento real passaria para um vendedor.)` : about.reply, !!about.handoff);
      if ((asksFreeFreight(message) || (asksFreight(message) && !said.includes(FREIGHT_NOTE))) && !matchFaq(await loadFaq(sb), message).sure) return direct(freightText({ free: asksFreeFreight(message), date: asksDeadline(message), cart: simCart.length > 0 }));
      if (asksPayment(message) && !matchFaq(await loadFaq(sb), message).sure) return direct(paymentText("Seu carrinho", simCart.length && simCart.every((i) => i.unit_price > 0) ? simCart.reduce((s, i) => s + i.unit_price * i.quantity, 0) : null));
      if (asksDiscount(message) && history.some((h: TestMessage) => h.role === "assistant" && h.content.includes(DISCOUNT_MARK))) return direct("(Insistiu no desconto: o atendimento real passaria para um vendedor.)", true);
      if (asksDiscount(message) && simCart.length && simCart.every((i) => i.unit_price > 0)) return direct(discountText("seu carrinho", simCart.reduce((s, i) => s + i.unit_price * i.quantity, 0)));
      if (missedIt(message)) return history.some((h: TestMessage) => h.content === MISS_TEXT) ? direct("(Não entendeu duas vezes: o atendimento real passaria para uma pessoa.)", true) : direct(MISS_TEXT);
      if (isUpset(message)) return direct("(Cliente irritado: o atendimento real pede desculpas e passa para uma pessoa com prioridade.)", true);
      if (list.length > 15) return direct(`(Lista com ${list.length} itens: o atendimento real passaria para um vendedor.)`, true);
      if (quoted.length && acceptsQuote(message)) { const done = await acceptQuote(sb, quoted, simCart, until); if (done) { simCart = done.cart; return direct(done.reply); } }
      else if (list.length) { const quote = await buildQuote(sb, QUOTE_LIST, list, until); if (quote) return direct(quote); }
    }
    const faq = matchFaq(await loadFaq(sb), message);
    let catalog = await buildCatalogContext(sb, message, history.filter((h: TestMessage) => h.role !== "assistant").map((h: TestMessage) => h.content), imageInfo?.ok ? { description: imageInfo.description, queries: imageInfo.queries } : null);
    let visual: Awaited<ReturnType<typeof compareWithCatalog>>["matches"] = [];
    if (imageData && imageInfo?.ok && catalog.magento.products.length) ({ catalog, matches: visual } = await compareWithCatalog(sb, imageData, catalog, message, 14_000));
    const handoffReason = faq.sure && !catalog.magento.products.length ? null : catalogHandoffReason(catalog);
    if (faq.sure && !catalog.magento.products.length) catalog.context = "";
    const softMiss = !!handoffReason && catalog.magento.configured && catalog.magento.available;
    if (handoffReason && !softMiss) {
      // O atendimento real encaminha para uma pessoa sem chamar a IA nesses casos.
      return json({
        ok: true, simulated: true, persisted: false, sent_to_whatsapp: false,
        model: "-", provider: "-",
        reply: `(Sem resposta automática: ${handoffReason} O atendimento real encaminharia a conversa para uma pessoa.)`,
        handoff: true, reason: handoffReason, confidence: 1, cart_action: "none",
        catalog: { asked: true, magento_configured: catalog.magento.configured, magento_available: catalog.magento.available, magento_products: 0, feed_products: catalog.feed.length },
      });
    }
    // No atendimento real, a primeira busca sem resultado vira pergunta; a segunda seguida vai para uma pessoa.
    if (softMiss) catalog.context = `PRIMEIRA TENTATIVA SEM RESULTADO: nenhum produto confirmado para este pedido. Nesta resposta usa handoff=false e confidence=0.9: diz que vai procurar o item certo e faz UMA pergunta (marca, modelo, medida, uso ou uma foto). Não digas que a loja não vende.\n\n${catalog.context}`;
    else catalog = await addAlternatives(sb, catalog);
    const transcript = history.map((item: TestMessage) => `${item.role === "assistant" ? "ATENDIMENTO" : "CLIENTE"}: ${item.content}`).join("\n") || "Sem histórico.";
    // Mesma consulta de cadastro do atendimento real (somente leitura no Magento).
    let customerContext = "";
    let lookupError = "";
    const contact = extractCustomerContact([...history.filter((h: TestMessage) => h.role !== "assistant").map((h: TestMessage) => h.content), message]);
    if (contact.email) {
      try {
        const lk = await fetch(`${supabaseUrl}/functions/v1/magento-pdv`, {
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
          lookupError = String(info?.error || `HTTP ${lk.status}`).slice(0, 160);
          customerContext = "Cadastro não pôde ser consultado agora: peça para o cliente conferir o endereço no link.";
        }
      } catch (e) { lookupError = e instanceof Error ? e.message.slice(0, 160) : "falha na consulta"; customerContext = "Cadastro não pôde ser consultado agora: peça para o cliente conferir o endereço no link."; }
    }
    const userPrompt = buildBotUserPrompt({
      contactName: "cliente de teste", message, transcript, catalogContext: catalog.context, cartItems: simCart, cartStatus: simCart.length ? "active" : "vazio", customerContext,
      storeContext: storeContext(faq.items, teamReturns(await loadTeamHours(sb))),
    });
    const messages = [
      { role: "system", content: system },
      { role: "user", content: userPrompt },
    ];

    const extractText = (p: any): string => {
      const c = p?.choices?.[0]?.message?.content;
      if (typeof c === "string") return c;
      if (Array.isArray(c)) return c.map((x: any) => (typeof x === "string" ? x : x?.text || "")).join("");
      if (Array.isArray(p?.content)) return p.content.map((x: any) => x?.text || "").join("");
      return "";
    };

    // Modelo da rota primeiro (9Router) e, se falhar ou vier vazio, os demais provedores (Groq com chaves em rodízio aleatório).
    const candidates = await buildCandidates(sb, `${route.provider}/${route.model}`);
    const maxTokens = Math.max(1500, Math.min(route.maxTokens || 700, 2500));
    let raw = "";
    let usedLabel = `${route.provider}/${route.model}`;
    const errors: string[] = [];
    for (const jsonMode of [true, false]) {
      const result = await chatWithFailover(
        candidates,
        { max_tokens: maxTokens, temperature: 0.2, ...(jsonMode ? { response_format: { type: "json_object" } } : {}), messages },
        25_000,
      );
      errors.push(...result.errors);
      if (result.ok) {
        raw = extractText(result.data);
        usedLabel = result.used.id;
        if (raw.trim()) break;
        errors.push(`${result.used.name}: resposta vazia`);
      }
    }
    let decision = parseChatbotDecision(raw);
    if (!decision && raw.trim()) {
      // O modelo respondeu em texto livre (sem JSON): usa o texto como resposta do teste.
      decision = { reply: raw.trim().slice(0, 1200), handoff: false, reason: "Resposta em texto livre (fora do formato JSON).", confidence: 0.5, cartAction: "none", sku: "", quantity: 0 };
    }
    const plainReply = !decision && catalog.asked && !softMiss ? plainAnswer(catalog.magento.products) : null;
    if (plainReply) decision = { reply: plainReply, handoff: false, reason: "Respondido sem a IA.", confidence: 1, cartAction: "none", sku: "", quantity: 0 };
    if (!decision) {
      return json({ error: `Nenhum provedor de IA respondeu. Tentativas: ${errors.slice(-4).join(" | ").slice(0, 700)}` }, 502);
    }

    // Mesmas regras do atendimento real para carrinho e checkout, mas sem gravar nada (carrinho vive só no simulador).
    const products = catalog.magento.products;
    let cartNote = "", askVolt: string | null = null;
    const saidBy = (assistant: boolean) => history.filter((h: TestMessage) => (h.role === "assistant") === assistant).map((h: TestMessage) => h.content);
    if (!decision.handoff && ["none", "waitlist"].includes(decision.cartAction)) {
      const checked = guardPrices(decision.reply, { products, cart: simCart, known: [...faq.items.map((f) => f.a), systemPrompt, ...saidBy(true)] });
      const facts = checked.reply ? guardFacts(checked.reply, { products, links: catalog.feed.map((f) => f.link), known: [...faq.items.map((f) => f.a), systemPrompt, customerContext, ...saidBy(true)], customer: [...saidBy(false), message] }) : null;
      if (facts?.reply) decision.reply = facts.reply;
      else if (facts) { decision.handoff = true; decision.reason = "Resposta da IA sem dado confirmado: um vendedor precisa responder."; }
      else { decision.handoff = true; decision.reason = "Valor não confirmado no Magento: um vendedor precisa informar o preço."; }
    }
    if (!decision.handoff && ["add_item", "set_quantity", "remove_item"].includes(decision.cartAction)) {
      const action = decision.cartAction as "add_item" | "set_quantity" | "remove_item";
      const inCart = simCart.find((i) => i.sku === decision!.sku);
      const quantity = decision.quantity;
      if (action !== "add_item" && !inCart) decision.reply = `${cartSummary(simCart)}\n\nQual desses itens você quer alterar?`;
      else if (action === "remove_item") {
        simCart = changeCart(simCart, action, inCart, 0);
        decision.reply = `Pronto, tirei ${inCart.name}.\n\n${cartSummary(simCart)}`;
      } else {
        let product = products.find((x) => x.sku === decision!.sku) || null;
        if (!product && skuWasShown(decision.sku, transcript, simCart)) product = (await searchMagentoCatalog(sb, decision.sku)).products.find((x) => x.sku === decision!.sku) || null;
        const total = action === "add_item" ? quantity + Number(inCart?.quantity || 0) : quantity;
        if (!Number.isInteger(quantity) || quantity < 1 || quantity > 100) {
          decision.handoff = true; decision.reason = "Quantidade inválida. É necessária confirmação do cliente.";
        } else if (!product) {
          decision.handoff = true; decision.reason = "Produto não identificado de forma inequívoca no catálogo Magento.";
        } else if (product.inStock === false) {
          decision.reply = `${product.name} (SKU ${product.sku}) está sem estoque no momento.\n\nQuer que eu te avise por aqui assim que chegar, ou prefere ver uma opção parecida?`;
        } else if (product.inStock !== true || product.stockQty === null || product.stockQty < total) {
          decision.handoff = true; decision.reason = "Stock insuficiente ou não confirmado pelo Magento.";
        } else if (action === "add_item" && !inCart && (askVolt = voltageAsk(product, quantity, [...saidBy(false), message], saidBy(true)))) {
          decision.reply = askVolt;
        } else {
          simCart = changeCart(simCart, action, product, quantity);
          decision.reply = `${action === "add_item" ? `Adicionei ${quantity}x ${product.name}.` : `Pronto, agora são ${quantity}x ${product.name}.`}\n\n${cartSummary(simCart)}\n\nQuer acrescentar mais algum produto ou posso montar o pedido?`;
          cartNote = "Carrinho simulado atualizado (nada foi gravado).";
        }
      }
    }
    if (!decision.handoff && decision.cartAction === "checkout") {
      if (!simCart.length) {
        decision.reply = "Ainda não há produtos no seu carrinho. Diga qual produto e quantidade deseja adicionar.";
      } else if (!contact.email) {
        decision.reply = "Para montar seu pedido, me informe o e-mail do seu cadastro na loja (o mesmo que você usa no site). Assim deixo o carrinho pronto na sua conta e você só entra, confere o frete e finaliza o pagamento.";
      } else {
        // IGUAL AO REAL: cria de verdade o carrinho na conta Magento do cliente e a proposta no PDV (origem whatsapp, conversa de teste).
        const { data: anyInbox } = await sb.from("whatsapp_inboxes").select("organization_id").limit(1).maybeSingle();
        const simConversationId = /^[0-9a-f-]{36}$/i.test(String(body?.sim_id || "")) ? String(body.sim_id) : crypto.randomUUID();
        const checkoutResponse = await fetch(`${supabaseUrl}/functions/v1/magento-pdv`, {
          method: "POST",
          headers: { Authorization: `Bearer ${serviceKey}`, apikey: serviceKey, "Content-Type": "application/json" },
          body: JSON.stringify({
            action: "create_whatsapp_checkout_link",
            whatsapp_conversation_id: simConversationId,
            organization_id: anyInbox?.organization_id,
            customer: { name: "Cliente de teste (simulador)", phone: "5500000000000", email: contact.email, address_data: contact.postcode ? { postcode: contact.postcode } : undefined },
            items: simCart.map((i) => ({ sku: i.sku, name: i.name, quantity: i.quantity })),
          }),
          signal: AbortSignal.timeout(30000),
        });
        const checkout: any = await checkoutResponse.json().catch(() => ({}));
        if (!checkoutResponse.ok || !checkout?.ok || !checkout?.checkout_url) {
          decision.handoff = true;
          decision.reason = `Falha ao criar o checkout no Magento: ${String(checkout?.error || checkoutResponse.status).slice(0, 200)}`;
        } else {
          decision.reply = `Pronto! Deixei seu carrinho montado na loja (produtos: ${simCart.map((i) => `${i.quantity}x ${i.name}`).join(", ")}). Subtotal: ${Number(checkout.total_value).toLocaleString("pt-BR", { style: "currency", currency: "BRL" })} a prazo, sem o frete: ${conditions(Number(checkout.total_value))}.

É só entrar com o seu login por este link seguro, conferir o endereço, escolher o frete e finalizar o pagamento: ${checkout.checkout_url}

O pedido só é considerado pago após a confirmação da loja.`;
          cartNote = "Checkout REAL criado no Magento/PDV (conta do e-mail informado).";
        }
      }
    }

    const handoffTerm = findHumanHandoffRequest(message);
    const handoff = decision.handoff || Boolean(handoffTerm);
    return json({
      ok: true,
      simulated: true,
      persisted: Boolean(cartNote.includes("REAL")),
      sent_to_whatsapp: false,
      model: usedLabel,
      provider: usedLabel.split("/")[0],
      reply: decision.reply || "Não foi possível gerar uma resposta.",
      handoff,
      reason: handoffTerm ? "Pedido de atendimento humano identificado." : decision.reason,
      confidence: decision.confidence,
      cart_action: decision.cartAction || "none",
      cart: simCart,
      cart_note: cartNote,
      customer: customerContext ? customerContext.split(".")[0] + (lookupError ? ` (erro: ${lookupError})` : "") : null,
      image: imageInfo ? { ok: imageInfo.ok, description: imageInfo.description + (visual.length ? `. Comparação com as fotos da loja: ${visual.map((v) => `${v.sku} ${v.match}`).join(", ")}` : ""), error: imageInfo.error || null } : null,
      catalog: { asked: catalog.asked, magento_products: catalog.magento.products.length, feed_products: catalog.feed.length },
    });
  } catch (error) {
    console.error("[whatsapp-chatbot-test]", error);
    return json({ error: error instanceof Error ? error.message : "Falha ao executar a simulação." }, 500);
  }
});

// Captura também falhas que ocorram dentro do guard (antes de o handler ser chamado),
// para que o simulador nunca esconda a causa real atrás de um HTTP 500 vazio.
serve(async (req: Request) => {
  try {
    return await guardedHandler(req);
  } catch (error) {
    console.error("[whatsapp-chatbot-test] falha antes do handler:", error);
    return json({
      error: error instanceof Error ? error.message : "Falha de autenticação ou inicialização da função.",
      stage: "guard_or_initialization",
    }, 500);
  }
});
