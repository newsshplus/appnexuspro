import { withAuth } from "../_shared/guard.ts";
// Pós-venda: N dias depois do pedido faturado, pergunta a nota (1-5) a quem já tem conversa na caixa escolhida.
// Config em daily_digest_config: postsale_days (0 = desligado) e postsale_inbox_id. Cron a cada 30 min, 9h–19h de Brasília.
import { serve } from "https://deno.land/std@0.168.0/http/server.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
import { digitsOnly } from "../_shared/phone.ts";
import { getInboxSecrets } from "../_shared/inbox-secrets.ts";
import { sendWhatsAppMessage } from "../_shared/whatsapp-provider.ts";
import { bridgeFor } from "../_shared/channel-bridge.ts";

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });
const isoBr = (ms: number) => new Date(ms - 3 * 3600_000).toISOString().slice(0, 10);

serve(withAuth("admin", async (req) => {
  if (req.method === "OPTIONS") return new Response("ok");
  const sb = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);
  const body = await req.json().catch(() => ({}));
  const dryRun = body?.dry_run === true;
  const { data: cfgRow } = await sb.from("system_settings").select("value").eq("key", "daily_digest_config").maybeSingle();
  let cfg: any = {}; try { cfg = JSON.parse(cfgRow?.value || "{}"); } catch (_) { /* vazio */ }
  const days = Number(cfg.postsale_days) || 0;
  if (days <= 0 || !cfg.postsale_inbox_id) return json({ ok: true, skipped: "pós-venda desligado" });
  const brHour = new Date(Date.now() - 3 * 3600_000).getUTCHours();
  if (brHour < 9 || brHour >= 19) return json({ ok: true, skipped: "fora do horário (9h–19h)" });

  const { data: inbox } = await sb.from("whatsapp_inboxes").select("*").eq("id", cfg.postsale_inbox_id).maybeSingle();
  if (!inbox) return json({ error: "Caixa do pós-venda não encontrada." }, 400);
  const isMeta = inbox.provider === "meta_cloud_api";
  if (isMeta && !(cfg.bridge_enabled && cfg.bridge_direct_inbox_id)) return json({ ok: true, skipped: "API oficial exige modelo aprovado; ative a ponte para o número direto ou use uma caixa Evolution." });
  const secrets = await getInboxSecrets(sb, inbox);

  const newest = isoBr(Date.now() - days * 86400_000), oldest = isoBr(Date.now() - (days + 3) * 86400_000);
  const { data: lines } = await sb.from("sales_orders").select("numero_pedido,data_pedido,nome_cliente,cliente,customer_phone,valor_faturavel,is_faturavel")
    .gte("data_pedido", oldest).lte("data_pedido", newest).eq("is_faturavel", true).not("customer_phone", "is", null).limit(3000);
  const orders = new Map<string, { n: string; name: string; phone: string; value: number }>();
  for (const l of lines ?? []) {
    const n = String(l.numero_pedido || ""); const phone = digitsOnly(l.customer_phone);
    if (!n || phone.length < 10) continue;
    const o = orders.get(n) ?? { n, name: String(l.nome_cliente || l.cliente || ""), phone, value: 0 };
    o.value += Number(l.valor_faturavel) || 0; orders.set(n, o);
  }
  const nums = [...orders.keys()];
  const done = new Set<string>();
  for (let i = 0; i < nums.length; i += 200) {
    const { data } = await sb.from("whatsapp_postsale_surveys").select("order_number").in("order_number", nums.slice(i, i + 200));
    for (const d of data ?? []) done.add(d.order_number);
  }
  let sent = 0; const preview: unknown[] = [];
  for (const o of orders.values()) {
    if (done.has(o.n) || sent >= 25) continue;
    const tail = o.phone.slice(-8);
    const { data: conv } = await sb.from("whatsapp_conversations").select("id,contact_phone,contact_name").eq("inbox_id", inbox.id).ilike("contact_phone", `%${tail}`).limit(1).maybeSingle();
    if (!conv) continue; // só quem já conversa conosco: sem mensagem fria
    // um aviso por cliente a cada 30 dias
    const { data: recent } = await sb.from("whatsapp_postsale_surveys").select("id").eq("conversation_id", conv.id).gte("sent_at", new Date(Date.now() - 30 * 86400_000).toISOString()).limit(1);
    if (recent?.length) continue;
    const first = String(conv.contact_name || o.name).split(" ")[0];
    const text = `Olá${first ? " " + first : ""}! Aqui é da equipe. Seu pedido ${o.n} já deve ter chegado. 📦\n\nDe 1 a 5, que nota você dá para a sua experiência com a gente? Responda só com o número. Sua opinião ajuda muito! 🙏`;
    if (dryRun) { preview.push({ order: o.n, to: `…${tail}`, text }); sent++; continue; }
    const tgt = isMeta ? await bridgeFor(sb, inbox, conv.contact_phone, conv.contact_name || o.name, cfg) : { inbox, secrets, conversationId: conv.id, phone: digitsOnly(conv.contact_phone) };
    if (!tgt) continue;
    const resp = await sendWhatsAppMessage({ provider: tgt.inbox.provider || "evolution_api", inbox: tgt.inbox, secrets: tgt.secrets, phone: tgt.phone, content: text });
    if (!resp.ok) { console.error("[whatsapp-postsale] envio recusado", o.n, resp.status); continue; }
    await sb.from("whatsapp_postsale_surveys").insert({ order_number: o.n, conversation_id: tgt.conversationId, inbox_id: tgt.inbox.id, contact_phone: conv.contact_phone, contact_name: conv.contact_name || o.name, order_value: o.value });
    await sb.from("whatsapp_messages").insert({ conversation_id: tgt.conversationId, inbox_id: tgt.inbox.id, organization_id: tgt.inbox.organization_id, direction: "out", content: text, status: "sent", sent_by: null });
    await sb.from("whatsapp_conversations").update({ last_message_at: new Date().toISOString(), last_message_preview: text.slice(0, 120) }).eq("id", tgt.conversationId);
    sent++;
    await new Promise((r) => setTimeout(r, 2000 + Math.random() * 3000));
  }
  await sb.from("whatsapp_postsale_surveys").update({ status: "expired" }).in("status", ["sent", "awaiting_comment"]).lt("sent_at", new Date(Date.now() - 7 * 86400_000).toISOString());
  return json({ ok: true, dry_run: dryRun, sent, preview });
}));
