import { applyEnvSecrets } from "../_shared/secrets.ts";
import { ALLOWED_ORIGIN } from "../_shared/cors.ts";
import { withAuth } from "../_shared/guard.ts";
import { magentoApi } from "../_shared/magento-orders.ts";
import { historiesOf, trackOf } from "../_shared/order-status.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2.45.0";

declare const Deno: any;

const corsHeaders = {
  "Access-Control-Allow-Origin": ALLOWED_ORIGIN,
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
};

// ──────────────────────────────────────────────────────────
// PART 3: Sincronização Inversa (Nexus → Magento)
// POST /magento-order-details { action: "push", incrementId, nfeKey?, trackingUrl?, comment? }
// ──────────────────────────────────────────────────────────

const COMMENT_KEY_RE = /(order[_\s-]?comment|checkout[_\s-]?comment|customer[_\s-]?(note|comment)|coment[aá]rio|observa[cç][aã]o|observacoes|observações|obs|comment|note)/i;
const IGNORE_COMMENT_KEY_RE = /(notify|notified|email_sent|customer_note_notify)/i;
const SYSTEM_COMMENT_RE = /^(PGM\s*-|Pagarme|Webhook|Invoice criada|Pedido pago|Pedido pendente|Pagamento recebido)/i;

const cleanComment = (value: unknown): string | null => {
  if (value === null || value === undefined || typeof value === "boolean") return null;
  if (typeof value === "object") return null;
  const text = String(value).trim();
  if (!text || /^(null|undefined|true|false)$/i.test(text) || text.length > 200) return null;
  if (SYSTEM_COMMENT_RE.test(text)) return null;
  return text;
};

const pushCommentCandidate = (candidates: string[], key: string, value: unknown) => {
  if (!COMMENT_KEY_RE.test(key) || IGNORE_COMMENT_KEY_RE.test(key)) return;
  const text = cleanComment(value);
  if (text && !candidates.includes(text)) candidates.push(text);
};

const scanCommentCandidates = (value: unknown, candidates: string[], depth = 0) => {
  if (depth > 6 || value === null || value === undefined) return;
  if (Array.isArray(value)) {
    value.forEach((item) => scanCommentCandidates(item, candidates, depth + 1));
    return;
  }
  if (typeof value !== "object") return;

  const obj = value as Record<string, unknown>;
  const keyLike = [obj.key, obj.code, obj.name, obj.label, obj.field].find((v) => typeof v === "string") as string | undefined;
  if (keyLike) pushCommentCandidate(candidates, keyLike, obj.value ?? obj.comment ?? obj.text);

  Object.entries(obj).forEach(([key, child]) => {
    pushCommentCandidate(candidates, key, child);
    scanCommentCandidates(child, candidates, depth + 1);
  });
};

const pickOrderComment = (order: any, allComments: any[]): string | null => {
  const candidates: string[] = [];
  const ext = order.extension_attributes || {};

  [
    ["extension_attributes.order_comment", ext.order_comment],
    ["extension_attributes.checkout_comment", ext.checkout_comment],
    ["extension_attributes.customer_comment", ext.customer_comment],
    ["extension_attributes.customer_note", ext.customer_note],
    ["order.order_comment", order.order_comment],
    ["order.checkout_comment", order.checkout_comment],
    ["order.customer_comment", order.customer_comment],
    ["order.customer_note", order.customer_note],
    ["order.comment", order.comment],
  ].forEach(([key, value]) => pushCommentCandidate(candidates, String(key), value));

  scanCommentCandidates(ext, candidates);
  scanCommentCandidates(order.custom_attributes, candidates);
  scanCommentCandidates(order.additional_information, candidates);

  const visibleComment = allComments
    .filter((c) => Number(c.is_visible_on_front) === 1 && c.comment)
    .sort((a, b) => new Date(a.created_at || 0).getTime() - new Date(b.created_at || 0).getTime())
    .map((c) => cleanComment(c.comment))
    .find(Boolean);
  if (visibleComment) candidates.push(visibleComment);

  const firstHumanComment = allComments.map((c) => cleanComment(c.comment)).find(Boolean);
  if (firstHumanComment) candidates.push(firstHumanComment);

  const firstCandidate = candidates.find(Boolean);
  return firstCandidate || null;
};

