import { ALLOWED_ORIGIN } from "../_shared/cors.ts";
import { withAuth } from "../_shared/guard.ts";
import { serve } from "https://deno.land/std@0.168.0/http/server.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
import { sendWhatsAppMessage } from "../_shared/whatsapp.ts";

const corsHeaders = {
  "Access-Control-Allow-Origin": ALLOWED_ORIGIN,
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
};

interface Payload {
  previousRate?: number;
  currentRate: number;
  triggeredBy?: string;
}

serve(withAuth("admin", async (req) => {
  if (req.method === "OPTIONS") return new Response(null, { headers: corsHeaders });

  try {
    const body = (await req.json().catch(() => ({}))) as Payload;
    const currentRate = Number(body.currentRate);
    if (!isFinite(currentRate) || currentRate <= 0) {
      return new Response(JSON.stringify({ error: "currentRate inválido" }), {
        status: 400,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    const url = Deno.env.get("SUPABASE_URL")!;
    const key = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
    const sb = createClient(url, key);

    // Load imported products with reference rate
    const { data: products, error } = await sb
      .from("products")
      .select("sku, name, average_cost_brl, last_sale_price_brl, reference_exchange_rate, reference_cost_brl, is_imported")
      .eq("is_imported", true)
      .not("reference_exchange_rate", "is", null);

    if (error) throw error;
    if (!products || products.length === 0) {
      return new Response(
        JSON.stringify({ ok: true, impacted: 0, reason: "no_imported_products" }),
        { status: 200, headers: { ...corsHeaders, "Content-Type": "application/json" } },
      );
    }

    const batchId = crypto.randomUUID();
    const now = new Date().toISOString();
    const rows: any[] = [];
    const marginDeltas: number[] = [];

    for (const p of products) {
      const refRate = Number(p.reference_exchange_rate);
      const refCost = Number(p.reference_cost_brl ?? p.average_cost_brl);
      if (!isFinite(refRate) || refRate <= 0 || !isFinite(refCost) || refCost <= 0) continue;

      // Same rule the simulator uses to scale a BRL cost when the FX moves:
      // newCost = refCost * (currentRate / refRate)
      const ratio = currentRate / refRate;
      const newCost = +(refCost * ratio).toFixed(2);
      const costDelta = +(newCost - refCost).toFixed(2);
      const variationPct = +(((currentRate - refRate) / refRate) * 100).toFixed(2);

      const salePrice = Number(p.last_sale_price_brl);
      let oldMargin: number | null = null;
      let newMargin: number | null = null;
      let marginDelta: number | null = null;
      if (isFinite(salePrice) && salePrice > 0) {
        oldMargin = +(((salePrice - refCost) / salePrice) * 100).toFixed(2);
        newMargin = +(((salePrice - newCost) / salePrice) * 100).toFixed(2);
        marginDelta = +(newMargin - oldMargin).toFixed(2);
        marginDeltas.push(marginDelta);
      }

      rows.push({
        batch_id: batchId,
        sku: p.sku,
        product_name: p.name,
        reference_rate: refRate,
        current_rate: currentRate,
        rate_variation_pct: variationPct,
        reference_cost_brl: refCost,
        new_cost_brl: newCost,
        cost_delta_brl: costDelta,
        last_sale_price_brl: isFinite(salePrice) ? salePrice : null,
        old_margin_pct: oldMargin,
        new_margin_pct: newMargin,
        margin_delta_pct: marginDelta,
        created_at: now,
      });
    }

    if (rows.length === 0) {
      return new Response(
        JSON.stringify({ ok: true, impacted: 0, reason: "no_valid_reference_data" }),
        { status: 200, headers: { ...corsHeaders, "Content-Type": "application/json" } },
      );
    }

    const { error: insErr } = await sb.from("import_cost_snapshots").insert(rows);
    if (insErr) throw insErr;

    // Aggregate metrics
    const avgMarginDelta = marginDeltas.length
      ? +(marginDeltas.reduce((a, b) => a + b, 0) / marginDeltas.length).toFixed(2)
      : 0;
    const topAffected = [...rows]
      .sort((a, b) => Math.abs(b.cost_delta_brl) - Math.abs(a.cost_delta_brl))
      .slice(0, 5);

    // Check alert rule
    const { data: rule } = await sb
      .from("alert_rules")
      .select("ativo, destinatario")
      .eq("tipo", "cambio_impacto_produtos")
      .maybeSingle();

    let whatsapp: any = { skipped: true };
    if (rule?.ativo) {
      const arrow = avgMarginDelta >= 0 ? "🟢" : "🔴";
      const lines = [
        `${arrow} *Impacto Cambial nos Produtos Importados*`,
        ``,
        `Câmbio atual: R$ ${currentRate.toFixed(4)}`,
        `Produtos impactados: ${rows.length}`,
        `Variação média de margem: ${avgMarginDelta >= 0 ? "+" : ""}${avgMarginDelta}%`,
        ``,
        `*Top SKUs afetados:*`,
        ...topAffected.map((r, i) =>
          `${i + 1}. ${r.sku} — ${r.product_name ?? "-"}\n   ΔCusto: R$ ${r.cost_delta_brl >= 0 ? "+" : ""}${r.cost_delta_brl}` +
          (r.margin_delta_pct !== null ? ` | ΔMargem: ${r.margin_delta_pct >= 0 ? "+" : ""}${r.margin_delta_pct}%` : ""),
        ),
        ``,
        `_Somente alerta informativo — nenhuma reprecificação foi feita automaticamente._`,
      ];
      const numbers = rule.destinatario
        ? rule.destinatario.split(",").map((s: string) => s.trim()).filter(Boolean)
        : undefined;
      whatsapp = await sendWhatsAppMessage(lines.join("\n"), numbers);
    }

    await sb
      .from("alert_rules")
      .update({ last_run_at: now, state: { batch_id: batchId, impacted: rows.length, avg_margin_delta: avgMarginDelta } })
      .eq("tipo", "cambio_impacto_produtos");

    return new Response(
      JSON.stringify({
        ok: true,
        batch_id: batchId,
        impacted: rows.length,
        avg_margin_delta_pct: avgMarginDelta,
        top: topAffected,
        whatsapp,
      }),
      { status: 200, headers: { ...corsHeaders, "Content-Type": "application/json" } },
    );
  } catch (e) {
    console.error("recalculate-import-costs error:", e);
    return new Response(
      JSON.stringify({ error: e instanceof Error ? e.message : "erro" }),
      { status: 500, headers: { ...corsHeaders, "Content-Type": "application/json" } },
    );
  }
}));
