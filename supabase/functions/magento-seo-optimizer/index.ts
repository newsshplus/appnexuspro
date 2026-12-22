import { ALLOWED_ORIGIN } from "../_shared/cors.ts";
import { withAuth } from "../_shared/guard.ts";
/* global Deno */
import { createClient } from "https://esm.sh/@supabase/supabase-js@2.45.0";
import { applyEnvSecrets } from "../_shared/secrets.ts";
import { storeTerms, suggestSeo, textOf } from "../_shared/seo-run.ts";
import { SEO_FIELDS, plain, type SeoText } from "../_shared/seo.ts";

const corsHeaders = {
  "Access-Control-Allow-Origin": ALLOWED_ORIGIN,
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
};

// Chunk array helper
const chunkArray = (arr: any[], size: number) => 
  Array.from({ length: Math.ceil(arr.length / size) }, (v, i) => arr.slice(i * size, i * size + size));

Deno.serve(withAuth("user", async (req: Request) => {
  if (req.method === "OPTIONS") {
    return new Response(null, { headers: corsHeaders });
  }

  try {
    const body = await req.json();
    const { action } = body;

    const supabaseUrl = Deno.env.get("SUPABASE_URL") ?? "";
    const supabaseKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? "";
    const supabase = createClient(supabaseUrl, supabaseKey);

    const { data: settings } = await supabase.from("system_settings").select("key,value");
    const cfg: Record<string, any> = {};
    (settings || []).forEach((r: any) => { cfg[r.key] = r.value; });
    applyEnvSecrets(cfg);
    let magentoUrl = String(cfg.magento_url || "").trim();
    const magentoToken = cfg.magento_access_token, adminUser = cfg.magento_username, adminPass = cfg.magento_password;

    // Normaliza: remove barras finais e um "/rest" já incluído (o código adiciona /rest/V1).
    magentoUrl = magentoUrl.replace(/\/+$/, "").replace(/\/rest$/, "");

    if (!magentoUrl || (!magentoToken && !(adminUser && adminPass))) {
      throw new Error("Credenciais do Magento não estão configuradas (URL e token ou usuário/senha admin).");
    }

    const mHeaders: Record<string, string> = { "Content-Type": "application/json" };
    if (magentoToken) mHeaders["Authorization"] = `Bearer ${magentoToken}`;
    let adminTried = false;
    const switchToAdmin = async () => {
      if (adminTried || !adminUser || !adminPass) return false;
      adminTried = true;
      const r = await fetch(`${magentoUrl}/rest/V1/integration/admin/token`, {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ username: adminUser, password: adminPass }),
      });
      if (!r.ok) return false;
      mHeaders["Authorization"] = `Bearer ${await r.json()}`;
      return true;
    };
    if (!magentoToken) await switchToAdmin();
    // fetch com fallback automático para token de admin em 401/403
    const mFetch = async (u: string, init: RequestInit = {}) => {
      let r = await fetch(u, { ...init, headers: mHeaders });
      if ((r.status === 401 || r.status === 403) && await switchToAdmin()) r = await fetch(u, { ...init, headers: mHeaders });
      return r;
    };

    // ACTION 1: LIST STORE VIEWS
    if (action === "list-store-views") {
      const configuredCode = String(cfg.magento_store_view_code || "").trim();
      const fallback = [{ id: 0, code: configuredCode || "all", name: configuredCode ? `Store View: ${configuredCode}` : "Todas as lojas (all)", is_active: true, store_group_id: 0, website_id: 0 }];

      try {
        const res = await mFetch(`${magentoUrl}/rest/V1/store/storeViews`);
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        const data = await res.json();
        const views = Array.isArray(data) && data.length > 0 ? data : fallback;
        return new Response(JSON.stringify(views), { headers: { ...corsHeaders, "Content-Type": "application/json" } });
      } catch (e) {
        console.error("storeViews indisponivel, usando fallback:", e);
        return new Response(JSON.stringify(fallback), { headers: { ...corsHeaders, "Content-Type": "application/json" } });
      }
    }

    const json = (o: unknown) => new Response(JSON.stringify(o), { headers: { ...corsHeaders, "Content-Type": "application/json" } });
    const readProduct = async (sku: string, scope = "") => {
      const res = await mFetch(`${magentoUrl}/rest/${scope ? `${encodeURIComponent(scope)}/` : ""}V1/products/${encodeURIComponent(sku)}`);
      if (res.ok) return await res.json();
      throw new Error(res.status === 404 ? "Produto não encontrado no Magento." : res.status === 401 || res.status === 403 ? "Sem permissão no Magento para ler produtos." : `O Magento respondeu HTTP ${res.status}.`);
    };

    // Sugestão de um produto por vez: a tela mostra cada um assim que fica pronto.
    if (action === "suggest") {
      const sku = String(body.sku || "").trim(); if (!sku) throw new Error("Informe o SKU.");
      const view = String(body.storeViewCode || "").trim(), p = await readProduct(sku, view === "all" ? "" : view);
      return json({ success: true, product: await suggestSeo(supabase, p, await storeTerms(supabase, p.name || "")), mediaBase: `${magentoUrl}/media/` });
    }

    // Grava os campos aprovados, lê de volta no site e diz o que ficou.
    if (action === "update-product-seo") {
      const sku = String(body.productId || "").trim(), view = String(body.storeViewCode || "").trim();
      if (!sku || !view) throw new Error("Faltam o produto ou a visão de loja.");
      const fields = SEO_FIELDS.filter((f) => typeof body[f] === "string"), next = body as SeoText;
      if (!fields.length && !body.weight && !body.dimensions) throw new Error("Nenhum campo aprovado para gravar.");
      if (fields.includes("name") && !next.name.trim()) throw new Error("O título não pode ficar vazio.");
      const scope = view === "all" ? "" : view, before = textOf(await readProduct(sku, scope));
      const num = (v: unknown) => { const n = Number(String(v ?? "").replace(",", ".")); return n > 0 ? n : null; }, dim = (k: string) => num(String(body.dimensions || "").match(new RegExp(`${k}:\\s*([\\d.,]+)`, "i"))?.[1]);
      const size = [["ts_dimensions_length", dim("Comp")], ["ts_dimensions_width", dim("Larg")], ["ts_dimensions_height", dim("Alt")]].filter(([, v]) => v).map(([k, v]) => ({ attribute_code: String(k), value: String(v) })), weight = num(body.weight);
      const put = async (where: string, list: typeof fields, extra = false) => {
        const custom_attributes = [...list.filter((f) => f !== "name").map((f) => ({ attribute_code: f as string, value: next[f] })), ...(extra ? size : [])];
        const res = await mFetch(`${magentoUrl}/rest/${where ? `${encodeURIComponent(where)}/` : ""}V1/products/${encodeURIComponent(sku)}`, { method: "PUT", body: JSON.stringify({ product: { sku, ...(list.includes("name") ? { name: next.name.trim() } : {}), ...(extra && weight ? { weight } : {}), ...(custom_attributes.length ? { custom_attributes } : {}) } }) });
        if (!res.ok) throw new Error(`O Magento não aceitou a alteração (HTTP ${res.status}): ${(await res.text()).slice(0, 200)}`);
      };
      const norm = (v: string) => plain(v).replace(/\s+/g, " "), pending = async () => { const now = textOf(await readProduct(sku, scope)); return fields.filter((f) => norm(now[f]) !== norm(next[f])); };
      await put(view, fields, true);
      let left = await pending();
      // A loja pode ter um texto próprio por cima do geral: nesse caso o site continuaria mostrando o antigo.
      if (left.length && view === "all") { await put("", left).catch((e) => console.error("[seo] visão padrão:", e)); left = await pending(); }
      let history = false;
      try {
        const token = (req.headers.get("Authorization") || "").replace(/^Bearer\s+/i, ""), { data: u } = await supabase.auth.getUser(token);
        if (u?.user) { const { error } = await supabase.from("activity_logs").insert({ user_id: u.user.id, action: "seo_produto", page: "/catalogo", details: { sku, view, before: Object.fromEntries(fields.map((f) => [f, before[f]])) } }); history = !error; }
      } catch (e) { console.error("[seo] histórico:", e); }
      return json({ success: true, before, saved: fields.filter((f) => !left.includes(f)), pending: left, history });
    }

    // Formato antigo, usado pela tela até o front novo ser publicado.
    if (action === "random-audit" || action === "sku-audit") {
      const failures: string[] = []; let items: any[] = [];
      if (action === "random-audit") {
        const res = await mFetch(`${magentoUrl}/rest/V1/products?searchCriteria[pageSize]=10&searchCriteria[currentPage]=${Math.floor(Math.random() * 40) + 1}`);
        if (res.ok) items = (await res.json()).items || [];
      } else items = (await Promise.all((body.skus || []).slice(0, 10).map((s: string) => readProduct(String(s).trim()).catch((e) => { failures.push(`${s}: ${e.message}`); return null; })))).filter(Boolean);
      const products: any[] = [];
      for (const chunk of chunkArray(items, 5)) products.push(...(await Promise.all(chunk.map(async (p: any) => {
        try {
          const r = await suggestSeo(supabase, p), z = r.size;
          return { sku: p.sku, original: { ...r.original, weight: z.weight, dimensions: `Comp: ${z.l || "-"}, Larg: ${z.w || "-"}, Alt: ${z.h || "-"}` }, suggested: { ...Object.fromEntries(SEO_FIELDS.map((f) => [`suggested_${f}`, r.generated[f] || r.original[f]])), seo_score: Math.round(SEO_FIELDS.reduce((a, f) => a + r.scores[f].before, 0) / SEO_FIELDS.length), seo_diagnosis: r.diagnosis } };
        } catch (e: any) { failures.push(`${p.sku}: ${e.message}`); return null; }
      }))).filter(Boolean));
      return json({ products, failures });
    }

    throw new Error("Action desconhecida: " + action);

  } catch (error: any) {
    return new Response(JSON.stringify({ error: error.message, products: [] }), { status: 200, headers: { ...corsHeaders, "Content-Type": "application/json" } });
  }
}));
