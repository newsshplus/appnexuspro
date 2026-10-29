import { applyEnvSecrets } from "../_shared/secrets.ts";
import { ALLOWED_ORIGIN } from "../_shared/cors.ts";
import { withAuth } from "../_shared/guard.ts";
import { serve } from "https://deno.land/std@0.168.0/http/server.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

// Relatório de desempenho de cupons por período.
//
// Esta função existia apenas como referência no frontend
// (`src/hooks/useMagentoCoupons.ts` e `src/components/CouponReportPanel.tsx`)
// sem diretório correspondente em supabase/functions, o que deixava o painel de
// performance de cupons permanentemente em erro.

const corsHeaders = {
  "Access-Control-Allow-Origin": ALLOWED_ORIGIN,
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
};

const supabaseUrl = Deno.env.get("SUPABASE_URL")!;
const serviceRoleKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
const sb = createClient(supabaseUrl, serviceRoleKey);

async function getConfig() {
  const { data: settings } = await sb
    .from("system_settings")
    .select("key, value")
    .in("key", [
      "magento_url",
      "magento_access_token",
      "magento_username",
      "magento_password",
    ]);

  const cfg: Record<string, string> = {};
  settings?.forEach((s: any) => { cfg[s.key] = s.value; });
  applyEnvSecrets(cfg);
  if (!cfg.magento_url) throw new Error("URL do Magento não configurada em Conta > Integração E-commerce.");
  return cfg;
}

async function getMagentoAuth(cfg: any) {
  const url = cfg.magento_url.trim().replace(/\/+$/, "") + "/rest";
  const headers: Record<string, string> = { "Content-Type": "application/json" };

  if (cfg.magento_access_token) {
    headers["Authorization"] = `Bearer ${cfg.magento_access_token}`;
    return { url, headers, mode: "integration_token" };
  }
  if (cfg.magento_username && cfg.magento_password) {
    const tokenResp = await fetch(`${url}/V1/integration/admin/token`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ username: cfg.magento_username, password: cfg.magento_password }),
    });
    if (!tokenResp.ok) {
      const err = await tokenResp.text();
      throw new Error(`Falha na autenticação admin: ${err.slice(0, 200)}`);
    }
    headers["Authorization"] = `Bearer ${await tokenResp.json()}`;
    return { url, headers, mode: "admin_token" };
  }
  throw new Error("Nenhuma credencial Magento válida configurada");
}

const num = (v: any) => {
  const n = Number(v);
  return Number.isFinite(n) ? n : 0;
};

