import { useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { CircleDollarSign, Percent, TriangleAlert } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { useCachedData } from "@/hooks/useCachedData";
import { downloadCsv } from "@/lib/csv";
import { isMissingSql } from "@/lib/faturamentoApi";
import { dollarEffect, paidDollar, skuKey } from "@/lib/intelligence/dollar";
import { margin90Query } from "@/lib/intelligence/queries";
import { getItemSku, loadComprasChina, type ComprasChinaData } from "@/pages/ComprasChinaPage";
import { Empty, Kpi, Loading, NeedsSql, brl, brl2, pct } from "./shared";

const num = (s: string) => { const n = Number(s.trim().replace(",", ".")); return n > 0 ? n : null; }, fx = (v: number) => v.toLocaleString("pt-BR", { minimumFractionDigits: 2, maximumFractionDigits: 2 });

/** Custo, margem e preço dos importados com o dólar em outro valor. */
export default function DollarTab() {
  const margin = useQuery(margin90Query), china = useCachedData<ComprasChinaData>("compras_china_v6", loadComprasChina, { maxAgeMs: 10 * 60_000 });
  const [base, setBase] = useState(""), [target, setTarget] = useState(""), [share, setShare] = useState("100"), [q, setQ] = useState("");
  const paid = useMemo(() => paidDollar(china.data?.cronograma || []), [china.data]), from = num(base) ?? paid, to = num(target) ?? (from ? from * 1.1 : null), part = Math.min(100, Math.max(0, Number(share.replace(",", ".")) || 0)) / 100;
  const imported = useMemo(() => new Set([...(china.data?.purchases || []).map((p) => p.sku), ...(china.data?.suppliers || []).flatMap((s) => s.quotes.flatMap((x: any) => (x.items || []).map(getItemSku)))].map((s) => skuKey(String(s || ""))).filter(Boolean)), [china.data]);
  const v = useMemo(() => (margin.data && from && to ? dollarEffect(margin.data.produtos, imported, from, to, part) : null), [margin.data, imported, from, to, part]);
  if (margin.isLoading || (china.loading && !china.data)) return <Loading />;
  const shown = (v?.list || []).filter((r) => !q.trim() || `${r.name} ${r.sku}`.toLowerCase().includes(q.trim().toLowerCase()));
  return (
    <div className="space-y-4 p-3 sm:p-6">
      <div className="flex flex-wrap items-start justify-between gap-3"><div className="max-w-2xl"><h2 className="flex items-center gap-2 text-lg font-black"><CircleDollarSign className="h-5 w-5 text-primary" /> E se o dólar mudar?</h2>
        <p className="text-xs text-muted-foreground">Mostra a margem dos importados com outro dólar e o preço que manteria a margem de hoje. Nada é alterado no site.</p></div>
        <Button size="sm" variant="outline" disabled={!v?.list.length} onClick={() => downloadCsv("dolar.csv", ["SKU", "Produto", "Vendidos em 90 dias", "Preço praticado", "Custo hoje", "Custo novo", "Margem hoje %", "Margem nova %", "Preço que mantém a margem"], v!.list.map((r) => [r.sku, r.name, r.units, fx(r.price), fx(r.cost), fx(r.newCost), r.pctNow.toFixed(1), r.pctThen.toFixed(1), r.keepPrice == null ? "" : fx(r.keepPrice)]))}>CSV</Button></div>
      {margin.isError ? (isMissingSql(margin.error) ? <NeedsSql file="docs/ALERTAS_MARGEM.sql" /> : <Empty>Não foi possível ler os custos agora.</Empty>) : !china.data ? <Empty>Não consegui ler a planilha da China, que diz quais produtos são importados.</Empty> : <>
        <Card className="space-y-3 p-3 text-xs sm:p-4"><div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
          <label>Dólar dos custos atuais<Input inputMode="decimal" className="h-9" placeholder={paid ? fx(paid) : "Ex.: 5,40"} value={base} onChange={(e) => setBase(e.target.value)} /></label>
          <label>Dólar a testar<Input inputMode="decimal" className="h-9" placeholder={to ? fx(to) : "Ex.: 6,00"} value={target} onChange={(e) => setTarget(e.target.value)} /></label>
          <label className="col-span-2 sm:col-span-1">Parte do custo em dólar (%)<Input inputMode="decimal" className="h-9" value={share} onChange={(e) => setShare(e.target.value)} /></label></div>
          <div className="flex flex-wrap gap-2">{[-10, -5, 5, 10, 20].map((p) => <Button key={p} size="sm" variant="outline" disabled={!from} onClick={() => setTarget(fx(from! * (1 + p / 100)))}>{p > 0 ? "+" : "−"}{Math.abs(p)}%</Button>)}</div>
          <p className="text-muted-foreground">{paid ? `Nas compras da planilha, o dólar médio pago foi ${fx(paid)}.` : "A planilha não traz o dólar pago: informe o dos custos atuais."} Se frete interno e armazenagem estão no custo, reduza a parte em dólar.</p></Card>
        {!v ? <Empty>Informe o dólar dos custos atuais para calcular.</Empty> : v.list.length === 0 ? <Empty>Nenhum produto importado com custo cadastrado vendeu nos últimos 90 dias.</Empty> : <>
          <div className="grid grid-cols-2 gap-3 lg:grid-cols-3"><Kpi icon={CircleDollarSign} label="Efeito em 90 dias" value={`${v.impact > 0 ? "+" : ""}${brl(v.impact)}`} sub="no lucro bruto, vendendo o mesmo e sem mexer no preço" tone={v.impact < 0 ? "text-rose-600" : "text-emerald-600"} /><Kpi icon={TriangleAlert} label="Abaixo do custo" value={v.loss} sub={`de ${v.list.length} importados com custo`} tone={v.loss ? "text-rose-600" : ""} /><Kpi icon={Percent} label="Dólar" value={`${fx(from!)} → ${fx(to!)}`} sub={`${to! >= from! ? "+" : "−"}${pct(Math.abs((to! / from! - 1) * 100), 1)}`} /></div>
          <Input className="max-w-sm" placeholder="Filtrar por nome ou SKU" value={q} onChange={(e) => setQ(e.target.value)} />
          {shown.slice(0, 60).map((r) => <Card key={r.sku} className="flex items-start justify-between gap-3 p-3 text-xs"><div className="min-w-0"><p className="break-words text-sm font-bold">{r.name}</p><p className="text-muted-foreground">{r.sku} · vende a {brl2(r.price)} · custo {brl2(r.cost)} → {brl2(r.newCost)}</p></div><div className="shrink-0 text-right"><p className={`font-bold ${r.pctThen < 0 ? "text-rose-600" : ""}`}>{pct(r.pctNow)} → {pct(r.pctThen)}</p>{r.keepPrice != null && <p className="text-muted-foreground">mantém com {brl2(r.keepPrice)}</p>}</div></Card>)}
          {shown.length > 60 && <p className="text-xs text-muted-foreground">Mostrando 60 de {shown.length}. O CSV traz todos.</p>}</>}
      </>}
    </div>);
}
