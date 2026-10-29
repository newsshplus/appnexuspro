import { ALLOWED_ORIGIN } from "../_shared/cors.ts";
import { withAuth } from "../_shared/guard.ts";
// Free Mercado Livre competitor scan — uses the public API (no key, no SerpAPI).
// Endpoint: https://api.mercadolibre.com/sites/MLB/search?q={termo}
import { serve } from "https://deno.land/std@0.168.0/http/server.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

const corsHeaders = {
  "Access-Control-Allow-Origin": ALLOWED_ORIGIN,
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
};

// Text normalization reused from monitor-shopping-prices (kept local to avoid cross-fn imports)
const normalize = (v: string) =>
  String(v || "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, " ")
    .replace(/\s+/g, " ")
    .trim();

const stop = new Set(["com", "para", "por", "das", "dos", "de", "da", "do", "uma", "um", "que", "mais", "produto", "the", "and"]);

const tokens = (v: string) =>
  normalize(v)
    .split(/\s+/)
    .filter((w) => w.length >= 3 && !stop.has(w) && !/^\d{1,2}$/.test(w));

function similarityScore(query: string, title: string): number {
  const q = new Set(tokens(query));
  const t = new Set(tokens(title));
  if (q.size === 0) return 0;
  let hit = 0;
  for (const w of q) if (t.has(w)) hit++;
  return hit / q.size;
}

interface ScanItem { sku: string; query: string; product_name?: string; our_price?: number }

async function searchML(term: string, limit = 10): Promise<any[]> {
  const url = `https://api.mercadolibre.com/sites/MLB/search?q=${encodeURIComponent(term)}&limit=${limit}`;
  const r = await fetch(url, {
    headers: { "User-Agent": "Mozilla/5.0 CompetitorMonitor/1.0", Accept: "application/json" },
  });
  if (!r.ok) {
    console.error("ML search failed", term, r.status);
    return [];
  }
  const j = await r.json();
  return Array.isArray(j?.results) ? j.results : [];
}

serve(withAuth("user", async (req) => {
  if (req.method === "OPTIONS") return new Response(null, { headers: corsHeaders });

  try {
    const body = await req.json().catch(() => ({}));
    let items: ScanItem[] = Array.isArray(body?.items) ? body.items : [];
    const perQueryLimit: number = Number(body?.perQueryLimit) || 8;
    const minSimilarity: number = Number(body?.minSimilarity) || 0.55;
    const autoTop: number = Number(body?.autoTop) || 0; // 0 = don't auto-load top sellers

    const supabaseUrl = Deno.env.get("SUPABASE_URL")!;
    const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
    const sb = createClient(supabaseUrl, serviceKey);

    // Auto-load top sellers when caller passes { autoTop: 30 } (used by pg_cron daily job)
    if (autoTop > 0 && items.length === 0) {
      const { data: topRows } = await sb
        .from("magento_product_reports")
        .select("sku, name, sold_count, report_date")
        .order("report_date", { ascending: false })
        .order("sold_count", { ascending: false })
        .limit(autoTop * 5); // pull more, then dedupe by SKU
      const seen = new Set<string>();
      const picked: ScanItem[] = [];
      for (const r of topRows || []) {
        const sku = String((r as any).sku || "").trim();
        if (!sku || seen.has(sku)) continue;
        seen.add(sku);
        picked.push({ sku, query: (r as any).name || sku, product_name: (r as any).name || undefined });
        if (picked.length >= autoTop) break;
      }
      items = picked;
    }

    if (items.length === 0) {
      return new Response(
        JSON.stringify({ ok: true, scanned: 0, saved: 0, reason: "no_items" }),
        { status: 200, headers: { ...corsHeaders, "Content-Type": "application/json" } },
      );
    }

    const now = new Date().toISOString();
    let saved = 0;
    const perSku: Record<string, number> = {};

    for (const item of items) {
      const term = (item.query || item.product_name || item.sku || "").trim();
      if (!term) continue;
      const results = await searchML(term, 15);

      // Score by relevance vs query; keep only those above threshold
      const filtered = results
        .map((r: any) => ({
          score: similarityScore(term, String(r.title || "")),
          r,
        }))
        .filter((x) => x.score >= minSimilarity)
        .sort((a, b) => b.score - a.score)
        .slice(0, perQueryLimit);

      if (filtered.length === 0) {
        perSku[item.sku] = 0;
        continue;
      }

      // Remove previous ML rows for this SKU so refreshes stay clean
      await sb
        .from("magento_competitor_prices")
        .delete()
        .eq("sku", item.sku)
        .eq("source", "mercado_livre");

      const rows = filtered.map(({ r, score }) => ({
        sku: item.sku,
        product_name: item.product_name || term,
        our_price: item.our_price ?? null,
        competitor_url: r.permalink || null,
        competitor_name: [r.seller?.nickname || r.seller_id, r.title]
          .filter(Boolean)
          .join(" — ")
          .slice(0, 260),
        competitor_price: Number(r.price) || null,
        last_check_at: now,
        source: "mercado_livre",
      })).filter((r) => r.competitor_price && r.competitor_price > 0);

      if (rows.length > 0) {
        const { error } = await sb.from("magento_competitor_prices").insert(rows);
        if (error) console.error("insert error", item.sku, error.message);
        else saved += rows.length;
      }
      perSku[item.sku] = rows.length;
    }

    return new Response(
      JSON.stringify({ ok: true, scanned: items.length, saved, perSku, source: "mercado_livre" }),
      { status: 200, headers: { ...corsHeaders, "Content-Type": "application/json" } },
    );
  } catch (e) {
    console.error("ml-competitor-scan error:", e);
    return new Response(
      JSON.stringify({ error: e instanceof Error ? e.message : "erro" }),
      { status: 500, headers: { ...corsHeaders, "Content-Type": "application/json" } },
    );
  }
}));
