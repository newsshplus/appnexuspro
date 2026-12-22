import { withAuth } from "../_shared/guard.ts";
import { serve } from "https://deno.land/std@0.168.0/http/server.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
import { getInboxSecrets } from "../_shared/inbox-secrets.ts";
import { resolveAiRoute } from "../_shared/ai-route.ts";
import { buildCandidates, chatWithFailover } from "../_shared/ai-providers.ts";
import { HANDOFF_NOTICE, adImageUrl, audioNote, captionOf, cartSummary, changeCart, isMediaRead, lastBurst, photoHandoffReason, photoNote, pickCatalogText, searchableText, skuWasShown, withoutAdBlock } from "../_shared/chatbot-flow.ts";
import { accessoriesFor, accessoriesText } from "../_shared/accessories.ts";
import { asksPayLink, isUpset, missedIt, MISS_REASON, MISS_TEXT, PRIORITY, QUEUE_NOTICE, queueText, repeatsItself, saysDone, saysPaid, wantsBot } from "../_shared/bot-care.ts";
import { asksInvoice, BYE, callbackAt, isCourtesy, isSticker, isUnreadable, knownCustomer, wantsBack, wantsOut } from "../_shared/bot-talk.ts";
import { afterSale, afterSaleReply, asksDiscount, cartCommand, DISCOUNT_MARK, discountText, pointedText, quotedNote, skuIn } from "../_shared/bot-sale.ts";
import { asksBusiness, asksMath, businessData, BUSINESS_ASK, businessText, clientTexts, emailAsk, emailFix, mathText, parseOffer, pickedIndex, productLink, withLink } from "../_shared/bot-pick.ts";
import { asksPayment, comparedIndexes, conditions, guardPrices, paymentText, voltageAsk } from "../_shared/bot-price.ts";
import { asksDeadline, asksFreeFreight, asksFreight, freightText, FREIGHT_NOTE, guardFacts, siblingText, skuToFollow, wantsCheckout, wantsVoltage } from "../_shared/bot-close.ts";
import { productUrl, siblingInVoltage } from "../_shared/bot-sibling.ts";
import { asksHours, cartEdit, hoursText, plainAnswer, savedText, wantsNotice, wantsSaved } from "../_shared/bot-cart.ts";
import { cartChange, freshCart } from "../_shared/bot-cart-run.ts";
import { helpAnswer, isGreeting, missingFact, welcomeBack } from "../_shared/bot-help.ts";
import { productAnswer } from "../_shared/bot-product-run.ts";
import { photoText, shownSkus } from "../_shared/bot-product.ts";
import { assignHandoff } from "../_shared/handoff-assign.ts";
import { fetchCnpjInfo } from "../_shared/cnpj.ts";
import { loadQuoted } from "../_shared/quoted-message.ts";
import { clearReminder, setReminder } from "../_shared/bot-reminder.ts";
import { addOptout, removeOptout } from "../_shared/customer-target.ts";
import { loadFaq, loadTeamHours, matchFaq, storeContext, teamReturns } from "../_shared/bot-knowledge.ts";
import { acceptsQuote, asksReorder, parseQuote, parseShoppingList, QUOTE_AGAIN, QUOTE_LIST } from "../_shared/bot-quote.ts";
import { acceptQuote, buildQuote } from "../_shared/bot-quote-run.ts";
import { answerAboutOrder, answerInvoice, lastOrderItems, orderForService } from "../_shared/order-lookup.ts";
import { ORDER_ASK, asksAboutOrder, asksOrderNumber, WHERE_NUMBER, phoneKey } from "../_shared/order-status.ts";
import { loadMedia, toDataUrl, transcribeAudio } from "../_shared/whatsapp-media.ts";
import { isCatalogQuestion, searchMagentoCatalog } from "../_shared/whatsapp-magento-catalog.ts";
import { sendWhatsAppMessage } from "../_shared/whatsapp-provider.ts";
import { adReferralProduct, buildBotSystem, buildBotUserPrompt, canAutoReply, extractCustomerContact, findHumanHandoffRequest, parseChatbotDecision } from "../_shared/whatsapp-chatbot.ts";
import { compareWithCatalog, identifyAdProduct, identifyProductImage, type ImageIdentification } from "../_shared/whatsapp-image-identify.ts";
import { addAlternatives, buildCatalogContext, catalogHandoffReason, compareContext, skuFromLink } from "../_shared/whatsapp-catalog-context.ts";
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
  const { data: recent } = await sb.from("whatsapp_messages").select("content").eq("conversation_id", conversation.id)
    .eq("direction", "in").order("created_at", { ascending: false }).limit(8);
  await assignHandoff(sb, inboxId, conversation.id, reason, [sourceText, ...(recent || []).map((m: any) => String(m.content || ""))].join(" \n "), sectorName);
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

/** Envia um texto do robô e grava na conversa. Devolve o id da mensagem, ou null se o envio foi recusado. */
async function say(sb: any, inbox: any, conversation: any, content: string): Promise<string | null> {
  const r = await sendWhatsAppMessage({ provider: inbox.provider, inbox: { evolution_api_url: inbox.evolution_api_url, instance_name: inbox.instance_name }, secrets: await getInboxSecrets(sb, inbox), phone: conversation.contact_phone, content });
  if (!r.ok) return null;
  const d: any = await r.json().catch(() => ({}));
  const { data } = await sb.from("whatsapp_messages").insert({
    conversation_id: conversation.id, inbox_id: inbox.id, organization_id: inbox.organization_id, direction: "out", content, status: "sent",
    external_message_id: String(d?.messages?.[0]?.id || d?.key?.id || d?.data?.key?.id || "") || null, sent_by: null,
  }).select("id").single();
  return data?.id || "";
}

/** Foto do produto no formato de cada API. false = não saiu; quem chama manda o link. */
async function sendPhoto(sb: any, inbox: any, conversation: any, c: { sku: string; imageUrl: string; title: string; body: string; link: string }): Promise<boolean> {
  try {
    const text = `*${c.title}*\n${c.body}`, carousel = ["astracall_api", "chcall_api"].includes(inbox.provider);
    const r = await sendWhatsAppMessage({
      provider: inbox.provider, inbox: { evolution_api_url: inbox.evolution_api_url, instance_name: inbox.instance_name }, secrets: await getInboxSecrets(sb, inbox), phone: conversation.contact_phone, content: `${text}\n${c.link}`,
      interactive: carousel ? { kind: "carousel", body: "Olha ele aqui 👇", cards: [{ imageUrl: c.imageUrl, title: c.title, body: c.body, buttons: [{ id: "ver:" + c.sku, text: "Ver produto", type: "cta_url", value: c.link }, { id: "quero:" + c.sku, text: "Quero este", type: "quick_reply" }] }] }
        : { kind: "product", body: text, url: c.link, imageUrl: c.imageUrl, buttonText: "Ver produto" },
    });
    if (!r.ok) return false;
    const d: any = await r.json().catch(() => ({}));
    await sb.from("whatsapp_messages").insert({
      conversation_id: conversation.id, inbox_id: inbox.id, organization_id: inbox.organization_id, direction: "out", content: `${text}\n${c.link}`, status: "sent", sent_by: null, media_type: "image", media_url: c.imageUrl,
      external_message_id: String(d?.messages?.[0]?.id || d?.key?.id || d?.data?.key?.id || "") || null,
    });
    return true;
  } catch (e) { console.error("[whatsapp-chatbot] foto:", e); return false; }
}

/** Avisa o cliente que uma pessoa vai continuar (antes a conversa ficava em silêncio). Falha aqui não desfaz a transferência. */
async function tellHandoff(sb: any, inbox: any, conversation: any, sector: string, prefix = "") {
  try {
    const returns = teamReturns(await loadTeamHours(sb));
    const content = `${prefix}${sector ? `Já estou passando seu atendimento para a nossa equipe (${sector})` : HANDOFF_NOTICE}. ${returns ? `Nosso atendimento volta ${returns} e sua mensagem já está na fila.` : "Um atendente continua com você por aqui assim que possível. 😊"}`;
    const secrets = await getInboxSecrets(sb, inbox);
    const r = await sendWhatsAppMessage({ provider: inbox.provider, inbox: { evolution_api_url: inbox.evolution_api_url, instance_name: inbox.instance_name }, secrets, phone: conversation.contact_phone, content });
    if (!r.ok) return;
    const d: any = await r.json().catch(() => ({}));
    await sb.from("whatsapp_messages").insert({
      conversation_id: conversation.id, inbox_id: inbox.id, organization_id: inbox.organization_id, direction: "out", content, status: "sent",
      external_message_id: String(d?.messages?.[0]?.id || d?.key?.id || d?.data?.key?.id || "") || null, sent_by: null,
    });
  } catch (e) { console.error("[whatsapp-chatbot] aviso de transferência:", e); }
}

