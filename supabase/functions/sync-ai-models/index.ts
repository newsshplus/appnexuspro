import { ALLOWED_ORIGIN } from "../_shared/cors.ts";
import { withAuth } from "../_shared/guard.ts";
import { serve } from "https://deno.land/std@0.168.0/http/server.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2.49.1";

const corsHeaders = {
  "Access-Control-Allow-Origin": ALLOWED_ORIGIN,
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type, x-supabase-client-platform, x-supabase-client-platform-version, x-supabase-client-runtime, x-supabase-client-runtime-version",
};


serve(withAuth("admin", async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });

  try {
    const supabaseUrl = Deno.env.get("SUPABASE_URL")!;
    const supabaseKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
    const supabase = createClient(supabaseUrl, supabaseKey);

    const { data: settings } = await supabase.from("system_settings").select("value").eq("key", "groq_api_key").maybeSingle();
    const groqKey = settings?.value;

    if (!groqKey) {
      return new Response(JSON.stringify({
        success: true,
        skipped: true,
        message: "Chave da Groq não configurada. Sincronização de modelos ignorada.",
      }), { headers: { ...corsHeaders, "Content-Type": "application/json" } });
    }

    const response = await fetch("https://api.groq.com/openai/v1/models", {
      headers: { "Authorization": `Bearer ${groqKey}` }
    });

    if (!response.ok) {
      throw new Error(`Groq API error: ${response.status}`);
    }

    const { data: models } = await response.json();
    const results = [];

    for (const model of (models || [])) {
      const modelId = model.id;
      
      // Filter out specialized or preview models that often fail generic pings
      // We allow 'preview' now if they are text models requested by the user
      if (modelId.includes('whisper') || modelId.includes('audio') || modelId.includes('guard')) continue;

      let category = 'fast_analysis';
      if (modelId.includes('vision') || modelId.includes('maverick') || modelId.includes('scout')) category = 'vision_ocr';
      else if (modelId.includes('70b') || modelId.includes('32b') || modelId.includes('qwen') || modelId.includes('oss') || modelId.includes('compound')) category = 'deep_reasoning';

      let isActive = true;
      // Skip health check if too many models to avoid rate limits during sync
      if (models.length < 15) {
        try {
          const ping = await fetch("https://api.groq.com/openai/v1/chat/completions", {
            method: "POST",
            headers: {
              "Authorization": `Bearer ${groqKey}`,
              "Content-Type": "application/json"
            },
            body: JSON.stringify({
              model: modelId,
              messages: [{ role: "user", content: "hi" }],
              max_tokens: 5
            })
          });
          if (!ping.ok) isActive = false;
        } catch {
          isActive = false;
        }
      }

      await supabase.from('ai_model_registry').upsert({
        provider: 'groq',
        model_id: modelId,
        display_name: modelId,
        is_free: !modelId.includes('preview') && (modelId.includes('instant') || modelId.includes('8b') || modelId.includes('gemma')),
        is_active: isActive,
        category,
        last_verified_at: new Date().toISOString()
      }, { onConflict: 'model_id' });

      results.push({ modelId, isActive });
    }


    return new Response(JSON.stringify({ message: "Sync completed", results }), {
      headers: { ...corsHeaders, "Content-Type": "application/json" }
    });
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    return new Response(JSON.stringify({ error: msg }), {
      status: 500, headers: { ...corsHeaders, "Content-Type": "application/json" }
    });
  }
}));