// ──────────────────────────────────────────────────────────
// Helper: autentica Magento em 3 modos
// ──────────────────────────────────────────────────────────
async function getMagentoAuth(cfg: any) {
  const url = cfg.magento_url.trim().replace(/\/+$/, "") + "/rest";
  const headers: Record<string, string> = { "Content-Type": "application/json" };

  // MODO 1: Integration Token (Bearer)
  if (cfg.magento_access_token) {
    headers["Authorization"] = `Bearer ${cfg.magento_access_token}`;
    return { url, headers, mode: "integration_token" };
  }

  // MODO 2: OAuth 1.0a (Consumer + Access Token Secret)
  if (cfg.magento_consumer_key && cfg.magento_consumer_secret && cfg.magento_access_token_secret) {
    const credentials = `${cfg.magento_consumer_key}:${cfg.magento_consumer_secret}`;
    headers["Authorization"] = `Bearer ${btoa(credentials)}`;
    return { url, headers, mode: "oauth1" };
  }

  // MODO 3: Admin User/Pass (fallback)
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

async function getAdminToken(cfg: any, baseUrl: string): Promise<string | null> {
  if (!cfg.magento_username || !cfg.magento_password) return null;
  try {
    const r = await fetch(`${baseUrl}/V1/integration/admin/token`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ username: cfg.magento_username, password: cfg.magento_password }),
    });
    if (!r.ok) return null;
    const t = await r.json();
    return typeof t === "string" ? t : null;
  } catch (_) { return null; }
}

