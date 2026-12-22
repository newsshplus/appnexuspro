import { useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { CalendarClock } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { downloadCsv } from "@/lib/csv";
import { fetchSazonalidade, isMissingSql } from "@/lib/faturamentoApi";
import { demandForecast } from "@/lib/intelligence/demand";
import { Empty, Loading, NeedsSql, pct } from "./shared";

/** Vendas mês a mês por produto, com folga para comparar com o ano anterior. */
export const seasonQuery = { queryKey: ["product-months"], staleTime: 60 * 60_000, retry: false, queryFn: () => { const n = new Date(); return fetchSazonalidade(new Date(Date.UTC(n.getFullYear() - 2, n.getMonth() - 6, 1)).toISOString().slice(0, 10)); } };
const u = (v: number) => (v > 0 && v < 1 ? "<1" : Math.round(v).toLocaleString("pt-BR"));

/** Previsão de unidades por tipo de produto e por produto em 30, 60 e 90 dias. */
export default function ProductForecastTab() {
  const { data, isLoading, error } = useQuery(seasonQuery);
  const [by, setBy] = useState<"tipo" | "produto">("tipo"), [q, setQ] = useState("");
  const f = useMemo(() => (data ? demandForecast(data) : null), [data]);
  const rows = useMemo(() => {
    if (!f) return [];
    const m = new Map<string, { id: string; name: string; sub: string; d30: number; d60: number; d90: number; last90: number }>();
    for (const p of f.products) {
      const id = by === "tipo" ? p.family || "Outros" : p.sku, r = m.get(id) ?? { id, name: by === "tipo" ? id : p.name, sub: by === "tipo" ? "" : p.sku, d30: 0, d60: 0, d90: 0, last90: 0 };
      r.d30 += p.d30; r.d60 += p.d60; r.d90 += p.d90; r.last90 += p.last90; m.set(id, r);
    }
    const t = q.trim().toLowerCase();
    return [...m.values()].filter((r) => !t || `${r.name} ${r.sub}`.toLowerCase().includes(t)).sort((a, b) => b.d90 - a.d90);
  }, [f, by, q]);
  return (
    <div className="space-y-4 p-3 sm:p-6">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="max-w-2xl"><h2 className="flex items-center gap-2 text-lg font-black"><CalendarClock className="h-5 w-5 text-primary" /> Previsão por produto</h2>
          <p className="text-xs text-muted-foreground">Unidades que devem sair nos próximos 30, 60 e 90 dias, pelos pedidos do Magento.</p></div>
        <div className="flex flex-wrap gap-2">{(["tipo", "produto"] as const).map((k) => <Button key={k} size="sm" variant={by === k ? "default" : "outline"} onClick={() => setBy(k)}>{k === "tipo" ? "Por tipo" : "Por produto"}</Button>)}
          <Button size="sm" variant="outline" disabled={!rows.length} onClick={() => downloadCsv("previsao-produtos.csv", ["Produto", "SKU", "3 meses anteriores", "30 dias", "60 dias", "90 dias"], rows.map((r) => [r.name, r.sub, r.last90, Math.round(r.d30), Math.round(r.d60), Math.round(r.d90)]))}>CSV</Button></div>
      </div>
      {isLoading ? <Loading /> : error ? (isMissingSql(error) ? <NeedsSql /> : <Empty>Não foi possível ler as vendas por produto agora.</Empty>) : !f ? <Empty>São precisos pelo menos 3 meses fechados de pedidos do Magento.</Empty> : <>
        <Card className="p-3 text-xs">{f.errorPct == null ? "Ainda não há meses fechados suficientes para medir o erro desta previsão. Trate como estimativa." : <>Testada em {f.months} {f.months === 1 ? "mês já fechado" : "meses já fechados"}: errou em média <b>{pct(f.totalErrorPct!)}</b> no total de unidades e <b>{pct(f.errorPct)}</b> produto a produto.{f.errorPct > 60 ? " Produto a produto o erro é alto: prefira decidir pelo tipo." : ""}</>} {f.method === "ano_anterior" ? "Usa o mesmo período do ano passado, ajustado pelo ritmo recente." : "Usa a média dos 3 últimos meses fechados."}</Card>
        <Input className="max-w-sm" placeholder="Filtrar por nome ou SKU" value={q} onChange={(e) => setQ(e.target.value)} />
        <Card className="overflow-x-auto"><table className="w-full text-xs">
          <thead className="border-b text-left text-muted-foreground"><tr><th className="p-2">{by === "tipo" ? "Tipo de produto" : "Produto"}</th><th className="p-2 text-right">3 meses anteriores</th><th className="p-2 text-right">30 dias</th><th className="p-2 text-right">60 dias</th><th className="p-2 text-right">90 dias</th></tr></thead>
          <tbody>{rows.slice(0, 100).map((r) => <tr key={r.id} className="border-b last:border-0"><td className="p-2"><b className="break-words capitalize">{r.name}</b>{r.sub && <span className="block text-[10px] text-muted-foreground">{r.sub}</span>}</td><td className="p-2 text-right">{u(r.last90)}</td><td className="p-2 text-right font-bold">{u(r.d30)}</td><td className="p-2 text-right">{u(r.d60)}</td><td className="p-2 text-right">{u(r.d90)}</td></tr>)}</tbody></table></Card>
        {rows.length > 100 && <p className="text-xs text-muted-foreground">Mostrando 100 de {rows.length}. O CSV traz todos.</p>}
      </>}
    </div>);
}
