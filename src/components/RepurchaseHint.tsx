import { useEffect, useState } from "react";
import { supabase } from "@/integrations/supabase/client";
import { isCountableSale } from "@/lib/salesRules";
import { digitsOnly, phoneLikePattern, samePhone } from "@/lib/customer360";
import { repurchaseHint, type RepurchaseHint as Hint } from "@/lib/repurchase";

/** Faixa discreta na conversa: ritmo de compra do cliente, se é hora de recomprar e o que costuma levar. */
export default function RepurchaseHint({ phone }: { phone: string }) {
  const [hint, setHint] = useState<Hint | null>(null);
  useEffect(() => {
    let alive = true; setHint(null);
    const pat = digitsOnly(phone).length >= 8 ? phoneLikePattern(phone) : "";
    if (!pat) return;
    void (async () => {
      try {
        const { data } = await (supabase as any).from("sales_orders").select("numero_pedido,data_pedido,descricao,sku,quantidade,customer_phone,status,status_class,is_faturavel,categoria")
          .ilike("customer_phone", pat).order("data_pedido", { ascending: false }).limit(300);
        if (!alive) return;
        const lines = (data || []).filter((r: any) => samePhone(r.customer_phone, phone) && isCountableSale(r))
          .map((r: any) => ({ order: String(r.numero_pedido || ""), date: String(r.data_pedido || ""), name: String(r.descricao || r.sku || ""), sku: String(r.sku || ""), qty: Number(r.quantidade) || 1 }));
        setHint(repurchaseHint(lines));
      } catch { /* sem acesso aos pedidos */ }
    })();
    return () => { alive = false; };
  }, [phone]);

  if (!hint) return null;
  return (
    <div className={`border-b px-4 py-1.5 text-xs ${hint.due ? "border-emerald-500/30 bg-emerald-500/10" : "border-border bg-secondary/40"}`}>
      <span className="font-semibold">{hint.due ? "💡 Hora de recomprar · " : "Cliente · "}</span>
      {hint.orders} pedido(s){hint.avgIntervalDays ? `, compra a cada ~${hint.avgIntervalDays} dias` : ""}, última compra há {hint.daysSince} dia(s).
      {hint.items.length > 0 && <span className="text-muted-foreground"> Costuma levar: {hint.items.map((i) => `${i.name.slice(0, 40)}${i.times > 1 ? ` (${i.times}x)` : ""}`).join(" · ")}</span>}
    </div>
  );
}
