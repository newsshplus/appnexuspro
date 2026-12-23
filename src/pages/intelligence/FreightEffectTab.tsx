import { useMemo } from "react";
import { PackageSearch } from "lucide-react";
import ReachOut from "@/components/ReachOut";
import { Card } from "@/components/ui/card";
import { useQuotes } from "@/hooks/useQuotes";
import { cleanPhone } from "@/lib/customer-segments";
import { freightEffect } from "@/lib/intelligence/lot8";
import { Empty, Loading, brl, brl2, pct } from "./shared";

const cell = (v: number | null) => (v === null ? <span className="text-muted-foreground">—</span> : pct(v));
/** A partir de que peso o frete derruba a venda, e quais orçamentos abertos estão nessa faixa. */
export default function FreightEffectTab() {
  const q = useQuotes(), r = useMemo(() => (q.deals ? freightEffect(q.deals) : null), [q.deals]);
  if (q.loading) return <Loading />;
  if (q.error) return <div className="p-3 sm:p-6"><Empty>Não foi possível ler os orçamentos agora. <button type="button" className="font-semibold underline" onClick={() => void q.refetch()}>Tentar de novo</button></Empty></div>;
  return (
    <div className="space-y-3 p-3 text-xs sm:p-6"><div className="max-w-2xl"><h2 className="flex items-center gap-2 text-lg font-black"><PackageSearch className="h-5 w-5 text-primary" /> Frete e fechamento</h2><p className="text-muted-foreground">Quanto o frete pesa sobre os produtos e em que ponto a venda deixa de fechar. Orçamentos do PDV dos últimos 12 meses.</p></div>
      {!r ? <Empty>São precisos pelo menos 30 orçamentos encerrados com frete para comparar.</Empty> : <>
        <p className="max-w-2xl text-sm">{r.limit !== null ? <>Quando o frete passa de <b>{r.limit}% do valor dos produtos</b>, <b>de cada 100 orçamentos, cerca de {Math.round(r.drop)} a menos fecham</b>, comparando pedidos de tamanho parecido.</> : "O peso do frete não mostrou diferença clara no fechamento. Se a venda está travando, o motivo deve ser outro."}</p>
        <Card className="overflow-x-auto"><table className="w-full"><thead className="border-b text-left text-muted-foreground"><tr><th className="p-2">Frete</th><th className="p-2 text-right">Orçam.</th><th className="p-2 text-right">Fecham</th><th className="p-2 text-right">Até {brl(r.middle)}</th><th className="p-2 text-right">Acima</th></tr></thead><tbody>{r.bands.map((b) => <tr key={b.label} className="border-b last:border-0"><td className="whitespace-nowrap p-2 font-bold">{b.label}</td><td className="p-2 text-right">{b.n}</td><td className={`p-2 text-right font-bold ${r.limit !== null && b.from >= r.limit ? "text-rose-600" : ""}`}>{cell(b.rate)}</td><td className="p-2 text-right">{cell(b.small)}</td><td className="p-2 text-right">{cell(b.large)}</td></tr>)}</tbody></table></Card>
        {r.open.length > 0 && <><h3 className="text-sm font-black">Abertos com frete pesado: {r.open.length}</h3><p className="text-muted-foreground">Antes de cobrar o cliente, cote outra transportadora, veja retirada ou sugira juntar mais itens no mesmo envio.</p>
          {r.open.slice(0, 20).map(({ deal, pct: p }) => { const o = deal.quote; return <Card key={o.id} className="space-y-2 p-3"><div className="flex items-start justify-between gap-2"><b className="min-w-0 break-words text-sm">{o.customer_name || "Cliente"}</b><b className="shrink-0 text-sm">{brl2(o.total_value)}</b></div><p>Frete de {brl2(o.shipping_value)}, {pct(p)} dos produtos.{o.seller_name && ` ${o.seller_name}.`}</p>
            <ReachOut id={`frete-${o.id}`} person={{ name: o.customer_name || "", phone: cleanPhone(o.customer_phone), email: (o.customer_email || "").trim() }} title={`Rever o frete do orçamento de ${brl2(o.total_value)}`} why={`O frete é ${brl2(o.shipping_value)}, ${pct(p)} dos produtos. Cotar outra opção antes de falar com o cliente.`} subject="Sobre o frete do seu orçamento" body={`Sobre o seu orçamento de ${brl2(o.total_value)}: o frete ficou em ${brl2(o.shipping_value)} e quero ver com você se há uma opção melhor de envio.\n\nVocê tem urgência na entrega? E pretende levar mais algum item? Juntar tudo em um envio pode diluir o frete.`} /></Card>; })}</>}
        <p className="text-muted-foreground">Vários orçamentos para o mesmo cliente em sequência contam como uma negociação. Traço = menos de 10 casos. {r.none > 0 && `${r.none.toLocaleString("pt-BR")} sem frete lançado ficaram fora.`} É uma comparação, não uma prova: outros motivos também pesam.</p></>}
    </div>);
}
