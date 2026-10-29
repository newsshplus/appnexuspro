import { ALLOWED_ORIGIN } from "../_shared/cors.ts";
import { withAuth } from "../_shared/guard.ts";
import { serve } from "https://deno.land/std@0.168.0/http/server.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

const corsHeaders = {
  "Access-Control-Allow-Origin": ALLOWED_ORIGIN,
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
};

serve(withAuth("admin", async (req) => {
  if (req.method === "OPTIONS") {
    return new Response("ok", { headers: corsHeaders });
  }

  try {
    const { sourceMonth, sourceYear, targetMonths } = await req.json();

    const supabaseUrl = Deno.env.get("SUPABASE_URL");
    const serviceRoleKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");

    if (!supabaseUrl || !serviceRoleKey) {
      throw new Error("Configuração do servidor incompleta (SUPABASE_URL/KEY)");
    }

    const supabase = createClient(supabaseUrl, serviceRoleKey);

    // 1. Fetch seller_goals from source month/year
    const { data: goals, error: goalsError } = await supabase
      .from("seller_goals")
      .select("*")
      .eq("mes", sourceMonth)
      .eq("ano", sourceYear);

    if (goalsError) throw goalsError;

    // 2. Fetch commission_rates (no month/year filter - they're global per seller)
    const { data: commissions, error: commissionsError } = await supabase
      .from("commission_rates")
      .select("*");

    if (commissionsError) throw commissionsError;

    const summary: Array<{
      month: number;
      year: number;
      goalsCreated: number;
      commissionsCreated: number;
      error?: string;
    }> = [];

    // 3. Clone for each target month
    for (const target of targetMonths) {
      const targetMonth: number = target.month;
      const targetYear: number = target.year;

      try {
        let goalsCreated = 0;
        let commissionsCreated = 0;

        // Clone seller_goals
        for (const goal of goals || []) {
          const { error: insertError } = await supabase
            .from("seller_goals")
            .upsert({
              ...goal,
              mes: targetMonth,
              ano: targetYear,
              id: undefined, // Generate new ID
              created_at: undefined, // Let Supabase set current timestamp
            });

          if (!insertError) goalsCreated++;
          else console.error(`Goal insert error for ${goal.vendedor}:`, insertError);
        }

        // Clone commission_rates (only if not already existing for target month)
        // commission_rates don't have month/year columns, so check by vendedor+canal combo
        for (const comm of commissions || []) {
          // Check if a commission rate already exists for this seller/channel
          const { data: existing } = await supabase
            .from("commission_rates")
            .select("id")
            .eq("vendedor", comm.vendedor)
            .eq("canal", comm.canal)
            .maybeSingle();

          // If no existing record, create new one
          if (!existing) {
            const { error: insertError } = await supabase
              .from("commission_rates")
              .insert({
                ...comm,
                id: undefined,
                created_at: undefined,
              });

            if (!insertError) commissionsCreated++;
            else console.error(`Commission insert error for ${comm.vendedor}:`, insertError);
          } else {
            // Already exists, skip
            commissionsCreated++;
          }
        }

        summary.push({
          month: targetMonth,
          year: targetYear,
          goalsCreated,
          commissionsCreated,
        });

        console.log(`[clone-goals] Target ${targetMonth}/${targetYear}: ${goalsCreated} goals, ${commissionsCreated} commissions`);
      } catch (targetError: any) {
        console.error(`[clone-goals] Error cloning for ${targetMonth}/${targetYear}:`, targetError);
        summary.push({
          month: targetMonth,
          year: targetYear,
          goalsCreated: 0,
          commissionsCreated: 0,
          error: targetError?.message || String(targetError),
        });
      }
    }

    return new Response(
      JSON.stringify({
        success: true,
        source: { month: sourceMonth, year: sourceYear },
        totalSourceGoals: goals?.length || 0,
        totalSourceCommissions: commissions?.length || 0,
        summary,
      }),
      {
        status: 200,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      }
    );
  } catch (error: any) {
    console.error("[clone-goals] error:", error);
    return new Response(
      JSON.stringify({
        success: false,
        error: error?.message || "Erro desconhecido",
      }),
      {
        status: 500,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      }
    );
  }
}));
