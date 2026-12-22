import { withAuth } from "../_shared/guard.ts";
// Disparo em massa com cautela: só campanhas "running", horário comercial, poucos envios por rodada, pausa entre
// mensagens, respeita opt-out (tabela + conversas em que o cliente pediu para sair). Agendar a cada 5 min.
import { serve } from "https://deno.land/std@0.168.0/http/server.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
import { normalizeBrPhone, digitsOnly } from "../_shared/phone.ts";
import { getInboxSecrets } from "../_shared/inbox-secrets.ts";
import { messageFor } from "../_shared/broadcast-ab.ts";
import { sendWhatsAppMessage } from "../_shared/whatsapp-provider.ts";

const json = (b: unknown, status = 200) => new Response(JSON.stringify(b), { status, headers: { "Content-Type": "application/json" } });
const OPT_OUT = /^\s*(sair|parar|stop|cancelar|remover|n[aã]o quero( mais)?)\s*[.!]?\s*$/i;

serve(withAuth("admin", async (req) => {
  if (req.method === "OPTIONS") return new Response("ok");
  const sb = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);
  const dryRun = (await req.json().catch(() => ({})))?.dry_run === true;
  const brHour = new Date(Date.now() - 3 * 3600_000).getUTCHours();
  const { data: campaigns } = await sb.from("whatsapp_broadcasts").select("*").eq("status", "running");
  const out: unknown[] = [];

  for (const b of campaigns ?? []) {
    if (brHour < b.start_hour || brHour >= b.end_hour) { out.push({ id: b.id, skipped: "fora do horário" }); continue; }
    const { data: inbox } = await sb.from("whatsapp_inboxes").select("*").eq("id", b.inbox_id).maybeSingle();
    if (!inbox || (inbox.status && inbox.status !== "connected")) { out.push({ id: b.id, skipped: "caixa desconectada" }); continue; }
    if (inbox.provider === "meta_cloud_api") { out.push({ id: b.id, skipped: "API oficial da Meta exige templates aprovados (não suportado)" }); continue; }
    const secrets = await getInboxSecrets(sb, inbox);

    const { data: pend } = await sb.from("whatsapp_broadcast_recipients").select("*")
      .eq("broadcast_id", b.id).eq("status", "pending").limit(b.per_run);
    let sent = 0, failed = 0, skipped = 0;
    for (const r of pend ?? []) {
      const phone = normalizeBrPhone(r.phone);
      const { data: opt } = await sb.from("whatsapp_optouts").select("phone").eq("phone", phone).maybeSingle();
      let blocked = !!opt;
      if (!blocked) {
        const { data: conv } = await sb.from("whatsapp_conversations").select("id").eq("inbox_id", inbox.id).eq("contact_phone", phone).maybeSingle();
        if (conv) {
          const { data: lastIn } = await sb.from("whatsapp_messages").select("content").eq("conversation_id", conv.id).eq("direction", "in")
            .order("created_at", { ascending: false }).limit(1).maybeSingle();
          if (lastIn?.content && OPT_OUT.test(lastIn.content)) {
            blocked = true;
            await sb.from("whatsapp_optouts").upsert({ phone });
          }
        }
      }
      if (phone.length < 12 || blocked) {
        if (!dryRun) await sb.from("whatsapp_broadcast_recipients").update({ status: "skipped", error: blocked ? "opt-out" : "telefone inválido" }).eq("id", r.id);
        skipped++; continue;
      }
      const nome = String(r.name || "").trim().split(/\s+/)[0] || "";
      const text = messageFor(b.message, r.phone).replace(/\{nome\}/gi, nome).replace(/\s{2,}/g, " ").replace(/\s+([,!.?])/g, "$1").trim();
      if (dryRun) { sent++; continue; }
      const resp = await sendWhatsAppMessage({ provider: inbox.provider || "evolution_api", inbox, secrets, phone: digitsOnly(phone), content: text });
      await sb.from("whatsapp_broadcast_recipients").update(resp.ok
        ? { status: "sent", sent_at: new Date().toISOString() } : { status: "failed", error: `HTTP ${resp.status}` }).eq("id", r.id);
      if (resp.ok) sent++; else failed++;
      await new Promise((res) => setTimeout(res, 4000 + Math.random() * 6000)); // 4–10 s entre mensagens
    }
    const { count: left } = await sb.from("whatsapp_broadcast_recipients").select("id", { count: "exact", head: true }).eq("broadcast_id", b.id).eq("status", "pending");
    if (!dryRun && !left) await sb.from("whatsapp_broadcasts").update({ status: "done", updated_at: new Date().toISOString() }).eq("id", b.id);
    out.push({ id: b.id, sent, failed, skipped, left: left ?? 0 });
  }
  return json({ ok: true, dry_run: dryRun, campaigns: out });
}));
