import { applyEnvSecrets } from "../_shared/secrets.ts";
import { ALLOWED_ORIGIN } from "../_shared/cors.ts";
import { withAuth } from "../_shared/guard.ts";
import { serve } from "https://deno.land/std@0.168.0/http/server.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

const corsHeaders = {
  "Access-Control-Allow-Origin": ALLOWED_ORIGIN,
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type, x-supabase-client-platform, x-supabase-client-platform-version, x-supabase-client-runtime, x-supabase-client-runtime-version",
};

serve(withAuth("user", async (req) => {
  if (req.method === "OPTIONS") {
    return new Response(null, { headers: corsHeaders });
  }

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
    const searchTerm = (url.searchParams.get("search_term") ?? (requestBody.search_term as string) ?? "").trim();
    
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
        "fields": "items[id,sku,name,price,status,type_id,visibility,created_at,updated_at,custom_attributes,extension_attributes],search_criteria,total_count",
      });
      if (searchTerm) {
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
      let page = 1;
      let hasMore = true;
      while (hasMore) {
        const pageData = await fetchProductsPage(page);
        allProducts.push(...pageData.items);
        totalCount = pageData.totalCount;
        totalPages = Math.max(1, Math.ceil(totalCount / pageSize));
        console.log(`Fetched page ${page}/${totalPages} (${allProducts.length}/${totalCount})`);
        
        if (page >= totalPages || page >= 50) { // Safety limit increased to 50k products
          hasMore = false;
        } else {
          page++;
        }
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

    // 2b'. Estoque em massa. O estoque embutido no produto vem vazio neste catálogo (source_items=0) e o
    // fallback por SKU é pulado acima de 100 itens, então tudo aparecia como "sem estoque".
    // /V1/stockItems/lowStock lista qty/is_in_stock de todos os itens (com o limite alto), poucas chamadas.
    const bulkStock = new Map<string, { qty: number; isInStock: boolean }>();
    const wantsBulk = !(Boolean(searchTerm) && !fetchAll);
    if (wantsBulk) {
      const idToSku = new Map<string, string>();
      for (const p of allProducts) if (p.id != null) idToSku.set(String(p.id), p.sku);
      try {
        for (let page = 1; page <= 40; page++) {
          const resp = await fetch(
            `${magentoUrl}/V1/stockItems/lowStock?scopeId=0&qty=1000000000&pageSize=1000&currentPage=${page}`,
            { headers },
          );
          if (!resp.ok) { console.warn(`Estoque em massa indisponível (HTTP ${resp.status}); mantendo estoque por produto.`); break; }
          const data = await resp.json();
          const items: any[] = Array.isArray(data?.items) ? data.items : [];
          for (const it of items) {
            const sku = idToSku.get(String(it.product_id));
            const q = parseFloat(it.qty);
            if (sku && !Number.isNaN(q)) bulkStock.set(sku, { qty: q, isInStock: it.is_in_stock === true || it.is_in_stock === 1 });
          }
          if (items.length < 1000) break;
        }
      } catch (e) {
        console.warn("Estoque em massa falhou:", e instanceof Error ? e.message : e);
      }
      console.log(`Estoque em massa aplicado a ${bulkStock.size} de ${allProducts.length} produtos.`);
    }

    const inventoryRows: any[] = [];
    const nowIso = new Date().toISOString();
    for (const p of allProducts) {
      let { qty, isInStock } = extractStockFromProduct(p);
      const bulk = bulkStock.get(p.sku);
      if (bulk && qty <= 0.001) { qty = bulk.qty; isInStock = bulk.isInStock; }
      stockMap[p.sku] = qty;
      stockStatusMap[p.sku] = isInStock;
      inventoryRows.push({
        sku: p.sku,
        qty,
        product_name: p.name,
        is_in_stock: isInStock,
        updated_at: nowIso,
      });
    }

    // A busca do PDV é interativa (dispara a cada tecla). Rodar o fallback
    // por SKU e gravar o estoque nela adiciona dezenas de chamadas, deixa a
    // resposta lenta e ainda estoura o tempo da edge function. Só sincroniza
    // catálogo completo.
    const skipStockFallback = Boolean(searchTerm) && !fetchAll;

    // Persistência em lotes (evita milhares de requests => WORKER_RESOURCE_LIMIT)
    if (skipStockFallback) {
      console.log(`magento_inventory não gravado (busca pontual por "${searchTerm}").`);
    } else {
      const CHUNK = 500;
      for (let i = 0; i < inventoryRows.length; i += CHUNK) {
        const chunk = inventoryRows.slice(i, i + CHUNK);
        const { error: invError } = await supabase
          .from("magento_inventory")
          .upsert(chunk, { onConflict: "sku" });
        if (invError) {
          console.error(`Erro ao salvar estoque (lote ${i / CHUNK + 1}):`, invError.message);
        }
      }
      console.log(`Inventory persisted: ${inventoryRows.length} SKUs em lotes de ${CHUNK}`);
    }

    const sourceItemsApplied = 0;
    console.log("MSI source-items ignorado neste catálogo; usando consulta direta por SKU.");

    // 2d. Per-SKU fallback for unresolved products
    const fallbackCandidates = allProducts.filter((p: any) => (stockMap[p.sku] ?? 0) <= 0.001);
    const stockFallbackStartedAt = Date.now();
    const maxFallbackMs = 100000;
    let fallbackUpdated = 0;
    let fallbackSkipped = 0;

    // 2d. Per-SKU fallback for unresolved products

    const fetchStockBySku = async (sku: string, timeoutMs: number) => {
      const encodedSku = encodeURIComponent(sku);
      const controller = new AbortController();
      const abortTimeoutId = setTimeout(() => controller.abort(), timeoutMs);

      try {
        const stockResp = await fetch(`${magentoUrl}/V1/stockItems/${encodedSku}`, {
          headers,
          signal: controller.signal,
        });

        if (!stockResp.ok) {
          const errorText = await stockResp.text();
          return { ok: false as const, reason: `http_${stockResp.status}`, detail: errorText.slice(0, 160) };
        }

        const stockData = await stockResp.json();
        const qty = parseFloat(stockData?.qty);

        if (Number.isNaN(qty)) {
          return { ok: false as const, reason: "invalid_qty", detail: "qty ausente ou inválido" };
        }

        return {
          ok: true as const,
          qty,
          isInStock: stockData?.is_in_stock !== undefined ? !!stockData.is_in_stock : qty > 0,
        };
      } catch (err: any) {
        return {
          ok: false as const,
          reason: err?.name === "AbortError" ? "timeout" : "fetch_error",
          detail: err?.message || String(err),
        };
      } finally {
        clearTimeout(abortTimeoutId);
      }
    };

    const runFallbackPass = async (
      candidates: any[],
      concurrency: number,
      timeoutMs: number,
      label: string,
    ) => {
      if (candidates.length === 0) {
        return { updated: 0, unresolvedSkus: [] as string[] };
      }

      const unresolvedSkus: string[] = [];
      const failureReasons: Record<string, number> = {};
      const state = { index: 0, updated: 0 };
      const workerCount = Math.min(concurrency, candidates.length);

      const worker = async () => {
        while (true) {
    if (skipStockFallback) {
      fallbackSkipped = fallbackCandidates.length;
      console.log(
        `Fallback de estoque pulado (busca pontual por "${searchTerm}"): `
        + `${fallbackCandidates.length} produto(s) com estoque não resolvido`
      );
    }

    if (Date.now() - stockFallbackStartedAt > maxFallbackMs) {

            return;
          }

          const currentIndex = state.index;
          state.index += 1;

          if (currentIndex >= candidates.length) {
            return;
          }

          const product = candidates[currentIndex];
          const stockResult = await fetchStockBySku(product.sku, timeoutMs);

          if (stockResult.ok) {
            stockMap[product.sku] = Math.round(stockResult.qty * 100) / 100;
            stockStatusMap[product.sku] = stockResult.isInStock;
            state.updated += 1;
          } else {
            unresolvedSkus.push(product.sku);
            failureReasons[stockResult.reason] = (failureReasons[stockResult.reason] ?? 0) + 1;
          }
        }
      };

      await Promise.all(Array.from({ length: workerCount }, () => worker()));

      const unclaimedSkus = candidates.slice(Math.min(state.index, candidates.length)).map((p: any) => p.sku);
      if (unclaimedSkus.length > 0) {
        unresolvedSkus.push(...unclaimedSkus);
        failureReasons.time_budget = (failureReasons.time_budget ?? 0) + unclaimedSkus.length;
      }

      console.log(
        `Fallback ${label}: updated=${state.updated}, unresolved=${unresolvedSkus.length}, concurrency=${workerCount}, timeout_ms=${timeoutMs}, reasons=${JSON.stringify(failureReasons)}`,
      );

      return { updated: state.updated, unresolvedSkus };
    };

    // Only run fallback for a small number of products or if explicitly requested
    // This prevents "CPU Time exceeded" for large catalogs
    const maxFallbackCandidates = fetchAll ? 100 : 500;
    
    if (!skipStockFallback && fallbackCandidates.length > 0 && fallbackCandidates.length <= maxFallbackCandidates) {
      const firstPass = await runFallbackPass(fallbackCandidates, 24, 4500, "pass_1");
      fallbackUpdated += firstPass.updated;

      const unresolvedSkuSet = new Set(firstPass.unresolvedSkus);
      const secondPassCandidates = fallbackCandidates.filter((p: any) => unresolvedSkuSet.has(p.sku));
      const secondPass = await runFallbackPass(secondPassCandidates, 8, 9000, "pass_2");
      fallbackUpdated += secondPass.updated;
      fallbackSkipped = secondPass.unresolvedSkus.length;
    } else if (!skipStockFallback && fallbackCandidates.length > maxFallbackCandidates) {
      console.log(`Skipping stock fallback: too many candidates (${fallbackCandidates.length} > ${maxFallbackCandidates})`);
      fallbackSkipped = fallbackCandidates.length;
    }

    if (Date.now() - stockFallbackStartedAt > maxFallbackMs) {
      console.log(`Fallback interrompido por limite de tempo após ${fallbackUpdated} atualizações`);
    }

    console.log(`Stock resolved: source_items=${sourceItemsApplied}, fallback_updated=${fallbackUpdated}, fallback_skipped=${fallbackSkipped}, fallback_candidates=${fallbackCandidates.length}, total=${allProducts.length}`);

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
      const imageAttr = getAttr("image") || getAttr("small_image") || getAttr("thumbnail") || "";
      const imagePath = String(imageAttr || "").replace(/^\/+/, "");
      const magentoBase = magentoUrl.replace("/rest", "");
      const image_url = imagePath ? `${magentoBase}/media/catalog/product${imagePath.startsWith("/") ? "" : "/"}${imagePath}` : null;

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
        products: analyzed,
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
}));
