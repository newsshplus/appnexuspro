import { ALLOWED_ORIGIN } from "../_shared/cors.ts";
import { withAuth } from "../_shared/guard.ts";
// Central de alertas — verifica cada tipo ativo em `alert_rules` e dispara WhatsApp.
// NÃO reimplementa o alerta de câmbio (monitor-cambio continua responsável por ele).
import { serve } from "https://deno.land/std@0.168.0/http/server.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
import { sendWhatsAppMessage } from "../_shared/whatsapp.ts";
import { sendToManagers } from "../_shared/channel-bridge.ts";
import { competitorGaps, bigStalled, coolDown, inStock, listComplaints, salesDrops, toWindow } from "../_shared/alert-rules.ts";

const corsHeaders = {
  "Access-Control-Allow-Origin": ALLOWED_ORIGIN,
  "Access-Control-Allow-Headers":
    "authorization, x-client-info, apikey, content-type",
};

const SUPABASE_URL = Deno.env.get("SUPABASE_URL")!;
const SERVICE_KEY = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;

async function fetchAll<T = any>(builder: () => any, pageSize = 1000): Promise<T[]> {
  const all: T[] = [];
  let from = 0;
  while (true) {
    const { data, error } = await builder().range(from, from + pageSize - 1);
    if (error) throw error;
    if (!data || data.length === 0) break;
    all.push(...(data as T[]));
    if (data.length < pageSize) break;
    from += pageSize;
  }
  return all;
}

/** RFM helpers — replicam a mesma lógica de AdvancedBIPage.tsx */
function quintile(sorted: number[], v: number) {
  if (!sorted.length) return 1;
  const idx = sorted.findIndex((x) => x >= v);
  const pos = idx === -1 ? sorted.length - 1 : idx;
  const q = Math.ceil(((pos + 1) / sorted.length) * 5);
  return Math.max(1, Math.min(5, q));
}
function segmentFromRFM(r: number, f: number, m: number) {
  if (r >= 4 && f >= 4 && m >= 4) return "Campeões";
  if (r >= 3 && f >= 3) return "Clientes Leais";
  if (r >= 4 && f <= 2) return "Novos Promissores";
  if (r <= 2 && f >= 4) return "Em Risco";
  if (r <= 2 && f <= 2 && m >= 4) return "Não Posso Perdê-los";
  if (r <= 1 && f <= 2) return "Hibernando";
  return "Atenção";
}

type Rule = {
  id: string;
  tipo: string;
  nome: string;
  ativo: boolean;
  destinatario: string | null;
  last_run_at: string | null;
  state: Record<string, any>;
};

async function checkEstoqueCritico(sb: any, rule: Rule) {
  const since60 = new Date(Date.now() - 60 * 24 * 60 * 60 * 1000)
    .toISOString()
    .split("T")[0];
  const [feed, inv, reports] = await Promise.all([
    fetchAll(() =>
      sb.from("google_feed_products").select("product_id,title,availability")
    ),
    fetchAll(() =>
      sb.from("magento_inventory").select("sku,qty,is_in_stock")
    ),
    fetchAll(() =>
      sb.from("magento_product_reports")
        .select("sku,sold_count,report_date")
        .gte("report_date", since60)
    ),
  ]);

  const sold: Record<string, number> = {};
  reports.forEach((r: any) => {
    const k = String(r.sku);
    sold[k] = (sold[k] || 0) + Number(r.sold_count || 0);
  });
  const invMap = new Map(inv.map((i: any) => [String(i.sku), i]));

  const critical: { sku: string; name: string; daysLeft: number }[] = [];
  for (const f of feed as any[]) {
    const sku = String(f.product_id);
    const i: any = invMap.get(sku) || {};
    const invQty = Number(i.qty || 0);
    const isInStock = inStock(f.availability, i.is_in_stock);
    const velocity = (sold[sku] || 0) / 60;
    if (velocity <= 0) continue;
    const effectiveQty = invQty > 0 ? invQty : isInStock ? 30 : 0;
    const daysLeft = effectiveQty / velocity;
    if (daysLeft < 7) {
      critical.push({ sku, name: f.title || sku, daysLeft: Number(daysLeft.toFixed(1)) });
    }
  }
  critical.sort((a, b) => a.daysLeft - b.daysLeft);

  const skusNow = critical.map((c) => c.sku);
  // Avisa só o que entrou em estado crítico desde a última checagem.
  const before = new Set<string>(Array.isArray(rule.state?.skus) ? rule.state.skus : []);
  return { critical: critical.filter((c) => !before.has(c.sku)), newState: { skus: skusNow } };
}

