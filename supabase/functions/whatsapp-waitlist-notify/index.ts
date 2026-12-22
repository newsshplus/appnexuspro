import { withAuth } from "../_shared/guard.ts";
// Avisa por WhatsApp quem estava na lista de espera quando o produto volta ao estoque (confirmado no Magento em tempo real).
import { serve } from "https://deno.land/std@0.168.0/http/server.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
import { backText } from "../_shared/bot-sale.ts";
import { optedOut } from "../_shared/customer-target.ts";
import { digitsOnly } from "../_shared/phone.ts";
import { getInboxSecrets } from "../_shared/inbox-secrets.ts";
import { sendWhatsAppMessage } from "../_shared/whatsapp-provider.ts";
import { bridgeFor, loadConfig } from "../_shared/channel-bridge.ts";
import { searchMagentoCatalog } from "../_shared/whatsapp-magento-catalog.ts";

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });
const HOUR = 3600_000;

serve(withAuth("admin", async (req) => {
  if (req.method === "OPTIONS") return new Response("ok");
  const sb = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);
  const body = await req.json().catch(() => ({}));
  const dryRun = body?.dry_run === true;
  const brHour = new Date(Date.now() - 3 * HOUR).getUTCHours();
  if (brHour < 8 || brHour >= 20) return json({ ok: true, skipped: "fora do horário (8h–20h)" });

  const cfg = await loadConfig(sb);
  const { data: waiting } = await sb.from("whatsapp_product_waitlist").select("*").eq("status", "waiting").order("created_at").limit(300);
  const bySku = new Map<string, any[]>();
  for (const w of waiting ?? []) (bySku.get(w.sku) ?? bySku.set(w.sku, []).get(w.sku)!).push(w);

  const inboxCache = new Map<string, { inbox: any; secrets: any } | null>();
  let sent = 0; const summary: unknown[] = [];
  for (const [sku, entries] of bySku) {
    let product: any = null;
    try { product = (await searchMagentoCatalog(sb, sku)).products.find((p: any) => p.sku === sku); } catch (_) { /* tenta na próxima rodada */ }
    if (!product || product.inStock !== true || !(Number(product.stockQty) > 0)) continue;
    for (const w of entries) {
      if (sent >= 40) break;
      if (!inboxCache.has(w.inbox_id)) {
        const { data: inbox } = await sb.from("whatsapp_inboxes").select("*").eq("id", w.inbox_id).maybeSingle();
        inboxCache.set(w.inbox_id, inbox && (!inbox.status || inbox.status === "connected") ? { inbox, secrets: await getInboxSecrets(sb, inbox) } : null);
      }
      const ctx = inboxCache.get(w.inbox_id);
      if (!ctx) continue;
      // Pediu para parar depois de entrar na lista: não avisa.
      if (await optedOut(sb, w.contact_phone, [w.conversation_id], w.created_at)) { summary.push({ id: w.id, skipped: "pediu para não receber" }); continue; }
      // API oficial da Meta: texto livre só dentro de 24h da última mensagem do cliente.
      let tgt: { inbox: any; secrets: any; conversationId: string | null; phone: string } = { inbox: ctx.inbox, secrets: ctx.secrets, conversationId: w.conversation_id, phone: digitsOnly(w.contact_phone) };
      if (ctx.inbox.provider === "meta_cloud_api") {
        const { data: lastIn } = await sb.from("whatsapp_messages").select("created_at").eq("conversation_id", w.conversation_id).eq("direction", "in").order("created_at", { ascending: false }).limit(1).maybeSingle();
        if (!lastIn || Date.now() - new Date(lastIn.created_at).getTime() > 24 * HOUR) {
          const b = await bridgeFor(sb, ctx.inbox, w.contact_phone, w.contact_name, cfg, w.conversation_id); // fora da janela: segue pelo número direto
          if (!b) { summary.push({ id: w.id, skipped: "janela de 24h" }); continue; }
          tgt = b;
        }
      }
      const nome = String(w.contact_name || "").trim().split(/\s+/)[0] || "";
      const wanted = Math.max(1, Math.min(100, Math.floor(Number(w.quantity) || 1)));
      const text = backText(nome, w.product_name || product.name, product.sku, product.price, Number(product.stockQty) >= wanted ? wanted : 1);
      if (dryRun) { summary.push({ id: w.id, would_send: text }); sent++; continue; }
      const resp = await sendWhatsAppMessage({ provider: tgt.inbox.provider || "evolution_api", inbox: tgt.inbox, secrets: tgt.secrets, phone: tgt.phone, content: text });
      await sb.from("whatsapp_messages").insert({ conversation_id: tgt.conversationId, inbox_id: tgt.inbox.id, organization_id: tgt.inbox.organization_id, direction: "out", content: text, status: resp.ok ? "sent" : "failed", sent_by: null });
      if (resp.ok) {
        await sb.from("whatsapp_product_waitlist").update({ status: "notified", notified_at: new Date().toISOString() }).eq("id", w.id);
        await sb.from("whatsapp_conversations").update({ last_message_at: new Date().toISOString(), last_message_preview: text.slice(0, 120) }).eq("id", tgt.conversationId);
        sent++;
        await new Promise((r) => setTimeout(r, 1500 + Math.random() * 2500));
      } else console.error("[whatsapp-waitlist-notify] envio recusado", w.id, resp.status);
    }
  }
  return json({ ok: true, dry_run: dryRun, sent, summary });
}));