/** Está na fila e ninguém assumiu: avisa uma vez que não foi esquecido e, se o cliente quiser, o robô volta a atender. */
async function waitingInQueue(sb: any, inbox: any, conversation: any, inbound: any) {
  const since = Date.parse(conversation.handoff_requested_at || "") || 0;
  const quiet = { ok: true, skipped: "human_owned" };
  // Reclamação e pedido de atendente continuam com uma pessoa.
  const offer = !/PRIORIDADE|^Pedido de atendimento humano|comprovante|nota fiscal|documento|defeito|P[oó]s-venda|j[aá] pagou/i.test(conversation.handoff_reason || "");
  const recent = async () => (await sb.from("whatsapp_messages").select("id, direction, content, sent_by, created_at").eq("conversation_id", conversation.id).order("created_at", { ascending: false }).limit(30)).data || [];
  const noticed = (rows: any[]) => rows.some((m) => m.direction === "out" && Date.parse(m.created_at) >= since && String(m.content || "").startsWith(QUEUE_NOTICE));
  if (offer && wantsBot(inbound.content) && noticed(await recent())) {
    const now = new Date().toISOString();
    // Só se ninguém assumiu neste meio-tempo.
    const { data: back, error } = await sb.from("whatsapp_conversations").update({ handoff_status: "resolved", handoff_resolved_at: now, in_pool: false })
      .eq("id", conversation.id).eq("handoff_status", "pending").is("assigned_to", null).select("id");
    if (error) throw new Error("Não foi possível retomar o robô: " + error.message);
    if (!back?.length) return quiet;
    await sb.from("whatsapp_handoff_events").insert({ organization_id: conversation.organization_id, inbox_id: inbox.id, conversation_id: conversation.id, event_type: "resumed", reason: "O cliente escolheu continuar com o robô enquanto esperava." });
    await say(sb, inbox, conversation, "Combinado, sigo com você por aqui! 😊\n\nO que você precisa?");
    return { ok: true, sent: true, queue: "resumed" };
  }
  if (Date.now() - since < 10 * 60_000) return quiet;
  await wait(3500);
  const rows = await recent();
  if (rows[0]?.id !== inbound.id || noticed(rows) || rows.some((m: any) => m.direction === "out" && m.sent_by && Date.parse(m.created_at) >= since)) return quiet;
  const { data: now } = await sb.from("whatsapp_conversations").select("assigned_to, handoff_status, status").eq("id", conversation.id).maybeSingle();
  if (now?.status !== "open" || now.assigned_to || now.handoff_status !== "pending") return quiet;
  await say(sb, inbox, conversation, queueText(teamReturns(await loadTeamHours(sb)), offer));
  return { ok: true, sent: true, queue: "noticed" };
}

/** Primeira busca sem resultado: o robô pergunta mais um detalhe; na segunda seguida, passa para uma pessoa. */
const SOFT_MISS = "Produto não localizado: o robô pediu mais detalhes.";
/** Tempo máximo do atendimento: o servidor corta a função perto de 60 s. */
const BUDGET_MS = 52_000;
/** Tipos de foto que valem uma busca no catálogo. */
const SHOWS_PRODUCT = ["produto", "etiqueta", "print"];
const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));

