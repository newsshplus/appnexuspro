import { useMemo } from "react";
import { useQuery } from "@tanstack/react-query";
import { ClipboardCheck, Copy } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { useCrossSell } from "@/hooks/useCrossSell";
import { usePurchaseRows } from "@/hooks/usePurchaseRows";
import { useQuotes, useTeam } from "@/hooks/useQuotes";
import { checkText, checkup } from "@/lib/intelligence/checkup";
import { cancelQuery, catalogQuery, dispatchQuery, ownersQuery } from "@/lib/intelligence/queries";
import { Loading } from "./shared";

/** Conferência com os dados reais: mostra se cada análise tem base e copia um resumo sem dados de clientes. */
export default function CheckupTab() {
  const quotes = useQuotes(), sales = usePurchaseRows(), items = useCrossSell(true), team = useTeam(), crm = useQuery(ownersQuery), catalog = useQuery(catalogQuery), sent = useQuery(dispatchQuery), cancels = useQuery(cancelQuery), all = [sales, items, team, crm, catalog, sent, cancels], loading = quotes.loading || all.some((x) => x.isLoading);
  const groups = useMemo(() => (loading ? null : checkup({ quotes: quotes.quotes, sales: sales.data, items: items.data?.rows, team: team.data, crm: crm.data, catalog: catalog.data, dispatch: sent.data, cancels: cancels.data })), [loading, quotes.quotes, sales.data, items.data, team.data, crm.data, catalog.data, sent.data, cancels.data]);
  if (!groups) return <Loading />;
  const warns = groups.flatMap((g) => g.lines).filter((l) => l.warn).length, copy = async () => { try { await navigator.clipboard.writeText(checkText(groups)); toast.success("Resumo copiado."); } catch { toast.error("Não foi possível copiar."); } };
  return (
    <div className="space-y-3 p-3 text-xs sm:p-6"><div className="max-w-2xl"><h2 className="flex items-center gap-2 text-lg font-black"><ClipboardCheck className="h-5 w-5 text-primary" /> Conferir as análises</h2><p className="text-muted-foreground">Mostra se há dados reais suficientes por trás das análises novas e o que está atrapalhando. O resumo leva só contagens e totais, sem nome, contato ou número de pedido.</p></div>
      <div className="flex flex-wrap items-center gap-2"><Button size="sm" onClick={() => void copy()}><Copy className="mr-1 h-3.5 w-3.5" />Copiar resumo</Button><Button size="sm" variant="outline" onClick={() => { void quotes.refetch(); all.forEach((x) => void x.refetch()); }}>Ler de novo</Button><span className={warns ? "font-semibold text-amber-600" : "font-semibold text-emerald-600"}>{warns ? `${warns} ${warns === 1 ? "ponto" : "pontos"} de atenção` : "Nenhum ponto de atenção"}</span></div>
      <div className="grid gap-3 lg:grid-cols-2">{groups.map((g) => <Card key={g.title} className="divide-y p-3"><h3 className="pb-2 text-sm font-black">{g.title}</h3>{g.lines.map((l) => <div key={l.label} className="py-1.5"><p className="flex justify-between gap-3"><span className="shrink-0">{l.label}</span><b className="min-w-0 break-words text-right">{l.value}</b></p>{l.warn && <p className="mt-1 text-amber-600">{l.warn}</p>}</div>)}</Card>)}</div>
    </div>);
}
