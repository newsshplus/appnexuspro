import { ALLOWED_ORIGIN } from "../_shared/cors.ts";
import { withAuth } from "../_shared/guard.ts";
import { serve } from "https://deno.land/std@0.168.0/http/server.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

const corsHeaders = {
  "Access-Control-Allow-Origin": ALLOWED_ORIGIN,
  "Access-Control-Allow-Headers":
    "authorization, x-client-info, apikey, content-type, x-supabase-client-platform, x-supabase-client-platform-version, x-supabase-client-runtime, x-supabase-client-runtime-version",
};

// Try multiple APIs to get EUR/BRL rate
async function fetchEurBrl(): Promise<number> {
  const headers = {
    "User-Agent": "Mozilla/5.0 (compatible; CambioMonitor/1.0)",
    Accept: "application/json",
  };

  // Attempt 1: AwesomeAPI /last
  try {
    const r1 = await fetch("https://economia.awesomeapi.com.br/json/last/EUR-BRL", { headers });
    if (r1.ok) {
      const d1 = await r1.json();
      const bid = parseFloat(d1?.EURBRL?.bid);
      if (isFinite(bid)) return bid;
    } else {
      await r1.text(); // consume body
    }
  } catch { /* next */ }

  // Attempt 2: AwesomeAPI /daily
  try {
    const r2 = await fetch("https://economia.awesomeapi.com.br/EUR-BRL/1", { headers });
    if (r2.ok) {
      const d2 = await r2.json();
      const bid = parseFloat(d2?.[0]?.bid);
      if (isFinite(bid)) return bid;
    } else {
      await r2.text();
    }
  } catch { /* next */ }

  // Attempt 3: Free ExchangeRate API (open, no key needed)
  try {
    const r3 = await fetch("https://open.er-api.com/v6/latest/EUR", { headers });
    if (r3.ok) {
      const d3 = await r3.json();
      const brl = parseFloat(d3?.rates?.BRL);
      if (isFinite(brl)) return brl;
    } else {
      await r3.text();
    }
  } catch { /* next */ }

  throw new Error("Todas as APIs de cotação falharam");
}

serve(withAuth("user", async (req) => {
  if (req.method === "OPTIONS") {
    return new Response(null, { headers: corsHeaders });
  }

  try {
    const url = Deno.env.get("SUPABASE_URL")!;
    const key = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
    const sb = createClient(url, key);

    // 1. Load settings
    const { data: settings } = await sb
      .from("system_settings")
      .select("key, value")
      .in("key", [
        "cambio_variation_threshold",
        "cambio_last_server_rate",
        "cambio_last_target_side",
        "cambio_target_rate",
        "cambio_alert_mode",
        "evolution_whatsapp_enabled",
      ]);

    const cfg: Record<string, string> = {};
    (settings || []).forEach((s: any) => {
      cfg[s.key] = s.value;
    });

    // If WhatsApp notifications are globally disabled, skip
    if (cfg.evolution_whatsapp_enabled !== "true") {
      return new Response(
        JSON.stringify({ skipped: true, reason: "whatsapp_disabled" }),
        { status: 200, headers: { ...corsHeaders, "Content-Type": "application/json" } }
      );
    }

    // 2. Fetch current EUR/BRL rate
    const currentBid = await fetchEurBrl();
    return await processRate(sb, currentBid, cfg, url, key, corsHeaders);
  } catch (e) {
    console.error("monitor-cambio error:", e);
    return new Response(
      JSON.stringify({ error: e instanceof Error ? e.message : "Erro desconhecido" }),
      { status: 500, headers: { ...corsHeaders, "Content-Type": "application/json" } }
    );
  }
}));

