import { applyEnvSecrets } from "../_shared/secrets.ts";
import { ALLOWED_ORIGIN } from "../_shared/cors.ts";
import { withAuth } from "../_shared/guard.ts";
import { withResponseCache } from "../_shared/response-cache.ts";
import { serve } from "https://deno.land/std@0.168.0/http/server.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

const corsHeaders = {
  "Access-Control-Allow-Origin": ALLOWED_ORIGIN,
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type, x-supabase-client-platform, x-supabase-client-platform-version, x-supabase-client-runtime, x-supabase-client-runtime-version",
};

serve(withAuth("user", withResponseCache("magento_products", 60000, async (req) => {
  if (req.method === "OPTIONS") {
    return new Response(null, { headers: corsHeaders });
  }

  // O gateway corta a chamada em 60 s: a leitura de estoque para antes disso e o que faltar usa o último valor salvo.
  const DEADLINE = Date.now() + 40000;

  try {
    const url = new URL(req.url);
    let requestBody: Record<string, unknown> = {};

    if (req.method !== "GET" && req.method !== "HEAD") {
      const rawBody = await req.text();
      if (rawBody) {
        try {
          requestBody = JSON.parse(rawBody);
        } catch {
          throw new Error("Parâmetros inválidos para atualização do catálogo.");
        }
      }
    }

    const parsedPage = Number(url.searchParams.get("page") ?? requestBody.page ?? 1);
    const parsedPageSize = Number(url.searchParams.get("pageSize") ?? requestBody.pageSize ?? 1000);
    const fetchAll = url.searchParams.get("fetchAll") === "true" || requestBody.fetchAll === true;
    // Sincronização em lotes: uma página do catálogo por chamada, com resposta enxuta (sem a lista de produtos).
    const syncPage = requestBody.syncPage === true;
    const searchTerm = (url.searchParams.get("search_term") ?? (requestBody.search_term as string) ?? "").trim();
    const requestedSkus = Array.from(new Set(
      (Array.isArray(requestBody.sku_list) ? requestBody.sku_list : [])
        .map((value: unknown) => String(value ?? "").trim())
        .filter((value: string) => value.length > 0)
    )).slice(0, 50);
    
    const currentPage = Number.isFinite(parsedPage) && parsedPage > 0 ? Math.floor(parsedPage) : 1;
    // O piso era 100, mas a busca do PDV pede 20 e acabava recebendo 100
    // produtos no autocompletar.
    const pageSize = Number.isFinite(parsedPageSize) && parsedPageSize > 0
      ? Math.min(1000, Math.max(1, Math.floor(parsedPageSize)))
      : 1000;

    const supabaseUrl = Deno.env.get("SUPABASE_URL")!;
    const serviceRoleKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;

    if (!supabaseUrl || !serviceRoleKey) {
      console.error("Missing SUPABASE_URL or SUPABASE_SERVICE_ROLE_KEY");
      return new Response(
        JSON.stringify({ error: "Erro de configuração do servidor." }),
        { status: 500, headers: { ...corsHeaders, "Content-Type": "application/json" } }
      );
    }

    const supabase = createClient(supabaseUrl, serviceRoleKey);

    const { data: settings, error: settingsError } = await supabase
      .from("system_settings")
      .select("key, value")
      .in("key", [
        "magento_url",
        "magento_consumer_key",
        "magento_consumer_secret",
        "magento_username",
        "magento_password",
        "magento_access_token",
      ]);

    if (settingsError) {
      console.error("Error reading settings:", settingsError.message);
      throw new Error("Erro ao ler configurações: " + settingsError.message);
    }

    const cfg: Record<string, string> = {};
    settings?.forEach((s: any) => { cfg[s.key] = s.value; });
    applyEnvSecrets(cfg);

    const normalizeMagentoUrl = (raw?: string) => {
      if (!raw) return "";
      let base = raw.trim().replace(/\/+$/, "");
      if (!/\/rest$/i.test(base)) base = `${base}/rest`;
      return base;
    };
    const magentoUrl = normalizeMagentoUrl(cfg.magento_url);
    const consumerKey = cfg.magento_consumer_key;
    const consumerSecret = cfg.magento_consumer_secret;
    const adminUser = cfg.magento_username;
    const adminPass = cfg.magento_password;

    if (!magentoUrl || (!adminUser && !adminPass && !cfg.magento_access_token)) {
      return new Response(
        JSON.stringify({ success: true, skipped: true, message: "Integração Magento não configurada. Acesse o Admin > E-commerce para configurar." }),
        { headers: { ...corsHeaders, "Content-Type": "application/json" } }
      );
    }

    // 1. Get admin token
    console.log("Fetching Magento admin token...");
    let token = "";
    
    // Check if we have an integration token in settings
    const { data: tokenSettings } = await supabase
      .from("system_settings")
      .select("value")
      .eq("key", "magento_access_token")
      .maybeSingle();

    const fetchAdminToken = async () => {
      // Normalizing URL for auth too
      const authUrl = `${magentoUrl.replace(/\/rest$/, "")}/rest/V1/integration/admin/token`;
      console.log(`Authenticating at: ${authUrl}`);
      const tokenResp = await fetch(authUrl, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ username: adminUser, password: adminPass }),
      });
      if (!tokenResp.ok) {
        const err = await tokenResp.text();
        console.error("Magento auth failed:", err);
        throw new Error(`Falha na autenticação Magento: ${err.slice(0, 200)}`);
      }
      return await tokenResp.json();
    };

    if (tokenSettings?.value) {
      token = tokenSettings.value;
      console.log("Using stored Magento integration token.");
    } else {
      token = await fetchAdminToken();
    }
    const headers = { Authorization: `Bearer ${token}` };
    console.log("Magento token obtained successfully");


    // 2. Fetch a single page of simple products; frontend aggregates pages.
    const buildProductsParams = (page: number) => {
      const p = new URLSearchParams({
        "searchCriteria[pageSize]": String(pageSize),
        "searchCriteria[currentPage]": String(page),
        "searchCriteria[filterGroups][0][filters][0][field]": "type_id",
        "searchCriteria[filterGroups][0][filters][0][value]": "simple",
        "searchCriteria[filterGroups][0][filters][0][conditionType]": "eq",
        "fields": "items[id,sku,name,price,status,type_id,visibility,created_at,updated_at,custom_attributes,extension_attributes,media_gallery_entries],search_criteria,total_count",
      });
      if (requestedSkus.length) {
        // Consulta em lote por SKU exacto para a área Compras China.
        requestedSkus.forEach((sku, index) => {
          p.set(`searchCriteria[filterGroups][1][filters][${index}][field]`, "sku");
          p.set(`searchCriteria[filterGroups][1][filters][${index}][value]`, sku);
          p.set(`searchCriteria[filterGroups][1][filters][${index}][conditionType]`, "eq");
        });
      } else if (searchTerm) {
        // Filtro 0: SKU exato OU nome OU SKU parcial (mesmo grupo = OR).
        // O SKU exato vem primeiro para o autocompletar do PDV achar o item
        // certo quando o vendedor digita o código completo.
        p.set("searchCriteria[filterGroups][1][filters][0][field]", "sku");
        p.set("searchCriteria[filterGroups][1][filters][0][value]", searchTerm);
        p.set("searchCriteria[filterGroups][1][filters][0][conditionType]", "eq");
        p.set("searchCriteria[filterGroups][1][filters][1][field]", "sku");
        p.set("searchCriteria[filterGroups][1][filters][1][value]", `%${searchTerm}%`);
        p.set("searchCriteria[filterGroups][1][filters][1][conditionType]", "like");
        p.set("searchCriteria[filterGroups][1][filters][2][field]", "name");
        p.set("searchCriteria[filterGroups][1][filters][2][value]", `%${searchTerm}%`);
        p.set("searchCriteria[filterGroups][1][filters][2][conditionType]", "like");
      }
      return p;
    };

    const fetchProductsPage = async (page: number) => {
      const params = buildProductsParams(page);
      console.log(`Fetching products page ${page}/${pageSize}...`);
      let resp = await fetch(`${magentoUrl}/V1/products?${params}`, { headers });

      // Integration token may lack Magento_Catalog::products ACL -> retry with admin token
      if ((resp.status === 401 || resp.status === 403) && adminUser && adminPass) {
        const errText = await resp.text();
        console.warn(`Token sem permissão (${resp.status}): ${errText.slice(0, 120)}. Tentando token de admin...`);
        try {
          const adminToken = await fetchAdminToken();
          headers.Authorization = `Bearer ${adminToken}`;
          resp = await fetch(`${magentoUrl}/V1/products?${params}`, { headers });
        } catch (e) {
          throw new Error(`Erro ao buscar produtos (página ${page}): ${errText.slice(0, 300)}`);
        }
      }

      if (!resp.ok) {
        const err = await resp.text();
        throw new Error(`Erro ao buscar produtos (página ${page}): ${err.slice(0, 300)}`);
      }

      const data = await resp.json();
      const pageItems = Array.isArray(data?.items) ? data.items : [];
      return {
        items: pageItems,
        totalCount: Number(data?.total_count ?? pageItems.length ?? 0),
      };
    };

    const allProducts: any[] = [];
    let totalCount = 0;
    let totalPages = 1;

    if (fetchAll) {
      console.log("Fetching all products in batches...");
      // A 1ª página diz o total (e resolve o token); as demais vão de 3 em 3.
      const first = await fetchProductsPage(1);
      allProducts.push(...first.items);
      totalCount = first.totalCount;
      totalPages = Math.max(1, Math.ceil(totalCount / pageSize));
      const lastPage = Math.min(totalPages, 50); // até 50 mil produtos
      for (let page = 2; page <= lastPage; page += 3) {
        const group = [page, page + 1, page + 2].filter((n) => n <= lastPage);
        for (const r of await Promise.all(group.map(fetchProductsPage))) allProducts.push(...r.items);
      }
    } else {
      const productPage = await fetchProductsPage(currentPage);
      allProducts.push(...productPage.items);
      totalCount = productPage.totalCount;
      totalPages = Math.max(1, Math.ceil(totalCount / pageSize));
    }
    
    console.log(`Total products to process: ${allProducts.length} (total in Magento: ${totalCount})`);

    // 2b. Build stock map
    const stockMap: Record<string, number> = {};
    const stockStatusMap: Record<string, boolean> = {}; // true = in stock

    const extractStockFromProduct = (p: any): { qty: number; isInStock: boolean } => {
      const stockItem = p.extension_attributes?.stock_item;
      const extQty = parseFloat(stockItem?.qty);
      const isInStock = stockItem?.is_in_stock === true || stockItem?.is_in_stock === 1;

      if (!Number.isNaN(extQty)) return { qty: extQty, isInStock };

      const attrs = Array.isArray(p.custom_attributes) ? p.custom_attributes : [];
      const qtyAttr = attrs.find((a: any) => a.attribute_code === "quantity_and_stock_status")?.value;

      if (qtyAttr && typeof qtyAttr === "object") {
        const q = parseFloat(qtyAttr.qty);
        if (!Number.isNaN(q)) return { qty: q, isInStock: !!qtyAttr.is_in_stock };
      }

      if (typeof qtyAttr === "string") {
        try {
          const parsed = JSON.parse(qtyAttr);
          const q = parseFloat(parsed?.qty);
          if (!Number.isNaN(q)) return { qty: q, isInStock: !!parsed?.is_in_stock };
        } catch {
          // ignore
        }
      }

      return { qty: 0, isInStock: false };
    };

    // 2b'. ESTOQUE (leitura definitiva). O estoque embutido no produto vem vazio neste catálogo (MSI) e a API
    // de busca limita o lote a ~100 itens. Estratégia, nesta ordem, só para o que ainda não tem qty:
    //   1) /V1/stockItems/lowStock paginado (1000 por página, product_id -> sku): cobre o catálogo todo em poucas chamadas;
    //   2) /V1/stockItems/{sku} em LOTES com concorrência fixa e orçamento de tempo (sem teto de 100 candidatos);
    //      o que não couber no orçamento fica "não resolvido" e é priorizado (mais antigo primeiro) na próxima execução.
    // Regra de ouro: leitura que FALHOU nunca vira 0 em magento_inventory — o último valor conhecido é preservado.
    // Consultas pontuais por SKU (ex.: carregar imagens em Compras China)
    // não devem disparar a sincronização completa de stock nem gravar leituras.
    const isInteractiveSearch = (Boolean(searchTerm) || requestedSkus.length > 0) && !fetchAll;
    const resolved = new Map<string, { qty: number; isInStock: boolean; source: "produto" | "massa" | "sku" }>();

    for (const p of allProducts) {
      const embedded = extractStockFromProduct(p);
      const stockItem = p.extension_attributes?.stock_item;
      const hasEmbedded = stockItem?.qty != null || embedded.qty > 0.001;
      if (hasEmbedded) resolved.set(p.sku, { qty: embedded.qty, isInStock: embedded.isInStock, source: "produto" });
    }

    // No modo em lotes a página é pequena: ler SKU a SKU é mais rápido que varrer o estoque da loja inteira a cada página.
    if (!isInteractiveSearch && !syncPage) {
      const idToSku = new Map<string, string>();
      for (const p of allProducts) if (p.id != null) idToSku.set(String(p.id), p.sku);
      const PAGE = 1000;
      let bulkApplied = 0;
      try {
        for (let page = 1; page <= 60 && Date.now() < DEADLINE; page++) {
          const resp = await fetch(
            `${magentoUrl}/V1/stockItems/lowStock?scopeId=0&qty=1000000000&pageSize=${PAGE}&currentPage=${page}`,
            { headers, signal: AbortSignal.timeout(Math.max(1000, DEADLINE - Date.now())) },
          );
          if (!resp.ok) { console.warn(`Estoque em massa indisponível (HTTP ${resp.status}) na página ${page}.`); break; }
          const data = await resp.json();
          const items: any[] = Array.isArray(data?.items) ? data.items : [];
          for (const it of items) {
            const sku = idToSku.get(String(it.product_id));
            const q = parseFloat(it.qty);
            if (!sku || Number.isNaN(q) || resolved.has(sku)) continue;
            resolved.set(sku, { qty: q, isInStock: it.is_in_stock === true || it.is_in_stock === 1, source: "massa" });
            bulkApplied++;
          }
          if (items.length < PAGE) break;
        }
      } catch (e) {
        console.warn("Estoque em massa falhou:", e instanceof Error ? e.message : e);
      }
      console.log(`Estoque em massa aplicado a ${bulkApplied} de ${allProducts.length} produtos.`);
    }

    const fetchStockBySku = async (sku: string, timeoutMs: number) => {
      const controller = new AbortController();
      const abortTimeoutId = setTimeout(() => controller.abort(), timeoutMs);
      try {
        const r = await fetch(`${magentoUrl}/V1/stockItems/${encodeURIComponent(sku)}`, { headers, signal: controller.signal });
        if (!r.ok) { await r.text().catch(() => ""); return { ok: false as const, reason: `http_${r.status}` }; }
        const d = await r.json();
        const qty = parseFloat(d?.qty);
        if (Number.isNaN(qty)) return { ok: false as const, reason: "invalid_qty" };
        return { ok: true as const, qty, isInStock: d?.is_in_stock !== undefined ? !!d.is_in_stock : qty > 0 };
      } catch (err: any) {
        return { ok: false as const, reason: err?.name === "AbortError" ? "timeout" : "fetch_error" };
      } finally {
        clearTimeout(abortTimeoutId);
      }
    };

    // Lotes por SKU para o que a leitura em massa não cobriu.
    let pending = allProducts.filter((p: any) => !resolved.has(p.sku));
    const failureReasons: Record<string, number> = {};
    let skuResolved = 0;
    const lastKnown = new Map<string, { qty: number; isInStock: boolean }>();
    if (!isInteractiveSearch && pending.length > 0) {
      // Prioriza os SKUs com leitura mais antiga (ou nunca lida) para que execuções seguidas completem o catálogo.
      const ages = new Map<string, string>();
      for (let from = 0; from < 20000; from += 1000) {
        const { data: ageRows, error: ageErr } = await supabase.from("magento_inventory").select("sku, updated_at, qty, is_in_stock").order("sku").range(from, from + 999);
        if (ageErr || !ageRows || ageRows.length === 0) break;
        for (const r of ageRows as any[]) {
          ages.set(r.sku, r.updated_at);
          if (r.qty != null) lastKnown.set(r.sku, { qty: Number(r.qty), isInStock: r.is_in_stock ?? Number(r.qty) > 0 });
        }
        if (ageRows.length < 1000) break;
      }
      pending = pending.sort((x: any, y: any) => (ages.get(x.sku) ?? "").localeCompare(ages.get(y.sku) ?? ""));

      const BATCH = 200;
      const CONCURRENCY = 16;
      for (let i = 0; i < pending.length && Date.now() < DEADLINE; i += BATCH) {
        const batch = pending.slice(i, i + BATCH);
        let cursor = 0;
        const worker = async () => {
          while (cursor < batch.length && Date.now() < DEADLINE) {
            const product = batch[cursor++];
            const r = await fetchStockBySku(product.sku, 6000);
            if (r.ok) {
              resolved.set(product.sku, { qty: Math.round(r.qty * 100) / 100, isInStock: r.isInStock, source: "sku" });
              skuResolved++;
            } else {
              failureReasons[r.reason] = (failureReasons[r.reason] ?? 0) + 1;
            }
          }
        };
        await Promise.all(Array.from({ length: Math.min(CONCURRENCY, batch.length) }, worker));
      }
    }

    for (const p of allProducts) {
      const r = resolved.get(p.sku) ?? lastKnown.get(p.sku);
      stockMap[p.sku] = r?.qty ?? 0;
      stockStatusMap[p.sku] = r?.isInStock ?? false;
    }
    const unresolvedCount = allProducts.length - resolved.size;

    // Persistência: só SKUs com leitura confirmada, em lotes de 500 (nunca zera o que não foi lido).
    if (isInteractiveSearch) {
      console.log(`magento_inventory não gravado (busca pontual por "${searchTerm}").`);
    } else {
      const nowIso = new Date().toISOString();
      const rows = allProducts.filter((p: any) => resolved.has(p.sku)).map((p: any) => {
        const r = resolved.get(p.sku)!;
        return { sku: p.sku, qty: r.qty, product_name: p.name, is_in_stock: r.isInStock, updated_at: nowIso };
      });
      const CHUNK = 500;
      for (let i = 0; i < rows.length; i += CHUNK) {
        const { error: invError } = await supabase.from("magento_inventory").upsert(rows.slice(i, i + CHUNK), { onConflict: "sku" });
        if (invError) console.error(`Erro ao salvar estoque (lote ${i / CHUNK + 1}):`, invError.message);
      }
      console.log(`Inventory persisted: ${rows.length} SKUs lidos de ${allProducts.length} (não lidos preservados: ${unresolvedCount}).`);
    }

    console.log(`Stock resolved: produto=${[...resolved.values()].filter(v => v.source === "produto").length}, massa=${[...resolved.values()].filter(v => v.source === "massa").length}, sku=${skuResolved}, nao_lidos=${unresolvedCount}, falhas=${JSON.stringify(failureReasons)}, total=${allProducts.length}`);

    // 3. Analyze products
    const analyzed = allProducts.map((p: any) => {
      const price = parseFloat(p.price || 0);
      const priceAVista = Math.round(price * 0.9 * 100) / 100;
      const customAttrs = p.custom_attributes || [];
      const getAttr = (code: string) => customAttrs.find((a: any) => a.attribute_code === code)?.value;

      const specialPrice = getAttr("special_price") ? parseFloat(getAttr("special_price")) : null;
      const specialFromDate = getAttr("special_from_date") || null;
      const specialToDate = getAttr("special_to_date") || null;
      let specialActive = false;
      if (specialPrice) {
        const today = new Date().toISOString().split("T")[0];
        const fromOk = !specialFromDate || specialFromDate.slice(0, 10) <= today;
        const toOk = !specialToDate || specialToDate.slice(0, 10) >= today;
        specialActive = fromOk && toOk;
      }

      const hasPromotion = specialPrice !== null;
      const effectivePrice = specialActive && specialPrice ? specialPrice : price;
      const stockQty = stockMap[p.sku] ?? 0;
      const isInStock = stockStatusMap[p.sku] ?? false;
      const isDisabled = p.status === 2 || p.status === "2";
      const urlKey = getAttr("url_key") || "";
      // Alguns catálogos não definem image/small_image/thumbnail,
      // mas têm a fotografia guardada na galeria do produto.
      const imageAttr = [getAttr("image"), getAttr("small_image"), getAttr("thumbnail")]
        .map((value) => String(value ?? "").trim())
        .find((value) => value && !/^no_selection$/i.test(value) && !/^(null|undefined|false)$/i.test(value)) || "";
      const galleryEntry = Array.isArray(p.media_gallery_entries)
        ? p.media_gallery_entries.find((entry: any) =>
            entry && entry.disabled !== true && entry.disabled !== 1 &&
            String(entry.media_type || "image").toLowerCase() === "image" &&
            String(entry.file || "").trim() && !/^no_selection$/i.test(String(entry.file).trim()))
        : undefined;
      const imagePath = (imageAttr || String(galleryEntry?.file || "")).replace(/^\/+/, "");
      const magentoBase = magentoUrl.replace(/\/rest\/?$/i, "");
      const image_url = imagePath
        ? `${magentoBase}/media/catalog/product/${encodeURI(imagePath)}`
        : null;

      return {
        sku: p.sku || "SEM SKU",
        name: (p.name || "SEM NOME").trim(),
        price: Math.round(price * 100) / 100,
        price_a_vista: priceAVista,
        special_price: specialPrice ? Math.round(specialPrice * 100) / 100 : null,
        special_from_date: specialFromDate ? specialFromDate.slice(0, 10) : null,
        special_to_date: specialToDate ? specialToDate.slice(0, 10) : null,
        special_active: specialActive,
        has_promotion: hasPromotion,
        effective_price: Math.round(effectivePrice * 100) / 100,
        stock: Math.round(stockQty * 100) / 100,
        is_in_stock: isInStock,
        is_disabled: isDisabled,
        type: p.type_id || "N/A",
        visibility: p.visibility || 0,
        created_at: (p.created_at || "").slice(0, 10),
        updated_at: (p.updated_at || "").slice(0, 10),
        url: urlKey ? `${magentoBase.replace("/rest", "")}/${urlKey}.html` : null,
        status: p.status,
        image_url,
        zero_price: effectivePrice <= 0.01,
        no_stock: stockQty <= 0.001,
        problematic: (stockQty > 0 && isDisabled) || (effectivePrice <= 0.09 && isInStock && !isDisabled),
        blocked_stock: stockQty > 0 && (isDisabled || !isInStock),
      };
    });

    // Separate active vs blocked for summary
    const activeProducts = analyzed.filter((p: any) => !p.is_disabled);

    const summary = {
      total: activeProducts.length,
      zero_price: activeProducts.filter((p: any) => p.zero_price).length,
      no_stock: activeProducts.filter((p: any) => p.no_stock).length,
      problematic: activeProducts.filter((p: any) => p.problematic).length,
      with_promo: activeProducts.filter((p: any) => p.has_promotion).length,
      without_promo: activeProducts.filter((p: any) => !p.has_promotion).length,
      blocked_stock: analyzed.filter((p: any) => p.blocked_stock).length,
      fetched_at: new Date().toISOString(),
    };

    console.log("Summary:", JSON.stringify(summary));

    return new Response(
      JSON.stringify({
        // Host da loja (sem /rest): o frontend precisa para montar a URL da
        // imagem do produto, que vive em /media/catalog/product/.
        store_base_url: magentoUrl.replace(/\/rest\/?$/, "").replace(/\/$/, ""),
        summary,
        products: syncPage ? [] : analyzed,
        products_count: analyzed.length,
        stock_unread: isInteractiveSearch ? 0 : unresolvedCount,
        page: currentPage,
        page_size: pageSize,
        total_count: totalCount,
        total_pages: totalPages,
      }),
      { headers: { ...corsHeaders, "Content-Type": "application/json" } }
    );
  } catch (err: any) {
    console.error("Magento products error:", err.message || err);
    // Return 200 with error details so the frontend can display the real message
    // instead of a generic "Edge Function returned non-2xx" toast
    return new Response(
      JSON.stringify({ success: false, error: err.message, products: [], summary: null }),
      { status: 200, headers: { ...corsHeaders, "Content-Type": "application/json" } }
    );
  }
})));
