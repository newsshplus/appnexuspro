import { useMemo, useState } from "react";
import { CalendarClock, Download, FileUp, HandCoins, Plus, TriangleAlert, Wallet } from "lucide-react";
import { toast } from "sonner";
import DebtorCard, { PayTitle } from "@/components/DebtorCard";
import { ImportTitles, NewTitles } from "@/components/ReceivableForms";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { useAuth } from "@/hooks/useAuth";
import { useReceivables } from "@/hooks/useReceivables";
import { noTable } from "@/hooks/useWarranty";
import { downloadCsv } from "@/lib/csv";
import { debtors, lateDays, leftOf, titleLine, totals, type Title } from "@/lib/intelligence/receivables";
import { br, many } from "@/lib/intelligence/warranty";
import { Empty, Kpi, Loading, NeedsSql, ReadFailed, brl, pct } from "./shared";

function Row({ t, today, api, manager }: { t: Title; today: string; api: ReturnType<typeof useReceivables>; manager: boolean }) {
  const [act, setAct] = useState<"" | "pay" | "due">(""), [due, setDue] = useState(t.due_on), [busy, setBusy] = useState(false), n = lateDays(t, today), open = leftOf(t) > 0;
  const run = async (f: () => Promise<unknown>, ok: string) => { setBusy(true); try { await f(); toast.success(ok); setAct(""); } catch (e: any) { toast.error(`Não foi possível salvar: ${e?.message || "sem conexão"}`); } finally { setBusy(false); } };
  return <div className="space-y-2 p-3"><div className="flex flex-wrap items-start justify-between gap-2"><div className="min-w-0 flex-1 basis-48"><b className="break-words">{t.customer_name}</b><p className="break-words first-letter:uppercase">{open ? titleLine(t) : `${t.doc_number || t.order_number || "Título"}${t.parcel ? `, ${t.parcel}` : ""}, vencimento ${br(t.due_on)}, ${brl(Number(t.amount))}`}</p><p className={open && n > 0 ? "text-rose-600" : "text-muted-foreground"}>{t.status === "pago" ? `Pago${t.paid_on ? ` em ${br(t.paid_on)}` : ""}` : t.status === "cancelado" ? "Cancelado" : n > 0 ? `${many(n, "dia", "dias")} de atraso` : n === 0 ? "Vence hoje" : `Vence em ${many(-n, "dia", "dias")}`}</p></div>
    {manager && <div className="flex flex-wrap gap-1.5">{open ? <><Button size="sm" variant="outline" className="h-8" onClick={() => setAct("pay")}>Pagou</Button><Button size="sm" variant="outline" className="h-8" onClick={() => setAct("due")}>Mudar data</Button><Button size="sm" variant="ghost" className="h-8" disabled={busy} onClick={() => void run(() => api.change([t.id], { status: "cancelado" }), "Título cancelado")}>Cancelar</Button></> : <Button size="sm" variant="ghost" className="h-8" disabled={busy} onClick={() => void run(() => api.change([t.id], t.status === "cancelado" ? { status: "aberto" } : { status: "aberto", paid_amount: 0, paid_on: null }), "Título reaberto")}>Reabrir</Button>}</div>}</div>
    {act === "pay" && <PayTitle t={t} today={today} api={api} onDone={() => setAct("")} />}
    {act === "due" && <div className="flex flex-wrap items-end gap-2"><label className="space-y-1">Novo vencimento<Input className="h-9 w-40" type="date" value={due} onChange={(e) => setDue(e.target.value)} /></label><Button size="sm" className="h-9" disabled={busy || !due || due === t.due_on} onClick={() => void run(() => api.change([t.id], { due_on: due, promise_on: null }), "Vencimento alterado")}>Salvar</Button></div>}</div>;
}

