import { useMemo, useState } from "react";
import { Download, ListChecks } from "lucide-react";
import PassMany from "@/components/PassMany";
import UnifiedCard from "@/components/UnifiedCard";
import { Button } from "@/components/ui/button";
import { useUnified } from "@/hooks/useTouches";
import { downloadCsv } from "@/lib/csv";
import { ANALYSES } from "@/lib/intelligence/contacts";
import { Empty, Loading, brl } from "./shared";

/** Todas as análises de contato em uma lista só: um cartão por cliente, na ordem do que deve render. */
export default function UnifiedTab() {
  const { list, loading, missing, isAdmin, record, refresh } = useUnified(), [why, setWhy] = useState(""), [seller, setSeller] = useState(""), [show, setShow] = useState(15);
  const all = useMemo(() => list || [], [list]), counts = useMemo(() => { const m = new Map<string, number>(); all.forEach((u) => u.motives.forEach((x) => m.set(x.analysis, (m.get(x.analysis) || 0) + 1))); return Object.keys(ANALYSES).filter((k) => m.has(k)).map((k) => [k, m.get(k)!] as const); }, [all]), sellers = useMemo(() => [...new Set(all.map((u) => u.seller))].sort(), [all]);
  if (loading) return <Loading />;
  if (!list) return <div className="p-3 sm:p-6"><Empty>Não foi possível montar a lista agora. <button type="button" className="font-semibold underline" onClick={refresh}>Tentar de novo</button></Empty></div>;
  const shown = all.filter((u) => (!why || u.motives.some((m) => m.analysis === why)) && (!seller || (u.seller || "-") === seller)), several = shown.filter((u) => u.motives.length > 1).length;
  return (
    <div className="space-y-3 p-3 text-xs sm:p-6"><div className="max-w-2xl"><h2 className="flex items-center gap-2 text-lg font-black"><ListChecks className="h-5 w-5 text-primary" /> Lista única</h2><p className="text-muted-foreground">Um cartão por cliente, com todos os motivos que as análises encontraram. Quem recebeu contato em qualquer tela sai daqui por 15 dias.</p></div>
      {missing.length > 0 && <p className="text-amber-600">Não foi possível ler: {missing.join(", ")}. A lista pode estar incompleta.</p>}
      <div className="flex flex-wrap gap-2"><select aria-label="Filtrar por motivo" className="h-9 min-w-0 max-w-full rounded-md border bg-background px-2" value={why} onChange={(e) => { setWhy(e.target.value); setShow(15); }}><option value="">Todos os motivos ({all.length})</option>{counts.map(([k, n]) => <option key={k} value={k}>{ANALYSES[k].label} ({n})</option>)}</select>
        {isAdmin && <select aria-label="Filtrar por vendedor" className="h-9 max-w-full rounded-md border bg-background px-2" value={seller} onChange={(e) => { setSeller(e.target.value); setShow(15); }}><option value="">Todos os vendedores</option>{sellers.map((s) => <option key={s || "-"} value={s || "-"}>{s || "Sem vendedor"}</option>)}</select>}
        {isAdmin && shown.length > 0 && <Button size="sm" variant="outline" className="h-9" onClick={() => downloadCsv("lista-unica.csv", ["Cliente", "Telefone", "E-mail", "Vendedor", "Deve render", "Motivos", "Detalhe"], shown.map((u) => [u.person.name, u.person.phone, u.person.email, u.seller, u.expected === null ? "" : Math.round(u.expected), u.motives.map((m) => ANALYSES[m.analysis].label).join(" + "), u.motives.map((m) => m.why).join(" ")]))}><Download className="mr-1 h-3.5 w-3.5" />CSV</Button>}</div>
      {!shown.length ? <Empty>Nenhum cliente com motivo de contato agora.</Empty> : <><p className="text-sm"><b>{shown.length} {shown.length === 1 ? "cliente" : "clientes"}</b>{several > 0 && `, ${several} com mais de um motivo`}.</p>
        {isAdmin && <PassMany list={shown} record={record} />}
        {shown.slice(0, show).map((u) => <UnifiedCard key={u.id} u={u} />)}
        {shown.length > show && <Button size="sm" variant="outline" className="w-full" onClick={() => setShow(show + 15)}>Mostrar mais ({shown.length - show})</Button>}</>}
      <p className="text-muted-foreground">"Deve render" é a chance de compra em 30 dias pelo histórico da loja vezes o valor de costume; em orçamento, usa quantos com a mesma idade ainda fecharam. Sem histórico suficiente, o valor não aparece e o cliente vai para o fim. Dois cadastros só viram um cliente se o contato e o primeiro nome forem iguais.</p>
    </div>);
}
