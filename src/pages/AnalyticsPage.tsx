import { useState, useEffect, useMemo } from "react";
import AppSidebar from "@/components/AppSidebar";
import { AnimatedPage, AnimatedCard } from "@/components/AnimatedComponents";
import { DashboardHeader } from "@/components/DashboardHeader";
import { supabase } from "@/integrations/supabase/client";
import { BarChart3, Package, DollarSign, ShoppingCart, Layers, CheckCircle, AlertTriangle } from "lucide-react";
import { ResponsiveContainer, XAxis, YAxis, Tooltip, CartesianGrid, Bar, BarChart, PieChart, Pie, Cell } from "recharts";

const COLORS = ["hsl(var(--primary))", "hsl(var(--accent))", "hsl(var(--muted-foreground))", "hsl(var(--destructive))", "hsl(45 80% 55%)"];

const tooltipStyle = {
  backgroundColor: "hsl(var(--card))",
  border: "1px solid hsl(var(--border))",
  borderRadius: 8,
  fontFamily: "JetBrains Mono",
  fontSize: 11,
};

const AnalyticsPage = () => {
  const [stats, setStats] = useState({ totalProducts: 0, avgPrice: 0, totalBrands: 0, inStock: 0, matched: 0, unmatched: 0, sheetsSales: 0 });
  const [priceDistribution, setPriceDistribution] = useState<any[]>([]);
  const [brandData, setBrandData] = useState<any[]>([]);
  const [ipiDistribution, setIpiDistribution] = useState<any[]>([]);
  const [crossRefData, setCrossRefData] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);

  const ANALYTICS_CACHE_KEY = "analytics_cache_v1";
  const ANALYTICS_CACHE_TS_KEY = "analytics_cache_ts_v1";

  useEffect(() => {
    // Try cache first
    try {
      const cachedRaw = localStorage.getItem(ANALYTICS_CACHE_KEY);
      if (cachedRaw) {
        const cached = JSON.parse(cachedRaw);
        setStats(cached.stats);
        setPriceDistribution(cached.priceDistribution);
        setBrandData(cached.brandData);
        setIpiDistribution(cached.ipiDistribution);
        setCrossRefData(cached.crossRefData);
        setLoading(false);
        return;
      }
    } catch { /* cache corrupted, proceed with fetch */ }

    const loadAnalytics = async () => {
      setLoading(true);
      try {
        const { data: products } = await supabase
          .from("google_feed_products")
          .select("product_id, title, price, sale_price, brand, availability, product_type");

        const allFiscal: any[] = [];
        let from = 0;
        while (true) {
          const { data } = await supabase.from("fiscal_items")
            .select("sku, descricao, ipi_percent, valor_vista, valor_prazo")
            .range(from, from + 999);
          if (!data || data.length === 0) break;
          allFiscal.push(...data);
          from += 1000;
          if (data.length < 1000) break;
        }

        const fiscalSkuSet = new Set(allFiscal.map(f => f.sku.trim().toLowerCase()));

        const { data: salesData } = await supabase.from("sales_orders").select("numero_pedido, canal").limit(10000);
        const sheetsSales = salesData ? salesData.filter(s => String(s.numero_pedido).startsWith("SHEET-") || String(s.canal).toLowerCase() === "google sheets" || String(s.canal).toLowerCase().includes("planilha")).length : 0;

        if (products) {
          const totalProducts = products.length;
          const prices = products.filter(p => p.price && p.price > 0).map(p => p.price!);
          const avgPrice = prices.length > 0 ? prices.reduce((a, b) => a + b, 0) / prices.length : 0;
          const brands = new Set(products.map(p => p.brand).filter(Boolean));
          const inStock = products.filter(p => p.availability === "in_stock" || p.availability === "in stock").length;
          const matched = products.filter(p => fiscalSkuSet.has(p.product_id.trim().toLowerCase())).length;

          const newStats = { totalProducts, avgPrice, totalBrands: brands.size, inStock, matched, unmatched: totalProducts - matched, sheetsSales };
          setStats(newStats);

          const buckets = [
            { range: "R$0-50", min: 0, max: 50, count: 0 },
            { range: "R$50-200", min: 50, max: 200, count: 0 },
            { range: "R$200-500", min: 200, max: 500, count: 0 },
            { range: "R$500-1K", min: 500, max: 1000, count: 0 },
            { range: "R$1K-5K", min: 1000, max: 5000, count: 0 },
            { range: "R$5K+", min: 5000, max: Infinity, count: 0 },
          ];
          prices.forEach(p => { const b = buckets.find(b => p >= b.min && p < b.max); if (b) b.count++; });
          const newPriceDist = buckets.map(b => ({ name: b.range, quantidade: b.count }));
          setPriceDistribution(newPriceDist);

          const brandCounts: Record<string, number> = {};
          products.forEach(p => { const b = p.brand || "Sem marca"; brandCounts[b] = (brandCounts[b] || 0) + 1; });
          const newBrandData = Object.entries(brandCounts).sort(([, a], [, b]) => b - a).slice(0, 8).map(([name, value]) => ({ name, value }));
          setBrandData(newBrandData);

          const brandMatch: Record<string, { matched: number; total: number }> = {};
          products.forEach(p => {
            const b = p.brand || "Sem marca";
            if (!brandMatch[b]) brandMatch[b] = { matched: 0, total: 0 };
            brandMatch[b].total++;
            if (fiscalSkuSet.has(p.product_id.trim().toLowerCase())) brandMatch[b].matched++;
          });
          const newCrossRef = Object.entries(brandMatch)
            .sort(([, a], [, b]) => b.total - a.total)
            .slice(0, 10)
            .map(([name, data]) => ({ name, matched: data.matched, unmatched: data.total - data.matched }));
          setCrossRefData(newCrossRef);

          let newIpiDist: any[] = [];
          if (allFiscal.length > 0) {
            const ipiCounts: Record<string, number> = {};
            allFiscal.forEach(f => { const ipi = f.ipi_percent != null ? `${f.ipi_percent}%` : "N/A"; ipiCounts[ipi] = (ipiCounts[ipi] || 0) + 1; });
            newIpiDist = Object.entries(ipiCounts).sort(([, a], [, b]) => b - a).slice(0, 6).map(([name, value]) => ({ name: `IPI ${name}`, value }));
            setIpiDistribution(newIpiDist);
          }

          // Save to cache
          try {
            localStorage.setItem(ANALYTICS_CACHE_KEY, JSON.stringify({
              stats: newStats, priceDistribution: newPriceDist, brandData: newBrandData,
              ipiDistribution: newIpiDist, crossRefData: newCrossRef,
            }));
            localStorage.setItem(ANALYTICS_CACHE_TS_KEY, String(Date.now()));
          } catch { /* quota exceeded */ }
        }
      } catch (err) {
        console.error("Error loading analytics:", err);
      } finally {
        setLoading(false);
      }
    };
    loadAnalytics();
  }, []);

  const kpis = [
    { title: "Total Produtos", value: stats.totalProducts.toLocaleString("pt-BR"), icon: <Package className="w-4 h-4" />, color: "text-primary" },
    { title: "Preço Médio", value: `R$ ${stats.avgPrice.toFixed(2)}`, icon: <DollarSign className="w-4 h-4" />, color: "text-accent" },
    { title: "Em Estoque", value: stats.inStock.toLocaleString("pt-BR"), icon: <ShoppingCart className="w-4 h-4" />, color: "text-primary" },
    { title: "Vendas de Planilha", value: stats.sheetsSales.toLocaleString("pt-BR"), icon: <Layers className="w-4 h-4" />, color: "text-accent" },
    { title: "Cruzados c/ IPI", value: stats.matched.toLocaleString("pt-BR"), icon: <CheckCircle className="w-4 h-4" />, color: "text-accent" },
    { title: "Sem IPI", value: stats.unmatched.toLocaleString("pt-BR"), icon: <AlertTriangle className="w-4 h-4" />, color: "text-destructive" },
  ];

  return (
    <div className="flex min-h-screen bg-background">
      <AppSidebar />
      <main className="flex-1 p-3 sm:p-6 lg:p-8 overflow-auto">
        <AnimatedPage>
          <DashboardHeader title="Analytics" subtitle="Google XML × Planilha IPI — Análise de cruzamento e métricas" />

          {loading ? (
            <div className="flex items-center justify-center py-20">
              <div className="w-8 h-8 border-2 border-primary border-t-transparent rounded-full animate-spin" />
            </div>
          ) : (
            <div className="space-y-6">
              {/* KPIs */}
              <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-4">
                {kpis.map((kpi, i) => (
                  <AnimatedCard key={kpi.title} delay={i * 0.05} className="rounded-xl border border-border bg-card p-4">
                    <div className="flex items-center justify-between mb-2">
                      <span className="text-[10px] font-mono uppercase tracking-widest text-muted-foreground">{kpi.title}</span>
                      <div className={`p-1.5 rounded-lg bg-primary/10 ${kpi.color}`}>{kpi.icon}</div>
                    </div>
                    <div className={`text-xl font-mono font-bold ${kpi.color}`}>{kpi.value}</div>
                  </AnimatedCard>
                ))}
              </div>

              {/* Cross-reference completeness bar */}
              <AnimatedCard delay={0.1} hover={false} className="rounded-xl border border-border bg-card p-5">
                <h3 className="text-xs font-mono uppercase tracking-widest text-muted-foreground mb-4 flex items-center gap-2">
                  <BarChart3 className="w-3.5 h-3.5 text-primary" /> Completude do Cruzamento XML × IPI
                </h3>
                <div className="flex items-center gap-4 mb-3">
                  <div className="flex-1">
                    <div className="h-4 rounded-full bg-secondary overflow-hidden flex">
                      <div className="h-full bg-accent transition-all" style={{ width: `${stats.totalProducts > 0 ? (stats.matched / stats.totalProducts) * 100 : 0}%` }} />
                      <div className="h-full bg-destructive/50 transition-all" style={{ width: `${stats.totalProducts > 0 ? (stats.unmatched / stats.totalProducts) * 100 : 0}%` }} />
                    </div>
                  </div>
                  <span className="text-sm font-mono font-bold text-primary">
                    {stats.totalProducts > 0 ? Math.round((stats.matched / stats.totalProducts) * 100) : 0}%
                  </span>
                </div>
                <div className="flex gap-6 text-xs font-mono text-muted-foreground">
                  <span className="flex items-center gap-1.5"><span className="w-2.5 h-2.5 rounded-sm bg-accent" /> {stats.matched} cruzados</span>
                  <span className="flex items-center gap-1.5"><span className="w-2.5 h-2.5 rounded-sm bg-destructive/50" /> {stats.unmatched} sem IPI</span>
                </div>
              </AnimatedCard>

              <div className="grid grid-cols-1 xl:grid-cols-2 gap-6">
                {/* Price Distribution */}
                <AnimatedCard delay={0.12} hover={false} className="rounded-xl border border-border bg-card p-5">
                  <h3 className="text-xs font-mono uppercase tracking-widest text-muted-foreground mb-4">Distribuição de Preços</h3>
                  <ResponsiveContainer width="100%" height={280}>
                    <BarChart data={priceDistribution}>
                      <CartesianGrid strokeDasharray="3 3" stroke="hsl(var(--border))" />
                      <XAxis dataKey="name" tick={{ fill: "hsl(var(--muted-foreground))", fontSize: 10, fontFamily: "JetBrains Mono" }} axisLine={false} tickLine={false} />
                      <YAxis tick={{ fill: "hsl(var(--muted-foreground))", fontSize: 10, fontFamily: "JetBrains Mono" }} axisLine={false} tickLine={false} />
                      <Tooltip contentStyle={tooltipStyle} />
                      <Bar dataKey="quantidade" fill="hsl(var(--primary))" radius={[4, 4, 0, 0]} />
                    </BarChart>
                  </ResponsiveContainer>
                </AnimatedCard>

                {/* Cross-reference by brand */}
                <AnimatedCard delay={0.16} hover={false} className="rounded-xl border border-border bg-card p-5">
                  <h3 className="text-xs font-mono uppercase tracking-widest text-muted-foreground mb-4">Cruzamento por Marca (XML × IPI)</h3>
                  <ResponsiveContainer width="100%" height={280}>
                    <BarChart data={crossRefData} layout="vertical">
                      <CartesianGrid strokeDasharray="3 3" stroke="hsl(var(--border))" />
                      <XAxis type="number" tick={{ fill: "hsl(var(--muted-foreground))", fontSize: 10, fontFamily: "JetBrains Mono" }} axisLine={false} tickLine={false} />
                      <YAxis dataKey="name" type="category" width={100} tick={{ fill: "hsl(var(--muted-foreground))", fontSize: 10, fontFamily: "JetBrains Mono" }} axisLine={false} tickLine={false} />
                      <Tooltip contentStyle={tooltipStyle} />
                      <Bar dataKey="matched" stackId="a" fill="hsl(var(--accent))" name="Com IPI" radius={[0, 0, 0, 0]} />
                      <Bar dataKey="unmatched" stackId="a" fill="hsl(var(--destructive))" name="Sem IPI" radius={[0, 4, 4, 0]} />
                    </BarChart>
                  </ResponsiveContainer>
                </AnimatedCard>
              </div>

              <div className="grid grid-cols-1 xl:grid-cols-2 gap-6">
                {/* Brand Distribution */}
                <AnimatedCard delay={0.18} hover={false} className="rounded-xl border border-border bg-card p-5">
                  <h3 className="text-xs font-mono uppercase tracking-widest text-muted-foreground mb-4">Top Marcas por Quantidade</h3>
                  <ResponsiveContainer width="100%" height={280}>
                    <BarChart data={brandData} layout="vertical">
                      <CartesianGrid strokeDasharray="3 3" stroke="hsl(var(--border))" />
                      <XAxis type="number" tick={{ fill: "hsl(var(--muted-foreground))", fontSize: 10, fontFamily: "JetBrains Mono" }} axisLine={false} tickLine={false} />
                      <YAxis dataKey="name" type="category" width={100} tick={{ fill: "hsl(var(--muted-foreground))", fontSize: 10, fontFamily: "JetBrains Mono" }} axisLine={false} tickLine={false} />
                      <Tooltip contentStyle={tooltipStyle} />
                      <Bar dataKey="value" fill="hsl(var(--accent))" radius={[0, 6, 6, 0]} name="Produtos" />
                    </BarChart>
                  </ResponsiveContainer>
                </AnimatedCard>

                {/* IPI Distribution */}
                <AnimatedCard delay={0.2} hover={false} className="rounded-xl border border-border bg-card p-5">
                  <h3 className="text-xs font-mono uppercase tracking-widest text-muted-foreground mb-4">Distribuição por Alíquota IPI</h3>
                  <div className="flex items-center gap-8">
                    <ResponsiveContainer width="50%" height={220}>
                      <PieChart>
                        <Pie data={ipiDistribution} cx="50%" cy="50%" innerRadius={50} outerRadius={80} paddingAngle={3} dataKey="value">
                          {ipiDistribution.map((_, i) => <Cell key={i} fill={COLORS[i % COLORS.length]} />)}
                        </Pie>
                        <Tooltip contentStyle={tooltipStyle} />
                      </PieChart>
                    </ResponsiveContainer>
                    <div className="space-y-2.5 flex-1">
                      {ipiDistribution.map((item, i) => (
                        <div key={item.name} className="flex items-center justify-between">
                          <div className="flex items-center gap-2">
                            <div className="w-3 h-3 rounded-sm" style={{ backgroundColor: COLORS[i % COLORS.length] }} />
                            <span className="text-xs font-mono text-muted-foreground">{item.name}</span>
                          </div>
                          <span className="text-xs font-mono font-bold text-foreground">{item.value}</span>
                        </div>
                      ))}
                    </div>
                  </div>
                </AnimatedCard>
              </div>
            </div>
          )}
        </AnimatedPage>
      </main>
    </div>
  );
};

export default AnalyticsPage;
