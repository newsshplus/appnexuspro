import { startLoading, useOnDataChanged } from "@/lib/data-refresh";
import { useCallback, useEffect, useMemo, useState } from "react";
import { useNavigate } from "react-router-dom";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/hooks/useAuth";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { WhatsAppSendModal } from "@/components/WhatsAppSendModal";
import ReasonsToTalk from "@/components/ReasonsToTalk";
import CoverDay from "@/components/CoverDay";
import RecoveryLeads from "@/components/RecoveryLeads";
import { usePortfolio } from "@/hooks/useRecovery";
import { pendingMissed } from "@/lib/my-day";
import { phoneTail } from "@/lib/customer360";
import { dayQueue, learnQuotes, portfolio, quoteChance, type DayItem, type QuoteCase } from "@/lib/intelligence/portfolio";
import { Loader2 } from "lucide-react";
import { toast } from "sonner";

const db = supabase as any;
const brl = (v: number | null) => (v ?? 0).toLocaleString("pt-BR", { style: "currency", currency: "BRL" });
const ago = (iso: string) => { const m = Math.max(0, Math.round((Date.now() - Date.parse(iso)) / 60000)); return m < 60 ? `${m} min` : m < 1440 ? `${Math.round(m / 60)} h` : `${Math.round(m / 1440)} d`; };
const Row = ({ title, sub, children }: { title: string; sub?: string; children?: React.ReactNode }) => (
  <div className="flex items-center justify-between gap-2 rounded-md border p-2 text-sm"><div className="min-w-0"><p className="font-medium break-words">{title}</p>{sub && <p className="line-clamp-2 break-words text-xs text-muted-foreground">{sub}</p>}</div><div className="flex shrink-0 items-center gap-1">{children}</div></div>);
const Block = ({ title, count, urgent, children }: { title: string; count: number; urgent?: boolean; children: React.ReactNode }) => count === 0 ? null : (
  <Card><CardHeader className="p-4 pb-2"><CardTitle className="text-base">{title} <Badge variant={urgent ? "destructive" : "secondary"} className="ml-2">{count}</Badge></CardTitle></CardHeader><CardContent className="space-y-2 p-4 pt-0">{children}</CardContent></Card>);

