import { useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { downloadCsv } from "@/lib/csv";
import type { Pair } from "@/lib/intelligence/basketPairs";
import { kits } from "@/lib/intelligence/kits";
import { margin90Query, stockQuery } from "@/lib/intelligence/queries";
import { brl2, pct } from "@/pages/intelligence/shared";

const num = (s: string, max: number) => Math.min(max, Math.max(0, Number(s.replace(",", ".")) || 0));

/** Kits a partir dos pares que já saem juntos, com preço, margem e quantos a mais pagam o desconto. Usa custo: só administrador. */
export default function KitBuilder({ pairs, days }: { pairs: Pair[]; days: number }) {
  const margin = useQuery(margin90Query), stock = useQuery(stockQuery), [off, setOff] = useState("5"), [min, setMin] = useState("25"), [all, setAll] = useState(false);
  const d = num(off, 50), v = useMemo(() => (margin.data ? kits(pairs, margin.data.produtos, stock.data?.bySku || new Map(), num(off, 50), num(min, 90)) : null), [pairs, margin.data, stock.data, off, min]);
  if (margin.isLoading) return <p className="text-xs text-muted-foreground">Calculando kits com margem…</p>;
  if (!v) return <p className="text-xs text-amber-600">Não consegui ler os custos: kits com margem indisponíveis agora.</p>;
  return (
    <Card className="space-y-3 p-3 text-xs sm:p-4">
      <div className="flex flex-wrap items-start justify-between gap-2"><div className="max-w-xl"><h3 className="text-sm font-black">Kits prontos para montar</h3><p className="text-muted-foreground">Pares com 5 pedidos ou mais, com o preço médio e o custo dos últimos 90 dias. Imposto, taxa e frete não estão na margem.</p></div>
        <Button size="sm" variant="outline" disabled={!v.list.length} onClick={() => downloadCsv("kits.csv", ["Produto 1", "SKU 1", "Produto 2", "SKU 2", "Pedidos juntos", "Preço separado", "Preço do kit", "Lucro bruto", "Margem %", "Kits a mais para pagar o desconto", "Kits em estoque"], v.list.map((k) => [k.a.name, k.a.sku, k.b.name, k.b.sku, k.orders, k.full.toFixed(2).replace(".", ","), k.price.toFixed(2).replace(".", ","), k.profit.toFixed(2).replace(".", ","), k.marginPct.toFixed(1).replace(".", ","), k.extra ?? "", k.stock ?? ""]))}>CSV</Button></div>
      <div className="grid max-w-sm grid-cols-2 gap-3"><label>Desconto do kit (%)<Input inputMode="decimal" className="h-9" value={off} onChange={(e) => setOff(e.target.value)} /></label><label>Margem mínima (%)<Input inputMode="decimal" className="h-9" value={min} onChange={(e) => setMin(e.target.value)} /></label></div>
      {v.list.length === 0 && <p>Nenhum par atende a essa margem com esse desconto.</p>}
      {v.list.slice(0, all ? 60 : 8).map((k) => <div key={k.id} className="flex items-start justify-between gap-3 border-t pt-2"><div className="min-w-0"><p className="break-words text-sm font-bold">{k.a.name} + {k.b.name}</p><p className="text-muted-foreground">{k.orders} pedidos já levaram os dois{k.stock == null ? "" : ` · dá para montar ${Math.floor(k.stock).toLocaleString("pt-BR")}`}</p>{d > 0 && <p>Precisa vender {k.extra} a mais em {days} dias para o desconto se pagar.</p>}</div><div className="shrink-0 text-right"><p className="text-sm font-bold">{brl2(k.price)}</p>{d > 0 && <p className="text-muted-foreground line-through">{brl2(k.full)}</p>}<p className="text-emerald-600">lucro {brl2(k.profit)} ({pct(k.marginPct)})</p></div></div>)}
      {v.list.length > 8 && <Button size="sm" variant="ghost" onClick={() => setAll(!all)}>{all ? "Mostrar menos" : `Ver mais (${v.list.length})`}</Button>}
      {(v.noCost > 0 || v.thin > 0) && <p className="text-muted-foreground">Ficaram de fora: {v.noCost} por falta de custo e {v.thin} por margem baixa.</p>}
    </Card>);
}
