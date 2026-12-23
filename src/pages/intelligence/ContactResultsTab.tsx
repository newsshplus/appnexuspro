import { useMemo } from "react";
import { useNavigate } from "react-router-dom";
import { Medal } from "lucide-react";
import { Card } from "@/components/ui/card";
import { useAuth } from "@/hooks/useAuth";
import { useTeam } from "@/hooks/useQuotes";
import { usePortfolio } from "@/hooks/useRecovery";
import { useTouches } from "@/hooks/useTouches";
import { ANALYSES, resultsBy, type Result } from "@/lib/intelligence/contacts";
import { Empty, Loading, brl, pct } from "./shared";

/** Que análise, e que pessoa, transforma contato em venda. */
export default function ContactResultsTab() {
  const { user, isAdmin } = useAuth(), navigate = useNavigate(), team = useTeam(), p = usePortfolio(), t = useTouches(), names = new Map(team.data || []);
  const r = useMemo(() => (p.rows && t.touches ? resultsBy(isAdmin ? t.touches : t.touches.filter((x) => x.userId === user?.id), p.rows) : null), [p.rows, t.touches, isAdmin, user?.id]);
  if (p.loading || t.loading) return <Loading />;
  if (!r) return <div className="p-3 sm:p-6"><Empty>Não foi possível ler os contatos e as vendas agora. <button type="button" className="font-semibold underline" onClick={() => { void p.refresh(); void t.refetch(); }}>Tentar de novo</button></Empty></div>;
  const row = (x: Result, label: string, go?: () => void) => <div key={x.id} className="flex items-start justify-between gap-3 py-1.5">{go ? <button type="button" className="min-w-0 break-words text-left underline" onClick={go}>{label}</button> : <span className="min-w-0 break-words">{label}</span>}<span className="shrink-0 text-right"><b>{brl(x.revenue)}</b><span className="block text-muted-foreground">{x.bought} de {x.contacted} compraram{x.rate !== null && ` (${pct(x.rate)})`}</span></span></div>;
  return (
    <div className="space-y-3 p-3 text-xs sm:p-6"><div className="max-w-2xl"><h2 className="flex items-center gap-2 text-lg font-black"><Medal className="h-5 w-5 text-primary" /> Qual análise vende</h2><p className="text-muted-foreground">O que os clientes compraram em até 30 dias depois do contato, por análise{isAdmin ? " e por pessoa" : ""}. Use para saber em que lista vale gastar o tempo da equipe.</p></div>
      {!r.total.contacted ? <Empty>Nenhum contato registrado ainda. Use E-mail, ou "Como foi?" depois de ligar, em qualquer lista de clientes. O resultado aparece aqui.</Empty> : <>
        <p className="text-sm"><b>{r.total.contacted.toLocaleString("pt-BR")} {r.total.contacted === 1 ? "contato" : "contatos"}</b>, {r.total.bought} {r.total.bought === 1 ? "compra" : "compras"} e {brl(r.total.revenue)} em 12 meses.</p>
        <Card className="divide-y p-3"><h3 className="pb-1 text-sm font-black">Por análise</h3>{r.analyses.map((x) => row(x, ANALYSES[x.id]?.label || "Outra", ANALYSES[x.id] && (() => navigate(`/vendas?tab=inteligencia&painel=${ANALYSES[x.id].tab}`))))}</Card>
        {isAdmin && <Card className="divide-y p-3"><h3 className="pb-1 text-sm font-black">Por pessoa</h3>{r.people.map((x) => row(x, names.get(x.id) || "Usuário sem vendedor ligado"))}</Card>}</>}
      {r.reasons.length > 0 && <Card className="divide-y p-3"><h3 className="pb-1 text-sm font-black">Por que não compram</h3>{r.reasons.map((x) => <div key={x.label} className="flex justify-between gap-3 py-1.5"><span>{x.label}</span><b>{x.n}</b></div>)}</Card>}
      <p className="text-muted-foreground">Parte dessas compras aconteceria sem o contato: a comparação com clientes parecidos está em Recuperação. A porcentagem aparece com 20 contatos ou mais. Contatos repetidos em 30 dias contam uma vez em cada análise, então a soma das linhas pode passar do total. O registro guarda só um código do cliente.</p>
    </div>);
}
