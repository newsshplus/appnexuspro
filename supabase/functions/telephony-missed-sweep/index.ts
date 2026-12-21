import { withAuth } from "../_shared/guard.ts";
// Marca como "perdida" a chamada recebida que ninguém atendeu e, se configurado, avisa o cliente por WhatsApp
// (só quando ele já tem conversa na caixa escolhida). Cron a cada 5 min.
import { serve } from "https://deno.land/std@0.168.0/http/server.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
import { digitsOnly } from "../_shared/phone.ts";
import { getInboxSecrets } from "../_shared/inbox-secrets.ts";
import { bridgeFor } from "../_shared/channel-bridge.ts";
import { sendWhatsAppMessage } from "../_shared/whatsapp-provider.ts";

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });

serve(withAuth("admin", async (req) => {
  if (req.method === "OPTIONS") return new Response("ok");
  const sb = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);
  const { data: cfgRow } = await sb.from("system_settings").select("value").eq("key", "daily_digest_config").maybeSingle();
  let cfg: any = {}; try { cfg = JSON.parse(cfgRow?.value || "{}"); } catch (_) { /* vazio */ }
  const brHour = new Date(Date.now() - 3 * 3600_000).getUTCHours();

  const cutoff = new Date(Date.now() - 2 * 60_000).toISOString();
  const { data: stale } = await sb.from("nexuspro_telephony_call_sessions").select("id,remote_party,assigned_user_id,started_at")
    .eq("direction", "inbound").eq("status", "ringing").lt("started_at", cutoff).limit(50);
  let marked = 0, messaged = 0;
  for (const c of stale ?? []) {
    await sb.from("nexuspro_telephony_call_sessions").update({ status: "missed", ended_at: new Date().toISOString() }).eq("id", c.id).eq("status", "ringing");
    marked++;
    if (!cfg.missed_call_inbox_id || !c.remote_party || brHour < 8 || brHour >= 20) continue;
    const tail = digitsOnly(c.remote_party).slice(-8);
    if (tail.length < 8 || Date.now() - Date.parse(c.started_at) > 3 * 3600_000) continue;
    const { data: conv } = await sb.from("whatsapp_conversations").select("id,contact_phone,contact_name,inbox_id").eq("inbox_id", cfg.missed_call_inbox_id).ilike("contact_phone", `%${tail}`).limit(1).maybeSingle();
    if (!conv) continue;
    const { data: inbox } = await sb.from("whatsapp_inboxes").select("*").eq("id", conv.inbox_id).maybeSingle();
    if (!inbox) continue;
    const text = `${String(conv.contact_name || "").split(" ")[0] || "Olá"}, vimos que você ligou e não conseguimos atender. Em que posso te ajudar? 😊`;
    let tgt: any = { inbox, secrets: await getInboxSecrets(sb, inbox), conversationId: conv.id, phone: digitsOnly(conv.contact_phone) };
    if (inbox.provider === "meta_cloud_api") { tgt = await bridgeFor(sb, inbox, conv.contact_phone, conv.contact_name, cfg); if (!tgt) continue; } // oficial: segue pelo número direto
    const resp = await sendWhatsAppMessage({ provider: tgt.inbox.provider || "evolution_api", inbox: tgt.inbox, secrets: tgt.secrets, phone: tgt.phone, content: text });
    await sb.from("whatsapp_messages").insert({ conversation_id: tgt.conversationId, inbox_id: tgt.inbox.id, organization_id: tgt.inbox.organization_id, direction: "out", content: text, status: resp.ok ? "sent" : "failed", sent_by: null });
    if (resp.ok) { messaged++; await sb.from("whatsapp_conversations").update({ last_message_at: new Date().toISOString(), last_message_preview: text.slice(0, 120) }).eq("id", tgt.conversationId); }
  }
  return json({ ok: true, marked_missed: marked, messaged });
}));
