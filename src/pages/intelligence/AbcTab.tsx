import { useEffect, useMemo, useState } from "react";
import { AlertTriangle, BarChart3, PackageSearch, TrendingDown, TrendingUp } from "lucide-react";
import { Card } from "@/components/ui/card";
import { supabase } from "@/integrations/supabase/client";
import { toast } from "sonner";
import { fetchDemandaSku } from "@/lib/faturamentoApi";
import { buildAbc, dropReason, type AbcRow, type PriceView } from "@/lib/intelligence/abc";
import { Empty, Kpi, Loading, READ_OK, ReadFailed, ReadPartial, pct, soft, type ReadState } from "./shared";
import { fetchAll } from "./shared";
import ProductSource from "./ProductSource";

const CLS_TONE = { A: "bg-emerald-500/15 text-emerald-700", B: "bg-amber-500/15 text-amber-700", C: "bg-muted text-muted-foreground" } as const;

/** Curva ABC de produtos por unidades vendidas, com tendência contra o período anterior e dias de estoque. Usa a mesma fonte oficial da aba Demanda × estoque. */
export default function AbcTab() {
  const [days, setDays] = useState(30);
  const [rows, setRows] = useState<AbcRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [prices, setPrices] = useState<Map<string, PriceView>>(new Map());
  const [market, setMarket] = useState<number | null>(null);
  const [reload, setReload] = useState(0), retry = () => setReload((n) => n + 1);
  const [read, setRead] = useState<ReadState>(READ_OK);
  const [only, setOnly] = useState<"todos" | "alertas">("todos");

  useEffect(() => {
    let alive = true;
    (async () => {
      setLoading(true); const parts: string[] = [];
      try {
        const d = (n: number) => new Date(Date.now() - n * 86400000).toISOString().slice(0, 10);
        const [now, both, inv, prods, comp] = await Promise.all([
          fetchDemandaSku(d(days)), fetchDemandaSku(d(days * 2)),
          soft(parts, "estoque", fetchAll((a, b) => (supabase as any).from("magento_inventory").select("sku, qty, product_name").order("sku").range(a, b), 20000)),
          fetchAll((a, b) => (supabase as any).from("products").select("sku, name, stock_qty, stock_available").range(a, b), 20000).catch(() => []),
          soft<any>(parts, "preços dos concorrentes", fetchAll<any>((a, b) => (supabase as any).from("magento_competitor_prices").select("sku, our_price, competitor_price, competitor_name").gte("last_check_at", d(30)).order("id").range(a, b))),
        ]);
        const nowMap = new Map(now.map((r) => [String(r.sku).trim(), r.quantidade]));
        const prev = both.map((r) => ({ sku: r.sku, quantidade: Math.max(0, r.quantidade - (nowMap.get(String(r.sku).trim()) ?? 0)) }));
        const stock = new Map<string, number>(); const names = new Map<string, string>();
        prods.forEach((p: any) => { const v = p.stock_available ?? p.stock_qty; if (v != null) stock.set(String(p.sku).trim(), Number(v)); if (p.name) names.set(String(p.sku).trim(), p.name); });
        inv.forEach((p: any) => { if (p.qty != null) stock.set(String(p.sku).trim(), Number(p.qty)); if (p.product_name) names.set(String(p.sku).trim(), p.product_name); });
        const pm = new Map<string, PriceView>();
        for (const c of comp) { const k = String(c.sku).trim().toUpperCase(), best = Number(c.competitor_price), ours = Number(c.our_price) || 0; if (best >= ours / 2 && best > 0 && !((pm.get(k)?.best ?? Infinity) <= best)) pm.set(k, { ours, best, store: String(c.competitor_name || "Concorrente").split(" — ")[0] }); }
        const sum = (xs: { quantidade: number }[]) => xs.reduce((a, r) => a + r.quantidade, 0), before = sum(prev);
        if (alive) { setPrices(pm); setMarket(before > 0 ? (sum(now) / before - 1) * 100 : null); }
        if (alive) { setRows(buildAbc(now, prev, stock, names, days)); setRead({ failed: false, parts }); }
      } catch (e: any) { if (!alive) return; setRead({ failed: true, parts: [] }); toast.error("Erro ao montar a curva ABC: " + (e?.message || e)); }
      finally { if (alive) setLoading(false); }
    })();
    return () => { alive = false; };
  }, [days, reload]);

  const shown = useMemo(() => (only === "alertas" ? rows.filter((r) => r.flags.length) : rows).slice(0, 150), [rows, only]);
  const why = (r: AbcRow) => dropReason(r, prices.get(r.sku.toUpperCase()), market);
  const count = (c: string) => rows.filter((r) => r.cls === c).length;
  const alerts = rows.filter((r) => r.flags.some((f) => f !== "Em alta"));

  return (
    <div className="p-3 sm:p-6 space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-lg font-black flex items-center gap-2"><BarChart3 className="h-5 w-5 text-primary" /> Curva ABC de produtos</h2>
          <p className="text-xs text-muted-foreground">A = itens que somam 80% das unidades vendidas; B = até 95%; C = o resto. A tendência compara com o período anterior do mesmo tamanho e, na queda de 30% ou mais, mostra o motivo provável (estoque, preço do concorrente nos últimos 30 dias ou queda geral).</p>
          <ProductSource onChange={() => setReload((n) => n + 1)} />
        </div>
        <div className="flex gap-2">{[30, 60, 90].map((d) => <button key={d} onClick={() => setDays(d)} className={`h-8 px-3 text-xs rounded border ${days === d ? "bg-primary text-primary-foreground" : "bg-card"}`}>{d} dias</button>)}</div>
      </div>
      {!loading && !read.failed && <ReadPartial parts={read.parts} onRetry={retry} />}
      {loading ? <Loading /> : read.failed ? <ReadFailed onRetry={retry} /> : rows.length === 0 ? <Empty>Sem vendas por produto no período.</Empty> : (
        <>
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
            <Kpi icon={PackageSearch} label="Itens A" value={count("A")} sub={`${count("B")} B · ${count("C")} C`} />
            <Kpi icon={AlertTriangle} label="Pedem atenção" value={alerts.length} sub="queda, estoque curto ou giro perdido" tone={alerts.length ? "text-rose-600" : ""} />
            <Kpi icon={TrendingUp} label="Em alta" value={rows.filter((r) => r.flags.includes("Em alta")).length} sub="+50% sobre o período anterior" tone="text-emerald-600" />
            <Kpi icon={TrendingDown} label="Itens A em queda" value={rows.filter((r) => r.flags.includes("Item A em queda")).length} sub="−30% ou mais" />
          </div>
          <div className="flex gap-2 text-xs">{(["todos", "alertas"] as const).map((o) => <button key={o} onClick={() => setOnly(o)} className={`h-7 px-3 rounded border ${only === o ? "bg-primary text-primary-foreground" : "bg-card"}`}>{o === "todos" ? "Todos" : "Só com alerta"}</button>)}</div>
          <Card className="overflow-x-auto">
            <table className="w-full text-xs">
              <thead className="text-left text-muted-foreground border-b"><tr><th className="p-2">Classe</th><th className="p-2">Produto</th><th className="p-2 text-right">Unid.</th><th className="p-2 text-right">% acum.</th><th className="p-2 text-right">vs. anterior</th><th className="p-2 text-right">Estoque</th><th className="p-2 text-right">Dias de estoque</th><th className="p-2">Alertas</th></tr></thead>
              <tbody>
                {shown.map((r) => (
                  <tr key={r.sku} className="border-b last:border-0">
                    <td className="p-2"><span className={`rounded px-1.5 py-0.5 font-bold ${CLS_TONE[r.cls]}`}>{r.cls}</span></td>
                    <td className="p-2"><span className="font-bold">{r.name || r.sku}</span>{r.name && <span className="block text-[10px] text-muted-foreground">{r.sku}</span>}</td>
                    <td className="p-2 text-right font-mono">{r.qty}</td>
                    <td className="p-2 text-right">{pct(r.cum)}</td>
                    <td className={`p-2 text-right ${r.trendPct == null ? "" : r.trendPct < 0 ? "text-rose-600" : "text-emerald-600"}`}>{r.trendPct == null ? "novo" : `${r.trendPct > 0 ? "+" : ""}${Math.round(r.trendPct)}%`}</td>
                    <td className="p-2 text-right">{r.stock ?? "—"}</td>
                    <td className="p-2 text-right">{r.coverDays == null ? "—" : Math.round(r.coverDays)}</td>
                    <td className="p-2">{r.flags.map((f) => <span key={f} className="mr-1 rounded bg-muted px-1.5 py-0.5 text-[10px]">{f}</span>)}{why(r) && <span className="mt-0.5 block text-[11px] text-rose-600">{why(r)}</span>}</td>
                  </tr>))}
              </tbody>
            </table>
          </Card>
        </>
      )}
    </div>
  );
}
