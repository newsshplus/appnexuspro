import { applyEnvSecrets } from "../_shared/secrets.ts";
import { ALLOWED_ORIGIN } from "../_shared/cors.ts";
import { withAuth } from "../_shared/guard.ts";
import { withSyncGuard } from "../_shared/sync-guard.ts";
import { serve } from "https://deno.land/std@0.168.0/http/server.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
import { cartValue } from "../_shared/cart-value.ts";

const corsHeaders = {
  "Access-Control-Allow-Origin": ALLOWED_ORIGIN,
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
};

// "Até 21/12" precisa incluir o dia 21 inteiro: só a data, o Magento entende como meia-noite.
const endOfDay = (d: string) => (/^\d{4}-\d{2}-\d{2}$/.test(String(d)) ? `${d} 23:59:59` : String(d));

const adminClient = () => createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);
serve(withAuth("user", withSyncGuard(adminClient, {
  key: "magento_orders", ttlMs: 3 * 60 * 1000, lockMs: 8 * 60 * 1000,
  scope: (b) => `${b.startDate || ""}:${b.endDate || ""}`,
  applies: (b) => !b.currentPage || Number(b.currentPage) <= 1,
}, async (req) => {
  if (req.method === "OPTIONS") return new Response(null, { headers: corsHeaders });

  try {
    const payload = await req.json().catch(() => ({}));
    const { startDate: requestedStartDate, endDate: requestedEndDate, syncAll } = payload;
    const supabaseUrl = Deno.env.get("SUPABASE_URL")!;
    const serviceRoleKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
    
    if (!supabaseUrl || !serviceRoleKey) {
      throw new Error("Configuração do servidor incompleta (SUPABASE_URL/KEY)");
    }

    const supabase = createClient(supabaseUrl, serviceRoleKey);

    // 1. Get Magento credentials
    const { data: settings, error: settingsError } = await supabase
      .from("system_settings")
      .select("key, value")
      .in("key", ["magento_url", "magento_username", "magento_password", "magento_access_token"]);

    if (settingsError) throw new Error("Erro ao buscar configurações: " + settingsError.message);

    const cfg: Record<string, string> = {};
    settings?.forEach((s: any) => { cfg[s.key] = s.value; });
    applyEnvSecrets(cfg);

    if (cfg.magento_url) {
      let base = cfg.magento_url.trim().replace(/\/+$/, "");
      if (!/\/rest$/i.test(base)) base = `${base}/rest`;
      cfg.magento_url = base;
    }

    if (!cfg.magento_url || (!cfg.magento_access_token && (!cfg.magento_username || !cfg.magento_password))) {
      console.warn("Magento orders sync skipped: Missing credentials in system_settings");
      return new Response(JSON.stringify({
        success: true,
        skipped: true,
        count: 0,
        message: "Integração Magento não configurada no Admin > E-commerce.",
        config_present: {
          url: !!cfg.magento_url,
          user: !!cfg.magento_username,
          pass: !!cfg.magento_password,
          token: !!cfg.magento_access_token
        }
      }), { headers: { ...corsHeaders, "Content-Type": "application/json" } });
    }

    // 2. Auth with Magento
    let token = "";
    if (cfg.magento_access_token) {
      token = String(cfg.magento_access_token).trim().replace(/^"+|"+$/g, "");
      console.log("Using stored Magento integration token.");
    } else {
      console.log("Fetching new Magento admin token...");
      const tokenResp = await fetch(`${cfg.magento_url}/V1/integration/admin/token`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ username: cfg.magento_username, password: cfg.magento_password }),
      });
      
      if (!tokenResp.ok) {
        const errorText = await tokenResp.text();
        throw new Error(`Erro na autenticação Magento (${tokenResp.status}): ${errorText}`);
      }
      
      token = String(await tokenResp.json()).trim();
    }
    
    if (typeof token !== 'string') throw new Error("Token do Magento inválido recebido.");

    const headers = { Authorization: `Bearer ${token}`, "Content-Type": "application/json" };
    // Token de integração costuma não ter permissão para Pedidos/Carrinhos (ACL Magento_Sales). Nesse caso (401/403)
    // usa o usuário/senha de admin, igual ao magento-products, e segue com o token de admin nas demais chamadas.
    let adminFallbackTried = false;
    const refreshAdminToken = async (): Promise<boolean> => {
      if (adminFallbackTried || !cfg.magento_username || !cfg.magento_password) return false;
      adminFallbackTried = true;
      const r = await fetch(`${cfg.magento_url}/V1/integration/admin/token`, {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ username: cfg.magento_username, password: cfg.magento_password }),
      });
      if (!r.ok) { console.error("Fallback admin token falhou:", r.status); return false; }
      headers.Authorization = `Bearer ${String(await r.json()).trim()}`;
      console.log("Token de integração sem permissão: usando token de admin.");
      return true;
    };
    const today = new Date().toISOString().split('T')[0];
    // Orçamento de tempo: a função devolve o que conseguiu e indica a próxima página (o painel continua sozinho).
    const DEADLINE = Date.now() + 40000;
    const firstRun = !payload.currentPage || Number(payload.currentPage) <= 1;
    const fetchOnce = (url: string, ms: number) => { const c = new AbortController(); const t = setTimeout(() => c.abort(), ms); return fetch(url, { headers, signal: c.signal }).finally(() => clearTimeout(t)); };
    const fetchT = async (url: string, ms = 30000) => {
      let r = await fetchOnce(url, ms);
      if ((r.status === 401 || r.status === 403) && (await refreshAdminToken())) r = await fetchOnce(url, ms);
      return r;
    };

    // --- TERMOS DE BUSCA E CARRINHOS (só na primeira execução; em lote, falha aqui não derruba os pedidos) ---
    if (firstRun) {
      try {
        // Os mais buscados e, à parte, os mais buscados SEM resultado (raramente entram nos 100 primeiros).
        for (const filter of ["", "searchCriteria[filterGroups][0][filters][0][field]=num_results&searchCriteria[filterGroups][0][filters][0][value]=0&"]) {
        const r = await fetchT(`${cfg.magento_url}/V1/searchTerms?${filter}searchCriteria[pageSize]=100&searchCriteria[sortOrders][0][field]=popularity&searchCriteria[sortOrders][0][direction]=DESC`, 15000);
        if (r.ok) {
          const d = await r.json();
          const rows = (d.items || []).map((i: any) => ({ term: i.query_text, results_count: i.num_results, uses_count: i.popularity, report_date: today, updated_at: new Date().toISOString() }));
          if (rows.length) await supabase.from("magento_search_terms").upsert(rows, { onConflict: 'term, report_date' });
        } else { console.error(`Falha ao buscar termos de busca: ${r.status}`); break; }
        }
      } catch (e) { console.error("Erro sincronizando termos de busca:", e); }

      try {
        const r = await fetchT(`${cfg.magento_url}/V1/carts/search?searchCriteria[filterGroups][0][filters][0][field]=is_active&searchCriteria[filterGroups][0][filters][0][value]=1&searchCriteria[pageSize]=200&searchCriteria[sortOrders][0][field]=updated_at&searchCriteria[sortOrders][0][direction]=DESC`, 20000);
        if (r.ok) {
          const d = await r.json();
          const rows = (d.items || []).filter((c: any) => c.items && c.items.length).map((cart: any) => {
            let step = 'cart';
            if (cart.billing_address && cart.billing_address.city) step = 'shipping';
            if (cart.extension_attributes?.payment_methods || (cart.payment && cart.payment.method)) step = 'payment';
            return {
              quote_id: String(cart.id),
              customer_name: cart.customer_firstname ? `${cart.customer_firstname} ${cart.customer_lastname}` : "Visitante",
              customer_email: cart.customer_email || null, items: cart.items, total_value: cartValue(cart),
              checkout_step: step, updated_at: cart.updated_at,
            };
          });
          if (rows.length) await supabase.from("magento_abandoned_carts").upsert(rows, { onConflict: 'quote_id' });
        } else console.error(`Falha ao buscar carrinhos abandonados: ${r.status}`);
      } catch (e) { console.error("Erro sincronizando carrinhos abandonados:", e); }
    }

    // --- SYNC ORDERS (LIGHTWEIGHT) ---
    let filterDate = requestedStartDate || new Date(Date.now() - 90 * 86400000).toISOString().split('T')[0];
    if (syncAll) filterDate = "2024-01-01";

    let dateFilter = `searchCriteria[filterGroups][0][filters][0][field]=created_at&searchCriteria[filterGroups][0][filters][0][value]=${filterDate}&searchCriteria[filterGroups][0][filters][0][condition_type]=gteq`;
    
    if (requestedEndDate) {
      dateFilter += `&searchCriteria[filterGroups][1][filters][0][field]=created_at&searchCriteria[filterGroups][1][filters][0][value]=${encodeURIComponent(endOfDay(requestedEndDate))}&searchCriteria[filterGroups][1][filters][0][condition_type]=lteq`;
    }

    let currentPage = payload.currentPage || 1;
    const pageSize = 50;
    let totalSynced = 0;
    const requestedMaxPages = Number(payload.maxPages || 0);
    const MAX_PAGES_PER_RUN = Number.isFinite(requestedMaxPages) && requestedMaxPages > 0
      ? Math.min(5, Math.max(1, Math.floor(requestedMaxPages)))
      : 5; // Batch processing to avoid 150s timeout
    let lastPageItemsCount = 0;
    let timedOut = false;



    const startPage = currentPage;
    while (currentPage < startPage + MAX_PAGES_PER_RUN) {

      if (Date.now() > DEADLINE) { timedOut = true; break; }
      const ordersResp = await fetchT(`${cfg.magento_url}/V1/orders?${dateFilter}&searchCriteria[pageSize]=${pageSize}&searchCriteria[currentPage]=${currentPage}&searchCriteria[sortOrders][0][field]=created_at&searchCriteria[sortOrders][0][direction]=DESC`, 40000);
      if (!ordersResp.ok) {
        const detail = (await ordersResp.text().catch(() => "")).slice(0, 200);
        throw new Error(`Magento recusou a consulta de pedidos (HTTP ${ordersResp.status}).${ordersResp.status === 401 || ordersResp.status === 403 ? " O token de integração não tem permissão de Pedidos e o login de admin (usuário/senha) também falhou ou não está cadastrado em Admin > E-commerce." : ""} Resposta do Magento: ${detail}`);
      }
      
      const ordersData = await ordersResp.json();
      const items = ordersData.items || [];
      lastPageItemsCount = items.length;
      if (items.length === 0) break;


      for (const order of items) {
        if (Date.now() > DEADLINE) { timedOut = true; break; }
        try {
          const orderDate = order.created_at.split(' ')[0];
          
          const paymentMethod = order.payment?.method || 'N/A';
          let platform = 'Site';
          if (order.extension_attributes?.amazon_order_id) platform = 'Amazon';
          else if (order.extension_attributes?.ml_order_id) platform = 'Mercado Livre';
          else if (order.extension_attributes?.magalu_order_id) platform = 'Magazine Luiza';
          
          const baseRow: Record<string, unknown> = {
            magento_order_id: String(order.entity_id),
            increment_id: order.increment_id,
            customer_id: String(order.customer_id || ""),
            customer_name: `${order.customer_firstname || 'Visitante'} ${order.customer_lastname || ''}`.trim(),
            customer_email: order.customer_email,
            total_amount: order.base_grand_total,
            subtotal: order.base_subtotal ?? null,
            tax_amount: order.base_tax_amount ?? null,
            shipping_amount: order.base_shipping_amount ?? null,
            discount_amount: Math.abs(order.base_discount_amount || 0),
            status: order.status,
            order_date: order.created_at,
            coupon_code: order.coupon_code || null,
            customer_note: order.customer_note || order.extension_attributes?.customer_note || order.extension_attributes?.order_comment || null,
            payment_method: paymentMethod,
            source_platform: platform
          };
          // Entrega: serve para identificar a plataforma real (Mercado Livre, Amazon…) e conferir o endereço com a NF.
          const shipping = order.extension_attributes?.shipping_assignments?.[0]?.shipping;
          const addr = shipping?.address || {};
          const shipRow: Record<string, unknown> = {
            shipping_method: shipping?.method || null,
            shipping_description: order.shipping_description || null,
            ship_name: `${addr.firstname || ''} ${addr.lastname || ''}`.trim() || null,
            ship_street: Array.isArray(addr.street) ? addr.street.join(", ") : (addr.street || null),
            ship_city: addr.city || null,
            ship_state: addr.region_code || addr.region || null,
            ship_postcode: addr.postcode || null,
            ship_phone: addr.telephone || null,
          };
          let up = await supabase.from("magento_orders").upsert({ ...baseRow, ...shipRow }, { onConflict: 'magento_order_id' }).select().single();
          // Se o SQL das colunas de entrega ainda não foi aplicado, grava sem elas (não derruba a sincronização).
          if (up.error && /shipping_|ship_|column/i.test(up.error.message || "")) {
            up = await supabase.from("magento_orders").upsert(baseRow, { onConflict: 'magento_order_id' }).select().single();
          }
          const { data: savedOrder, error: orderUpsertError } = up;

          if (orderUpsertError) {
            console.error(`Erro ao salvar pedido ${order.increment_id}:`, orderUpsertError);
            continue;
          }

          if (savedOrder && order.items) {
            const orderItems = order.items.map((item: any) => ({
              order_id: savedOrder.id,
              magento_item_id: String(item.item_id),
              sku: item.sku,
              name: item.name,
              qty_ordered: item.qty_ordered,
              price: item.price,
              row_total: item.row_total,
              base_cost: item.base_cost || 0,
            }));
            await supabase.from("magento_order_items").upsert(orderItems, { onConflict: 'magento_item_id' });
            
            await Promise.all(orderItems.map(async (item: any) => {
              try {
                const { data: agg } = await supabase.rpc('get_product_sales_agg', { p_sku: item.sku, p_date: orderDate });
                const stats = Array.isArray(agg) ? agg[0] : agg;
                const revenue = stats?.revenue || item.row_total;
                const cost = (item.base_cost || 0) * (item.qty_ordered || 1);
                const profit = revenue - cost;
                
                await supabase.from("magento_product_reports").upsert({
                  sku: item.sku,
                  name: (item.name || "").trim(),
                  sold_count: stats?.sold_count || item.qty_ordered,
                  revenue: revenue,
                  profit: profit,
                  report_date: orderDate,
                  updated_at: new Date().toISOString()
                }, { onConflict: 'sku, report_date' });
              } catch (e) {
                console.warn(`Erro ao gerar relatório para produto ${item.sku}:`, e);
              }
            }));
          }

          if (order.coupon_code) {
            try {
              const { data: agg } = await supabase.rpc('get_coupon_usage_agg', { p_coupon: order.coupon_code, p_date: orderDate });
              const usage = Array.isArray(agg) ? agg[0] : agg;
              await supabase.from("magento_coupons_usage").upsert({
                coupon_code: order.coupon_code.toUpperCase(),
                uses_count: usage?.uses_count || 1,
                discount_amount: usage?.discount_amount || 0,
                report_date: orderDate,
                last_used_at: order.created_at
              }, { onConflict: 'coupon_code, report_date' });
            } catch (e) {
              console.warn(`Erro ao registrar uso de cupom ${order.coupon_code}:`, e);
            }
          }
        } catch (orderError) {
          console.error(`Erro processando pedido ${order.increment_id}:`, orderError);
        }
      }
      if (timedOut) break; // página incompleta: será refeita (upserts são idempotentes)
      totalSynced += items.length;
      if (items.length < pageSize) break;
      // Além da última página o Magento repete a última: o total diz quando acabou.
      if (Number(ordersData.total_count) > 0 && currentPage * pageSize >= Number(ordersData.total_count)) { lastPageItemsCount = 0; break; }
      currentPage++;
    }

    const hasMore = timedOut || lastPageItemsCount === pageSize;
    return new Response(JSON.stringify({ 
      success: true, 
      count: totalSynced, 
      nextPage: hasMore ? currentPage : null,
      hasMore,
      timedOut,
    }), {
      headers: { ...corsHeaders, "Content-Type": "application/json" },
    });

  } catch (err: any) {
    console.error("Erro crítico no magento-sync-orders:", err.message);
    return new Response(JSON.stringify({ error: err.message }), {
      status: 500,
      headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  }
})));
