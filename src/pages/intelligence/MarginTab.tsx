import { useEffect, useMemo, useState } from "react";
import { AlertTriangle, Coins, Download, Percent, PieChart } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { toast } from "sonner";
import { downloadCsv } from "@/lib/csv";
import { fetchMargemProduto, isMissingSql } from "@/lib/faturamentoApi";
import { marginRows, marginSummary, priceFor, type MarginData } from "@/lib/intelligence/margin";
import MarginByWho from "@/components/MarginByWho";
import { Empty, Kpi, Loading, NeedsSql, brl, pct } from "./shared";

const FONTE: Record<string, string> = { magento: "Magento", compra: "última compra", misto: "Magento e compra" };

/** Margem bruta por produto nos pedidos do site/PDV (Magento). Só com custo real; nada é estimado. */
export default function MarginTab() {
  const [days, setDays] = useState(90);
  const [low, setLow] = useState(15);
  const [only, setOnly] = useState<"todos" | "atencao">("atencao");
  const [data, setData] = useState<MarginData | null>(null);
  const [state, setState] = useState<"loading" | "ok" | "sql" | "erro">("loading");

  useEffect(() => {
    let alive = true;
    setState("loading");
    fetchMargemProduto(new Date(Date.now() - days * 86400000).toISOString().slice(0, 10))
      .then((d) => { if (alive) { setData(d); setState("ok"); } })
      .catch((e) => { if (!alive) return; setState(isMissingSql(e) ? "sql" : "erro"); if (!isMissingSql(e)) toast.error("Erro ao calcular a margem: " + (e?.message || e)); });
    return () => { alive = false; };
  }, [days]);

  const rows = useMemo(() => (data ? marginRows(data, low) : []), [data, low]);
  const sum = useMemo(() => (data ? marginSummary(rows, data) : null), [rows, data]);
  const shown = useMemo(() => (only === "atencao" ? rows.filter((r) => r.flag).sort((a, b) => a.lucro - b.lucro || b.receita - a.receita) : rows).slice(0, 150), [rows, only]);

  return (
    <div className="p-3 sm:p-6 space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="max-w-2xl">
          <h2 className="text-lg font-black flex items-center gap-2"><Coins className="h-5 w-5 text-primary" /> Margem por produto</h2>
          <p className="text-xs text-muted-foreground">Pedidos do Magento, já com o desconto do pedido. Margem bruta: não desconta impostos, frete, taxas nem comissão. Produto sem custo cadastrado fica fora da conta.</p>
        </div>
        <div className="flex gap-2">{[30, 90, 180].map((d) => <button key={d} onClick={() => setDays(d)} className={`h-8 px-3 text-xs rounded border ${days === d ? "bg-primary text-primary-foreground" : "bg-background"}`}>{d} dias</button>)}</div>
      </div>
      {state === "loading" ? <Loading /> : state === "sql" ? <NeedsSql file="docs/ALERTAS_MARGEM.sql" /> : state === "erro" ? <Empty>Não foi possível calcular agora.</Empty> : !data || !sum || data.receita_total === 0 ? <Empty>Sem pedidos do Magento no período.</Empty> : (
        <>
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-2 sm:gap-3">
            <Kpi icon={Percent} label="Margem bruta" value={sum.pct == null ? "—" : pct(sum.pct)} sub={`${brl(sum.lucro)} em ${brl(sum.receita)}`} />
            <Kpi icon={PieChart} label="Vendas com custo" value={pct(sum.cobertura)} sub="quanto mais perto de 100%, mais confiável" tone={sum.cobertura < 70 ? "text-amber-600" : ""} />
            <Kpi icon={AlertTriangle} label="Vendidos abaixo do custo" value={rows.filter((r) => r.flag === "prejuizo").length} sub={`${brl(sum.prejuizo)} perdidos`} tone={sum.prejuizo > 0 ? "text-rose-600" : ""} />
            <Kpi icon={AlertTriangle} label={`Margem menor que ${low}%`} value={rows.filter((r) => r.flag === "baixa").length} sub="produtos no limite" />
          </div>
          <div className="flex flex-wrap items-center gap-2 text-xs">
            {(["atencao", "todos"] as const).map((o) => <button key={o} onClick={() => setOnly(o)} className={`h-8 px-3 rounded border ${only === o ? "bg-primary text-primary-foreground" : "bg-background"}`}>{o === "todos" ? "Todos" : "Pedem atenção"}</button>)}
            <label className="flex items-center gap-1">Margem mínima <input type="number" min={0} max={90} value={low} onChange={(e) => setLow(Math.max(0, Math.min(90, Number(e.target.value) || 0)))} className="h-8 w-16 rounded border bg-background px-2" />%</label>
            <Button size="sm" variant="outline" className="h-8" onClick={() => downloadCsv("margem-produtos.csv", ["SKU", "Produto", "Unidades", "Receita", "Custo", "Lucro bruto", "Margem %", "Origem do custo"], rows.map((r) => [r.sku, r.nome, r.unidades, ...[r.receita, r.custo, r.lucro, r.pct].map((v) => v.toFixed(2).replace(".", ",")), FONTE[r.fonte] || r.fonte]))}><Download className="mr-1 h-3.5 w-3.5" />Planilha</Button>
          </div>
          {shown.length === 0 ? <Empty>{rows.length ? "Nenhum produto abaixo da margem mínima." : "Nenhum produto vendido tem custo cadastrado."}</Empty> : (
            <Card className="overflow-x-auto"><table className="w-full text-xs">
              <thead className="text-left text-muted-foreground border-b"><tr><th className="p-2">Produto</th><th className="p-2 text-right">Margem</th><th className="p-2 text-right">Lucro bruto</th><th className="p-2 text-right">Receita</th><th className="p-2 text-right">Unid.</th><th className="p-2 text-right">Preço para {low}%</th><th className="p-2">Custo de</th></tr></thead>
              <tbody>{shown.map((r) => { const alvo = r.flag ? priceFor(r, low) : null; return (
                <tr key={r.sku} className="border-b last:border-0">
                  <td className="p-2 min-w-[160px]"><span className="font-bold">{r.nome || r.sku}</span><span className="block text-[10px] text-muted-foreground">{r.sku}</span></td>
                  <td className={`p-2 text-right font-bold ${r.flag === "prejuizo" ? "text-rose-600" : r.flag ? "text-amber-600" : ""}`}>{pct(r.pct)}</td>
                  <td className="p-2 text-right font-mono whitespace-nowrap">{brl(r.lucro)}</td><td className="p-2 text-right font-mono whitespace-nowrap">{brl(r.receita)}</td><td className="p-2 text-right">{r.unidades}</td>
                  <td className="p-2 text-right font-mono whitespace-nowrap">{alvo ? brl(alvo) : "—"}</td><td className="p-2">{FONTE[r.fonte] || r.fonte}</td>
                </tr>); })}</tbody>
            </table></Card>)}
          <MarginByWho days={days} low={low} />
          {data.produtos_sem_custo.length > 0 && <Card className="p-3 text-xs space-y-1"><h3 className="text-sm font-bold">Sem custo cadastrado (os que mais vendem)</h3><p className="text-muted-foreground">Cadastre o custo no Magento para entrarem na conta dos próximos pedidos.</p>
            {data.produtos_sem_custo.slice(0, 10).map((p) => <p key={p.sku} className="flex justify-between gap-2"><span className="truncate">{p.nome || p.sku} <span className="text-muted-foreground">({p.sku})</span></span><span className="shrink-0 font-mono">{brl(p.receita)}</span></p>)}</Card>}
        </>
      )}
    </div>
  );
}
