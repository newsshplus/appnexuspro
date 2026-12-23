import { useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { MapPinned } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { buildCustomers } from "@/lib/customer-segments";
import { breakEven, regionStudy, type RegionRow } from "@/lib/intelligence/lot5";
import { loadPurchaseRows } from "@/lib/purchase-rows";
import { Empty, Loading, brl } from "./shared";

const n = (v: number, d = 0) => v.toLocaleString("pt-BR", { maximumFractionDigits: d }), number = (s: string) => Number(s.replace(/\./g, "").replace(",", ".")) || 0;
/** Onde vale abrir representante, depósito ou ponto, com a conta do que a região precisa vender para se pagar. */
export default function NewRegionTab() {
  const [cost, setCost] = useState("8.000"), [margin, setMargin] = useState("25"), [show, setShow] = useState(10);
  const q = useQuery({ queryKey: ["region-study"], staleTime: 10 * 60_000, retry: false, queryFn: async () => { const { rows, truncated } = await loadPurchaseRows(730); return { rows: rows as RegionRow[], customers: buildCustomers(rows), truncated }; } });
  const r = useMemo(() => (q.data ? regionStudy(q.data.rows, q.data.customers) : null), [q.data]);
  if (q.isLoading) return <Loading />;
  if (q.error || !r) return <div className="p-3 sm:p-6"><Empty>Não foi possível ler as vendas agora.</Empty></div>;
  return (
    <div className="space-y-3 p-3 text-xs sm:p-6"><div><h2 className="flex items-center gap-2 text-lg font-black"><MapPinned className="h-5 w-5 text-primary" /> Nova região</h2><p className="text-muted-foreground">Quanto cada estado compra por ano, quanto o frete pesa e qual passo faz sentido. Marketplace fica de fora.</p></div>
      <Card className="flex flex-wrap items-end gap-3 p-3"><label>Custo por mês da estrutura (R$)<Input className="h-9 w-36" inputMode="decimal" value={cost} onChange={(e) => setCost(e.target.value)} /></label><label>Margem depois dos custos da venda (%)<Input className="h-9 w-24" inputMode="decimal" value={margin} onChange={(e) => setMargin(e.target.value)} /></label><p className="basis-full text-muted-foreground">Estes dois números são exemplos: troque pelos seus para a conta valer.</p></Card>
      {q.data!.truncated && <p className="text-amber-600">O histórico é grande e a parte mais antiga ficou de fora.</p>}
      {!r.list.length ? <Empty>Nenhuma venda com estado preenchido nos últimos 12 meses.</Empty> : r.list.slice(0, show).map((x) => { const b = breakEven(x, number(cost), number(margin)); return <Card key={x.uf} className="space-y-1 p-3"><div className="flex flex-wrap items-center justify-between gap-2"><b className="text-base">{x.uf}: {x.idea}</b><b className="text-sm">{brl(x.yearly)} em 12 meses</b></div>
        <p>Por quê: {x.why}.</p><p className="text-muted-foreground">{x.customers} {x.customers === 1 ? "cliente" : "clientes"} em 24 meses, {n(x.repeat)}% compraram mais de uma vez{x.growth !== null && ` · ${x.growth >= 0 ? "cresceu" : "caiu"} ${n(Math.abs(x.growth))}% contra o ano anterior`}{x.freightPct !== null && ` · frete é ${n(x.freightPct, 1)}% da venda (média: ${n(r.freightPct || 0, 1)}%)`}</p>
        {x.stopped > 0 && <p className="text-muted-foreground">Clientes parados há 120 dias ou mais compravam {brl(x.stopped)} por ano.</p>}
        {x.cities.length > 0 && <p>Onde se concentra: {x.cities.map((c) => `${c.name} (${brl(c.yearly)} por ano)`).join(", ")}.</p>}
        {b && <p className="font-semibold">Para se pagar, precisa vender {brl(b.need)} a mais por mês{b.growth !== null && `, ${n(b.growth)}% acima do que a região vende hoje`}.</p>}</Card>; })}
      {r.list.length > show && <Button size="sm" variant="outline" className="w-full" onClick={() => setShow(99)}>Mostrar os {r.list.length} estados</Button>}
      <p className="text-muted-foreground">O frete usado é o valor cobrado na nota, não o que a transportadora cobrou de vocês. A sugestão aponta onde estudar; aluguel, imposto do estado e equipe ficam por sua conta.</p>
    </div>);
}
