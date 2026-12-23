import { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Building2 } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { supabase } from "@/integrations/supabase/client";
import { downloadCsv } from "@/lib/csv";
import { edgeErrorMessage } from "@/lib/edgeError";
import { PAGE, SEGMENTS, UFS, type Filters, type NewCompany } from "../../../supabase/functions/_shared/new-companies";
import { Empty, Loading, brl } from "./shared";

const KEY = "empresas-novas-filtros", START: Filters = { segments: [], codes: "", uf: "", ddd: "", days: 60, mei: false, phone: true };
const saved = (): Filters => { try { return { ...START, ...JSON.parse(localStorage.getItem(KEY) || "{}") }; } catch { return START; } };
interface Status { configured: boolean; admin: boolean; credits: number | null } interface Found { companies: NewCompany[]; next: string; count: number; cached: boolean; credits: number | null }
const run = async <T,>(fn: string, body: object): Promise<T> => { const { data, error } = await supabase.functions.invoke(fn, { body }); if (error) throw new Error(await edgeErrorMessage(error)); if (data?.error) throw new Error(data.error); return data as T; };
const mask = (c: string) => c.replace(/^(\d{2})(\d{3})(\d{3})(\d{4})(\d{2})$/, "$1.$2.$3/$4-$5"), tel = (p: string) => p.replace(/^(\d{2})(\d{4,5})(\d{4})$/, "($1) $2-$3"), day = (d: string) => d.split("-").reverse().join("/");

function KeyForm({ onSaved }: { onSaved: () => void }) {
  const [key, setKey] = useState(""), [busy, setBusy] = useState(false);
  const save = async () => { setBusy(true); try { const r = await run<{ credits: number | null }>("new-companies", { action: "save-key", key }); setKey(""); toast.success(`Chave aceita.${r.credits !== null ? ` Saldo: ${r.credits} créditos.` : ""}`); onSaved(); } catch (e: any) { toast.error(e.message); } finally { setBusy(false); } };
  return <form className="space-y-2" onSubmit={(e) => { e.preventDefault(); void save(); }}><p>Crie a conta em <a className="font-semibold text-primary underline" href="https://cnpja.com" target="_blank" rel="noreferrer">cnpja.com</a>, copie a chave de API e cole aqui. Ela é testada antes de salvar e não aparece mais na tela.</p>
    <div className="flex gap-2"><Input type="password" autoComplete="off" aria-label="Chave da CNPJá" className="h-9" placeholder="Chave de API" value={key} onChange={(e) => setKey(e.target.value)} /><Button size="sm" className="h-9" disabled={busy || key.trim().length < 20}>{busy ? "Testando..." : "Testar e salvar"}</Button></div></form>;
}