/** "Meu dia": conversas esperando, chamadas a retornar, tarefas do CRM e orçamentos para cobrar, com a ação na própria linha. */
export default function MyDayPanel() {
  const { user } = useAuth();
  const navigate = useNavigate();
  const [loading, setLoading] = useState(true);
  const [convs, setConvs] = useState<any[]>([]);
  const [missed, setMissed] = useState<any[]>([]);
  const [quotes, setQuotes] = useState<any[]>([]);
  const [tasks, setTasks] = useState<any[]>([]);
  const [failed, setFailed] = useState<string[]>([]);
  const [target, setTarget] = useState<any>(null);

  const [past, setPast] = useState<QuoteCase[]>([]);
  const [view, setView] = useState<"fila" | "assunto">("fila");
  const [show, setShow] = useState(15);
  const { recovery, rows, model } = usePortfolio();

  const load = useCallback(async () => {
    if (!user) return;
    setLoading(startLoading());
    const since = new Date(Date.now() - 3 * 86400000).toISOString(), endOfDay = new Date(); endOfDay.setHours(23, 59, 59, 999);
    const calls = () => db.from("nexuspro_telephony_call_sessions").select("id,remote_party,started_at,status");
    const problems: string[] = [];
    // Uma consulta que falha não pode virar "tudo em dia": o nome dela aparece no aviso.
    const read = async (name: string, q: PromiseLike<any>) => { try { const r = await q; if (r.error) throw r.error; return r.data || []; } catch { problems.push(name); return []; } };
    const [c, m, all, q, t, old] = await Promise.all([
      read("conversas", db.from("whatsapp_conversations").select("id,contact_name,contact_phone,last_message_at,last_message_preview,unread_count").eq("assigned_to", user.id).eq("status", "open").gt("unread_count", 0).order("last_message_at", { ascending: true }).limit(20)),
      read("chamadas", calls().eq("assigned_user_id", user.id).eq("direction", "inbound").eq("status", "missed").gte("started_at", since).order("started_at", { ascending: false }).limit(50)),
      read("retornos", calls().neq("status", "missed").gte("started_at", since).order("started_at", { ascending: false }).limit(500)),
      read("orçamentos", db.from("pdv_orders").select("id,customer_name,customer_phone,total_value,created_at,payment_link").eq("seller_id", user.id).in("status", ["sent", "awaiting_payment"]).lt("created_at", new Date(Date.now() - 2 * 86400000).toISOString()).gte("created_at", new Date(Date.now() - 30 * 86400000).toISOString()).order("total_value", { ascending: false }).limit(20)),
      read("tarefas", db.from("crm_tasks").select("id,title,description,priority,due_at,crm_contacts(full_name,phone,email)").eq("owner_user_id", user.id).in("status", ["pending", "in_progress"]).or(`due_at.is.null,due_at.lte.${endOfDay.toISOString()}`).order("due_at", { ascending: true, nullsFirst: false }).limit(30)),
      read("histórico de orçamentos", db.from("pdv_orders").select("created_at,paid_at,status,total_value").neq("status", "draft").gte("created_at", new Date(Date.now() - 365 * 86400000).toISOString()).order("created_at", { ascending: false }).limit(1000)),
    ]);
    setPast(old);
    setConvs(c); setMissed(pendingMissed(m, all)); setQuotes(q); setTasks(t); setFailed([...new Set(problems)]); setLoading(false);
  }, [user]);
  useEffect(() => { void load(); }, [load]);
  useOnDataChanged(load);

  const finish = async (id: string) => {
    const { data, error } = await db.from("crm_tasks").update({ status: "done", completed_at: new Date().toISOString() }).eq("id", id).select("id");
    if (error || !data?.length) toast.error("Não foi possível concluir a tarefa."); else setTasks((x) => x.filter((t) => t.id !== id));
  };
  const chase = (q: any) => {
    const f = (q.customer_name || "").trim().split(/\s+/)[0];
    setTarget({ kind: "quote", id: q.id, name: q.customer_name || "Cliente", phone: q.customer_phone || "", message: `Olá${f ? `, ${f}` : ""}! Conseguiu ver o orçamento de ${brl(q.total_value)} que enviamos?${q.payment_link ? `\n\nSe quiser fechar, é só pelo link: ${q.payment_link}` : ""}\n\nPosso ajudar com alguma dúvida?` });
  };

  // Quanto cada cliente deve render em 30 dias, para ordenar a fila. Quem não tem histórico fica sem valor, sem chute.
  const worth = useMemo(() => { const m = new Map<string, number>(); if (rows) for (const c of portfolio(rows, model).clients.values()) { const t = phoneTail(c.phone); if (t.length === 8 && c.expected) m.set(t, Math.max(m.get(t) || 0, c.expected)); } return m; }, [rows, model]);
  const queue = useMemo(() => {
    const quoteModel = learnQuotes(past), of = (p: unknown) => worth.get(phoneTail(p)) ?? null;
    const busy = new Set([...quotes.map((q) => phoneTail(q.customer_phone)), ...tasks.map((t) => phoneTail(t.crm_contacts?.phone))].filter((t) => t.length === 8)), mails = new Set(tasks.map((t) => String(t.crm_contacts?.email || "").trim().toLowerCase()).filter(Boolean));
    const items: DayItem<any>[] = [
      ...convs.map((c) => ({ kind: "conversa" as const, id: c.id, at: c.last_message_at, expected: of(c.contact_phone), data: c })),
      ...missed.map((c) => ({ kind: "chamada" as const, id: c.id, at: c.started_at, expected: of(c.remote_party), data: c })),
      ...tasks.map((t) => ({ kind: "tarefa" as const, id: t.id, at: t.due_at || "9999", dated: !!t.due_at, expected: of(t.crm_contacts?.phone), data: t })),
      ...quotes.map((q) => { const p = quoteChance(quoteModel, q); return { kind: "orcamento" as const, id: q.id, at: q.created_at, expected: p === null ? null : p * (Number(q.total_value) || 0), data: q }; }),
      // O mesmo cliente não aparece duas vezes: tarefa ou orçamento aberto vale por ele.
      ...recovery.leads.filter((l) => !busy.has(phoneTail(l.phone)) && !mails.has(l.email)).slice(0, 30).map((l) => ({ kind: "lead" as const, id: l.key, at: "", expected: l.expected || null, data: l })),
    ];
    return dayQueue(items);
  }, [convs, missed, tasks, quotes, past, worth, recovery.leads]);

  if (loading) return <div className="flex justify-center p-10"><Loader2 className="h-6 w-6 animate-spin" /></div>;
  const money = (v?: number | null) => (v && v >= 1 ? ` · deve render ${brl(v)}` : "");
  const convRow = (c: any, v?: number | null) => <Row key={c.id} title={c.contact_name || c.contact_phone} sub={`Esperando resposta há ${ago(c.last_message_at)}${money(v)} · ${c.last_message_preview || ""}`}><Button size="sm" onClick={() => navigate(`/vendas?tab=atendimento&conversa=${c.id}`)}>Responder</Button></Row>;
  const callRow = (c: any, v?: number | null) => <Row key={c.id} title={c.remote_party || "Número privado"} sub={`Chamada perdida há ${ago(c.started_at)}${c.times > 1 ? ` · ligou ${c.times} vezes` : ""}${money(v)}`}>{c.remote_party && <Button size="sm" variant="outline" onClick={() => navigate(`/vendas?tab=chamadas&ligar=${encodeURIComponent(c.remote_party)}`)}>Retornar</Button>}</Row>;
  const taskRow = (t: any, v?: number | null) => { const late = t.due_at && new Date(t.due_at).toDateString() !== new Date().toDateString(); return (
    <Row key={t.id} title={t.title} sub={[t.crm_contacts?.full_name, t.due_at ? (late ? `atrasada há ${ago(t.due_at)}` : "para hoje") : "sem data", t.description].filter(Boolean).join(" · ") + money(v)}>
      {t.crm_contacts?.phone && <Button size="sm" variant="outline" onClick={() => setTarget({ kind: "task", id: t.id, name: t.crm_contacts.full_name, phone: t.crm_contacts.phone, message: "" })}>Chamar</Button>}
      <Button size="sm" variant="ghost" onClick={() => void finish(t.id)}>Concluir</Button></Row>); };
  const quoteRow = (q: any, v?: number | null) => <Row key={q.id} title={`${q.customer_name || q.customer_phone || "Cliente"} · ${brl(q.total_value)}`} sub={`Orçamento de ${ago(q.created_at)} atrás${money(v)}`}><Button size="sm" variant="outline" disabled={!q.customer_phone} onClick={() => chase(q)}>Cobrar</Button></Row>;
  const empty = !convs.length && !missed.length && !quotes.length && !tasks.length && !recovery.loading && !recovery.error && !recovery.leads.length;
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2"><p className="text-sm text-muted-foreground">{view === "fila" ? "Primeiro quem espera resposta, depois o que tem data marcada, depois o que mais deve render." : "O que está pendente com você agora."}</p>
        <div className="flex gap-2"><Button size="sm" variant="outline" onClick={() => setView(view === "fila" ? "assunto" : "fila")}>{view === "fila" ? "Ver por assunto" : "Ver em fila"}</Button><Button size="sm" variant="outline" onClick={() => void load()}>Atualizar</Button></div></div>
      {failed.length > 0 && <p className="text-sm text-amber-600">Não foi possível ler: {failed.join(", ")}. A lista pode estar incompleta.</p>}
      {empty && !failed.length && <Card><CardContent className="p-6 text-sm">Tudo em dia por aqui. 🎉</CardContent></Card>}
      <CoverDay />
      {view === "fila" ? <>
        {queue.slice(0, show).map((i) => <div key={`${i.kind}-${i.id}`}>{i.kind === "conversa" ? convRow(i.data, i.expected) : i.kind === "chamada" ? callRow(i.data, i.expected) : i.kind === "tarefa" ? taskRow(i.data, i.expected) : i.kind === "orcamento" ? quoteRow(i.data, i.expected) : <RecoveryLeads leads={[i.data]} register={recovery.register} showSeller={recovery.isAdmin} />}</div>)}
        {queue.length > show && <Button size="sm" variant="outline" className="w-full" onClick={() => setShow((n) => n + 15)}>Mostrar mais ({queue.length - show})</Button>}
      </> : <>
        <Block title="Clientes esperando resposta" count={convs.length} urgent>{convs.map((c) => convRow(c))}</Block>
        <Block title="Chamadas para retornar" count={missed.length} urgent>{missed.map((c) => callRow(c))}</Block>
        <Block title="Tarefas de hoje" count={tasks.length}>{tasks.map((x) => taskRow(x))}</Block>
        <Block title="Orçamentos para cobrar" count={quotes.length}>{quotes.map((q) => quoteRow(q))}</Block>
      </>}
      {recovery.loading && <p className="text-xs text-muted-foreground">Calculando clientes para recuperar…</p>}
      {recovery.error && <p className="text-sm text-amber-600">Não foi possível calcular os clientes para recuperar.</p>}
      <Block title="Clientes para recuperar" count={view === "fila" ? 0 : recovery.leads.length}>
        <RecoveryLeads leads={recovery.leads.slice(0, 5)} register={recovery.register} showSeller={recovery.isAdmin} />
        {recovery.leads.length > 5 && <Button size="sm" variant="outline" onClick={() => navigate("/vendas?tab=inteligencia&painel=recuperacao")}>Ver todos e o resultado</Button>}
      </Block>
      <ReasonsToTalk />
      <WhatsAppSendModal analysis={target?.kind === "quote" ? "orcamento" : "outro"} open={!!target} onOpenChange={(o) => !o && setTarget(null)} contactName={target?.name || ""} contactPhone={target?.phone || ""} defaultMessage={target?.message || ""} onSuccess={() => { if (target?.kind === "quote") setQuotes((x) => x.filter((q) => q.id !== target.id)); setTarget(null); }} />
    </div>
  );
}
