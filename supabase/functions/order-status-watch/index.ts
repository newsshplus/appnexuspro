import { withAuth } from "../_shared/guard.ts";
// Aviso de pedido no WhatsApp: acompanha status, recados e rastreio dos pedidos do Magento e avisa o cliente quando algo muda.
// Config em daily_digest_config: order_watch_enabled, order_watch_inbox_id, order_watch_cold, order_watch_since.
// Cron a cada 10 min (8h–20h). {increment_id}: confere um pedido agora (usado quando o vendedor envia o rastreio pelo Nexus).
import { reminderRound } from "../_shared/bot-reminder.ts";
import { serve } from "https://deno.land/std@0.168.0/http/server.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
import { loadConfig } from "../_shared/channel-bridge.ts";
import { appConfig, pushToCustomer } from "../_shared/app-store.ts";
import { deliverText, findTarget } from "../_shared/customer-target.ts";
import { freightOf, loadCarriers, orderTrack } from "../_shared/freight-track.ts";
import { magentoApi } from "../_shared/magento-orders.ts";
import { isMarketplace, mailText, nfeKeyOf, orderPhones, phoneKey, planNotice, stageOf, type Reading, type WatchState } from "../_shared/order-status.ts";
import { readTracking } from "../_shared/order-tracking.ts";
import { freeLock, readJson, saveJson, takeLock } from "../_shared/setting-lock.ts";

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });
const STATE = "order_watch_state", LOCK = "order_watch_lock";
const DAY = 86400_000, MAX_SENDS = 20, MAX_COLD = 5, TRACK_EVERY = 3 * 3600_000;
type Store = { cursor: string; orders: Record<string, WatchState> };
const magentoDate = (ms: number) => new Date(ms).toISOString().slice(0, 19).replace("T", " ");
const when = (o: any) => Date.parse(String(o.updated_at).replace(" ", "T") + "Z") || 0;

