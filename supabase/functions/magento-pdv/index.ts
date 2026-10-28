import { serve } from "https://deno.land/std@0.168.0/http/server.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
};

const supabaseUrl = Deno.env.get("SUPABASE_URL")!;
const serviceRoleKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
const sb = createClient(supabaseUrl, serviceRoleKey);

// Autenticação Magento. Ordem: token de integração (Bearer) e, na falta dele,
// token de admin via usuário/senha.
// O ramo OAuth 1 foi removido: `Bearer base64(key:secret)` não é uma credencial
// válida para o Magento (exige `Authorization: OAuth oauth_consumer_key=...` com
// assinatura HMAC), então ele sempre devolvia 401. Nenhuma tela cadastra
// `magento_access_token_secret`, então o ramo também era inalcançável.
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
      throw new Error(`Falha na autenticação admin: ${err}`);
    }
    const token = await tokenResp.json();
    headers["Authorization"] = `Bearer ${token}`;
    return { url, headers, mode: "admin_token" };
  }
  throw new Error("Nenhuma credencial Magento válida configurada");
}

async function getConfig() {
  const { data: settings } = await sb
    .from("system_settings")
    .select("key, value")
    .in("key", [
      "magento_url",
      "magento_username",
      "magento_password",
      "magento_access_token",
      "magento_consumer_key",
      "magento_consumer_secret",
      "magento_access_token_secret",
    ]);
  const cfg: Record<string, string> = {};
  settings?.forEach((s: any) => { cfg[s.key] = s.value; });
  if (!cfg.magento_url) throw new Error("Magento URL não configurada");
  return cfg;
}

