import { ALLOWED_ORIGIN } from "../_shared/cors.ts";
import { withAuth } from "../_shared/guard.ts";
// Central de alertas — verifica cada tipo ativo em `alert_rules` e dispara WhatsApp.
// NÃO reimplementa o alerta de câmbio (monitor-cambio continua responsável por ele).
import { serve } from "https://deno.land/std@0.168.0/http/server.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
import { sendWhatsAppMessage } from "../_shared/whatsapp.ts";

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

async function checkEstoqueCritico(sb: any, _rule: Rule) {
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
    const isInStock =
      (f.availability || "").toLowerCase().includes("stock") || i.is_in_stock === true;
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
  return { critical, newState: { skus: skusNow } };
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
  const lastSeenId: string | null = rule.state?.last_seen_id || null;
  const lastRunAt: string | null = rule.last_run_at;
  const sinceIso = lastRunAt || new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString();

  const { data, error } = await sb
    .from("reclame_aqui_complaints")
    .select("id, titulo, empresa, created_at")
    .gte("created_at", sinceIso)
    .order("created_at", { ascending: false })
    .limit(50);
  if (error) return { newComplaints: [], newState: { last_seen_id: lastSeenId } };

  const list = (data || []) as any[];
  const fresh = lastSeenId ? list.filter((c) => c.id !== lastSeenId) : list;
  return {
    newComplaints: fresh,
    newState: { last_seen_id: list[0]?.id || lastSeenId },
  };
}

function formatMessage(title: string, body: string) {
  const ts = new Date().toLocaleString("pt-BR", { timeZone: "America/Sao_Paulo" });
  return `🔔 *${title}*\n\n${body}\n\n📅 ${ts}`;
}

serve(withAuth("user", async (req) => {
  if (req.method === "OPTIONS") return new Response(null, { headers: corsHeaders });

  const sb = createClient(SUPABASE_URL, SERVICE_KEY);
  const report: any[] = [];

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
              .map((c: any) => `• ${c.empresa ? `[${c.empresa}] ` : ""}${c.titulo || c.id}`)
              .join("\n");
            message = formatMessage(
              "Novas Reclamações",
              `${newComplaints.length} nova(s) reclamação(ões) detectada(s):\n\n${top}`,
            );
          }
        }

        let sendResult: any = { skipped: true };
        if (message) {
          sendResult = await sendWhatsAppMessage(message, recipients);
        }

        await sb.from("alert_rules")
          .update({ last_run_at: new Date().toISOString(), state: newState })
          .eq("id", rule.id);

        report.push({ tipo: rule.tipo, triggered: !!message, sendResult });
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
