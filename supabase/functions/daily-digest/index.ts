import { withAuth } from "../_shared/guard.ts";
// Resumo diário do gestor no WhatsApp (8h de Brasília): vendas de ontem, ligações, tempo de resposta,
// leads perdidos para o bolsão e integrações paradas. Ações: get_config, save_config, preview, send.
import { serve } from "https://deno.land/std@0.168.0/http/server.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
import { digitsOnly } from "../_shared/phone.ts";
import { getInboxSecrets } from "../_shared/inbox-secrets.ts";
import { sendWhatsAppMessage } from "../_shared/whatsapp-provider.ts";
import { brDayWindow, computeSellerMetrics, fmtDur, fmtMin } from "../_shared/seller-metrics.ts";

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });
const brl = (v: number) => v.toLocaleString("pt-BR", { style: "currency", currency: "BRL" });

async function readConfig(sb: any) {
  const { data } = await sb.from("system_settings").select("value").eq("key", "daily_digest_config").maybeSingle();
  try { return JSON.parse(data?.value || "{}"); } catch (_) { return {}; }
}

async function buildDigest(sb: any) {
  const win = brDayWindow(1);
  const dayLabel = new Date(win.from.getTime() - 3 * 3600_000).toLocaleDateString("pt-BR", { timeZone: "UTC", weekday: "long", day: "2-digit", month: "2-digit" });
  const m = await computeSellerMetrics(sb, win);
  const lines: string[] = [`*Resumo de ${dayLabel}*`, ""];

  // Vendas (usa as colunas oficiais de faturamento; nada é recalculado)
  try {
    const iso = (d: Date) => new Date(d.getTime() - 3 * 3600_000).toISOString().slice(0, 10);
    const { data: sales } = await sb.from("sales_orders").select("numero_pedido,valor_faturavel,is_faturavel").eq("data_pedido", iso(win.from)).limit(5000);
    const ok = (sales ?? []).filter((s: any) => s.is_faturavel);
    const orders = new Set(ok.map((s: any) => s.numero_pedido)).size;
    lines.push(`💰 *Vendas:* ${brl(ok.reduce((a: number, s: any) => a + (Number(s.valor_faturavel) || 0), 0))} em ${orders} pedido(s)`);
  } catch (_) { /* sem vendas */ }

  lines.push("", "📞 *Ligações ativas (saída) por vendedor*");
  const active = m.sellers.filter((s) => s.calls_out > 0 || s.calls_in_answered > 0);
  if (!active.length) lines.push("• nenhuma ligação registrada");
  for (const s of active) lines.push(`• ${s.name}: ${s.calls_out} feita(s), ${s.calls_out_answered} atendida(s) · ${s.calls_in_answered} recebida(s) · ${fmtDur(s.talk_seconds)} falados`);
  if (m.missed_calls.length) lines.push(`⚠️ ${m.missed_calls.length} chamada(s) recebida(s) perdida(s)`);

  lines.push("", "⏱️ *Tempo de resposta no WhatsApp (horário comercial)*");
  const resp = m.sellers.filter((s) => s.resp_count > 0 || s.resp_unanswered > 0);
  if (!resp.length) lines.push("• sem conversas respondidas");
  for (const s of resp) lines.push(`• ${s.name}: média ${fmtMin(s.resp_avg_min)} (mediana ${fmtMin(s.resp_median_min)}) em ${s.resp_count} resposta(s)${s.resp_unanswered ? ` · ${s.resp_unanswered} sem resposta` : ""}`);

  lines.push("", "🚨 *Leads perdidos por demora (foram para outro vendedor ou bolsão)*");
  const lost = m.sellers.filter((s) => s.lost_to_pool > 0);
  if (!lost.length) lines.push("• nenhum 👏");
  for (const s of lost) lines.push(`• ${s.name}: ${s.lost_to_pool} lead(s)`);

  try {
    const { data: ps } = await sb.from("whatsapp_postsale_surveys").select("rating").not("rating", "is", null).gte("answered_at", win.from.toISOString()).lt("answered_at", win.to.toISOString());
    if (ps?.length) { const avg = ps.reduce((x: number, r: any) => x + r.rating, 0) / ps.length; const low = ps.filter((r: any) => r.rating <= 3).length; lines.push("", `⭐ *Pós-venda:* ${ps.length} avaliação(ões), nota média ${avg.toFixed(1)}${low ? ` · ${low} nota(s) baixa(s)` : ""}`); }
    const { data: qt } = await sb.from("pdv_orders").select("total_value").in("status", ["sent", "awaiting_payment"]).lt("created_at", new Date(Date.now() - 2 * 86400_000).toISOString()).gte("created_at", new Date(Date.now() - 30 * 86400_000).toISOString());
    if (qt?.length) lines.push("", `📄 *Orçamentos parados (+2 dias, sem pagamento):* ${qt.length} somando ${brl(qt.reduce((x: number, r: any) => x + (Number(r.total_value) || 0), 0))}`);
  } catch (_) { /* tabelas ausentes */ }
  // Itens que pedem atenção
  const alerts: string[] = [];
  try {
    const { count } = await sb.from("whatsapp_product_waitlist").select("id", { count: "exact", head: true }).eq("status", "waiting");
    if (count) alerts.push(`${count} cliente(s) na lista de espera de produto`);
    const { data: inb } = await sb.from("whatsapp_inboxes").select("name,status");
    for (const i of inb ?? []) if (i.status && i.status !== "connected") alerts.push(`caixa WhatsApp "${i.name}" desconectada`);
    const { data: syncs } = await sb.from("system_settings").select("key,value").like("key", "sync_guard_%_last_at");
    for (const s of syncs ?? []) if (s.value && Date.now() - Date.parse(s.value) > 24 * 3600_000) alerts.push(`sincronização "${String(s.key).replace(/^sync_guard_|_last_at$/g, "")}" parada há mais de 24h`);
  } catch (_) { /* ignora */ }
  if (alerts.length) { lines.push("", "🔔 *Atenção*"); for (const a of alerts) lines.push(`• ${a}`); }
  return lines.join("\n");
}

