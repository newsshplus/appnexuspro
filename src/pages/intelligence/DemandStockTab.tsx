import { useEffect, useMemo, useState } from "react";
import { fetchDemandaSku, fetchSazonalidade } from "@/lib/faturamentoApi";
import { AlertTriangle, PackageX, ShoppingCart, Timer } from "lucide-react";
import { Card } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { supabase } from "@/integrations/supabase/client";
import { toast } from "sonner";
import { demandForecast, runsOut, type SkuForecast } from "@/lib/intelligence/demand";
import { Empty, Kpi, Loading, READ_OK, ReadFailed, ReadPartial, brl, fetchAll, must, soft, type ReadState } from "./shared";

interface Sku {
  sku: string; name: string;
  cartQty: number; cartValue: number; carts: number;
  proposalQty: number; proposals: number;
  sold30: number; stock: number | null;
}
type Level = "ruptura" | "iminente" | "risco" | "desconhecido" | "ok";

const ORDER: Record<Level, number> = { ruptura: 0, iminente: 1, risco: 2, desconhecido: 3, ok: 4 };
const num = (v: any) => (Number.isFinite(Number(v)) ? Number(v) : 0);

/** #5 — Demanda × estoque: SKUs que aparecem em carrinhos e propostas mas estão sem estoque ou perto disso. */
export default function DemandStockTab() {
  const [days, setDays] = useState(30);
  const [rows, setRows] = useState<Sku[]>([]);
  const [ahead, setAhead] = useState<Map<string, SkuForecast>>(new Map());
  const [totalInv, setTotalInv] = useState(0);
  const [zeroInv, setZeroInv] = useState(0);
  const [loading, setLoading] = useState(true);
  const [q, setQ] = useState("");
  const [read, setRead] = useState<ReadState>(READ_OK);
  const [again, setAgain] = useState(0), retry = () => setAgain((n) => n + 1);

  useEffect(() => {
    let alive = true;
    (async () => {
      setLoading(true); const parts: string[] = [];
      try {
        const since = new Date(Date.now() - days * 86400000).toISOString();
        const sinceDay = since.slice(0, 10);
        const now = new Date();
        const [carts, proposals, sales, inv, prods, season] = await Promise.all([
          fetchAll((a, b) => (supabase as any).from("abandoned_carts").select("items, recovered_at").gte("updated_at", since).is("recovered_at", null).range(a, b), 5000),
          soft<any>(parts, "propostas", must<any>((supabase as any).from("pdv_orders").select("items, status").gte("created_at", since).neq("status", "paid").neq("status", "canceled").limit(2000))),
          fetchDemandaSku(sinceDay),
          soft(parts, "estoque", fetchAll((a, b) => (supabase as any).from("magento_inventory").select("sku, qty, product_name, is_in_stock").order("sku").range(a, b), 20000)),
          fetchAll((a, b) => (supabase as any).from("products").select("sku, name, stock_qty, stock_available").range(a, b), 20000).catch(() => []),
          fetchSazonalidade(new Date(Date.UTC(now.getFullYear() - 2, now.getMonth() - 6, 1)).toISOString().slice(0, 10)).catch(() => null),
        ]);
        const forecast = new Map((season ? demandForecast(season, now)?.products || [] : []).map((p) => [p.sku, p]));

        const map = new Map<string, Sku>();
        const get = (sku: string, name?: string) => {
          const k = String(sku).trim();
          if (!map.has(k)) map.set(k, { sku: k, name: name || "", cartQty: 0, cartValue: 0, carts: 0, proposalQty: 0, proposals: 0, sold30: 0, stock: null });
          const r = map.get(k)!; if (name && !r.name) r.name = name; return r;
        };

        carts.forEach((c: any) => (Array.isArray(c.items) ? c.items : []).forEach((i: any) => {
          if (!i?.sku) return; const r = get(i.sku, i.name);
          r.cartQty += num(i.qty) || 1; r.cartValue += num(i.price) * (num(i.qty) || 1); r.carts++;
        }));
        proposals.forEach((p: any) => (Array.isArray(p.items) ? p.items : []).forEach((i: any) => {
          if (!i?.sku) return; const r = get(i.sku, i.name);
          r.proposalQty += num(i.quantity) || 1; r.cartValue += num(i.unit_price) * (num(i.quantity) || 1); r.proposals++;
        }));
        sales.forEach((s) => { if (s.sku) get(s.sku).sold30 += s.quantidade; });

        forecast.forEach((p) => { if (p.d90 >= 1) get(p.sku, p.name); });

        // Estoque: prioriza magento_inventory; products.stock_qty é reserva.
        const stockBySku = new Map<string, number>();
        const nameBySku = new Map<string, string>();
        prods.forEach((p: any) => { const v = p.stock_available ?? p.stock_qty; if (v != null) stockBySku.set(String(p.sku).trim(), num(v)); if (p.name) nameBySku.set(String(p.sku).trim(), p.name); });
        inv.forEach((p: any) => { if (p.qty != null) stockBySku.set(String(p.sku).trim(), num(p.qty)); if (p.product_name) nameBySku.set(String(p.sku).trim(), p.product_name); });

        map.forEach((r) => { r.stock = stockBySku.has(r.sku) ? stockBySku.get(r.sku)! : null; if (!r.name) r.name = nameBySku.get(r.sku) || ""; });

        if (alive) {
          setRead({ failed: false, parts }); setAhead(forecast);
          setRows([...map.values()].filter((r) => r.cartQty + r.proposalQty + r.sold30 > 0 || forecast.has(r.sku)));
          setTotalInv(stockBySku.size);
          setZeroInv([...stockBySku.values()].filter((v) => v <= 0.001).length);
        }
      } catch (e: any) { if (!alive) return; setRead({ failed: true, parts: [] }); toast.error("Erro ao cruzar demanda e estoque: " + (e?.message || e)); }
      finally { if (alive) setLoading(false); }
    })();
    return () => { alive = false; };
  }, [days, again]);

  // Se quase tudo aparece com estoque zero, o dado de estoque não está sincronizado: não gera alarme falso.
  const unreliable = totalInv > 20 && zeroInv / totalInv > 0.9;

  const analyzed = useMemo(() => rows.map((r) => {
    const velocity = r.sold30 / days;                         // unidades/dia vendidas
    const pending = r.cartQty + r.proposalQty;                // demanda em aberto
    const f = ahead.get(r.sku), out = f && r.stock != null ? runsOut(r.stock, f.daily) : null;
    // A previsão conhece a época do ano; sem ela, vale o ritmo do período escolhido.
    const cover = f ? out : r.stock != null && velocity > 0 ? r.stock / velocity : null, need = f && r.stock != null ? Math.max(0, Math.ceil(f.d90 - r.stock)) : null;
    let level: Level = "ok";
    if (r.stock == null || unreliable) level = "desconhecido";
    else if (r.stock <= 0.001 && (pending > 0 || r.sold30 > 0)) level = "ruptura";
    else if (r.stock < pending || (cover != null && cover < 7)) level = "iminente";
    else if (cover != null && cover < 45) level = "risco";
    return { ...r, need, long: !!f && out === null, velocity, pending, cover, level };
  }), [rows, days, unreliable, ahead]);

  const shown = analyzed
    .filter((r) => !q || r.sku.toLowerCase().includes(q.toLowerCase()) || r.name.toLowerCase().includes(q.toLowerCase()))
    .filter((r) => r.level !== "ok")
    .sort((a, b) => (a.level === b.level ? (b.level === "risco" ? (a.cover ?? 99) - (b.cover ?? 99) : b.cartValue - a.cartValue) : ORDER[a.level] - ORDER[b.level]));

  const ruptura = analyzed.filter((r) => r.level === "ruptura");
  const iminente = analyzed.filter((r) => r.level === "iminente");

  return (
    <div className="p-3 sm:p-6 space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-lg font-black flex items-center gap-2"><PackageX className="h-5 w-5 text-primary" /> Demanda × estoque</h2>
          <p className="text-xs text-muted-foreground">Produtos que clientes querem comprar (carrinhos e propostas abertos, vendas recentes) e que estão sem estoque ou vão acabar. "Acaba em" usa a previsão de vendas dos próximos 90 dias, que considera a época do ano.</p>
        </div>
        <div className="flex gap-2">{[7, 30, 90].map((d) => <button key={d} onClick={() => setDays(d)} className={`h-8 px-3 text-xs rounded border ${days === d ? "bg-primary text-primary-foreground" : "bg-background"}`}>{d} dias</button>)}</div>
      </div>

      {unreliable && (
        <Card className="p-3 border-amber-500/50 bg-amber-500/5 text-xs flex gap-2">
          <AlertTriangle className="h-4 w-4 text-amber-600 shrink-0" />
          <span><b>O estoque parece não estar sincronizado:</b> {zeroInv} de {totalInv} produtos aparecem com quantidade zero. Para não gerar alarme falso, os alertas de ruptura ficam desligados até a sincronização de estoque do Magento trazer as quantidades (a função de produtos usa o estoque por SKU como reserva e pode estar bloqueada ou sem o módulo de estoque lido). A demanda abaixo continua válida.</span>
        </Card>
      )}

      {!loading && !read.failed && <ReadPartial parts={read.parts} onRetry={retry} />}
      {loading ? <Loading /> : read.failed ? <ReadFailed onRetry={retry} /> : (
        <>
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
            <Kpi icon={PackageX} label="Em ruptura com demanda" value={unreliable ? "—" : ruptura.length} sub={unreliable ? "estoque não confiável" : `${brl(ruptura.reduce((a, r) => a + r.cartValue, 0))} em risco`} tone="text-rose-600" />
            <Kpi icon={Timer} label="Ruptura iminente" value={unreliable ? "—" : iminente.length} sub={`acaba em 7 dias ou não cobre os pedidos; mais ${analyzed.filter((r) => r.level === "risco").length} em até 45 dias`} tone="text-amber-600" />
            <Kpi icon={ShoppingCart} label="Valor parado em carrinhos/propostas" value={brl(analyzed.reduce((a, r) => a + r.cartValue, 0))} sub={`${analyzed.filter((r) => r.pending > 0).length} SKUs`} />
            <Kpi icon={AlertTriangle} label="SKUs sem dado de estoque" value={analyzed.filter((r) => r.stock == null).length} sub="não encontrados no inventário" />
          </div>

          <Input placeholder="Buscar SKU ou nome..." value={q} onChange={(e) => setQ(e.target.value)} className="h-8 text-xs max-w-sm" />

          {shown.length === 0 ? <Empty>Nenhum alerta no período.</Empty> : (
            <Card className="overflow-x-auto">
              <table className="w-full text-xs">
                <thead className="text-left text-muted-foreground border-b"><tr><th className="p-2">SKU</th><th className="p-2">Produto</th><th className="p-2 text-right">Carrinhos</th><th className="p-2 text-right">Propostas</th><th className="p-2 text-right">Vendidos ({days}d)</th><th className="p-2 text-right">Estoque</th><th className="p-2 text-right">Acaba em</th><th className="p-2 text-right">Falta p/ 90 dias</th><th className="p-2 text-right">Valor em jogo</th><th className="p-2">Situação</th></tr></thead>
                <tbody>
                  {shown.slice(0, 200).map((r) => (
                    <tr key={r.sku} className="border-b last:border-0">
                      <td className="p-2 font-mono">{r.sku}</td>
                      <td className="p-2 max-w-[260px] truncate">{r.name || "—"}</td>
                      <td className="p-2 text-right">{r.cartQty ? `${r.cartQty} un · ${r.carts}` : "—"}</td>
                      <td className="p-2 text-right">{r.proposalQty ? `${r.proposalQty} un · ${r.proposals}` : "—"}</td>
                      <td className="p-2 text-right">{r.sold30 || "—"}</td>
                      <td className="p-2 text-right font-mono">{r.stock ?? "?"}</td>
                      <td className="p-2 text-right">{r.cover != null ? `${r.cover.toFixed(0)} dias` : r.long ? "+90 dias" : "—"}</td>
                      <td className="p-2 text-right font-bold">{r.need || "—"}</td>
                      <td className="p-2 text-right font-mono">{brl(r.cartValue)}</td>
                      <td className="p-2">
                        {r.level === "ruptura" && <Badge variant="outline" className="bg-rose-500/15 text-rose-600">Sem estoque</Badge>}
                        {r.level === "iminente" && <Badge variant="outline" className="bg-amber-500/15 text-amber-600">Acabando</Badge>}
                        {r.level === "risco" && <Badge variant="outline">Risco em 45 dias</Badge>}
                        {r.level === "desconhecido" && <Badge variant="outline">Estoque desconhecido</Badge>}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </Card>
          )}
        </>
      )}
    </div>
  );
}
