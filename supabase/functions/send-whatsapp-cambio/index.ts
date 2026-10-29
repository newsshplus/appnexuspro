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
  if (req.method === "OPTIONS") return new Response(null, { headers: corsHeaders });

  try {
    const { previousRate, currentRate, variation } = await req.json();

    if (!previousRate || !currentRate) {
      return new Response(JSON.stringify({ error: "Dados de cotação inválidos" }), {
        status: 400, headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    const url = Deno.env.get("SUPABASE_URL")!;
    const key = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
    const sb = createClient(url, key);

    // Load Evolution API config from system_settings
    const { data: settings } = await sb.from("system_settings")
      .select("key, value")
      .in("key", [
        "evolution_api_url",
        "evolution_api_key",
        "evolution_instance",
        "evolution_whatsapp_numbers",
        "evolution_whatsapp_enabled",
      ]);

    const cfg: Record<string, string> = {};
    (settings || []).forEach((s: any) => { cfg[s.key] = s.value; });
    applyEnvSecrets(cfg);

    if (cfg.evolution_whatsapp_enabled !== "true") {
      return new Response(JSON.stringify({ message: "WhatsApp notifications disabled" }), {
        status: 200, headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    const apiUrl = cfg.evolution_api_url;
    const apiKey = cfg.evolution_api_key;
    const instance = cfg.evolution_instance;
    const numbersRaw = cfg.evolution_whatsapp_numbers || "";

    if (!apiUrl || !apiKey || !instance) {
      return new Response(JSON.stringify({ error: "Evolution API não configurada" }), {
        status: 400, headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    const numbers = numbersRaw.split(",").map((n: string) => n.trim()).filter(Boolean);
    if (numbers.length === 0) {
      return new Response(JSON.stringify({ error: "Nenhum número configurado" }), {
        status: 400, headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    const direction = variation > 0 ? "📈 SUBIU" : "📉 DESCEU";
    const absVariation = Math.abs(variation).toFixed(4);
    const prev = Number(previousRate).toFixed(4);
    const curr = Number(currentRate).toFixed(4);

    // Check for pending (unread) notifications
    let pendingNotifText = "";
    try {
      const { data: allNotifs } = await sb.from("notifications").select("id, title, message, created_at").order("created_at", { ascending: false }).limit(10);
      const { data: allReads } = await sb.from("notification_reads").select("notification_id");
      const readIds = new Set((allReads || []).map((r: any) => r.notification_id));
      const pending = (allNotifs || []).filter((n: any) => !readIds.has(n.id));
      if (pending.length > 0) {
        pendingNotifText = `\n\n📋 *${pending.length} notificação(ões) pendente(s):*\n` +
          pending.slice(0, 5).map((n: any) => `• ${n.title}`).join("\n");
      }
    } catch { /* silent */ }

    const message = `🔔 *Alerta de Câmbio EUR/BRL*\n\n` +
      `${direction} R$ ${absVariation}\n\n` +
      `💱 Anterior: *R$ ${prev}*\n` +
      `💱 Atual: *R$ ${curr}*\n\n` +
      `📅 ${new Date().toLocaleString("pt-BR", { timeZone: "America/Sao_Paulo" })}` +
      pendingNotifText;

    const results = [];
    for (const number of numbers) {
      // Clean number - remove non-digits
      const cleanNumber = number.replace(/\D/g, "");
      try {
        const res = await fetch(`${apiUrl}/message/sendText/${instance}`, {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            apikey: apiKey,
          },
          body: JSON.stringify({
            number: cleanNumber,
            text: message,
          }),
        });
        const data = await res.json();
        results.push({ number: cleanNumber, success: res.ok, data });
      } catch (err: any) {
        results.push({ number: cleanNumber, success: false, error: err.message });
      }
    }

    return new Response(JSON.stringify({ success: true, results }), {
      status: 200, headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  } catch (e) {
    console.error("send-whatsapp-cambio error:", e);
    return new Response(JSON.stringify({ error: e instanceof Error ? e.message : "Erro desconhecido" }), {
      status: 500, headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  }
}));
