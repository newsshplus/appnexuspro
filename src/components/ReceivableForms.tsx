import { useMemo, useState } from "react";
import { FileUp, Search } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { findSale, readFile, type SaleFound, type useReceivables } from "@/hooks/useReceivables";
import { findHeader, parcels, planImport, readSheet, valueIn, type Plan, type Sheet, type Title } from "@/lib/intelligence/receivables";
import { br, many } from "@/lib/intelligence/warranty";
import { brl2 } from "@/pages/intelligence/shared";

type Api = ReturnType<typeof useReceivables>;
const EMPTY = { name: "", doc: "", email: "", phone: "", order: "", number: "", total: "", count: "1", first: "", every: "30" };

export function NewTitles({ today, api, onDone }: { today: string; api: Api; onDone: () => void }) {
  const [find, setFind] = useState(""), [hits, setHits] = useState<SaleFound[] | null>(null), [f, setF] = useState(EMPTY), [busy, setBusy] = useState(false), set = (v: Partial<typeof EMPTY>) => setF((x) => ({ ...x, ...v }));
  const total = valueIn(f.total), list = useMemo(() => (total && total > 0 && f.first && Number(f.count) > 0 ? parcels(total, Number(f.count), f.first, Number(f.every) || 30) : []), [total, f.first, f.count, f.every]), twin = !!f.order && (api.data || []).some((t) => t.order_number === f.order.trim() && t.status !== "cancelado");
  const search = async () => { setBusy(true); try { setHits(await findSale(find)); } catch (e: any) { toast.error(`Não foi possível buscar: ${e?.message || "sem conexão"}`); } finally { setBusy(false); } };
  const save = async () => {
    if (!f.name.trim()) return void toast.error("Informe o cliente."); if (!total || total <= 0) return void toast.error("Informe o valor."); if (!f.first) return void toast.error("Informe o primeiro vencimento."); if (!list.length || list.some((p) => p.amount <= 0)) return void toast.error("Confira o valor e o número de parcelas.");
    setBusy(true); try { await api.add(list.map((p) => ({ ...p, customer_name: f.name.trim().slice(0, 300), customer_doc: f.doc.replace(/\D/g, ""), customer_email: f.email.trim().toLowerCase(), customer_phone: f.phone.trim(), order_number: f.order.trim(), doc_number: f.number.trim() }))); toast.success(`${many(list.length, "título lançado", "títulos lançados")}.`); onDone(); } catch (e: any) { toast.error(`Não foi salvo: ${e?.message || "sem conexão"}`); } finally { setBusy(false); }
  };
  const box = (k: keyof typeof EMPTY, label: string, more: any = {}) => <label className="min-w-0 space-y-1">{label}<Input className="h-10" value={f[k]} onChange={(e) => set({ [k]: e.target.value })} {...more} /></label>;
  return (
    <Card className="space-y-3 p-3 text-xs"><b className="text-sm">Lançar venda a prazo</b>
      <form className="flex gap-2" onSubmit={(e) => { e.preventDefault(); void search(); }}><Input aria-label="Número do pedido ou da nota" className="h-10 min-w-0 flex-1" placeholder="Número do pedido ou da nota" value={find} onChange={(e) => setFind(e.target.value)} /><Button type="submit" variant="outline" className="h-10" disabled={busy}><Search className="mr-1 h-4 w-4" />Buscar</Button></form>
      {hits && (hits.length ? <div className="space-y-1.5">{hits.map((h) => <button key={h.order} type="button" className="flex w-full justify-between gap-2 rounded-md border p-2 text-left hover:bg-muted" onClick={() => { set({ name: h.name, email: h.email, phone: h.phone, order: h.order, total: h.total.toFixed(2).replace(".", ",") }); setHits(null); }}><span className="min-w-0 break-words"><b>{h.name || "Sem nome"}</b><span className="block text-muted-foreground">Pedido {h.order}, {h.date && br(h.date)}</span></span><b className="shrink-0">{brl2(h.total)}</b></button>)}</div> : <p>Nenhum pedido com esse número. Preencha à mão abaixo.</p>)}
      <div className="grid gap-3 sm:grid-cols-2">{box("name", "Cliente")}{box("doc", "CNPJ ou CPF", { inputMode: "numeric" })}{box("email", "E-mail", { type: "email" })}{box("phone", "Telefone", { inputMode: "tel" })}{box("order", "Pedido")}{box("number", "Número do boleto ou título")}</div>
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">{box("total", "Valor a receber (R$)", { inputMode: "decimal" })}{box("count", "Parcelas", { inputMode: "numeric" })}{box("first", "Primeiro vencimento", { type: "date", min: `${Number(today.slice(0, 4)) - 5}-01-01` })}{box("every", "Dias entre elas", { inputMode: "numeric" })}</div>
      <p className="text-muted-foreground">Se houve entrada, informe só o que falta receber.</p>{twin && <p className="text-amber-600">Já existem títulos deste pedido. Confira antes de lançar de novo.</p>}
      {list.length > 0 && <p>{list.map((p) => `${p.parcel ? `${p.parcel}: ` : ""}${brl2(p.amount)} em ${br(p.due_on)}`).join("; ")}.</p>}
      <div className="flex gap-2"><Button disabled={busy} onClick={() => void save()}>{busy ? "Aguarde..." : "Lançar"}</Button><Button variant="ghost" disabled={busy} onClick={onDone}>Cancelar</Button></div>
    </Card>);
}

