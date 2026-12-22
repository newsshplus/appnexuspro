import { applyEnvSecrets } from "../_shared/secrets.ts";
import { ALLOWED_ORIGIN } from "../_shared/cors.ts";
import { withAuth } from "../_shared/guard.ts";
import { serve } from "https://deno.land/std@0.168.0/http/server.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

const corsHeaders = {
  "Access-Control-Allow-Origin": ALLOWED_ORIGIN,
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
};

// Alguns WAFs (mod_security, Cloudflare) bloqueiam chamadas de API sem User-Agent de navegador.
const MAGENTO_USER_AGENT = "Mozilla/5.0 (compatible; NexusIntegration/1.0)";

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
  const url = cfg.magento_url.trim().replace(/\/+$/, "").replace(/\/rest(\/V1)?$/i, "") + "/rest";
  const headers: Record<string, string> = { "Content-Type": "application/json", "User-Agent": MAGENTO_USER_AGENT };

  if (cfg.magento_access_token) {
    headers["Authorization"] = `Bearer ${cfg.magento_access_token}`;
    return { url, headers, mode: "integration_token" };
  }
  if (cfg.magento_username && cfg.magento_password) {
    const tokenResp = await fetch(`${url}/V1/integration/admin/token`, {
      method: "POST",
      headers: { "Content-Type": "application/json", "User-Agent": MAGENTO_USER_AGENT },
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
  applyEnvSecrets(cfg);
  if (!cfg.magento_url) throw new Error("Magento URL não configurada");
  return cfg;
}

// ──────────────────────────────────────────────────────────────
// 1. GERADOR DE LINK DE PAGAMENTO (CRIA QUOTE + LINK CHECKOUT)
// ──────────────────────────────────────────────────────────────
/** Garante no servidor que descontos acima do teto têm liberação válida (a tela sozinha não basta). */
async function assertDiscountsAllowed(body: any) {
  const items: any[] = body.items || [];
  const over = items.filter((i) => Number(i.discount_percent) > 0);
  if (over.length === 0) return;

  const sellerId = body.seller_id;
  if (!sellerId) throw new Error("Vendedor não identificado para validar o desconto.");

  const { data: adminRow } = await sb.from("user_roles").select("user_id").eq("user_id", sellerId).eq("role", "admin").maybeSingle();
  if (adminRow) return;

  const { data: set } = await sb.from("system_settings").select("value").eq("key", "pdv_max_discount_percent").maybeSingle();
  const max = Number(set?.value ?? 2);
  const cap = Math.max(Number.isFinite(max) ? max : 2, body.customer?.customer_id ? 2 : 0);
  const exceeding = over.filter((i) => Number(i.discount_percent) > cap + 0.001);
  if (exceeding.length === 0) return;

  const now = new Date();
  // 1) Liberação solicitada ao admin pelo sistema.
  if (body.discount_approval_id) {
    const { data: r } = await sb.from("pdv_discount_requests").select("*").eq("id", body.discount_approval_id).maybeSingle();
    const valid = r && r.requested_by === sellerId && r.status === "approved" && (!r.expires_at || new Date(r.expires_at) > now)
      && (!r.payment_mode || !body.payment_mode || r.payment_mode === body.payment_mode);
    if (valid) {
      const approved = r.approved_items || {};
      const bad = exceeding.find((i) => approved[i.sku] === undefined || Number(i.discount_percent) > Number(approved[i.sku]) + 0.001);
      if (!bad) return;
      throw new Error(`Desconto do SKU ${bad.sku} acima do liberado pelo administrador.`);
    }
    throw new Error("A liberação de desconto expirou ou não é válida. Solicite uma nova ao administrador.");
  }
  // 2) Liberação presencial por PIN: token emitido pela função validate-admin-pin (60 min, vinculado ao vendedor).
  if (body.pin_authorization_id) {
    const { data: tk } = await sb.from("pdv_release_tokens").select("requested_by, expires_at, revoked_at").eq("id", body.pin_authorization_id).maybeSingle();
    if (tk && tk.requested_by === sellerId && !tk.revoked_at && new Date(tk.expires_at) > now) return;
  }
  throw new Error(`Desconto acima do teto de ${cap}% exige liberação do administrador.`);
}

/** Consulta o cadastro pelo e-mail devolvendo SÓ o que o chatbot pode usar: nunca CPF/CNPJ, telefone ou número da casa. */
async function safeCustomerLookup(email: string) {
  const clean = email.trim().toLowerCase();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(clean)) return { ok: true, registered: false };
  const cfg = await getConfig();
  const { url, headers } = await getMagentoAuth(cfg);
  const q = `searchCriteria[filterGroups][0][filters][0][field]=email&searchCriteria[filterGroups][0][filters][0][value]=${encodeURIComponent(clean)}&searchCriteria[filterGroups][0][filters][0][conditionType]=eq&searchCriteria[pageSize]=1`;
  const r = await fetch(`${url}/V1/customers/search?${q}`, { headers });
  if (!r.ok) { await r.text(); return { ok: false, error: `consulta de cadastro HTTP ${r.status}` }; }
  const c = (await r.json())?.items?.[0];
  if (!c) return { ok: true, registered: false };
  const addrs: any[] = Array.isArray(c.addresses) ? c.addresses : [];
  const a = addrs.find((x) => x.default_shipping) || addrs[0];
  const street = a ? String((a.street || [])[0] || "").replace(/[,\s]*\d+.*$/, "").trim() : "";
  return {
    ok: true,
    registered: true,
    first_name: String(c.firstname || "").split(/\s+/)[0] || null,
    address: a ? {
      street, city: a.city || null, state: a.region?.region_code || a.region?.region || null,
      postcode_last3: String(a.postcode || "").replace(/\D/g, "").slice(-3) || null,
    } : null,
  };
}

async function createCheckoutLink(body: any) {
  await assertDiscountsAllowed(body);
  const { items, customer, seller_id } = body;
  if (!items?.length || !customer?.name || (!customer.email && !customer.phone)) {
    throw new Error("Itens e dados do cliente (nome + email/phone) são obrigatórios");
  }

  const cfg = await getConfig();
  const { url, headers } = await getMagentoAuth(cfg);

  // 1. Carrinho. Com e-mail: carrinho da CONTA do cliente (o firewall da loja costuma barrar o de convidado
  // ao adicionar itens — 403 do nginx); sem conta/e-mail ou em falha, usa o de convidado como reserva.
  const warnings: string[] = [];
  let maskedId = "";
  let mode: "customer" | "guest" = "guest";
  let customerId: number | null = customer.customer_id ? Number(customer.customer_id) : null;
  const email = String(customer.email || "").trim();
  if (email) {
    try {
      if (!customerId) {
        const q = `searchCriteria[filterGroups][0][filters][0][field]=email&searchCriteria[filterGroups][0][filters][0][value]=${encodeURIComponent(email)}&searchCriteria[filterGroups][0][filters][0][conditionType]=eq&searchCriteria[pageSize]=1`;
        const sr = await fetch(`${url}/V1/customers/search?${q}`, { headers });
        if (sr.ok) { const j = await sr.json(); customerId = j?.items?.[0]?.id ?? null; } else await sr.text();
      }
      if (!customerId) {
        const parts = String(customer.name || "Cliente").trim().split(/\s+/);
        const cr = await fetch(`${url}/V1/customers`, {
          method: "POST", headers,
          body: JSON.stringify({ customer: { email, firstname: parts[0] || "Cliente", lastname: parts.slice(1).join(" ") || parts[0] || "Cliente" } }),
        });
        if (cr.ok) {
          customerId = (await cr.json())?.id ?? null;
          // Cliente novo: e-mail "definir senha" da própria loja para ele entrar e ver o carrinho.
          fetch(`${url}/V1/customers/password`, { method: "PUT", headers, body: JSON.stringify({ email, template: "email_reset" }) }).catch(() => {});
        } else warnings.push(`Conta do cliente: ${(await cr.text()).slice(0, 120)}`);
      }
      if (customerId) {
        const cc = await fetch(`${url}/V1/customers/${customerId}/carts`, { method: "POST", headers });
        if (cc.ok) { maskedId = String(await cc.json()); mode = "customer"; }
        else warnings.push(`Carrinho do cliente: ${(await cc.text()).slice(0, 120)}`);
      }
    } catch (e) { warnings.push(`Carrinho do cliente: ${e instanceof Error ? e.message : e}`); }
  }
  if (!maskedId) {
    const cartResp = await fetch(`${url}/V1/guest-carts`, { method: "POST", headers });
    if (!cartResp.ok) {
      const cartErr = await cartResp.text();
      throw new Error(`Falha ao criar carrinho no Magento: ${cartErr.slice(0, 200)}${warnings.length ? ` | ${warnings.join(" | ")}` : ""}`);
    }
    maskedId = await cartResp.json();
  }
  const cartBase = mode === "customer" ? `${url}/V1/carts/${maskedId}` : `${url}/V1/guest-carts/${maskedId}`;

  // 2. Adiciona os itens (falha de um item não derruba a proposta). Carrinho de cliente é persistente: esvazia antes
  // para o reenvio não somar quantidades.
  if (mode === "customer") {
    try {
      const cur = await fetch(`${cartBase}/items`, { headers });
      if (cur.ok) {
        for (const l of (await cur.json()) || []) {
          if (l?.item_id) await fetch(`${cartBase}/items/${l.item_id}`, { method: "DELETE", headers }).then((x) => x.text());
        }
      } else await cur.text();
    } catch (_) { /* melhor esforço */ }
  }
  let addedCount = 0;
  for (const item of items) {
    const addResp = await fetch(`${cartBase}/items`, {
      method: "POST",
      headers,
      body: JSON.stringify({ cartItem: { sku: item.sku, qty: item.quantity, quote_id: maskedId } }),
    });
    if (addResp.ok) addedCount++;
    else warnings.push(`Item ${item.sku}: ${(await addResp.text()).slice(0, 150)}`);
  }
  if (addedCount === 0) throw new Error(`Nenhum item pôde ser adicionado ao carrinho. ${warnings.join(" | ").slice(0, 400)}`);
  if (body.require_all_items && addedCount !== items.length) throw new Error(`Não foi possível validar todos os itens no Magento. ${warnings.join(" | ")}`);

  // 3. Cupom. O Magento aceita UM cupom por carrinho. Se o PDV deu desconto (item e/ou à vista), o preço do carrinho
  // (catálogo) fica acima do combinado: cria um cupom descartável de valor fixo que iguala o total ao do PDV e o aplica.
  // O código do consultor segue gravado no comentário do pedido. Sem desconto, aplica o cupom do consultor.
  const sellerCoupon = body.seller_coupon ? String(body.seller_coupon).trim() : "";
  let couponApplied = false;
  let appliedCode = "";
  let parityDiscount = 0;
  try {
    const desired = items.reduce((acc: number, i: any) => acc + Number(i.unit_price || 0) * Number(i.quantity || 0) * (1 - Number(i.discount_percent || 0) / 100), 0);
    const tr = await fetch(`${cartBase}/totals`, { headers });
    const tj = tr.ok ? await tr.json() : null;
    const storeSubtotal = Number(tj?.subtotal ?? NaN);
    if (Number.isFinite(storeSubtotal) && desired > 0 && storeSubtotal - desired > 0.5) {
      parityDiscount = Math.round((storeSubtotal - desired) * 100) / 100;
      let groups: number[] = [];
      try {
        const gr = await fetch(`${url}/V1/customerGroups/search?searchCriteria[pageSize]=200`, { headers });
        if (gr.ok) { const gj = await gr.json(); groups = (gj?.items || gj || []).map((g: any) => Number(g.id)).filter((n: number) => Number.isFinite(n)); } else await gr.text();
      } catch (_) { /* grupos básicos */ }
      const code = `PDV${(sellerCoupon || "NX").toUpperCase().replace(/[^A-Z0-9]/g, "").slice(0, 10)}${Math.random().toString(36).slice(2, 7).toUpperCase()}`;
      const to = new Date(Date.now() + 7 * 86400_000).toISOString().slice(0, 10);
      const ruleRes = await fetch(`${url}/V1/salesRules`, {
        method: "POST", headers,
        body: JSON.stringify({ rule: {
          name: `PDV ${sellerCoupon || "Nexus"} ${new Date().toISOString().slice(0, 16)}`,
          description: "Desconto combinado no PDV Nexus (uso único, expira em 7 dias)",
          is_active: true, customer_group_ids: [...new Set([0, 1, 2, 3, ...groups])], website_ids: [1],
          coupon_type: "SPECIFIC_COUPON", simple_action: "cart_fixed", discount_amount: parityDiscount,
          uses_per_coupon: 1, uses_per_customer: 0, to_date: to, stop_rules_processing: false,
        } }),
      });
      if (ruleRes.ok) {
        const rj = await ruleRes.json();
        const cpRes = await fetch(`${url}/V1/coupons`, { method: "POST", headers, body: JSON.stringify({ coupon: { rule_id: rj.rule_id, code, is_primary: true, usage_limit: 1 } }) });
        if (cpRes.ok) {
          const put = await fetch(`${cartBase}/coupons/${encodeURIComponent(code)}`, { method: "PUT", headers });
          if (put.ok) { couponApplied = true; appliedCode = code; } else warnings.push(`Cupom de desconto: ${(await put.text()).slice(0, 120)}`);
        } else warnings.push(`Cupom de desconto: ${(await cpRes.text()).slice(0, 120)}`);
      } else warnings.push(`Regra de desconto: ${(await ruleRes.text()).slice(0, 120)}`);
    }
  } catch (e) { warnings.push(`Desconto do PDV: ${e instanceof Error ? e.message : e}`); }
  if (!couponApplied && sellerCoupon) {
    const cRes = await fetch(`${cartBase}/coupons/${encodeURIComponent(sellerCoupon)}`, { method: "PUT", headers });
    couponApplied = cRes.ok;
    if (cRes.ok) appliedCode = sellerCoupon;
    if (!cRes.ok) warnings.push(`Cupom ${sellerCoupon}: ${(await cRes.text()).slice(0, 150)}`);
  }

  // 3b. Pré-preenche cobrança no carrinho (e-mail, nome, telefone e endereço) para o cliente
  // não redigitar no checkout. Melhor esforço: falha aqui não derruba a proposta.
  try {
    const ad = customer.address_data || {};
    const [first, ...rest] = String(customer.name || "").split(" ");
    const billing: Record<string, unknown> = {
      email: customer.email || undefined,
      firstname: ad.firstname || first || "Cliente",
      lastname: ad.lastname || rest.join(" ") || "-",
      telephone: ad.telephone || customer.phone || undefined,
      street: String(ad.street || "").split(",").map((x: string) => x.trim()).filter(Boolean),
      city: ad.city || undefined,
      postcode: ad.postcode || undefined,
      region: ad.region || ad.region_code || undefined,
      region_code: ad.region_code || undefined,
      country_id: ad.country_id || "BR",
    };
    if (customer.email || billing.postcode) {
      const bRes = await fetch(`${cartBase}/billing-address`, {
        method: "POST", headers, body: JSON.stringify({ address: billing, useForShipping: true }),
      });
      if (!bRes.ok) warnings.push(`Endereço no carrinho: ${(await bRes.text()).slice(0, 120)}`);
    }
  } catch (e) { warnings.push(`Endereço no carrinho: ${e instanceof Error ? e.message : e}`); }

  // 4. Totais
  const totalsResp = await fetch(`${cartBase}/totals`, { headers });
  if (body.require_live_totals && !totalsResp.ok) throw new Error("O Magento não confirmou os totais do carrinho.");
  const totals = totalsResp.ok ? await totalsResp.json() : { grand_total: body?.totals?.grand_total || 0 };
  if (body.require_live_totals && (!Number.isFinite(Number(totals?.grand_total)) || Number(totals.grand_total) <= 0)) throw new Error("O Magento devolveu um total inválido para o carrinho.");

  // 5. Cliente existente (apenas registro; o link usa o carrinho guest)
  const linkedCustomerId: number | null = customerId ?? customer.customer_id ?? null;

  // 6. Comentário com identificação do vendedor + cupom (módulos de order comment)
  const comment = [
    `Cod. Consultor: ${sellerCoupon || body.seller_name || seller_id || "-"}`,
    body.seller_name ? `Vendedor NEXUS: ${body.seller_name}` : "",
    body.payment_mode ? `Pagamento: ${body.payment_mode === "vista" ? "à vista (-10%)" : "a prazo"}` : "",
    body.notes ? `Obs: ${body.notes}` : "",
  ].filter(Boolean).join(" | ");
  for (const path of [`${mode === "customer" ? `/V1/carts/${maskedId}` : `/V1/guest-carts/${maskedId}`}/comments`, `${mode === "customer" ? `/V1/carts/${maskedId}` : `/V1/guest-carts/${maskedId}`}/set-order-comment`]) {
    try {
      const r = await fetch(`${url}${path}`, { method: path.endsWith("comments") ? "POST" : "PUT", headers, body: JSON.stringify({ comment, orderComment: { comment } }) });
      if (r.ok) break;
    } catch (_) { /* opcional */ }
  }

  const baseUrl = cfg.magento_url.trim().replace(/\/+$/, "").replace(/\/rest$/, "");
  // Carrinho de cliente: ele entra na conta e o carrinho já está montado. Convidado: link com o quote.
  const couponForUrl = appliedCode || sellerCoupon;
  const checkoutUrl = mode === "customer"
    ? `${baseUrl}/customer/account/login/`
    : `${baseUrl}/checkout/cart/?guestQuoteId=${maskedId}${couponForUrl ? `&coupon=${encodeURIComponent(couponForUrl)}` : ""}`;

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
    subtotal: t.subtotal ?? totals.subtotal ?? null,
    discount_value: t.discount ?? totals.discount_amount ?? null,
    shipping_value: t.shipping ?? totals.shipping_amount ?? null,
    total_value: t.grand_total ?? totals.grand_total ?? 0,
    payment_mode: body.payment_mode || null,
    notes: body.notes || null,
    source: body.source === "whatsapp" ? "whatsapp" : body.source === "abandoned_cart" ? "abandoned_cart" : "pdv",
    whatsapp_conversation_id: body.whatsapp_conversation_id || null,
    status: "awaiting_payment",
    payment_link: checkoutUrl,
  }).select("id").single();
  if (saveErr && body.require_persisted_order) throw new Error(`Não foi possível registrar a proposta no PDV: ${saveErr.message}`);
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
    applied_coupon_code: appliedCode || null,
    parity_discount: parityDiscount || null,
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
  return { "Content-Type": "application/json", "User-Agent": MAGENTO_USER_AGENT, Authorization: `Bearer ${token}` } as Record<string, string>;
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
/** Erro legível para respostas do Magento (inclui bloqueio de WAF com corpo HTML e falta de permissão do token). */
function magentoHttpError(status: number, body: string, what: string): Error {
  const t = body.trim().toLowerCase();
  if (t.startsWith("<html") || t.startsWith("<!doctype")) {
    return new Error(`O servidor da loja bloqueou a consulta de ${what} (resposta ${status} em HTML — firewall/WAF). Libere as chamadas de API do servidor do sistema ou peça ao responsável pela hospedagem.`);
  }
  if (status === 401 || status === 403) {
    return new Error(`O token do Magento não tem permissão para ${what} (${status}). Em Sistema > Integrações, marque os recursos Clientes e Vendas > Pedidos, ou configure usuário/senha de admin.`);
  }
  return new Error(`Erro ao consultar ${what} no Magento (${status}): ${body.slice(0, 200)}`);
}