async function processRate(
  sb: any,
  currentBid: number,
  cfg: Record<string, string>,
  supabaseUrl: string,
  serviceKey: string,
  corsHeaders: Record<string, string>
) {
  try {
    const lastRate = parseFloat(cfg.cambio_last_server_rate);
    const threshold = parseFloat((cfg.cambio_variation_threshold || "0.03").replace(",", ".")) || 0.03;
    const targetRaw = (cfg.cambio_target_rate || "").replace(",", ".");
    const target = parseFloat(targetRaw);
    const hasTarget = isFinite(target) && target > 0;
    const mode = ["variation", "target", "both"].includes(cfg.cambio_alert_mode || "")
      ? (cfg.cambio_alert_mode as "variation" | "target" | "both")
      : "both";

    const ts = new Date().toISOString();

    if (!isFinite(lastRate)) {
      const initSide = hasTarget ? (currentBid >= target ? "above" : "below") : null;
      await sb.from("system_settings").upsert([
        { key: "cambio_last_server_rate", value: String(currentBid), updated_at: ts },
        ...(initSide ? [{ key: "cambio_last_target_side", value: initSide, updated_at: ts }] : []),
      ], { onConflict: "key" });
      return new Response(
        JSON.stringify({ initialized: true, rate: currentBid }),
        { status: 200, headers: { ...corsHeaders, "Content-Type": "application/json" } }
      );
    }

    const variation = currentBid - lastRate;
    const variationHit = (mode === "variation" || mode === "both") && Math.abs(variation) >= threshold;

    let targetHit = false;
    let newSide: "above" | "below" | null = null;
    if ((mode === "target" || mode === "both") && hasTarget) {
      const side: "above" | "below" = currentBid >= target ? "above" : "below";
      const lastSide = cfg.cambio_last_target_side as "above" | "below" | undefined;
      if (!lastSide) {
        newSide = side;
      } else if (lastSide !== side) {
        targetHit = true;
        newSide = side;
      }
    }

    if (!variationHit && !targetHit) {
      // Persist initial target side if needed
      if (newSide) {
        await sb.from("system_settings").upsert(
          { key: "cambio_last_target_side", value: newSide, updated_at: ts },
          { onConflict: "key" }
        );
      }
      return new Response(
        JSON.stringify({ checked: true, rate: currentBid, lastRate, variation: +variation.toFixed(4), threshold, target: hasTarget ? target : null, mode, alert: false }),
        { status: 200, headers: { ...corsHeaders, "Content-Type": "application/json" } }
      );
    }

    const upserts: any[] = [];
    if (variationHit) upserts.push({ key: "cambio_last_server_rate", value: String(currentBid), updated_at: ts });
    if (newSide) upserts.push({ key: "cambio_last_target_side", value: newSide, updated_at: ts });
    if (upserts.length) await sb.from("system_settings").upsert(upserts, { onConflict: "key" });

    const whatsappRes = await fetch(`${supabaseUrl}/functions/v1/send-whatsapp-cambio`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${serviceKey}` },
      body: JSON.stringify({
        previousRate: lastRate,
        currentRate: currentBid,
        variation,
        targetRate: targetHit ? target : null,
      }),
    });

    const whatsappData = await whatsappRes.json();

    // Fire-and-forget: recalculate imported product costs when the FX variation hit the threshold.
    let importImpact: any = { skipped: true };
    if (variationHit) {
      try {
        const impRes = await fetch(`${supabaseUrl}/functions/v1/recalculate-import-costs`, {
          method: "POST",
          headers: { "Content-Type": "application/json", Authorization: `Bearer ${serviceKey}` },
          body: JSON.stringify({ previousRate: lastRate, currentRate: currentBid, triggeredBy: "monitor-cambio" }),
        });
        importImpact = await impRes.json().catch(() => ({ ok: false }));
      } catch (err) {
        console.error("recalculate-import-costs invoke error:", err);
        importImpact = { ok: false, error: err instanceof Error ? err.message : "erro" };
      }
    }

    return new Response(
      JSON.stringify({ checked: true, rate: currentBid, lastRate, variation: +variation.toFixed(4), threshold, target: hasTarget ? target : null, mode, alert: true, variationHit, targetHit, whatsapp: whatsappData, importImpact }),
      { status: 200, headers: { ...corsHeaders, "Content-Type": "application/json" } }
    );
  } catch (e) {
    console.error("processRate error:", e);
    return new Response(
      JSON.stringify({ error: e instanceof Error ? e.message : "Erro desconhecido" }),
      { status: 500, headers: { ...corsHeaders, "Content-Type": "application/json" } }
    );
  }
}