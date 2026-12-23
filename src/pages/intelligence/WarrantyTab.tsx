import { useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Clock, Copy, Plus, ShieldCheck, TriangleAlert, Undo2, Wallet } from "lucide-react";
import { toast } from "sonner";
import WarrantyCase from "@/components/WarrantyCase";
import WarrantyForm from "@/components/WarrantyForm";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { useAuth } from "@/hooks/useAuth";
import { noTable, useWarranty } from "@/hooks/useWarranty";
import { lotSalesQuery } from "@/lib/intelligence/queries";
import { chargeText, isOpen, many, moneyIn, reportOf, sortCases, toCharge, type Bill, type Case } from "@/lib/intelligence/warranty";
import { Empty, Kpi, Loading, NeedsSql, ReadFailed, brl, pct } from "./shared";

type Api = ReturnType<typeof useWarranty>;
const said = (e: any) => toast.error(`Não foi possível salvar: ${e?.message || "sem conexão"}`);

function BillCard({ b, api }: { b: Bill; api: Api }) {
  const [text, setText] = useState(""), [busy, setBusy] = useState(false);
  const copy = async () => { const t = text || chargeText(b); setText(t); try { await navigator.clipboard.writeText(t); toast.success("Texto copiado. Cole no e-mail e junte as fotos."); } catch { toast.error("Não consegui copiar. Selecione o texto e copie."); } };
  const mark = async () => { setBusy(true); try { for (const c of b.cases) await api.change(c.id, { charge_status: "cobrado" }); toast.success("Marcado como cobrado"); } catch (e) { said(e); } finally { setBusy(false); } };
  return <Card className="space-y-2 p-3"><div className="flex items-start justify-between gap-2"><b className="min-w-0 break-words text-sm">{b.to || (b.blame === "fabrica" ? "Fábrica sem nome" : "Transportadora sem nome")}</b><b className="shrink-0 text-sm">{brl(b.cost)}</b></div><p>{many(b.cases.length, "caso", "casos")}: nº {b.cases.map((c) => c.code).join(", ")}. {many(b.cases.filter((c) => c.photos.length).length, "caso tem", "casos têm")} foto.</p>
    {text && <Textarea aria-label="Texto da cobrança" rows={9} value={text} onChange={(e) => setText(e.target.value)} />}
    <div className="flex flex-wrap gap-2"><Button size="sm" variant="outline" className="h-9" onClick={() => void copy()}><Copy className="mr-1 h-3.5 w-3.5" />Copiar cobrança</Button><Button size="sm" className="h-9" disabled={busy} onClick={() => void mark()}>Já cobrei</Button></div></Card>;
}
function Waiting({ c, api }: { c: Case; api: Api }) {
  const [v, setV] = useState(""), [busy, setBusy] = useState(false);
  const end = async (ok: boolean) => { const n = moneyIn(v); if (ok && !n) return void toast.error("Digite quanto você recuperou, em reais."); setBusy(true); try { await api.change(c.id, ok ? { charge_status: "aceito", recovered: n! } : { charge_status: "negado", recovered: 0 }); toast.success("Resposta registrada"); } catch (e) { said(e); } finally { setBusy(false); } };
  return <Card className="space-y-2 p-3"><p className="break-words"><b>Nº {c.code}</b>, {c.charge_to || "sem nome"}: {c.product.split("\n")[0]}. Custou {brl(Number(c.cost))}.</p><div className="flex flex-wrap gap-2"><Input aria-label={`Valor recuperado no caso ${c.code}`} inputMode="decimal" className="h-9 w-36" placeholder="Recuperei R$" value={v} onChange={(e) => setV(e.target.value)} /><Button size="sm" className="h-9" disabled={busy} onClick={() => void end(true)}>Aceitou</Button><Button size="sm" variant="outline" className="h-9" disabled={busy} onClick={() => void end(false)}>Negou</Button></div></Card>;
}