/** GET no Magento: tenta o token de integração e, se negado, o token de admin. */
async function magentoGet(cfg: any, url: string, headers: Record<string, string>, endpoint: string, what: string) {
  let res = await fetch(`${url}${endpoint}`, { headers });
  if ((res.status === 401 || res.status === 403) && cfg.magento_username && cfg.magento_password) {
    const adm = await adminHeaders(cfg, url);
    if (adm) res = await fetch(`${url}${endpoint}`, { headers: adm });
  }
  const text = await res.text();
  if (!res.ok) throw magentoHttpError(res.status, text, what);
  try { return text ? JSON.parse(text) : null; } catch { throw magentoHttpError(res.status, text, what); }
}

// Pedidos mais recentes de um e-mail (mais novo primeiro). Serve de histórico e de
// fonte de dados para clientes que compraram como convidado (sem cadastro).
async function fetchOrdersByEmail(cfg: any, url: string, headers: Record<string, string>, email: string, pageSize = 20) {
  const qs = new URLSearchParams({
    "searchCriteria[filterGroups][0][filters][0][field]": "customer_email",
    "searchCriteria[filterGroups][0][filters][0][value]": email,
    "searchCriteria[filterGroups][0][filters][0][conditionType]": "eq",
    "searchCriteria[sortOrders][0][field]": "created_at",
    "searchCriteria[sortOrders][0][direction]": "DESC",
    "searchCriteria[pageSize]": String(pageSize),
  });
  const data = await magentoGet(cfg, url, headers, `/V1/orders?${qs}`, "os pedidos do cliente");
  return (data.items || []) as any[];
}

