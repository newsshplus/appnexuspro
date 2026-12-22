import { applyEnvSecrets } from "../_shared/secrets.ts";
import { ALLOWED_ORIGIN } from "../_shared/cors.ts";
import { withAuth } from "../_shared/guard.ts";
// ============================================
// catalog-ai: PIM + SEO com IA
// Actions: list | generate | preview | bulk-update
// ============================================
import { createClient } from "https://esm.sh/@supabase/supabase-js@2.45.0";
import { storeTerms, suggestSeo } from "../_shared/seo-run.ts";

const corsHeaders = {
  "Access-Control-Allow-Origin": ALLOWED_ORIGIN,
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
};

async function getMagentoAuth(cfg: any) {
  const url = cfg.magento_url.trim().replace(/\/+$/, "") + "/rest";
  const headers: Record<string, string> = { "Content-Type": "application/json" };

  if (cfg.magento_access_token) {
    headers["Authorization"] = `Bearer ${cfg.magento_access_token}`;
    return { url, headers, mode: "integration_token" };
  }
  if (cfg.magento_consumer_key && cfg.magento_consumer_secret && cfg.magento_access_token_secret) {
    const credentials = `${cfg.magento_consumer_key}:${cfg.magento_consumer_secret}`;
    headers["Authorization"] = `Bearer ${btoa(credentials)}`;
    return { url, headers, mode: "oauth1" };
  }
  if (cfg.magento_username && cfg.magento_password) {
    const tokenResp = await fetch(`${url}/V1/integration/admin/token`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ username: cfg.magento_username, password: cfg.magento_password }),
    });
    if (!tokenResp.ok) throw new Error(`Falha na autenticação admin: ${await tokenResp.text()}`);
    const token = await tokenResp.json();
    headers["Authorization"] = `Bearer ${token}`;
    return { url, headers, mode: "admin_token" };
  }
  throw new Error("Nenhuma credencial Magento válida");
}

async function getAdminHeaders(cfg: any): Promise<Record<string, string> | null> {
  if (!cfg.magento_username || !cfg.magento_password) return null;
  const base = cfg.magento_url.trim().replace(/\/+$/, "") + "/rest";
  const resp = await fetch(`${base}/V1/integration/admin/token`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ username: cfg.magento_username, password: cfg.magento_password }),
  });
  if (!resp.ok) return null;
  const token = await resp.json();
  return { "Content-Type": "application/json", Authorization: `Bearer ${token}` };
}

// Faz a requisição e, em caso de 401/403, tenta novamente com token de admin
function makeFetcher(cfg: any, headers: Record<string, string>) {
  let adminHeaders: Record<string, string> | null = null;
  let adminTried = false;
  return async function magentoFetch(input: string, init: RequestInit = {}): Promise<Response> {
    let resp = await fetch(input, { ...init, headers: adminHeaders || headers });
    if ((resp.status === 401 || resp.status === 403) && !adminHeaders) {
      if (!adminTried) {
        adminTried = true;
        adminHeaders = await getAdminHeaders(cfg);
      }
      if (adminHeaders) {
        resp = await fetch(input, { ...init, headers: adminHeaders });
      }
    }
    return resp;
  };
}

