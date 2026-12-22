// Chat de vendas com IA para o site (Magento/Hyvä). Endpoint PÚBLICO (chamado pelo navegador do cliente da loja):
// a chave pública identifica a loja, a origem do pedido é validada contra as origens permitidas da loja,
// e tudo o que é sensível (Magento, IA) fica só no servidor. Reaproveita o mesmo cérebro do chatbot do WhatsApp.
import { serve } from "https://deno.land/std@0.168.0/http/server.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
import { resolveAiRoute } from "../_shared/ai-route.ts";
import { buildCandidates, chatWithFailover } from "../_shared/ai-providers.ts";
import { asksHours, cartEdit, hoursText, plainAnswer, savedText, wantsNotice, wantsSaved } from "../_shared/bot-cart.ts";
import { cartChange, freshCart } from "../_shared/bot-cart-run.ts";
import { helpAnswer, isGreeting, missingFact, welcomeBack } from "../_shared/bot-help.ts";
import { productAnswer } from "../_shared/bot-product-run.ts";
import { shownSkus } from "../_shared/bot-product.ts";
import { asksContact, CONTACT_ASK, leadText, NOTICE_ASK, noticeText, phoneIn, serviceText, withContact } from "../_shared/bot-lead.ts";
import { saveSiteLead, saveSiteNotice } from "../_shared/site-lead.ts";
import { isUpset, missedIt, MISS_REASON, MISS_TEXT } from "../_shared/bot-care.ts";
import { wantsOut, asksInvoice, BYE, isCourtesy } from "../_shared/bot-talk.ts";
import { answerAboutOrder, answerInvoice } from "../_shared/order-lookup.ts";
import { asksAboutOrder, asksOrderNumber, WHERE_NUMBER, ORDER_ASK, orderNumbers } from "../_shared/order-status.ts";
import { unslang } from "../_shared/chatbot-flow.ts";
import { asksDeadline, asksFreeFreight, asksFreight, freightText, FREIGHT_NOTE, guardFacts, siblingText, skuToFollow, wantsCheckout, wantsVoltage } from "../_shared/bot-close.ts";
import { productUrl, siblingInVoltage } from "../_shared/bot-sibling.ts";
import { asksPayment, conditions, guardPrices, paymentText, voltageAsk } from "../_shared/bot-price.ts";
import { asksBusiness, asksMath, businessData, BUSINESS_ASK, businessText, clientTexts, emailAsk, emailFix, mathText, parseOffer } from "../_shared/bot-pick.ts";
import { afterSale, asksDiscount, cartCommand, DISCOUNT_MARK, discountText, skuIn } from "../_shared/bot-sale.ts";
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

    const typed0 = String(body?.message || "").trim().slice(0, MAX_MESSAGE), message = unslang(typed0);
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

    const { data: past } = await sb.from("site_chat_messages").select("role, content, meta").eq("session_id", sessionId).order("id", { ascending: false }).limit(12);
    const history = (past || []).reverse() as { role: "user" | "assistant"; content: string; meta?: any }[];
    await sb.from("site_chat_messages").insert({ session_id: sessionId, store_id: store.id, role: "user", content: typed0, meta: { page_url: pageUrl, sku: pageSku || null } });

    // Mesmas respostas diretas do WhatsApp: contas e condições feitas pelo sistema, sem depender da IA.
    const faqList = await loadFaq(sb), faq = matchFaq(faqList, message);
    const said = String([...history].reverse().find((h) => h.role === "assistant")?.content || "");
    let cartNow: any[] = Array.isArray(session.cart) ? session.cart : [], cartNote = "";
    const aboutCart = !!cartCommand(message) || !!asksDiscount(message) || !!asksMath(message) || asksPayment(message) || wantsCheckout(message, said, !!extractCustomerContact([message]).email, history.filter((h) => h.role === "assistant").map((h) => h.content));
    if (cartNow.length && (aboutCart || isGreeting(message) || wantsSaved(message))) { const fresh = await freshCart(sb, cartNow); cartNow = fresh.items; session.cart = cartNow; cartNote = fresh.note ? `${fresh.note}\n\n` : ""; }
    const cartTotal = cartNow.length && cartNow.every((i) => Number(i.unit_price) > 0) ? cartNow.reduce((s, i) => s + Number(i.unit_price) * Number(i.quantity), 0) : 0;
    const orgOf = async (): Promise<string | null> => store.organization_id || (await sb.from("whatsapp_inboxes").select("organization_id").limit(1).maybeSingle()).data?.organization_id || null;
    const lastReason = String([...history].reverse().find((h) => h.role === "assistant" && h.meta?.handoff)?.meta?.reason || "");
    const leadPhone = String([...history].reverse().find((h) => h.meta?.lead_phone)?.meta?.lead_phone || "");
    /** Entrega o contato à equipe. false = não foi possível registrar (o cliente é avisado). */
    const sendLead = async (phone: string, reason: string, sector = ""): Promise<boolean> => {
      try {
        // Chat público: limite por loja para ninguém encher a fila da equipe.
        const { count: many } = await sb.from("site_chat_messages").select("id", { count: "exact", head: true }).eq("store_id", store.id).not("meta->>lead_phone", "is", null).gte("created_at", since);
        if ((many || 0) >= 40) throw new Error("limite de contatos por hora");
        await saveSiteLead(sb, await orgOf(), {
          phone, reason, sector, cart: cartNow, email: extractCustomerContact([...history.filter((h) => h.role === "user").map((h) => h.content), message]).email || session.contact_email, pageUrl,
          transcript: [...history.map((h) => `${h.role === "assistant" ? "ROBÔ" : "CLIENTE"}: ${h.content.slice(0, 300)}`), `CLIENTE: ${message.slice(0, 500)}`].slice(-10).join("\n"),
        });
        return true;
      } catch (e) { console.error("[site-chat] contato:", e); return false; }
    };
    const answer = async (text: string, o: { cart?: any[]; handoff?: boolean; reason?: string; sector?: string; lead?: string } = {}) => {
      const next = o.cart || cartNow, email = emailFix(message) ? null : extractCustomerContact([message]).email;
      if (o.handoff && !o.lead) text = withContact(text, !!leadPhone && await sendLead(leadPhone, o.reason || "", o.sector));
      await sb.from("site_chat_messages").insert({ session_id: sessionId, store_id: store.id, role: "assistant", content: text, meta: { handoff: !!o.handoff, reason: o.reason || "", direct: true, ...(o.sector ? { sector: o.sector } : {}), ...(o.lead ? { lead_phone: o.lead } : {}) } });
      await sb.from("site_chat_sessions").update({
        cart: next, handoff: !!o.handoff || session.handoff, last_at: new Date().toISOString(), messages_count: (session.messages_count || 0) + 2, page_url: pageUrl || session.page_url || null,
        ...(email ? { contact_email: email } : {}),
      }).eq("id", sessionId);
      return reply({ ok: true, session_id: sessionId, reply: text, handoff: !!o.handoff, cart: next }, 200, origin);
    };
    let lastSku = skuIn([...history].reverse().find((h) => h.role === "assistant" && /\bSKU\b/.test(h.content))?.content) || pageSku;
    // Mudou de página: "esse produto" é o que o cliente está vendo agora.
    // Vale até o robô falar de um produto depois da troca.
    const turns = history.map((h, i) => ({ i, h })), pages = turns.filter((x) => x.h.role === "user" && x.h.meta?.sku);
    const before = [...pages].reverse().find((x) => x.h.meta.sku !== pageSku), movedAt = before ? turns.find((x) => x.i > before.i && x.h.role === "user")?.i ?? history.length : -1;
    if (pageSku && before && !turns.some((x) => x.i > movedAt && x.h.role === "assistant" && skuIn(x.h.content))) lastSku = pageSku;
    const lastProduct = async () => lastSku ? (await searchMagentoCatalog(sb, lastSku)).products.find((p) => p.sku === lastSku && p.price && p.inStock === true) || null : null;
    const seller = `Vou chamar um vendedor da nossa equipe. ${CONTACT_ASK}.`;

    // WhatsApp do cliente: vai para a fila da equipe ou para a lista de espera.
    const phone = phoneIn(message, asksContact(said) || said.includes("Se o número estiver errado"));
    if (phone) {
      const wait = said.includes(NOTICE_ASK) && lastSku ? (await searchMagentoCatalog(sb, lastSku)).products.find((p) => p.sku === lastSku) : null;
      if (wait) {
        try { await saveSiteNotice(sb, await orgOf(), phone, wait); return await answer(noticeText(phone, wait.name), { lead: phone }); }
        catch (e) { console.error("[site-chat] aviso de estoque:", e); return await answer("Não consegui registrar o aviso agora. Pode me mandar o número de novo daqui a pouco?"); }
      }
      const service = afterSale(message), last = [...history].reverse().find((h) => h.meta?.handoff)?.meta;
      const reason = service ? `Pós-venda: ${service.label}` : said.includes(BUSINESS_ASK) ? "Compra para empresa" : lastReason || "Cliente pediu contato";
      if (!await sendLead(phone, reason, service ? "SAC" : last?.sector || "")) return await answer("Tive um problema para registrar seu contato agora. Pode tentar de novo em alguns minutos?");
      return await answer(leadText(phone, teamReturns(await loadTeamHours(sb))), { handoff: true, reason, lead: phone });
    }
    // Troca, defeito, cancelamento e endereço: antes do pedido de atendente, para a equipe saber o motivo.
    const service = afterSale(message);
    if (service) return await answer(leadPhone ? "Entendi, vamos resolver." : serviceText(service), { handoff: true, reason: `Pós-venda: ${service.label}`, sector: "SAC" });
    if (wantsOut(message)) return await answer("Este chat do site não manda mensagens automáticas. 😊\n\nSe você recebe nossos avisos no WhatsApp, responda *sair* por lá que eles param na hora.");
    const wanted = findHumanHandoffRequest(message);
    if (wanted) return await answer("Claro! Vou chamar uma pessoa da nossa equipe.", { handoff: true, reason: `Pediu atendimento (${wanted})` });
    if (isUpset(message)) return await answer("Sinto muito por isso. Vou passar para uma pessoa da nossa equipe resolver com você.", { handoff: true, reason: "🔴 Cliente irritado", sector: "SAC" });
    if (missedIt(message)) return history.some((h) => h.content === MISS_TEXT) ? await answer("Desculpe por não ter entendido. Vou chamar uma pessoa da nossa equipe.", { handoff: true, reason: MISS_REASON }) : await answer(MISS_TEXT);
    if (isGreeting(message) && cartNow.length && !/carrinho/i.test(said)) return await answer(welcomeBack(`${cartNote}${cartSummary(cartNow)}`));
    if (wantsSaved(message) && cartNow.length) return await answer(savedText(`${cartNote}${cartSummary(cartNow)}`));
    const help = faq.sure ? null : helpAnswer(message, { remind: false, bot: history.filter((h) => h.role === "assistant").map((h) => h.content) });
    if (help) return await answer(help.reply.trim(), help.handoff ? { handoff: true, reason: help.handoff, sector: help.sector } : {});
    const missing = faq.sure ? null : missingFact(message, [String(store.system_prompt || ""), ...faqList.map((f) => `${f.q} ${f.a}`)].join("\n"));
    if (missing) return await answer(missing.reply, { reason: missing.reason });
    if (isCourtesy(message, said)) return await answer(BYE);

    const cartAsk = cartCommand(message), fix = emailFix(message);
    if (cartAsk === "clear") return await answer("Pronto, esvaziei seu carrinho.\n\nQuer procurar outro produto?", { cart: [] });
    if (cartAsk) return await answer(cartNow.length ? `${cartNote}${cartSummary(cartNow)}\n\nQuer mudar alguma coisa ou posso montar o pedido?` : "Seu carrinho está vazio por aqui. 🛒\n\nQual produto você procura?");
    const edit = cartEdit(message, cartNow, /carrinho/i.test(said) || (cartNow.length === 1 && skuIn(said) === cartNow[0].sku)), item = edit && cartNow.find((i) => i.sku === edit.sku);
    if (edit && item) {
      const p = edit.quantity > item.quantity ? (await searchMagentoCatalog(sb, edit.sku)).products.find((x) => x.sku === edit.sku) : null;
      if (edit.quantity > item.quantity && (p?.inStock !== true || Number(p.stockQty) < edit.quantity)) return await answer(`Preciso confirmar essa quantidade. ${seller}`, { handoff: true, reason: `Quantidade grande: ${edit.quantity}x ${item.name} (SKU ${item.sku})` });
      const after = changeCart(cartNow, edit.quantity ? "set_quantity" : "remove_item", { sku: item.sku, name: item.name, price: p?.price }, edit.quantity);
      return await answer(`${edit.quantity ? `Pronto, agora são ${edit.quantity}x ${item.name}.` : `Pronto, tirei ${item.name}.`}\n\n${cartSummary(after)}\n\n${after.length ? "Quer mudar mais alguma coisa ou posso montar o pedido?" : "Quer que eu procure outro produto para você?"}`, { cart: after });
    }
    const change = faq.sure ? null : await cartChange(sb, message, cartNow);
    if (change) return await answer(change.reply, { cart: change.cart });
    // Pedido e nota fiscal: no site não há telefone confirmado, então só com o número E o e-mail da compra.
    const wasAsked = said.includes(ORDER_ASK), mine = [...history.filter((h) => h.role === "user").slice(-3).map((h) => h.content), message], typed = extractCustomerContact([message]).email || orderNumbers(message).length > 0;
    const invoice = asksInvoice(message) || (wasAsked && typed && mine.some(asksInvoice));
    if (!fix && (invoice || asksAboutOrder(message) || (wasAsked && typed))) {
      const text = mine.join("\n"), mail = extractCustomerContact(mine).email || "";
      if (!mail || !orderNumbers(text).length) return await answer(`${asksOrderNumber(message) ? WHERE_NUMBER : ""}${ORDER_ASK}, por favor. 😊`);
      const guest = { id: sessionId, contact_phone: "" };
      if (invoice) {
        const nf = await answerInvoice(sb, guest, text, mail).catch((e) => { console.error("[site-chat] nota fiscal:", e); return null; });
        if (nf?.kind === "found") return await answer(nf.text);
        if (nf?.kind === "no_key") return await answer("A nota desse pedido ainda não está disponível por aqui. Vou pedir para a equipe.", { handoff: true, reason: `Pediu a nota fiscal do pedido ${nf.order} e a chave não está no Magento.`, sector: "financeiro" });
      } else {
        const found = await answerAboutOrder(sb, guest, text, mail, 25_000);
        if (found.kind === "found") return await answer(found.text);
      }
      if (!history.some((h) => h.content.startsWith("Não localizei um pedido"))) return await answer(`Não localizei um pedido com esse número e esse e-mail. ${ORDER_ASK}, conferindo se estão iguais aos da confirmação.`);
      return await answer("Vou pedir para a equipe conferir seu pedido.", { handoff: true, reason: "Pedido não localizado com os dados informados.", sector: "SAC" });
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
      if (wantsNotice(message) && lastSku) {
        const p = (await searchMagentoCatalog(sb, lastSku)).products.find((x) => x.sku === lastSku);
        if (p?.inStock === false) return await answer(`${NOTICE_ASK} e eu te chamo assim que ${p.name} (SKU ${p.sku}) voltar ao estoque. 🔔`);
      }
      const about = await productAnswer(sb, { text: message, sku: async () => lastSku, said, page: pageSku, waitlist: true, clientSaid: [...history.filter((h) => h.role === "user").map((h) => h.content), message], botSaid: history.filter((h) => h.role === "assistant").map((h) => h.content), shown: async () => shownSkus(said), cart: async () => cartNow });
      if (about?.handoff) return await answer(`Preciso confirmar essa quantidade. ${seller}`, { handoff: true, reason: about.handoff });
      if (about) return await answer(about.reply, { cart: about.cart });
      if ((asksFreeFreight(message) || (asksFreight(message) && !said.includes(FREIGHT_NOTE)))) return await answer(freightText(cartNow.length ? { cart: true, date: asksDeadline(message), free: asksFreeFreight(message) } : { free: asksFreeFreight(message), date: asksDeadline(message), link: await productUrl(sb, lastSku) }));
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
      const facts = checked.reply ? guardFacts(checked.reply, { products: catalog.magento.products, links: catalog.feed.map((f) => f.link), known: [...known, customerContext], customer: [...userMessages, message] }) : null;
      if (facts?.reply) decision.reply = facts.reply;
      else { decision.handoff = true; decision.reason = "Resposta da IA sem dado confirmado."; decision.reply = "Vou confirmar isso com a nossa equipe."; }
    }
    if (!decision.handoff && decision.cartAction === "waitlist") {
      const p = catalog.magento.products.find((x) => x.sku === (decision!.sku || lastSku)) || (catalog.magento.products.length === 1 ? catalog.magento.products[0] : null);
      if (p) decision.reply = `${p.name} (SKU ${p.sku}) está sem estoque no momento. ${NOTICE_ASK} e eu te chamo assim que voltar. 🔔`;
      else { decision.handoff = true; decision.reason = "Cliente quer ser avisado quando um produto voltar."; decision.reply = "Vou pedir para a equipe acompanhar isso para você."; }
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
    const finalText = handoff
      ? withContact(decision.reply || "Vou chamar um especialista da nossa equipe para te ajudar com isso.", !!leadPhone && await sendLead(leadPhone, decision.reason))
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
