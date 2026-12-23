import { useDataVersion } from "@/lib/data-refresh";
import { useEffect, useMemo, useState } from "react";
import { Filter, MessageCircle, Timer, TrendingUp, Hourglass } from "lucide-react";
import { Card } from "@/components/ui/card";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/hooks/useAuth";
import { toast } from "sonner";
import { conversationResponses, fmtMinutes, median, type Msg } from "@/lib/intelligence/responseTimes";
import { buildJourneys, stageFunnel, type FunnelConv, type FunnelOrder, type Journey } from "@/lib/intelligence/stageFunnel";
import { WhatsAppSendModal } from "@/components/WhatsAppSendModal";
import { Button } from "@/components/ui/button";
import { Empty, Kpi, Loading, READ_OK, ReadFailed, ReadPartial, brl, fetchAll, must, pct, soft, type ReadState } from "./shared";

const MAX_MSGS = 30000;
interface Order extends FunnelOrder { customer_name: string | null; seller_name: string | null; sent_via_whatsapp_at: string | null; source: string }

/** #1 — Funil WhatsApp → proposta → pago, com tempo de resposta por vendedor. */
export default function FunnelTab() {
  const { isAdmin, user } = useAuth();
  const [days, setDays] = useState(30);
  const [msgs, setMsgs] = useState<Msg[]>([]);
  const [convs, setConvs] = useState<FunnelConv[]>([]);
  const [openStage, setOpenStage] = useState<number | null>(null);
  const [target, setTarget] = useState<Journey | null>(null);
  const [orders, setOrders] = useState<Order[]>([]);
  const [names, setNames] = useState<Record<string, string>>({});
  const [loading, setLoading] = useState(true);
  const [read, setRead] = useState<ReadState>(READ_OK);
  const [again, setAgain] = useState(0), retry = () => setAgain((n) => n + 1);
  const live = useDataVersion();
  const [reasons, setReasons] = useState<Record<string, string>>({});

  useEffect(() => {
    let alive = true;
    (async () => {
      setLoading(live.start()); const parts: string[] = [];
      try {
        const since = new Date(Date.now() - days * 86400000).toISOString();
        const [m, o, p, c] = await Promise.all([
          fetchAll<Msg>((a, b) => (supabase as any).from("whatsapp_messages").select("conversation_id, direction, created_at, sent_by").gte("created_at", since).order("created_at", { ascending: false }).order("id").range(a, b), MAX_MSGS),
          must<Order>((supabase as any).from("pdv_orders").select("id, whatsapp_conversation_id, customer_phone, customer_name, created_at, seller_id, seller_name, total_value, status, sent_via_whatsapp_at, source").gte("created_at", since).limit(5000)),
          soft<any>(parts, "nomes dos vendedores", must<any>((supabase as any).from("profiles").select("id, full_name, display_name, email").limit(500))),
          fetchAll<FunnelConv>((a, b) => (supabase as any).from("whatsapp_conversations").select("id, contact_phone, contact_name").gte("last_message_at", since).order("id").range(a, b)),
        ]);
        if (!alive) return;
        setRead({ failed: false, parts }); setMsgs(m); setOrders(o); setConvs(c); setOpenStage(null);
        try { // motivo de perda é opcional (coluna criada por docs/ESCADA_E_PERDAS.sql)
          const { data: lr } = await (supabase as any).from("pdv_orders").select("id, lost_reason").not("lost_reason", "is", null).gte("created_at", since).limit(5000);
          setReasons(Object.fromEntries((lr || []).map((x: any) => [x.id, x.lost_reason])));
        } catch { setReasons({}); }
        setNames(Object.fromEntries(p.map((x: any) => [x.id, x.full_name || x.display_name || x.email || "Vendedor"])));
      } catch (e: any) { if (!alive) return; setRead({ failed: true, parts: [] }); toast.error("Erro ao montar o funil: " + (e?.message || e)); }
      finally { if (alive) setLoading(false); }
    })();
    return () => { alive = false; };
  }, [days, live.version, again]);

  const resp = useMemo(() => conversationResponses(msgs), [msgs]);
  const scoped = useMemo(() => (isAdmin ? resp : resp.filter((r) => r.repliedBy === user?.id || r.repliedBy == null)), [resp, isAdmin, user?.id]);
  const scopedOrders = useMemo(() => (isAdmin ? orders : orders.filter((o) => o.seller_id === user?.id)), [orders, isAdmin, user?.id]);

  const answered = scoped.filter((r) => r.responseMinutes != null);
  const fast = answered.filter((r) => (r.responseMinutes as number) <= 5);
  const unanswered = scoped.filter((r) => r.responseMinutes == null && (r.unansweredMinutes ?? 0) > 60);
  const medianResp = median(answered.map((r) => r.responseMinutes as number));
  const paid = scopedOrders.filter((o) => o.status === "paid");
  const paidValue = paid.reduce((a, o) => a + Number(o.total_value || 0), 0);

  const funnel = useMemo(() => {
    const all = buildJourneys(msgs, convs, orders);
    return stageFunnel(isAdmin ? all : all.filter((j) => j.repliedBy === user?.id || j.sellerIds.includes(user?.id || "") || (j.repliedBy == null && !j.sellerIds.length)));
  }, [msgs, convs, orders, isAdmin, user?.id]);
  const stalled = scopedOrders.filter((o) => (o.status === "sent" || o.status === "awaiting_payment") && Date.now() - new Date(o.created_at).getTime() > 3 * 86400000 && !reasons[o.id]).slice(0, 15);
  const reasonRank = useMemo(() => {
    const m = new Map<string, { n: number; value: number }>();
    scopedOrders.forEach((o) => { const r = reasons[o.id]; if (!r) return; const x = m.get(r) || { n: 0, value: 0 }; x.n++; x.value += Number(o.total_value || 0); m.set(r, x); });
    return [...m.entries()].sort((a, b) => b[1].n - a[1].n);
  }, [scopedOrders, reasons]);
  const setReason = async (id: string, reason: string) => {
    const { error } = await (supabase as any).from("pdv_orders").update({ lost_reason: reason, lost_at: new Date().toISOString() }).eq("id", id);
    if (error) return toast.error("Não foi possível salvar o motivo. Rodou o SQL de perdas?");
    setReasons((r) => ({ ...r, [id]: reason }));
  };

  const bySeller = useMemo(() => {
    const m = new Map<string, { name: string; mins: number[]; fast: number; unanswered: number; proposals: number; paid: number; value: number }>();
    const get = (id: string, name?: string | null) => {
      if (!m.has(id)) m.set(id, { name: name || names[id] || "Vendedor", mins: [], fast: 0, unanswered: 0, proposals: 0, paid: 0, value: 0 });
      return m.get(id)!;
    };
    answered.forEach((r) => { if (!r.repliedBy) return; const s = get(r.repliedBy); s.mins.push(r.responseMinutes as number); if ((r.responseMinutes as number) <= 5) s.fast++; });
    scopedOrders.forEach((o) => { if (!o.seller_id) return; const s = get(o.seller_id, o.seller_name); s.proposals++; if (o.status === "paid") { s.paid++; s.value += Number(o.total_value || 0); } });
    return [...m.entries()].map(([id, s]) => ({ id, ...s, median: median(s.mins) })).sort((a, b) => b.value - a.value);
  }, [answered, scopedOrders, names]);

  return (
    <div className="p-3 sm:p-6 space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-lg font-black flex items-center gap-2"><Filter className="h-5 w-5 text-primary" /> Funil: conversa → proposta → pago</h2>
          <p className="text-xs text-muted-foreground">Em que etapa os clientes param, quem são e quanto tempo levamos para responder.</p>
        </div>
        <div className="flex gap-2">{[7, 30, 90].map((d) => <button key={d} onClick={() => setDays(d)} className={`h-8 px-3 text-xs rounded border ${days === d ? "bg-primary text-primary-foreground" : "bg-background"}`}>{d} dias</button>)}</div>
      </div>

      {!loading && !read.failed && <ReadPartial parts={read.parts} onRetry={retry} />}
      {loading ? <Loading /> : read.failed ? <ReadFailed onRetry={retry} /> : scoped.length === 0 && scopedOrders.length === 0 ? <Empty>Sem conversas ou propostas no período.</Empty> : (
        <>
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
            <Kpi icon={Timer} label="Tempo mediano de resposta" value={fmtMinutes(medianResp)} sub={`${answered.length} conversas respondidas`} />
            <Kpi icon={MessageCircle} label="Respondidas em até 5 min" value={answered.length ? pct((fast.length / answered.length) * 100) : "—"} sub={`${fast.length} de ${answered.length}`} tone="text-emerald-600" />
            <Kpi icon={Hourglass} label="Sem resposta há +1h" value={unanswered.length} sub="clientes esperando agora" tone={unanswered.length ? "text-rose-600" : ""} />
            <Kpi icon={TrendingUp} label="Pago no período" value={brl(paidValue)} sub={`${paid.length} propostas · ticket ${brl(paid.length ? paidValue / paid.length : 0)}`} />
          </div>

          <Card className="p-3 space-y-3">
            {funnel.stages.map((f, i) => (
              <div key={f.label} className="text-xs space-y-1">
                <div className="flex flex-wrap justify-between gap-x-2"><span>{f.label}{funnel.worst === i && <b className="ml-2 rounded bg-rose-500/15 px-1.5 py-0.5 text-rose-600">Onde mais se perde</b>}</span><span className="font-mono">{f.n}{f.rate != null && <span className="text-muted-foreground"> · {pct(f.rate)} da etapa anterior</span>}</span></div>
                <div className="h-2.5 rounded bg-muted overflow-hidden"><div className="h-full bg-primary" style={{ width: `${(f.n / (funnel.stages[0].n || 1)) * 100}%`, opacity: 1 - i * 0.12 }} /></div>
                {i < 4 && f.stopped.length > 0 && <button type="button" className="text-primary font-semibold" onClick={() => setOpenStage(openStage === i ? null : i)}>{openStage === i ? "Esconder" : `Ver ${f.stopped.length} que pararam aqui`}</button>}
                {openStage === i && <div className="divide-y rounded-md border">{f.stopped.slice(0, 20).map((j) => (
                  <div key={j.key} className="flex items-center justify-between gap-2 p-2"><span className="min-w-0"><b className="break-words">{j.name}</b><span className="block text-muted-foreground">última mensagem em {new Date(j.lastAt).toLocaleDateString("pt-BR")}{j.value > 0 && ` · proposta ${brl(j.value)}`}</span></span>
                    {j.phone && <Button size="sm" variant="outline" className="h-7 shrink-0 text-xs" onClick={() => setTarget(j)}>Chamar</Button>}</div>))}
                  {f.stopped.length > 20 && <p className="p-2 text-muted-foreground">Mostrando 20 de {f.stopped.length}.</p>}</div>}
              </div>
            ))}
            <p className="text-[11px] text-muted-foreground">Cada cliente conta uma vez, mesmo se falou no número oficial e no direto. Entra a proposta feita no sistema depois do contato, ligada pela conversa ou pelo telefone. Da 1ª mensagem até a proposta: {fmtMinutes(funnel.medianProposal)} na metade dos casos.{msgs.length >= MAX_MSGS && ` O período passou de ${MAX_MSGS.toLocaleString("pt-BR")} mensagens: considera só as mais recentes.`}</p>
          </Card>

          {(stalled.length > 0 || reasonRank.length > 0) && (
            <Card className="p-3 space-y-3">
              <h3 className="text-sm font-black">Por que as propostas não fecharam?</h3>
              {reasonRank.length > 0 && <div className="flex flex-wrap gap-2 text-xs">{reasonRank.map(([r, v]) => <span key={r} className="rounded-md bg-muted px-2 py-1"><b>{r}</b> · {v.n} proposta(s) · {brl(v.value)}</span>)}</div>}
              {stalled.length > 0 && <p className="text-[11px] text-muted-foreground">Propostas paradas há mais de 3 dias. Marque o motivo para o sistema mostrar onde você mais perde:</p>}
              {stalled.map((o) => (
                <div key={o.id} className="flex flex-wrap items-center justify-between gap-2 text-xs">
                  <span>{o.customer_name || "Cliente"} · {brl(Number(o.total_value || 0))} · {new Date(o.created_at).toLocaleDateString("pt-BR")}</span>
                  <select className="h-7 rounded border bg-background px-2" defaultValue="" onChange={(e) => e.target.value && void setReason(o.id, e.target.value)}>
                    <option value="">Motivo…</option>
                    {["Preço", "Prazo ou frete", "Foi para o concorrente", "Sem estoque", "Cliente sumiu", "Desistiu da compra", "Outro"].map((r) => <option key={r} value={r}>{r}</option>)}
                  </select>
                </div>))}
            </Card>
          )}

          {isAdmin && bySeller.length > 0 && (
            <Card className="overflow-x-auto">
              <table className="w-full text-xs">
                <thead className="text-left text-muted-foreground border-b"><tr><th className="p-2">Vendedor</th><th className="p-2 text-right">Resp. mediana</th><th className="p-2 text-right">≤ 5 min</th><th className="p-2 text-right">Propostas</th><th className="p-2 text-right">Pagas</th><th className="p-2 text-right">Conversão</th><th className="p-2 text-right">Pago</th></tr></thead>
                <tbody>
                  {bySeller.map((s) => (
                    <tr key={s.id} className="border-b last:border-0">
                      <td className="p-2 font-bold">{s.name}</td>
                      <td className="p-2 text-right">{fmtMinutes(s.median)}</td>
                      <td className="p-2 text-right">{s.mins.length ? pct((s.fast / s.mins.length) * 100) : "—"}</td>
                      <td className="p-2 text-right">{s.proposals}</td>
                      <td className="p-2 text-right">{s.paid}</td>
                      <td className="p-2 text-right">{s.proposals ? pct((s.paid / s.proposals) * 100) : "—"}</td>
                      <td className="p-2 text-right font-mono">{brl(s.value)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </Card>
          )}
        </>
      )}
      <WhatsAppSendModal analysis="funil" open={!!target} onOpenChange={(o) => !o && setTarget(null)} contactName={target?.name || ""} contactPhone={target?.phone || ""} defaultMessage="" onSuccess={() => setTarget(null)} />
    </div>
  );
}