serve(withAuth("admin", async (req) => {
  const sb = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);
  const body = await req.json().catch(() => ({}));
  const dryRun = body?.dry_run === true;
  const only = String(body?.increment_id || "").trim();
  // O mesmo cron (10 min) envia os retornos que o cliente marcou com o robô, com ou sem o aviso de pedido ligado.
  if (!dryRun && !only) await reminderRound(sb).then((x) => (x.sent || x.dropped) && console.log("[bot-reminder]", JSON.stringify(x)), (e) => console.error("[bot-reminder]", e));
  const cfg = await loadConfig(sb);
  if (!dryRun && (!cfg.order_watch_enabled || !cfg.order_watch_inbox_id)) return json({ ok: true, skipped: "aviso de pedido desligado" });
  if (!cfg.order_watch_inbox_id) return json({ error: "Escolha a caixa de envio e salve antes de ver a prévia." }, 400);
  const hour = new Date(Date.now() - 3 * 3600_000).getUTCHours();
  if (!dryRun && (hour < 8 || hour >= 20)) return json({ ok: true, skipped: "fora do horário (8h–20h): sai na próxima manhã" });
  const { data: inbox } = await sb.from("whatsapp_inboxes").select("*").eq("id", cfg.order_watch_inbox_id).maybeSingle();
  if (!inbox) return json({ error: "Caixa do aviso de pedido não encontrada." }, 400);

  let mine = dryRun || await takeLock(sb, LOCK, 4 * 60_000);
  // Envio feito agora pelo vendedor: espera a conferência automática terminar.
  for (let i = 0; !mine && only && i < 8; i++) { await new Promise((r) => setTimeout(r, 3000)); mine = await takeLock(sb, LOCK, 4 * 60_000); }
  if (!mine) return json({ ok: true, skipped: "conferência em andamento: sai na próxima" });
  const started = Date.now(), left = () => 50_000 - (Date.now() - started);
  try {
    const since = dryRun ? started - 3 * DAY : Date.parse(cfg.order_watch_since || "") || started;
    const store = await readJson<Store>(sb, STATE, { cursor: "", orders: {} });
    const api = await magentoApi(sb);
    // Memória: encerrados saem após 5 dias e nenhum pedido é seguido por mais de 60.
    for (const [n, w] of Object.entries(store.orders)) if ((w.d && started - w.d > 5 * DAY) || started - w.m > 60 * DAY) delete store.orders[n];

    let changed: any[] = [];
    if (only) changed = await api.orders([["increment_id", only, "eq"]], { size: 1 });
    else changed = await api.orders([["updated_at", (!dryRun && store.cursor) || magentoDate(dryRun ? since : since - 15 * DAY), "gteq"]], { size: 100, sort: "updated_at", dir: "ASC" });
    const seen = new Set(changed.map((o) => String(o.increment_id)));
    // Pedidos em aberto também são reconferidos: um recado novo nem sempre muda a data do pedido no Magento.
    const pending = only ? [] : Object.entries(store.orders).filter(([n, w]) => !w.d && !seen.has(n)).sort((a, b) => a[1].m - b[1].m).slice(0, 40);
    const open = pending.length ? await api.orders([["entity_id", pending.map(([, w]) => w.i).join(","), "in"]], { size: 40 }) : [];
    const tracks = await api.tracks([...changed, ...open].filter((o) => !["aguardando_pagamento", "cancelado"].includes(String(stageOf(o)))).map((o) => Number(o.entity_id)));

    const app = await appConfig(sb);
    const [freight, carriers] = await Promise.all([freightOf(sb, [...changed, ...open].map((o) => String(o.increment_id))), loadCarriers(sb)]);

    const out = { checked: 0, sent: 0, emails: 0, app: 0, cold: 0, no_contact: 0, failed: 0, preview: [] as unknown[] };
    let budgetOver = false;
    for (const o of [...changed, ...open]) {
      const fromCursor = seen.has(String(o.increment_id));
      if (left() < 9_000 || out.sent + out.emails >= MAX_SENDS * 2) { budgetOver = true; break; }
      const number = String(o.increment_id);
      const step = () => { if (fromCursor && !only && when(o)) store.cursor = String(o.updated_at); };
      if (isMarketplace(o)) { step(); continue; }
      out.checked++;
      const prev = dryRun ? null : store.orders[number] || null;
      const track = orderTrack(o, tracks.get(Number(o.entity_id)) || [], freight, carriers);
      let reading: Reading = null, readAt = prev?.k;
      if (prev && track && !prev.d && prev.t === track.key && started - (prev.k || 0) > TRACK_EVERY && left() > 30_000 && !dryRun) {
        reading = await readTracking(sb, track, nfeKeyOf(o), 15_000);
        readAt = started;
      }
      const name = String(o.customer_firstname || o.billing_address?.firstname || "").trim().split(/\s+/)[0];
      const plan = planNotice(o, track, prev, { now: started, since, firstName: name, reading, explicit: !!only });
      if (readAt) plan.next.k = readAt;
      if (!plan.text) { store.orders[number] = plan.next; step(); continue; }
      const phone = orderPhones(o).find((p) => phoneKey(p)) || "";
      if (dryRun) { out.preview.push({ order: number, to: phone ? `…${phone.replace(/\D/g, "").slice(-4)}` : "sem telefone", email: cfg.order_watch_email !== false && !!o.customer_email, text: plan.text }); if (out.preview.length >= 10) break; continue; }

      const target = phone ? await findTarget(sb, inbox, phone, [o.customer_firstname, o.customer_lastname].filter(Boolean).join(" "), cfg, cfg.order_watch_cold === true && out.cold < MAX_COLD) : null;
      const mail = cfg.order_watch_email !== false && /@/.test(o.customer_email || "") && !prev?.em;
      // Notificação do aplicativo, se o cliente instalou e permitiu.
      const byApp = app.enabled && Number(o.customer_id) > 0 && !prev?.em
        ? await pushToCustomer(sb, Number(o.customer_id), api.site, { title: `Pedido ${number}`, body: mailText(plan.text).split("\n").filter(Boolean).slice(2).join("\n").replace(/^Olá[^!]*!\s*/, "").replace(/Acompanhe por aqui: \S+/, "Toque para acompanhar.").slice(0, 300), url: `/cliente/pedido/${encodeURIComponent(number)}`, tag: `pedido-${number}` })
        : null;
      if (byApp) out.app++;
      if (!target?.conversationId && !mail) { store.orders[number] = plan.next; delete plan.next.em; if (!byApp) out.no_contact++; step(); continue; }
      const hadChat = target?.conversationId ? (await sb.from("whatsapp_messages").select("id").eq("conversation_id", target.conversationId).limit(1)).data?.length : 1;
      // Grava ANTES de enviar: se o servidor cair no meio, o cliente deixa de receber um aviso, mas nunca recebe repetido.
      const done: WatchState = { ...plan.next, ...(target?.conversationId ? { v: target.conversationId } : {}) };
      delete done.x; delete done.em;
      store.orders[number] = done;
      await saveJson(sb, STATE, store);
      // Tem os dois contatos: sai pelos dois. Tem só um: sai por ele.
      const [byChat, byMail] = await Promise.all([target?.conversationId ? deliverText(sb, target, plan.text).catch(() => false) : null, mail ? api.emailCustomer(Number(o.entity_id), mailText(plan.text)) : null]);
      if (byChat) { out.sent++; if (!hadChat) out.cold++; }
      if (byMail) out.emails++;
      if (byChat === false || (byChat === null && byMail === false && !byApp)) {
        out.failed++;
        const tries = (prev?.x || 0) + 1;
        // Volta ao estado anterior para tentar de novo (até 5 vezes), sem repetir o e-mail que já saiu.
        if (tries < 5) store.orders[number] = { ...(prev || { i: plan.next.i, s: null, c: 0, m: started }), x: tries, m: started, ...(byMail || byApp || prev?.em ? { em: 1 as const } : {}) };
      }
      step();
      if (!only) await new Promise((r) => setTimeout(r, 1200 + Math.random() * 1500));
    }
    if (dryRun) return json({ ok: true, dry_run: true, ...out });
    // Cem pedidos alterados no mesmo segundo (importação): avança para não reler sempre os mesmos.
    if (!only && !budgetOver && changed.length === 100 && changed[0].updated_at === changed[99].updated_at) store.cursor = magentoDate(when(changed[99]) + 1000);
    await saveJson(sb, STATE, store);
    return json({ ok: true, ...out, more: budgetOver });
  } catch (e) {
    console.error("[order-status-watch]", e);
    return json({ error: e instanceof Error ? e.message : String(e) }, 500);
  } finally { if (!dryRun) await freeLock(sb, LOCK); }
}));