/** Empresas abertas há pouco tempo, no ramo de quem compra da loja. A busca e o contato são sempre feitos por uma pessoa. */
export default function NewCompaniesTab() {
  const client = useQueryClient(), [f, setF] = useState(saved), [found, setFound] = useState<Found | null>(null), [busy, setBusy] = useState(""), [change, setChange] = useState(false), [hide, setHide] = useState(true);
  const status = useQuery({ queryKey: ["new-companies-status"], staleTime: 5 * 60_000, retry: false, queryFn: () => run<Status>("new-companies", { action: "status" }) });
  const set = (x: Partial<Filters>) => { const v = { ...f, ...x }; setF(v); try { localStorage.setItem(KEY, JSON.stringify(v)); } catch { /* só nesta visita */ } };
  const search = async (next = "") => {
    setBusy("search");
    try { const r = await run<Found>("new-companies", { action: "search", ...(next ? { next } : { filters: f }) }), old = next ? found?.companies || [] : [], seen = new Set(old.map((c) => c.cnpj)); setFound({ ...r, companies: [...old, ...r.companies.filter((c) => !seen.has(c.cnpj))], count: next ? found?.count || r.count : r.count }); if (r.credits !== null) client.setQueryData<Status>(["new-companies-status"], (s) => s && { ...s, credits: r.credits }); }
    catch (e: any) { toast.error(e.message); } finally { setBusy(""); }
  };
  const add = async (c: NewCompany) => {
    setBusy(c.cnpj);
    try { const r = await run<{ already_exists: boolean; mine?: boolean; message?: string }>("crm-cnpj-import", { cnpj: c.cnpj, lifecycle_stage: "lead", tag: "Empresa nova" }); setFound((x) => x && { ...x, companies: x.companies.map((y) => (y.cnpj === c.cnpj ? { ...y, crm: r.already_exists && !r.mine ? "other" : "mine" } : y)) }); toast.success(r.already_exists ? r.message || "Já estava no CRM." : "Está na sua carteira do CRM como lead."); }
    catch (e: any) { toast.error(e.message); } finally { setBusy(""); }
  };
  if (status.isLoading) return <Loading />;
  const all = found?.companies || [], list = all.filter((c) => !hide || c.crm !== "other"), s = status.data;
  return (
    <div className="space-y-3 p-3 text-xs sm:p-6"><div className="max-w-2xl"><h2 className="flex items-center gap-2 text-lg font-black"><Building2 className="h-5 w-5 text-primary" /> Empresas recém-abertas</h2><p className="text-muted-foreground">Quem acabou de abrir ainda está escolhendo fornecedor. Busque pelo ramo, leve para a sua carteira e faça o primeiro contato.</p></div>
      {status.error ? <Empty>{(status.error as Error).message} <button type="button" className="font-semibold underline" onClick={() => void status.refetch()}>Tentar de novo</button></Empty> : !s?.configured ? <Card className="max-w-2xl p-3">{s?.admin ? <KeyForm onSaved={() => void status.refetch()} /> : "Falta o administrador cadastrar a chave da CNPJá."}</Card> : <>
        <Card className="space-y-3 p-3"><div className="flex flex-wrap gap-1.5">{SEGMENTS.map((x) => { const on = f.segments.includes(x.id); return <button key={x.id} type="button" aria-pressed={on} className={`rounded-full border px-3 py-1.5 ${on ? "bg-primary font-semibold text-primary-foreground" : ""}`} onClick={() => set({ segments: on ? f.segments.filter((i) => i !== x.id) : [...f.segments, x.id] })}>{x.label}</button>; })}</div>
          <div className="grid grid-cols-2 gap-2 sm:grid-cols-4"><select aria-label="Estado" className="h-9 rounded-md border bg-background px-2" value={f.uf} onChange={(e) => set({ uf: e.target.value })}><option value="">Todo o Brasil</option>{UFS.map((u) => <option key={u}>{u}</option>)}</select>
            <select aria-label="Abertas em" className="h-9 rounded-md border bg-background px-2" value={f.days} onChange={(e) => set({ days: Number(e.target.value) })}>{[15, 30, 60, 90, 180].map((d) => <option key={d} value={d}>Últimos {d} dias</option>)}</select>
            <Input aria-label="DDD" inputMode="numeric" maxLength={2} className="h-9" placeholder="DDD" value={f.ddd} onChange={(e) => set({ ddd: e.target.value.replace(/\D/g, "") })} /><Input aria-label="Outros códigos CNAE" className="h-9" placeholder="Outro CNAE" value={f.codes} onChange={(e) => set({ codes: e.target.value })} /></div>
          <div className="flex flex-wrap gap-x-4 gap-y-2"><label className="flex items-center gap-1.5"><input type="checkbox" checked={f.phone} onChange={(e) => set({ phone: e.target.checked })} />Só com telefone</label><label className="flex items-center gap-1.5"><input type="checkbox" checked={f.mei} onChange={(e) => set({ mei: e.target.checked })} />Incluir MEI</label></div>
          <div className="flex flex-wrap items-center gap-2"><Button size="sm" disabled={!!busy || (!f.segments.length && !f.codes.trim())} onClick={() => void search()}>{busy === "search" ? "Buscando..." : "Buscar"}</Button><span className="text-muted-foreground">Cada busca traz até {PAGE} empresas e gasta até {PAGE / 10} créditos.{s.credits !== null && ` Saldo: ${s.credits.toLocaleString("pt-BR")}.`}{!s.admin && " São até 5 buscas por dia."}</span></div>
          {s.admin && (change ? <KeyForm onSaved={() => { setChange(false); void status.refetch(); }} /> : <button type="button" className="text-muted-foreground underline" onClick={() => setChange(true)}>Trocar a chave da CNPJá</button>)}</Card>
        {found && (!all.length ? <Empty>Nenhuma empresa com esses filtros. Aumente o período ou tire o DDD.</Empty> : <>
          <div className="flex items-center justify-between gap-2"><p>{all.length} de {found.count.toLocaleString("pt-BR")} empresas.{found.cached && " Repetida de hoje, sem gastar crédito."}</p><Button size="sm" variant="outline" onClick={() => downloadCsv("empresas-novas.csv", ["Empresa", "CNPJ", "Abertura", "Atividade", "Cidade", "UF", "Telefone", "E-mail", "E-mail do contador"], list.map((c) => [c.alias || c.name, mask(c.cnpj), day(c.opened), c.activity, c.city, c.uf, tel(c.phone), c.email, c.accountant ? "Sim" : ""]))}>CSV</Button></div>
          {all.some((c) => c.crm === "other") && <label className="flex items-center gap-1.5"><input type="checkbox" checked={hide} onChange={(e) => setHide(e.target.checked)} />Esconder as que já são de outro vendedor</label>}
          {list.map((c) => <Card key={c.cnpj} className="space-y-1.5 p-3"><div className="flex items-start justify-between gap-2"><b className="min-w-0 break-words text-sm">{c.alias || c.name}</b><span className="shrink-0 font-semibold text-primary">aberta em {day(c.opened)}</span></div>
            <p className="break-words text-muted-foreground">{[c.alias && c.name, mask(c.cnpj), c.city && `${c.city}/${c.uf}`, c.size, c.equity && `capital ${brl(c.equity)}`].filter(Boolean).join(" · ")}</p><p className="break-words">{c.activity}</p>
            <p className="flex flex-wrap gap-x-3 gap-y-1">{c.phone && <a className="font-semibold underline" href={`tel:+55${c.phone}`}>{tel(c.phone)}</a>}{c.email && <a className="break-all font-semibold underline" href={`mailto:${c.email}`}>{c.email}</a>}{c.accountant && <span className="text-amber-600">E-mail do contador. O telefone também pode ser dele.</span>}{!c.phone && !c.email && <span className="text-muted-foreground">Sem contato no cadastro</span>}</p>
            {c.crm ? <p className="font-semibold">{c.crm === "mine" ? "Na sua carteira" : "Já é de outro vendedor"}</p> : <Button size="sm" variant="outline" disabled={!!busy} onClick={() => void add(c)}>{busy === c.cnpj ? "Salvando..." : "Levar para minha carteira"}</Button>}</Card>)}
          {found.next && all.length < found.count && <Button variant="outline" size="sm" className="w-full" disabled={!!busy} onClick={() => void search(found.next)}>Buscar mais {PAGE} (até {PAGE / 10} créditos)</Button>}</>)}
        <p className="text-muted-foreground">Fonte: dados públicos da Receita, pela CNPJá. Empresas dos últimos dias podem demorar a aparecer. Se alguém pedir para não ser contatado, respeite.</p></>}
    </div>);
}
