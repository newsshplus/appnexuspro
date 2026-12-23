import { useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Landmark, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { supabase } from "@/integrations/supabase/client";
import { downloadCsv } from "@/lib/csv";
import { edgeErrorMessage } from "@/lib/edgeError";
import { hasTerm, plainText, type Tender, type TenderItem } from "../../../supabase/functions/_shared/tenders";
import TenderFollow, { FollowButton } from "@/components/TenderFollow";
import { Empty, Loading, brl2, fetchAll } from "./shared";

const KEY = "licitacoes-termos", UFS = "AC AL AM AP BA CE DF ES GO MA MG MS MT PA PB PE PI PR RJ RN RO RR RS SC SE SP TO".split(" ");
const saved = (): string[] => { try { const l = JSON.parse(localStorage.getItem(KEY) || "[]"); return Array.isArray(l) ? l.map(String).slice(0, 8) : []; } catch { return []; } };
const call = async <T,>(body: object): Promise<T> => { const { data, error } = await supabase.functions.invoke("tender-radar", { body }); if (error) throw new Error(await edgeErrorMessage(error)); if (data?.error) throw new Error(data.error); return data as T; };
/** Primeira palavra dos títulos do catálogo: é o tipo de produto que a loja mais tem. */
export function productTypes(titles: string[]): string[] {
  const m = new Map<string, number>(); for (const t of titles) { const w = plainText(t).split(" ")[0]; if (w && w.length > 3 && !/^\d/.test(w) && !/^(para|kit|jogo|conjunto|peca|pecas)$/.test(w)) m.set(w, (m.get(w) || 0) + 1); }
  return [...m].filter(([, n]) => n >= 3).sort((a, b) => b[1] - a[1]).slice(0, 14).map(([w]) => w);
}

function Items({ t, terms }: { t: Tender; terms: string[] }) {
  const q = useQuery({ queryKey: ["tender-items", t.id, terms.join()], staleTime: 30 * 60_000, retry: false, queryFn: () => call<{ items: TenderItem[]; more: boolean }>({ action: "items", cnpj: t.key.cnpj, year: t.key.year, seq: t.key.seq, terms }) });
  if (q.isLoading) return <p className="text-muted-foreground">Lendo os itens do edital...</p>; if (q.error) return <p className="text-amber-600">{(q.error as Error).message}</p>;
  const l = q.data?.items || [], hit = l.filter((i) => i.match), sum = hit.reduce((a, i) => a + (i.total || 0), 0);
  if (!l.length) return <p className="text-muted-foreground">O órgão não cadastrou os itens no portal. Veja no edital.</p>;
  return <div className="space-y-1 border-t pt-2"><p className="font-semibold">{hit.length ? `${hit.length} de ${l.length} itens citam seus produtos${sum ? `, somando ${brl2(sum)} pelo valor estimado` : ""}.` : `Nenhum dos ${l.length} itens cita exatamente os termos. Confira se algum serve.`}</p>
    <div className="max-h-72 divide-y overflow-y-auto">{l.slice(0, 60).map((i) => <div key={i.n} className={`py-1.5 ${i.match ? "" : "text-muted-foreground"}`}><p className="break-words"><b>{i.n}.</b> {i.text}</p><p>{[i.qty.toLocaleString("pt-BR"), i.unit].filter(Boolean).join(" ")}{i.price ? `, até ${brl2(i.price)} cada` : ", valor não divulgado"}{i.small && ". Só para micro e pequena empresa"}</p></div>)}</div>{(l.length > 60 || q.data?.more) && <p className="text-muted-foreground">A lista completa está no edital.</p>}</div>;
}

/** Editais abertos no portal do governo que pedem o que a loja vende. */
export default function TendersTab() {
  const [terms, setTerms] = useState(saved), [add, setAdd] = useState(""), [uf, setUf] = useState(""), [min, setMin] = useState(3), [only, setOnly] = useState(true), [open, setOpen] = useState(""), [show, setShow] = useState(20);
  const types = useQuery({ queryKey: ["tender-types"], staleTime: 60 * 60_000, retry: false, queryFn: async () => productTypes((await fetchAll<{ title: string }>((a, b) => (supabase as any).from("google_feed_products").select("title").order("id").range(a, b))).map((r) => r.title || "")) });
  const q = useQuery({ queryKey: ["tenders", terms.join("|"), uf], enabled: terms.length > 0, staleTime: 30 * 60_000, retry: false, queryFn: () => call<{ tenders: Tender[]; total: number; failed: string[] }>({ terms, uf }) });
  const keep = (l: string[]) => { const v = [...new Set(l.map((x) => x.trim()).filter((x) => x.length > 2))].slice(0, 8); setTerms(v); setShow(20); try { localStorage.setItem(KEY, JSON.stringify(v)); } catch { /* só nesta visita */ } };
  const all = useMemo(() => q.data?.tenders || [], [q.data]), named = (t: Tender) => t.terms.some((w) => hasTerm(`${t.title} ${t.text}`, w)), list = all.filter((t) => (t.days ?? 99) >= min && (!only || named(t)));
  return (
    <div className="space-y-3 p-3 text-xs sm:p-6"><div className="max-w-2xl"><h2 className="flex items-center gap-2 text-lg font-black"><Landmark className="h-5 w-5 text-primary" /> Licitações abertas</h2><p className="text-muted-foreground">Órgãos públicos que estão recebendo proposta para o que vocês vendem. Fonte: Portal Nacional de Contratações Públicas (PNCP), do governo.</p></div>
      <Card className="space-y-2 p-3"><form className="flex gap-2" onSubmit={(e) => { e.preventDefault(); keep([...terms, add]); setAdd(""); }}><Input aria-label="Produto para procurar" className="h-9" placeholder="Produto, como paleteira ou cadeira de escritório" value={add} onChange={(e) => setAdd(e.target.value)} /><Button size="sm" className="h-9" disabled={add.trim().length < 3 || terms.length >= 8}>Adicionar</Button></form>
        {terms.length > 0 && <div className="flex flex-wrap gap-1.5">{terms.map((t) => <button key={t} type="button" aria-label={`Retirar ${t}`} className="flex items-center gap-1 rounded-full bg-primary px-3 py-1.5 font-semibold text-primary-foreground" onClick={() => keep(terms.filter((x) => x !== t))}>{t}<X className="h-3 w-3" /></button>)}</div>}
        {(types.data || []).some((t) => !terms.includes(t)) && terms.length < 8 && <div className="flex flex-wrap items-center gap-1.5"><span className="text-muted-foreground">Do seu catálogo:</span>{types.data!.filter((t) => !terms.includes(t)).map((t) => <button key={t} type="button" className="rounded-full border px-3 py-1.5" onClick={() => keep([...terms, t])}>{t}</button>)}</div>}
        <div className="flex flex-wrap items-center gap-2"><select aria-label="Estado" className="h-9 rounded-md border bg-background px-2" value={uf} onChange={(e) => setUf(e.target.value)}><option value="">Todo o Brasil</option>{UFS.map((u) => <option key={u}>{u}</option>)}</select>
          <select aria-label="Prazo mínimo" className="h-9 rounded-md border bg-background px-2" value={min} onChange={(e) => setMin(Number(e.target.value))}><option value={0}>Qualquer prazo</option><option value={3}>3 dias ou mais</option><option value={7}>7 dias ou mais</option></select>
          <label className="flex items-center gap-1.5"><input type="checkbox" checked={only} onChange={(e) => setOnly(e.target.checked)} />Só com o produto no objeto</label></div></Card>
      <TenderFollow />
      {!terms.length ? <Empty>Escolha até 8 produtos para procurar.</Empty> : q.isLoading ? <Loading /> : q.error ? <Empty>{(q.error as Error).message} <button type="button" className="font-semibold underline" onClick={() => void q.refetch()}>Tentar de novo</button></Empty> : <>
        {q.data!.failed.length > 0 && <p className="text-amber-600">O portal não respondeu para: {q.data!.failed.join(", ")}.</p>}
        <div className="flex items-center justify-between gap-2"><p>{list.length} {list.length === 1 ? "edital" : "editais"}{q.data!.total > all.length && `. O portal tem ${q.data!.total.toLocaleString("pt-BR")} resultados ao todo, e aqui estão os mais recentes de cada produto`}.</p>{list.length > 0 && <Button size="sm" variant="outline" onClick={() => downloadCsv("licitacoes.csv", ["Órgão", "Cidade", "UF", "Objeto", "Modalidade", "Proposta até", "Link"], list.map((t) => [t.org, t.place, t.uf, t.text, t.kind, t.until ? new Date(t.until).toLocaleString("pt-BR") : "", t.link]))}>CSV</Button>}</div>
        {!list.length && <Empty>Nada aberto com esses filtros. {only && "Desmarque \"Só com o produto no objeto\": muitos editais só citam o produto nos itens."}</Empty>}
        {list.slice(0, show).map((t) => <Card key={t.id} className="space-y-1.5 p-3"><div className="flex items-start justify-between gap-2"><b className="min-w-0 break-words text-sm">{t.org || t.title}</b><span className={`shrink-0 font-semibold ${t.days !== null && t.days < 5 ? "text-rose-600" : "text-primary"}`}>{t.days === null ? "sem prazo informado" : t.days === 0 ? "vence hoje ou amanhã" : `${t.days} ${t.days === 1 ? "dia" : "dias"}`}</span></div>
          <p className="text-muted-foreground">{[t.place && `${t.place}${t.uf && `/${t.uf}`}`, t.kind, t.until && `proposta até ${new Date(t.until).toLocaleString("pt-BR", { dateStyle: "short", timeStyle: "short", timeZone: "America/Sao_Paulo" })}`].filter(Boolean).join(" · ")}</p><p className="break-words">{t.text}</p><p className="text-muted-foreground">Achado por: {t.terms.join(", ")}</p>
          {open === t.id && <Items t={t} terms={terms} />}<div className="flex flex-wrap gap-2"><FollowButton t={t} /><Button size="sm" variant="outline" aria-expanded={open === t.id} onClick={() => setOpen(open === t.id ? "" : t.id)}>{open === t.id ? "Fechar itens" : "Ver itens e valores"}</Button><Button asChild size="sm" variant="ghost"><a href={t.link} target="_blank" rel="noreferrer">Abrir edital</a></Button></div></Card>)}
        {list.length > show && <Button variant="outline" size="sm" className="w-full" onClick={() => setShow(show + 20)}>Mostrar mais ({list.length - show})</Button>}
        <p className="text-muted-foreground">Vale o que está no edital: confira prazo, documentos e exigências antes de enviar proposta. A proposta é feita no portal indicado pelo órgão, não aqui.</p></>}
    </div>);
}
