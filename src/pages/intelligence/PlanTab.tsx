import { useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Flag, Target, TrendingUp, Users } from "lucide-react";
import { toast } from "sonner";
import PassMany, { type Row } from "@/components/PassMany";
import UnifiedCard from "@/components/UnifiedCard";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { useTeam } from "@/hooks/useQuotes";
import { useSavedConfig } from "@/hooks/useSavedConfig";
import { useUnified } from "@/hooks/useTouches";
import { ANALYSES, codesOf } from "@/lib/intelligence/contacts";
import { planMembers } from "@/lib/intelligence/planMembers";
import { dailySalesQuery } from "@/lib/intelligence/queries";
import { MAX_MEMBERS, NO_PLAN, PLAN_KEY, closePlan, effortOf, paceOf, pendingMembers, pickMembers, progressOf, span, workDays, type Effort, type PastPlan, type Plan, type PlanStore, type PlanVerdict, type Progress } from "../../../supabase/functions/_shared/sales-plan";
import { Empty, Kpi, Loading, ReadFailed, ReadPartial, brl, pct } from "./shared";

const local = (d = new Date()) => d.toLocaleDateString("sv-SE"), plus = (n: number) => { const d = new Date(); d.setDate(d.getDate() + n); return local(d); };
const br = (s: string) => s.split("-").reverse().join("/"), many = (n: number, a: string, b: string) => `${n.toLocaleString("pt-BR")} ${n === 1 ? a : b}`, one = (v: number) => v.toLocaleString("pt-BR", { maximumFractionDigits: 1 });
const monthEnd = () => { const n = new Date(); return local(new Date(n.getFullYear(), n.getMonth() + 1, 0)); };
const field = "h-10 w-full rounded-md border bg-background px-2 text-sm";

function Verdict({ e }: { e: Effort }) {
  const need = `${many(e.extra, "compra a mais", "compras a mais")} que o costume, de ${brl(e.ticket)} em média, entre ${many(e.people, "cliente", "clientes")}`, share = `${one(e.rate * 100)} a cada 100 contatos`;
  const [tone, title, text] = {
    ritmo: ["border-emerald-500/50", "O ritmo de costume já chega lá", "A loja vende esse valor sem esforço extra. O plano serve para não deixar cair, ou aumente o valor."],
    possivel: ["border-emerald-500/50", "Dá para fechar com esta lista", `Precisa de ${need}: ${share}.`],
    puxado: ["border-amber-500/50", "Possível, mas puxado", `Precisa de ${need}: ${share}. Vale começar já e falar com todos.`],
    nao_fecha: ["border-destructive/50", "Só com esta lista, não fecha", `Precisaria de ${need}: ${share}. Isso é raro. Diminua o valor, aumente o prazo ou conte com venda para cliente novo.`],
    sem_lista: ["border-destructive/50", "Falta com quem falar", "Não há clientes com histórico suficiente para cobrir o que falta."],
  }[e.level];
  return <Card className={`space-y-1 p-3 ${tone}`}><b className="text-sm">{title}</b><p>{text}</p></Card>;
}

const RESULT: Record<PlanVerdict, string> = {
  cedo: "Ainda é cedo para saber se o contato está fazendo diferença. Faltam compras para comparar.",
  acima: "Quem recebeu contato está comprando mais do que quem ficou sem contato. A diferença dificilmente é acaso.",
  igual: "Por enquanto, quem recebeu contato compra o mesmo que quem ficou sem contato. A diferença pode ser acaso.",
  abaixo: "Quem recebeu contato está comprando menos do que quem ficou sem contato. Reveja a conversa e a oferta.",
};
function Compare({ p }: { p: Progress }) {
  return (
    <Card className="space-y-2 p-3"><b className="text-sm">O contato está fazendo diferença?</b><p>{RESULT[p.verdict]}</p>
      <div className="grid gap-2 sm:grid-cols-2">{([["Depois do contato", p.touched], ["Antes ou sem contato", p.quiet]] as const).map(([t, s]) => <div key={t} className="rounded-md border p-2"><b>{t}</b><p>{many(s.people, "cliente", "clientes")}, {many(s.bought, "comprou", "compraram")}</p><p className="text-muted-foreground">O costume seria {one(s.expected)} até aqui. Vendido: {brl(s.revenue)}.</p></div>)}</div></Card>);
}