/** Vendas a prazo depois da nota: quem vence, quem atrasou, o que falar e o que já entrou. */
export default function ReceivablesTab() {
  const { isAdmin, isFinanceiro } = useAuth(), manager = isAdmin || isFinanceiro, api = useReceivables(), [form, setForm] = useState<"" | "new" | "file">(""), [view, setView] = useState<"cobrar" | "titulos">("cobrar"), [kind, setKind] = useState<Title["status"]>("aberto"), [find, setFind] = useState(""), [show, setShow] = useState(30), today = new Date(Date.now() - 3 * 3600_000).toISOString().slice(0, 10);
  const all = api.data, d = useMemo(() => debtors(all || [], today), [all, today]), k = useMemo(() => totals(all || [], today), [all, today]);
  const list = useMemo(() => { const t = find.trim().toLowerCase(), l = (all || []).filter((x) => x.status === kind && (!t || [x.customer_name, x.order_number, x.doc_number, x.customer_doc].some((y) => y.toLowerCase().includes(t)))); return kind === "aberto" ? l : l.sort((a, b) => (b.paid_on || b.due_on).localeCompare(a.paid_on || a.due_on)); }, [all, kind, find]);
  if (api.isLoading) return <Loading />;
  if (!all) return <div className="p-3 sm:p-6">{noTable(api.error) ? <NeedsSql file="docs/CONTAS_A_RECEBER.sql" /> : <ReadFailed onRetry={() => void api.refetch()} />}</div>;
  const top = Math.max(1, ...k.ages.map((a) => a.value));
  return (
    <div className="space-y-3 p-3 text-xs sm:p-6">
      <div className="flex flex-wrap items-start justify-between gap-3"><div className="max-w-2xl"><h2 className="flex items-center gap-2 text-lg font-black"><HandCoins className="h-5 w-5 text-primary" /> Contas a receber</h2><p className="text-muted-foreground">Boletos e vendas a prazo: quem cobrar hoje e o que falar.</p></div>{manager && !form && <div className="flex flex-wrap gap-2"><Button onClick={() => setForm("file")}><FileUp className="mr-1 h-4 w-4" />Importar planilha</Button><Button variant="outline" onClick={() => setForm("new")}><Plus className="mr-1 h-4 w-4" />Lançar</Button></div>}</div>
      {form === "new" && <NewTitles today={today} api={api} onDone={() => setForm("")} />}{form === "file" && <ImportTitles today={today} have={all} api={api} onDone={() => setForm("")} />}
      {!all.length ? <Empty>{manager ? "Nenhum título ainda. Importe a planilha de boletos do banco ou lance uma venda a prazo." : "Nenhuma cobrança foi passada para você."}</Empty> : <>
        <div className="grid grid-cols-2 gap-3 lg:grid-cols-4"><Kpi icon={TriangleAlert} label="Vencido" value={brl(k.late)} sub={many(k.lateCount, "título", "títulos")} tone={k.late ? "text-rose-600" : ""} /><Kpi icon={CalendarClock} label="Vence em 7 dias" value={brl(k.week)} /><Kpi icon={CalendarClock} label="Vence em 30 dias" value={brl(k.month)} /><Kpi icon={Wallet} label="Recebido no mês" value={brl(k.got)} /></div>
        <div className="flex flex-wrap gap-2" role="group" aria-label="O que mostrar">{([["cobrar", `Cobrar hoje (${d.now.length})`], ["titulos", "Todos os títulos"]] as const).map(([v, t]) => <Button key={v} size="sm" className="h-9" variant={view === v ? "default" : "outline"} aria-pressed={view === v} onClick={() => { setView(v); setShow(30); }}>{t}</Button>)}</div>
        {view === "cobrar" ? <>
          {d.now.length ? <div className="grid items-start gap-3 lg:grid-cols-2">{d.now.slice(0, show).map((x) => <DebtorCard key={x.key} d={x} today={today} api={api} manager={manager} />)}</div> : <Empty>Ninguém para cobrar hoje.</Empty>}
          {d.now.length > show && <Button size="sm" variant="outline" className="w-full" onClick={() => setShow(show + 30)}>Mostrar mais ({d.now.length - show})</Button>}
          {d.wait.length > 0 && <details><summary className="cursor-pointer py-2 text-sm font-bold">Esperando promessa ou resposta ({d.wait.length})</summary><div className="grid items-start gap-3 lg:grid-cols-2">{d.wait.map((x) => <DebtorCard key={x.key} d={x} today={today} api={api} manager={manager} />)}</div></details>}
          {k.late > 0 && <Card className="space-y-2 p-3"><b className="text-sm">Vencido por tempo de atraso</b>{k.ages.filter((a) => a.count).map((a) => <div key={a.label}><p className="flex justify-between gap-2"><span>{a.label}: {many(a.count, "título", "títulos")}</span><b>{brl(a.value)}</b></p><div className="h-1.5 rounded bg-muted"><div className="h-1.5 rounded bg-primary" style={{ width: `${(a.value / top) * 100}%` }} /></div></div>)}</Card>}
          {manager && k.top.length > 1 && <Card className="divide-y"><b className="block p-3 text-sm">Quem mais deve</b>{k.top.map((t) => <p key={t.name} className="flex justify-between gap-2 p-3"><span className="min-w-0 break-words">{t.name}</span><b className="shrink-0">{brl(t.value)} ({pct(t.share)})</b></p>)}</Card>}
        </> : <>
          <div className="flex flex-wrap gap-2"><Input aria-label="Buscar título" className="h-10 min-w-0 flex-1 sm:max-w-sm" placeholder="Cliente, pedido ou título" value={find} onChange={(e) => setFind(e.target.value)} /><select aria-label="Situação" className="h-10 rounded-md border bg-background px-2" value={kind} onChange={(e) => { setKind(e.target.value as Title["status"]); setShow(30); }}><option value="aberto">Em aberto</option><option value="pago">Pagos</option><option value="cancelado">Cancelados</option></select><Button variant="outline" className="h-10" disabled={!list.length} onClick={() => downloadCsv("contas-a-receber.csv", ["Cliente", "CNPJ/CPF", "Pedido", "Título", "Parcela", "Vencimento", "Valor", "Recebido", "Data do pagamento", "Situação"], list.map((t) => [t.customer_name, t.customer_doc, t.order_number, t.doc_number, t.parcel, br(t.due_on), Number(t.amount).toFixed(2).replace(".", ","), Number(t.paid_amount).toFixed(2).replace(".", ","), t.paid_on ? br(t.paid_on) : "", t.status]))}><Download className="mr-1 h-4 w-4" />CSV</Button></div>
          {list.length ? <Card className="divide-y">{list.slice(0, show).map((t) => <Row key={`${t.id}|${t.due_on}`} t={t} today={today} api={api} manager={manager} />)}</Card> : <Empty>Nenhum título aqui.</Empty>}
          {list.length > show && <Button size="sm" variant="outline" className="w-full" onClick={() => setShow(show + 30)}>Mostrar mais ({list.length - show})</Button>}</>}</>}
      <p className="max-w-2xl text-muted-foreground">O sistema não consulta o banco: importe a planilha toda semana ou dê baixa à mão. Nada é enviado ao cliente sem você.</p>
    </div>);
}
