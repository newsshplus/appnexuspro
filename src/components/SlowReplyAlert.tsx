import { useEffect, useRef } from "react";
import { useNavigate } from "react-router-dom";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/hooks/useAuth";

/** Pop-up "cliente esperando": avisa o vendedor dono da conversa quando o limite de demora é ultrapassado. */
export default function SlowReplyAlert() {
  const { user } = useAuth();
  const navigate = useNavigate();
  const seen = useRef<Set<string>>(new Set());
  useEffect(() => {
    if (!user) return;
    let stop = false;
    const tick = async () => {
      try {
        const since = new Date(Date.now() - 20 * 60_000).toISOString();
        const { data } = await (supabase as any).from("whatsapp_slow_reply_alerts").select("id,contact_name,waited_minutes").eq("assigned_to", user.id).gte("created_at", since).order("created_at", { ascending: false }).limit(5);
        if (stop) return;
        for (const a of data || []) {
          if (seen.current.has(a.id)) continue;
          seen.current.add(a.id);
          toast.warning(`${a.contact_name || "Cliente"} espera resposta há ${a.waited_minutes} min`, { duration: 20000, action: { label: "Abrir", onClick: () => navigate("/vendas?tab=atendimento") } });
        }
      } catch { /* tabela ainda não criada */ }
    };
    void tick();
    const id = window.setInterval(() => void tick(), 30_000);
    return () => { stop = true; window.clearInterval(id); };
  }, [user, navigate]);
  return null;
}
