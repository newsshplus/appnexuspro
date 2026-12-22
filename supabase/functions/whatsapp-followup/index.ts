import { withAuth } from "../_shared/guard.ts";
// Follow-up automático: reenvia mensagens a clientes que pararam de responder, conforme a cadência de cada caixa.
// Desligado por padrão (whatsapp_followup_rules.enabled). Chamado por pg_cron (service role) a cada 15 min.
import { serve } from "https://deno.land/std@0.168.0/http/server.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
import { digitsOnly } from "../_shared/phone.ts";
import { getInboxSecrets } from "../_shared/inbox-secrets.ts";
import { sendWhatsAppMessage } from "../_shared/whatsapp-provider.ts";
import { ORDER_NOTICE_MARK } from "../_shared/order-status.ts";
import { CART_NOTICE_MARK, HANDOFF_NOTICE, followupText, type FollowupContext } from "../_shared/chatbot-flow.ts";
import { gaveUp } from "../_shared/bot-talk.ts";
import { pendingReminders } from "../_shared/bot-reminder.ts";
import { optedOut } from "../_shared/customer-target.ts";
import { bridgeFor, loadConfig } from "../_shared/channel-bridge.ts";

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });
const HOUR = 3600_000;

/** Carrinho aberto ou último produto mostrado, para a retomada falar do que o cliente queria. "comprou" = não cobrar retorno. */
async function contextFor(sb: any, conversationId: string): Promise<FollowupContext | "comprou"> {
  try {
    const { data: cart } = await sb.from("whatsapp_shopping_carts").select("items, status, checkout_order_id").eq("conversation_id", conversationId).maybeSingle();
    const items = Array.isArray(cart?.items) ? cart.items : [];
    if (items.length && cart.status !== "closed") {
      let checkoutUrl: string | null = null;
      if (cart.checkout_order_id) {
        const { data: order } = await sb.from("pdv_orders").select("status, payment_link").eq("id", cart.checkout_order_id).maybeSingle();
        if (order?.status === "paid") return "comprou";
        if (order && !["canceled", "expired"].includes(String(order.status))) checkoutUrl = order.payment_link || null;
      }
      return { items, checkoutUrl };
    }
    const { data: shown } = await sb.from("whatsapp_card_sends").select("skus").eq("conversation_id", conversationId).eq("ok", true).order("created_at", { ascending: false }).limit(1).maybeSingle();
    const sku = shown?.skus?.[0];
    if (sku) {
      const { data: p } = await sb.from("google_feed_products").select("title, link").eq("product_id", sku).maybeSingle();
      if (p?.title) return { product: { name: p.title, link: p.link } };
    }
  } catch (e) { console.error("[whatsapp-followup] contexto", e); }
  return {};
}