Deno.serve(withAuth("user", async (req: Request) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });

  try {
    const body = await req.json().catch(() => ({}));
    const qs = new URL(req.url).searchParams;
    const action = body.action ?? qs.get("action");
    const pageSize = Number(body.pageSize ?? qs.get("pageSize") ?? 20);
    const currentPage = Number(body.currentPage ?? qs.get("currentPage") ?? 1);
    const sku = body.sku ?? qs.get("sku") ?? undefined;
    const products = body.products;

    const supabase = createClient(
      Deno.env.get("SUPABASE_URL")!,
      Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!,
    );

    const { data: settings } = await supabase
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

    const { url, headers } = await getMagentoAuth(cfg);
    const magentoFetch = makeFetcher(cfg, headers);

    const json = (o: unknown) => new Response(JSON.stringify(o), { headers: { ...corsHeaders, "Content-Type": "application/json" } });
    const storeBase = cfg.magento_url.trim().replace(/\/+$/, "").replace(/\/rest$/, "");

    // ─── CATEGORIES ───
    if (action === "categories") {
      const resp = await magentoFetch(`${url}/V1/categories/list?searchCriteria[pageSize]=1000`);
      if (!resp.ok) return json({ success: false, error: `Magento categories ${resp.status}`, categories: [] });
      const data = await resp.json();
      const categories = (data.items || [])
        .filter((c: any) => c.level >= 2 && c.is_active !== false)
        .map((c: any) => ({ id: c.id, name: c.name, level: c.level, parent_id: c.parent_id }))
        .sort((a: any, b: any) => a.name.localeCompare(b.name));
      return json({ success: true, categories });
    }

    // ─── LIST ───
    if (action === "list") {
      const sort = String(body.sort ?? qs.get("sort") ?? "default");
      const categoryId = body.categoryId ?? qs.get("categoryId");
      const status = String(body.status ?? "all");
      const term = String(body.search ?? "").trim();

      // Ordenações baseadas em dados internos (estoque/vendas): resolve SKUs primeiro.
      let skuOrder: string[] | null = null;
      const metrics: Record<string, { stock?: number; sold?: number }> = {};
      if (sort === "stock_desc" || sort === "stock_asc") {
        const { data: inv } = await supabase.from("magento_inventory").select("sku, qty")
          .order("qty", { ascending: sort === "stock_asc" }).range((currentPage - 1) * pageSize, currentPage * pageSize - 1);
        skuOrder = (inv || []).map((r: any) => { metrics[r.sku] = { stock: Number(r.qty) }; return r.sku; });
      } else if (Array.isArray(body.skus)) {
        // Página já ordenada pela tela (mais vendidos, menos vendidos, pararam de vender).
        skuOrder = body.skus.slice(0, 50).map((x: unknown) => String(x));
      } else if (sort === "sales_desc") {
        const agg: Record<string, number> = {};
        for (let from = 0; from < 50000; from += 1000) {
          const { data: rows } = await supabase.rpc("fn_demanda_sku", { p_from: "2000-01-01" }).order("quantidade", { ascending: false }).order("sku").range(from, from + 999);
          if (!rows?.length) break;
          for (const r of rows as any[]) if (r.sku) agg[r.sku] = (agg[r.sku] || 0) + Number(r.quantidade || 1);
          if (rows.length < 1000) break;
        }
        const ranked = Object.entries(agg).sort((a, b) => b[1] - a[1]);
        skuOrder = ranked.slice((currentPage - 1) * pageSize, currentPage * pageSize).map(([s, q]) => { metrics[s] = { sold: q }; return s; });
        (metrics as any).__total = ranked.length;
      }

      const p = new URLSearchParams();
      let g = 0;
      if (skuOrder) {
        if (!skuOrder.length) return json({ success: true, items: [], total: 0 });
        p.set(`searchCriteria[filterGroups][${g}][filters][0][field]`, "sku");
        p.set(`searchCriteria[filterGroups][${g}][filters][0][value]`, skuOrder.join(","));
        p.set(`searchCriteria[filterGroups][${g}][filters][0][conditionType]`, "in");
        g++;
        p.set("searchCriteria[pageSize]", String(pageSize));
        p.set("searchCriteria[currentPage]", "1");
      } else {
        p.set("searchCriteria[pageSize]", String(pageSize));
        p.set("searchCriteria[currentPage]", String(currentPage));
      }
      if (categoryId) {
        p.set(`searchCriteria[filterGroups][${g}][filters][0][field]`, "category_id");
        p.set(`searchCriteria[filterGroups][${g}][filters][0][value]`, String(categoryId));
        p.set(`searchCriteria[filterGroups][${g}][filters][0][conditionType]`, "eq");
        g++;
      }
      if (status === "enabled" || status === "disabled") {
        p.set(`searchCriteria[filterGroups][${g}][filters][0][field]`, "status");
        p.set(`searchCriteria[filterGroups][${g}][filters][0][value]`, status === "enabled" ? "1" : "2");
        g++;
      }
      if (term) {
        p.set(`searchCriteria[filterGroups][${g}][filters][0][field]`, "sku");
        p.set(`searchCriteria[filterGroups][${g}][filters][0][value]`, `%${term}%`);
        p.set(`searchCriteria[filterGroups][${g}][filters][0][conditionType]`, "like");
        p.set(`searchCriteria[filterGroups][${g}][filters][1][field]`, "name");
        p.set(`searchCriteria[filterGroups][${g}][filters][1][value]`, `%${term}%`);
        p.set(`searchCriteria[filterGroups][${g}][filters][1][conditionType]`, "like");
        g++;
      }
      const sortMap: Record<string, [string, string]> = {
        price_desc: ["price", "DESC"], price_asc: ["price", "ASC"], newest: ["created_at", "DESC"],
        updated: ["updated_at", "DESC"], name: ["name", "ASC"],
      };
      if (sortMap[sort]) {
        p.set("searchCriteria[sortOrders][0][field]", sortMap[sort][0]);
        p.set("searchCriteria[sortOrders][0][direction]", sortMap[sort][1]);
      }

      const resp = await magentoFetch(`${url}/V1/products?${p}`);
      if (!resp.ok) throw new Error(`Magento products ${resp.status}: ${await resp.text()}`);
      const data = await resp.json();

      let items = (data.items || []).map((pr: any) => {
        const ca: Record<string, any> = {};
        (pr.custom_attributes || []).forEach((a: any) => { ca[a.attribute_code] = a.value; });
        const file = pr.media_gallery_entries?.[0]?.file || (ca.image && ca.image !== "no_selection" ? ca.image : null) || ca.small_image || ca.thumbnail;
        const img = file && file !== "no_selection" ? `${storeBase}/media/catalog/product${String(file).startsWith("/") ? "" : "/"}${file}` : null;
        const stockQty = pr.extension_attributes?.stock_item?.qty;
        return {
          sku: pr.sku,
          name: pr.name,
          price: pr.price,
          special_price: ca.special_price ? Number(ca.special_price) : null,
          status: pr.status === 1 ? "Enabled" : "Disabled",
          image: img,
          url: ca.url_key ? `${storeBase}/${ca.url_key}.html` : null,
          url_key: ca.url_key || "",
          meta_title: ca.meta_title || "",
          meta_description: ca.meta_description || "",
          description: ca.description || "",
          short_description: ca.short_description || "",
          category_ids: ca.category_ids || pr.extension_attributes?.category_links?.map((c: any) => c.category_id) || [],
          stock: metrics[pr.sku]?.stock ?? (stockQty != null ? Number(stockQty) : null),
          sold: metrics[pr.sku]?.sold ?? null,
        };
      });
      if (skuOrder) {
        const pos = new Map(skuOrder.map((s, i) => [s, i]));
        items.sort((a: any, b: any) => (pos.get(a.sku) ?? 0) - (pos.get(b.sku) ?? 0));
      }
      if (sort === "no_seo") items = items.filter((i: any) => !i.meta_title || !i.meta_description);

      let total = data.total_count || items.length;
      if (sort === "sales_desc") total = (metrics as any).__total || items.length;
      if (sort === "stock_desc" || sort === "stock_asc") {
        const { count } = await supabase.from("magento_inventory").select("sku", { count: "exact", head: true });
        total = count || items.length;
      }
      return json({ success: true, items, total });
    }

    // ─── PREVIEW (gerar IA para 1 produto) ───
    if (action === "preview" && sku) {
      const resp = await magentoFetch(`${url}/V1/products/${encodeURIComponent(sku)}`);
      if (!resp.ok) {
        const detail = await resp.text().catch(() => "");
        if (resp.status === 401 || resp.status === 403) {
          throw new Error(
            "Sem permissão no Magento para ler produtos (Magento_Catalog::products). Configure usuário/senha de admin ou libere o recurso no token de integração.",
          );
        }
        throw new Error(`Magento product ${resp.status}: ${detail.substring(0, 200)}`);
      }
      const p = await resp.json();
      const r = await suggestSeo(supabase, p, await storeTerms(supabase, p.name || ""));
      // Campo que a IA não conseguiu melhorar fica com o texto atual.
      const generated = Object.fromEntries(Object.entries(r.generated).map(([k, v]) => [k, v || (r.original as any)[k]]));
      return json({ success: true, original: r.original, generated });
    }

    // ─── BULK UPDATE ───
    if (action === "bulk-update" && Array.isArray(products)) {
      const results: any[] = [];
      for (const item of products) {
        const { sku, generated } = item;
        if (!sku || !generated) {
          results.push({ sku, success: false, error: "Dados inválidos" });
          continue;
        }
        try {
          const payload = {
            product: {
              sku: sku,
              name: generated.name,
              custom_attributes: [
                { attribute_code: "description", value: generated.description },
                { attribute_code: "short_description", value: generated.short_description },
                { attribute_code: "meta_title", value: generated.meta_title },
                { attribute_code: "meta_description", value: generated.meta_description }
              ],
            },
          };
          const putResp = await magentoFetch(`${url}/V1/products/${encodeURIComponent(sku)}`, {
            method: "PUT",
            body: JSON.stringify(payload),
          });
          if (!putResp.ok) {
            results.push({ sku, success: false, error: `HTTP ${putResp.status}` });
          } else {
            results.push({ sku, success: true });
          }
        } catch (e: any) {
          results.push({ sku, success: false, error: e?.message });
        }
      }

      const ok = results.filter(r => r.success).length;
      return new Response(JSON.stringify({ success: true, total: products.length, ok, results }), {
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    throw new Error("Action não suportada");
  } catch (err: any) {
    console.error("[catalog-ai]", err);
    return new Response(JSON.stringify({ success: false, error: err?.message || String(err) }), {
      status: 500,
      headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  }
}));
