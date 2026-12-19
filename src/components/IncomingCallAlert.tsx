import { useEffect, useRef, useState } from "react";
import { useNavigate } from "react-router-dom";
import { Phone, PhoneOff } from "lucide-react";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/hooks/useAuth";
import { Button } from "@/components/ui/button";

type Ring = { id: string; account_id: string; remote_party: string | null };
const db = supabase as any;

/** Toque + pop-up global (em qualquer ecrã) para chamadas SIP recebidas. */
export default function IncomingCallAlert() {
  const { user } = useAuth();
  const navigate = useNavigate();
  const [rings, setRings] = useState<Ring[]>([]);
  const [busy, setBusy] = useState(false);
  const ctxRef = useRef<AudioContext | null>(null);
  const notified = useRef<Set<string>>(new Set());

  useEffect(() => {
    if (!user) return;
    let stop = false;
    const load = async () => {
      try {
        const since = new Date(Date.now() - 90_000).toISOString();
        const { data, error } = await db.from("nexuspro_telephony_call_sessions")
          .select("id,account_id,remote_party,started_at")
          .eq("direction", "inbound").eq("status", "ringing").gte("started_at", since)
          .order("started_at", { ascending: false }).limit(5);
        if (stop || error) return;
        const list = (data || []) as Ring[];
        setRings(list);
        for (const r of list) {
          if (notified.current.has(r.id)) continue;
          notified.current.add(r.id);
          try {
            if ("Notification" in window && Notification.permission === "granted") new Notification("Chamada recebida", { body: r.remote_party || "Número desconhecido" });
          } catch { /* ignora */ }
        }
      } catch { /* sem telefonia configurada */ }
    };
    void load();
    const t = window.setInterval(load, 3000);
    return () => { stop = true; window.clearInterval(t); };
  }, [user]);

  // toque repetido enquanto houver chamada a tocar
  useEffect(() => {
    if (!rings.length) return;
    const ring = () => {
      try {
        const Ctx = (window as any).AudioContext || (window as any).webkitAudioContext;
        if (!ctxRef.current) ctxRef.current = new Ctx();
        const ctx = ctxRef.current!;
        void ctx.resume();
        [0, 0.45].forEach((d) => {
          const o = ctx.createOscillator(); const g = ctx.createGain();
          o.type = "sine"; o.frequency.value = 440; g.gain.value = 0.2;
          o.connect(g); g.connect(ctx.destination);
          o.start(ctx.currentTime + d); o.stop(ctx.currentTime + d + 0.35);
        });
      } catch { /* sem áudio */ }
    };
    ring();
    const t = window.setInterval(ring, 2500);
    return () => window.clearInterval(t);
  }, [rings.length > 0]);

  if (!rings.length) return null;
  const call = rings[0];

  const answer = () => navigate(`/vendas?tab=chamadas&atender=${call.id}`);
  const reject = async () => {
    setBusy(true);
    try {
      const { data, error } = await supabase.functions.invoke("telephony-control", { body: { action: "reject_inbound", account_id: call.account_id, call_id: call.id } });
      if (error || data?.error) throw new Error(data?.error || error?.message);
      setRings((r) => r.filter((x) => x.id !== call.id));
    } catch (e) { toast.error(e instanceof Error ? e.message : "Não foi possível recusar."); }
    finally { setBusy(false); }
  };

  return (
    <div className="fixed inset-x-3 top-3 z-[100] mx-auto max-w-sm rounded-xl border bg-card p-4 shadow-2xl sm:left-auto sm:right-4 sm:mx-0">
      <div className="flex items-center gap-3">
        <div className="flex h-11 w-11 animate-pulse items-center justify-center rounded-full bg-green-500/15 text-green-600"><Phone className="h-5 w-5" /></div>
        <div className="min-w-0 flex-1">
          <p className="text-xs text-muted-foreground">Chamada recebida{rings.length > 1 ? ` (+${rings.length - 1})` : ""}</p>
          <p className="truncate font-semibold">{call.remote_party || "Número desconhecido"}</p>
        </div>
      </div>
      <div className="mt-3 flex gap-2">
        <Button className="flex-1 bg-green-600 hover:bg-green-700" onClick={answer} disabled={busy}><Phone className="mr-1 h-4 w-4" /> Atender</Button>
        <Button className="flex-1" variant="destructive" onClick={reject} disabled={busy}><PhoneOff className="mr-1 h-4 w-4" /> Recusar</Button>
      </div>
    </div>
  );
}