serve(withAuth("admin", async (req) => {
  if (req.method === "OPTIONS") return new Response("ok");
  const supabase = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);
  const body = await req.json().catch(() => ({}));
  const dryRun = body?.dry_run === true;

  // Hora de Brasília (UTC-3, sem horário de verão).
  const brHour = (new Date(Date.now() - 3 * HOUR)).getUTCHours();

  const { data: rules } = await supabase.from("whatsapp_followup_rules").select("*").eq("enabled", true);
  const summary: Record<string, unknown>[] = [];
  const bridgeCfg = await loadConfig(supabase);
  const booked = await pendingReminders(supabase); // o cliente já disse quando quer ser chamado

  for (const rule of rules ?? []) {
    const steps: { delay_hours: number; message: string }[] = Array.isArray(rule.steps) ? rule.steps : [];
    if (!steps.length) continue;
    if (brHour < rule.start_hour || brHour >= rule.end_hour) { summary.push({ inbox: rule.inbox_id, skipped: "fora do horário" }); continue; }

    const { data: inbox } = await supabase.from("whatsapp_inboxes").select("*").eq("id", rule.inbox_id).maybeSingle();
    if (!inbox || (inbox.status && inbox.status !== "connected")) { summary.push({ inbox: rule.inbox_id, skipped: "caixa desconectada" }); continue; }
    const secrets = await getInboxSecrets(supabase, inbox);

    // Candidatas: conversas abertas, silenciosas há pelo menos o menor atraso.
    const minDelay = Math.min(...steps.map((s) => Number(s.delay_hours) || 24));
    const cutoff = new Date(Date.now() - minDelay * HOUR).toISOString();
    const { data: convs } = await supabase.from("whatsapp_conversations")
      .select("id, contact_phone, contact_name, last_message_at, handoff_status, status")
      .eq("inbox_id", inbox.id).eq("status", "open").lte("last_message_at", cutoff)
      .order("last_message_at", { ascending: true }).limit(200);

    let sent = 0;
    for (const c of convs ?? []) {
      if (sent >= rule.max_per_run) break;
      if (c.handoff_status === "pending" || booked.has(c.id)) continue; // há humano a assumir ou retorno marcado

      const { data: last } = await supabase.from("whatsapp_messages").select("direction, created_at, status, content")
        .eq("conversation_id", c.id).order("created_at", { ascending: false }).limit(1).maybeSingle();
      if (!last || last.direction !== "out" || last.status === "failed") continue; // cliente respondeu ou nunca falamos
      if (String(last.content || "").includes(HANDOFF_NOTICE)) continue; // o cliente espera a nossa equipe
      if ([ORDER_NOTICE_MARK, CART_NOTICE_MARK].some((m) => String(last.content || "").startsWith(m))) continue; // aviso automático não pede resposta
      const { count: inbound } = await supabase.from("whatsapp_messages").select("id", { count: "exact", head: true })
        .eq("conversation_id", c.id).eq("direction", "in");
      if (!inbound) continue; // nunca fale primeiro: só reativa quem já conversou

      const { data: st } = await supabase.from("whatsapp_followup_state").select("*").eq("conversation_id", c.id).maybeSingle();
      let stepDone = st?.step_done ?? 0;
      // Cliente falou depois do último follow-up: recomeça a cadência.
      if (st?.last_sent_at) {
        const { count: replied } = await supabase.from("whatsapp_messages").select("id", { count: "exact", head: true })
          .eq("conversation_id", c.id).eq("direction", "in").gt("created_at", st.last_sent_at);
        if (replied) stepDone = 0;
      }
      if (st?.stopped && stepDone >= steps.length) continue;
      if (stepDone >= steps.length) continue;

      const next = steps[stepDone];
      const elapsed = Date.now() - new Date(last.created_at).getTime();
      if (elapsed < (Number(next.delay_hours) || 24) * HOUR) continue;

      // Pediu para parar ou desistiu da compra: não insiste.
      if (await optedOut(supabase, c.contact_phone, [c.id])) continue;
      const { data: said } = await supabase.from("whatsapp_messages").select("content").eq("conversation_id", c.id).eq("direction", "in").order("created_at", { ascending: false }).limit(1).maybeSingle();
      if (gaveUp(said?.content)) continue;

      let useBridge = false;
      // API oficial da Meta só permite texto livre dentro de 24h da última mensagem do cliente (templates não suportados aqui).
      if (inbox.provider === "meta_cloud_api") {
        const { data: lastIn } = await supabase.from("whatsapp_messages").select("created_at")
          .eq("conversation_id", c.id).eq("direction", "in").order("created_at", { ascending: false }).limit(1).maybeSingle();
        if (!lastIn || Date.now() - new Date(lastIn.created_at).getTime() > 24 * HOUR) { useBridge = true; }
      }

      const nome = String(c.contact_name || "").trim().split(/\s+/)[0] || "";
      const context = await contextFor(supabase, c.id);
      if (context === "comprou") continue;
      const text = followupText(String(next.message || ""), nome, context);
      if (!text) continue;

      if (dryRun) { summary.push({ conversation: c.id, would_send: text, step: stepDone + 1, via_bridge: useBridge }); sent++; continue; }
      let tgt: { inbox: any; secrets: any; conversationId: string | null; phone: string } = { inbox, secrets, conversationId: c.id, phone: digitsOnly(c.contact_phone) };
      if (useBridge) {
        // Fora da janela de 24h da API oficial: segue pelo número direto, a menos que o cliente já tenha respondido por lá.
        const tail = digitsOnly(c.contact_phone).slice(-8);
        const { data: br } = await supabase.from("whatsapp_channel_bridges").select("direct_conversation_id").eq("phone_tail", tail).maybeSingle();
        if (br?.direct_conversation_id) {
          const { data: st0 } = await supabase.from("whatsapp_followup_state").select("last_sent_at").eq("conversation_id", c.id).maybeSingle();
          const { data: rep } = await supabase.from("whatsapp_messages").select("id").eq("conversation_id", br.direct_conversation_id).eq("direction", "in").gt("created_at", st0?.last_sent_at || new Date(0).toISOString()).limit(1);
          if (rep?.length) continue;
        }
        const b = await bridgeFor(supabase, inbox, c.contact_phone, c.contact_name, bridgeCfg, c.id);
        if (!b) continue;
        tgt = b;
      }

      const resp = await sendWhatsAppMessage({
        provider: tgt.inbox.provider || "evolution_api", inbox: tgt.inbox, secrets: tgt.secrets, phone: tgt.phone, content: text,
      });
      await supabase.from("whatsapp_messages").insert({
        conversation_id: tgt.conversationId, inbox_id: tgt.inbox.id, organization_id: tgt.inbox.organization_id,
        direction: "out", content: text, status: resp.ok ? "sent" : "failed", sent_by: null,
      });
      if (resp.ok) {
        await supabase.from("whatsapp_followup_state").upsert({
          conversation_id: c.id, step_done: stepDone + 1, last_sent_at: new Date().toISOString(),
          stopped: stepDone + 1 >= steps.length, updated_at: new Date().toISOString(),
        });
        await supabase.from("whatsapp_conversations").update({ last_message_at: new Date().toISOString(), last_message_preview: text.slice(0, 120) }).eq("id", tgt.conversationId);
        sent++;
        await new Promise((r) => setTimeout(r, 1500 + Math.random() * 2500)); // ritmo humano entre envios
      } else {
        // não repete na mesma passada; a próxima rodada tenta de novo se o status da mensagem mudar
        console.error("[whatsapp-followup] envio recusado", c.id, resp.status);
      }
    }
    summary.push({ inbox: inbox.id, sent });
  }
  return json({ ok: true, dry_run: dryRun, summary });
}));