Deno.serve(withAuth("user", async (req: any) => {
  if (req.method === "OPTIONS") return new Response(null, { headers: corsHeaders });

  try {
    const payload = await req.json().catch(() => ({} as any));
    const { incrementId, action } = payload;

    // ──────────────────────────────────────────────────────────
    // PART 3: Push Status (Nexus → Magento)
    // ──────────────────────────────────────────────────────────
    if ((action === "push" || action === "push-status") && incrementId) {
      const reply = (b: unknown, status = 200) => new Response(JSON.stringify(b), { status, headers: { ...corsHeaders, "Content-Type": "application/json" } });
      const supabase = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);
      const nfeKey = String(payload.nfeKey || "").replace(/\D/g, "");
      const tracking = String(payload.trackingUrl || "").trim().slice(0, 500);
      const message = String(payload.comment || "").trim().slice(0, 600);
      if (nfeKey && nfeKey.length !== 44) return reply({ error: "A chave da NF-e precisa ter 44 dígitos." }, 400);
      if (!nfeKey && !tracking && !message) return reply({ error: "Informe a chave da NF-e, o rastreio ou um recado para o cliente." }, 400);

      const api = await magentoApi(supabase);
      const order = (await api.orders([["increment_id", String(incrementId), "eq"]], { size: 1 }))[0];
      if (!order) throw new Error(`Pedido ${incrementId} não encontrado no Magento`);
      const notes = historiesOf(order).map((h) => h.text).join("\n");
      // Repetir o clique não duplica o comentário no pedido.
      const lines = [nfeKey && !notes.includes(nfeKey) ? `Chave NFe: ${nfeKey}` : "", tracking && !notes.includes(tracking) ? `Rastreio: ${tracking}` : "", message && !notes.includes(message) ? message : ""].filter(Boolean);

      // Pedido já enviado no Magento: o rastreio entra também no envio. O status do pedido não é alterado aqui.
      let onShipment = false;
      if (tracking) {
        const ship = (await api.shipments([Number(order.entity_id)])).pop();
        if (ship && !(ship.tracks || []).some((t: any) => String(t.track_number) === tracking)) {
          const r = await api.call("/V1/shipment/track", { method: "POST", body: { entity: { order_id: Number(order.entity_id), parent_id: Number(ship.entity_id), track_number: tracking, title: String(payload.carrier || order.shipping_description || "Transportadora").slice(0, 100), carrier_code: "custom", qty: 1, weight: 0, description: "" } } });
          onShipment = r.ok;
          if (!r.ok) console.error("[magento-order-details] rastreio no envio HTTP", r.status, (await r.text()).slice(0, 200));
        } else onShipment = !!ship;
      }
      if (lines.length) {
        const r = await api.call(`/V1/orders/${order.entity_id}/comments`, { method: "POST", body: { statusHistory: { comment: lines.join("\n"), status: order.status, parent_id: Number(order.entity_id), is_visible_on_front: 1, is_customer_notified: 0 } } });
        if (!r.ok) throw new Error(`O Magento não aceitou o comentário (HTTP ${r.status}): ${(await r.text()).slice(0, 200)}`);
      }

      // Avisa o cliente agora; se o aviso estiver desligado ou fora do horário, explica o motivo.
      let notice = "";
      try {
        const key = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
        const w = await fetch(`${Deno.env.get("SUPABASE_URL")}/functions/v1/order-status-watch`, { method: "POST", headers: { Authorization: `Bearer ${key}`, apikey: key, "Content-Type": "application/json" }, body: JSON.stringify({ increment_id: String(order.increment_id) }), signal: AbortSignal.timeout(40_000) });
        const d = await w.json().catch(() => ({}));
        notice = d.sent || d.emails || d.app ? `Cliente avisado ${[d.sent && "no WhatsApp", d.emails && "por e-mail", d.app && "no aplicativo"].filter(Boolean).join(" e ")}.` : d.skipped ? `WhatsApp: ${d.skipped}.` : d.no_contact ? "WhatsApp: cliente sem conversa conosco e sem e-mail, aviso não enviado." : d.failed ? "WhatsApp: o envio falhou e será tentado de novo." : d.error ? `WhatsApp: ${d.error}` : "WhatsApp: nada novo para avisar.";
      } catch { notice = "WhatsApp: sem confirmação agora; o aviso sai na próxima conferência."; }
      return reply({ success: true, incrementId, status: order.status, onShipment, message: `${lines.length ? "Gravado no pedido do Magento." : "Essas informações já estavam no pedido."} ${notice}` });
    }

    // ──────────────────────────────────────────────────────────
    // GET: Buscar dados do Magento (comportamento original)
    // ──────────────────────────────────────────────────────────
    if (!incrementId) throw new Error("incrementId obrigatório");

    const supabaseClient = createClient(
      Deno.env.get("SUPABASE_URL")!,
      Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!
    );

    const { data: settings } = await supabaseClient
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

    // Nova autenticação unificada
    const { url, headers } = await getMagentoAuth(cfg);

    // ──────────────────────────────────────────────────────────
    // SEARCH: busca flexível no Magento (pedido, cliente, cupom, vendedora)
    // Devolve candidatos para o painel laranja do detalhe do pedido.
    // ──────────────────────────────────────────────────────────
    if (action === "search") {
      const term = String(payload.term ?? "").trim();
      if (!term) {
        return new Response(JSON.stringify({ matched: false, candidates: [], reason: "empty" }), {
          headers: { ...corsHeaders, "Content-Type": "application/json" },
        });
      }

      const numeric = term.replace(/\D/g, "");

      // searchCriteria: filtros dentro do MESMO grupo são combinados com OR,
      // e grupos diferentes com AND. Tudo vai no grupo 1 = "pedido OU cliente OU cupom".
      const orFilters: Record<string, string> = {};
      let i = 0;
      if (numeric) {
        orFilters[`searchCriteria[filterGroups][1][filters][${i}][field]`] = "increment_id";
        orFilters[`searchCriteria[filterGroups][1][filters][${i}][value]`] = term;
        orFilters[`searchCriteria[filterGroups][1][filters][${i}][conditionType]`] = "like";
        i++;
      }
      for (const field of ["customer_firstname", "customer_lastname", "customer_email", "coupon_code"]) {
        orFilters[`searchCriteria[filterGroups][1][filters][${i}][field]`] = field;
        orFilters[`searchCriteria[filterGroups][1][filters][${i}][value]`] = term;
        orFilters[`searchCriteria[filterGroups][1][filters][${i}][conditionType]`] = "like";
        i++;
      }

      const params = new URLSearchParams({
        ...orFilters,
        "searchCriteria[pageSize]": "20",
        "searchCriteria[sortOrders][0][field]": "created_at",
        "searchCriteria[sortOrders][0][direction]": "DESC",
      });

      const url2 = `${url}/V1/orders?${params.toString()}`;
      let sResp = await fetch(url2, { headers });

      if (sResp.status === 401 || sResp.status === 403) {
        const adminToken = await getAdminToken(cfg, url);
        if (adminToken) {
          headers["Authorization"] = `Bearer ${adminToken}`;
          sResp = await fetch(url2, { headers });
        }
      }

      if (!sResp.ok) {
        return new Response(JSON.stringify({
          matched: false,
          candidates: [],
          reason: "http_error",
          status: sResp.status,
        }), { headers: { ...corsHeaders, "Content-Type": "application/json" } });
      }

      const sData = await sResp.json();
      const itemsFound = sData.items || [];

      const candidates = itemsFound.map((o: any) => ({
        entity_id: o.entity_id,
        increment_id: o.increment_id,
        status: o.status,
        created_at: o.created_at,
        customer_firstname: o.customer_firstname,
        customer_lastname: o.customer_lastname,
        customer_email: o.customer_email,
        coupon_code: o.coupon_code || null,
        grand_total: o.base_grand_total ?? o.grand_total ?? null,
        shipping_amount: o.base_shipping_amount ?? o.shipping_amount ?? null,
        payment_method: o.payment?.method || null,
        seller: null as string | null,
      }));

      // Tenta casar a vendedora nas notas/comentários dos candidatos
      const sellerTerm = String(payload.seller ?? "").trim();
      if (sellerTerm && candidates.length > 0) {
        const sellerLow = sellerTerm.toLowerCase();
        await Promise.all(
          candidates.map(async (c: any) => {
            try {
              const cResp = await fetch(`${url}/V1/orders/${c.entity_id}/comments`, { headers });
              if (!cResp.ok) return;
              const cData = await cResp.json();
              const itemsComments = cData.items || [];
              const hit = itemsComments.find((x: any) =>
                String(x.message || x.comment || "").toLowerCase().includes(sellerLow)
              );
              if (hit) c.seller = hit.message || hit.comment;
            } catch { /* ignora falha por candidato */ }
          })
        );
      }

      return new Response(JSON.stringify({
        matched: candidates.length > 0,
        candidates,
        reason: candidates.length > 0 ? "ok" : "no_match",
      }), { headers: { ...corsHeaders, "Content-Type": "application/json" } });
    }

    const searchUrl = `${url}/V1/orders?searchCriteria[filterGroups][0][filters][0][field]=increment_id&searchCriteria[filterGroups][0][filters][0][value]=${encodeURIComponent(incrementId)}`;
    let oResp = await fetch(searchUrl, { headers });

    // Fallback: token da integração sem permissão Magento_Sales -> tenta token de admin
    if (oResp.status === 401 || oResp.status === 403) {
      const adminToken = await getAdminToken(cfg, url);
      if (adminToken) {
        headers["Authorization"] = `Bearer ${adminToken}`;
        oResp = await fetch(searchUrl, { headers });
      }
    }

    if (!oResp.ok) {
      const errText = await oResp.text();
      const permissionIssue = oResp.status === 401 || oResp.status === 403 || errText.includes("isn't authorized");
      return new Response(JSON.stringify({
        customer_note: null,
        orderComment: null,
        comments: [],
        totals: null,
        warning: permissionIssue
          ? "O acesso ao Magento não tem permissão para visualizar pedidos (Magento_Sales::actions_view). Libere essa permissão no token da integração ou configure usuário/senha de admin."
          : `Não foi possível consultar o pedido no Magento (erro ${oResp.status}).`,
      }), { headers: { ...corsHeaders, "Content-Type": "application/json" } });
    }
    const oData = await oResp.json();
    const order = oData.items?.[0];
    if (!order) return new Response(JSON.stringify({ customer_note: null, orderComment: null, comments: [], totals: null }), { headers: { ...corsHeaders, "Content-Type": "application/json" } });

    const statusHistories = Array.isArray(order.status_histories) ? order.status_histories : [];

    const totals = {
      subtotal: order.base_subtotal ?? order.subtotal ?? null,
      shipping_amount: order.base_shipping_amount ?? order.shipping_amount ?? null,
      tax_amount: order.base_tax_amount ?? order.tax_amount ?? null,
      discount_amount: order.base_discount_amount != null ? Math.abs(order.base_discount_amount) : (order.discount_amount != null ? Math.abs(order.discount_amount) : null),
      grand_total: order.base_grand_total ?? order.grand_total ?? null,
      coupon_code: order.coupon_code || null,
      discount_description: order.discount_description || null,
      shipping_description: order.shipping_description || null,
    };

    // ── ENRIQUECIMENTO 1: Pagamento detalhado ──
    const payment = order.payment || {};
    const paymentDetails = {
      method: payment.method || null,
      title: payment.title || null,
      po_number: payment.po_number || null,
      last_four: payment.cc_last4 || null,
      cc_type: payment.cc_type || null,
      pix_qr_code: payment.additional_information?.find?.((i: string) => i?.includes?.("qrcode")) || null,
    };

    // ── ENRIQUECIMENTO 2: Frete e Rastreio ──
    let trackingNumbers: string[] = [];
    let trackingCarrier = order.shipping_description || null;
    try {
      const tracks = (await (await magentoApi(supabaseClient)).tracks([Number(order.entity_id)])).get(Number(order.entity_id)) || [];
      trackingNumbers = tracks.map((t: any) => t.track_number).filter(Boolean);
      if (tracks[0]?.title) trackingCarrier = tracks[0].title;
      if (!trackingNumbers.length) { const t = trackOf(order); if (t) trackingNumbers = [t.key]; }
    } catch (_) { /* ignore */ }

    // ── ENRIQUECIMENTO 3: Itens do pedido ──
    const items = (order.items || []).map((it: any) => ({
      sku: it.sku || null,
      name: it.name || null,
      qty_ordered: it.qty_ordered || 0,
      price: it.price || 0,
      row_total: it.row_total || 0,
      product_type: it.product_type || null,
    }));

    // ── ENRIQUECIMENTO 4: Origem Marketplace ──
    const extAttrs = order.extension_attributes || {};
    const sourcePlatform = order.source_platform
      || extAttrs?.meli_order_id ? "Mercado Livre"
      : extAttrs?.amazon_order_id ? "Amazon"
      : extAttrs?.magalu_order_id ? "Magazine Luiza"
      : extAttrs?.marketplace_source || null;

    // ── ENRIQUECIMENTO 5: Origem Hub/Canal ──
    const hubOrigin = order.channel_code || extAttrs?.channel_code || extAttrs?.store_code || null;

    let comments: any[] = [];
    try {
      const cResp = await fetch(`${url}/V1/orders/${order.entity_id}/comments`, { headers });
      if (cResp.ok) {
        const cData = await cResp.json();
        comments = (cData.items || []).map((c: any) => ({
          entity_id: c.entity_id,
          comment: c.comment,
          status: c.status,
          created_at: c.created_at,
          is_visible_on_front: !!c.is_visible_on_front,
          is_customer_notified: !!c.is_customer_notified,
        }));
      }
    } catch (_) { /* ignore */ }

    const allComments = [
      ...statusHistories.map((s: any) => ({
        entity_id: s.entity_id,
        comment: s.comment,
        status: s.status,
        created_at: s.created_at,
        is_visible_on_front: !!s.is_visible_on_front,
        is_customer_notified: !!s.is_customer_notified,
      })),
      ...comments,
    ].filter((c) => c.comment || c.entity_id);

    const orderComment = pickOrderComment(order, allComments);
    const customerNote = orderComment;

    try {
      await supabaseClient.from("magento_orders").update({
        customer_note: customerNote,
        subtotal: totals.subtotal,
        tax_amount: totals.tax_amount,
        shipping_amount: totals.shipping_amount,
        discount_amount: totals.discount_amount,
        coupon_code: totals.coupon_code,
        source_platform: sourcePlatform,
      }).eq("increment_id", incrementId);
    } catch (_) { /* ignore */ }

    return new Response(JSON.stringify({
      entity_id: order.entity_id,
      status: order.status,
      created_at: order.created_at,
      customer_firstname: order.customer_firstname,
      customer_lastname: order.customer_lastname,
      customer_email: order.customer_email,
      customer_note: customerNote,
      orderComment,
      comments: allComments,
      totals,
      payment: paymentDetails,
      tracking: {
        carrier: trackingCarrier,
        numbers: trackingNumbers,
        shipping_description: order.shipping_description || null,
        shipping_method: order.shipping_method || null,
      },
      items,
      source: {
        platform: sourcePlatform,
        hub: hubOrigin,
        channel_code: extAttrs?.channel_code || null,
        market_place_order_id:
          extAttrs?.meli_order_id || extAttrs?.amazon_order_id || extAttrs?.magalu_order_id || null,
      },
    }), {
      headers: { ...corsHeaders, "Content-Type": "application/json" },
    });

  } catch (err) {
    console.error("[magento-order-details]", err);
    return new Response(JSON.stringify({ error: (err as Error).message }), {
      status: 500,
      headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  }
}));
