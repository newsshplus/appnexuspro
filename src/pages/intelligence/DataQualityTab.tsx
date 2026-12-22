import { useMemo } from "react";
import { useQuery } from "@tanstack/react-query";
import { ShieldCheck } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { usePortfolio } from "@/hooks/useRecovery";
import { downloadCsv } from "@/lib/csv";
import { dataGaps, GAPS } from "@/lib/intelligence/dataQuality";
import { margin90Query, siteOrdersQuery, stockQuery } from "@/lib/intelligence/queries";
import { Empty, Loading, brl, pct } from "./shared";

const br = (s: string) => s.slice(0, 10).split("-").reverse().join("/"), old = (s: string) => Math.floor((Date.now() - Date.parse(s)) / 86_400_000);

/** O que falta nos dados e qual análise cada falta prejudica. Só aponta: a correção é feita na origem. */
export default function DataQualityTab() {
  const { rows, loading, error } = usePortfolio(), stock = useQuery(stockQuery), margin = useQuery(margin90Query), site = useQuery(siteOrdersQuery);
  const v = useMemo(() => (rows ? dataGaps(rows) : null), [rows]);
  if (loading) return <Loading />;
  if (error || !v) return <Empty>Não foi possível ler as vendas agora.</Empty>;
  const lastSale = rows!.reduce((a, r) => (r.date > a ? r.date : a), ""), lastOrder = site.data?.[0]?.order_date || "", cover = margin.data && margin.data.receita_total > 0 ? (margin.data.receita_com_custo / margin.data.receita_total) * 100 : null;
  const fresh = [["Vendas da planilha", lastSale, 3], ["Pedidos do Magento", lastOrder, 2], ["Estoque", stock.data?.readAt || "", 2]] as const;
  return (
    <div className="space-y-4 p-3 sm:p-6">
      <div><h2 className="flex items-center gap-2 text-lg font-black"><ShieldCheck className="h-5 w-5 text-primary" /> Qualidade dos dados</h2><p className="text-xs text-muted-foreground">Vendas faturadas dos últimos 180 dias: {v.total.toLocaleString("pt-BR")}. Do que mais afeta para o que menos afeta.</p></div>
      <Card className="space-y-1 p-3 text-xs"><h3 className="text-sm font-black">Até quando os dados vão</h3>{fresh.map(([l, d, max]) => <p key={l} className="flex justify-between gap-2"><span>{l}</span><b className={d && old(d) > max ? "text-rose-600" : ""}>{!d ? "sem leitura" : `${br(d)}${old(d) > max ? ` (${old(d)} dias atrás)` : ""}`}</b></p>)}</Card>
      {v.gaps.map((g) => { const i = GAPS[g.id]; return <Card key={g.id} className="space-y-2 p-3 text-xs sm:p-4">
        <div className="flex items-start justify-between gap-3"><div><h3 className="text-sm font-black">{i.label}</h3><p className={g.pct > 20 ? "font-semibold text-rose-600" : "text-muted-foreground"}>{g.n ? `${g.n.toLocaleString("pt-BR")} vendas (${pct(g.pct, g.pct < 1 ? 1 : 0)}), ${brl(g.value)}` : "Nenhuma falta"}</p></div>{g.n > 0 && <Button size="sm" variant="outline" onClick={() => downloadCsv(`falta-${g.id}.csv`, ["Pedido", "Data", "Cliente", "Canal", "Vendedor", "Valor"], g.rows.map((r) => [r.order, br(r.date), r.name, r.channel, r.seller, r.value.toFixed(2).replace(".", ",")]))}>CSV</Button>}</div>
        {g.n > 0 && <><div className="h-1.5 rounded bg-muted"><div className="h-full rounded bg-primary" style={{ width: `${Math.min(100, g.pct)}%` }} /></div><p><b>O que prejudica:</b> {i.harms}</p><p><b>Como corrigir:</b> {i.fix}</p><p className="text-muted-foreground">Onde mais acontece: {g.channels.map((c) => `${c.name} (${pct(c.pct)})`).join(", ")}.</p></>}</Card>; })}
      <Card className="space-y-1 p-3 text-xs sm:p-4"><h3 className="text-sm font-black">Produtos com custo</h3>{cover == null ? <p>Não foi possível medir agora.</p> : <><p className={cover < 70 ? "font-semibold text-rose-600" : "text-muted-foreground"}>{pct(cover)} das vendas do Magento em 90 dias têm custo conhecido.</p>{cover < 95 && <p><b>O que prejudica:</b> margem, lucro no simulador e aviso de venda abaixo do custo. Cadastre o custo no Magento ou na compra; a aba Margem mostra por onde começar.</p>}</>}</Card>
    </div>);
}
