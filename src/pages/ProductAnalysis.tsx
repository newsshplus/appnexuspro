import { useQuery } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { useState, useMemo } from "react";
import { ArrowLeft, Package } from "lucide-react";
import { useNavigate } from "react-router-dom";
import AppSidebar from "@/components/AppSidebar";

async function fetchAll(table: string, columns: string) {
  const out: any[] = [];
  let from = 0;
  while (true) {
    const { data, error } = await supabase.from(table as any).select(columns).range(from, from + 999);
    if (error) throw error;
    if (!data || data.length === 0) break;
    out.push(...data);
    if (data.length < 1000) break;
    from += 1000;
  }
  return out;
}

type StatusFilter = "all" | "active" | "inactive" | "imported";

export default function ProductAnalysis() {
  const navigate = useNavigate();
  const [margin, setMargin] = useState(30);
  const [search, setSearch] = useState("");
  const [statusFilter, setStatusFilter] = useState<StatusFilter>("all");

  const { data: rows, isLoading } = useQuery({
    queryKey: ['product-analysis-full'],
    staleTime: 6 * 60 * 60 * 1000, // 6h
    gcTime: 12 * 60 * 60 * 1000,  // 12h
    queryFn: async () => {
      const [fiscal, feed, purchases, sales] = await Promise.all([
        fetchAll('fiscal_items', 'sku,descricao,ncm,valor_vista,valor_prazo,ipi_percent'),
        fetchAll('google_feed_products', 'product_id,title,price,sale_price,availability,brand'),
        fetchAll('purchases', 'sku,product_name,supplier,purchase_date,quantity_bought,unit_value_usd,total_value_usd,taxes_usd,exchange_rate_brl,total_value_brl,unit_cost_total_brl'),
        fetchAll('sales', 'sku,sale_date,quantity_sold,unit_price_brl,total_price_brl'),
      ]);

      const norm = (s: any) => String(s || '').trim();
      const feedMap = new Map<string, any>();
      for (const f of feed as any[]) feedMap.set(norm(f.product_id).toLowerCase(), f);

      // Aggregate purchases by SKU
      const purchMap = new Map<string, any>();
      for (const p of purchases as any[]) {
        const key = norm(p.sku).toLowerCase();
        if (!key) continue;
        const acc = purchMap.get(key) || { qty: 0, usd: 0, taxes: 0, brl: 0, unitCostSum: 0, unitCostN: 0, fxSum: 0, fxN: 0, supplier: '', name: '', last: null as string | null };
        acc.qty += Number(p.quantity_bought || 0);
        acc.usd += Number(p.total_value_usd || (Number(p.unit_value_usd || 0) * Number(p.quantity_bought || 0)));
        acc.taxes += Number(p.taxes_usd || 0);
        acc.brl += Number(p.total_value_brl || 0);
        if (p.unit_cost_total_brl != null) { acc.unitCostSum += Number(p.unit_cost_total_brl); acc.unitCostN++; }
        if (p.exchange_rate_brl != null) { acc.fxSum += Number(p.exchange_rate_brl); acc.fxN++; }
        if (!acc.supplier && p.supplier) acc.supplier = p.supplier;
        if (!acc.name && p.product_name) acc.name = p.product_name;
        if (!acc.last || (p.purchase_date && p.purchase_date > acc.last)) acc.last = p.purchase_date;
        purchMap.set(key, acc);
      }

      // Aggregate sales by SKU
      const saleMap = new Map<string, any>();
      for (const s of sales as any[]) {
        const key = norm(s.sku).toLowerCase();
        if (!key) continue;
        const acc = saleMap.get(key) || { qty: 0, revenue: 0, lastPrice: 0, lastDate: null as string | null };
        acc.qty += Number(s.quantity_sold || 0);
        acc.revenue += Number(s.total_price_brl || (Number(s.unit_price_brl || 0) * Number(s.quantity_sold || 0)));
        if (!acc.lastDate || (s.sale_date && s.sale_date > acc.lastDate)) {
          acc.lastDate = s.sale_date; acc.lastPrice = Number(s.unit_price_brl || 0);
        }
        saleMap.set(key, acc);
      }

      // Base catalog = union of fiscal_items + google_feed + purchases SKUs
      const universe = new Map<string, { sku: string; name: string }>();
      for (const f of fiscal as any[]) {
        const k = norm(f.sku).toLowerCase(); if (!k) continue;
        universe.set(k, { sku: norm(f.sku), name: f.descricao || '' });
      }
      for (const g of feed as any[]) {
        const k = norm(g.product_id).toLowerCase(); if (!k) continue;
        if (!universe.has(k)) universe.set(k, { sku: norm(g.product_id), name: g.title || '' });
      }
      for (const [k, v] of purchMap) {
        if (!universe.has(k)) universe.set(k, { sku: k, name: v.name || k });
      }

      const fiscalMap = new Map<string, any>();
      for (const f of fiscal as any[]) fiscalMap.set(norm(f.sku).toLowerCase(), f);

      return Array.from(universe.values()).map(({ sku, name }) => {
        const k = sku.toLowerCase();
        const f = fiscalMap.get(k);
        const g = feedMap.get(k);
        const p = purchMap.get(k);
        const s = saleMap.get(k);

        const avgUnitCostBrl = p?.unitCostN ? p.unitCostSum / p.unitCostN : (p?.qty ? p.brl / p.qty : Number(f?.valor_vista || 0));
        const avgUnitUsd = p?.qty ? p.usd / p.qty : 0;
        const avgFx = p?.fxN ? p.fxSum / p.fxN : 0;
        const taxRate = p?.usd ? (p.taxes / p.usd) * 100 : 0;
        const stock = (p?.qty || 0) - (s?.qty || 0);
        const inFeed = !!g;
        const active = inFeed && (g.availability === 'in_stock' || g.availability === 'in stock');
        const imported = !!p;

        return {
          sku,
          name: name || g?.title || f?.descricao || sku,
          ncm: f?.ncm || '—',
          supplier: p?.supplier || '—',
          inFeed, active, imported,
          status: active ? 'Ativo' : inFeed ? 'Inativo' : 'Sem feed',
          qty_bought: p?.qty || 0,
          avgUnitCostBrl, avgUnitUsd, avgFx, taxRate,
          ipi: Number(f?.ipi_percent || 0),
          feedPrice: Number(g?.sale_price ?? g?.price ?? 0),
          last_sale_price: s?.lastPrice || 0,
          qty_sold: s?.qty || 0,
          stock,
        };
      });
    },
  });

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return (rows || []).filter((r: any) => {
      if (statusFilter === 'active' && !r.active) return false;
      if (statusFilter === 'inactive' && r.active) return false;
      if (statusFilter === 'imported' && !r.imported) return false;
      if (!q) return true;
      return String(r.sku).toLowerCase().includes(q) ||
             String(r.name).toLowerCase().includes(q) ||
             String(r.supplier).toLowerCase().includes(q) ||
             String(r.ncm).toLowerCase().includes(q);
    });
  }, [rows, search, statusFilter]);

  const totals = useMemo(() => {
    const list = rows || [];
    return {
      total: list.length,
      active: list.filter((r: any) => r.active).length,
      inactive: list.filter((r: any) => r.inFeed && !r.active).length,
      imported: list.filter((r: any) => r.imported).length,
      shown: filtered.length,
    };
  }, [rows, filtered]);

  return (
    <div className="flex min-h-screen bg-background">
      <AppSidebar />
      <main className="flex-1 p-6 space-y-6 overflow-auto">
        <div className="flex justify-between items-center flex-wrap gap-3">
          <div className="flex items-center gap-3">
            <Button variant="outline" size="sm" onClick={() => navigate(-1)}>
              <ArrowLeft className="w-4 h-4 mr-2" /> Voltar
            </Button>
            <h1 className="text-3xl font-bold">Análise de Produtos</h1>
          </div>
          <div className="flex items-center gap-4 bg-card p-2 rounded-lg border shadow-sm">
            <label className="text-sm font-medium">Margem Padrão:</label>
            <Input type="number" className="w-20" value={margin} onChange={(e) => setMargin(Number(e.target.value))} />
            <span className="text-sm text-muted-foreground">%</span>
          </div>
        </div>

        <div className="grid grid-cols-2 md:grid-cols-5 gap-3">
          <Card className="cursor-pointer" onClick={() => setStatusFilter('all')}>
            <CardContent className="pt-4">
              <div className="text-[10px] font-mono uppercase tracking-widest text-muted-foreground mb-1">Total SKUs</div>
              <div className="text-2xl font-bold">{totals.total.toLocaleString()}</div>
              <div className="mt-2 pt-2 border-t border-border/50 text-[9px] font-mono text-muted-foreground">
                Feed: {rows?.filter((r: any) => r.inFeed).length || 0}
              </div>
            </CardContent>
          </Card>
          <Card className="cursor-pointer" onClick={() => setStatusFilter('active')}>
            <CardContent className="pt-4">
              <div className="text-[10px] font-mono uppercase tracking-widest text-muted-foreground mb-1">Ativos</div>
              <div className="text-2xl font-bold text-green-600">{totals.active.toLocaleString()}</div>
              <div className="mt-2 pt-2 border-t border-border/50 text-[9px] font-mono text-muted-foreground">
                Em Estoque
              </div>
            </CardContent>
          </Card>
          <Card className="cursor-pointer" onClick={() => setStatusFilter('inactive')}>
            <CardContent className="pt-4">
              <div className="text-[10px] font-mono uppercase tracking-widest text-muted-foreground mb-1">Inativos</div>
              <div className="text-2xl font-bold text-orange-600">{totals.inactive.toLocaleString()}</div>
              <div className="mt-2 pt-2 border-t border-border/50 text-[9px] font-mono text-muted-foreground">
                Sem Estoque
              </div>
            </CardContent>
          </Card>
          <Card className="cursor-pointer" onClick={() => setStatusFilter('imported')}>
            <CardContent className="pt-4">
              <div className="text-[10px] font-mono uppercase tracking-widest text-muted-foreground mb-1">Importados (China)</div>
              <div className="text-2xl font-bold text-blue-600">{totals.imported.toLocaleString()}</div>
              <div className="mt-2 pt-2 border-t border-border/50 text-[9px] font-mono text-muted-foreground">
                Compras registradas
              </div>
            </CardContent>
          </Card>
          <Card>
            <CardContent className="pt-4">
              <div className="text-[10px] font-mono uppercase tracking-widest text-muted-foreground mb-1">Status de Dados</div>
              <div className="space-y-1.5 mt-2">
                <div className="flex items-center justify-between text-[9px] font-mono">
                  <span>Fiscal:</span>
                  <span className={rows?.some((r: any) => r.ipi > 0) ? "text-green-500" : "text-amber-500"}>
                    {rows?.some((r: any) => r.ipi > 0) ? "OK" : "VAZIO"}
                  </span>
                </div>
                <div className="flex items-center justify-between text-[9px] font-mono">
                  <span>Feed:</span>
                  <span className={rows?.some((r: any) => r.inFeed) ? "text-green-500" : "text-amber-500"}>
                    {rows?.some((r: any) => r.inFeed) ? "OK" : "VAZIO"}
                  </span>
                </div>
                <div className="flex items-center justify-between text-[9px] font-mono">
                  <span>Vendas:</span>
                  <span className={rows?.some((r: any) => r.qty_sold > 0) ? "text-green-500" : "text-amber-500"}>
                    {rows?.some((r: any) => r.qty_sold > 0) ? "OK" : "VAZIO"}
                  </span>
                </div>
              </div>
            </CardContent>
          </Card>
        </div>

        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2"><Package className="w-5 h-5"/>Catálogo Completo</CardTitle>
          </CardHeader>
          <CardContent className="space-y-4">
            <div className="flex flex-wrap gap-2 items-center">
              <Input
                placeholder="Buscar por SKU, nome, NCM ou fornecedor..."
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                className="max-w-md"
              />
              {(['all','active','inactive','imported'] as StatusFilter[]).map(s => (
                <Button key={s} size="sm" variant={statusFilter === s ? 'default' : 'outline'} onClick={() => setStatusFilter(s)}>
                  {s === 'all' ? 'Todos' : s === 'active' ? 'Ativos' : s === 'inactive' ? 'Inativos' : 'Importados'}
                </Button>
              ))}
            </div>
            <div className="overflow-x-auto max-h-[70vh] overflow-y-auto">
              <Table>
                <TableHeader className="sticky top-0 bg-background">
                  <TableRow>
                    <TableHead>SKU</TableHead>
                    <TableHead>Produto</TableHead>
                    <TableHead>NCM</TableHead>
                    <TableHead>Status</TableHead>
                    <TableHead className="text-right">Qtd Imp.</TableHead>
                    <TableHead className="text-right">Unit USD</TableHead>
                    <TableHead className="text-right">Câmbio</TableHead>
                    <TableHead className="text-right">Imposto %</TableHead>
                    <TableHead className="text-right">IPI %</TableHead>
                    <TableHead className="text-right">Custo BRL</TableHead>
                    <TableHead className="text-right">Sugerido</TableHead>
                    <TableHead className="text-right">Feed</TableHead>
                    <TableHead className="text-right">Estoque</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {isLoading && <TableRow><TableCell colSpan={13} className="text-center text-muted-foreground py-8">Carregando catálogo...</TableCell></TableRow>}
                  {!isLoading && filtered.length === 0 && <TableRow><TableCell colSpan={13} className="text-center text-muted-foreground py-8">Nenhum produto encontrado.</TableCell></TableRow>}
                  {filtered.slice(0, 2000).map((r: any) => {
                    const suggested = r.avgUnitCostBrl * (1 + margin / 100);
                    return (
                      <TableRow key={r.sku}>
                        <TableCell className="font-mono text-xs">{r.sku}</TableCell>
                        <TableCell className="max-w-[240px] truncate" title={r.name}>{r.name}</TableCell>
                        <TableCell className="text-xs">{r.ncm}</TableCell>
                        <TableCell>
                          <Badge variant={r.active ? 'default' : r.inFeed ? 'secondary' : 'outline'} className="text-[10px]">
                            {r.status}
                          </Badge>
                        </TableCell>
                        <TableCell className="text-right">{r.qty_bought || '—'}</TableCell>
                        <TableCell className="text-right">{r.avgUnitUsd ? `$${r.avgUnitUsd.toFixed(2)}` : '—'}</TableCell>
                        <TableCell className="text-right">{r.avgFx ? r.avgFx.toFixed(2) : '—'}</TableCell>
                        <TableCell className="text-right text-orange-600">{r.taxRate ? `${r.taxRate.toFixed(1)}%` : '—'}</TableCell>
                        <TableCell className="text-right">{r.ipi ? `${r.ipi.toFixed(1)}%` : '—'}</TableCell>
                        <TableCell className="text-right font-semibold">{r.avgUnitCostBrl ? `R$ ${r.avgUnitCostBrl.toFixed(2)}` : '—'}</TableCell>
                        <TableCell className="text-right text-blue-600 font-semibold">{suggested ? `R$ ${suggested.toFixed(2)}` : '—'}</TableCell>
                        <TableCell className="text-right">{r.feedPrice ? `R$ ${r.feedPrice.toFixed(2)}` : '—'}</TableCell>
                        <TableCell className="text-right"><span className={r.stock < 10 ? 'text-red-500 font-bold' : ''}>{r.stock || '—'}</span></TableCell>
                      </TableRow>
                    );
                  })}
                </TableBody>
              </Table>
              {filtered.length > 2000 && (
                <div className="text-xs text-muted-foreground text-center py-2">Exibindo primeiros 2.000 de {filtered.length.toLocaleString()}. Use a busca para refinar.</div>
              )}
            </div>
          </CardContent>
        </Card>
      </main>
    </div>
  );
}
