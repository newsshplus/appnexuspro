import { serve } from "https://deno.land/std@0.168.0/http/server.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
};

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

serve(async (req) => {
  if (req.method === "OPTIONS") return new Response(null, { headers: corsHeaders });

  try {
    const { incrementId } = await req.json().catch(() => ({} as any));
    if (!incrementId) throw new Error("incrementId obrigatório");

    const supabase = createClient(
      Deno.env.get("SUPABASE_URL")!,
      Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!,
    );

    const { data: settings } = await supabase
      .from("system_settings")
      .select("key, value")
      .in("key", ["magento_url", "magento_username", "magento_password", "magento_access_token"]);
    const cfg: Record<string, string> = {};
    settings?.forEach((s: any) => { cfg[s.key] = s.value; });
    if (!cfg.magento_url) throw new Error("Magento URL não configurada");
    {
      let base = cfg.magento_url.trim().replace(/\/+$/, "");
      if (!/\/rest$/i.test(base)) base = `${base}/rest`;
      cfg.magento_url = base;
    }

    let token = cfg.magento_access_token || "";
    if (!token) {
      const t = await fetch(`${cfg.magento_url}/V1/integration/admin/token`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ username: cfg.magento_username, password: cfg.magento_password }),
      });
      token = await t.json();
    }
    const headers = { Authorization: `Bearer ${token}`, "Content-Type": "application/json" };

    const searchUrl = `${cfg.magento_url}/V1/orders?searchCriteria[filterGroups][0][filters][0][field]=increment_id&searchCriteria[filterGroups][0][filters][0][value]=${encodeURIComponent(incrementId)}`;
    const oResp = await fetch(searchUrl, { headers });
    if (!oResp.ok) throw new Error(`Magento orders ${oResp.status}: ${await oResp.text()}`);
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

    let comments: any[] = [];
    try {
      const cResp = await fetch(`${cfg.magento_url}/V1/orders/${order.entity_id}/comments`, { headers });
      if (cResp.ok) {
        const cData = await cResp.json();
        comments = (cData.items || []).map((c: any) => ({
          entity_id: c.entity_id,
          comment: c.comment,
          status: c.status,
          created_at: c.created_at,
          is_visible_on_front: c.is_visible_on_front,
        }));
      }
    } catch (_) { /* ignore */ }

    const allComments = [
      ...statusHistories.map((s: any) => ({ entity_id: s.entity_id, comment: s.comment, status: s.status, created_at: s.created_at, is_visible_on_front: s.is_visible_on_front })),
      ...comments,
    ].filter((c) => c.comment || c.entity_id);

    const orderComment = pickOrderComment(order, allComments);
    const customerNote = orderComment;

    try {
      await supabase.from("magento_orders").update({
        customer_note: customerNote,
        subtotal: totals.subtotal,
        tax_amount: totals.tax_amount,
        shipping_amount: totals.shipping_amount,
      }).eq("increment_id", incrementId);
    } catch (_) { /* ignore */ }

    return new Response(JSON.stringify({
      customer_note: customerNote,
      orderComment,
      comments: allComments,
      totals,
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
});