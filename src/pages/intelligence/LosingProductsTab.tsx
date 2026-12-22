import { useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { TrendingDown, Wallet } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { useCrossSell } from "@/hooks/useCrossSell";
import { downloadCsv } from "@/lib/csv";
import { losingProducts } from "@/lib/intelligence/productMoves";
import { stockQuery } from "@/lib/intelligence/queries";
import { Empty, Kpi, Loading, brl } from "./shared";

/** Produtos que vendem menos que o normal, já descontada a época do ano e o movimento da loja. */
export default function LosingProductsTab() {
  const items = useCrossSell(true), stock = useQuery(stockQuery), [q, setQ] = useState("");
  const v = useMemo(() => (items.data ? losingProducts(items.data.rows, stock.data?.bySku || new Map()) : null), [items.data, stock.data]);
  const shown = (v?.list || []).filter((l) => !q.trim() || `${l.name} ${l.sku}`.toLowerCase().includes(q.trim().toLowerCase()));
  return (
    <div className="space-y-4 p-3 sm:p-6">
      <div className="flex flex-wrap items-start justify-between gap-3"><div className="max-w-2xl"><h2 className="flex items-center gap-2 text-lg font-black"><TrendingDown className="h-5 w-5 text-primary" /> Produtos em queda</h2>
        <p className="text-xs text-muted-foreground">Compara os últimos 90 dias com os mesmos 90 dias do ano passado, já corrigidos pelo movimento geral da loja. Só entra queda grande demais para ser acaso.</p></div>
        <Button size="sm" variant="outline" disabled={!v?.list.length} onClick={() => downloadCsv("produtos-em-queda.csv", ["SKU", "Produto", "Ano passado", "Esperado", "Vendeu", "Venda perdida", "Estoque", "O que olhar"], v!.list.map((l) => [l.sku, l.name, l.before, Math.round(l.expected), l.now, Math.round(l.lost), l.stock ?? "", l.hint]))}>CSV</Button></div>
      {items.isLoading || stock.isLoading ? <Loading /> : items.isError || !v ? <Empty>Não foi possível ler as vendas por produto agora.</Empty> : v.market === null ? <Empty>É preciso ter pedidos do Magento do mesmo período do ano passado. Use "Importar histórico" na aba Curva ABC.</Empty> : !v.list.length ? <Empty>Nenhum produto caiu além do esperado.</Empty> : <>
        <div className="grid grid-cols-2 gap-3"><Kpi icon={TrendingDown} label="Produtos em queda" value={v.list.length} sub={`a loja toda vendeu ${v.market >= 1 ? "+" : "−"}${Math.abs(Math.round((v.market - 1) * 100))}% em unidades`} /><Kpi icon={Wallet} label="Venda que faltou" value={brl(v.list.reduce((a, l) => a + l.lost, 0))} sub="em 90 dias" tone="text-rose-600" /></div>
        <Input className="max-w-sm" placeholder="Filtrar por nome ou SKU" value={q} onChange={(e) => setQ(e.target.value)} />
        {shown.slice(0, 80).map((l) => <Card key={l.sku} className="flex items-start justify-between gap-3 p-3 text-xs"><div className="min-w-0"><p className="break-words text-sm font-bold">{l.name}</p><p className="text-muted-foreground">{l.sku} · vendeu {l.now}, o normal seria {Math.round(l.expected)}{l.stock != null ? ` · ${l.stock} em estoque` : ""}{l.priceNow ? ` · ${brl(l.priceBefore)} antes, ${brl(l.priceNow)} agora` : ""}</p><p className="mt-1 font-semibold">{l.hint}</p></div><b className="shrink-0 text-sm text-rose-600">−{brl(l.lost)}</b></Card>)}
        {shown.length > 80 && <p className="text-xs text-muted-foreground">Mostrando 80 de {shown.length}. O CSV traz todos.</p>}
      </>}
    </div>);
}
