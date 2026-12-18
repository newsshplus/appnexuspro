import { useState, useEffect, useMemo } from "react";
import { useSearchParams } from "react-router-dom";
import { AnimatedPage, AnimatedCard } from "@/components/AnimatedComponents";
import { DashboardHeader } from "@/components/DashboardHeader";
import { supabase } from "@/integrations/supabase/client";
import { Users, Search, ExternalLink, Package, Tag, ShoppingBag, Image, AlertTriangle, CheckCircle, Layers, BookOpen, FileText, Send, History, PackageSearch, RefreshCw } from "lucide-react";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Card } from "@/components/ui/card";
import { toast } from "sonner";
import { Badge } from "@/components/ui/badge";
import MagentoSeoAuditor from "@/components/MagentoSeoAuditor";
import { PDVTab } from "@/pages/components/PDVTab";
import { HistoricoTab } from "@/pages/components/HistoricoTab";

interface Product {
  id: string;
  product_id: string;
  title: string;
  brand: string | null;
  price: number | null;
  sale_price: number | null;
  availability: string | null;
  link: string | null;
  image_link: string | null;
  product_type: string | null;
  gtin: string | null;
}

interface FiscalItem {
  sku: string;
  descricao: string;
  ncm: string | null;
  ipi_percent: number | null;
  valor_vista: number | null;
  valor_prazo: number | null;
  valor_promo_vista: number | null;
  valor_promo_prazo: number | null;
}

interface TipiItem {
  ncm: string;
  descricao: string;
  aliquota: string | null;
  ex: string | null;
}

interface CartItem {
  product: Product;
  fiscal?: FiscalItem;
  quantity: number;
  discountPct: number;
  shippingValue: number;
}

async function loadAllBatched(table: string, columns: string): Promise<any[]> {
  const all: any[] = [];
  let from = 0;
  while (true) {
    const { data } = await supabase.from(table).select(columns).range(from, from + 999);
    if (!data || data.length === 0) break;
    all.push(...data);
    from += 1000;
    if (data.length < 1000) break;
  }
  return all;
}

const PAGE_OPTIONS = [50, 100, 200, 500];