function Money({ cases, today, api }: { cases: Case[]; today: string; api: Api }) {
  const sales = useQuery(lotSalesQuery), sold = useMemo(() => { const m = new Map<string, number>(), from = new Date(Date.parse(today) - 365 * 86400_000).toISOString().slice(0, 10); for (const s of sales.data || []) if (s.good && s.date >= from) m.set(s.sku, (m.get(s.sku) || 0) + s.qty); return m; }, [sales.data, today]);
  const r = useMemo(() => reportOf(cases, sold, today), [cases, sold, today]), bills = useMemo(() => toCharge(cases), [cases]), wait = cases.filter((c) => c.charge_status === "cobrado");
  return <>
    <div className="grid grid-cols-2 gap-3 lg:grid-cols-4"><Kpi icon={Wallet} label="Custo em 12 meses" value={brl(r.cost)} sub={many(r.total, "caso", "casos")} /><Kpi icon={Undo2} label="Recuperado" value={brl(r.recovered)} sub={r.cost > 0 ? `${pct((r.recovered / r.cost) * 100)} do custo` : undefined} /><Kpi icon={Clock} label="Tempo até resolver" value={r.days === null ? "Sem dados" : many(r.days, "dia", "dias")} sub="metade leva até isso" /><Kpi icon={TriangleAlert} label="Fora do prazo" value={r.late} sub={many(r.open, "caso aberto", "casos abertos")} /></div>
    <h3 className="text-sm font-bold">Para cobrar</h3>{bills.length ? <div className="grid gap-3 lg:grid-cols-2">{bills.map((b) => <BillCard key={`${b.key}|${b.cases.map((c) => c.code).join()}`} b={b} api={api} />)}</div> : <p>Nada para cobrar agora.</p>}
    {wait.length > 0 && <><h3 className="text-sm font-bold">Esperando resposta</h3><div className="grid gap-3 lg:grid-cols-2">{wait.map((c) => <Waiting key={c.id} c={c} api={api} />)}</div></>}
    {r.blame.length > 0 && <><h3 className="text-sm font-bold">Quem causou</h3><Card className="divide-y">{r.blame.map((b) => <p key={b.name} className="flex justify-between gap-2 p-3"><span>{b.name}: {many(b.cases, "caso", "casos")}</span><b>{brl(b.cost)}</b></p>)}</Card></>}
    {r.worst.length > 0 && <><h3 className="text-sm font-bold">Produtos com mais problema</h3>{sales.error && <p className="text-amber-600">Não consegui ler as vendas, por isso a taxa não aparece.</p>}<Card className="divide-y">{r.worst.slice(0, 15).map((w) => <div key={w.sku || w.name} className="flex justify-between gap-3 p-3"><div className="min-w-0"><b className="block break-words">{w.name}</b><span className="text-muted-foreground">{w.sku ? `${w.sku}. ` : ""}Mais comum: {w.top.toLowerCase()}. {w.rate === null ? "Vendas insuficientes para calcular a taxa." : `${pct(w.rate)} das ${w.sold.toLocaleString("pt-BR")} vendidas.`}</span></div><div className="shrink-0 text-right"><b>{many(w.cases, "caso", "casos")}</b><p>{brl(w.cost)}</p></div></div>)}</Card></>}
  </>;
}

/** Reclamações de clientes do começo ao fim: prazo, fotos, solução, custo e cobrança de quem causou. */
export default function WarrantyTab() {
  const { isAdmin } = useAuth(), api = useWarranty(), [form, setForm] = useState(false), [view, setView] = useState<"abertos" | "fechados" | "custos">("abertos"), [find, setFind] = useState(""), [open, setOpen] = useState(""), [show, setShow] = useState(30), today = new Date(Date.now() - 3 * 3600_000).toISOString().slice(0, 10);
  const list = useMemo(() => { const t = find.trim().toLowerCase(); return sortCases(api.data || []).filter((c) => (view === "fechados") !== isOpen(c) && (!t || [String(c.code), c.product, c.sku, c.customer_name, c.order_number].some((x) => x.toLowerCase().includes(t)))); }, [api.data, view, find]);
  if (api.isLoading) return <Loading />;
  if (!api.data) return <div className="p-3 sm:p-6">{noTable(api.error) ? <NeedsSql file="docs/GARANTIAS.sql" /> : <ReadFailed onRetry={() => void api.refetch()} />}</div>;
  const all = api.data, n = all.filter(isOpen).length;
  return (
    <div className="space-y-3 p-3 text-xs sm:p-6">
      <div className="flex flex-wrap items-start justify-between gap-3"><div className="max-w-2xl"><h2 className="flex items-center gap-2 text-lg font-black"><ShieldCheck className="h-5 w-5 text-primary" /> Garantias e defeitos</h2><p className="text-muted-foreground">Cada reclamação com prazo, fotos e solução.</p></div>{!form && <Button onClick={() => setForm(true)}><Plus className="mr-1 h-4 w-4" />Abrir caso</Button>}</div>
      {form && <WarrantyForm today={today} cases={all} api={api} onDone={(id) => { setForm(false); if (id) { setView("abertos"); setFind(""); setOpen(id); } }} />}
      <div className="flex flex-wrap gap-2" role="group" aria-label="O que mostrar">{([["abertos", `Abertos (${n})`], ["fechados", `Fechados (${all.length - n})`], ...(isAdmin ? [["custos", "Custos e cobrança"]] : [])] as [typeof view, string][]).map(([k, t]) => <Button key={k} size="sm" className="h-9" variant={view === k ? "default" : "outline"} aria-pressed={view === k} onClick={() => setView(k)}>{t}</Button>)}</div>
      {view === "custos" ? <Money cases={all} today={today} api={api} /> : <>
        {all.length > 0 && <Input aria-label="Buscar caso" className="h-10 sm:max-w-sm" placeholder="Número, cliente, pedido ou produto" value={find} onChange={(e) => setFind(e.target.value)} />}
        {list.length ? list.slice(0, show).map((c) => <WarrantyCase key={c.id} c={c} today={today} api={api} open={open === c.id} onToggle={() => setOpen(open === c.id ? "" : c.id)} />) : <Empty>{find ? "Nenhum caso com essa busca." : view === "abertos" ? "Nenhum caso aberto. Quando um cliente reclamar, toque em Abrir caso." : "Nenhum caso fechado ainda."}</Empty>}
        {list.length > show && <Button size="sm" variant="outline" className="w-full" onClick={() => setShow(show + 30)}>Mostrar mais ({list.length - show})</Button>}</>}
      <p className="max-w-2xl text-muted-foreground">O prazo começa em 30 dias, o limite do consumidor para o conserto. Confira contrato e garantia do fabricante antes de recusar. O sistema não envia nada ao cliente: você revisa e envia.</p>
    </div>);
}
