import { useMemo, useState } from "react";
import { Layers } from "lucide-react";
import ReachOut from "@/components/ReachOut";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { useAuth } from "@/hooks/useAuth";
import { useCrossSell } from "@/hooks/useCrossSell";
import { usePortfolio } from "@/hooks/useRecovery";
import { bulkBuyers } from "@/lib/intelligence/lot10";
import { showDay } from "@/lib/intelligence/lot9";
import { Empty, Loading, brl } from "./shared";

/** Quem compra como empresa ou revenda sem ser tratado como tal. */
export default function BulkTab() {
  const { isAdmin } = useAuth(), p = usePortfolio(), items = useCrossSell(true), [show, setShow] = useState(20), list = useMemo(() => (items.data && p.rows ? bulkBuyers(items.data.rows, p.rows, !isAdmin) : null), [items.data, p.rows, isAdmin]);
  if (p.loading || items.isLoading) return <Loading />;
  if (!list) return <div className="p-3 sm:p-6"><Empty>Não foi possível ler as vendas agora. <button type="button" className="font-semibold underline" onClick={() => { void p.refresh(); void items.refetch(); }}>Tentar de novo</button></Empty></div>;
  return (
    <div className="space-y-3 p-3 text-xs sm:p-6"><div className="max-w-2xl"><h2 className="flex items-center gap-2 text-lg font-black"><Layers className="h-5 w-5 text-primary" /> Compra em quantidade</h2><p className="text-muted-foreground">Clientes que levaram de uma vez muito mais unidades que o normal do produto. Costumam ser revenda, obra ou empresa: vale descobrir o uso e virar o fornecedor fixo.</p></div>
      {!list.length ? <Empty>Nenhum cliente comprou em quantidade fora do normal nos últimos 12 meses, ou todos compraram há menos de 20 dias.</Empty> : <><p>{list.length} {list.length === 1 ? "cliente" : "clientes"}, que compraram {brl(list.reduce((a, b) => a + b.year, 0))} em 12 meses.</p>
        {list.slice(0, show).map((b) => <Card key={b.person.key} className="space-y-2 p-3"><div className="flex items-start justify-between gap-2"><b className="min-w-0 break-words text-sm">{b.person.name || "Cliente"}</b><div className="shrink-0 text-right"><b className="text-sm">{brl(b.year)}</b><p className="text-muted-foreground">em 12 meses</p></div></div>
          <p className="break-words">Levou <b>{b.qty.toLocaleString("pt-BR")} unidades</b> de {b.product}. O normal é {b.usual.toLocaleString("pt-BR")}.</p><p className="text-muted-foreground">{[b.times > 1 ? `Fez isso em ${b.times} datas` : "Fez isso uma vez", `última compra em ${showDay(b.last)}`, b.person.seller].filter(Boolean).join(" · ")}</p>
          <ReachOut id={`quantidade-${b.person.key}`} person={b.person} title={`Compra em quantidade: ${brl(b.year)} em 12 meses`} why={`Levou ${b.qty} unidades de ${b.product}; o normal é ${b.usual}. Descobrir o uso, a frequência e o que mais compra de outros.`} subject="Sobre as suas compras em quantidade" body={`Vi que você levou ${b.qty} unidades de ${b.product} com a gente.\n\nÉ para uso da empresa, obra ou revenda? Se houver uma quantidade que você usa com frequência, me diga qual e de quanto em quanto tempo, que eu preparo um orçamento para o volume todo.`} /></Card>)}
        {list.length > show && <Button size="sm" variant="outline" className="w-full" onClick={() => setShow(show + 20)}>Mostrar mais ({list.length - show})</Button>}</>}
      <p className="text-muted-foreground">Entra quem levou 5 unidades ou mais e pelo menos 5 vezes o normal do produto na mesma data. O normal é o que a maioria dos clientes leva, e só é calculado com 8 compradores ou mais. Desconto por volume segue as regras de aprovação do PDV.</p>
    </div>);
}