function AbandonadosTabContent() {
  const [loading, setLoading] = useState(false);
  const [abandonedCarts, setAbandonedCarts] = useState<any[]>([]);
  const [searchCart, setSearchCart] = useState("");

  const fetchAbandoned = async () => {
    setLoading(true);
    try {
      const { data, error } = await supabase.functions.invoke("magento-pdv", { body: { action: "get_abandoned_carts", hours: 48 } });
      if (error || data?.error) throw new Error(data?.error || error?.message);
      setAbandonedCarts(data?.carts || []);
    } catch (e: any) { toast.error(e.message); }
    finally { setLoading(false); }
  };

  useEffect(() => { fetchAbandoned(); }, []);

  return (
    <div className="p-3 sm:p-6 lg:p-8">
      <div className="flex items-center justify-between flex-wrap gap-3 mb-6">
        <div>
          <h1 className="text-2xl font-black flex items-center gap-2"><PackageSearch className="h-6 w-6 text-primary" /> Carrinhos Abandonados</h1>
        </div>
        <Button onClick={fetchAbandoned} disabled={loading} className="gap-2">
          <RefreshCw className={`w-4 h-4 ${loading ? 'animate-spin' : ''}`} />
          Sincronizar
        </Button>
      </div>
      <Card className="p-4 space-y-4">
        <div className="flex justify-between items-center">
          <Input placeholder="Buscar carrinho..." value={searchCart} onChange={(e) => setSearchCart(e.target.value)} className="w-64 h-8 text-xs" />
          <Badge variant="outline">{abandonedCarts.length} encontrados (48h)</Badge>
        </div>
        {loading ? (
          <div className="flex justify-center py-12"><div className="w-6 h-6 border-2 border-primary border-t-transparent rounded-full animate-spin" /></div>
        ) : abandonedCarts.length === 0 ? (
          <p className="text-sm text-muted-foreground py-6 text-center">Nenhum carrinho localizado recentemente.</p>
        ) : (
          <div className="border rounded-lg overflow-hidden">
            <table className="w-full text-sm">
              <thead className="bg-secondary/50 border-b border-border">
                <tr>
                  <th className="text-left py-2.5 px-3 text-[10px] font-mono uppercase text-muted-foreground">ID/Data</th>
                  <th className="text-left py-2.5 px-3 text-[10px] font-mono uppercase text-muted-foreground">Cliente</th>
                  <th className="text-right py-2.5 px-3 text-[10px] font-mono uppercase text-muted-foreground">Valor</th>
                  <th className="text-center py-2.5 px-3 text-[10px] font-mono uppercase text-muted-foreground">Ações</th>
                </tr>
              </thead>
              <tbody>
                {abandonedCarts.filter((cart: any) => {
                  if (!searchCart) return true;
                  const q = searchCart.toLowerCase();
                  return (cart.customer_name || "").toLowerCase().includes(q)
                    || (cart.customer_email || "").toLowerCase().includes(q)
                    || String(cart.quote_id || cart.id || "").includes(q);
                }).map((cart: any) => (
                  <tr key={cart.id || cart.quote_id} className="border-b border-border/50 hover:bg-secondary/30">
                    <td className="py-2.5 px-3">
                      <div className="font-mono text-primary font-bold">#{cart.quote_id || cart.id}</div>
                      <div className="text-[10px] text-muted-foreground">{(cart.updated_at || cart.created_at) ? new Date(cart.updated_at || cart.created_at).toLocaleString('pt-BR') : '—'}</div>
                    </td>
                    <td className="py-2.5 px-3">
                      <div className="font-semibold">{cart.customer_name || "Visitante"}</div>
                      <div className="text-[10px] text-muted-foreground">{cart.customer_email || "Sem e-mail"}</div>
                    </td>
                    <td className="py-2.5 px-3 text-right font-mono font-bold text-destructive">
                      R$ {Number(cart.total_value ?? cart.cart_total ?? 0).toLocaleString('pt-BR', { minimumFractionDigits: 2 })}
                    </td>
                    <td className="py-2.5 px-3 text-center">
                      <Button size="sm" variant="outline" className="h-7 text-[10px]" onClick={() => {
                        const phone = (cart.customer_phone || "").replace(/\D/g, "");
                        const msg = encodeURIComponent(`Olá ${cart.customer_name || ''}, vimos que você deixou itens no carrinho. Podemos ajudar?`);
                        window.open(phone ? `https://wa.me/${phone}?text=${msg}` : `https://wa.me/?text=${msg}`, '_blank');
                      }}>
                        Chamar no WhatsApp
                      </Button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>
    </div>
  );
}


// Sub-tabs validas do Catalogo & PDV, usadas pelo deep-link ?sub=
const VALID_SUBS = ["catalogo", "pdv", "abandonados", "historico", "seo"] as const;

const CatalogoPage = () => {
  const [allProducts, setAllProducts] = useState<Product[]>([]);
  const [fiscalItems, setFiscalItems] = useState<FiscalItem[]>([]);
  const [tipiItems, setTipiItems] = useState<TipiItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [searchTerm, setSearchTerm] = useState("");
  const [page, setPage] = useState(0);
  const [pageSize, setPageSize] = useState(100);
  const [brandFilter, setBrandFilter] = useState<string>("all");
  const [brands, setBrands] = useState<string[]>([]);
  const [viewMode, setViewMode] = useState<"all" | "matched" | "unmatched">("all");
  const [stats, setStats] = useState({ total: 0, inStock: 0, withSale: 0, uniqueBrands: 0, matched: 0, unmatched: 0, tipiTotal: 0, fiscalTotal: 0 });
  const [activeTab, setActiveTab] = useState<"catalogo" | "pdv" | "abandonados" | "historico" | "seo">(
    () => (sessionStorage.getItem("catalogo_tab") as any) || "catalogo"
  );
  useEffect(() => { sessionStorage.setItem("catalogo_tab", activeTab); }, [activeTab]);

  // PDV state
  // Estado do PDV persistido na sessão: recarregar/remontar a tela não apaga o carrinho nem o cliente.
  const readPdv = <T,>(k: string, d: T): T => { try { const v = sessionStorage.getItem(`pdv_${k}`); return v ? JSON.parse(v) : d; } catch { return d; } };
  const [cart, setCart] = useState<CartItem[]>(() => readPdv("cart", []));
  const [customerName, setCustomerName] = useState(() => readPdv("name", ""));
  const [customerEmail, setCustomerEmail] = useState(() => readPdv("email", ""));
  const [customerPhone, setCustomerPhone] = useState(() => readPdv("phone", ""));
  useEffect(() => {
    sessionStorage.setItem("pdv_cart", JSON.stringify(cart));
    sessionStorage.setItem("pdv_name", JSON.stringify(customerName));
    sessionStorage.setItem("pdv_email", JSON.stringify(customerEmail));
    sessionStorage.setItem("pdv_phone", JSON.stringify(customerPhone));
  }, [cart, customerName, customerEmail, customerPhone]);
  const [marginThreshold, setMarginThreshold] = useState(15);
  const [costBySku, setCostBySku] = useState<Record<string, number>>({});
  const [loadingCost, setLoadingCost] = useState<Record<string, boolean>>({});
  const [checkoutLoading, setCheckoutLoading] = useState(false);
  const [checkoutResult, setCheckoutResult] = useState<{ checkout_url?: string; total_value?: number } | null>(null);

  // Deep-link interno: /operacoes?tab=catalogo&sub=pdv abre direto o PDV Assistido
  const [searchParams, setSearchParams] = useSearchParams();

  useEffect(() => {
    const sub = searchParams.get("sub");
    if (sub && (VALID_SUBS as readonly string[]).includes(sub)) {
      setActiveTab(sub as typeof activeTab);
    }
  }, [searchParams]);

  const handleSubTabChange = (value: string) => {
    setActiveTab(value as typeof activeTab);
    const next = new URLSearchParams(searchParams);
    next.set("sub", value);
    setSearchParams(next, { replace: true });
  };

  useEffect(() => { loadAll(); }, []);

  // "Atualizar Tudo" global: recarrega catálogo/feeds quando disparado pelo header
  useEffect(() => {
    const handler = () => { void loadAll(); };
    window.addEventListener("global-data-refresh", handler);
    window.addEventListener("nexus:force-refresh-all", handler);
    window.addEventListener("nexus:system-sync-completed", handler);
    return () => {
      window.removeEventListener("global-data-refresh", handler);
      window.removeEventListener("nexus:force-refresh-all", handler);
      window.removeEventListener("nexus:system-sync-completed", handler);
    };
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const loadAll = async () => {
    setLoading(true);
    const [allFiscal, allTipi, allProds] = await Promise.all([
      loadAllBatched("fiscal_items", "sku, descricao, ncm, ipi_percent, valor_vista, valor_prazo, valor_promo_vista, valor_promo_prazo"),
      loadAllBatched("tipi_ncm", "ncm, descricao, aliquota, ex"),
      loadAllBatched("google_feed_products", "id, product_id, title, brand, price, sale_price, availability, link, image_link, product_type, gtin"),
    ]);
    setFiscalItems(allFiscal);
    setTipiItems(allTipi);
    setAllProducts(allProds as Product[]);
    if (allProds.length > 0) {
      const uniqueBrands = [...new Set(allProds.map((p: any) => p.brand).filter(Boolean))] as string[];
      setBrands(uniqueBrands.sort());
      const fiscalSkus = new Set(allFiscal.map((f: any) => f.sku.trim().toLowerCase()));
      const matchedCount = allProds.filter((p: any) => fiscalSkus.has(p.product_id.trim().toLowerCase())).length;
      setStats({
        total: allProds.length,
        inStock: allProds.filter((p: any) => p.availability === "in_stock" || p.availability === "in stock").length,
        withSale: allProds.filter((p: any) => p.sale_price && p.sale_price > 0).length,
        uniqueBrands: uniqueBrands.length,
        matched: matchedCount,
        unmatched: allProds.length - matchedCount,
        tipiTotal: allTipi.length,
        fiscalTotal: allFiscal.length
      });
    }
    setLoading(false);
  };

  const fiscalMap = useMemo(() => {
    const map = new Map<string, FiscalItem>();
    fiscalItems.forEach(f => map.set(f.sku.trim().toLowerCase(), f));
    return map;
  }, [fiscalItems]);

  const tipiMap = useMemo(() => {
    const map = new Map<string, TipiItem>();
    tipiItems.forEach(t => {
      const clean = t.ncm.replace(/\D/g, "");
      map.set(clean, t);
    });
    return map;
  }, [tipiItems]);
  const getTipi = (ncm: string) => {
    const clean = String(ncm || "").replace(/\D/g, "");
    return tipiMap.get(clean) || tipiMap.get(clean.slice(0, 6)) || tipiMap.get(clean.slice(0, 4)) || null;
  };

  const filtered = useMemo(() => allProducts.filter(p => {
    if (searchTerm) {
      const q = searchTerm.toLowerCase();
      if (!p.title.toLowerCase().includes(q) && !p.product_id.toLowerCase().includes(q) && !(p.brand || "").toLowerCase().includes(q)) return false;
    }
    if (brandFilter !== "all" && p.brand !== brandFilter) return false;
    if (viewMode === "matched" && !fiscalMap.has(p.product_id.trim().toLowerCase())) return false;
    if (viewMode === "unmatched" && fiscalMap.has(p.product_id.trim().toLowerCase())) return false;
    return true;
  }), [allProducts, searchTerm, brandFilter, viewMode, fiscalMap]);

  useEffect(() => { setPage(0); }, [searchTerm, brandFilter, viewMode, pageSize]);

  const totalPages = Math.ceil(filtered.length / pageSize);
  const paginatedProducts = filtered.slice(page * pageSize, (page + 1) * pageSize);
  
  const formatCurrency = (val: number | null) => val != null ? `R$ ${val.toLocaleString("pt-BR", { minimumFractionDigits: 2 })}` : "—";
  const parseLocalizedNumber = (value: unknown): number | null => {
    if (value === null || value === undefined || value === "") return null;
    if (typeof value === "number") return Number.isFinite(value) ? value : null;
    let str = String(value).trim();
    str = str.replace(/[¤$€£¥\sR]/gi, "");
    const lastComma = str.lastIndexOf(",");
    const lastDot = str.lastIndexOf(".");
    if (lastComma > lastDot) {
      str = str.replace(/\./g, "").replace(",", ".");
    } else {
      str = str.replace(/,/g, "");
    }
    const parsed = Number.parseFloat(str);
    return Number.isNaN(parsed) ? null : parsed;
  };
  
  const applyVistaDiscount = (prazo: number) => Math.round(prazo * 100 * 0.9) / 100;

  return (
    <div className="p-3 sm:p-6 lg:p-8">
      <AnimatedPage>
        <DashboardHeader title="Catálogo & PDV Tools" subtitle="Integrações avançadas e Auditoria SEO Magento" />

        <Tabs value={activeTab} onValueChange={handleSubTabChange} className="w-full">
          <TabsList className="grid w-full grid-cols-2 sm:grid-cols-5 h-auto">
            <TabsTrigger value="catalogo" className="py-2"><Package className="w-4 h-4 mr-1.5" /> Catálogo</TabsTrigger>
            <TabsTrigger value="pdv" className="py-2"><Send className="w-4 h-4 mr-1.5" /> PDV / Venda</TabsTrigger>
            <TabsTrigger value="abandonados" className="py-2"><PackageSearch className="w-4 h-4 mr-1.5" /> Abandonados</TabsTrigger>
            <TabsTrigger value="historico" className="py-2"><History className="w-4 h-4 mr-1.5" /> Histórico</TabsTrigger>
            <TabsTrigger value="seo" className="py-2"><Search className="w-4 h-4 mr-1.5" /> Auditoria SEO</TabsTrigger>
          </TabsList>

          <TabsContent value="catalogo" className="mt-4">
            <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-8 gap-3">
              {[
                { title: "Google Feed", value: stats.total.toLocaleString("pt-BR"), icon: <Package className="w-4 h-4" />, color: "text-primary" },
                { title: "CDItem", value: stats.fiscalTotal.toLocaleString("pt-BR"), icon: <FileText className="w-4 h-4" />, color: "text-accent" },
                { title: "TIPI (NCM)", value: stats.tipiTotal.toLocaleString("pt-BR"), icon: <BookOpen className="w-4 h-4" />, color: "text-primary" },
                { title: "Em Estoque", value: stats.inStock.toLocaleString("pt-BR"), icon: <ShoppingBag className="w-4 h-4" />, color: "text-accent" },
                { title: "Em Promoção", value: stats.withSale.toLocaleString("pt-BR"), icon: <Tag className="w-4 h-4" />, color: "text-primary" },
                { title: "Marcas", value: stats.uniqueBrands.toString(), icon: <Users className="w-4 h-4" />, color: "text-muted-foreground" },
                { title: "Cruzados", value: stats.matched.toLocaleString("pt-BR"), icon: <CheckCircle className="w-4 h-4" />, color: "text-accent" },
                { title: "Sem Cruzamento", value: stats.unmatched.toLocaleString("pt-BR"), icon: <AlertTriangle className="w-4 h-4" />, color: "text-destructive" },
              ].map((kpi, i) => (
                <AnimatedCard key={kpi.title} delay={i * 0.04} className="rounded-xl border border-border bg-card p-3">
                  <div className="flex items-center justify-between mb-1.5">
                    <span className="text-[9px] font-mono uppercase tracking-widest text-muted-foreground leading-tight">{kpi.title}</span>
                    <div className={`p-1 rounded-md bg-primary/10 ${kpi.color}`}>{kpi.icon}</div>
                  </div>
                  <div className={`text-lg font-mono font-bold ${kpi.color}`}>{kpi.value}</div>
                </AnimatedCard>
              ))}
            </div>

            <AnimatedCard delay={0.15} hover={false} className="rounded-xl border border-border bg-card p-5 mt-3">
              <div className="flex items-center justify-between mb-5 flex-wrap gap-3">
                <h3 className="text-xs font-mono uppercase tracking-widest text-muted-foreground flex items-center gap-2"><Layers className="w-4 h-4 text-primary" /> Google Feed × CDItem × TIPI NESH</h3>
              </div>
              <div className="flex items-center gap-3 mb-4 flex-wrap">
                <div className="relative flex-1 min-w-[200px]"><Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-muted-foreground" /><input type="text" placeholder="Buscar produto, SKU ou marca..." value={searchTerm} onChange={(e) => setSearchTerm(e.target.value)} className="w-full pl-10 pr-4 py-2.5 bg-secondary border border-border rounded-lg text-sm text-foreground placeholder:text-muted-foreground focus:outline-none focus:ring-2 focus:ring-primary/50" /></div>
                <select value={brandFilter} onChange={(e) => setBrandFilter(e.target.value)} className="px-3 py-2.5 bg-secondary border border-border rounded-lg text-xs font-mono text-foreground">
                  <option value="all">Todas as marcas</option>
                  {brands.slice(0, 50).map(b => <option key={b} value={b}>{b}</option>)}
                </select>
                <div className="flex rounded-lg border border-border overflow-hidden">
                  {([["all", "Todos"], ["matched", "Com IPI"], ["unmatched", "Sem IPI"]] as const).map(([key, label]) => (
                    <button key={key} onClick={() => setViewMode(key)} className={`px-3 py-2 text-xs font-mono transition-colors ${viewMode === key ? "bg-primary text-primary-foreground" : "bg-secondary text-foreground hover:bg-secondary/80"}`}>{label}</button>
                  ))}
                </div>
                <select value={pageSize} onChange={(e) => setPageSize(Number(e.target.value))} className="px-3 py-2.5 bg-secondary border border-border rounded-lg text-xs font-mono text-foreground">
                  {PAGE_OPTIONS.map(n => <option key={n} value={n}>{n} por página</option>)}
                </select>
              </div>

              {loading ? (
                <div className="flex items-center justify-center py-16">
                  <div className="w-6 h-6 border-2 border-primary border-t-transparent rounded-full animate-spin" />
                </div>
              ) : (
                <>
                  <div className="overflow-x-auto">
                    <table className="w-full text-sm">
                      <thead>
                        <tr className="border-b border-border">
                          <th className="text-left py-2.5 px-2 text-[10px] font-mono uppercase text-muted-foreground">Img</th>
                          <th className="text-left py-2.5 px-2 text-[10px] font-mono uppercase text-muted-foreground">SKU</th>
                          <th className="text-left py-2.5 px-2 text-[10px] font-mono uppercase text-muted-foreground">Produto</th>
                          <th className="text-left py-2.5 px-2 text-[10px] font-mono uppercase text-muted-foreground">Marca</th>
                          <th className="text-right py-2.5 px-2 text-[10px] font-mono uppercase text-muted-foreground">Preço Prazo</th>
                          <th className="text-right py-2.5 px-2 text-[10px] font-mono uppercase text-muted-foreground">Preço À Vista</th>
                          <th className="text-center py-2.5 px-2 text-[10px] font-mono uppercase text-muted-foreground">Estoque</th>
                          <th className="text-left py-2.5 px-2 text-[10px] font-mono uppercase text-muted-foreground">NCM</th>
                          <th className="text-right py-2.5 px-2 text-[10px] font-mono uppercase text-muted-foreground">IPI CDItem</th>
                          <th className="text-right py-2.5 px-2 text-[10px] font-mono uppercase text-muted-foreground">IPI TIPI</th>
                          <th className="text-right py-2.5 px-2 text-[10px] font-mono uppercase text-muted-foreground">Vista s/ IPI</th>
                          <th className="text-right py-2.5 px-2 text-[10px] font-mono uppercase text-muted-foreground">Prazo s/ IPI</th>
                          <th className="text-center py-2.5 px-2 text-[10px] font-mono uppercase text-muted-foreground">Link</th>
                        </tr>
                      </thead>
                      <tbody>
                        {paginatedProducts.map(product => {
                          const fiscal = fiscalMap.get(product.product_id.trim().toLowerCase());
                          const tipi = fiscal?.ncm ? getTipi(fiscal.ncm) : null;
                          const inStock = product.availability === "in_stock" || product.availability === "in stock";
                          const promoPrazo = parseLocalizedNumber(product.price) ?? parseLocalizedNumber(fiscal?.valor_promo_prazo) ?? parseLocalizedNumber(fiscal?.valor_prazo);
                          const promoVista = parseLocalizedNumber(product.sale_price) ?? parseLocalizedNumber(fiscal?.valor_promo_vista) ?? (promoPrazo != null ? applyVistaDiscount(promoPrazo) : null);

                          const calculateWithoutIpi = (val: number | null, ipi: number | null) => {
                            if (val == null) return "—";
                            if (!ipi || ipi <= 0) return formatCurrency(val);
                            return formatCurrency(Math.round(val / (1 + ipi / 100) * 100) / 100);
                          };

                          return (
                            <tr key={product.id} className="border-b border-border/50 hover:bg-secondary/30 transition-colors">
                              <td className="py-2 px-2">
                                {product.image_link ? (
                                  <img src={product.image_link} alt="" className="w-10 h-10 rounded-md object-cover bg-secondary" loading="lazy" />
                                ) : (
                                  <div className="w-10 h-10 rounded-md bg-secondary flex items-center justify-center">
                                    <Image className="w-4 h-4 text-muted-foreground" />
                                  </div>
                                )}
                              </td>
                              <td className="py-2 px-2 text-xs font-mono text-primary">{product.product_id}</td>
                              <td className="py-2 px-2 text-xs text-foreground max-w-[180px] truncate">{product.title}</td>
                              <td className="py-2 px-2 text-xs text-muted-foreground">{product.brand || "—"}</td>
                              <td className="py-2 px-2 text-xs font-mono text-destructive text-right">{formatCurrency(promoPrazo)}</td>
                              <td className="py-2 px-2 text-xs font-mono text-accent text-right font-bold">{formatCurrency(promoVista)}</td>
                              <td className="py-2 px-2 text-center">
                                <span className={`px-2 py-0.5 rounded-full text-[10px] font-mono ${inStock ? "bg-accent/10 text-accent" : "bg-destructive/10 text-destructive"}`}>
                                  {inStock ? "SIM" : "NÃO"}
                                </span>
                              </td>
                              {fiscal ? (
                                <>
                                  <td className="py-2 px-2 text-xs font-mono text-foreground">{fiscal.ncm || "—"}</td>
                                  <td className="py-2 px-2 text-xs font-mono text-primary text-right font-bold">
                                    {fiscal.ipi_percent != null ? `${fiscal.ipi_percent}%` : "—"}
                                  </td>
                                  <td className="py-2 px-2 text-xs font-mono text-right">
                                    {tipi ? (
                                      <span className="text-accent font-bold" title={tipi.descricao}>{tipi.aliquota || "—"}</span>
                                    ) : (
                                      <span className="text-muted-foreground">—</span>
                                    )}
                                  </td>
                                  <td className="py-2 px-2 text-xs font-mono text-accent text-right font-bold">
                                    {calculateWithoutIpi(promoVista, fiscal.ipi_percent)}
                                  </td>
                                  <td className="py-2 px-2 text-xs font-mono text-foreground text-right">
                                    {calculateWithoutIpi(promoPrazo, fiscal.ipi_percent)}
                                  </td>
                                </>
                              ) : (
                                <td className="py-2 px-2 text-xs text-muted-foreground text-center" colSpan={5}>
                                  <span className="flex items-center gap-1 justify-center text-destructive/70">
                                    <AlertTriangle className="w-3 h-3" /> Sem dados fiscais
                                  </span>
                                </td>
                              )}
                              <td className="py-2 px-2 text-center">
                                {product.link && (
                                  <a href={product.link} target="_blank" rel="noopener noreferrer" className="text-primary hover:text-primary/80">
                                    <ExternalLink className="w-3.5 h-3.5 inline" />
                                  </a>
                                )}
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                  {totalPages > 1 && (
                    <div className="flex items-center justify-between mt-4 pt-4 border-t border-border">
                      <span className="text-[10px] font-mono text-muted-foreground">
                        Página {page + 1} de {totalPages} — {filtered.length.toLocaleString("pt-BR")} produtos
                      </span>
                      <div className="flex gap-1">
                        <button 
                          onClick={() => setPage(Math.max(0, page - 1))} 
                          disabled={page === 0} 
                          className="px-3 py-1.5 rounded-lg bg-secondary text-xs font-mono text-foreground disabled:opacity-30 border border-border"
                        >
                          ← Anterior
                        </button>
                        <button 
                          onClick={() => setPage(Math.min(totalPages - 1, page + 1))} 
                          disabled={page >= totalPages - 1} 
                          className="px-3 py-1.5 rounded-lg bg-secondary text-xs font-mono text-foreground disabled:opacity-30 border border-border"
                        >
                          Próxima →
                        </button>
                      </div>
                    </div>
                  )}
                </>
              )}
            </AnimatedCard>
          </TabsContent>

          <TabsContent value="pdv" className="mt-4">
            <PDVTab
              products={filtered}
              fiscalMap={fiscalMap}
              cart={cart}
              setCart={setCart}
              customerName={customerName}
              setCustomerName={setCustomerName}
              customerEmail={customerEmail}
              setCustomerEmail={setCustomerEmail}
              customerPhone={customerPhone}
              setCustomerPhone={setCustomerPhone}
              marginThreshold={marginThreshold}
              setMarginThreshold={setMarginThreshold}
              costBySku={costBySku}
              setCostBySku={setCostBySku}
              loadingCost={loadingCost}
              setLoadingCost={setLoadingCost}
              checkoutLoading={checkoutLoading}
              setCheckoutLoading={setCheckoutLoading}
              checkoutResult={checkoutResult}
              setCheckoutResult={setCheckoutResult}
              formatCurrency={formatCurrency}
              parseLocalizedNumber={parseLocalizedNumber}
              applyVistaDiscount={applyVistaDiscount}
              toast={(opts: any) => {
                if (typeof opts === "string") return toast(opts);
                const text = opts?.title || "";
                const extra = { description: opts?.description };
                return opts?.variant === "destructive" ? toast.error(text, extra) : toast(text, extra);
              }}
            />
          </TabsContent>
          <TabsContent value="abandonados" className="mt-4">
            <AbandonadosTabContent />
          </TabsContent>
          <TabsContent value="historico" className="mt-4">
            <HistoricoTab supabase={supabase} toast={(opts: any) => (opts?.variant === "destructive" ? toast.error(opts?.title || "", { description: opts?.description }) : toast(opts?.title || "", { description: opts?.description }))} />
          </TabsContent>
          <TabsContent value="seo" className="mt-4">
            <MagentoSeoAuditor />
          </TabsContent>
        </Tabs>
      </AnimatedPage>
    </div>
  );
};

export default CatalogoPage;
