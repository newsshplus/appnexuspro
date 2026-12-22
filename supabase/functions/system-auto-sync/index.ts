import { magentoResultFailure } from "../_shared/magento-result.ts";
import { ALLOWED_ORIGIN } from "../_shared/cors.ts";
import { withAuth } from "../_shared/guard.ts";
import { serve } from "https://deno.land/std@0.168.0/http/server.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

const corsHeaders = {
  "Access-Control-Allow-Origin": ALLOWED_ORIGIN,
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
};

const THREE_HOURS_MS = 3 * 60 * 60 * 1000;
const LOCK_MS = 12 * 60 * 1000;
const STEP_TIMEOUT_MS = 90 * 1000;
const MAX_SYNC_ALL_MS = 8 * 60 * 1000; // background budget (runs after response)
const STEP_ORDER = [
  "magento_orders",
  "ai_sales_reconcile",
  "magento_abandoned_carts",
  "google_feed",
  "magento_catalog",
  "check_product_links",
  "freight_sheet",
  "ai_models",
  "metas_and_goals",
  "fiscal_tables",
] as const;
type StepName = typeof STEP_ORDER[number];

const STEP_LABELS: Record<StepName, string> = {
  magento_orders: "Pedidos Magento",
  ai_sales_reconcile: "Vendas da IA (conciliar pagamentos)",
  magento_abandoned_carts: "Carrinhos abandonados",
  google_feed: "Google Feed (Repositório Fiscal)",
  magento_catalog: "Catálogo Magento (E-commerce)",
  check_product_links: "Verificar links de produtos",
  freight_sheet: "Transportadoras (Google Sheets)",
  ai_models: "Modelos de IA (Groq/Registry)",
  metas_and_goals: "Metas e Comissões (Vendedores)",
  fiscal_tables: "Tabelas fiscais (NCM, TIPI, TEC, CEST, CFOP) — mensal",
};

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, "Content-Type": "application/json" },
  });

const getSetting = async (supabase: any, key: string) => {
  const { data } = await supabase.from("system_settings").select("value").eq("key", key).maybeSingle();
  return data?.value || null;
};

const setSetting = async (supabase: any, key: string, value: string) => {
  await supabase.from("system_settings").upsert({ key, value }, { onConflict: "key" });
};

const summarizePayload = (payload: any) => {
  if (!payload || typeof payload !== "object") return payload;
  return {
    success: payload.success,
    count: payload.count,
    updated: payload.updated,
    message: payload.message,
    nextPage: payload.nextPage,
    hasMore: payload.hasMore,
    summary: payload.summary,
    total_count: payload.total_count,
    total_pages: payload.total_pages,
    page: payload.page,
    page_size: payload.page_size,
    products_count: payload.products_count ?? (Array.isArray(payload.products) ? payload.products.length : undefined),
    checked: Array.isArray(payload.results) ? payload.results.length : undefined,
    broken: Array.isArray(payload.results)
      ? payload.results.filter((r: any) => !r.ok).length
      : undefined,
  };
};