export function ImportTitles({ today, have, api, onDone }: { today: string; have: Title[]; api: Api; onDone: () => void }) {
  const [sheet, setSheet] = useState<Sheet | null>(null), [close, setClose] = useState(false), [busy, setBusy] = useState(false), plan = useMemo<Plan | null>(() => (sheet ? planImport(have, sheet) : null), [sheet, have]);
  const open = async (file?: File) => { if (!file) return; setBusy(true); setSheet(null); setClose(false); try { const tab = (await readFile(file)).find((s) => findHeader(s)), s = tab && readSheet(tab, today); if (!s) throw new Error("não achei uma linha com cliente, vencimento e valor"); setSheet(s); } catch (e: any) { toast.error(`Não consegui ler a planilha: ${e?.message || "arquivo inválido"}`); } finally { setBusy(false); } };
  const run = async () => { setBusy(true); try { await api.runPlan(plan!, close, today); toast.success("Planilha importada."); onDone(); } catch (e: any) { toast.error(`Parou no meio: ${e?.message || "sem conexão"}. Pode importar o mesmo arquivo de novo, sem duplicar.`); } finally { setBusy(false); } };
  const sum = (l: { amount: number }[]) => brl2(l.reduce((a, t) => a + Number(t.amount), 0));
  return (
    <Card className="space-y-3 p-3 text-xs"><b className="text-sm">Importar planilha</b><p>Baixe do banco ou do seu sistema de notas a lista de boletos em Excel ou CSV. Precisa ter as colunas cliente, vencimento e valor. CNPJ, número do título, pagamento e situação ajudam.</p>
      <label className="inline-flex h-10 cursor-pointer items-center gap-2 rounded-md border px-3 focus-within:ring-2 focus-within:ring-ring"><FileUp className="h-4 w-4" />{busy ? "Aguarde..." : "Escolher arquivo"}<input type="file" accept=".xlsx,.xls,.csv,.txt" className="sr-only" disabled={busy} onChange={(e) => { const x = e.target.files?.[0]; e.target.value = ""; void open(x); }} /></label>
      {plan && sheet && <div className="space-y-2 rounded-lg border p-3"><b>Confira antes de gravar</b>
        <p>{many(plan.add.length, "título novo", "títulos novos")} ({sum(plan.add)}), {many(plan.change.length, "atualizado", "atualizados")} e {many(plan.same, "igual", "iguais")}.</p>
        {plan.add.slice(0, 3).map((t, i) => <p key={i} className="break-words text-muted-foreground">Exemplo: {t.customer_name}, {brl2(t.amount)}, vence em {br(t.due_on)}, {t.status}.</p>)}
        {plan.kept > 0 && <p>{many(plan.kept, "título já fechado aqui veio aberto", "títulos já fechados aqui vieram abertos")} na planilha. Continuam fechados.</p>}
        {sheet.bad.length > 0 && <p className="text-amber-600">{many(sheet.bad.length, "linha ficou de fora", "linhas ficaram de fora")}: {sheet.bad.slice(0, 5).map((b) => `linha ${b.line} ${b.why}`).join("; ")}{sheet.bad.length > 5 ? "..." : ""}.</p>}
        {plan.gone.length > 0 && <label className="flex items-start gap-2"><input type="checkbox" className="mt-0.5 h-4 w-4" checked={close} onChange={(e) => setClose(e.target.checked)} /><span>{many(plan.gone.length, "título importado antes continua aberto e não veio", "títulos importados antes continuam abertos e não vieram")} neste arquivo ({sum(plan.gone)}). Marcar como pagos hoje. Use só se o arquivo traz todos os títulos em aberto e nenhum vencimento foi prorrogado.</span></label>}
        <Button disabled={busy || !(plan.add.length || plan.change.length || (close && plan.gone.length))} onClick={() => void run()}>Gravar</Button></div>}
      <Button variant="ghost" disabled={busy} onClick={onDone}>Fechar</Button>
    </Card>);
}