function Past({ list }: { list: PastPlan[] }) {
  if (!list.length) return null;
  return <Card className="space-y-2 p-3"><b className="text-sm">Planos anteriores</b>{list.map((x) => <div key={x.id} className="border-t pt-2"><p><b>{br(x.from)} a {br(x.to)}</b>: {brl(x.sold)} de {brl(x.goal)} ({pct(x.goal ? (x.sold / x.goal) * 100 : 0)})</p><p className="text-muted-foreground">{x.touched.people} de {many(x.members, "cliente contatado", "clientes contatados")}; {many(x.touched.bought, "comprou", "compraram")} depois, onde o costume seria {one(x.touched.expected)}.</p></div>)}</Card>;
}

/** Quanto vender, até quando e com quem falar. Só o administrador monta; nada é enviado a cliente e a meta oficial não muda. */
export default function PlanTab() {
  const u = useUnified(), team = useTeam(), daily = useQuery(dailySalesQuery), cfg = useSavedConfig<PlanStore>(PLAN_KEY, NO_PLAN);
  const [to, setTo] = useState(plus(29)), [typed, setTyped] = useState<string | null>(null), [perDay, setPerDay] = useState(10), [busy, setBusy] = useState(false), [ask, setAsk] = useState(false), [show, setShow] = useState(10);
  const today = local(), plan = cfg.value.active, valid = to >= today && span(today, to) <= 90, days = valid ? span(today, to) : 1, work = valid ? workDays(today, to).length : 0;
  const pace = useMemo(() => (daily.data ? paceOf(daily.data, days, today) : null), [daily.data, days, today]);
  const round = (v: number) => Math.round(v / 100) * 100, text = typed ?? (pace ? String(round(pace.mean * 1.1)) : ""), goal = Number(text.replace(/\D/g, "")) || 0;
  const members = useMemo(() => pickMembers(planMembers(u.list || [], u.clients, team.data || [], days), work * perDay), [u.list, u.clients, team.data, days, work, perDay]);
  const effort = useMemo(() => (pace ? effortOf(goal, pace.mean, members) : null), [goal, pace, members]);
  const why = useMemo(() => { const m = new Map<string, number>(); members.forEach((x) => m.set(x.a, (m.get(x.a) || 0) + 1)); return [...m].sort((a, b) => b[1] - a[1]); }, [members]);
  const progress = useMemo(() => { if (!plan || !u.rows || !u.touches || !daily.data) return null; const sold = daily.data.reduce((a, d) => (d.date >= plan.from && d.date <= plan.to ? a + d.value : a), 0); return progressOf(plan, u.touches, u.rows, today, sold); }, [plan, u.rows, u.touches, daily.data, today]);
  const next = useMemo(() => { if (!plan || !u.rows || !u.touches || !u.list) return []; const by = new Map(u.list.flatMap((x) => codesOf(x.person).map((c) => [c, x] as const))); return [...new Set(pendingMembers(plan, u.touches, u.rows).flatMap((m) => { const x = m.c.map((c) => by.get(c)).find(Boolean); return x ? [x] : []; }))]; }, [plan, u.list, u.rows, u.touches]);
  const retry = () => { u.refresh(); void daily.refetch(); void team.refetch(); };

  if (u.loading || daily.isLoading || cfg.loading || team.isLoading) return <Loading />;
  if (!u.list || !daily.data || cfg.failed) return <div className="p-3 sm:p-6"><ReadFailed onRetry={() => (cfg.failed ? window.location.reload() : retry())} /></div>;
  const save = async (f: (s: PlanStore) => PlanStore, ok: string) => { setBusy(true); try { await cfg.save(f); setAsk(false); toast.success(ok); } catch (e: any) { toast.error(`Não foi possível salvar: ${e?.message || "sem conexão"}`); } finally { setBusy(false); } };
  const start = () => save((s) => { if (s.active) throw new Error("já existe um plano em andamento"); const x: Plan = { id: String(Date.now()), from: today, to, goal, pace: Math.round(pace!.mean), perDay, members }; return { ...s, active: x }; }, "Plano criado. A partir de amanhã, o sino avisa o que falta.");
  // O aviso da manhã passa a contar o cliente para quem o recebeu.
  const passed = (rows: Row[]) => { const to = new Map(rows.flatMap((r) => codesOf(r.u.person).map((c) => [c, r.id] as const))); void cfg.save((s) => (s.active ? { ...s, active: { ...s.active, members: s.active.members.map((m) => { const id = m.c.map((c) => to.get(c)).find(Boolean); return id ? { ...m, s: id } : m; }) } } : s)).catch(() => toast.warning("Clientes passados, mas o aviso da manhã pode não contar com eles.")); };
  const partial = u.missing.length > 0 && <ReadPartial parts={u.missing} onRetry={retry} />;
  const head = <div className="max-w-2xl"><h2 className="flex items-center gap-2 text-lg font-black"><Target className="h-5 w-5 text-primary" /> Plano de venda</h2><p className="text-muted-foreground">{plan ? "Quanto já vendeu, quanto falta e com quem falar hoje." : "Diga quanto quer vender e até quando. O sistema mostra se dá, quanto falta além do costume e com quais clientes falar."}</p></div>;

  if (plan) {
    if (!progress) return <div className="space-y-3 p-3 sm:p-6">{head}<ReadFailed onRetry={retry} /></div>;
    const p = progress, done = Math.min(100, plan.goal ? (p.sold / plan.goal) * 100 : 0), hit = p.sold >= plan.goal;
    return (
      <div className="space-y-3 p-3 text-xs sm:p-6">{head}{partial}
        <Card className="space-y-2 p-3"><div className="flex flex-wrap items-baseline justify-between gap-2"><p className="text-xl font-black">{brl(p.sold)} <span className="text-sm font-semibold text-muted-foreground">de {brl(plan.goal)}</span></p><span>{p.ended ? `Terminou em ${br(plan.to)}` : `Dia ${p.day} de ${p.days}, até ${br(plan.to)}`}</span></div>
          <div role="progressbar" aria-label="Vendido do plano" aria-valuenow={Math.round(done)} aria-valuemin={0} aria-valuemax={100} className="relative h-3 overflow-hidden rounded-full bg-muted"><div className="h-full rounded-full bg-primary" style={{ width: `${done}%` }} /></div>
          <p>{hit ? "O valor do plano já foi alcançado." : p.ended ? `Faltaram ${brl(plan.goal - p.sold)}.` : p.workLeft ? `Faltam ${brl(plan.goal - p.sold)}: ${brl(p.needPerDay)} por dia de trabalho. Até aqui, a média é ${brl(p.soldPerDay)}.` : `Faltam ${brl(plan.goal - p.sold)} e não há mais dia de trabalho no prazo.`}</p></Card>
        <div className="grid grid-cols-2 gap-2 sm:grid-cols-4"><Kpi icon={Flag} label="Falar hoje" value={p.today} sub="para dar tempo de todos" /><Kpi icon={Users} label="Contatados" value={`${p.contacted} de ${plan.members.length}`} sub={`${p.pending} ainda sem contato`} /><Kpi icon={TrendingUp} label="Compraram depois" value={p.touched.bought} sub={`o costume seria ${one(p.touched.expected)}`} /><Kpi icon={Target} label="Ritmo de costume" value={brl(plan.pace)} sub="no mesmo número de dias" /></div>
        <Compare p={p} />
        {!p.ended && (next.length ? <><h3 className="text-sm font-black">Com quem falar agora</h3><PassMany list={next} record={u.record} title="Passar clientes do plano à equipe" onPassed={passed} />{next.slice(0, show).map((x) => <UnifiedCard key={x.id} u={x} />)}{next.length > show && <Button size="sm" variant="outline" className="w-full" onClick={() => setShow(show + 10)}>Mostrar mais ({next.length - show})</Button>}{p.pending > next.length && <p className="text-muted-foreground">{many(p.pending - next.length, "cliente do plano não tem", "clientes do plano não têm")} motivo de contato hoje, ou {p.pending - next.length === 1 ? "está" : "estão"} com retorno marcado ou outra pessoa.</p>}</> : <Empty>Ninguém do plano esperando contato agora.</Empty>)}
        <Card className="space-y-2 p-3">{ask ? <><p>{p.ended ? "Guardar o resultado e liberar para um novo plano?" : "Encerrar antes do prazo? O resultado até aqui fica guardado. Contatos e vendas não mudam."}</p><div className="flex gap-2"><Button size="sm" disabled={busy} onClick={() => void save((s) => (s.active?.id === plan.id ? closePlan(s, p) : s), "Plano encerrado.")}>{busy ? "Salvando..." : "Encerrar plano"}</Button><Button size="sm" variant="outline" disabled={busy} onClick={() => setAsk(false)}>Cancelar</Button></div></> : <Button size="sm" variant={p.ended ? "default" : "outline"} onClick={() => setAsk(true)}>Encerrar plano</Button>}</Card>
        <Past list={cfg.value.past} />
        <p className="text-muted-foreground">"Costume" é a chance que cada cliente já tinha de comprar nesses dias, pelo histórico. Vendido usa a mesma conta do faturamento oficial. A meta da empresa e a dos vendedores não mudam.</p></div>);
  }
  return (
    <div className="space-y-3 p-3 text-xs sm:p-6">{head}{partial}
      <Card className="grid gap-3 p-3 sm:grid-cols-3">
        <label className="space-y-1"><b>Quero vender (R$)</b><input className={field} inputMode="numeric" value={goal ? goal.toLocaleString("pt-BR") : ""} onChange={(e) => setTyped(e.target.value)} /></label>
        <label className="space-y-1"><b>Até o dia</b><input className={field} type="date" min={today} max={plus(89)} value={to} onChange={(e) => setTo(e.target.value)} /></label>
        <label className="space-y-1"><b>Contatos por dia de trabalho</b><select className={field} value={perDay} onChange={(e) => setPerDay(Number(e.target.value))}>{[5, 10, 20, 30, 50].map((x) => <option key={x} value={x}>{x}</option>)}</select></label>
        <div className="flex flex-wrap gap-2 sm:col-span-3">{([["7 dias", plus(6)], ["15 dias", plus(14)], ["30 dias", plus(29)], ["Fim do mês", monthEnd()]] as const).map(([t, d]) => <Button key={t} size="sm" variant={to === d ? "default" : "outline"} className="h-8" onClick={() => setTo(d)}>{t}</Button>)}
          {pace && <><Button size="sm" variant="outline" className="h-8" onClick={() => setTyped(String(round(pace.mean * 1.1)))}>10% acima do costume</Button><Button size="sm" variant="outline" className="h-8" onClick={() => setTyped(String(round(pace.mean * 1.2)))}>20% acima</Button>{!!pace.lastYear && <Button size="sm" variant="outline" className="h-8" onClick={() => setTyped(String(round(pace.lastYear!)))}>Igual ao ano passado</Button>}</>}</div></Card>
      {!valid ? <Empty>Escolha um dia entre hoje e os próximos 90 dias.</Empty> : !pace || !effort ? <Empty>A loja ainda não tem vendas suficientes para comparar esse prazo. Escolha um prazo menor.</Empty> : !goal ? <Empty>Digite quanto quer vender.</Empty> : <>
        <div className="grid grid-cols-2 gap-2 sm:grid-cols-4"><Kpi icon={TrendingUp} label="Costume da loja" value={brl(pace.mean)} sub={`de ${brl(pace.low)} a ${brl(pace.high)} em ${many(days, "dia", "dias")}`} /><Kpi icon={Target} label="Falta além disso" value={brl(effort.gap)} sub={pace.lastYear ? `ano passado: ${brl(pace.lastYear)}` : `média de ${pace.n} períodos`} /><Kpi icon={Users} label="Clientes na lista" value={effort.people} sub={`${many(work, "dia", "dias")} de trabalho`} /><Kpi icon={Flag} label="Já deve vir deles" value={brl(effort.expected)} sub={`de ${brl(effort.low)} a ${brl(effort.high)}`} /></div>
        <Verdict e={effort} />
        {!work && <p className="text-amber-600">Não há dia de trabalho nesse prazo.</p>}
        {why.length > 0 && <Card className="space-y-2 p-3"><b className="text-sm">Por que falar com eles</b><ul className="grid gap-1 sm:grid-cols-2">{why.map(([a, n]) => <li key={a} className="flex justify-between gap-2 border-b py-1"><span>{ANALYSES[a]?.label || "Outro motivo"}</span><b>{n}</b></li>)}</ul></Card>}
        <Button disabled={busy || !members.length} onClick={() => void start()}>{busy ? "Salvando..." : `Começar com ${many(members.length, "cliente", "clientes")}`}</Button></>}
      <Past list={cfg.value.past} />
      <p className="text-muted-foreground">"Já deve vir deles" faz parte do costume da loja e não é somado de novo. Entram primeiro os clientes que mais devem render, até {MAX_MEMBERS}. O plano guarda só códigos, sem nome nem contato. A meta da empresa e a dos vendedores não mudam, e nada é enviado a cliente.</p></div>);
}
