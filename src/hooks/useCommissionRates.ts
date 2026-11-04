import { useEffect, useState } from "react";
import { supabase } from "@/integrations/supabase/client";
import type { CommissionRateLike } from "@/lib/payout";

/** Faixas de comissão cadastradas (uma busca por tela). */
export function useCommissionRates(): CommissionRateLike[] {
  const [rates, setRates] = useState<CommissionRateLike[]>([]);
  useEffect(() => {
    let alive = true;
    supabase.from("commission_rates").select("*").then(({ data }) => { if (alive) setRates(((data as any[]) || []) as CommissionRateLike[]); });
    return () => { alive = false; };
  }, []);
  return rates;
}
