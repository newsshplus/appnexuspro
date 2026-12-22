import { withAuth } from "../_shared/guard.ts";
// Cobrança de orçamento esquecido: proposta do PDV enviada/aguardando pagamento há N dias, sem pagamento, ganha UM lembrete
// por WhatsApp (só para quem já tem conversa na caixa escolhida). Config em daily_digest_config: quote_chase_days (0 = desligado)
// e quote_chase_inbox_id. Cron a cada 30 min, 9h–19h de Brasília.
import { optedOut } from "../_shared/customer-target.ts";
import { serve } from "https://deno.land/std@0.168.0/http/server.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
import { digitsOnly } from "../_shared/phone.ts";
import { getInboxSecrets } from "../_shared/inbox-secrets.ts";
import { sendWhatsAppMessage } from "../_shared/whatsapp-provider.ts";
import { routeFor } from "../_shared/channel-bridge.ts";

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });
const brl = (v: number) => v.toLocaleString("pt-BR", { style: "currency", currency: "BRL" });

serve(withAuth("admin", async (req) => {
  if (req.method === "OPTIONS") return new Response("ok");
  const sb = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);
  const body = await req.json().catch(() => ({}));
  const dryRun = body?.dry_run === true;
  const { data: cfgRow } = await sb.from("system_settings").select("value").eq("key", "daily_digest_config").maybeSingle();
  let cfg: any = {}; try { cfg = JSON.parse(cfgRow?.value || "{}"); } catch (_) { /* vazio */ }
  const days = Number(cfg.quote_chase_days) || 0;
  if (days <= 0 || !cfg.quote_chase_inbox_id) return json({ ok: true, skipped: "cobrança desligada" });
  const brHour = new Date(Date.now() - 3 * 3600_000).getUTCHours();
  if (brHour < 9 || brHour >= 19) return json({ ok: true, skipped: "fora do horário (9h–19h)" });
  const { data: inbox } = await sb.from("whatsapp_inboxes").select("*").eq("id", cfg.quote_chase_inbox_id).maybeSingle();
  if (!inbox) return json({ error: "Caixa da cobrança não encontrada." }, 400);
  const secrets = await getInboxSecrets(sb, inbox);

  const newest = new Date(Date.now() - days * 86400_000).toISOString();
  const step2Days = Number(cfg.quote_chase_step2_days) || 0;
  const oldest = new Date(Date.now() - (days + step2Days + 10) * 86400_000).toISOString();
  const { data: quotes } = await sb.from("pdv_orders").select("id,customer_name,customer_phone,total_value,payment_link,status,created_at")
    .in("status", ["sent", "awaiting_payment"]).gte("created_at", oldest).lte("created_at", newest).not("customer_phone", "is", null).order("created_at").limit(200);
  let sent = 0; const preview: unknown[] = [];
  for (const q of quotes ?? []) {
    if (sent >= 20) break;
    const { data: prior } = await sb.from("pdv_quote_chases").select("step,sent_at").eq("order_id", q.id);
    const s1 = (prior ?? []).find((r: any) => r.step === 1), s2 = (prior ?? []).find((r: any) => r.step === 2);
    if (s2) continue;
    // Escada: 1ª cobrança após N dias; 2ª (com incentivo) após mais M dias sem resposta do cliente.
    const step = s1 ? 2 : 1;
    if (step === 1 && new Date(q.created_at).getTime() > Date.now() - days * 86400_000) continue;
    if (step === 2 && (step2Days <= 0 || new Date(s1.sent_at).getTime() > Date.now() - step2Days * 86400_000)) continue;
    const tail = digitsOnly(q.customer_phone).slice(-8); if (tail.length < 8) continue;
    const { data: conv } = await sb.from("whatsapp_conversations").select("id,contact_phone,contact_name,last_message_at").eq("inbox_id", inbox.id).ilike("contact_phone", `%${tail}`).limit(1).maybeSingle();
    if (!conv) continue;
    // Se o cliente falou conosco depois da proposta, a conversa já está andando: não cobra.
    const { data: lastIn } = await sb.from("whatsapp_messages").select("created_at").eq("conversation_id", conv.id).eq("direction", "in").gt("created_at", q.created_at).limit(1);
    if (lastIn?.length) continue;
    if (await optedOut(sb, conv.contact_phone, [conv.id])) continue; // pediu para não receber mensagens
    const first = String(q.customer_name || conv.contact_name || "").split(" ")[0];
    const text = step === 2
      ? `Olá${first ? " " + first : ""}! Seu orçamento${q.total_value ? ` de ${brl(Number(q.total_value))}` : ""} ainda está reservado para você.${String(cfg.quote_chase_step2_text || "").trim() ? "\n\n" + String(cfg.quote_chase_step2_text).trim().slice(0, 400) : ""}${q.payment_link ? `\n\nÉ só fechar por aqui: ${q.payment_link}` : ""}\n\nSe algo te impediu de fechar (preço, prazo, outro produto), me conta que eu ajudo. 🙂`
      : `Olá${first ? " " + first : ""}! Passando para saber se conseguiu ver o orçamento${q.total_value ? ` de ${brl(Number(q.total_value))}` : ""} que enviamos. 😊${q.payment_link ? `\n\nSe quiser fechar, é só pelo link: ${q.payment_link}` : ""}\n\nPosso ajudar com alguma dúvida ou ajustar algo para você?`;
    if (dryRun) { preview.push({ order: q.id, to: `…${tail}`, text }); sent++; continue; }
    const tgt = await routeFor(sb, inbox, { id: conv.id, contact_phone: conv.contact_phone, contact_name: conv.contact_name || q.customer_name }, cfg);
    if (!tgt) continue;
    const resp = await sendWhatsAppMessage({ provider: tgt.inbox.provider || "evolution_api", inbox: tgt.inbox, secrets: tgt.secrets, phone: tgt.phone, content: text });
    if (!resp.ok) { console.error("[pdv-quote-chase] envio recusado", q.id, resp.status); continue; }
    await sb.from("pdv_quote_chases").insert({ step, order_id: q.id, conversation_id: tgt.conversationId, contact_phone: conv.contact_phone });
    await sb.from("whatsapp_messages").insert({ conversation_id: tgt.conversationId, inbox_id: tgt.inbox.id, organization_id: tgt.inbox.organization_id, direction: "out", content: text, status: "sent", sent_by: null });
    await sb.from("whatsapp_conversations").update({ last_message_at: new Date().toISOString(), last_message_preview: text.slice(0, 120) }).eq("id", tgt.conversationId);
    sent++;
    await new Promise((r) => setTimeout(r, 2000 + Math.random() * 3000));
  }
  return json({ ok: true, dry_run: dryRun, sent, preview });
}));