serve(withAuth("user", async (req: Request) => {
  if (req.method === "OPTIONS") {
    return new Response(null, { headers: corsHeaders });
  }

  try {
    const body = await req.json().catch(() => ({}));
    const year = num(body?.year) || new Date().getFullYear();
    const month = num(body?.month) || (new Date().getMonth() + 1);
    if (month < 1 || month > 12) throw new Error(`Mês inválido: ${month}`);

    const monthStr = String(month).padStart(2, "0");
    const lastDay = new Date(year, month, 0).getDate();
    const dateFrom = `${year}-${monthStr}-01 00:00:00`;
    const dateTo = `${year}-${monthStr}-${String(lastDay).padStart(2, "0")} 23:59:59`;

    const cfg = await getConfig();
    const { url, headers } = await getMagentoAuth(cfg);

    // Sales Order API traz discount_amount e applied_taxes por item, além do
    // subtotal. É a única fonte que traz o cupom efetivamente aplicado.
    const params = new URLSearchParams({
      "searchCriteria[filterGroups][0][filters][0][field]": "created_at",
      "searchCriteria[filterGroups][0][filters][0][value]": dateFrom,
      "searchCriteria[filterGroups][0][filters][0][conditionType]": "from",
      "searchCriteria[filterGroups][0][filters][1][field]": "created_at",
      "searchCriteria[filterGroups][0][filters][1][value]": dateTo,
      "searchCriteria[filterGroups][0][filters][1][conditionType]": "to",
      "searchCriteria[filterGroups][1][filters][0][field]": "status",
      "searchCriteria[filterGroups][1][filters][0][value]": "canceled",
      "searchCriteria[filterGroups][1][filters][0][conditionType]": "neq",
      "searchCriteria[pageSize]": "300",
    });

    const res = await fetch(`${url}/V1/sales/orders?${params}`, { headers });
    if (!res.ok) {
      const detail = await res.text().catch(() => "");
      throw new Error(
        res.status === 401 || res.status === 403
          ? `Magento recusou o acesso aos pedidos (${res.status}). O token precisa das permissões Sales > Sales Order.`
          : `Erro ao buscar pedidos: ${res.status} ${detail.slice(0, 200)}`
      );
    }

    const orders = (await res.json())?.items || [];

    // Um cupom pode aparecer em vários pedidos; o painel agrupa por
    // código + descrição e mostra intervalo de datas em que foi usado.
    type Bucket = {
      coupon_code: string;
      discount_description: string;
      uses: number;
      subtotal: number;
      discount_amount: number;
      grand_total: number;
      first_seen: string;
      last_seen: string;
    };
    const buckets = new Map<string, Bucket>();

    for (const order of orders) {
      const createdAt: string = order?.created_at || "";
      const day = createdAt.slice(0, 10) || "sem-data";

      // Cupom no nível do pedido. No Magento 2.4 o desconto é gravado aqui
      // quando o cupom é de carrinho; cupom de item fica em items[].discount.
      const orderCoupons: any[] = [];
      if (order?.coupon_code) {
        orderCoupons.push({
          code: order.coupon_code,
          description: order.coupon_note || order.coupon_code,
          amount: num(order.discount_amount),
        });
      }

      // Cupom aplicado direto no item, sem cupom de carrinho: agrupa por SKU.
      if (!order?.coupon_code) {
        for (const item of order?.items || []) {
          const itemDiscount = num(item?.discount_amount);
          if (itemDiscount <= 0) continue;
          const code = item?.sku ? `ITEM:${item.sku}` : "ITEM:desconto";
          orderCoupons.push({
            code,
            description: `Desconto no item ${item?.sku || "—"}`,
            amount: itemDiscount,
          });
        }
      }

      for (const coupon of orderCoupons) {
        const key = `${coupon.code}::${coupon.description}`;
        const bucket = buckets.get(key) || {
          coupon_code: coupon.code,
          discount_description: coupon.description,
          uses: 0,
          subtotal: 0,
          discount_amount: 0,
          grand_total: 0,
          first_seen: createdAt,
          last_seen: createdAt,
        };
        bucket.uses += 1;
        bucket.subtotal += num(order.subtotal);
        bucket.discount_amount += coupon.amount;
        bucket.grand_total += num(order.grand_total);
        if (createdAt && createdAt < bucket.first_seen) bucket.first_seen = createdAt;
        if (createdAt && createdAt > bucket.last_seen) bucket.last_seen = createdAt;
        buckets.set(key, bucket);
      }
    }

    const rows = [...buckets.values()]
      .map((b) => ({
        interval: `${year}-${monthStr}`,
        coupon_code: b.coupon_code,
        discount_description: b.discount_description,
        uses: b.uses,
        subtotal: Math.round(b.subtotal * 100) / 100,
        discount_amount: Math.round(b.discount_amount * 100) / 100,
        grand_total: Math.round(b.grand_total * 100) / 100,
        first_used: b.first_seen ? b.first_seen.slice(0, 10) : null,
        last_used: b.last_seen ? b.last_seen.slice(0, 10) : null,
      }))
      .sort((a, b) => b.discount_amount - a.discount_amount);

    const summary = rows.reduce(
      (acc, r) => ({
        uses: acc.uses + r.uses,
        subtotal: acc.subtotal + r.subtotal,
        discount: acc.discount + r.discount_amount,
        total: acc.total + r.grand_total,
      }),
      { uses: 0, subtotal: 0, discount: 0, total: 0 }
    );

    console.log(
      `[magento-coupons-report] ${year}-${monthStr}: ${rows.length} cupom(ns), `
      + `${summary.uses} uso(s), R$ ${summary.discount.toFixed(2)} em desconto (${orders.length} pedidos varridos)`
    );

    return new Response(
      JSON.stringify({
        ok: true,
        month,
        year,
        orders_scanned: orders.length,
        summary,
        coupons: rows,
      }),
      { headers: { ...corsHeaders, "Content-Type": "application/json" } }
    );
  } catch (err: any) {
    const msg = err?.message || "Erro ao gerar relatório de cupons";
    console.error("[magento-coupons-report]", msg);
    return new Response(
      JSON.stringify({ ok: false, error: msg, coupons: [], summary: null }),
      { status: 200, headers: { ...corsHeaders, "Content-Type": "application/json" } }
    );
  }
}));