const summarizeOrders = (orders: any[]) => {
  const valid = orders.filter((o) => !["canceled", "closed"].includes(String(o.status)));
  return {
    orders: orders.map((o: any) => ({
      id: o.entity_id,
      increment_id: o.increment_id,
      status: o.status,
      total: o.base_grand_total ?? o.grand_total,
      created_at: o.created_at,
      items: (o.items || []).filter((i: any) => !i.parent_item_id).map((i: any) => ({ sku: i.sku, name: i.name, qty: i.qty_ordered })),
    })),
    stats: {
      orders_count: orders.length,
      total_spent: valid.reduce((acc, o) => acc + (Number(o.base_grand_total ?? o.grand_total) || 0), 0),
      last_order_at: orders[0]?.created_at || null,
    },
  };
};

/** Diagnóstico passo a passo da integração (credenciais, cadastro, pedidos) para achar a causa real. */
async function diagnose(body: any) {
  const steps: { name: string; ok: boolean; message: string }[] = [];
  const push = (name: string, ok: boolean, message = "") => steps.push({ name, ok, message });
  let cfg: any, auth: any;
  try { cfg = await getConfig(); push("URL da loja", true, cfg.magento_url); }
  catch (e) { push("URL da loja", false, (e as Error).message); return { ok: false, steps }; }
  try { auth = await getMagentoAuth(cfg); push("Autenticação", true, auth.mode); }
  catch (e) { push("Autenticação", false, (e as Error).message); return { ok: false, steps }; }
  const email = String(body.email || "").trim().toLowerCase();
  const sc = new URLSearchParams({
    "searchCriteria[filterGroups][0][filters][0][field]": "email",
    "searchCriteria[filterGroups][0][filters][0][value]": email || "x@x.x",
    "searchCriteria[filterGroups][0][filters][0][conditionType]": "eq",
    "searchCriteria[pageSize]": "1",
  });
  try {
    const d = await magentoGet(cfg, auth.url, auth.headers, `/V1/customers/search?${sc}`, "o cadastro do cliente");
    push("Buscar cliente", true, d?.items?.length ? `Encontrado (id ${d.items[0].id})` : "Chamada OK, nenhum cliente com esse e-mail");
  } catch (e) { push("Buscar cliente", false, (e as Error).message); }
  try {
    const o = await fetchOrdersByEmail(cfg, auth.url, auth.headers, email || "x@x.x", 1);
    push("Buscar pedidos", true, `${o.length} pedido(s) retornado(s)`);
  } catch (e) { push("Buscar pedidos", false, (e as Error).message); }
  return { ok: steps.every((s) => s.ok), steps };
}