// ──────────────────────────────────────────────────────────────
// 1. GERADOR DE LINK DE PAGAMENTO (CRIA QUOTE + LINK CHECKOUT)
// ──────────────────────────────────────────────────────────────
async function createCheckoutLink(body: any) {
  const { items, customer, seller_id } = body;
  if (!items?.length || !customer?.name || (!customer.email && !customer.phone)) {
    throw new Error("Itens e dados do cliente (nome + email/phone) são obrigatórios");
  }

  const cfg = await getConfig();
  const { url, headers } = await getMagentoAuth(cfg);

  // 1. Criar carrinho guest (funciona com token admin/integração)
  const cartResp = await fetch(`${url}/V1/guest-carts`, {
    method: "POST",
    headers,
  });
  if (!cartResp.ok) {
    const cartErr = await cartResp.text();
    throw new Error(`Falha ao criar carrinho no Magento: ${cartErr.slice(0, 200)}`);
  }
  const maskedId = await cartResp.json(); // string (masked cart id)

  const warnings: string[] = [];

  // 2. Adicionar itens ao carrinho guest (falha de um item não derruba a proposta)
  let addedCount = 0;
  for (const item of items) {
    const addResp = await fetch(`${url}/V1/guest-carts/${maskedId}/items`, {
      method: "POST",
      headers,
      body: JSON.stringify({ cartItem: { sku: item.sku, qty: item.quantity, quote_id: maskedId } }),
    });
    if (addResp.ok) addedCount++;
    else warnings.push(`Item ${item.sku}: ${(await addResp.text()).slice(0, 150)}`);
  }
  if (addedCount === 0) throw new Error(`Nenhum item pôde ser adicionado ao carrinho. ${warnings[0] || ""}`);

  // 3. Cupom do consultor/vendedor
  const sellerCoupon = body.seller_coupon ? String(body.seller_coupon).trim() : "";
  let couponApplied = false;
  if (sellerCoupon) {
    const cRes = await fetch(`${url}/V1/guest-carts/${maskedId}/coupons/${encodeURIComponent(sellerCoupon)}`, { method: "PUT", headers });
    couponApplied = cRes.ok;
    if (!cRes.ok) warnings.push(`Cupom ${sellerCoupon}: ${(await cRes.text()).slice(0, 150)}`);
  }

  // 4. Totais
  const totalsResp = await fetch(`${url}/V1/guest-carts/${maskedId}/totals`, { headers });
  const totals = totalsResp.ok ? await totalsResp.json() : { grand_total: body?.totals?.grand_total || 0 };

  // 5. Cliente existente (apenas registro; o link usa o carrinho guest)
  let linkedCustomerId: number | null = customer.customer_id ?? null;

  // 6. Comentário com identificação do vendedor + cupom (módulos de order comment)
  const comment = [
    `Cod. Consultor: ${sellerCoupon || body.seller_name || seller_id || "-"}`,
    body.seller_name ? `Vendedor NEXUS: ${body.seller_name}` : "",
    body.payment_mode ? `Pagamento: ${body.payment_mode === "vista" ? "à vista (-10%)" : "a prazo"}` : "",
    body.notes ? `Obs: ${body.notes}` : "",
  ].filter(Boolean).join(" | ");
  for (const path of [`/V1/guest-carts/${maskedId}/comments`, `/V1/guest-carts/${maskedId}/set-order-comment`]) {
    try {
      const r = await fetch(`${url}${path}`, { method: path.endsWith("comments") ? "POST" : "PUT", headers, body: JSON.stringify({ comment, orderComment: { comment } }) });
      if (r.ok) break;
    } catch (_) { /* opcional */ }
  }

  const baseUrl = cfg.magento_url.trim().replace(/\/+$/, "").replace(/\/rest$/, "");
  const checkoutUrl = `${baseUrl}/checkout/cart/?guestQuoteId=${maskedId}${sellerCoupon ? `&coupon=${encodeURIComponent(sellerCoupon)}` : ""}`;

  // 7. Persiste a proposta (base dos relatórios de funil do PDV). O supabase-js não lança
  // exceção em erro de banco, então o resultado precisa ser checado explicitamente.
  const t = body.totals || {};
  const { data: saved, error: saveErr } = await sb.from("pdv_orders").insert({
    organization_id: body.organization_id || null,
    seller_id: seller_id || null,
    seller_name: body.seller_name || null,
    seller_coupon: sellerCoupon || null,
    customer_name: customer.name,
    customer_email: customer.email || null,
    customer_phone: customer.phone || null,
    customer_address: customer.address ?? null,
    magento_customer_id: linkedCustomerId,
    quote_id: maskedId,
    items,
    subtotal: t.subtotal ?? null,
    discount_value: t.discount ?? null,
    shipping_value: t.shipping ?? null,
    total_value: t.grand_total ?? totals.grand_total ?? 0,
    payment_mode: body.payment_mode || null,
    notes: body.notes || null,
    source: body.source === "abandoned_cart" ? "abandoned_cart" : "pdv",
    status: "awaiting_payment",
    payment_link: checkoutUrl,
  }).select("id").single();
  if (saveErr) {
    console.warn("[magento-pdv] pdv_orders não gravado:", saveErr.message);
    warnings.push(`Proposta não registrada no histórico: ${saveErr.message}`);
  }

  return {
    ok: true,
    quote_id: maskedId,
    pdv_order_id: saved?.id ?? null,
    checkout_url: checkoutUrl,
    customer_linked: linkedCustomerId != null,
    coupon_applied: couponApplied,
    order_comment: comment,
    warnings,
    total_value: totals.grand_total || 0,
  };
}

// ──────────────────────────────────────────────────────────────
// 2. CARRINHOS ABANDONADOS (já existe, mas adicionamos busca ativa)
// ──────────────────────────────────────────────────────────────
async function adminHeaders(cfg: any, url: string) {
  if (!cfg.magento_username || !cfg.magento_password) return null;
  const tokenResp = await fetch(`${url}/V1/integration/admin/token`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ username: cfg.magento_username, password: cfg.magento_password }),
  });
  if (!tokenResp.ok) return null;
  const token = await tokenResp.json();
  return { "Content-Type": "application/json", Authorization: `Bearer ${token}` } as Record<string, string>;
}

