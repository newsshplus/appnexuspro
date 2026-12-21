import { withAuth } from "../_shared/guard.ts";
// Desempenho por vendedor (ligações, tempo de resposta, leads perdidos) para um período. Só leitura, só admin.
import { serve } from "https://deno.land/std@0.168.0/http/server.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
import { brDayWindow, computeSellerMetrics } from "../_shared/seller-metrics.ts";

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });

serve(withAuth("admin", async (req) => {
  if (req.method === "OPTIONS") return new Response("ok");
  const sb = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);
  const body = await req.json().catch(() => ({}));
  const days = Math.max(1, Math.min(31, Number(body?.days) || 1));
  const last = brDayWindow(1);
  const win = { from: new Date(last.to.getTime() - days * 86400_000), to: last.to };
  return json(await computeSellerMetrics(sb, win));
}));
