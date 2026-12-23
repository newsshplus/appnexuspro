import { useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Lock, PackageX, PiggyBank, TrendingUp } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { supabase } from "@/integrations/supabase/client";
import { downloadCsv } from "@/lib/csv";
import { fetchMargemProduto, isMissingSql } from "@/lib/faturamentoApi";
import { stockYield, type Yield } from "@/lib/intelligence/lot7";
import { Empty, Kpi, Loading, NeedsSql, brl, fetchAll, pct } from "./shared";

const DAYS = 180, months = (d: number) => (d >= 60 ? `${Math.round(d / 30).toLocaleString("pt-BR")} meses` : `${Math.round(d)} dias`), n = (v: number) => v.toLocaleString("pt-BR", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const VIEWS: { id: Yield["kind"]; label: string; hint: string; sort: (a: Yield, b: Yield) => number }[] = [
  { id: "repor", label: "Repor logo", hint: "Rendem mais que o normal da loja e o estoque dura menos de 45 dias.", sort: (a, b) => b.monthly - a.monthly },
  { id: "falta", label: "Zerados", hint: "Vendiam com lucro e estão sem estoque agora. O valor é o lucro que deixam por mês quando há estoque.", sort: (a, b) => b.monthly - a.monthly },
  { id: "travado", label: "Dinheiro travado", hint: "No ritmo atual, o estoque dura mais de 9 meses. O excesso é o que passa de 6 meses de venda.", sort: (a, b) => b.excess - a.excess },
  { id: "ok", label: "Equilibrados", hint: "Estoque compatível com a venda.", sort: (a, b) => b.perReal - a.perReal },
];
/** Rendimento do estoque: onde o dinheiro parado devolve mais lucro e onde ele só está preso. */
export default function StockYieldTab() {
  const [view, setView] = useState<Yield["kind"]>("repor"), [show, setShow] = useState(20);
  const q = useQuery({ queryKey: ["stock-yield"], staleTime: 10 * 60_000, retry: false, queryFn: async () => { const [m, s] = await Promise.all([fetchMargemProduto(new Date(Date.now() - DAYS * 86400_000).toISOString().slice(0, 10)), fetchAll<any>((a, b) => (supabase as any).from("magento_inventory").select("sku, qty, updated_at").order("sku").range(a, b))]); return { m, s, read: s.map((x) => x.updated_at || "").sort().pop() as string | undefined }; } });
  const r = useMemo(() => (q.data ? stockYield(q.data.m.produtos, q.data.s, DAYS) : null), [q.data]);
  if (q.isLoading) return <Loading />; if (isMissingSql(q.error)) return <NeedsSql file="docs/ALERTAS_MARGEM.sql" />;
  if (q.error || !r) return <div className="p-3 sm:p-6"><Empty>Não foi possível calcular agora. <button type="button" className="font-semibold underline" onClick={() => void q.refetch()}>Tentar de novo</button></Empty></div>;
  const v = VIEWS.find((x) => x.id === view)!, list = r.rows.filter((x) => x.kind === view).sort(v.sort), sum = (k: Yield["kind"], f: "excess" | "monthly") => r.rows.filter((x) => x.kind === k).reduce((a, x) => a + Math.max(0, x[f]), 0), m = q.data!.m, cover = m.receita_total > 0 ? (m.receita_com_custo / m.receita_total) * 100 : 0;
  return (
    <div className="space-y-3 p-3 text-xs sm:p-6"><div className="max-w-2xl"><h2 className="flex items-center gap-2 text-lg font-black"><PiggyBank className="h-5 w-5 text-primary" /> Rendimento do estoque</h2><p className="text-muted-foreground">Quanto cada real que está no depósito devolve de lucro bruto por ano. Usa as vendas do Magento dos últimos 6 meses e o estoque de hoje.</p></div>
      {!r.rows.length ? <Empty>Nenhum produto vendido nos últimos 6 meses tem custo e estoque cadastrados.</Empty> : <>
        <div className="grid grid-cols-2 gap-2 lg:grid-cols-4"><Kpi icon={PiggyBank} label="Dinheiro no estoque" value={brl(r.invested)} sub="a preço de custo" /><Kpi icon={TrendingUp} label="Cada R$ 1 devolve" value={r.invested > 0 ? `R$ ${n(r.yearly / r.invested)}` : "—"} sub="de lucro bruto por ano" /><Kpi icon={Lock} label="Preso além de 6 meses" value={brl(sum("travado", "excess"))} sub={`${r.rows.filter((x) => x.kind === "travado").length} produtos`} tone="text-amber-600" /><Kpi icon={PackageX} label="Lucro parado por falta" value={brl(sum("falta", "monthly"))} sub="por mês, nos zerados" tone="text-rose-600" /></div>
        {cover < 70 && <p className="text-amber-600">Só {pct(cover)} das vendas têm custo cadastrado. O restante ficou fora desta conta.</p>}
        {q.data!.read && Date.now() - Date.parse(q.data!.read) > 7 * 86400_000 && <p className="text-amber-600">O estoque foi lido pela última vez em {new Date(q.data!.read).toLocaleDateString("pt-BR")}. Atualize antes de decidir.</p>}
        <div className="flex flex-wrap gap-1.5">{VIEWS.map((x) => <Button key={x.id} size="sm" variant={view === x.id ? "default" : "outline"} onClick={() => { setView(x.id); setShow(20); }}>{x.label} ({r.rows.filter((y) => y.kind === x.id).length})</Button>)}<Button size="sm" variant="outline" onClick={() => downloadCsv("rendimento-estoque.csv", ["SKU", "Produto", "Situação", "Estoque", "Dinheiro no estoque", "Lucro bruto por ano", "Retorno por real", "Dura (dias)", "Excesso"], r.rows.map((x) => [x.sku, x.name, VIEWS.find((y) => y.id === x.kind)!.label, x.qty, n(x.invested), n(x.yearly), n(x.perReal), Math.round(x.cover), n(x.excess)]))}>CSV</Button></div>
        <p className="text-muted-foreground">{v.hint}</p>
        {!list.length ? <Empty>Nenhum produto nesta situação.</Empty> : list.slice(0, show).map((x) => <Card key={x.sku} className="flex items-start justify-between gap-3 p-3"><div className="min-w-0"><b className="break-words text-sm">{x.name}</b><p className="text-muted-foreground">{x.sku} · {x.qty.toLocaleString("pt-BR")} un. {x.qty > 0 && `· ${brl(x.invested)} em estoque · dura ${months(x.cover)}`}</p></div>
          <div className="shrink-0 text-right"><b className="text-sm">{view === "travado" ? brl(x.excess) : `${brl(x.monthly)}/mês`}</b><p className="text-muted-foreground">{view === "travado" ? "em excesso" : "de lucro"}</p>{x.invested > 0 && <p className={x.perReal < 0 ? "text-rose-600" : ""}>R$ {n(x.perReal)} por R$ 1</p>}</div></Card>)}
        {list.length > show && <Button variant="outline" size="sm" className="w-full" onClick={() => setShow(show + 20)}>Mostrar mais ({list.length - show})</Button>}
        <p className="text-muted-foreground">Lucro bruto: ainda não desconta imposto, frete, taxas nem comissão. Produto que chegou há pouco pode parecer travado. {r.unknown > 0 && `${r.unknown} produtos vendidos não aparecem no estoque do Magento.`} Os que não venderam nada estão em Estoque parado.</p></>}
    </div>);
}