async function getAbandonedCarts(body: any) {
  const { hours = 48 } = body;
  const cfg = await getConfig();
  const auth = await getMagentoAuth(cfg);
  const url = auth.url;
  let headers = auth.headers;

  const since = new Date(Date.now() - hours * 60 * 60 * 1000).toISOString().replace("T", " ").slice(0, 19);
  const endpoint = `${url}/V1/carts/search?searchCriteria[filterGroups][0][filters][0][field]=updated_at&searchCriteria[filterGroups][0][filters][0][value]=${encodeURIComponent(since)}&searchCriteria[filterGroups][0][filters][0][conditionType]=gteq&searchCriteria[pageSize]=100`;

  let res = await fetch(endpoint, { method: "GET", headers });

  // Token de integração sem permissão Magento_Cart::manage → tenta token de admin
  if ((res.status === 401 || res.status === 403) && auth.mode !== "admin_token") {
    const adm = await adminHeaders(cfg, url);
    if (adm) {
      headers = adm;
      res = await fetch(endpoint, { method: "GET", headers });
    }
  }

  if (!res.ok) {
    const detail = await res.text().catch(() => "");
    if (res.status === 401 || res.status === 403) {
      throw new Error(
        "Magento recusou o acesso aos carrinhos (401). O token de integração precisa da permissão 'Carts' (Magento_Cart::manage), ou configure usuário e senha de admin em Conta > Integração E-commerce."
      );
    }
    throw new Error(`Erro ao buscar carrinhos: ${res.status} ${detail.slice(0, 200)}`);
  }

  const data = await res.json();
  const quotes = data.items || [];

  const carts = [];
  for (const q of quotes) {
    const items = (q.items || []).filter((i: any) => i?.sku);

    let totalValue = 0;
    for (const item of items) totalValue += (Number(item.price) || 0) * (Number(item.qty) || 0);

    const customerEmail = q.customer?.email || q.billing_address?.email || "";
    const customerName = `${q.customer?.firstname || q.billing_address?.firstname || ""} ${q.customer?.lastname || q.billing_address?.lastname || ""}`.trim();

    if (!items.length) continue;

    carts.push({
      quote_id: q.id,
      customer_email: customerEmail,
      customer_name: customerName,
      customer_phone: q.billing_address?.telephone || "",
      items_count: items.length,
      total_value: totalValue,
      updated_at: q.updated_at,
      items: items.map((i: any) => ({ sku: i.sku, name: i.name, qty: i.qty, price: i.price })),
    });
  }

  return { ok: true, carts };
}


// ──────────────────────────────────────────────────────────────
// 3. CALCULADORA DE MARGEM (local no frontend, mas endpoint para custo)
// ──────────────────────────────────────────────────────────────
async function getProductCost(body: any) {
  const { sku } = body;
  if (!sku) throw new Error("SKU obrigatório");

  const cfg = await getConfig();
  const { url, headers } = await getMagentoAuth(cfg);

  // Buscar preço de custo (custom_attribute "cost")
  const res = await fetch(`${url}/V1/products/${encodeURIComponent(sku)}`, { headers });
  if (!res.ok) return { ok: true, cost: 0 };

  const product = await res.json();
  const attrs = product.custom_attributes || [];
  const costAttr = attrs.find((a: any) => a.attribute_code === "cost");
  const cost = costAttr ? parseFloat(costAttr.value) : 0;

  return { ok: true, cost: isNaN(cost) ? 0 : cost };
}

