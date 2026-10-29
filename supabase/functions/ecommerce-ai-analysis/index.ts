import { ALLOWED_ORIGIN } from "../_shared/cors.ts";
import { withAuth } from "../_shared/guard.ts";
import { serve } from "https://deno.land/std@0.168.0/http/server.ts";
import "https://deno.land/x/xhr@0.1.0/mod.ts";

const corsHeaders = {
  "Access-Control-Allow-Origin": ALLOWED_ORIGIN,
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
};

serve(withAuth("user", async (req) => {
  if (req.method === "OPTIONS") return new Response(null, { headers: corsHeaders });

  try {
    const { orders, inventory, settings } = await req.json();

    const prompt = `
      Você é um especialista em análise de e-commerce e supply chain.
      Analise os seguintes dados de uma loja Magento 2 e gere previsões e insights:
      
      PEDIDOS RECENTES: ${JSON.stringify(orders)}
      ESTOQUE ATUAL: ${JSON.stringify(inventory)}
      CONFIGURAÇÕES: ${JSON.stringify(settings)}
      
      Gere um JSON com a seguinte estrutura:
      {
        "forecasts": [
          {
            "sku": "string",
            "predicted_demand_next_30d": number,
            "estimated_out_of_stock_date": "YYYY-MM-DD",
            "replenishment_suggestion": number,
            "lead_time_days": number,
            "accuracy_metric": number
          }
        ],
        "insights": {
          "total_sales_trend": "string",
          "top_moving_skus": ["string"],
          "critical_alerts": ["string"]
        }
      }
      
      Baseie suas previsões na frequência de vendas dos SKUs nos pedidos fornecidos.
      Responda APENAS o JSON.
    `;

    const response = await fetch("https://ai.gateway.lovable.dev/v1/chat/completions", {
      method: "POST",
      headers: {
        "Authorization": `Bearer ${Deno.env.get("LOVABLE_API_KEY")}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        model: "google/gemini-2.5-flash",
        messages: [{ role: "system", content: "Analista de Supply Chain AI" }, { role: "user", content: prompt }],
      }),
    });

    const aiData = await response.json();
    const result = JSON.parse(aiData.choices[0].message.content);

    return new Response(JSON.stringify(result), {
      headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  } catch (err: any) {
    return new Response(JSON.stringify({ error: err.message }), {
      status: 500,
      headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  }
}));