async function checkRfmEmRisco(sb: any, rule: Rule) {
  const refDate = new Date();
  const since = new Date(refDate.getTime() - 365 * 24 * 60 * 60 * 1000).toISOString();
  const allOrders = await fetchAll(() =>
    sb.from("magento_orders")
      .select("customer_id,customer_email,customer_name,total_amount,order_date")
      .gte("order_date", since)
  );

  const byCust: Record<string, any> = {};
  allOrders.forEach((o: any) => {
    const key = o.customer_id || o.customer_email;
    if (!key) return;
    if (!byCust[key]) {
      byCust[key] = {
        id: String(key),
        email: o.customer_email,
        name: o.customer_name,
        count: 0,
        total: 0,
        last: o.order_date,
      };
    }
    byCust[key].count++;
    byCust[key].total += Number(o.total_amount || 0);
    if (new Date(o.order_date) > new Date(byCust[key].last)) byCust[key].last = o.order_date;
  });
  const customers = Object.values(byCust) as any[];
  const recencies = customers
    .map((c) => Math.floor((refDate.getTime() - new Date(c.last).getTime()) / 86400000))
    .sort((a, b) => a - b);
  const freqs = customers.map((c) => c.count).sort((a, b) => a - b);
  const mons = customers.map((c) => c.total).sort((a, b) => a - b);

  const atRiskNow: { id: string; name: string; segment: string; total: number }[] = [];
  customers.forEach((c) => {
    const recDays = Math.floor((refDate.getTime() - new Date(c.last).getTime()) / 86400000);
    const R = 6 - quintile(recencies, recDays);
    const F = quintile(freqs, c.count);
    const M = quintile(mons, c.total);
    const seg = segmentFromRFM(R, F, M);
    if (seg === "Em Risco" || seg === "Não Posso Perdê-los") {
      atRiskNow.push({ id: c.id, name: c.name || c.email || c.id, segment: seg, total: c.total });
    }
  });

  const previousIds: string[] = Array.isArray(rule.state?.at_risk_ids)
    ? rule.state.at_risk_ids
    : [];
  const prevSet = new Set(previousIds);
  const newlyAtRisk = atRiskNow.filter((c) => !prevSet.has(c.id));

  return {
    newlyAtRisk,
    newState: { at_risk_ids: atRiskNow.map((c) => c.id) },
  };
}

async function checkReclamacaoNova(sb: any, rule: Rule) {
  const { data, error } = await sb
    .from("reclame_aqui_complaints")
    .select("company_name, company_query, complaints, fetched_at")
    .order("fetched_at", { ascending: false })
    .limit(20);
  if (error) throw error;
  const all = listComplaints(data || []);
  const seen: string[] | null = Array.isArray(rule.state?.seen) ? rule.state.seen : null;
  const known = new Set(seen || []);
  // Primeira execução só memoriza o que já existe, para não avisar reclamação antiga como nova.
  const newComplaints = seen ? all.filter((c) => !known.has(c.key)) : [];
  return { newComplaints, newState: { seen: [...new Set([...all.map((c) => c.key), ...known])].slice(0, 2000) } };
}

const brl = (v: number) => v.toLocaleString("pt-BR", { style: "currency", currency: "BRL", maximumFractionDigits: 0 });

async function checkQuedaVendas(sb: any, rule: Rule) {
  const now = new Date();
  const day = (back: number) => new Date(now.getTime() - 3 * 3600_000 - back * 86400_000).toISOString().slice(0, 10);
  const panel = async (from: string, to: string) => {
    const { data, error } = await sb.rpc("fn_painel_vendas", { p_from: from, p_to: to, p_vendedor: null });
    if (error) throw error;
    return toWindow(data);
  };
  const [last7, prev28] = await Promise.all([panel(day(7), day(1)), panel(day(35), day(8))]);
  const { fresh, fired } = coolDown(salesDrops(last7, prev28), rule.state?.fired, now, 5);
  return { fresh, newState: { fired } };
}

