import { withAuth } from "../_shared/guard.ts";
// Carrinho abandonado no SITE: depois de N horas, uma única mensagem para quem já conversa conosco no WhatsApp.
// Config em daily_digest_config: cart_recovery_hours (0 = desligado) e cart_recovery_inbox_id. Cron a cada 30 min, 9h–19h.
import { serve } from "https://deno.land/std@0.168.0/http/server.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
import { appRound } from "../_shared/app-round.ts";
import { loadConfig } from "../_shared/channel-bridge.ts";
import { CART_NOTICE_MARK } from "../_shared/chatbot-flow.ts";
import { conversationsOf, deliverText, findTarget, optedOut } from "../_shared/customer-target.ts";
import { magentoApi } from "../_shared/magento-orders.ts";
import { phoneKey } from "../_shared/order-status.ts";
import { freeLock, takeLock } from "../_shared/setting-lock.ts";

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });
const LOCK = "cart_recovery_lock";

serve(withAuth("admin", async (req) => {
  const sb = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);
  const body = await req.json().catch(() => ({}));
  // O mesmo cron cuida dos avisos do aplicativo do cliente; um não depende do outro.
  const [r] = await Promise.all([recover(sb, body), body?.dry_run === true ? null : appRound(sb).then((x) => console.log("[app-round]", JSON.stringify(x)), (e) => console.error("[app-round]", e))]);
  return r;
}));

async function recover(sb: any, body: any): Promise<Response> {
  const dryRun = body?.dry_run === true;
  const cfg = await loadConfig(sb);
  const hours = Number(cfg.cart_recovery_hours) || 0;
  if (hours <= 0 || !cfg.cart_recovery_inbox_id) return json({ ok: true, skipped: "recuperação de carrinho desligada" });
  const hour = new Date(Date.now() - 3 * 3600_000).getUTCHours();
  if (!dryRun && (hour < 9 || hour >= 19)) return json({ ok: true, skipped: "fora do horário (9h–19h)" });
  const { data: inbox } = await sb.from("whatsapp_inboxes").select("*").eq("id", cfg.cart_recovery_inbox_id).maybeSingle();
  if (!inbox) return json({ error: "Caixa da recuperação de carrinho não encontrada." }, 400);
  if (!dryRun && !(await takeLock(sb, LOCK, 4 * 60_000))) return json({ ok: true, skipped: "em andamento" });
  const started = Date.now();
  try {
    const { data: carts, error } = await sb.from("abandoned_carts").select("id, magento_quote_id, customer_name, customer_email, phone, total_value, items, updated_at, recovered_at, assigned_seller_id")
      .eq("source_type", "quote").is("recovered_at", null).not("phone", "is", null)
      .gte("updated_at", new Date(started - 7 * 86400_000).toISOString()).lte("updated_at", new Date(started - hours * 3600_000).toISOString())
      .order("updated_at", { ascending: false }).limit(200);
    if (error) throw new Error(error.message);
    const ids = (carts || []).map((c: any) => c.id);
    const { data: logs, error: logError } = ids.length ? await sb.from("cart_recovery_log").select("cart_id, phone, sent_at").gte("sent_at", new Date(started - 15 * 86400_000).toISOString()).limit(5000) : { data: [], error: null };
    if (logError) throw new Error(logError.message); // sem o registro não dá para garantir envio único
    const doneCart = new Set((logs || []).map((l: any) => l.cart_id)), donePhone = new Set((logs || []).map((l: any) => phoneKey(l.phone)).filter(Boolean));
    const { data: admin } = await sb.from("user_roles").select("user_id").eq("role", "admin").limit(1).maybeSingle();
    const api = await magentoApi(sb);
    let sent = 0; const preview: unknown[] = [];
    for (const c of carts || []) {
      if (sent >= 15 || Date.now() - started > 42_000) break;
      const key = phoneKey(c.phone);
      const items = (Array.isArray(c.items) ? c.items : []).filter((i: any) => i?.name);
      if (!key || !items.length || doneCart.has(c.id) || donePhone.has(key)) continue;
      const convs = await conversationsOf(sb, c.phone, inbox);
      if (!convs.length) continue; // só quem já conversa conosco
      if (convs.some((v) => v.last_message_at && started - new Date(v.last_message_at).getTime() < 12 * 3600_000)) continue; // conversa em andamento
      if (await optedOut(sb, c.phone, convs.slice(0, 3).map((v) => v.id))) continue;
      // Confere no Magento agora: carrinho ainda aberto e nenhum pedido feito depois dele.
      const live = await api.call(`/V1/carts/${encodeURIComponent(c.magento_quote_id)}`);
      if (!live.ok) { await live.text(); continue; }
      const quote = await live.json();
      if (!quote?.is_active || !(Number(quote.items_count) > 0)) continue;
      if (c.customer_email && (await api.orders([["customer_email", c.customer_email, "eq"], ["created_at", new Date(new Date(c.updated_at).getTime() - 86400_000).toISOString().slice(0, 19).replace("T", " "), "gteq"]], { size: 1 })).length) continue;
      const first = String(c.customer_name || "").trim().split(/\s+/)[0].replace(/^(visitante|cliente)$/i, "");
      const list = items.slice(0, 4).map((i: any) => `• ${Number(i.qty) || 1}x ${i.name}`).join("\n") + (items.length > 4 ? `\n• e mais ${items.length - 4}` : "");
      const text = `${CART_NOTICE_MARK}\n\nOlá${first ? `, ${first}` : ""}! Vi que você deixou estes itens no carrinho do nosso site:\n${list}\n\nPara continuar, entre na sua conta: ${api.site}/checkout/cart/\n\nFicou alguma dúvida sobre o produto, o pagamento ou a entrega? Me conta que eu ajudo. (Se preferir não receber lembretes, responda SAIR.)`;
      if (dryRun) { preview.push({ cart: c.magento_quote_id, to: `…${key.slice(-4)}`, text }); if (preview.length >= 10) break; continue; }
      const target = await findTarget(sb, inbox, c.phone, String(c.customer_name || ""), cfg, false);
      if (!target?.conversationId) continue;
      const owner = c.assigned_seller_id || admin?.user_id;
      const { data: log, error: insertError } = await sb.from("cart_recovery_log").insert({ cart_id: c.id, magento_quote_id: c.magento_quote_id, user_id: owner, seller_name: "Chatbot IA", customer_name: c.customer_name, customer_email: c.customer_email, phone: c.phone, cart_value: c.total_value || 0, message: text, channel: "whatsapp", conversation_id: target.conversationId, inbox_id: target.inbox.id }).select("id").single();
      if (insertError) throw new Error(insertError.message);
      donePhone.add(key);
      if (await deliverText(sb, target, text)) sent++;
      else await sb.from("cart_recovery_log").delete().eq("id", log.id);
      await new Promise((r) => setTimeout(r, 2000 + Math.random() * 2000));
    }
    return json({ ok: true, dry_run: dryRun, sent, preview });
  } catch (e) {
    console.error("[cart-recovery-whatsapp]", e);
    return json({ error: e instanceof Error ? e.message : String(e) }, 500);
  } finally { if (!dryRun) await freeLock(sb, LOCK); }
}
