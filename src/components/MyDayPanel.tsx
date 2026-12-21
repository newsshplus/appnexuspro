import { useCallback, useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/hooks/useAuth";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Loader2 } from "lucide-react";

const db = supabase as any;
const brl = (v: number | null) => (v ?? 0).toLocaleString("pt-BR", { style: "currency", currency: "BRL" });
const ago = (iso: string) => { const m = Math.max(0, Math.round((Date.now() - Date.parse(iso)) / 60000)); return m < 60 ? `${m} min` : m < 1440 ? `${Math.round(m / 60)} h` : `${Math.round(m / 1440)} d`; };

/** "Meu dia": o que o vendedor precisa fazer agora — conversas esperando, chamadas perdidas e orçamentos para cobrar. */
export default function MyDayPanel() {
  const { user } = useAuth();
  const navigate = useNavigate();
  const [loading, setLoading] = useState(true);
  const [convs, setConvs] = useState<any[]>([]);
  const [missed, setMissed] = useState<any[]>([]);
  const [quotes, setQuotes] = useState<any[]>([]);

  const load = useCallback(async () => {
    if (!user) return;
    setLoading(true);
    try {
      const [c, m, q] = await Promise.all([
        db.from("whatsapp_conversations").select("id,contact_name,contact_phone,last_message_at,last_message_preview,unread_count").eq("assigned_to", user.id).eq("status", "open").gt("unread_count", 0).order("last_message_at", { ascending: true }).limit(20),
        db.from("nexuspro_telephony_call_sessions").select("id,remote_party,started_at").eq("assigned_user_id", user.id).eq("direction", "inbound").eq("status", "missed").gte("started_at", new Date(Date.now() - 3 * 86400000).toISOString()).order("started_at", { ascending: false }).limit(20),
        db.from("pdv_orders").select("id,customer_name,customer_phone,total_value,created_at").eq("seller_id", user.id).in("status", ["sent", "awaiting_payment"]).lt("created_at", new Date(Date.now() - 2 * 86400000).toISOString()).gte("created_at", new Date(Date.now() - 30 * 86400000).toISOString()).order("total_value", { ascending: false }).limit(20),
      ]);
      setConvs(c.data || []); setMissed(m.data || []); setQuotes(q.data || []);
    } finally { setLoading(false); }
  }, [user]);
  useEffect(() => { void load(); }, [load]);

  if (loading) return <div className="flex justify-center p-10"><Loader2 className="h-6 w-6 animate-spin" /></div>;
  const empty = !convs.length && !missed.length && !quotes.length;
  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between"><p className="text-sm text-muted-foreground">O que está pendente com você agora.</p><Button size="sm" variant="outline" onClick={() => void load()}>Atualizar</Button></div>
      {empty && <Card><CardContent className="p-6 text-sm">Tudo em dia por aqui. 🎉</CardContent></Card>}
      {convs.length > 0 && <Card><CardHeader><CardTitle className="text-base">Clientes esperando resposta <Badge variant="destructive" className="ml-2">{convs.length}</Badge></CardTitle></CardHeader><CardContent className="space-y-2">
        {convs.map((c) => <div key={c.id} className="flex items-center justify-between gap-2 rounded-md border p-2 text-sm"><div className="min-w-0"><p className="font-medium truncate">{c.contact_name || c.contact_phone}</p><p className="truncate text-xs text-muted-foreground">{c.last_message_preview}</p></div><div className="flex items-center gap-2"><Badge variant="outline">há {ago(c.last_message_at)}</Badge><Button size="sm" onClick={() => navigate("/vendas?tab=atendimento")}>Abrir</Button></div></div>)}
      </CardContent></Card>}
      {missed.length > 0 && <Card><CardHeader><CardTitle className="text-base">Chamadas perdidas (3 dias) <Badge variant="secondary" className="ml-2">{missed.length}</Badge></CardTitle></CardHeader><CardContent className="space-y-2">
        {missed.map((c) => <div key={c.id} className="flex items-center justify-between gap-2 rounded-md border p-2 text-sm"><span>{c.remote_party || "Número privado"} · há {ago(c.started_at)}</span>{c.remote_party && <Button size="sm" variant="outline" onClick={() => navigate("/vendas?tab=chamadas")}>Retornar</Button>}</div>)}
      </CardContent></Card>}
      {quotes.length > 0 && <Card><CardHeader><CardTitle className="text-base">Orçamentos para cobrar <Badge variant="secondary" className="ml-2">{quotes.length}</Badge></CardTitle></CardHeader><CardContent className="space-y-2">
        {quotes.map((q) => <div key={q.id} className="flex items-center justify-between gap-2 rounded-md border p-2 text-sm"><span>{q.customer_name || q.customer_phone} · {brl(q.total_value)} · há {ago(q.created_at)}</span><Button size="sm" variant="outline" onClick={() => navigate("/vendas?tab=cobrar-orcamentos")}>Cobrar</Button></div>)}
      </CardContent></Card>}
    </div>
  );
}