// ──────────────────────────────────────────────────────────────
// 4. ANTIFRAUDE / SCORE DE RISCO
// ──────────────────────────────────────────────────────────────
async function riskScore(body: any) {
  const { quote_id, shipping_address, billing_address, total_value, customer_email } = body;

  const cfg = await getConfig();
  const { url, headers } = await getMagentoAuth(cfg);

  let avgOrderValue = 0, orderCount = 0;
  if (customer_email) {
    const ordersRes = await fetch(
      `${url}/V1/orders?searchCriteria[filterGroups][0][filters][0][field]=customer_email&searchCriteria[filterGroups][0][filters][0][value]=${encodeURIComponent(customer_email)}`,
      { headers }
    );
    if (ordersRes.ok) {
      const ordersData = await ordersRes.json();
      const orders = ordersData.items || [];
      orderCount = orders.length;
      avgOrderValue = orders.length > 0
        ? orders.reduce((sum: number, o: any) => sum + Number(o.base_grand_total || 0), 0) / orders.length
        : 0;
    }
  }

  const alerts: Array<{ type: "yellow" | "red"; message: string }> = [];

  // 1. Endereço entrega != faturamento
  if (shipping_address && billing_address) {
    const ship = shipping_address;
    const bill = billing_address;
    if (ship.postcode !== bill.postcode || ship.street?.[0] !== bill.street?.[0] || ship.city !== bill.city) {
      alerts.push({ type: "yellow", message: "Endereço de entrega diferente do endereço de faturamento" });
    }
  }

  // 2. Valor muito acima do histórico
  if (orderCount > 0 && total_value > avgOrderValue * 3) {
    alerts.push({ type: "red", message: `Valor ${(total_value / avgOrderValue).toFixed(1)}x acima da média histórica (R$ ${avgOrderValue.toFixed(2)})` });
  } else if (orderCount > 0 && total_value > avgOrderValue * 2) {
    alerts.push({ type: "yellow", message: `Valor ${(total_value / avgOrderValue).toFixed(1)}x acima da média histórica` });
  }

  // 3. Email inconsistente (múltiplos clientes com mesmo email)
  if (customer_email) {
    const customersRes = await fetch(
      `${url}/V1/customers/search?searchCriteria[filterGroups][0][filters][0][field]=email&searchCriteria[filterGroups][0][filters][0][value]=${encodeURIComponent(customer_email)}`,
      { headers }
    );
    if (customersRes.ok) {
      const customersData = await customersRes.json();
      if ((customersData.items?.length || 0) > 1) {
        alerts.push({ type: "yellow", message: "E-mail associado a múltiplos cadastros" });
      }
    }
  }

  const riskScore = alerts.filter(a => a.type === "red").length * 50 + alerts.filter(a => a.type === "yellow").length * 20;
  const riskLevel = riskScore >= 50 ? "high" : riskScore >= 20 ? "medium" : "low";

  return { ok: true, risk_level: riskLevel, risk_score: Math.min(100, riskScore), alerts, avg_order_value: avgOrderValue, order_count: orderCount };
}

