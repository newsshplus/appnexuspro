import { useEffect, useRef, useState } from "react";
import { useNavigate } from "react-router-dom";
import { PhoneCall, TimerReset, X } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/hooks/useAuth";
import { Button } from "@/components/ui/button";

type Row = { id: string; contact_name: string | null; contact_phone: string | null; handoff_reason: string | null; assigned_at: string | null; handoff_requested_at: string | null; assigned_team_id: string | null };
type Alert = { key: string; kind: "call" | "pool"; row: Row; deadline: number };

function beep() {
  try {
    const Ctx = (window as any).AudioContext || (window as any).webkitAudioContext;
    const ctx = new Ctx(); const o = ctx.createOscillator(); const g = ctx.createGain();
    o.connect(g); g.connect(ctx.destination); o.frequency.value = 880; g.gain.value = 0.15;
    o.start(); setTimeout(() => { o.stop(); ctx.close(); }, 350);
  } catch { /* sem áudio */ }
}

/** Avisos em pop-up: "ligar agora" e "em 30 s o lead vai para o bolsão". Só para o atendente dono da conversa. */
export default function HandoffAlerts() {
  const { user } = useAuth();
  const navigate = useNavigate();
  const [alerts, setAlerts] = useState<Alert[]>([]);
  const [now, setNow] = useState(Date.now());
  const [dismissed, setDismissed] = useState<Set<string>>(new Set());
  const notified = useRef<Set<string>>(new Set());

  useEffect(() => {
    if (!user) return;
    try { if ("Notification" in window && Notification.permission === "default") void Notification.requestPermission(); } catch { /* ignora */ }
    let stop = false;
    const load = async () => {
      try {
        const { data: rows } = await (supabase as any).from("whatsapp_conversations")
          .select("id, contact_name, contact_phone, handoff_reason, assigned_at, handoff_requested_at, assigned_team_id")
          .eq("assigned_to", user.id).eq("status", "open").eq("handoff_status", "accepted").eq("in_pool", false)
          .not("handoff_requested_at", "is", null).limit(30);
        const list: Row[] = rows || [];
        if (!list.length) { if (!stop) setAlerts([]); return; }
        const teamIds = [...new Set(list.map((r) => r.assigned_team_id).filter(Boolean))];
        const { data: teams } = teamIds.length ? await (supabase as any).from("whatsapp_teams").select("id, sla_minutes").in("id", teamIds) : { data: [] };
        const sla = new Map<string, number>((teams || []).map((t: any) => [t.id, Number(t.sla_minutes) || 10]));
        const { data: outs } = await (supabase as any).from("whatsapp_messages").select("conversation_id, created_at")
          .in("conversation_id", list.map((r) => r.id)).eq("direction", "out").not("sent_by", "is", null)
          .order("created_at", { ascending: false }).limit(200);
        const lastOut = new Map<string, number>();
        for (const m of outs || []) if (!lastOut.has(m.conversation_id)) lastOut.set(m.conversation_id, new Date(m.created_at).getTime());
        const next: Alert[] = [];
        for (const r of list) {
          const since = new Date(r.assigned_at || r.handoff_requested_at!).getTime();
          if ((lastOut.get(r.id) || 0) > since) continue; // já respondeu
          const deadline = since + (sla.get(r.assigned_team_id || "") || 10) * 60000;
          const isCall = /^LIGAR AGORA/i.test(r.handoff_reason || "");
          if (isCall) next.push({ key: "call:" + r.id + ":" + since, kind: "call", row: r, deadline });
          else next.push({ key: "pool:" + r.id + ":" + since, kind: "pool", row: r, deadline });
        }
        if (!stop) setAlerts(next);
      } catch { /* tabelas/colunas ausentes: sem alertas */ }
    };
    void load();
    const poll = setInterval(load, 8000);
    const tick = setInterval(() => setNow(Date.now()), 1000);
    return () => { stop = true; clearInterval(poll); clearInterval(tick); };
  }, [user]);

  const visible = alerts.filter((a) => !dismissed.has(a.key) && (a.kind === "call" || (a.deadline - now <= 30000 && a.deadline - now > -120000)));

  useEffect(() => {
    for (const a of visible) {
      if (notified.current.has(a.key)) continue;
      notified.current.add(a.key);
      beep();
      try {
        if ("Notification" in window && Notification.permission === "granted") {
          new Notification(a.kind === "call" ? "📞 LIGUE AGORA para o cliente" : "⏳ Você vai perder este lead", {
            body: `${a.row.contact_name || a.row.contact_phone || "Cliente"} — ${a.kind === "call" ? "responda/ligue imediatamente" : "responda em até 30 segundos"}`,
            requireInteraction: true,
          });
        }
      } catch { /* ignora */ }
    }
  }, [visible.map((v) => v.key).join("|")]);

  if (!visible.length) return null;
  return (
    <div className="fixed right-4 top-4 z-[100] flex w-[min(92vw,380px)] flex-col gap-3">
      {visible.map((a) => {
        const left = Math.max(0, Math.ceil((a.deadline - now) / 1000));
        const call = a.kind === "call";
        return (
          <div key={a.key} className={`rounded-lg border-2 p-4 shadow-2xl ${call ? "border-green-500 bg-green-50 text-green-950" : "border-red-500 bg-red-50 text-red-950"} animate-pulse`}>
            <div className="flex items-start justify-between gap-2">
              <div className="flex items-center gap-2 font-bold">{call ? <PhoneCall className="h-5 w-5" /> : <TimerReset className="h-5 w-5" />}{call ? "LIGUE AGORA para o cliente!" : `Em ${left}s você perde este lead!`}</div>
              <button onClick={() => setDismissed((d) => new Set(d).add(a.key))} aria-label="Fechar"><X className="h-4 w-4" /></button>
            </div>
            <p className="mt-1 text-sm">{a.row.contact_name || a.row.contact_phone || "Cliente"}{a.row.contact_phone ? ` · ${a.row.contact_phone}` : ""}</p>
            {call && <p className="text-xs">{(a.row.handoff_reason || "").replace(/^LIGAR AGORA:?\s*/i, "")} {left > 0 ? `· avise o cliente em ${Math.floor(left / 60)}min${left % 60}s ou o lead vai ao bolsão` : "· prazo esgotado, o lead vai ao bolsão"}</p>}
            {!call && <p className="text-xs">Responda o cliente agora; depois do prazo a conversa vai para o bolsão e outro vendedor pode assumir.</p>}
            <Button size="sm" className="mt-2 w-full" onClick={() => navigate("/whatsapp-inbox")}>Abrir conversa e responder</Button>
          </div>
        );
      })}
    </div>
  );
}