serve(withAuth("admin", async (req) => {
  if (req.method === "OPTIONS") return new Response("ok");
  const sb = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);
  const body = await req.json().catch(() => ({}));
  const action = String(body?.action || "send");

  if (action === "get_config") return json({ config: await readConfig(sb) });
  if (action === "save_config") {
    const c = body?.config || {};
    const cfg = {
      enabled: c.enabled === true,
      inbox_id: c.inbox_id ? String(c.inbox_id) : "",
      phones: (Array.isArray(c.phones) ? c.phones : String(c.phones || "").split(/[,;\s]+/)).map((p: string) => digitsOnly(p)).filter((p: string) => p.length >= 10).slice(0, 10),
      missed_call_inbox_id: c.missed_call_inbox_id ? String(c.missed_call_inbox_id) : "",
      slow_reply_minutes: Math.max(0, Math.min(120, Number(c.slow_reply_minutes) || 0)),
      slow_reply_notify_manager: c.slow_reply_notify_manager !== false,
      postsale_days: Math.max(0, Math.min(60, Number(c.postsale_days) || 0)),
      quote_chase_days: Math.max(0, Math.min(60, Number(c.quote_chase_days) || 0)),
      quote_chase_inbox_id: c.quote_chase_inbox_id ? String(c.quote_chase_inbox_id) : "",
      postsale_inbox_id: c.postsale_inbox_id ? String(c.postsale_inbox_id) : "",
    };
    const { error } = await sb.from("system_settings").upsert({ key: "daily_digest_config", value: JSON.stringify(cfg) }, { onConflict: "key" });
    if (error) return json({ error: error.message }, 400);
    return json({ ok: true, config: cfg });
  }
  if (action === "preview") return json({ text: await buildDigest(sb) });

  // send: pelo cron respeita "enabled"; manual (force) ignora
  const cfg = await readConfig(sb);
  if (!body?.force && !cfg.enabled) return json({ ok: true, skipped: "resumo diário desligado" });
  if (!cfg.inbox_id || !(cfg.phones || []).length) return json({ error: "Configure a caixa de envio e o telefone do gestor." }, 400);
  const { data: inbox } = await sb.from("whatsapp_inboxes").select("*").eq("id", cfg.inbox_id).maybeSingle();
  if (!inbox) return json({ error: "Caixa de envio não encontrada." }, 400);
  const text = await buildDigest(sb);
  const secrets = await getInboxSecrets(sb, inbox);
  const results: unknown[] = [];
  for (const phone of cfg.phones) {
    const r = await sendWhatsAppMessage({ provider: inbox.provider || "evolution_api", inbox, secrets, phone, content: text });
    results.push({ phone: `…${phone.slice(-4)}`, ok: !!r.ok });
  }
  return json({ ok: true, results });
}));
