import { useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { FlaskConical } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { useCrossSell } from "@/hooks/useCrossSell";
import { useSavedConfig } from "@/hooks/useSavedConfig";
import { priceResult, testCandidates, type PriceTest } from "@/lib/intelligence/measure";
import { margin90Query } from "@/lib/intelligence/queries";
import { Empty, Loading, brl2, pct } from "./shared";

const NONE: PriceTest[] = [], br = (s: string) => s.split("-").reverse().join("/"), num = (s: string) => { const t = s.trim(), n = Number(t.includes(",") ? t.replace(/\./g, "").replace(",", ".") : t); return t && n > 0 ? n : null; }, str = (v: number) => v.toFixed(2).replace(".", ",");
const SAY = { vale: ["Vale a pena: o lucro por dia subiu", "text-emerald-600"], nao: ["Não vale: o lucro por dia caiu", "text-rose-600"], cedo: ["Ainda não dá para afirmar", "text-amber-600"], sem_custo: ["Sem custo não dá para saber o lucro", "text-amber-600"] } as const;

/** Teste de preço: mede quanto a venda e o lucro mudaram de verdade, descontado o movimento da loja. O preço é trocado no Magento por uma pessoa. */
export default function PriceTestTab() {
  const cfg = useSavedConfig("testes_preco", NONE), items = useCrossSell(true), margin = useQuery(margin90Query);
  const last = items.data?.rows[0]?.data_pedido.slice(0, 10) || "", list = useMemo(() => (last ? testCandidates(items.data!.rows, last) : []), [items.data, last]);
  const cost = useMemo(() => new Map((margin.data?.produtos || []).filter((p) => p.custo > 0 && p.unidades > 0).map((p) => [String(p.sku).trim(), p.custo / p.unidades])), [margin.data]);
  const blank = { sku: "", name: "", from: "", to: "", cost: "", start: new Date().toLocaleDateString("sv-SE"), days: "30" }, [f, setF] = useState(blank);
  const results = useMemo(() => new Map(items.data ? cfg.value.map((t) => [t.id, priceResult(t, items.data!.rows, last)] as const) : []), [cfg.value, items.data, last]);
  const from = num(f.from), to = num(f.to), days = Number(f.days), ok = f.sku.trim() && from && to && from !== to && f.start && days >= 14 && days <= 90;
  const save = async (change: (l: PriceTest[]) => PriceTest[], msg: string) => { try { await cfg.save(change); toast.success(msg); return true; } catch (e: any) { toast.error(`Não foi possível salvar: ${e?.message || "falha ao gravar"}`); return false; } };
  const pick = (c: (typeof list)[number]) => { setF({ ...blank, sku: c.sku, name: c.name, from: str(c.price), cost: cost.has(c.sku) ? str(cost.get(c.sku)!) : "", days: String(c.days) }); };
  if (cfg.loading || items.isLoading) return <Loading />;
  if (items.isError || !last) return <Empty>Não foi possível ler as vendas por produto agora.</Empty>;
  return (
    <div className="space-y-4 p-3 sm:p-6">
      <div><h2 className="flex items-center gap-2 text-lg font-black"><FlaskConical className="h-5 w-5 text-primary" /> Teste de preço</h2><p className="text-xs text-muted-foreground">Mude o preço de um produto no Magento, registre aqui e compare com o período anterior de mesmo tamanho. O resto da loja serve de comparação. O sistema não troca preços.</p></div>
      {cfg.failed && <Card className="border-amber-500/60 p-3 text-xs">Não consegui ler os testes salvos. Atualize a página antes de registrar outro.</Card>}
      {cfg.value.map((t) => { const r = results.get(t.id); return <Card key={t.id} className="space-y-2 p-3 text-xs sm:p-4">
        <div className="flex items-start justify-between gap-3"><div className="min-w-0"><h3 className="break-words text-sm font-black">{t.name || t.sku}</h3><p className="text-muted-foreground">{t.sku} · de {brl2(t.from)} para {brl2(t.to)} · desde {br(t.start)}, por {t.days} dias{t.cost == null ? "" : ` · custo ${brl2(t.cost)}`}</p></div><Button size="sm" variant="ghost" onClick={() => window.confirm("Apagar este teste? O preço no Magento não muda.") && void save((l) => l.filter((x) => x.id !== t.id), "Teste apagado.")}>Apagar</Button></div>
        {!r ? <p>Ainda sem vendas suficientes para comparar. Os dados vão até {br(last)}.</p> : <>
          <p className={`text-sm font-bold ${SAY[r.verdict][1]}`}>{SAY[r.verdict][0]}</p>
          {!r.applied && <p className="text-amber-600">O preço médio vendido foi {brl2(r.soldAt)}, mais perto do antigo. Confira se o preço novo está valendo no site.</p>}
          <p>Vendeu <b>{r.sales.after}</b>; sem a mudança, o esperado era <b>{Math.round(r.sales.expected)}</b> ({r.sales.ratio >= 1 ? "+" : "−"}{pct(Math.abs(r.sales.ratio - 1) * 100)}). A variação real deve estar entre {pct((r.sales.low - 1) * 100)} e {pct((r.sales.high - 1) * 100)}.</p>
          {r.profitNow != null && <p>Lucro bruto por dia: <b>{brl2(r.profitNow)}</b>, contra {brl2(r.profitBefore)} esperado no preço antigo.</p>}
          {r.elasticity != null && r.verdict !== "cedo" && (r.sales.low > 1 || r.sales.high < 1) && <p className="text-muted-foreground">Cada 1% de preço mudou a quantidade em cerca de {pct(r.elasticity, 1)}. Use no Simulador.</p>}
          <p className="text-muted-foreground">{r.sales.days} de {t.days} dias medidos.{r.sales.corrected ? "" : " O resto da loja vendeu pouco para servir de comparação: o resultado não desconta o movimento geral."}</p></>}</Card>; })}
      <Card className="space-y-3 p-3 text-xs sm:p-4"><h3 className="text-sm font-black">Registrar um teste</h3>
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-4"><label>SKU<Input className="h-9" value={f.sku} onChange={(e) => setF({ ...f, sku: e.target.value })} /></label><label className="sm:col-span-1">Produto<Input className="h-9" value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} /></label><label>Preço antigo<Input inputMode="decimal" className="h-9" value={f.from} onChange={(e) => setF({ ...f, from: e.target.value })} /></label><label>Preço novo<Input inputMode="decimal" className="h-9" value={f.to} onChange={(e) => setF({ ...f, to: e.target.value })} /></label><label>Custo por unidade<Input inputMode="decimal" className="h-9" value={f.cost} placeholder="não informado" onChange={(e) => setF({ ...f, cost: e.target.value })} /></label><label>Começou em<Input type="date" className="h-9" value={f.start} onChange={(e) => setF({ ...f, start: e.target.value })} /></label><label>Dias (14 a 90)<Input type="number" min={14} max={90} className="h-9" value={f.days} onChange={(e) => setF({ ...f, days: e.target.value })} /></label></div>
        <p className="text-muted-foreground">Use o mesmo tipo de preço nos dois campos: os dois à vista ou os dois cheios. Evite cupom ou promoção no produto durante o teste.</p>
        <Button size="sm" disabled={!cfg.ready || !ok} onClick={() => void save((l) => [{ id: crypto.randomUUID(), sku: f.sku.trim(), name: f.name.trim(), from: from!, to: to!, cost: num(f.cost), start: f.start, days: Math.round(days) }, ...l], "Teste registrado.").then((s) => s && setF(blank))}>Registrar teste</Button></Card>
      <Card className="p-3 text-xs sm:p-4"><h3 className="text-sm font-black">Bons produtos para testar</h3><p className="mb-2 text-muted-foreground">Vendem o bastante para dar resposta em até 60 dias. O preço é a média vendida em 90 dias.</p>{!list.length ? <p>Nenhum produto vende o suficiente hoje. Um teste com poucas vendas não provaria nada.</p> : list.map((c) => <div key={c.sku} className="flex items-center justify-between gap-2 border-t py-1.5"><span className="min-w-0 break-words"><b>{c.name}</b><span className="block text-muted-foreground">{c.sku} · {brl2(c.price)} · cerca de {c.days} dias</span></span><Button size="sm" variant="outline" onClick={() => pick(c)}>Usar</Button></div>)}</Card>
    </div>);
}
