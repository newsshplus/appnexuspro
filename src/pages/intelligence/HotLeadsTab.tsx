import { useEffect, useMemo, useState } from "react";
import { Flame, MessageCircle, RefreshCw } from "lucide-react";
import { Card } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/hooks/useAuth";
import { toast } from "sonner";
import { INTENT_RE, scoreLead, type LeadScore } from "@/lib/intelligence/leadScore";
import { WhatsAppSendModal } from "@/components/WhatsAppSendModal";
import { Empty, Kpi, Loading, READ_OK, ReadFailed, ReadPartial, brl, fetchAll, must, soft, type ReadState } from "./shared";

interface Row { id: string; name: string; phone: string; preview: string; value: number; s: LeadScore }
const TONE = { quente: "bg-rose-500/15 text-rose-600", morno: "bg-amber-500/15 text-amber-600", frio: "bg-muted text-muted-foreground" } as const;
const tail = (p: string) => String(p || "").replace(/\D/g, "").slice(-8);

/** Leads quentes: nota 0–100 das conversas abertas de WhatsApp (recência, interesse de compra, proposta em aberto, espera). */
export default function HotLeadsTab() {
  const { user, isAdmin } = useAuth();
  const [rows, setRows] = useState<Row[]>([]);
  const [loading, setLoading] = useState(true);
  const [mine, setMine] = useState(!isAdmin);
  const [tick, setTick] = useState(0), retry = () => setTick((n) => n + 1);
  const [read, setRead] = useState<ReadState>(READ_OK);
  const [target, setTarget] = useState<Row | null>(null);

  useEffect(() => {
    let alive = true;
    (async () => {
      setLoading(true); const parts: string[] = [];
      try {
        const since = new Date(Date.now() - 7 * 86400000).toISOString();
        let q = (supabase as any).from("whatsapp_conversations").select("id, contact_name, contact_phone, last_message_preview, assigned_to")
          .eq("status", "open").gte("last_message_at", since).order("last_message_at", { ascending: false }).limit(300);
        if (mine && user?.id) q = q.eq("assigned_to", user.id);
        const list = await must<any>(q);
        const msgs: any[] = [];
        for (let i = 0; i < list.length; i += 100) {
          const ids = list.slice(i, i + 100).map((c: any) => c.id);
          msgs.push(...await fetchAll((a, b) => (supabase as any).from("whatsapp_messages").select("conversation_id, direction, content, created_at, sent_by").in("conversation_id", ids).gte("created_at", since).range(a, b), 6000));
        }
        const quotes = await soft<any>(parts, "orçamentos em aberto", must<any>((supabase as any).from("pdv_orders").select("customer_phone, total_value").in("status", ["awaiting_payment", "sent"]).gte("created_at", new Date(Date.now() - 14 * 86400000).toISOString()).limit(1000)));
        const quoteBy = new Map<string, number>();
        quotes.forEach((o: any) => { const t = tail(o.customer_phone); if (t.length === 8) quoteBy.set(t, (quoteBy.get(t) || 0) + Number(o.total_value || 0)); });
        const byConv = new Map<string, any[]>();
        msgs.forEach((m) => { if (!byConv.has(m.conversation_id)) byConv.set(m.conversation_id, []); byConv.get(m.conversation_id)!.push(m); });
        const out: Row[] = list.map((c: any) => {
          const ms = (byConv.get(c.id) || []).sort((a, b) => a.created_at.localeCompare(b.created_at));
          const ins = ms.filter((m) => m.direction === "in"), outs = ms.filter((m) => m.direction === "out");
          const value = quoteBy.get(tail(c.contact_phone)) || 0;
          const s = scoreLead({
            lastInboundAt: ins.length ? ins[ins.length - 1].created_at : null, lastOutboundAt: outs.length ? outs[outs.length - 1].created_at : null,
            inboundCount: ins.length, intentHits: ins.filter((m) => INTENT_RE.test(String(m.content || ""))).length, openQuoteValue: value, humanReplied: outs.some((m) => m.sent_by),
          });
          return { id: c.id, name: c.contact_name || c.contact_phone, phone: c.contact_phone, preview: c.last_message_preview || "", value, s };
        }).filter((r: Row) => r.s.score > 0).sort((a: Row, b: Row) => b.s.score - a.s.score);
        if (alive) { setRows(out); setRead({ failed: false, parts }); }
      } catch (e: any) { if (!alive) return; setRead({ failed: true, parts: [] }); toast.error("Erro ao calcular leads quentes: " + (e?.message || e)); }
      finally { if (alive) setLoading(false); }
    })();
    return () => { alive = false; };
  }, [mine, user?.id, tick]);

  const hot = useMemo(() => rows.filter((r) => r.s.label === "quente"), [rows]);
  return (
    <div className="p-3 sm:p-6 space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-lg font-black flex items-center gap-2"><Flame className="h-5 w-5 text-rose-600" /> Leads quentes no WhatsApp</h2>
          <p className="text-xs text-muted-foreground">Conversas abertas dos últimos 7 dias ordenadas pela chance de fechar agora. Comece pelo topo.</p>
        </div>
        <div className="flex gap-2">
          {isAdmin && <Button size="sm" variant="outline" onClick={() => setMine(!mine)}>{mine ? "Ver todos" : "Só os meus"}</Button>}
          <Button size="sm" variant="outline" onClick={() => setTick(tick + 1)}><RefreshCw className="h-3.5 w-3.5" /></Button>
        </div>
      </div>
      {!loading && !read.failed && <ReadPartial parts={read.parts} onRetry={retry} />}
      {loading ? <Loading /> : read.failed ? <ReadFailed onRetry={retry} /> : rows.length === 0 ? <Empty>Sem conversas abertas recentes.</Empty> : (
        <>
          <div className="grid grid-cols-2 gap-3 lg:grid-cols-3">
            <Kpi icon={Flame} label="Quentes" value={hot.length} tone="text-rose-600" />
            <Kpi icon={MessageCircle} label="Conversas analisadas" value={rows.length} />
            <Kpi icon={Flame} label="Valor em propostas dos quentes" value={brl(hot.reduce((a, r) => a + r.value, 0))} />
          </div>
          <div className="space-y-2">
            {rows.slice(0, 60).map((r) => (
              <Card key={r.id} className="flex items-start justify-between gap-3 p-3">
                <div className="min-w-0">
                  <p className="font-bold text-sm">{r.name} <Badge className={TONE[r.s.label]}>{r.s.label} · {r.s.score}</Badge></p>
                  <p className="truncate text-xs text-muted-foreground">{r.preview}</p>
                  <p className="text-[11px]">{r.s.reasons.join(" · ") || "sem sinais fortes"}{r.value > 0 ? ` · proposta ${brl(r.value)}` : ""}</p>
                </div>
                <Button size="sm" variant="outline" className="shrink-0" onClick={() => setTarget(r)}>Chamar</Button>
              </Card>))}
          </div>
        </>
      )}
      <WhatsAppSendModal analysis="quente" open={!!target} onOpenChange={(o) => !o && setTarget(null)} contactName={target?.name || ""} contactPhone={target?.phone || ""} defaultMessage="" onSuccess={() => setTarget(null)} />
    </div>
  );
}