async function checkIntegracaoParada(sb: any, rule: Rule) {
  const [inb, sync] = await Promise.all([
    sb.from("whatsapp_inboxes").select("id,name,status"),
    sb.from("system_settings").select("key,value").like("key", "sync_guard_%_last_at"),
  ]);
  if (inb.error) throw inb.error;
  if (sync.error) throw sync.error;
  const open: { key: string; text: string }[] = [];
  for (const i of inb.data ?? []) if (i.status && i.status !== "connected") open.push({ key: `inbox:${i.id}`, text: `caixa WhatsApp "${i.name}" desconectada` });
  for (const x of sync.data ?? []) if (x.value && Date.now() - Date.parse(x.value) > 24 * 3600_000) open.push({ key: x.key, text: `sincronização "${String(x.key).replace(/^sync_guard_|_last_at$/g, "")}" parada há mais de 24 h` });
  const before = new Set<string>(Array.isArray(rule.state?.open) ? rule.state.open : []);
  return { fresh: open.filter((o) => !before.has(o.key)), newState: { open: open.map((o) => o.key) } };
}

async function checkPropostaGrande(sb: any, rule: Rule) {
  const now = new Date();
  const orders = await fetchAll(() => sb.from("pdv_orders").select("id,customer_name,seller_name,total_value,status,created_at")
    .gte("created_at", new Date(now.getTime() - 90 * 86400_000).toISOString()).order("id"));
  const { fresh, fired } = coolDown(bigStalled(orders, now), rule.state?.fired, now, 7);
  return { fresh, newState: { fired } };
}

async function checkConcorrentePreco(sb: any, rule: Rule) {
  const now = new Date();
  const rows = await fetchAll(() => sb.from("magento_competitor_prices").select("sku,product_name,our_price,competitor_name,competitor_price,last_check_at")
    .gte("last_check_at", new Date(now.getTime() - 15 * 86400_000).toISOString()).order("id"));
  const { fresh, fired } = coolDown(competitorGaps(rows, now), rule.state?.fired, now, 7);
  return { fresh, newState: { fired } };
}

function formatMessage(title: string, body: string) {
  const ts = new Date().toLocaleString("pt-BR", { timeZone: "America/Sao_Paulo" });
  return `🔔 *${title}*\n\n${body}\n\n📅 ${ts}`;
}