serve(withAuth("user", async (req) => {
  if (req.method !== "POST") return json({ error: "Método não suportado." }, 405);

  const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") || "";
  const token = (req.headers.get("Authorization") || "").replace(/^Bearer\s+/i, "").trim();
  if (!serviceKey || token !== serviceKey) return json({ error: "Apenas chamadas internas são permitidas." }, 403);

  let runId = "";
  const startedAt = Date.now();
  const left = () => BUDGET_MS - (Date.now() - startedAt);
  let customerAnswered = false;
  let rescue: { sb: any; inbox: any; conversation: any } | null = null;
  try {
    const { inbox_id, conversation_id, inbound_message_id } = await req.json();
    if (!inbox_id || !conversation_id || !inbound_message_id) {
      return json({ error: "inbox_id, conversation_id e inbound_message_id são obrigatórios." }, 400);
    }

    const sb = createClient(Deno.env.get("SUPABASE_URL")!, serviceKey);
    const [{ data: inbox }, { data: conversation }, { data: inbound }] = await Promise.all([
      sb.from("whatsapp_inboxes").select("id, organization_id, provider, evolution_api_url, instance_name, bot_enabled, bot_system_prompt").eq("id", inbox_id).maybeSingle(),
      sb.from("whatsapp_conversations").select("id, inbox_id, organization_id, contact_phone, contact_name, assigned_to, status, bot_paused_until, handoff_status, handoff_reason, handoff_requested_at").eq("id", conversation_id).eq("inbox_id", inbox_id).maybeSingle(),
      sb.from("whatsapp_messages").select("id, direction, content, media_type, media_url, created_at").eq("id", inbound_message_id).eq("conversation_id", conversation_id).maybeSingle(),
    ]);

    if (!inbox || !conversation || !inbound || inbound.direction !== "in") return json({ error: "Evento de entrada inválido." }, 404);
    if (!inbox.bot_enabled) return json({ ok: true, skipped: "bot_disabled" });
    if (conversation.status === "open" && !conversation.assigned_to && conversation.handoff_status === "pending") return json(await waitingInQueue(sb, inbox, conversation, inbound));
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
      organizationId: inbox.organization_id, inboxId: inbox_id, conversationId: conversation_id,
      botRunId: runId, eventType: "bot_started", eventKey: "bot_started:" + runId,
      provider: inbox.provider,
    });

    rescue = { sb, inbox, conversation };

    // O cliente costuma mandar em partes ("oi", a foto, "tem esse?"): espera um instante e responde tudo de uma vez.
    await wait(3500);
    const { data: latest } = await sb.from("whatsapp_messages")
      .select("id, direction, content, media_type, created_at")
      .eq("conversation_id", conversation_id)
      .order("created_at", { ascending: false }).limit(1).maybeSingle();
    if (!latest || latest.id !== inbound_message_id) {
      await markRun(sb, runId, "skipped", { handoff_reason: "Mensagem já não é a mais recente." });
      return json({ ok: true, skipped: "stale_message" });
    }

    const { data: recentRows } = await sb.from("whatsapp_messages")
      .select("id, direction, content, media_type, media_url, created_at")
      .eq("conversation_id", conversation_id)
      .order("created_at", { ascending: false }).limit(18);
    const messages: any[] = (recentRows || []).reverse();
    const burst = lastBurst(messages);
    if (!burst.length) burst.push(inbound);

    // Áudio: transcreve e guarda a fala na mensagem (o vendedor também lê).
    await Promise.all(burst.filter((m) => m.media_type === "audio" && m.media_url && !isMediaRead(m.content)).slice(-2).map(async (m) => {
      const media = await loadMedia(sb, String(m.media_url));
      const speech = media ? await transcribeAudio(sb, media) : "";
      if (!speech) return;
      m.content = audioNote(speech);
      await sb.from("whatsapp_messages").update({ content: m.content }).eq("id", m.id);
    }));
    const unheard = burst.some((m) => m.media_type === "audio" && !isMediaRead(m.content));

    // Só o que o cliente escreveu ou falou (o texto do anúncio não conta como pedido de atendente).
    const incomingText = burst.map((m) => searchableText(withoutAdBlock(String(m.content || "")))).join("\n").toLowerCase();
    // "Quero esse" marcando a foto de um produto: qual mensagem ele marcou.
    const marked = await loadQuoted(sb, conversation_id, burst.map((m) => m.id));
    const quotedLast = marked.get(burst[burst.length - 1].id) || "";
    const lastSaid = String([...messages].reverse().find((m) => m.direction === "out")?.content || "");
    const answerNow = async (content: string, kind: string, note = "") => {
      const id = await say(sb, inbox, conversation, content);
      if (id === null) throw new Error("Falha ao enviar a resposta.");
      customerAnswered = true;
      await markRun(sb, runId, "sent", { ...(id ? { response_message_id: id } : {}), ...(note ? { handoff_reason: note } : {}) });
      return json({ ok: true, sent: true, kind });
    };
    const staySilent = async (reason: string) => { await markRun(sb, runId, "skipped", { handoff_reason: reason }); return json({ ok: true, skipped: "nothing_to_answer" }); };
    if (wantsOut(incomingText)) {
      await addOptout(sb, conversation.contact_phone);
      await clearReminder(sb, conversation_id);
      return await answerNow("Pronto, você não vai mais receber nossas mensagens automáticas. ✅\n\nSe precisar de algo, é só escrever por aqui. Para voltar a receber, escreva *voltar a receber*.", "optout");
    }
    if (wantsBack(incomingText)) {
      await removeOptout(sb, conversation.contact_phone);
      return await answerNow("Combinado, você volta a receber nossos avisos por aqui. 😊", "optin");
    }
    if (burst.every(isSticker) && lastSaid) return await staySilent("Figurinha: não pede resposta.");
    if (!burst.some((m) => m.media_type && m.media_type !== "audio")) {
      if (isCourtesy(incomingText, lastSaid)) return lastSaid === BYE ? await staySilent("Agradecimento repetido: a conversa já foi encerrada.") : await answerNow(BYE, "courtesy");
      const back = callbackAt(incomingText);
      if (back) {
        await setReminder(sb, conversation_id, back.at);
        return await answerNow(`Combinado! Te chamo ${back.label}. ⏰\n\nSe quiser falar antes, é só escrever por aqui.`, "callback");
      }
    }
    // Troca, defeito, cancelamento e endereço: a equipe recebe o caso com o pedido já localizado.
    const service = afterSale(incomingText);
    if (service) {
      const order = await Promise.race([
        orderForService(sb, conversation, incomingText).catch((e) => { console.error("[whatsapp-chatbot] pós-venda:", e); return null; }),
        wait(10_000).then(() => null),
      ]);
      const reason = `${isUpset(incomingText) ? `${PRIORITY} cliente insatisfeito. ` : ""}Pós-venda: ${service.label}. ${order ? `Pedido ${order.number}${order.stage ? ` (${order.stage})` : ""}: ${order.items}` : "Pedido não localizado pelo telefone."}`;
      const sectorName = matchSector(await loadSectors(sb, inbox_id), "SAC")?.name || "";
      await recordHandoff(sb, inbox_id, conversation, runId, reason, incomingText, sectorName);
      await markRun(sb, runId, "handoff", { handoff_reason: reason.slice(0, 500) });
      customerAnswered = true;
      await tellHandoff(sb, inbox, conversation, sectorName, afterSaleReply(service, order));
      return json({ ok: true, handoff: true, reason: "after_sale", kind: service.kind });
    }
    const cartAsk = cartCommand(incomingText);
    const requestedHandoff = cartAsk === "clear" ? null : findHumanHandoffRequest(incomingText);
    if (requestedHandoff) {
      const reason = `${isUpset(incomingText) ? `${PRIORITY} cliente insatisfeito. ` : ""}Pedido de atendimento humano: ${requestedHandoff}`;
      const sectors = await loadSectors(sb, inbox_id);
      const convoText = messages.slice(-12).map((m: any) => `${m.direction === "in" ? "CLIENTE" : "ATENDIMENTO"}: ${m.content || ""}`).join("\n");
      const sectorName = await classifySector(sb, sectors, convoText);
      await recordHandoff(sb, inbox_id, conversation, runId, reason, incomingText, sectorName);
      await markRun(sb, runId, "handoff", { handoff_reason: reason });
      customerAnswered = true;
      await tellHandoff(sb, inbox, conversation, sectorName);
      return json({ ok: true, handoff: true, reason: "human_requested", sector: sectorName || null });
    }

    if (isUpset(incomingText)) {
      const reason = `${PRIORITY} cliente insatisfeito com o atendimento.`;
      const sectorName = matchSector(await loadSectors(sb, inbox_id), "SAC")?.name || "";
      await recordHandoff(sb, inbox_id, conversation, runId, reason, incomingText, sectorName);
      await markRun(sb, runId, "handoff", { handoff_reason: reason });
      customerAnswered = true;
      await tellHandoff(sb, inbox, conversation, sectorName, "Sinto muito pelo transtorno, você tem razão em cobrar. ");
      return json({ ok: true, handoff: true, reason: "customer_upset" });
    }

    // PDF, planilha e outros arquivos o robô não abre: uma pessoa precisa ver.
    if (burst.some((m) => m.media_type === "document")) {
      const reason = "Cliente enviou um documento: abrir e conferir.";
      await recordHandoff(sb, inbox_id, conversation, runId, reason, incomingText);
      await markRun(sb, runId, "handoff", { handoff_reason: reason });
      customerAnswered = true;
      await tellHandoff(sb, inbox, conversation, "", "Recebi seu arquivo! ");
      return json({ ok: true, handoff: true, reason: "document" });
    }

    // Foto: lê o que realmente aparece, compara com o que o cliente pediu por escrito e guarda a leitura na mensagem.
    const request = [...messages.filter((m) => m.direction === "in").slice(-6)].map((m) => captionOf(withoutAdBlock(String(m.content || "")))).filter(Boolean).slice(-4).join(" / ");
    let imageInfo: ImageIdentification | null = null;
    let photoData = "";
    const photo = [...burst].reverse().find((m) => m.media_type === "image" && m.media_url);
    if (photo) {
      const media = await loadMedia(sb, String(photo.media_url));
      if (media?.mime.startsWith("image/") && media.bytes.length <= 4_000_000) {
        photoData = toDataUrl(media.bytes, media.mime);
        const id = await identifyProductImage(sb, photoData, request, 20_000);
        if (id.ok) {
          imageInfo = id;
          photo.content = photoNote(captionOf(photo.content), SHOWS_PRODUCT.includes(id.kind || "produto") ? id.label || id.queries[0] || "" : "", id.description);
          await sb.from("whatsapp_messages").update({ content: photo.content }).eq("id", photo.id);
        } else console.error("[whatsapp-chatbot] foto não lida:", id.error);
      }
    }
    const photoReason = imageInfo?.kind ? photoHandoffReason(imageInfo.kind) : null;
    if (photoReason) {
      const sectors = await loadSectors(sb, inbox_id);
      const sectorName = matchSector(sectors, imageInfo?.kind === "defeito" ? "SAC" : "financeiro")?.name || "";
      await recordHandoff(sb, inbox_id, conversation, runId, photoReason, incomingText, sectorName);
      await markRun(sb, runId, "handoff", { handoff_reason: photoReason });
      customerAnswered = true;
      await tellHandoff(sb, inbox, conversation, sectorName, "Recebi sua imagem! ");
      return json({ ok: true, handoff: true, reason: "sensitive_photo" });
    }
    // "Cadê meu pedido?": status e trajeto direto do Magento, sem depender da IA.
    const lastOut = [...messages].reverse().find((m) => m.direction === "out");
    const wasAsked = String(lastOut?.content || "").includes(ORDER_ASK);
    const typedContact = extractCustomerContact(burst.map((m) => String(m.content || "")));
    // "Me manda a nota fiscal": chave da NF-e gravada no pedido.
    const lately = messages.filter((m) => m.direction === "in").slice(-4).map((m) => withoutAdBlock(String(m.content || "")));
    if (!photo && (asksInvoice(incomingText) || (wasAsked && lately.some(asksInvoice) && (typedContact.email || /\d{5,}/.test(incomingText))))) {
      const email = extractCustomerContact(messages.filter((m) => m.direction === "in").map((m) => withoutAdBlock(String(m.content || "")))).email || "";
      const found = await answerInvoice(sb, conversation, wasAsked ? lately.join("\n") : incomingText, email).catch((e) => { console.error("[whatsapp-chatbot] nota fiscal:", e); return null; });
      if (found?.kind === "found") return await answerNow(found.text, "invoice");
      if (found?.kind === "ask" && !wasAsked) return await answerNow(`${asksOrderNumber(incomingText) ? WHERE_NUMBER : ""}${ORDER_ASK}, por favor, que eu busco a nota. 😊`, "invoice_ask");
      const reason = found?.kind === "no_key" ? `Cliente pediu a nota fiscal do pedido ${found.order} e a chave não está no Magento.` : "Cliente pediu a nota fiscal e o pedido não foi localizado.";
      const sectorName = matchSector(await loadSectors(sb, inbox_id), "financeiro")?.name || "";
      await recordHandoff(sb, inbox_id, conversation, runId, reason, incomingText, sectorName);
      await markRun(sb, runId, "handoff", { handoff_reason: reason });
      customerAnswered = true;
      await tellHandoff(sb, inbox, conversation, sectorName, "Vou pedir sua nota para a equipe. ");
      return json({ ok: true, handoff: true, reason: "invoice" });
    }
    if (asksAboutOrder(incomingText) || (wasAsked && (typedContact.email || /\d{5,}/.test(incomingText)))) {
      const known = extractCustomerContact(messages.filter((m) => m.direction === "in").map((m) => withoutAdBlock(String(m.content || "")))).email || "";
      // Número e e-mail podem vir em mensagens separadas.
      const typed = wasAsked ? messages.filter((m) => m.direction === "in").slice(-4).map((m) => String(m.content || "")).join("\n") : incomingText;
      const found = await answerAboutOrder(sb, conversation, typed, known, Math.max(5000, left() - 12_000));
      if (found.kind === "found" || (found.kind === "ask" && !wasAsked)) {
        const content = found.kind === "found" ? found.text : `${asksOrderNumber(incomingText) ? WHERE_NUMBER : ""}${ORDER_ASK}, por favor. 😊`;
        const id = await say(sb, inbox, conversation, content);
        if (id === null) throw new Error("Falha ao enviar a resposta sobre o pedido.");
        customerAnswered = true;
        await markRun(sb, runId, "sent", id ? { response_message_id: id } : {});
        return json({ ok: true, sent: true, order: found.kind });
      }
      const reason = found.kind === "ask" ? "Pedido não localizado com os dados informados pelo cliente." : "Consulta de pedido no Magento indisponível.";
      await recordHandoff(sb, inbox_id, conversation, runId, reason, incomingText);
      await markRun(sb, runId, "handoff", { handoff_reason: reason });
      customerAnswered = true;
      await tellHandoff(sb, inbox, conversation, "", "Vou pedir para a equipe conferir seu pedido. ");
      return json({ ok: true, handoff: true, reason: "order_not_found" });
    }
    const joinWaitlist = async (p: { sku: string; name: string }, quantity: number): Promise<boolean> => {
      const { error } = await sb.from("whatsapp_product_waitlist").upsert({
        organization_id: inbox.organization_id, inbox_id, conversation_id,
        contact_name: conversation.contact_name || null, contact_phone: conversation.contact_phone,
        sku: p.sku, product_name: p.name, quantity, status: "waiting",
        notified_at: null,
      }, { onConflict: "conversation_id,sku" });
      if (error) console.error("[whatsapp-chatbot] lista de espera", error.message);
      return !error;
    };
    const saveCart = async (items: any[]) => {
      const { error } = await sb.from("whatsapp_shopping_carts").upsert({
        organization_id: inbox.organization_id, inbox_id, conversation_id, customer_name: conversation.contact_name || "Cliente WhatsApp", customer_phone: conversation.contact_phone,
        items, status: "active", checkout_order_id: null, updated_at: new Date().toISOString(),
      }, { onConflict: "conversation_id" });
      if (error) throw new Error("Não foi possível guardar o carrinho: " + error.message);
    };
    const sellerHandoff = async (reason: string, kind: string, prefix: string, sector = "vendas") => {
      const sectorName = matchSector(await loadSectors(sb, inbox_id), sector)?.name || "";
      await recordHandoff(sb, inbox_id, conversation, runId, reason, incomingText, sectorName);
      await markRun(sb, runId, "handoff", { handoff_reason: reason.slice(0, 500) });
      customerAnswered = true;
      await tellHandoff(sb, inbox, conversation, sectorName, prefix);
      return json({ ok: true, handoff: true, reason: kind });
    };
    /** Produto de que se fala agora: o marcado ou o último mostrado. Vários na mesma leva = não dá para saber qual. */
    const currentSku = async (): Promise<string> => {
      if (quotedLast) return skuIn(quotedLast);
      const last = [...messages].reverse().find((m) => m.direction === "out" && /\bSKU\b|https?:\/\/|carrinho:/.test(String(m.content || "")));
      const sku = skuIn(last?.content);
      if (!sku) return "";
      const { data: cards } = await sb.from("whatsapp_card_sends").select("skus, created_at").eq("conversation_id", conversation_id).order("created_at", { ascending: false }).limit(1).maybeSingle();
      return Array.isArray(cards?.skus) && cards.skus.length > 1 && Date.parse(last!.created_at) <= Date.parse(cards.created_at) + 5000 ? "" : sku;
    };
    // "joao@gmial.com": confere uma vez antes de montar o pedido com o e-mail errado.
    const fix = photo ? null : emailFix(incomingText);
    if (fix && !messages.some((m) => m.direction === "out" && String(m.content || "").includes(fix.typed))) return await answerNow(emailAsk(fix), "email_check");
    // Compra para empresa: pede os dados uma vez e entrega pronto para o vendedor.
    const businessAsked = lastSaid.includes(BUSINESS_ASK), company = photo ? null : businessData(incomingText);
    if (!photo && ((businessAsked && company) || (asksBusiness(incomingText) && !matchFaq(await loadFaq(sb), incomingText).sure))) {
      if (company?.wrong && !lastSaid.includes("dígito")) return await answerNow(`${BUSINESS_ASK}, mas esse CNPJ parece ter algum dígito trocado. Pode conferir e me mandar de novo com os produtos e as quantidades?`, "business_check");
      if (!businessAsked && !company?.cnpj) return await answerNow(businessText, "business");
      const info = company?.cnpj ? await fetchCnpjInfo(company.cnpj).catch(() => null) : null;
      const who = company?.cnpj ? `CNPJ ${company.cnpj}${info?.ok ? ` (${[info.info.razao_social, info.info.situacao].filter(Boolean).join(", ")})` : ""}` : "sem CNPJ válido";
      return await sellerHandoff(`Compra para empresa: ${who}. Pedido: ${incomingText.replace(/\s+/g, " ").slice(0, 280)}`, "business", "Recebi os dados! ");
    }
    /** Carrinho guardado, com preço e estoque conferidos agora no Magento. */
    let cartNote = "", cartRead: { items: any[]; status: string | null } | null = null;
    const storedCart = async () => {
      if (cartRead) return cartRead;
      const { data } = await sb.from("whatsapp_shopping_carts").select("items, status").eq("conversation_id", conversation_id).maybeSingle();
      cartRead = { items: Array.isArray(data?.items) ? data.items : [], status: data?.status || null };
      if (cartRead.items.length && cartRead.status !== "checkout_created") {
        const fresh = await freshCart(sb, cartRead.items);
        cartNote = fresh.note ? `${fresh.note}\n\n` : "";
        if (fresh.changed) { cartRead.items = fresh.items; await saveCart(fresh.items); }
      }
      return cartRead;
    };
    // "O que tem no meu carrinho?" e "esvazia o carrinho": direto do que está guardado.
    if (cartAsk && !photo) {
      const cart = await storedCart();
      const items = Array.isArray(cart?.items) ? cart.items : [];
      if (!items.length) return await answerNow("Seu carrinho está vazio por aqui. 🛒\n\nQual produto você procura?", "cart");
      if (cartAsk === "clear") {
        await saveCart([]);
        return await answerNow(`Pronto, esvaziei seu carrinho.${cart.status === "checkout_created" ? " O link que mandei antes ainda tem os produtos antigos, então pode desconsiderar." : ""}\n\nQuer procurar outro produto?`, "cart_cleared");
      }
      return await answerNow(`${cartNote}${cartSummary(items)}\n\nQuer mudar alguma coisa ou posso montar o pedido?`, "cart");
    }
    // "Não foi isso que perguntei".
    if (!photo && missedIt(incomingText)) return messages.filter((m) => m.direction === "out").slice(-6).some((m) => m.content === MISS_TEXT) ? await sellerHandoff(MISS_REASON, "missed", "Desculpe por não ter entendido. ") : await answerNow(MISS_TEXT, "missed");
    // "Oi" de quem voltou depois de um tempo com produtos no carrinho.
    if (!photo && isGreeting(incomingText) && lastOut && Date.now() - Date.parse(lastOut.created_at) > 3 * 3600_000) {
      const cart = await storedCart();
      if (cart.items.length && cart.status === "active") return await answerNow(welcomeBack(`${cartNote}${cartSummary(cart.items)}`), "welcome_back");
    }
    if (!photo && wantsSaved(incomingText)) {
      const cart = await storedCart();
      if (cart.items.length && cart.status === "active") return await answerNow(savedText(`${cartNote}${cartSummary(cart.items)}`), "cart_saved");
    }
    // "Acrescenta 2 brocas", "troca pela simples".
    if (!photo && !quotedLast && /(?:acresc|adicion|inclu|coloc|bota|p[oõ]e|troc|troque|substitu|mud)/i.test(incomingText)) {
      const cart = await storedCart(), said = burst.map((m) => searchableText(withoutAdBlock(String(m.content || "")))).join(" ");
      const change = cartEdit(said, cart.items, true) ? null : await cartChange(sb, said, cart.items);
      if (change?.cart) await saveCart(change.cart);
      if (change) return await answerNow(change.reply, change.kind);
    }
    // Problema para pagar, "vou pensar", preço de outra loja, confiança e "é robô?".
    const help = helpAnswer(incomingText, { photo: !!photo, remind: true, bot: messages.filter((m) => m.direction === "out").map((m) => String(m.content || "")) });
    // Com um link criado pelo robô, quem responde é a conferência do pedido, logo abaixo.
    const ownLink = help && ["link_broken", "new_payment"].includes(help.kind) && asksPayLink(incomingText, lastOut?.content)
      ? (await sb.from("whatsapp_shopping_carts").select("checkout_order_id").eq("conversation_id", conversation_id).maybeSingle()).data?.checkout_order_id : null;
    if (help && !ownLink && !matchFaq(await loadFaq(sb), incomingText).sure) return help.handoff ? await sellerHandoff(help.handoff, help.kind, help.reply, help.sector) : await answerNow(help.reply, help.kind);
    // Endereço, retirada, Instagram ou CNPJ que ninguém cadastrou: não inventa e aparece na tela de ensinar.
    const storeFaq = await loadFaq(sb), missing = photo || matchFaq(storeFaq, incomingText).sure ? null : missingFact(incomingText, [String(inbox.bot_system_prompt || ""), ...storeFaq.map((f) => `${f.q} ${f.a}`)].join("\n"));
    if (missing) return await answerNow(missing.reply, "missing_fact", missing.reason);
    // "Tira a broca", "mais uma", "muda para 3": direto no carrinho.
    if (!photo && !quotedLast && /\b(?:tir|rem|ret|exclu|mud|alter|deix|corri|aument|diminu|mais|s[oó]|apenas|somente)/i.test(incomingText)) {
      const { data: saved } = await sb.from("whatsapp_shopping_carts").select("items").eq("conversation_id", conversation_id).maybeSingle();
      const before: any[] = Array.isArray(saved?.items) ? saved.items : [], edit = cartEdit(burst.map((m) => searchableText(withoutAdBlock(String(m.content || "")))).join(" "), before, /carrinho/i.test(lastSaid) || (before.length === 1 && skuIn(lastSaid) === before[0].sku));
      const item = edit && before.find((i) => i.sku === edit.sku);
      if (edit && item) {
        const p = edit.quantity > item.quantity ? (await searchMagentoCatalog(sb, edit.sku)).products.find((x) => x.sku === edit.sku) : null;
        if (edit.quantity > item.quantity && (p?.inStock !== true || Number(p.stockQty) < edit.quantity)) return await sellerHandoff(`Quantidade grande: ${edit.quantity}x ${item.name} (SKU ${item.sku}). Confirmar disponibilidade.`, "large_quantity", "Vou confirmar essa quantidade com um vendedor. ");
        const after = changeCart(before, edit.quantity ? "set_quantity" : "remove_item", { sku: item.sku, name: item.name, price: p?.price }, edit.quantity);
        await saveCart(after);
        return await answerNow(`${edit.quantity ? `Pronto, agora são ${edit.quantity}x ${item.name}.` : `Pronto, tirei ${item.name}.`}\n\n${cartSummary(after)}\n\n${after.length ? "Quer mudar mais alguma coisa ou posso montar o pedido?" : "Quer que eu procure outro produto para você?"}`, "cart_edit");
      }
    }
    // "Que horas vocês abrem?": horário cadastrado da equipe.
    if (!photo && asksHours(incomingText) && !matchFaq(await loadFaq(sb), incomingText).sure) {
      const hours = await loadTeamHours(sb), text = hours ? hoursText(hours, teamReturns(hours), /feriado/i.test(incomingText)) : "";
      if (text) return await answerNow(text, "hours");
    }
    // "Me avisa quando chegar": entra na lista de espera se o produto está mesmo sem estoque.
    if (!photo && wantsNotice(incomingText)) {
      const sku = await currentSku(), p = sku ? (await searchMagentoCatalog(sb, sku)).products.find((x) => x.sku === sku) : null;
      if (p?.inStock === false && await joinWaitlist(p, 1)) return await answerNow(`Combinado! Te aviso por aqui assim que ${p.name} voltar ao estoque. 🔔\n\nQuer ver uma opção parecida enquanto isso?`, "waitlist");
      if (p?.inStock === true && p.price) return await answerNow(`Boa notícia: ${p.name} (SKU ${p.sku}) está em estoque agora.\n\nEstá por ${conditions(p.price)}.\n\nQuer que eu coloque 1 no seu carrinho?`, "waitlist");
    }
    // "Tem desconto?": primeiro a condição que a loja já dá; se insistir ou propuser valor de novo, um vendedor negocia.
    const discount = photo ? null : asksDiscount(incomingText);
    if (discount && !matchFaq(await loadFaq(sb), incomingText).sure) {
      if (messages.filter((m) => m.direction === "out").slice(-5).some((m) => String(m.content || "").includes(DISCOUNT_MARK))) {
        const reason = `Cliente insiste em desconto${discount.offer ? ` e propôs R$ ${discount.offer.toLocaleString("pt-BR")}` : ""}: negociação com vendedor.`;
        const sectorName = matchSector(await loadSectors(sb, inbox_id), "vendas")?.name || "";
        await recordHandoff(sb, inbox_id, conversation, runId, reason, incomingText, sectorName);
        await markRun(sb, runId, "handoff", { handoff_reason: reason });
        customerAnswered = true;
        await tellHandoff(sb, inbox, conversation, sectorName, "Além dessa condição, quem pode avaliar é um vendedor. ");
        return json({ ok: true, handoff: true, reason: "discount" });
      }
      const cart = await storedCart();
      const items: any[] = Array.isArray(cart?.items) ? cart.items : [];
      const sku = await currentSku();
      if (!skuIn(quotedLast) && items.length && items.every((i) => Number(i.unit_price) > 0)) return await answerNow(cartNote + discountText("seu carrinho", items.reduce((s, i) => s + Number(i.unit_price) * Number(i.quantity), 0)), "discount");
      const p = sku ? (await searchMagentoCatalog(sb, sku)).products.find((x) => x.sku === sku) : null;
      if (p?.price && p.inStock === true) return await answerNow(discountText(`${p.name} (SKU ${p.sku})`, p.price), "discount");
    }
    // "Quanto fica 3?" e "e em 5x?": conta feita pelo sistema com o preço de agora.
    const math = photo ? null : asksMath(incomingText);
    if (math) {
      const cart = await storedCart();
      const items: any[] = Array.isArray(cart?.items) ? cart.items : [];
      const sku = await currentSku();
      if (!sku && !math.quantity && items.length && items.every((i) => Number(i.unit_price) > 0)) return await answerNow(cartNote + mathText("Seu carrinho", items.reduce((s, i) => s + Number(i.unit_price) * Number(i.quantity), 0), 1, math.times, false), "math");
      const p = sku ? (await searchMagentoCatalog(sb, sku)).products.find((x) => x.sku === sku) : null;
      const q = math.quantity || 1;
      if (p?.price && p.inStock === true) {
        if (p.stockQty !== null && p.stockQty < q) return await sellerHandoff(`Quantidade grande: ${q}x ${p.name} (SKU ${p.sku}). Confirmar disponibilidade e condição.`, "large_quantity", "Vou confirmar essa quantidade com um vendedor. ");
        return await answerNow(mathText(`${p.name} (SKU ${p.sku})`, p.price, q, math.times, true), "math");
      }
    }
    // "Preciso em 110V": procura o mesmo produto na outra voltagem.
    const volt = photo ? null : wantsVoltage(incomingText), voltSku = volt ? await currentSku() : "";
    if (volt && voltSku) {
      const quantity = parseOffer(lastSaid)[0]?.quantity || 1, other = await siblingInVoltage(sb, voltSku, volt, quantity);
      if (other) return await answerNow(siblingText({ sku: other.sku, name: other.name, price: other.price! }, quantity), "voltage");
    }
    // Sobre o produto em conversa: mais barato, estoque, foto ou link, voltagem e "quero os dois".
    const about = photo || asksPayLink(incomingText, lastOut?.content) || matchFaq(await loadFaq(sb), incomingText).sure ? null : await productAnswer(sb, {
      text: incomingText, sku: currentSku, said: quotedLast || lastSaid, waitlist: true, clientSaid: messages.filter((m) => m.direction === "in").map((m) => String(m.content || "")), botSaid: messages.filter((m) => m.direction === "out").map((m) => String(m.content || "")),
      shown: async () => {
        const { data: cards } = await sb.from("whatsapp_card_sends").select("skus, created_at").eq("conversation_id", conversation_id).eq("ok", true).order("created_at", { ascending: false }).limit(1).maybeSingle();
        const list: string[] = Date.now() - Date.parse(cards?.created_at || "") < 24 * 3600_000 && Array.isArray(cards?.skus) ? cards.skus : [], inText = shownSkus(lastSaid);
        // A última fala listou produtos: vale o que ela mostrou. Senão, as fotos (até 3 na API oficial e nas Evolution).
        return inText.length > 1 ? inText : ["astracall_api", "chcall_api"].includes(inbox.provider) || /^(?:.*\n)*• /.test(lastSaid) ? list : list.slice(0, 3);
      },
      cart: async () => (await storedCart()).items,
    });
    if (about) {
      if (about.handoff) return await sellerHandoff(about.handoff, about.kind, about.reply);
      if (about.cart) await saveCart(about.cart);
      let reply = about.reply;
      if (about.photo) {
        const { product: p, link } = about.photo;
        const { data: feed } = await sb.from("google_feed_products").select("product_id, link, image_link").eq("product_id", p.sku).limit(1);
        const card = buildProductCards([p], feed || []).cards[0];
        if (card && !(inbox.provider === "meta_cloud_api" && /\.(?:webp|avif|gif)(?:\?|$)/i.test(card.imageUrl)) && await sendPhoto(sb, inbox, conversation, card)) reply = photoText(p, link, true);
      }
      if (about.shown?.length) await sb.from("whatsapp_card_sends").insert({ conversation_id, kind: "links", skus: about.shown, ok: true });
      return await answerNow(reply, about.kind);
    }
    // Frete e prazo: o site calcula. Se o cliente insistir, segue para a IA.
    if (!photo && (asksFreeFreight(incomingText) || (asksFreight(incomingText) && !lastSaid.includes(FREIGHT_NOTE))) && !matchFaq(await loadFaq(sb), incomingText).sure) {
      const cart = await storedCart();
      return await answerNow(freightText(Array.isArray(cart?.items) && cart.items.length ? { cart: true, date: asksDeadline(incomingText), free: asksFreeFreight(incomingText) } : { date: asksDeadline(incomingText), free: asksFreeFreight(incomingText), link: await productUrl(sb, await currentSku()) }), "freight");
    }
    // "Quais as formas de pagamento?": a condição do site, com o valor do que está em conversa.
    if (!photo && asksPayment(incomingText) && !matchFaq(await loadFaq(sb), incomingText).sure) {
      const cart = await storedCart();
      const items: any[] = Array.isArray(cart?.items) ? cart.items : [];
      if (items.length && items.every((i) => Number(i.unit_price) > 0)) return await answerNow(cartNote + paymentText("Seu carrinho", items.reduce((s, i) => s + Number(i.unit_price) * Number(i.quantity), 0)), "payment");
      const sku = await currentSku(), p = sku ? (await searchMagentoCatalog(sb, sku)).products.find((x) => x.sku === sku) : null;
      return await answerNow(paymentText(p ? `${p.name} (SKU ${p.sku})` : "", p?.inStock === true ? p.price : null), "payment");
    }
    // "Manda o link de novo" e "já paguei": usa a proposta que o robô criou nesta conversa.
    const paid = !photo && saysPaid(incomingText), done = !photo && saysDone(incomingText);
    if (!photo && (paid || done || asksPayLink(incomingText, lastOut?.content))) {
      const { data: cart } = await sb.from("whatsapp_shopping_carts").select("items, checkout_order_id").eq("conversation_id", conversation_id).maybeSingle();
      const orderOf = async () => (await sb.from("pdv_orders").select("id, status, payment_link").eq("id", cart.checkout_order_id).maybeSingle()).data;
      let order: any = cart?.checkout_order_id ? await orderOf() : null;
      if (order && ["awaiting_payment", "sent"].includes(order.status)) {
        // Confere no Magento agora, em vez de esperar a rotina automática.
        try {
          await fetch(`${Deno.env.get("SUPABASE_URL")}/functions/v1/magento-pdv`, {
            method: "POST", headers: { Authorization: `Bearer ${serviceKey}`, apikey: serviceKey, "Content-Type": "application/json" },
            body: JSON.stringify({ action: "reconcile_whatsapp_orders", order_id: order.id }), signal: AbortSignal.timeout(12_000),
          });
          order = await orderOf();
        } catch (e) { console.error("[whatsapp-chatbot] conferir pagamento:", e instanceof Error ? e.name : "falha"); }
      }
      let answer = "";
      if (order?.status === "paid") answer = "Seu pagamento está confirmado na loja! ✅\n\nAgora é só aguardar a separação do pedido. Quando quiser saber como está, me pergunte por aqui.";
      else if (paid) {
        const reason = "Cliente diz que já pagou e a loja ainda não confirmou: conferir no financeiro.";
        const sectorName = matchSector(await loadSectors(sb, inbox_id), "financeiro")?.name || "";
        await recordHandoff(sb, inbox_id, conversation, runId, reason, incomingText, sectorName);
        await markRun(sb, runId, "handoff", { handoff_reason: reason });
        customerAnswered = true;
        await tellHandoff(sb, inbox, conversation, sectorName, "Obrigado por avisar! O pagamento ainda não aparece confirmado para mim, então vou pedir para conferirem. ");
        return json({ ok: true, handoff: true, reason: "payment_claimed" });
      } else if (order && ["canceled", "expired"].includes(order.status)) {
        const items = Array.isArray(cart?.items) ? cart.items : [];
        if (items.length) { await saveCart(items); answer = `Aquele link não vale mais, mas guardei seus produtos.\n\n${cartSummary(items)}\n\nQuer que eu gere um link novo?`; }
      } else if (done && order) answer = "Que bom! 🎉 O pagamento ainda não aparece confirmado para mim. No Pix costuma ser rápido, e o boleto pode levar alguns dias úteis.\n\nSe já pagou, escreva *já paguei* que eu peço para conferirem. Se faltou alguma etapa, me diga em qual parte parou.";
      else if (order?.payment_link) answer = `Aqui está o link do seu pedido: ${order.payment_link}\n\nEntre com o e-mail e a senha que você usa no site, confira o endereço, escolha o frete e finalize o pagamento. Se aparecer algum erro, me conte o que diz a tela.`;
      if (answer) {
        const id = await say(sb, inbox, conversation, answer);
        if (id === null) throw new Error("Falha ao enviar a resposta sobre o pagamento.");
        customerAnswered = true;
        await markRun(sb, runId, "sent", id ? { response_message_id: id } : {});
        return json({ ok: true, sent: true, payment: order.status });
      }
    }
    // Lista de materiais, "o mesmo da última vez" e o "sim" para o orçamento: contas feitas pelo sistema, sem depender da IA.
    if (!photo) {
      const said = burst.map((m) => searchableText(withoutAdBlock(String(m.content || "")))).join("\n");
      const quoted = [...parseQuote(quotedLast || lastOut?.content), ...parseOffer(quotedLast || lastOut?.content), ...skuToFollow(quotedLast || lastOut?.content)], list = parseShoppingList(said), until = Date.now() + Math.max(8000, left() - 22_000);
      let answer: string | null = null, cartAfter: any[] | null = null;
      if (list.length > 15) {
        const reason = `Lista grande, com ${list.length} itens: montar orçamento com um vendedor.`;
        await recordHandoff(sb, inbox_id, conversation, runId, reason, incomingText, matchSector(await loadSectors(sb, inbox_id), "vendas")?.name || "");
        await markRun(sb, runId, "handoff", { handoff_reason: reason });
        customerAnswered = true;
        await tellHandoff(sb, inbox, conversation, "", "Recebi sua lista! Como são muitos itens, um vendedor vai montar o orçamento completo. ");
        return json({ ok: true, handoff: true, reason: "large_list" });
      }
      if (quoted.length && acceptsQuote(said)) {
        const { data: current } = await sb.from("whatsapp_shopping_carts").select("items").eq("conversation_id", conversation_id).maybeSingle();
        const done = await acceptQuote(sb, quoted, Array.isArray(current?.items) ? current.items : [], until);
        if (done) { answer = done.reply; cartAfter = done.cart; }
      } else if (list.length) answer = await buildQuote(sb, QUOTE_LIST, list, until);
      else if (asksReorder(said)) {
        const items = await lastOrderItems(sb, conversation).catch((e) => { console.error("[whatsapp-chatbot] recompra:", e); return null; });
        if (items?.length) answer = await buildQuote(sb, QUOTE_AGAIN, items.slice(0, 15).map((i) => ({ quantity: i.quantity, term: i.sku, name: i.name })), until, true);
        else if (items) answer = "Não localizei uma compra anterior neste número de WhatsApp. Me diga os produtos e as quantidades que eu monto o orçamento para você.";
      }
      if (answer) {
        // A consulta demora alguns segundos: se alguém assumiu ou o cliente escreveu de novo, não atropela.
        const [{ data: now }, { data: newest }] = await Promise.all([
          sb.from("whatsapp_conversations").select("assigned_to, status, bot_paused_until, handoff_status").eq("id", conversation_id).maybeSingle(),
          sb.from("whatsapp_messages").select("id").eq("conversation_id", conversation_id).order("created_at", { ascending: false }).limit(1).maybeSingle(),
        ]);
        if (now?.status !== "open" || now.assigned_to || now.handoff_status === "pending" || (now.bot_paused_until && Date.parse(now.bot_paused_until) > Date.now()) || newest?.id !== inbound_message_id) {
          await markRun(sb, runId, "skipped", { handoff_reason: "A conversa mudou ou foi assumida por uma pessoa antes do envio." });
          return json({ ok: true, skipped: "conversation_changed_before_send" });
        }
        if (cartAfter) await saveCart(cartAfter);
        const id = await say(sb, inbox, conversation, answer);
        if (id === null) throw new Error("Falha ao enviar o orçamento.");
        customerAnswered = true;
        await markRun(sb, runId, "sent", id ? { response_message_id: id } : {});
        return json({ ok: true, sent: true, quote: cartAfter ? "accepted" : "sent" });
      }
    }
    const [faqList, teamHours] = await Promise.all([loadFaq(sb), loadTeamHours(sb)]);
    const faq = matchFaq(faqList, incomingText);
    let transcript = messages.map((message: any) =>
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

    const contact = extractCustomerContact(clientTexts(messages, withoutAdBlock));

    const { data: shoppingCart } = await sb.from("whatsapp_shopping_carts").select("items, status, checkout_order_id")
      .eq("conversation_id", conversation_id).maybeSingle();
    let cartItems: any[] = Array.isArray(shoppingCart?.items) ? shoppingCart.items : [];
    let checkoutOrderId: string | null = null;
    // "Pode montar" ou o e-mail que faltava: monta o pedido sem depender da IA.
    const closing = !photo && cartItems.length > 0 && shoppingCart?.status !== "closed" && wantsCheckout(burst.map((m) => searchableText(withoutAdBlock(String(m.content || "")))).join("\n"), lastSaid, !!typedContact.email, messages.filter((m) => m.direction === "out").map((m) => String(m.content || "")));

    let catalogProducts: any[] = [];
    let catalogContext = "";
    // "Quero o segundo" e link de produto: descobre de qual produto o cliente fala.
    let compare: string[] = [];
    const notes = new Map<string, string>(), resolved = new Map<string, string>();
    const latestIn = burst[burst.length - 1], link = photo ? null : productLink(withoutAdBlock(String(latestIn.content || "")));
    if (link) {
      const sku = await skuFromLink(sb, link.slug, link.host);
      const { data: own } = sku ? { data: null } : await sb.from("google_feed_products").select("link").ilike("link", `%${link.host}/%`).limit(1).maybeSingle();
      if (sku || link.words.split(" ").length >= 2) {
        resolved.set(latestIn.id, withLink(withoutAdBlock(String(latestIn.content || "")), link, sku));
        notes.set(latestIn.id, sku ? `(o link é do produto SKU ${sku})` : own ? `(o link da loja fala de: ${link.words})` : `(link de outro site) sobre: ${link.words}`);
      }
    } else if (!photo && !marked.has(latestIn.id)) {
      const said = searchableText(withoutAdBlock(String(latestIn.content || "")));
      if (pickedIndex(said, 5) !== null || /[uú]ltim|diferen|difere|compar|melhor|qual d|indica|recomenda/i.test(said)) {
        const { data: cards } = await sb.from("whatsapp_card_sends").select("skus, created_at").eq("conversation_id", conversation_id).eq("ok", true).order("created_at", { ascending: false }).limit(1).maybeSingle();
        const list: string[] = Date.now() - Date.parse(cards?.created_at || "") < 24 * 3600_000 && Array.isArray(cards?.skus) ? cards.skus : [];
        // A API oficial, a Evolution e a GoEvolution mostram até 3 fotos; o "último" é o último que o cliente viu.
        const seen = ["astracall_api", "chcall_api"].includes(inbox.provider) || /^(?:.*\n)*• /.test(lastSaid) ? list : list.slice(0, 3);
        const i = pickedIndex(said, seen.length), both = comparedIndexes(said, seen.length);
        if (both) { compare = both.map((x) => seen[x]); notes.set(latestIn.id, `(o cliente quer comparar os produtos SKU ${compare.join(" e SKU ")})`); }
        if (!both && i !== null) { resolved.set(latestIn.id, `${said} (SKU ${seen[i]})`); notes.set(latestIn.id, `(o cliente escolheu o produto SKU ${seen[i]})`); }
      }
    }
    const texts = burst.map((m) => resolved.get(m.id) ?? (marked.has(m.id) ? pointedText(String(m.content || ""), marked.get(m.id)!) : String(m.content || "")));
    let lookup: { description: string; queries: string[]; fromAd?: boolean } | null =
      imageInfo?.queries.length && SHOWS_PRODUCT.includes(imageInfo.kind || "produto") ? { description: imageInfo.description, queries: imageInfo.queries } : null;
    const catalogText = lookup ? (request || "[foto enviada pelo cliente]") : pickCatalogText(texts.map((t) => (adReferralProduct(t) ? t : searchableText(withoutAdBlock(t)))), isCatalogQuestion, (t) => !!adReferralProduct(t));
    const history = messages.filter((m) => m.direction === "in").map((m) => String(m.content || "")).filter((t) => t && t !== catalogText && (!photo || t !== photo.content));
    // Anúncio sem produto claro no texto: lê o texto e a foto do anúncio.
    const adText = lookup ? "" : texts.find((t) => t !== withoutAdBlock(t)) || "";
    if (adText && !adReferralProduct(adText)) {
      const ad = await identifyAdProduct(sb, adText, adImageUrl(adText), Math.min(16_000, left() - 25_000));
      if (ad) lookup = { description: ad.description, queries: ad.queries, fromAd: true };
    }
    const compared = compare.length ? await compareContext(sb, compare) : null;
    let catalog = compared || await buildCatalogContext(sb, catalogText, history, lookup, "whatsapp");
    if (photoData && lookup && catalog.magento.products.length && left() > 28_000) {
      catalog = (await compareWithCatalog(sb, photoData, catalog, request, Math.min(14_000, left() - 18_000))).catalog;
    }
    let softMiss = false;
    if (catalog.asked) {
      const reason = catalogHandoffReason(catalog);
      if (reason && faq.sure) catalog.context = ""; // "vocês têm garantia?" parece busca de produto, mas a loja já respondeu
      else if (reason) {
        const notFound = catalog.magento.configured && catalog.magento.available;
        if (notFound) {
          const { data: lastRun } = await sb.from("whatsapp_bot_runs").select("handoff_reason").eq("conversation_id", conversation_id)
            .eq("status", "sent").order("created_at", { ascending: false }).limit(1).maybeSingle();
          softMiss = lastRun?.handoff_reason !== SOFT_MISS;
        }
        if (!softMiss) {
          await recordHandoff(sb, inbox_id, conversation, runId, reason, incomingText);
          await markRun(sb, runId, "handoff", { handoff_reason: reason });
          customerAnswered = true;
          await tellHandoff(sb, inbox, conversation, "", "Vou confirmar esse produto com a equipe. ");
          return json({ ok: true, handoff: true, reason: "catalog_lookup_unavailable" });
        }
        catalog.context = `PRIMEIRA TENTATIVA SEM RESULTADO: nenhum produto confirmado para este pedido. Nesta resposta usa handoff=false e confidence=0.9: diz que vai procurar o item certo e faz UMA pergunta (marca, modelo, medida, uso ou uma foto). Não digas que a loja não vende.\n\n${catalog.context}`;
      } else if (left() > 25_000) catalog = await addAlternatives(sb, catalog);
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
          signal: AbortSignal.timeout(8000),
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

    // Quem já comprou por este telefone não é tratado como novo.
    let known = "";
    const tail = phoneKey(conversation.contact_phone);
    if (tail) {
      try {
        const { data: past } = await sb.from("sales_orders").select("numero_pedido, data_pedido, descricao, customer_phone").ilike("customer_phone", `%${tail.slice(-8)}`).eq("is_faturavel", true).order("data_pedido", { ascending: false }).limit(30);
        known = knownCustomer((past || []).filter((r: any) => phoneKey(r.customer_phone) === tail));
      } catch { /* histórico é opcional */ }
    }
    if (burst.some(isUnreadable)) catalogContext = `${catalogContext}\n\nO cliente mandou um vídeo, localização ou contato que não pôde ser aberto: diz isso com gentileza e pede que escreva o que precisa ou mande uma foto.`.trim();

    const route = await resolveAiRoute(sb, "copy", "openai/gpt-oss-120b");
    if (!route.apiKey) throw new Error("Nenhuma chave de IA está configurada na rota de texto.");
    await sb.from("whatsapp_bot_runs").update({ model: route.model }).eq("id", runId);
    const systemPrompt = String(inbox.bot_system_prompt || "").trim();
    const sectorList = await loadSectors(sb, inbox_id);
    if (burst.some((m) => m.media_type === "image" && !isMediaRead(m.content))) catalogContext = `${catalogContext}\n\nO cliente mandou uma foto que não pôde ser vista: não finjas que viste; pede o nome, a marca ou o modelo, ou que envie de novo.`.trim();
    if (unheard) catalogContext = `${catalogContext}\n\nO cliente mandou um áudio que não pôde ser ouvido: pede com gentileza que escreva ou grave de novo.`.trim();
    const system = buildBotSystem(systemPrompt, sectorList.map((x) => ({ name: x.name, keywords: x.keywords })));
    const prompt = buildBotUserPrompt({
      contactName: conversation.contact_name || "não identificado",
      message: burst.map((m) => marked.has(m.id) ? quotedNote(String(m.content || ""), marked.get(m.id)!) : [String(m.content || ""), notes.get(m.id)].filter(Boolean).join("\n")).filter(Boolean).join("\n") || "[" + (inbound.media_type || "mídia") + "]",
      transcript,
      catalogContext,
      cartItems,
      cartStatus: shoppingCart?.status || "vazio",
      customerContext,
      storeContext: [known, storeContext(faq.items, teamReturns(teamHours))].filter(Boolean).join("\n\n"),
    });

    // Modelo da rota primeiro; se falhar ou vier vazio, os outros provedores cadastrados (igual ao simulador).
    const candidates = await buildCandidates(sb, `${route.provider}/${route.model}`);
    let decision = (closing ? parseChatbotDecision('{"reply":"ok","confidence":1,"cart_action":"checkout"}') : null) as ReturnType<typeof parseChatbotDecision>;
    let aiData: any = null;
    let aiError = "";
    for (const jsonMode of closing ? [] : [true, false]) {
      const result = await chatWithFailover(candidates, {
        max_tokens: Math.max(1500, Math.min(route.maxTokens || 700, 2500)), temperature: 0.2,
        ...(jsonMode ? { response_format: { type: "json_object" } } : {}),
        messages: [{ role: "system", content: system }, { role: "user", content: prompt }],
      }, 20_000, Math.max(6000, left() - 6000));
      if (!result.ok) { aiError = result.errors.slice(-2).join(" | ").slice(0, 300); continue; }
      aiData = result.data;
      const c = aiData?.choices?.[0]?.message?.content;
      decision = parseChatbotDecision(typeof c === "string" ? c : Array.isArray(c) ? c.map((x: any) => x?.text || "").join("") : "");
      if (decision) { await sb.from("whatsapp_bot_runs").update({ model: result.used.model }).eq("id", runId); break; }
      if (left() < 12_000) break;
    }
    // IA fora do ar ou resposta ilegível: os produtos já conferidos no Magento bastam para responder o preço.
    const plainReply = !decision && catalog.asked && !softMiss ? plainAnswer(catalogProducts) : null;
    if (plainReply) decision = { reply: plainReply, handoff: false, reason: "Respondido sem a IA.", confidence: 1, cartAction: "none", sku: "", sector: "", showCards: false, quantity: 0 };
    if (!decision && !aiData) throw new Error(`Serviço de IA indisponível. ${aiError}`);
    await sb.from("whatsapp_bot_runs").update({
      confidence: decision?.confidence ?? null,
      input_tokens: Number.isFinite(Number(aiData?.usage?.prompt_tokens)) ? Number(aiData.usage.prompt_tokens) : null,
      output_tokens: Number.isFinite(Number(aiData?.usage?.completion_tokens)) ? Number(aiData.usage.completion_tokens) : null,
    }).eq("id", runId);
    const saidBy = (direction: string) => messages.filter((m) => m.direction === direction).map((m) => withoutAdBlock(String(m.content || "")));
    if (decision && compared) decision.showCards = false;
    // A IA escreveu um valor diferente do Magento: vai a condição certa, nunca o número errado.
    if (decision && !decision.handoff && ["none", "waitlist"].includes(decision.cartAction)) {
      const checked = guardPrices(decision.reply, { products: catalogProducts, cart: cartItems, known: [...faq.items.map((f) => f.a), systemPrompt, ...saidBy("out")] });
      if (checked.fixed) console.warn("[whatsapp-chatbot] valor da IA corrigido:", runId);
      const facts = checked.reply ? guardFacts(checked.reply, { products: catalogProducts, links: (catalog.feed || []).map((f) => f.link), known: [...faq.items.map((f) => f.a), systemPrompt, customerContext, ...saidBy("out")], customer: saidBy("in") }) : null;
      if (facts?.fixed.length) console.warn("[whatsapp-chatbot] resposta da IA corrigida:", facts.fixed.join(", "), runId);
      if (facts?.reply) decision.reply = facts.reply;
      else if (facts) { decision.handoff = true; decision.reason = "Resposta da IA sem dado confirmado: um vendedor precisa responder."; }
      else { decision.handoff = true; decision.reason = "Valor não confirmado no Magento: um vendedor precisa informar o preço."; }
    }
    // Produto da ação: o que está nos dados desta mensagem ou um já mostrado na conversa, reconferido no Magento agora.
    const actionProduct = async (sku: string) => {
      const here = catalogProducts.find((p) => p.sku === sku);
      if (here || !sku || !skuWasShown(sku, `${transcript}\n${[...marked.values()].join("\n")}`, cartItems)) return here || null;
      const r = await searchMagentoCatalog(sb, sku);
      return r.products.find((p) => p.sku === sku) || null;
    };
    if (decision && !decision.handoff && ["add_item", "set_quantity", "remove_item"].includes(decision.cartAction)) {
      const action = decision.cartAction as "add_item" | "set_quantity" | "remove_item";
      const inCart = cartItems.find((item) => item.sku === decision!.sku);
      const quantity = decision.quantity;
      let next: any[] | null = null, askVolt: string | null = null;
      if (action !== "add_item" && !inCart) {
        decision.reply = `${cartSummary(cartItems)}\n\nQual desses itens você quer alterar?`;
      } else if (action === "remove_item") {
        next = changeCart(cartItems, action, inCart, 0);
        decision.reply = `Pronto, tirei ${inCart.name}.\n\n${cartSummary(next)}\n\n${next.length ? "Quer mudar mais alguma coisa ou posso montar o pedido?" : "Quer que eu procure outro produto para você?"}`;
      } else {
        const product = await actionProduct(decision.sku);
        const total = action === "add_item" ? quantity + Number(inCart?.quantity || 0) : quantity;
        if (!Number.isInteger(quantity) || quantity < 1 || quantity > 100) {
          decision.handoff = true;
          decision.reason = "Quantidade inválida. É necessária confirmação do cliente.";
        } else if (!product) {
          decision.handoff = true;
          decision.reason = "Produto não identificado de forma inequívoca no catálogo Magento.";
        } else if (product.inStock === false) {
          decision.reply = `${product.name} (SKU ${product.sku}) está sem estoque no momento.\n\nQuer que eu te avise por aqui assim que chegar, ou prefere ver uma opção parecida?`;
          decision.showCards = false;
        } else if (product.inStock !== true || product.stockQty === null || product.stockQty < total) {
          decision.handoff = true;
          decision.reason = "Stock insuficiente ou não confirmado pelo Magento.";
        } else if (action === "add_item" && !inCart && (askVolt = voltageAsk(product, quantity, saidBy("in"), saidBy("out")))) {
          decision.reply = askVolt;
          decision.showCards = false;
        } else {
          next = changeCart(cartItems, action, product, quantity);
          const extras = action === "add_item" && left() > 22_000 ? accessoriesText(await accessoriesFor(sb, product.sku, next.map((i: any) => i.sku))) : "";
          decision.reply = `${action === "add_item" ? `Adicionei ${quantity}x ${product.name}.` : `Pronto, agora são ${quantity}x ${product.name}.`}\n\n${cartSummary(next)}\n\n${extras}${extras ? "Quer incluir algum deles" : "Quer acrescentar mais algum produto"} ou posso montar o pedido?`;
          decision.showCards = false;
        }
      }
      if (next) {
        await saveCart(next);
        cartItems = next;
      }
    }

    if (decision && !decision.handoff && decision.cartAction === "waitlist") {
      const wl = await actionProduct(decision.sku);
      if (!wl || wl.inStock !== false) {
        decision.cartAction = "none"; // só entra na lista produto confirmado SEM estoque no Magento
      } else {
        const joined = await joinWaitlist(wl, decision.quantity >= 1 ? decision.quantity : 1);
        if (joined && !/avis/i.test(decision.reply)) decision.reply = `Combinado! Vou te avisar por aqui assim que ${wl.name} voltar ao estoque.`;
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
          const { data: previousOrder } = await sb.from("pdv_orders").select("id, payment_link, total_value, status")
            .eq("id", shoppingCart.checkout_order_id).maybeSingle();
          if (previousOrder?.payment_link && ["awaiting_payment", "sent"].includes(previousOrder.status)) {
            checkout = { pdv_order_id: previousOrder.id, checkout_url: previousOrder.payment_link, total_value: previousOrder.total_value };
          }
        }
        // Antes de montar: preço e estoque de agora, igual ao site.
        const fresh = checkout || left() < 24_000 ? null : await freshCart(sb, cartItems, 7000);
        if (fresh?.changed) { cartItems = fresh.items; await saveCart(cartItems); }
        if (fresh?.missing.length) decision.reply = `${fresh.note}\n\n${cartSummary(cartItems)}\n\nQuer que eu tire ${fresh.missing.length > 1 ? "esses itens" : "esse item"} e siga com o restante, ou prefere ver uma opção parecida?`;
        const priceNote = fresh?.note && !fresh.missing.length ? `${fresh.note}\n\n` : "";
        if (!checkout && !fresh?.missing.length) {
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
        if (checkout) {
        checkoutOrderId = checkout.pdv_order_id;
        decision.reply = `${priceNote}Pronto! Deixei seu carrinho montado na loja (produtos: ${cartItems.map((i) => `${i.quantity}x ${i.name}`).join(", ")}). Subtotal: ${Number(checkout.total_value).toLocaleString("pt-BR", { style: "currency", currency: "BRL" })} a prazo, sem o frete: ${conditions(Number(checkout.total_value))}.

É só entrar com o seu login por este link seguro, conferir o endereço, escolher o frete e finalizar o pagamento: ${checkout.checkout_url}

O pedido só é considerado pago após a confirmação da loja.`;
        }
      }
    }

    if (canAutoReply(decision) && decision.cartAction === "none" && !decision.showCards
      && repeatsItself(decision.reply, messages.filter((m) => m.direction === "out").slice(-3).map((m) => String(m.content || "")))) {
      decision.handoff = true;
      decision.reason = "O robô estava repetindo a mesma resposta: o cliente precisa de outra ajuda.";
    }
    if (!canAutoReply(decision)) {
      const reason = decision?.reason || "A IA não conseguiu responder com confiança suficiente.";
      await recordHandoff(sb, inbox_id, conversation, runId, reason, incomingText, decision?.sector || "");
      await markRun(sb, runId, "handoff", { handoff_reason: reason });
      customerAnswered = true;
      await tellHandoff(sb, inbox, conversation, decision?.sector || "");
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

    // Cards de produtos: carrossel (até 6 envios por dia); se já foi mostrado o mesmo conjunto ou o carrossel falhar, vai em links.
    let cardPlan: { mode: "carousel" | "links"; cards: any[]; links: any[] } | null = null;
    if (decision.showCards && !decision.handoff) {
      const built = buildProductCards(decision.sku && catalogProducts.some((p) => p.sku === decision!.sku) ? catalogProducts.filter((p) => p.sku === decision!.sku) : catalogProducts, catalog.feed || []);
      if (built.links.length) {
        let prev: any[] = [];
        try {
          const { data: prevRows } = await sb.from("whatsapp_card_sends").select("kind, skus, ok, created_at")
            .eq("conversation_id", conversation_id).order("created_at", { ascending: false }).limit(12);
          prev = (prevRows || []).filter((r: any) => Date.now() - new Date(r.created_at).getTime() < 24 * 3600_000);
        } catch (_) { /* tabela ausente: trata como primeiro envio */ }
        const wanted = built.links.map((l) => l.sku).sort().join(",");
        const sameBefore = prev.some((r) => r.kind === "carousel" && r.ok && [...(r.skus || [])].sort().join(",") === wanted);
        const carousels = prev.filter((r) => r.kind === "carousel" && r.ok).length;
        // Todas as APIs mandam foto + link: AstraCall/CHCall em carrossel; Meta em cards com botão; Evolution e GoEvolution em foto com legenda.
        const canCarousel = built.cards.length > 0 && carousels < 6 && !sameBefore;
        cardPlan = { mode: canCarousel ? "carousel" : "links", cards: built.cards, links: built.links };
        if (cardPlan.mode === "links") {
          decision.reply = `${decision.reply}\n\n${linksText(cardPlan.links)}\n\nOs links abriram direitinho para você? Se preferir, me diga qual quer que eu já separo no carrinho.`.slice(0, 3500);
        }
      }
    }

    const deliver = async (content: string, interactive?: any, imageUrl?: string) => {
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
        ...(imageUrl ? { media_type: "image", media_url: imageUrl } : {}),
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

    customerAnswered = true;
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
          const cards = cardPlan.cards;
          let sentCards: { ok: boolean } = { ok: false };
          if (["astracall_api", "chcall_api"].includes(inbox.provider)) {
            sentCards = await deliver("[Carrossel de produtos] " + cards.map((c) => `${c.title} (SKU ${c.sku})`).join(" | "), {
              kind: "carousel", body: cards.length > 1 ? "Separei estas opções para você 👇" : "Olha ele aqui 👇",
              cards: cards.map((c) => ({
                imageUrl: c.imageUrl, title: c.title, body: c.body,
                buttons: [{ id: "ver:" + c.sku, text: "Ver produto", type: "cta_url", value: c.link }, { id: "quero:" + c.sku, text: "Quero este", type: "quick_reply" }],
              })),
            });
          } else {
            const shown = cards.slice(0, 3);
            const missing: any[] = [];
            for (const c of shown) {
              const text = `*${c.title}*\n${c.body}`;
              // A API oficial só aceita foto JPG/PNG no card: WebP vai sem foto, mas com o botão do produto.
              const noPhoto = inbox.provider === "meta_cloud_api" && /\.(?:webp|avif|gif)(?:\?|$)/i.test(c.imageUrl);
              const r = await deliver(`${text}\n${c.link}`, { kind: "product", body: text, url: c.link, imageUrl: noPhoto ? undefined : c.imageUrl, buttonText: "Ver produto" }, c.imageUrl);
              if (r.ok) sentCards = { ok: true }; else { missing.push(c); console.error("[whatsapp-chatbot] card:", r.error); }
            }
            if (sentCards.ok && missing.length) await deliver(linksText(cardPlan.links.filter((l) => missing.some((c) => c.sku === l.sku))));
            // Na API oficial, botões para escolher sem digitar.
            const chosen = shown.filter((c) => !missing.includes(c));
            if (sentCards.ok && inbox.provider === "meta_cloud_api") {
              await deliver("Qual deles você quer?", { kind: "buttons", body: chosen.length > 1 ? "Qual deles você quer?" : "Quer que eu separe este para você?", buttons: chosen.map((c, i) => ({ id: "quero:" + c.sku, text: chosen.length > 1 ? `Quero o ${i + 1}º` : "Quero este" })) });
            }
          }
          await sb.from("whatsapp_card_sends").insert({ conversation_id, kind: "carousel", skus: cardPlan.links.map((l) => l.sku), ok: sentCards.ok });
          if (sentCards.ok && inbox.provider === "meta_cloud_api") { /* os botões já perguntam qual ele quer */ } else if (sentCards.ok) {
            await deliver(cardPlan.cards.length > 1 ? "Algum desses te atende? 😊 Se as fotos não apareceram, me avisa que eu mando os links." : "É esse que você procura? 😊 Se a foto não apareceu, me avisa que eu mando o link.");
          } else {
            await deliver(`Não consegui mostrar os cards, então te mando os links:\n\n${linksText(cardPlan.links)}\n\nConseguiu abrir os links?`);
            await sb.from("whatsapp_card_sends").insert({ conversation_id, kind: "links", skus: cardPlan.links.map((l) => l.sku), ok: true });
          }
        } else {
          await sb.from("whatsapp_card_sends").insert({ conversation_id, kind: "links", skus: cardPlan.links.map((l) => l.sku), ok: true });
        }
      } catch (cardError) { console.error("[whatsapp-chatbot] cards:", cardError); }
    }
    await markRun(sb, runId, "sent", { response_message_id: sentMessage.id, ...(softMiss ? { handoff_reason: SOFT_MISS } : {}) });
    await recordWhatsAppMetric(sb, {
      organizationId: inbox.organization_id, inboxId: inbox_id, conversationId: conversation_id,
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
      // Falha antes de responder: ninguém fica sem retorno, a conversa vai para uma pessoa.
      if (rescue && !customerAnswered) {
        try {
          await recordHandoff(rescue.sb, rescue.inbox.id, rescue.conversation, runId, `O robô não conseguiu responder: ${errorMessage.slice(0, 200)}`);
          await tellHandoff(rescue.sb, rescue.inbox, rescue.conversation, "");
        } catch (e) { console.error("[whatsapp-chatbot] resgate:", e); }
      }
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
