import { withAuth } from "../_shared/guard.ts";
// Alerta de demora na hora: conversa atribuída a um vendedor em que o cliente espera resposta humana além do limite
// (em minutos de horário comercial). Registra o alerta (aparece como pop-up para o vendedor) e avisa o gestor por WhatsApp.
// Limite em daily_digest_config.slow_reply_minutes (0/vazio = desligado). Cron a cada 2 min.
import { serve } from "https://deno.land/std@0.168.0/http/server.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
import { getInboxSecrets } from "../_shared/inbox-secrets.ts";
import { sendWhatsAppMessage } from "../_shared/whatsapp-provider.ts";
import { businessMinutes, inBusinessHours, loadHours } from "../_shared/seller-metrics.ts";

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });

serve(withAuth("admin", async (req) => {
  if (req.method === "OPTIONS") return new Response("ok");
  const sb = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);
  const { data: cfgRow } = await sb.from("system_settings").select("value").eq("key", "daily_digest_config").maybeSingle();
  let cfg: any = {}; try { cfg = JSON.parse(cfgRow?.value || "{}"); } catch (_) { /* vazio */ }
  const limit = Number(cfg.slow_reply_minutes) || 0;
  if (limit <= 0) return json({ ok: true, skipped: "alerta de demora desligado" });

  const hours = await loadHours(sb);
  const now = new Date();
  if (!inBusinessHours(now, hours)) return json({ ok: true, skipped: "fora do horário comercial" });

  const { data: convs } = await sb.from("whatsapp_conversations").select("id,assigned_to,contact_name,contact_phone,inbox_id")
    .eq("status", "open").not("assigned_to", "is", null).gte("last_message_at", new Date(Date.now() - 8 * 3600_000).toISOString()).limit(300);
  const ids = (convs ?? []).map((c: any) => c.id);
  if (!ids.length) return json({ ok: true, alerts: 0 });
  const { data: msgs } = await sb.from("whatsapp_messages").select("conversation_id,direction,created_at,sent_by")
    .in("conversation_id", ids).gte("created_at", new Date(Date.now() - 8 * 3600_000).toISOString()).order("conversation_id").order("created_at").limit(20000);

  const pending = new Map<string, Date>();
  for (const m of msgs ?? []) {
    if (m.direction === "in") { if (!pending.has(m.conversation_id)) pending.set(m.conversation_id, new Date(m.created_at)); }
    else if (m.sent_by) pending.delete(m.conversation_id);
  }

  const names = new Map<string, string>();
  const { data: sellers } = await sb.from("seller_assignments").select("user_id,seller_name");
  for (const s of sellers ?? []) names.set(s.user_id, s.seller_name);

  let created = 0; const manager: string[] = [];
  for (const c of convs ?? []) {
    const since = pending.get(c.id); if (!since) continue;
    const waited = businessMinutes(since, now, hours);
    if (waited < limit) continue;
    const { error } = await sb.from("whatsapp_slow_reply_alerts").insert({ conversation_id: c.id, assigned_to: c.assigned_to, inbound_at: since.toISOString(), waited_minutes: Math.round(waited), contact_name: c.contact_name || c.contact_phone });
    if (error) continue; // já alertado para esta mensagem (UNIQUE)
    created++;
    manager.push(`• ${c.contact_name || c.contact_phone} está esperando há ${Math.round(waited)} min com ${names.get(c.assigned_to) || "um vendedor"}`);
  }

  if (manager.length && cfg.slow_reply_notify_manager !== false && cfg.inbox_id && (cfg.phones || []).length) {
    const { data: inbox } = await sb.from("whatsapp_inboxes").select("*").eq("id", cfg.inbox_id).maybeSingle();
    if (inbox) {
      const secrets = await getInboxSecrets(sb, inbox);
      const text = `⏱️ *Cliente esperando resposta* (limite ${limit} min)\n${manager.slice(0, 10).join("\n")}${manager.length > 10 ? `\n… e mais ${manager.length - 10}` : ""}`;
      for (const phone of cfg.phones) await sendWhatsAppMessage({ provider: inbox.provider || "evolution_api", inbox, secrets, phone, content: text });
    }
  }
  return json({ ok: true, alerts: created });
}));