// ──────────────────────────────────────────────────────────────
// 6. BUSCA DE CLIENTE POR EMAIL NO MAGENTO 2
// ──────────────────────────────────────────────────────────────
async function searchCustomerByEmail(body: any) {
  const { email } = body;
  if (!email || typeof email !== "string" || !email.trim()) throw new Error("E-mail obrigatório");

  const cfg = await getConfig();
  const { url, headers } = await getMagentoAuth(cfg);

  const cleanEmail = email.trim().toLowerCase();

  // O search do Magento NAO devolve `addresses` por padrao. Sem pedir o campo
  // explicitamente, telefone e endereco vem vazios mesmo com o cliente
  // cadastrado. Por isso o GET /customers/search e seguido do detalhe por id.
  const searchParams = new URLSearchParams({
    "searchCriteria[filterGroups][0][filters][0][field]": "email",
    "searchCriteria[filterGroups][0][filters][0][value]": cleanEmail,
    "searchCriteria[filterGroups][0][filters][0][conditionType]": "eq",
    "searchCriteria[pageSize]": "1",
  });

  const res = await fetch(`${url}/V1/customers/search?${searchParams}`, { headers });
  if (!res.ok) {
    const err = await res.text();
    console.error("[magento-pdv] busca de cliente falhou:", res.status, err.slice(0, 300));
    throw new Error(`Erro ao buscar cliente (${res.status}): ${err.slice(0, 200)}`);
  }

  const data = await res.json();
  let customer = data.items?.[0] || null;

  if (!customer) {
    return { ok: true, found: false, customer: null };
  }

  // Busca o detalhe, que traz os enderecos (e telefone) de forma confiavel.
  if (!customer.addresses?.length) {
    const detailRes = await fetch(`${url}/V1/customers/${customer.entity_id}`, { headers });
    if (detailRes.ok) {
      const detail = await detailRes.json();
      customer = { ...customer, ...detail };
    } else {
      console.warn(
        `[magento-pdv] detalhe do cliente ${customer.entity_id} indisponivel (${detailRes.status})`
      );
    }
  }

  const addresses: any[] = Array.isArray(customer.addresses) ? customer.addresses : [];
  const defaultBilling = addresses.find((a: any) => a.default_billing) || addresses[0];
  const defaultShipping = addresses.find((a: any) => a.default_shipping) || addresses[0];

  // `region` vem como objeto no REST do Magento ({region, region_code, region_id}).
  const regionName = (r: any): string | null => {
    if (!r) return null;
    if (typeof r === "string") return r;
    return r.region || r.region_code || null;
  };

  const mapAddress = (a: any) => (a ? {
    firstname: a.firstname || "",
    lastname: a.lastname || "",
    street: Array.isArray(a.street) ? a.street.join(", ") : (a.street || ""),
    city: a.city || "",
    region: regionName(a.region),
    region_code: typeof a.region === "object" ? (a.region?.region_code ?? null) : null,
    postcode: a.postcode || "",
    country_id: a.country_id || "",
    telephone: a.telephone || "",
  } : null);

  const telephone =
    customer.telephone
    || defaultBilling?.telephone
    || defaultShipping?.telephone
    || addresses.find((a: any) => a.telephone)?.telephone
    || "";

  console.log(
    `[magento-pdv] cliente ${customer.entity_id} encontrado: ${customer.email}, `
    + `${addresses.length} endereco(s), telefone=${telephone || "vazio"}`
  );

  return {
    ok: true,
    found: true,
    customer: {
      id: customer.entity_id,
      email: customer.email || cleanEmail,
      firstname: customer.firstname || "",
      lastname: customer.lastname || "",
      telephone,
      billing_address: mapAddress(defaultBilling),
      shipping_address: mapAddress(defaultShipping),
      addresses: addresses.map(mapAddress).filter(Boolean),
    },
  };
}
// ──────────────────────────────────────────────────────────────
async function customerHistory(body: any) {
  const { customer_email, customer_id } = body;
  if (!customer_email && !customer_id) throw new Error("customer_email ou customer_id obrigatório");

  const cfg = await getConfig();
  const { url, headers } = await getMagentoAuth(cfg);

  let customer = null;
  if (customer_id) {
    const res = await fetch(`${url}/V1/customers/${customer_id}`, { headers });
    if (res.ok) customer = await res.json();
  } else {
    const res = await fetch(`${url}/V1/customers/search?searchCriteria[filterGroups][0][filters][0][field]=email&searchCriteria[filterGroups][0][filters][0][value]=${encodeURIComponent(customer_email)}`, { headers });
    const data = await res.json();
    customer = data.items?.[0] || null;
  }
  if (!customer) return { ok: true, customer: null, orders: [], top_products: [] };

  // Pedidos do cliente
  const ordersRes = await fetch(`${url}/V1/orders?searchCriteria[filterGroups][0][filters][0][field]=customer_email&searchCriteria[filterGroups][0][filters][0][value]=${encodeURIComponent(customer.email)}&searchCriteria[pageSize]=50`, { headers });
  const ordersData = await ordersRes.json();
  const orders = ordersData.items || [];

  // Top produtos
  const productCount: Record<string, { sku: string; name: string; count: number }> = {};
  for (const order of orders) {
    const itemsRes = await fetch(`${url}/V1/orders/${order.entity_id}/items`, { headers });
    const items = await itemsRes.json();
    for (const item of items) {
      const key = item.sku;
      if (!productCount[key]) productCount[key] = { sku: item.sku, name: item.name, count: 0 };
      productCount[key].count += item.qty_ordered;
    }
  }

  const topProducts = Object.values(productCount).sort((a, b) => b.count - a.count).slice(0, 10);

  return {
    ok: true,
    customer: { id: customer.entity_id, email: customer.email, firstname: customer.firstname, lastname: customer.lastname },
    orders: orders.map((o: any) => ({ id: o.entity_id, increment_id: o.increment_id, status: o.status, total: o.base_grand_total, created_at: o.created_at })),
    top_products: topProducts,
  };
}