const invokeFunction = async (name: string, body: Record<string, unknown>, timeoutMs = STEP_TIMEOUT_MS) => {
  const supabaseUrl = Deno.env.get("SUPABASE_URL")!;
  const serviceRoleKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), timeoutMs);

  let response: Response;
  try {
    response = await fetch(`${supabaseUrl}/functions/v1/${name}`, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${serviceRoleKey}`,
        apikey: serviceRoleKey,
        "Content-Type": "application/json",
      },
      body: JSON.stringify(body),
      signal: controller.signal,
    });
  } catch (error: any) {
    if (error?.name === "AbortError") {
      throw new Error(`${name} excedeu ${Math.round(timeoutMs / 1000)}s; continuará no próximo ciclo.`);
    }
    throw error;
  } finally {
    clearTimeout(timeoutId);
  }

  const text = await response.text();
  let payload: unknown = null;
  try { payload = text ? JSON.parse(text) : null; } catch { payload = text; }

  if (!response.ok) throw new Error(`${name} retornou ${response.status}: ${text}`);
  if (name.startsWith("magento-")) {
    const failure = magentoResultFailure(payload as any);
    if (failure) throw new Error(failure);
  }
  return summarizePayload(payload);
};

const normalizeStep = (value: string | null): StepName =>
  STEP_ORDER.includes(value as StepName) ? (value as StepName) : "magento_orders";

const nextStepAfter = (step: StepName): StepName => {
  const index = STEP_ORDER.indexOf(step);
  return STEP_ORDER[(index + 1) % STEP_ORDER.length];
};

const runCurrentStep = async (supabase: any, step: StepName) => {
  if (step === "magento_orders") {
    const currentPage = Math.max(1, Number(await getSetting(supabase, "system_auto_sync_magento_orders_next_page") || "1") || 1);
    const data: any = await invokeFunction("magento-sync-orders", { syncAll: true, currentPage, maxPages: 1, source: "system-auto-sync" });
    const nextPage = Number(data?.nextPage || 0);
    const hasMore = Boolean(data?.hasMore && nextPage > 0);
    await setSetting(supabase, "system_auto_sync_magento_orders_next_page", hasMore ? String(nextPage) : "1");
    return { data, hasMore };
  }

  if (step === "ai_sales_reconcile") {
    const data = await invokeFunction("magento-pdv", { action: "reconcile_whatsapp_orders" });
    return { data, hasMore: false };
  }

  if (step === "magento_abandoned_carts") {
    const data = await invokeFunction("magento-sync", { source: "system-auto-sync" });
    return { data, hasMore: false };
  }

  if (step === "google_feed") {
    const data = await invokeFunction("fetch-google-feed", { cron: true, source: "system-auto-sync" });
    return { data, hasMore: false };
  }

  if (step === "magento_catalog") {
    const currentPage = Math.max(1, Number(await getSetting(supabase, "system_auto_sync_magento_catalog_next_page") || "1") || 1);
    const data: any = await invokeFunction("magento-products", { fetchAll: false, page: currentPage, pageSize: 200, syncPage: true, source: "system-auto-sync" });
    const totalPages = Math.max(1, Number(data?.total_pages || 1));
    const hasMore = currentPage < totalPages;
    await setSetting(supabase, "system_auto_sync_magento_catalog_next_page", hasMore ? String(currentPage + 1) : "1");
    return { data, hasMore };
  }

  if (step === "check_product_links") {
    const offset = Math.max(0, Number(await getSetting(supabase, "system_auto_sync_link_check_offset") || "0") || 0);
    const BATCH = 50;
    const { data: rows } = await supabase
      .from("google_feed_products")
      .select("link")
      .not("link", "is", null)
      .range(offset, offset + BATCH - 1);
    const urls = (rows || []).map((r: any) => r.link).filter(Boolean);
    if (urls.length === 0) {
      await setSetting(supabase, "system_auto_sync_link_check_offset", "0");
      return { data: { success: true, checked: 0, skipped: true }, hasMore: false };
    }
    const data = await invokeFunction("check-product-links", { urls });
    const nextOffset = offset + urls.length;
    const hasMore = urls.length === BATCH;
    await setSetting(supabase, "system_auto_sync_link_check_offset", hasMore ? String(nextOffset) : "0");
    return { data, hasMore };
  }

  if (step === "freight_sheet") {
    const data = await invokeFunction("sync-freight-sheet", { source: "system-auto-sync" });
    return { data, hasMore: false };
  }
  
  if (step === "ai_models") {
    const data = await invokeFunction("sync-ai-models", { source: "system-auto-sync" });
    return { data, hasMore: false };
  }

  if (step === "fiscal_tables") {
    // Só baixa de novo quando passaram 28 dias da última carga bem-sucedida de cada tabela (a função confere).
    const data = await invokeFunction("fiscal-tables-sync", { origem: "auto", onlyIfDue: true });
    return { data, hasMore: false };
  }

  // metas_and_goals
  const data = await invokeFunction("analyze-goals", { 
    periodLabel: new Date().toLocaleString('pt-BR', { month: 'long', year: 'numeric' }),
    goalsData: { refreshOnly: true, source: "system-auto-sync" }
  });
  return { data, hasMore: false };
};

serve(withAuth("user", async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });

  try {
    const body = await req.json().catch(() => ({}));
    const force = body?.force === true;
    const syncAll = body?.syncAll === true;
    const isCron = body?.source?.includes('cron') === true;

    const supabaseUrl = Deno.env.get("SUPABASE_URL");
    const serviceRoleKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
    if (!supabaseUrl || !serviceRoleKey) throw new Error("Configuração do backend incompleta.");

    const supabase = createClient(supabaseUrl, serviceRoleKey);
    const startedAt = Date.now();

    const lockedUntilRaw = await getSetting(supabase, "system_auto_sync_locked_until");
    const lockedUntil = lockedUntilRaw ? Date.parse(lockedUntilRaw) : 0;
    // O lock vale também para "force": vários usuários clicando juntos não disparam várias sincronizações.
    if (lockedUntil > startedAt) {
      return json({ success: true, skipped: true, reason: "sync_in_progress", lockedUntil: lockedUntilRaw });
    }

    const lastCompletedRaw = await getSetting(supabase, "system_auto_sync_last_completed_at");
    const lastCompleted = lastCompletedRaw ? Date.parse(lastCompletedRaw) : 0;
    
    const cooldown = isCron ? THREE_HOURS_MS : 5 * 60 * 1000;
    // "force" pula o cooldown de 5 min, mas nunca atualiza de novo em menos de 1 min (anti-spam de cliques).
    if (force && !isCron && lastCompleted && startedAt - lastCompleted < 60 * 1000) {
      return json({ success: true, skipped: true, cached: true, reason: "just_updated", lastCompletedAt: lastCompletedRaw });
    }
    if (!force && lastCompleted && startedAt - lastCompleted < cooldown) {
      return json({ success: true, skipped: true, reason: cooldown === THREE_HOURS_MS ? "fresh" : "recent_manual", lastCompletedAt: lastCompletedRaw });
    }

    await setSetting(supabase, "system_auto_sync_locked_until", new Date(startedAt + LOCK_MS).toISOString());
    await setSetting(supabase, "system_auto_sync_last_started_at", new Date(startedAt).toISOString());

    const results: Array<{ step: string; label: string; ok: boolean; data?: unknown; error?: string }> = [];
    let cycleCompleted = false;
    const cursor = normalizeStep(await getSetting(supabase, "system_auto_sync_cursor"));

    if (syncAll) {
      // Kick off the heavy sync as a background task so we don't hit the 150s idle timeout.
      const runInBackground = async () => {
        const bgResults: Array<{ step: string; label: string; ok: boolean; data?: unknown; error?: string }> = [];
        const bgStart = Date.now();
        try {
          for (const step of STEP_ORDER) {
            if (Date.now() - bgStart > MAX_SYNC_ALL_MS) break;
            try {
              while (true) {
                const { data, hasMore } = await runCurrentStep(supabase, step);
                bgResults.push({ step, label: STEP_LABELS[step], ok: true, data });
                if (!hasMore) break;
                if (Date.now() - bgStart > MAX_SYNC_ALL_MS) break;
              }
            } catch (error: any) {
              console.error(`[system-auto-sync bg] ${step} failed:`, error?.message || error);
              bgResults.push({ step, label: STEP_LABELS[step], ok: false, error: error?.message || String(error) });
            }
          }
        } finally {
          const completedAt = new Date().toISOString();
          await setSetting(supabase, "system_auto_sync_locked_until", "");
          await setSetting(supabase, "system_auto_sync_last_result", JSON.stringify(bgResults).slice(0, 12000));
          await setSetting(supabase, "system_auto_sync_last_completed_at", completedAt);
          await setSetting(supabase, "system_auto_sync_cursor", STEP_ORDER[0]);
        }
      };

      // @ts-ignore - EdgeRuntime is provided by Supabase Deno runtime
      if (typeof EdgeRuntime !== "undefined" && EdgeRuntime.waitUntil) {
        // @ts-ignore
        EdgeRuntime.waitUntil(runInBackground());
      } else {
        // Fallback: fire and forget
        runInBackground().catch((e) => console.error("bg sync fatal:", e));
      }

      return json({
        success: true,
        started: true,
        background: true,
        message: "Sync completo iniciado em background. Consulte system_auto_sync_last_completed_at.",
        startedAt: new Date(startedAt).toISOString(),
      });
    }

    // Single-step legacy mode
    let stepSucceeded = false;
    let hasMoreInStep = false;
    try {
      const { data, hasMore } = await runCurrentStep(supabase, cursor);
      hasMoreInStep = hasMore;
      stepSucceeded = true;
      results.push({ step: cursor, label: STEP_LABELS[cursor], ok: true, data });
    } catch (error: any) {
      console.error(`[system-auto-sync] ${cursor} failed:`, error?.message || error);
      results.push({ step: cursor, label: STEP_LABELS[cursor], ok: false, error: error?.message || String(error) });
    }
    const nextStep = !stepSucceeded || hasMoreInStep ? cursor : nextStepAfter(cursor);
    cycleCompleted = stepSucceeded && !hasMoreInStep && cursor === STEP_ORDER[STEP_ORDER.length - 1];
    await setSetting(supabase, "system_auto_sync_cursor", nextStep);

    const completedAt = new Date().toISOString();
    await setSetting(supabase, "system_auto_sync_locked_until", "");
    await setSetting(supabase, "system_auto_sync_last_result", JSON.stringify(results).slice(0, 12000));
    if (cycleCompleted) {
      await setSetting(supabase, "system_auto_sync_last_completed_at", completedAt);
    }

    return json({
      success: results.some((r) => r.ok),
      completedAt: cycleCompleted ? completedAt : null,
      syncAll: false,
      cursor,
      hasMore: !cycleCompleted,
      results,
    });
  } catch (error: any) {
    console.error("system-auto-sync error:", error?.message || error);
    return json({ error: error?.message || "Erro na sincronização automática." }, 500);
  }
}));
