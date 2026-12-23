import { useMemo, useState } from "react";
import { Download, ListChecks } from "lucide-react";
import { toast } from "sonner";
import UnifiedCard from "@/components/UnifiedCard";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { useAuth } from "@/hooks/useAuth";
import { useTeam } from "@/hooks/useQuotes";
import { useUnified } from "@/hooks/useTouches";
import { downloadCsv } from "@/lib/csv";
import { ANALYSES, type Unified } from "@/lib/intelligence/contacts";
import { notifySeller, passLead } from "@/lib/intelligence/passLead";
import type { Lead } from "../../../supabase/functions/_shared/recovery";
import { Empty, Loading, brl } from "./shared";

/** Passa os primeiros da lista a um vendedor. Mostra quem e quanto antes de confirmar. */
function PassMany({ list, record }: { list: Unified[]; record: ReturnType<typeof useUnified>["record"] }) {
  const { user } = useAuth(), team = useTeam(), [to, setTo] = useState(""), [n, setN] = useState(5), [ask, setAsk] = useState(false), [busy, setBusy] = useState(false), pick = list.slice(0, n), s = team.data?.find(([u]) => u === to);
  const run = async () => {
    if (!s || !user) return; setBusy(true); let ok = 0; const bad: string[] = []; let unlogged = 0;
    for (const u of pick) { const m = u.motives[0]; try { await passLead(u.person as unknown as Lead, { user_id: s[0] }, user.id, m.title, u.motives.map((x) => x.why).join(" "), true); ok++; } catch { bad.push(u.person.name || "Cliente"); continue; } try { await record(u.person, m.analysis, "repassado", undefined, undefined, m.lead); } catch { unlogged++; } }
    const told = ok ? await notifySeller(s[0], user.id, ok) : true; setBusy(false); setAsk(false);
    if (ok) toast.success(`${ok} ${ok === 1 ? "cliente passado" : "clientes passados"} para ${s[1]}.${told ? "" : " O aviso no sino não foi enviado."}${unlogged ? ` ${unlogged} podem continuar na lista.` : ""}`);
    if (bad.length) toast.error(`Não foi possível passar: ${bad.join(", ")}.`);
  };
  return (
    <Card className="space-y-2 p-3"><b>Passar vários de uma vez</b><div className="flex flex-wrap items-center gap-2"><span>Os</span><select aria-label="Quantos clientes" className="h-8 rounded-md border bg-background px-2" value={n} onChange={(e) => { setN(Number(e.target.value)); setAsk(false); }}>{[5, 10, 20].map((x) => <option key={x} value={x}>{x}</option>)}</select><span>primeiros para</span><select aria-label="Vendedor" className="h-8 max-w-[10rem] rounded-md border bg-background px-2" value={to} onChange={(e) => { setTo(e.target.value); setAsk(false); }}><option value="">escolher...</option>{(team.data || []).map(([u, name]) => <option key={u} value={u}>{name}</option>)}</select>{!ask && <Button size="sm" className="h-8" disabled={!s || !pick.length} onClick={() => setAsk(true)}>Conferir</Button>}</div>
      {ask && s && <div className="space-y-2 rounded-md border border-primary/40 p-2"><p>{pick.map((u) => u.person.name || "Cliente").join(", ")}.</p><p>{pick.length} {pick.length === 1 ? "cliente vai" : "clientes vão"} para a carteira de {s[1]} no CRM, com tarefa para hoje no Meu dia. Vendas já feitas, metas e comissão não mudam.</p><div className="flex gap-2"><Button size="sm" disabled={busy} onClick={() => void run()}>{busy ? "Passando..." : `Passar para ${s[1]}`}</Button><Button size="sm" variant="outline" disabled={busy} onClick={() => setAsk(false)}>Cancelar</Button></div></div>}</Card>);
}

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
