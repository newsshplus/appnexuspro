import { useMemo } from "react";
import { useQuery } from "@tanstack/react-query";
import { Rocket } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { useCrossSell } from "@/hooks/useCrossSell";
import { downloadCsv } from "@/lib/csv";
import { launches, type Launch } from "@/lib/intelligence/launches";
import { stockQuery } from "@/lib/intelligence/queries";
import { Empty, Loading, brl } from "./shared";

const LABEL: Record<Launch["verdict"], [string, string]> = { continuar: ["Continuar", "text-emerald-600"], parar: ["Parar", "text-rose-600"], observar: ["Observar", "text-amber-600"], cedo: ["Cedo para dizer", "text-muted-foreground"] };
const br = (s: string) => s.split("-").reverse().join("/"), u = (v: number) => v.toLocaleString("pt-BR", { maximumFractionDigits: 1 });

/** Produtos novos contra os lançamentos anteriores da loja, na mesma idade. */
export default function LaunchTab() {
  const items = useCrossSell(true), stock = useQuery(stockQuery);
  const v = useMemo(() => (items.data ? launches(items.data.rows, stock.data?.bySku || new Map()) : null), [items.data, stock.data]);
  if (items.isLoading || stock.isLoading) return <Loading />;
  return (
    <div className="space-y-4 p-3 sm:p-6">
      <div className="flex flex-wrap items-start justify-between gap-3"><div className="max-w-2xl"><h2 className="flex items-center gap-2 text-lg font-black"><Rocket className="h-5 w-5 text-primary" /> Lançamentos</h2>
        <p className="text-xs text-muted-foreground">Produtos com a primeira venda nos últimos 120 dias. Aos 30 dias, a tela diz se vale continuar, comparando com o começo dos lançamentos anteriores.</p></div>
        <Button size="sm" variant="outline" disabled={!v?.list.length} onClick={() => downloadCsv("lancamentos.csv", ["SKU", "Produto", "Primeira venda", "Dias", "Vendidos até 30 dias", "Comum na mesma idade", "Faturado", "Estoque", "Indicação", "Motivo"], v!.list.map((l) => [l.sku, l.name, br(l.start), l.age, l.units, l.typical, Math.round(l.revenue), l.stock ?? "", LABEL[l.verdict][0], l.why]))}>CSV</Button></div>
      {stock.isError && <Card className="border-amber-500/60 p-3 text-xs">Não consegui ler o estoque: um produto em falta pode parecer fraco.</Card>}
      {items.isError ? <Empty>Não foi possível ler as vendas por produto agora.</Empty> : !v ? <Empty>É preciso ter pelo menos 6 meses de vendas por produto para saber o que é novo. Use "Importar histórico" na Curva ABC.</Empty> : v.list.length === 0 ? <Empty>{v.reference < 10 ? `Só ${v.reference} lançamentos anteriores no histórico: são precisos 10 para comparar.` : "Nenhum produto novo nos últimos 120 dias."}</Empty> : <>
        <p className="text-xs text-muted-foreground">Comparado com {v.reference} lançamentos anteriores. A data é a da primeira venda, porque o sistema não registra quando o produto entrou no site.</p>
        {v.list.slice(0, 100).map((l) => <Card key={l.sku} className="flex items-start justify-between gap-3 p-3 text-xs"><div className="min-w-0"><p className="break-words text-sm font-bold">{l.name}</p><p className="text-muted-foreground">{l.sku} · desde {br(l.start)} · {u(l.units)} vendidos em {Math.min(30, l.age)} dias (comum: {u(l.typical)}) · {brl(l.revenue)} no total</p><p>{l.why}</p></div><b className={`shrink-0 ${LABEL[l.verdict][1]}`}>{LABEL[l.verdict][0]}</b></Card>)}
        {v.list.length > 100 && <p className="text-xs text-muted-foreground">Mostrando 100 de {v.list.length}. O CSV traz todos.</p>}</>}
    </div>);
}