async function relatedProducts(body: any) {
  const { sku } = body;
  if (!sku) throw new Error("SKU obrigatório");

  const cfg = await getConfig();
  const { url, headers } = await getMagentoAuth(cfg);

  const res = await fetch(`${url}/V1/products/${encodeURIComponent(sku)}/links/related`, { headers });
  if (!res.ok) return { ok: true, products: [] };

  const data = await res.json();
  const relatedSkus = data.filter((l: any) => l.link_type === "related").map((l: any) => l.linked_product_sku);
  const upsellSkus = data.filter((l: any) => l.link_type === "upsell").map((l: any) => l.linked_product_sku);
  const crosssellSkus = data.filter((l: any) => l.link_type === "crosssell").map((l: any) => l.linked_product_sku);

  const allSkus = [...new Set([...relatedSkus, ...upsellSkus, ...crosssellSkus])].slice(0, 20);
  const products = [];
  for (const relatedSku of allSkus) {
    const pRes = await fetch(`${url}/V1/products/${encodeURIComponent(relatedSku)}`, { headers });
    if (pRes.ok) {
      const p = await pRes.json();
      const attrs = p.custom_attributes || [];
      const imgAttr = attrs.find((a: any) => a.attribute_code === "image");
      const baseUrl = cfg.magento_url.replace("/rest", "");
      products.push({
        sku: p.sku,
        name: p.name,
        price: p.price,
        image_url: imgAttr ? `${baseUrl}/media/catalog/product${imgAttr.value}` : null,
        link_type: relatedSkus.includes(p.sku) ? "related" : upsellSkus.includes(p.sku) ? "upsell" : "crosssell",
      });
    }
  }

  return { ok: true, products };
}

// ──────────────────────────────────────────────────────────────
// ROUTER
// ──────────────────────────────────────────────────────────────
serve(async (req) => {
  if (req.method === "OPTIONS") return new Response(null, { headers: corsHeaders });

  try {
    const body = await req.json().catch(() => ({}));
    const action = body?.action;

    switch (action) {
      case "create_checkout_link":
        return new Response(JSON.stringify(await createCheckoutLink(body)), { headers: { ...corsHeaders, "Content-Type": "application/json" } });
      case "get_abandoned_carts":
        return new Response(JSON.stringify(await getAbandonedCarts(body)), { headers: { ...corsHeaders, "Content-Type": "application/json" } });
      case "get_product_cost":
        return new Response(JSON.stringify(await getProductCost(body)), { headers: { ...corsHeaders, "Content-Type": "application/json" } });
      case "risk_score":
        return new Response(JSON.stringify(await riskScore(body)), { headers: { ...corsHeaders, "Content-Type": "application/json" } });
      case "customer_history":
        return new Response(JSON.stringify(await customerHistory(body)), { headers: { ...corsHeaders, "Content-Type": "application/json" } });
      case "related_products":
        return new Response(JSON.stringify(await relatedProducts(body)), { headers: { ...corsHeaders, "Content-Type": "application/json" } });
      case "search_customer_by_email":
        return new Response(JSON.stringify(await searchCustomerByEmail(body)), { headers: { ...corsHeaders, "Content-Type": "application/json" } });
      default:
        return new Response(JSON.stringify({ error: `Ação desconhecida: ${action}` }), { status: 400, headers: { ...corsHeaders, "Content-Type": "application/json" } });
    }
  } catch (err: any) {
    console.error("[magento-pdv]", err);
    return new Response(JSON.stringify({ error: err.message }), { status: 500, headers: { ...corsHeaders, "Content-Type": "application/json" } });
  }
});