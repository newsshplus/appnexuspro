import { useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { claimText, lotDefects, type Lot, type LotRow } from "@/lib/intelligence/lot5";
import { lotSalesQuery } from "@/lib/intelligence/queries";

const br = (d: string) => d.split("-").reverse().join("/"), n = (v: number) => v.toLocaleString("pt-BR", { maximumFractionDigits: 1 }), usd = (v: number) => v.toLocaleString("pt-BR", { style: "currency", currency: "USD" });
/** Devoluções por lote importado, com o texto em inglês para cobrar o fornecedor. */
export default function LotDefects({ lots, units }: { lots: Lot[]; units: Map<string, number> }) {
  const [all, setAll] = useState(false);
  const q = useQuery(lotSalesQuery);
  const rows = useMemo(() => lotDefects(lots, q.data || [], units), [lots, q.data, units]);
  const bad = rows.filter((r) => r.flag), list = all ? rows.filter((r) => r.returned > 0) : bad;
  const copy = async (r: LotRow) => { try { await navigator.clipboard.writeText(claimText(r)); toast.success("Texto em inglês copiado."); } catch { toast.error("O navegador não deixou copiar."); } };
  return (
    <Card><CardHeader className="pb-2"><CardTitle className="text-base">Defeitos por lote</CardTitle></CardHeader><CardContent className="space-y-3 text-xs">
      {q.isLoading ? <p className="text-muted-foreground">Conferindo as devoluções...</p> : q.error ? <p className="text-amber-600">Não consegui ler as devoluções agora.</p> : !rows.length ? <p className="text-muted-foreground">Ainda não dá para ligar vendas a lotes. Nenhum item com SKU tem pedido com data de chegada no galpão e venda depois dela.</p> : <>
        <p>{rows.length} {rows.length === 1 ? "lote conferido" : "lotes conferidos"}. {bad.length ? <b className="text-rose-600">{bad.length === 1 ? "1 devolve" : `${bad.length} devolvem`} bem mais que o normal.</b> : "Nenhum devolve mais que o normal."}</p>
        {list.slice(0, 30).map((r) => <div key={`${r.sku}|${r.order}|${r.arrived}`} className="flex flex-wrap items-center justify-between gap-2 rounded-md border p-2"><span className="min-w-0 flex-1 basis-56 break-words"><b>{r.name}</b><span className="block text-muted-foreground">{r.supplier} · pedido {r.order || "sem número"} · chegou em {br(r.arrived)}</span><span className={r.flag ? "block font-semibold text-rose-600" : "block"}>{r.returned} de {r.sold} devolvidos ({n(r.rate)}%); o normal é {n(r.usual)}%{r.value > 0 && ` · ${usd(r.value)} de compra`}</span></span>{r.flag && <Button size="sm" variant="outline" onClick={() => void copy(r)}>Copiar cobrança</Button>}</div>)}
        {rows.some((r) => r.returned > 0 && !r.flag) && <Button size="sm" variant="ghost" onClick={() => setAll(!all)}>{all ? "Ver só os problemas" : "Ver todos com devolução"}</Button>}</>}
      <p className="text-muted-foreground">Cada venda conta para o último lote que já tinha chegado. A planilha não diz o motivo: veja se foi defeito antes de cobrar.</p></CardContent></Card>);
}
