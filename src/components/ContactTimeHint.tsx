import { useEffect, useState } from "react";
import { supabase } from "@/integrations/supabase/client";
import { customerWindow, slotLabel } from "@/lib/intelligence/contactTime";

/** Horário em que este cliente costuma escrever (Brasília). Some quando há pouca conversa para concluir. */
export default function ContactTimeHint({ conversationIds, className = "border-b border-border bg-secondary/40 px-4 py-1.5 text-xs" }: { conversationIds: string[]; className?: string }) {
  const [win, setWin] = useState<ReturnType<typeof customerWindow>>(null);
  const key = conversationIds.join(",");
  useEffect(() => {
    let alive = true; setWin(null);
    if (!key) return;
    void (async () => {
      const { data } = await (supabase as any).from("whatsapp_messages").select("created_at").in("conversation_id", key.split(",")).eq("direction", "in").order("created_at", { ascending: false }).limit(500);
      if (alive) setWin(customerWindow((data || []).map((r: any) => String(r.created_at))));
    })();
    return () => { alive = false; };
  }, [key]);
  if (!win) return null;
  return <div className={className}><span className="font-semibold">🕐 Melhor horário:</span> costuma escrever das {slotLabel(win.from, win.to)} ({Math.round(win.share * 100)}% das vezes).</div>;
}