async function searchCustomerByEmail(body: any) {
  const { email } = body;
  if (!email || typeof email !== "string" || !email.trim()) throw new Error("E-mail obrigatório");

  const cfg = await getConfig();
  const { url, headers } = await getMagentoAuth(cfg);
  const cleanEmail = email.trim().toLowerCase();

  const searchParams = new URLSearchParams({
    "searchCriteria[filterGroups][0][filters][0][field]": "email",
    "searchCriteria[filterGroups][0][filters][0][value]": cleanEmail,
    "searchCriteria[filterGroups][0][filters][0][conditionType]": "eq",
    "searchCriteria[pageSize]": "1",
  });

  // Cadastro e pedidos em paralelo. Falha em pedidos não impede de preencher o cadastro.
  let ordersError: string | null = null;
  const [data, rawOrders] = await Promise.all([
    magentoGet(cfg, url, headers, `/V1/customers/search?${searchParams}`, "o cadastro do cliente"),
    fetchOrdersByEmail(cfg, url, headers, cleanEmail).catch((e) => { ordersError = e.message; return [] as any[]; }),
  ]);

  let customer = data?.items?.[0] || null;
  // No REST do Magento o identificador do cliente é `id` (não existe `entity_id`).
  const customerId = customer ? (customer.id ?? customer.entity_id ?? null) : null;

  if (customer && customerId && !customer.addresses?.length) {
    try {
      customer = { ...customer, ...(await magentoGet(cfg, url, headers, `/V1/customers/${customerId}`, "o endereço do cliente")) };
    } catch (e) { console.warn("[magento-pdv] detalhe do cliente indisponível:", e instanceof Error ? e.message : e); }
  }

  const { orders, stats } = summarizeOrders(rawOrders);

  // Sem cadastro e sem pedidos: realmente não existe.
  if (!customer && rawOrders.length === 0) return { ok: true, found: false, customer: null, orders: [], stats };

  // Cliente que comprou como convidado: usa o último pedido como fonte do cadastro.
  const lastOrder = rawOrders[0];
  const orderBilling = lastOrder?.billing_address || null;
  const orderShipping = lastOrder?.extension_attributes?.shipping_assignments?.[0]?.shipping?.address || null;

  const addresses: any[] = Array.isArray(customer?.addresses) ? customer.addresses : [];
  const isDefault = (a: any, kind: "billing" | "shipping") =>
    a[`default_${kind}`] === true || (customer && String(customer[`default_${kind}`]) === String(a.id));
  const defaultBilling = addresses.find((a: any) => isDefault(a, "billing")) || addresses[0] || orderBilling;
  const defaultShipping = addresses.find((a: any) => isDefault(a, "shipping")) || addresses[0] || orderShipping || orderBilling;
  const attrPhone = (customer?.custom_attributes || []).find((x: any) => x.attribute_code === "telephone")?.value;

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
    region_code: typeof a.region === "object" ? (a.region?.region_code ?? null) : (a.region_code ?? null),
    postcode: a.postcode || "",
    country_id: a.country_id || "",
    telephone: a.telephone || "",
  } : null);

  const telephone =
    customer?.telephone
    || attrPhone
    || defaultBilling?.telephone
    || defaultShipping?.telephone
    || addresses.find((a: any) => a.telephone)?.telephone
    || orderBilling?.telephone
    || "";

  const firstname = customer?.firstname || orderBilling?.firstname || lastOrder?.customer_firstname || "";
  const lastname = customer?.lastname || orderBilling?.lastname || lastOrder?.customer_lastname || "";
  const taxvat = customer?.taxvat || lastOrder?.customer_taxvat || null;

  console.log(
    `[magento-pdv] cliente ${customerId ?? "convidado"} ${cleanEmail}: ${addresses.length} endereco(s), `
    + `${rawOrders.length} pedido(s), telefone=${telephone || "vazio"}`
  );

  return {
    ok: true,
    found: true,
    registered: !!customer,
    source: customer ? "customer" : "orders",
    customer: {
      id: customerId,
      email: customer?.email || cleanEmail,
      firstname,
      lastname,
      taxvat,
      telephone,
      created_at: customer?.created_at || null,
      billing_address: mapAddress(defaultBilling),
      shipping_address: mapAddress(defaultShipping),
      addresses: (addresses.length ? addresses : [orderBilling].filter(Boolean)).map(mapAddress).filter(Boolean),
    },
    orders,
    stats,
    orders_error: ordersError,
  };
}

