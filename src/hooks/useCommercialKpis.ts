import { useEffect, useState } from "react";
import { supabase } from "@/integrations/supabase/client";

export interface CommercialKpis {
  carts: { total: number; open: number; openValue: number; recovered: number; recoveredValue: number; conversionPct: number | null };
  pdv: { proposals: number; paid: number; discountValue: number };
  approvals: { requested: number; approved: number };
  whatsapp: { sent: number; converted: number; conversionPct: number | null };
}

/** Indicadores comerciais reais do período (carrinhos, PDV, liberações e propostas enviadas no WhatsApp). */
export function useCommercialKpis(from: string, to: string) {
  const [kpis, setKpis] = useState<CommercialKpis | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let alive = true;
    (async () => {
      setLoading(true); setError(null);
      try {
        const fromTs = `${from}T00:00:00`, toTs = `${to}T23:59:59`;
        const db = supabase as any;
        const [carts, pdv, req] = await Promise.all([
          db.from("abandoned_carts").select("total_value, recovered_at, recovered_value").eq("source_type", "quote").gte("updated_at", fromTs).lte("updated_at", toTs).limit(10000),
          db.from("pdv_orders").select("status, discount_value, sent_via_whatsapp_at").gte("created_at", fromTs).lte("created_at", toTs).limit(10000),
          db.from("pdv_discount_requests").select("status").gte("created_at", fromTs).lte("created_at", toTs).limit(10000),
        ]);
        const firstErr = carts.error || pdv.error || req.error;
        if (firstErr) throw new Error(firstErr.message);

        const cs: any[] = carts.data || [];
        const open = cs.filter((c) => !c.recovered_at);
        const rec = cs.filter((c) => c.recovered_at);
        const ps: any[] = pdv.data || [];
        const sent = ps.filter((p) => p.sent_via_whatsapp_at);
        const sentPaid = sent.filter((p) => p.status === "paid");
        const rs: any[] = req.data || [];

        if (alive) setKpis({
          carts: {
            total: cs.length, open: open.length, openValue: open.reduce((a, c) => a + Number(c.total_value || 0), 0),
            recovered: rec.length, recoveredValue: rec.reduce((a, c) => a + Number(c.recovered_value || c.total_value || 0), 0),
            conversionPct: cs.length ? (rec.length / cs.length) * 100 : null,
          },
          pdv: { proposals: ps.length, paid: ps.filter((p) => p.status === "paid").length, discountValue: ps.reduce((a, p) => a + Number(p.discount_value || 0), 0) },
          approvals: { requested: rs.length, approved: rs.filter((r) => r.status === "approved").length },
          whatsapp: { sent: sent.length, converted: sentPaid.length, conversionPct: sent.length ? (sentPaid.length / sent.length) * 100 : null },
        });
      } catch (e: any) {
        if (alive) { setKpis(null); setError(e?.message || "Falha ao carregar indicadores"); }
      } finally { if (alive) setLoading(false); }
    })();
    return () => { alive = false; };
  }, [from, to]);

  return { kpis, loading, error };
}
