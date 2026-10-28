import { useEffect } from "react";
import { useNavigate } from "react-router-dom";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/hooks/useAuth";

/** Avisa o administrador, em qualquer tela, quando um vendedor pede liberação de desconto no PDV. */
export default function PdvApprovalWatcher() {
  const { isAdmin, user } = useAuth();
  const navigate = useNavigate();

  useEffect(() => {
    if (!isAdmin || !user) return;
    const beep = () => {
      try {
        const ctx = new (window.AudioContext || (window as any).webkitAudioContext)();
        const o = ctx.createOscillator(); const g = ctx.createGain();
        o.connect(g); g.connect(ctx.destination); o.frequency.value = 880; g.gain.value = 0.05;
        o.start(); o.stop(ctx.currentTime + 0.25);
      } catch { /* som é opcional */ }
    };
    const show = (r: any) => {
      toast.warning(`${r.seller_name || "Vendedor"} pede ${r.requested_pct}% de desconto`, {
        id: `pdv-req-${r.id}`,
        duration: 60000,
        description: `${r.customer_name ? `${r.customer_name} · ` : ""}${r.payment_mode === "vista" ? "à vista" : "a prazo"} · R$ ${Number(r.total_value || 0).toFixed(2)}`,
        action: { label: "Analisar", onClick: () => navigate("/vendas?tab=aprovacoes") },
      });
      beep();
    };
    // Pendentes que já existiam ao abrir o sistema.
    supabase.from("pdv_discount_requests" as any).select("*").eq("status", "pending").order("created_at", { ascending: false }).limit(5)
      .then(({ data }) => (data || []).forEach(show));
    const ch = supabase.channel("pdv-disc-admin-watch")
      .on("postgres_changes", { event: "INSERT", schema: "public", table: "pdv_discount_requests" }, (p) => show(p.new))
      .subscribe();
    return () => { supabase.removeChannel(ch); };
  }, [isAdmin, user?.id]);

  return null;
}