async function customerHistory(body: any) {
  const { customer_email, customer_id } = body;
  if (!customer_email && !customer_id) throw new Error("customer_email ou customer_id obrigatório");

  const cfg = await getConfig();
  const { url, headers } = await getMagentoAuth(cfg);

  let email = customer_email ? String(customer_email).trim().toLowerCase() : "";
  let customer: any = null;
  if (customer_id) {
    try { customer = await magentoGet(cfg, url, headers, `/V1/customers/${customer_id}`, "o cadastro do cliente"); email = email || customer?.email; } catch (_) { /* segue só pelo e-mail */ }
  }
  if (!email) return { ok: true, customer: null, orders: [], top_products: [] };

  // Sem id: procura o cadastro pelo e-mail para exibir o nome.
  if (!customer) {
    const sp = new URLSearchParams({
      "searchCriteria[filterGroups][0][filters][0][field]": "email",
      "searchCriteria[filterGroups][0][filters][0][value]": email,
      "searchCriteria[filterGroups][0][filters][0][conditionType]": "eq",
      "searchCriteria[pageSize]": "1",
    });
    try { customer = (await magentoGet(cfg, url, headers, `/V1/customers/search?${sp}`, "o cadastro do cliente"))?.items?.[0] || null; } catch (_) { /* segue só pelos pedidos */ }
  }
  const rawOrders = await fetchOrdersByEmail(cfg, url, headers, email, 50);
  const { orders, stats } = summarizeOrders(rawOrders);
  // Nem cadastro nem pedidos: cliente inexistente (a tela mostra "não encontrado").
  if (!customer && rawOrders.length === 0) return { ok: true, customer: null, orders: [], stats, top_products: [] };
  const lastBilling = rawOrders[0]?.billing_address;

  // Top produtos a partir dos itens que já vêm no pedido (sem N chamadas extras).
  const productCount: Record<string, { sku: string; name: string; count: number }> = {};
  for (const order of orders) {
    for (const item of order.items) {
      if (!productCount[item.sku]) productCount[item.sku] = { sku: item.sku, name: item.name, count: 0 };
      productCount[item.sku].count += Number(item.qty) || 0;
    }
  }
  const topProducts = Object.values(productCount).sort((a, b) => b.count - a.count).slice(0, 10);

  return {
    ok: true,
    customer: { id: customer?.id ?? null, email: customer?.email || email, firstname: customer?.firstname || lastBilling?.firstname || "", lastname: customer?.lastname || lastBilling?.lastname || "" },
    orders,
    stats,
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
// Conciliação das propostas criadas pelo Chatbot IA: consulta o Magento e
// marca pago / cancelado / expirado em pdv_orders.
// ──────────────────────────────────────────────────────────────
async function reconcileWhatsappOrders(body: any) {
  const cfg = await getConfig();
  const { url, headers } = await getMagentoAuth(cfg);
  const expireDays = Math.max(1, Number(body?.expire_days) || 7);
  let pending = sb
    .from("pdv_orders")
    .select("id, quote_id, status, created_at, customer_email")
    .eq("source", "whatsapp")
    .in("status", ["awaiting_payment", "sent"])
    .not("quote_id", "is", null);
  if (body?.order_id) pending = pending.eq("id", String(body.order_id)); // confere só o pedido da conversa
  const { data: rows, error } = await pending
    .order("created_at", { ascending: false })
    .limit(Math.min(200, Number(body?.limit) || 100));
  if (error) throw new Error(error.message);

  const summary = { checked: 0, paid: 0, canceled: 0, expired: 0, pending: 0, errors: 0 };
  for (const row of rows || []) {
    summary.checked++;
    try {
      let order: any = null;
      const cartResp = await fetch(`${url}/V1/guest-carts/${encodeURIComponent(row.quote_id)}`, { headers });
      if (cartResp.ok) {
        const cart = await cartResp.json();
        if (cart?.id) {
          const q = `searchCriteria[filterGroups][0][filters][0][field]=quote_id&searchCriteria[filterGroups][0][filters][0][value]=${cart.id}&searchCriteria[filterGroups][0][filters][0][conditionType]=eq&searchCriteria[pageSize]=1`;
          const r = await fetch(`${url}/V1/orders?${q}`, { headers });
          if (r.ok) order = (await r.json())?.items?.[0] || null;
        }
      } else { await cartResp.text(); }

      const now = new Date().toISOString();
      if (order) {
        const state = String(order.state || "").toLowerCase();
        const status = String(order.status || "").toLowerCase();
        const paid = Number(order.total_paid || 0) > 0 || ["processing", "complete"].includes(state) || ["processing", "complete", "paid"].includes(status);
        const canceled = state === "canceled" || status === "canceled";
        const patch: Record<string, unknown> = { magento_order_id: String(order.increment_id || order.entity_id || "") };
        if (canceled) { patch.status = "canceled"; patch.canceled_at = now; summary.canceled++; }
        else if (paid) { patch.status = "paid"; patch.paid_at = now; summary.paid++; }
        else { summary.pending++; }
        await sb.from("pdv_orders").update(patch).eq("id", row.id);
      } else if (Date.now() - new Date(row.created_at).getTime() > expireDays * 86400000) {
        await sb.from("pdv_orders").update({ status: "expired" }).eq("id", row.id);
        summary.expired++;
      } else {
        summary.pending++;
      }
    } catch (e) {
      console.error("[reconcile]", row.id, e);
      summary.errors++;
    }
  }
  return { ok: true, ...summary };
}

// ──────────────────────────────────────────────────────────────
// ROUTER
// ──────────────────────────────────────────────────────────────
serve(withAuth("user", async (req) => {
  if (req.method === "OPTIONS") return new Response(null, { headers: corsHeaders });

  try {
    const body = await req.json().catch(() => ({}));
    const action = body?.action;

    // O vendedor vem do token de sessão, nunca do corpo (evita se passar por admin para fugir da trava de desconto).
    if (action === "create_checkout_link") {
      const token = (req.headers.get("Authorization") || "").replace(/^Bearer\s+/i, "");
      const { data: u } = token ? await sb.auth.getUser(token) : { data: { user: null } };
      if (!u?.user) {
        return new Response(JSON.stringify({ error: "Sessão inválida. Entre novamente." }), { status: 401, headers: { ...corsHeaders, "Content-Type": "application/json" } });
      }
      body.seller_id = u.user.id;
    }

    switch (action) {
      case "create_whatsapp_checkout_link": {
        const internalToken = (req.headers.get("Authorization") || "").replace(/^Bearer\s+/i, "").trim();
        if (!serviceRoleKey || internalToken !== serviceRoleKey) {
          return new Response(JSON.stringify({ error: "Apenas chamadas internas são permitidas." }), { status: 403, headers: { ...corsHeaders, "Content-Type": "application/json" } });
        }
        if (!body?.whatsapp_conversation_id || !body?.organization_id || !body?.customer?.phone || !Array.isArray(body?.items) || body.items.length === 0) {
          return new Response(JSON.stringify({ error: "Conversa, organização, telefone e itens são obrigatórios." }), { status: 400, headers: { ...corsHeaders, "Content-Type": "application/json" } });
        }
        body.items = body.items.map((item: any) => ({
          sku: String(item.sku || "").trim(),
          quantity: Math.max(1, Math.min(100, Math.floor(Number(item.quantity) || 1))),
          name: String(item.name || "").trim(),
          unit_price: null,
          discount_percent: 0,
          shipping_value: 0,
        }));
        if (body.items.some((item: any) => !item.sku || !item.name)) {
          return new Response(JSON.stringify({ error: "Todos os itens precisam de SKU e nome confirmados." }), { status: 400, headers: { ...corsHeaders, "Content-Type": "application/json" } });
        }
        body.seller_id = null;
        body.seller_name = "Chatbot IA Site";
        body.source = "whatsapp";
        body.payment_mode = "prazo";
        body.require_all_items = true;
        body.require_live_totals = true;
        body.require_persisted_order = true;
        return new Response(JSON.stringify(await createCheckoutLink(body)), { headers: { ...corsHeaders, "Content-Type": "application/json" } });
      }
      case "whatsapp_customer_lookup": {
        const internalToken = (req.headers.get("Authorization") || "").replace(/^Bearer\s+/i, "").trim();
        if (!serviceRoleKey || internalToken !== serviceRoleKey) {
          return new Response(JSON.stringify({ error: "Apenas chamadas internas são permitidas." }), { status: 403, headers: { ...corsHeaders, "Content-Type": "application/json" } });
        }
        return new Response(JSON.stringify(await safeCustomerLookup(String(body?.email || ""))), { headers: { ...corsHeaders, "Content-Type": "application/json" } });
      }
      case "reconcile_whatsapp_orders":
        return new Response(JSON.stringify(await reconcileWhatsappOrders(body)), { headers: { ...corsHeaders, "Content-Type": "application/json" } });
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
      case "diagnose":
        return new Response(JSON.stringify(await diagnose(body)), { headers: { ...corsHeaders, "Content-Type": "application/json" } });
      case "search_customer_by_email":
        return new Response(JSON.stringify(await searchCustomerByEmail(body)), { headers: { ...corsHeaders, "Content-Type": "application/json" } });
      default:
        return new Response(JSON.stringify({ error: `Ação desconhecida: ${action}` }), { status: 400, headers: { ...corsHeaders, "Content-Type": "application/json" } });
    }
  } catch (err: any) {
    console.error("[magento-pdv]", err);
    return new Response(JSON.stringify({ error: err.message }), { status: 500, headers: { ...corsHeaders, "Content-Type": "application/json" } });
  }
}));
