import { useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Activity } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { useCrossSell } from "@/hooks/useCrossSell";
import { anomalies, type Anomaly } from "@/lib/intelligence/anomalies";
import { cancelQuery, stockQuery } from "@/lib/intelligence/queries";
import { Empty, Loading } from "./shared";

const KIND: Record<Anomaly["kind"], string> = { venda: "Venda", canal: "Canal", vendedor: "Vendedor", devolucao: "Cancelamento", produto: "Produto", preco: "Preço", estoque: "Estoque" };
const br = (s: string) => s.split("-").reverse().join("/");

/** O que saiu do padrão da loja no último dia e na última semana. */
export default function AnomalyTab() {
  const sales = useQuery(cancelQuery), items = useCrossSell(true), stock = useQuery(stockQuery), [all, setAll] = useState(false);
  const v = useMemo(() => (sales.data ? anomalies(sales.data, items.data?.rows || [], stock.data?.bySku || new Map()) : null), [sales.data, items.data, stock.data]);
  if (sales.isLoading || items.isLoading || stock.isLoading) return <Loading />;
  const failed = [items.isError && "vendas por produto", stock.isError && "estoque"].filter(Boolean);
  const block = (title: string, list: Anomaly[]) => list.length > 0 && <Card className="space-y-2 p-3 text-xs"><h3 className="text-sm font-black">{title} ({list.length})</h3>
    {list.slice(0, all ? 200 : 12).map((a) => <div key={a.id} className="border-t pt-2"><p className="break-words text-sm font-bold">{a.title}</p><p className="text-muted-foreground"><span className={a.good ? "text-emerald-600" : "text-rose-600"}>{KIND[a.kind]}</span> · {a.detail}</p></div>)}
    {list.length > 12 && <Button size="sm" variant="ghost" onClick={() => setAll(!all)}>{all ? "Mostrar menos" : `Ver todos os ${list.length}`}</Button>}</Card>;
  return (
    <div className="space-y-4 p-3 sm:p-6">
      <div className="max-w-2xl"><h2 className="flex items-center gap-2 text-lg font-black"><Activity className="h-5 w-5 text-primary" /> Fora do normal</h2>
        <p className="text-xs text-muted-foreground">Compara o último dia com vendas e os últimos 7 dias com as 12 semanas anteriores. Variação comum não aparece.</p></div>
      {sales.isError || !v ? <Empty>Não foi possível ler as vendas agora.</Empty> : <>
        {v.stale > 4 && <Card className="border-amber-500/60 p-3 text-xs">A última venda registrada é de <b>{br(v.day)}</b>, há {v.stale} dias. Atualize a planilha antes de tirar conclusões.</Card>}
        {failed.length > 0 && <Card className="border-amber-500/60 p-3 text-xs">Não consegui ler: {failed.join(" e ")}. Esses pontos não foram conferidos.</Card>}
        <p className="text-xs text-muted-foreground">Último dia com vendas: {br(v.day)}. {v.checked.toLocaleString("pt-BR")} pontos conferidos.</p>
        {v.list.length === 0 && <Empty>Nada fora do padrão nos pontos conferidos.</Empty>}
        {block("Precisa olhar", v.list.filter((a) => !a.good))}{block("Subiu mais que o comum", v.list.filter((a) => a.good))}
      </>}
    </div>);
}