serve(withAuth("user", async (req) => {
  if (req.method === "OPTIONS") return new Response(null, { headers: corsHeaders });

  const sb = createClient(SUPABASE_URL, SERVICE_KEY);
  const report: any[] = [];
  const reqBody = await req.json().catch(() => ({}));
  const fromCron = reqBody?.source === "cron";
  const { data: digestRow } = await sb.from("system_settings").select("value").eq("key", "daily_digest_config").maybeSingle();
  let digest: any = {};
  try { digest = JSON.parse(digestRow?.value || "{}"); } catch (_) { /* sem configuração */ }

  try {
    const { data: rules, error } = await sb
      .from("alert_rules")
      .select("*")
      .eq("ativo", true)
      .neq("tipo", "cambio"); // câmbio é responsabilidade de monitor-cambio
    if (error) throw error;

    for (const rule of (rules || []) as Rule[]) {
      const recipients = rule.destinatario
        ? rule.destinatario.split(",").map((s) => s.trim()).filter(Boolean)
        : [];
      try {
        // As duas regras pesadas (varrem um ano de pedidos ou todo o catálogo) rodam uma vez por dia no agendamento.
        if (fromCron && ["estoque_critico", "rfm_em_risco"].includes(rule.tipo) && rule.last_run_at && Date.now() - Date.parse(rule.last_run_at) < 20 * 3600_000) {
          report.push({ tipo: rule.tipo, skipped: true });
          continue;
        }
        let message: string | null = null;
        let newState: Record<string, any> = rule.state || {};

        if (rule.tipo === "estoque_critico") {
          const { critical, newState: ns } = await checkEstoqueCritico(sb, rule);
          newState = ns;
          if (critical.length > 0) {
            const top = critical.slice(0, 10)
              .map((c) => `• ${c.sku} — ${c.name.substring(0, 40)} (${c.daysLeft}d)`)
              .join("\n");
            const extra = critical.length > 10 ? `\n… e mais ${critical.length - 10} SKUs` : "";
            message = formatMessage(
              "Estoque Crítico",
              `${critical.length} SKU(s) com menos de 7 dias de cobertura:\n\n${top}${extra}`,
            );
          }
        } else if (rule.tipo === "rfm_em_risco") {
          const { newlyAtRisk, newState: ns } = await checkRfmEmRisco(sb, rule);
          newState = ns;
          if (newlyAtRisk.length > 0) {
            const top = newlyAtRisk.slice(0, 10)
              .map((c) => `• ${c.name} — ${c.segment} (R$ ${c.total.toFixed(0)})`)
              .join("\n");
            const extra = newlyAtRisk.length > 10 ? `\n… e mais ${newlyAtRisk.length - 10}` : "";
            message = formatMessage(
              "Novos Clientes em Risco (RFM)",
              `${newlyAtRisk.length} cliente(s) migraram para Em Risco / Não Posso Perdê-lo desde a última checagem:\n\n${top}${extra}`,
            );
          }
        } else if (rule.tipo === "reclamacao_nova") {
          const { newComplaints, newState: ns } = await checkReclamacaoNova(sb, rule);
          newState = ns;
          if (newComplaints.length > 0) {
            const top = newComplaints.slice(0, 5)
              .map((c: any) => `• ${c.empresa ? `[${c.empresa}] ` : ""}${c.titulo}`)
              .join("\n");
            message = formatMessage(
              "Novas Reclamações",
              `${newComplaints.length} nova(s) reclamação(ões) detectada(s):\n\n${top}`,
            );
          }
        } else if (rule.tipo === "queda_vendas") {
          const { fresh, newState: ns } = await checkQuedaVendas(sb, rule);
          newState = ns;
          if (fresh.length) message = formatMessage("Vendas em queda", `Últimos 7 dias contra a média semanal das 4 semanas anteriores:\n\n${fresh.slice(0, 8).map((d) => `• ${d.label}: ${brl(d.now)} (normal ${brl(d.usual)}, −${d.pct}%)`).join("\n")}`);
        } else if (rule.tipo === "integracao_parada") {
          const { fresh, newState: ns } = await checkIntegracaoParada(sb, rule);
          newState = ns;
          if (fresh.length) message = formatMessage("Integração parada", fresh.map((o) => `• ${o.text}`).join("\n"));
        } else if (rule.tipo === "proposta_grande") {
          const { fresh, newState: ns } = await checkPropostaGrande(sb, rule);
          newState = ns;
          if (fresh.length) message = formatMessage("Proposta grande parada", `Sem pagamento há mais de 1 dia:\n\n${fresh.slice(0, 10).map((o) => `• ${o.name}: ${brl(o.value)} há ${o.days} dia(s), com ${o.seller}`).join("\n")}`);
        } else if (rule.tipo === "concorrente_preco") {
          const { fresh, newState: ns } = await checkConcorrentePreco(sb, rule);
          newState = ns;
          if (fresh.length) message = formatMessage("Concorrente mais barato", `${fresh.length} produto(s) com concorrente 10% ou mais abaixo do nosso preço à vista:\n\n${fresh.slice(0, 10).map((g) => `• ${g.name}: nós ${brl(g.ours)}, ${g.store} ${brl(g.theirs)} (−${g.pct}%)`).join("\n")}${fresh.length > 10 ? `\n… e mais ${fresh.length - 10}` : ""}\n\nConfira se é o mesmo produto antes de mexer no preço.`);
        }

        let sendResult: any = { skipped: true };
        let delivered = true;
        if (message) {
          sendResult = await sendWhatsAppMessage(message, recipients);
          delivered = Number(sendResult?.sent) > 0;
          if (!delivered) {
            // Sem a Evolution global, usa a caixa (e, se faltar destinatário, os telefones) do resumo diário do gestor.
            const n = await sendToManagers(sb, { ...digest, phones: recipients.length ? recipients : digest.phones || [] }, message);
            if (n > 0) { delivered = true; sendResult = { ok: true, sent: n, via: "resumo_diario" }; }
          }
        }

        // Aviso não entregue não é dado como visto: tenta de novo na próxima checagem.
        await sb.from("alert_rules")
          .update({ last_run_at: new Date().toISOString(), ...(delivered ? { state: newState } : {}) })
          .eq("id", rule.id);

        report.push({ tipo: rule.tipo, triggered: !!message, delivered: message ? delivered : null, reason: delivered ? undefined : sendResult?.reason });
      } catch (e: any) {
        console.error(`Rule ${rule.tipo} failed:`, e);
        report.push({ tipo: rule.tipo, error: e?.message || String(e) });
      }
    }

    return new Response(JSON.stringify({ ok: true, report }), {
      status: 200,
      headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  } catch (e: any) {
    console.error("check-alert-conditions error:", e);
    return new Response(
      JSON.stringify({ ok: false, error: e?.message || String(e) }),
      { status: 500, headers: { ...corsHeaders, "Content-Type": "application/json" } },
    );
  }
}));
