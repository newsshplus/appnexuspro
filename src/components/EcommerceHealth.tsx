import { useState, useMemo } from "react";
import { edgeErrorMessage } from "@/lib/edgeError";
import { supabase } from "@/integrations/supabase/client";
import { useSync } from "@/contexts/SyncContext";
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from "@/components/ui/card";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { toast } from "@/hooks/use-toast";
import {
  ShoppingBag, AlertTriangle, PackageX, XCircle, RefreshCw, Loader2,
  Search, ExternalLink, ArrowUpDown, ArrowUp, ArrowDown, Download, Tag, TagsIcon, Filter, X,
  Lock, Ban, Globe, Brain, BarChart3, TrendingUp, History, Info
} from "lucide-react";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription } from "@/components/ui/dialog";
import { Badge } from "@/components/ui/badge";
import {
  LineChart, Line, XAxis, YAxis, CartesianGrid, Tooltip as RechartsTooltip, ResponsiveContainer, BarChart, Bar, Legend
} from 'recharts';


interface Product {
  sku: string;
  name: string;
  price: number;
  price_a_vista: number;
  special_price: number | null;
  special_from_date: string | null;
  special_to_date: string | null;
  special_active: boolean;
  has_promotion: boolean;
  effective_price: number;
  stock: number;
  is_in_stock: boolean;
  is_disabled: boolean;
  type: string;
  visibility: number;
  created_at: string;
  updated_at: string;
  url: string | null;
  status: number;
  zero_price: boolean;
  no_stock: boolean;
  problematic: boolean;
  blocked_stock: boolean;
  forecast?: {
    demand: number;
    outOfStockDate: string;
    suggestion: number;
    accuracy: number;
  };
  report?: {
    views: number;
    orders: number;
    revenue: number;
  };
}


interface Summary {
  total: number;
  zero_price: number;
  no_stock: number;
  problematic: number;
  with_promo: number;
  without_promo: number;
  blocked_stock: number;
  fetched_at: string;
}

const fmt = (v: number) => v.toLocaleString("pt-BR", { style: "currency", currency: "BRL" });

const EcommerceHealth = ({ initialMonth, initialYear }: { initialMonth?: number; initialYear?: number }) => {
  const { startSync, updateProgress, endSync } = useSync();
  const [loading, setLoading] = useState(false);
  const [products, setProducts] = useState<Product[]>([]);
  const [summary, setSummary] = useState<Summary | null>(null);
  const [search, setSearch] = useState("");
  const [sortField, setSortField] = useState<keyof Product>("name");
  const [sortDir, setSortDir] = useState<"asc" | "desc">("asc");
  const [showFilters, setShowFilters] = useState(false);
  const [minPrice, setMinPrice] = useState("");
  const [maxPrice, setMaxPrice] = useState("");
  const [dateFrom, setDateFrom] = useState("");
  const [dateTo, setDateTo] = useState("");
  const [statusFilter, setStatusFilter] = useState<string>("all");
  const [priceThreshold, setPriceThreshold] = useState("0.01");
  const [linkStatus, setLinkStatus] = useState<Record<string, { status: number; ok: boolean }>>({});
  const [checkingLinks, setCheckingLinks] = useState(false);
  const [linkProgress, setLinkProgress] = useState({ done: 0, total: 0 });
  const [selectedProduct, setSelectedProduct] = useState<Product | null>(null);
  const [isAnalysisOpen, setIsAnalysisOpen] = useState(false);


  const thresholdValue = useMemo(() => {
    const v = parseFloat(priceThreshold);
    return isNaN(v) || v < 0 ? 0.01 : v;
  }, [priceThreshold]);

  // Re-classify products based on custom threshold
  const classifiedProducts = useMemo(() => {
    return products.map(p => ({
      ...p,
      zero_price: p.effective_price <= thresholdValue,
      no_stock: p.stock <= 0.001,
      problematic: (p.stock > 0 && p.is_disabled) || (p.effective_price <= 0.09 && p.is_in_stock && !p.is_disabled),
      blocked_stock: p.stock > 0 && (p.is_disabled || !p.is_in_stock),
    }));
  }, [products, thresholdValue]);

  // Only active (non-disabled) products for main KPIs; blocked_stock counts all
  const activeClassified = useMemo(() => classifiedProducts.filter(p => !p.is_disabled), [classifiedProducts]);

  const classifiedSummary = useMemo(() => {
    if (!summary) return null;
    return {
      ...summary,
      total: activeClassified.length,
      zero_price: activeClassified.filter(p => p.zero_price).length,
      no_stock: activeClassified.filter(p => p.no_stock).length,
      problematic: classifiedProducts.filter(p => p.problematic).length,
      with_promo: activeClassified.filter(p => p.has_promotion).length,
      without_promo: activeClassified.filter(p => !p.has_promotion).length,
      blocked_stock: classifiedProducts.filter(p => p.blocked_stock).length,
      broken_links: Object.values(linkStatus).filter(v => !v.ok).length,
    };
  }, [summary, classifiedProducts, activeClassified]);

  const fetchProducts = async () => {
    setLoading(true);
    startSync("Analisando catálogo Magento");
    toast({ title: "Analisando catálogo…", description: "Buscando produtos do Magento. Pode levar até 1 min." });
    try {
      const { data: { session } } = await supabase.auth.getSession();

      const fetchPage = async (page: number) => {
        const resp = await supabase.functions.invoke("magento-products", {
          body: {
            page,
            pageSize: 1000,
            month: filterMonth + 1,
            year: filterYear
          },
          headers: { Authorization: `Bearer ${session?.access_token}` },
        });

        if (resp.error) throw new Error(await edgeErrorMessage(resp.error));
        if (resp.data?.error) throw new Error(resp.data.error);
        return resp.data;
      };

      const startDateStr = `${filterYear}-${String(filterMonth + 1).padStart(2, '0')}-01`;
      const lastDay = new Date(filterYear, filterMonth + 1, 0).getDate();
      const endDateStr = `${filterYear}-${String(filterMonth + 1).padStart(2, '0')}-${String(lastDay).padStart(2, '0')}`;

      const [firstPage, forecastsRes, reportsRes] = await Promise.all([
        fetchPage(1),
        supabase.from("ecommerce_ai_forecasts").select("*"),
        supabase.from("magento_product_reports").select("*").gte("report_date", startDateStr).lte("report_date", endDateStr).order("report_date", { ascending: false })
      ]);


      const totalPages = Number(firstPage?.total_pages ?? 1);
      const aggregatedProducts: Product[] = [...(firstPage?.products || [])];
      updateProgress(Math.round((1 / Math.max(totalPages, 1)) * 90));

      for (let page = 2; page <= totalPages; page += 2) {
        const pageBatch = [page, page + 1].filter((value) => value <= totalPages);
        const pageResponses = await Promise.all(pageBatch.map(fetchPage));
        pageResponses.forEach((pageData) => {
          aggregatedProducts.push(...(pageData?.products || []));
        });
        updateProgress(Math.min(90, Math.round(((page + 1) / Math.max(totalPages, 1)) * 90)));
      }

      const forecastsMap = new Map();
      forecastsRes.data?.forEach(f => {
        forecastsMap.set(f.sku, {
          demand: Number(f.predicted_demand_next_30d),
          outOfStockDate: f.estimated_out_of_stock_date,
          suggestion: Number(f.replenishment_suggestion),
          accuracy: Number(f.accuracy_metric)
        });
      });

      const reportsMap = new Map();
      reportsRes.data?.forEach(r => {
        if (!reportsMap.has(r.sku)) {
          reportsMap.set(r.sku, {
            views: Number(r.views_count),
            orders: Number(r.sold_count),
            revenue: Number(r.revenue)
          });
        }
      });

      const productsWithExtras = aggregatedProducts.map(p => ({
        ...p,
        forecast: forecastsMap.get(p.sku),
        report: reportsMap.get(p.sku)
      }));

      setProducts(productsWithExtras);

      setSummary({
        total: aggregatedProducts.length,
        zero_price: 0,
        no_stock: 0,
        problematic: 0,
        with_promo: 0,
        without_promo: 0,
        blocked_stock: 0,
        fetched_at: new Date().toISOString(),
      });
      updateProgress(100);
      toast({ title: "Dados carregados", description: `${aggregatedProducts.length} produtos analisados.` });
    } catch (err: any) {
      console.error("[analisar-catalogo]", err);
      toast({ title: "Erro ao analisar catálogo", description: err?.message || "Falha desconhecida", variant: "destructive" });
    } finally {
      setLoading(false);
      endSync();
    }
  };

  const handleUpdate = async () => {
    await fetchProducts();
  };

  const checkLinks = async (list: Product[]) => {
    const urls = list.map(p => p.url).filter((u): u is string => !!u);
    if (urls.length === 0) {
      toast({ title: "Nenhum link", description: "Não há URLs para verificar.", variant: "destructive" });
      return;
    }
    setCheckingLinks(true);
    setLinkProgress({ done: 0, total: urls.length });
    try {
      const { data: { session } } = await supabase.auth.getSession();
      const batchSize = 30;
      const newStatus: Record<string, { status: number; ok: boolean }> = { ...linkStatus };

      for (let i = 0; i < urls.length; i += batchSize) {
        const batch = urls.slice(i, i + batchSize);
        const resp = await supabase.functions.invoke("check-product-links", {
          body: { urls: batch },
          headers: { Authorization: `Bearer ${session?.access_token}` },
        });
        if (resp.error) throw new Error(await edgeErrorMessage(resp.error));
        const results = resp.data?.results || [];
        results.forEach((r: { url: string; status: number; ok: boolean }) => {
          newStatus[r.url] = { status: r.status, ok: r.ok };
        });
        setLinkStatus({ ...newStatus });
        setLinkProgress({ done: Math.min(i + batchSize, urls.length), total: urls.length });
      }

      const broken = Object.values(newStatus).filter(v => !v.ok).length;
      toast({
        title: "Verificação concluída",
        description: `${urls.length} links checados. ${broken} com problema (404/erro).`,
      });
    } catch (err: any) {
      toast({ title: "Erro", description: err.message, variant: "destructive" });
    } finally {
      setCheckingLinks(false);
    }
  };

  const toggleSort = (field: keyof Product) => {
    if (sortField === field) setSortDir(d => d === "asc" ? "desc" : "asc");
    else { setSortField(field); setSortDir("asc"); }
  };

  const clearFilters = () => {
    setSearch(""); setMinPrice(""); setMaxPrice(""); setDateFrom(""); setDateTo(""); setStatusFilter("all");
    setFilterYear(new Date().getFullYear());
    setFilterMonth(new Date().getMonth());
  };

  const [filterYear, setFilterYear] = useState(initialYear || new Date().getFullYear());
  const [filterMonth, setFilterMonth] = useState(initialMonth || new Date().getMonth());

  const hasActiveFilters = search || minPrice || maxPrice || dateFrom || dateTo || statusFilter !== "all";

  const filterAndSort = (list: Product[]) => {
    let filtered = list;

    if (search) {
      const s = search.toLowerCase();
      filtered = filtered.filter(p => p.sku.toLowerCase().includes(s) || p.name.toLowerCase().includes(s));
    }

    if (minPrice) {
      const min = parseFloat(minPrice);
      if (!isNaN(min)) filtered = filtered.filter(p => p.effective_price >= min);
    }
    if (maxPrice) {
      const max = parseFloat(maxPrice);
      if (!isNaN(max)) filtered = filtered.filter(p => p.effective_price <= max);
    }

    if (dateFrom) {
      filtered = filtered.filter(p => p.updated_at >= dateFrom);
    }
    if (dateTo) {
      filtered = filtered.filter(p => p.updated_at <= dateTo);
    }

    if (statusFilter === "zero_price") filtered = filtered.filter(p => p.zero_price);
    else if (statusFilter === "no_stock") filtered = filtered.filter(p => p.no_stock);
    else if (statusFilter === "problematic") filtered = filtered.filter(p => p.problematic);
    else if (statusFilter === "ok") filtered = filtered.filter(p => !p.zero_price && !p.no_stock && !p.problematic);

    return [...filtered].sort((a, b) => {
      const va = a[sortField];
      const vb = b[sortField];
      if (va == null && vb == null) return 0;
      if (va == null) return sortDir === "asc" ? 1 : -1;
      if (vb == null) return sortDir === "asc" ? -1 : 1;
      if (typeof va === "string" && typeof vb === "string") return sortDir === "asc" ? va.localeCompare(vb) : vb.localeCompare(va);
      if (typeof va === "number" && typeof vb === "number") return sortDir === "asc" ? va - vb : vb - va;
      if (typeof va === "boolean" && typeof vb === "boolean") return sortDir === "asc" ? (va === vb ? 0 : va ? 1 : -1) : (va === vb ? 0 : va ? -1 : 1);
      return 0;
    });
  };

  // Tabs use the same dataset as the KPI cards: only ACTIVE (non-disabled) products,
  // except "Problemáticos" and "Estoque Bloqueado" which are intentionally over all products.
  const allFiltered = useMemo(() => filterAndSort(activeClassified), [activeClassified, search, sortField, sortDir, minPrice, maxPrice, dateFrom, dateTo, statusFilter]);
  const zeroPriceProducts = useMemo(() => filterAndSort(activeClassified.filter(p => p.zero_price)), [activeClassified, search, sortField, sortDir, minPrice, maxPrice, dateFrom, dateTo, statusFilter]);
  const noStockProducts = useMemo(() => filterAndSort(activeClassified.filter(p => p.no_stock)), [activeClassified, search, sortField, sortDir, minPrice, maxPrice, dateFrom, dateTo, statusFilter]);
  const problematicProducts = useMemo(() => filterAndSort(classifiedProducts.filter(p => p.problematic)), [classifiedProducts, search, sortField, sortDir, minPrice, maxPrice, dateFrom, dateTo, statusFilter]);
  const withPromoProducts = useMemo(() => filterAndSort(activeClassified.filter(p => p.has_promotion)), [activeClassified, search, sortField, sortDir, minPrice, maxPrice, dateFrom, dateTo, statusFilter]);
  const withoutPromoProducts = useMemo(() => filterAndSort(activeClassified.filter(p => !p.has_promotion)), [activeClassified, search, sortField, sortDir, minPrice, maxPrice, dateFrom, dateTo, statusFilter]);
  const blockedStockProducts = useMemo(() => filterAndSort(classifiedProducts.filter(p => p.blocked_stock)), [classifiedProducts, search, sortField, sortDir, minPrice, maxPrice, dateFrom, dateTo, statusFilter]);
  const brokenLinksProducts = useMemo(() => filterAndSort(classifiedProducts.filter(p => p.url && linkStatus[p.url] && !linkStatus[p.url].ok)), [classifiedProducts, linkStatus, search, sortField, sortDir, minPrice, maxPrice, dateFrom, dateTo, statusFilter]);
  const stockIntelligentProducts = useMemo(() => filterAndSort(activeClassified.filter(p => p.forecast && (p.forecast.demand > 0 || p.stock < p.forecast.suggestion))), [activeClassified, search, sortField, sortDir, minPrice, maxPrice, dateFrom, dateTo, statusFilter]);


  const exportCsv = (data: Product[], filename: string, includePromo = false) => {
    // Wrap SKU as ="00433" so Excel preserves leading zeros
    const skuCell = (sku: string) => `="${sku}"`;
    const headers = includePromo
      ? ["SKU", "Nome", "Preço a Prazo", "Preço à Vista", "Preço Promocional", "Promoção Início", "Promoção Fim", "Estoque", "Link"]
      : ["SKU", "Nome", "Preço", "Preço Especial", "Preço Efetivo", "Estoque", "Atualização", "Link"];
    const rows = data.map(p => includePromo
      ? [skuCell(p.sku), `"${p.name}"`, p.price, p.price_a_vista, p.special_price ?? "", p.special_from_date ?? "", p.special_to_date ?? "", p.stock, p.url ?? ""]
      : [skuCell(p.sku), `"${p.name}"`, p.price, p.special_price ?? "", p.effective_price, p.stock, p.updated_at, p.url ?? ""]
    );
    const csv = [headers.join(";"), ...rows.map(r => r.join(";"))].join("\n");
    const blob = new Blob(["\uFEFF" + csv], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url; a.download = `${filename}.csv`; a.click();
    URL.revokeObjectURL(url);
  };

  const SortIcon = ({ field }: { field: keyof Product }) => {
    if (sortField !== field) return <ArrowUpDown className="w-3 h-3 text-muted-foreground/40" />;
    return sortDir === "asc"
      ? <ArrowUp className="w-3 h-3 text-primary" />
      : <ArrowDown className="w-3 h-3 text-primary" />;
  };

  const SortHeader = ({ field, label }: { field: keyof Product; label: string }) => (
    <TableHead className="cursor-pointer select-none hover:bg-muted/50 transition-colors" onClick={() => toggleSort(field)}>
      <div className="flex items-center gap-1">
        {label}
        <SortIcon field={field} />
      </div>
    </TableHead>
  );

  const LinkCell = ({ url }: { url: string | null }) => {
    if (!url) return <span className="text-muted-foreground text-xs">—</span>;
    const st = linkStatus[url];
    let dot: JSX.Element;
    let label: string;
    if (!st) {
      dot = <span className="w-2 h-2 rounded-full bg-muted-foreground/30" />;
      label = "Não verificado";
    } else if (st.ok) {
      dot = <span className="w-2 h-2 rounded-full bg-emerald-500" />;
      label = `Ativo (${st.status})`;
    } else if (st.status === 404) {
      dot = <span className="w-2 h-2 rounded-full bg-destructive" />;
      label = "404 — Não encontrado";
    } else if (st.status === 0) {
      dot = <span className="w-2 h-2 rounded-full bg-destructive" />;
      label = "Erro de conexão";
    } else {
      dot = <span className="w-2 h-2 rounded-full bg-yellow-500" />;
      label = `HTTP ${st.status}`;
    }
    return (
      <div className="flex items-center gap-1.5" title={label}>
        {dot}
        <a href={url} target="_blank" rel="noopener noreferrer" className="text-primary hover:text-primary/80">
          <ExternalLink className="w-3.5 h-3.5" />
        </a>
        {st && (
          <span className={`text-[10px] font-mono ${st.ok ? "text-emerald-500" : "text-destructive"}`}>
            {st.status === 0 ? "ERR" : st.status}
          </span>
        )}
      </div>
    );
  };

  const ProductTable = ({ data }: { data: Product[] }) => (
    <div className="rounded-lg border border-border overflow-auto max-h-[60vh]">
      <Table>
        <TableHeader className="sticky top-0 z-10">
          <TableRow className="bg-muted/30">
            <SortHeader field="sku" label="SKU" />
            <SortHeader field="name" label="Nome" />
            <SortHeader field="effective_price" label="Preço Efetivo" />
            <TableHead className="text-[10px] font-mono text-center">Demanda (30d)</TableHead>
            <TableHead className="text-[10px] font-mono text-center">Fim Estoque</TableHead>
            <TableHead className="text-[10px] font-mono text-center">Sugestão</TableHead>
            <SortHeader field="stock" label="Estoque" />
            <SortHeader field="updated_at" label="Atualização" />
            <TableHead>Análise</TableHead>
            <TableHead>Link</TableHead>



          </TableRow>
        </TableHeader>
        <TableBody>
          {data.length === 0 ? (
            <TableRow>
              <TableCell colSpan={9} className="text-center text-muted-foreground py-8">
                {products.length === 0 ? "Clique em \"Analisar Catálogo\" para buscar os dados" : "Nenhum produto encontrado"}
              </TableCell>
            </TableRow>
          ) : data.map(p => (
            <TableRow key={p.sku} className={p.problematic ? "bg-destructive/5" : p.zero_price ? "bg-destructive/5" : p.no_stock ? "bg-yellow-500/5" : ""}>
              <TableCell className="font-mono text-xs">{p.sku}</TableCell>
              <TableCell className="text-xs max-w-[150px] truncate" title={p.name}>{p.name}</TableCell>
              <TableCell className={`font-mono text-xs font-bold ${p.zero_price ? "text-destructive" : ""}`}>{fmt(p.effective_price)}</TableCell>
              <TableCell className="text-center">
                {p.forecast ? (
                  <span className="text-xs font-bold text-primary">{p.forecast.demand} un</span>
                ) : <span className="text-[10px] text-muted-foreground">—</span>}
              </TableCell>
              <TableCell className="text-center">
                {p.forecast ? (
                  <span className={`px-2 py-0.5 rounded-full text-[9px] font-bold ${
                    new Date(p.forecast.outOfStockDate) < new Date(Date.now() + 7 * 86400000) 
                    ? "bg-rose-500/10 text-rose-500" 
                    : "bg-emerald-500/10 text-emerald-500"
                  }`}>
                    {new Date(p.forecast.outOfStockDate).toLocaleDateString()}
                  </span>
                ) : <span className="text-[10px] text-muted-foreground">—</span>}
              </TableCell>
              <TableCell className="text-center">
                {p.forecast?.suggestion && p.forecast.suggestion > 0 ? (
                  <span className="text-orange-500 font-bold text-[10px]">Solicitar {p.forecast.suggestion}</span>
                ) : <span className="text-[10px] text-muted-foreground">Ok</span>}
              </TableCell>
              <TableCell className={`font-mono text-xs ${p.no_stock ? "text-yellow-500 font-bold" : ""}`}>{p.stock}</TableCell>
              <TableCell className="font-mono text-[10px] text-muted-foreground">{p.updated_at}</TableCell>
              <TableCell>
                <Button variant="ghost" size="sm" onClick={() => { setSelectedProduct(p); setIsAnalysisOpen(true); }} className="h-7 w-7 p-0 hover:text-primary">
                  <Brain className="w-4 h-4" />
                </Button>
              </TableCell>
              <TableCell><LinkCell url={p.url} /></TableCell>

            </TableRow>
          ))}
        </TableBody>
      </Table>
    </div>
  );

  const PromoTable = ({ data }: { data: Product[] }) => (
    <div className="rounded-lg border border-border overflow-auto max-h-[60vh]">
      <Table>
        <TableHeader className="sticky top-0 z-10">
          <TableRow className="bg-muted/30">
            <SortHeader field="sku" label="SKU" />
            <SortHeader field="name" label="Nome" />
            <SortHeader field="price" label="Preço a Prazo" />
            <SortHeader field="price_a_vista" label="Preço à Vista" />
            <SortHeader field="special_price" label="Preço Promocional" />
            <SortHeader field="special_from_date" label="Início Promo" />
            <SortHeader field="special_to_date" label="Fim Promo" />
            <SortHeader field="stock" label="Estoque" />
            <TableHead>Análise</TableHead>
            <TableHead>Link</TableHead>

          </TableRow>
        </TableHeader>
        <TableBody>
          {data.length === 0 ? (
            <TableRow>
              <TableCell colSpan={9} className="text-center text-muted-foreground py-8">
                {products.length === 0 ? "Clique em \"Analisar Catálogo\" para buscar os dados" : "Nenhum produto encontrado"}
              </TableCell>
            </TableRow>
          ) : data.map(p => (
            <TableRow key={p.sku} className={p.has_promotion && p.special_active ? "bg-accent/5" : ""}>
              <TableCell className="font-mono text-xs">{p.sku}</TableCell>
              <TableCell className="text-xs max-w-[200px] truncate" title={p.name}>{p.name}</TableCell>
              <TableCell className="font-mono text-xs">{fmt(p.price)}</TableCell>
              <TableCell className="font-mono text-xs text-muted-foreground">{fmt(p.price_a_vista)}</TableCell>
              <TableCell className="font-mono text-xs">
                {p.special_price ? (
                  <span className={p.special_active ? "text-accent font-bold" : "text-muted-foreground line-through"}>
                    {fmt(p.special_price)}
                  </span>
                ) : "—"}
              </TableCell>
              <TableCell className="font-mono text-xs text-muted-foreground">{p.special_from_date || "—"}</TableCell>
              <TableCell className="font-mono text-xs text-muted-foreground">{p.special_to_date || "—"}</TableCell>
              <TableCell className={`font-mono text-xs ${p.no_stock ? "text-yellow-500 font-bold" : ""}`}>{p.stock}</TableCell>
              <TableCell>
                <Button variant="ghost" size="sm" onClick={() => { setSelectedProduct(p); setIsAnalysisOpen(true); }} className="h-7 w-7 p-0 hover:text-primary">
                  <Brain className="w-4 h-4" />
                </Button>
              </TableCell>
              <TableCell><LinkCell url={p.url} /></TableCell>

            </TableRow>
          ))}
        </TableBody>
      </Table>
    </div>
  );

  const s = classifiedSummary;
  const activeWithStock = useMemo(() => activeClassified.filter(p => p.stock > 0.001).length, [activeClassified]);
  const disabledCount = useMemo(() => classifiedProducts.filter(p => p.is_disabled).length, [classifiedProducts]);

  const cards = [
    { label: "Total Produtos", value: s?.total ?? "—", icon: ShoppingBag, color: "text-primary", bg: "bg-primary/10 border-primary/20" },
    { label: "Ativos c/ Estoque", value: summary ? activeWithStock : "—", icon: ShoppingBag, color: "text-emerald-600", bg: "bg-emerald-500/10 border-emerald-500/20" },
    { label: "Desativados", value: summary ? disabledCount : "—", icon: Ban, color: "text-muted-foreground", bg: "bg-secondary border-border" },
    { label: "Com Promoção", value: s?.with_promo ?? "—", icon: Tag, color: "text-accent", bg: "bg-accent/10 border-accent/20" },
    { label: "Sem Promoção", value: s?.without_promo ?? "—", icon: TagsIcon, color: "text-muted-foreground", bg: "bg-secondary border-border" },
    { label: `Preço ≤ ${thresholdValue}`, value: s?.zero_price ?? "—", icon: XCircle, color: "text-destructive", bg: "bg-destructive/10 border-destructive/20" },
    { label: "Sem Estoque", value: s?.no_stock ?? "—", icon: PackageX, color: "text-yellow-500", bg: "bg-yellow-500/10 border-yellow-500/20" },
    { label: "Problemáticos", value: s?.problematic ?? "—", icon: AlertTriangle, color: "text-destructive", bg: "bg-destructive/10 border-destructive/20" },
    { label: "Estoque Bloqueado", value: s?.blocked_stock ?? "—", icon: Lock, color: "text-orange-500", bg: "bg-orange-500/10 border-orange-500/20" },
    { label: "Links Quebrados", value: s?.broken_links ?? "—", icon: XCircle, color: "text-rose-600", bg: "bg-rose-500/10 border-rose-500/20" },
  ];

  const AnalysisDialog = () => {
    if (!selectedProduct) return null;
    const p = selectedProduct;
    
    return (
      <Dialog open={isAnalysisOpen} onOpenChange={setIsAnalysisOpen}>
        <DialogContent className="max-w-4xl max-h-[90vh] overflow-y-auto">
          <DialogHeader>
            <div className="flex items-center gap-3">
              <div className="w-12 h-12 rounded-xl bg-primary/10 flex items-center justify-center">
                <Brain className="w-6 h-6 text-primary" />
              </div>
              <div>
                <DialogTitle className="text-xl font-bold font-mono">{p.sku}</DialogTitle>
                <DialogDescription className="text-sm font-medium">{p.name}</DialogDescription>
              </div>
            </div>
          </DialogHeader>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-4 mt-6">
            <Card className="bg-secondary/20 border-border">
              <CardContent className="p-4 flex flex-col items-center text-center">
                <TrendingUp className="w-5 h-5 text-primary mb-2" />
                <p className="text-[10px] font-mono uppercase text-muted-foreground">Demanda Prevista</p>
                <p className="text-xl font-bold text-primary">{p.forecast?.demand || 0} un</p>
                <p className="text-[10px] text-muted-foreground mt-1">Próximos 30 dias</p>
              </CardContent>
            </Card>
            <Card className="bg-secondary/20 border-border">
              <CardContent className="p-4 flex flex-col items-center text-center">
                <PackageX className="w-5 h-5 text-orange-500 mb-2" />
                <p className="text-[10px] font-mono uppercase text-muted-foreground">Fim do Estoque</p>
                <p className="text-xl font-bold text-orange-500">
                  {p.forecast?.outOfStockDate ? new Date(p.forecast.outOfStockDate).toLocaleDateString() : "N/A"}
                </p>
                <p className="text-[10px] text-muted-foreground mt-1">Projeção baseada no giro</p>
              </CardContent>
            </Card>
            <Card className="bg-secondary/20 border-border">
              <CardContent className="p-4 flex flex-col items-center text-center">
                <BarChart3 className="w-5 h-5 text-emerald-500 mb-2" />
                <p className="text-[10px] font-mono uppercase text-muted-foreground">Performance (Report)</p>
                <p className="text-xl font-bold text-emerald-500">{p.report?.orders || 0} vendas</p>
                <p className="text-[10px] text-muted-foreground mt-1">{fmt(p.report?.revenue || 0)} faturado</p>
              </CardContent>
            </Card>
          </div>

          <div className="mt-8 space-y-6">
            {(p.problematic || p.zero_price || p.no_stock || (p.url && linkStatus[p.url] && !linkStatus[p.url].ok)) && (
              <div className="p-4 rounded-xl bg-destructive/5 border border-destructive/20 space-y-2">
                <h4 className="text-xs font-bold text-destructive uppercase tracking-wider flex items-center gap-2">
                  <AlertTriangle className="w-4 h-4" /> Alertas de Integridade
                </h4>
                <div className="flex flex-wrap gap-2">
                  {p.zero_price && <Badge variant="destructive" className="text-[10px]">Preço Crítico (≤ {thresholdValue})</Badge>}
                  {p.no_stock && <Badge variant="destructive" className="text-[10px]">Sem Estoque</Badge>}
                  {p.problematic && <Badge variant="destructive" className="text-[10px]">Dados Inconsistentes</Badge>}
                  {p.url && linkStatus[p.url] && !linkStatus[p.url].ok && (
                    <Badge variant="destructive" className="text-[10px]">Link Quebrado ({linkStatus[p.url].status})</Badge>
                  )}
                </div>
              </div>
            )}

            <div>

              <h4 className="text-sm font-bold font-mono uppercase tracking-wider mb-4 flex items-center gap-2">
                <Info className="w-4 h-4 text-primary" /> Cruzamento de Informações Reais
              </h4>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div className="p-4 rounded-xl bg-secondary/30 border border-border">
                  <p className="text-xs font-bold text-muted-foreground mb-2">Status do Estoque</p>
                  <div className="space-y-2">
                    <div className="flex justify-between items-center">
                      <span className="text-xs">Estoque Atual:</span>
                      <Badge variant={p.stock > 0 ? "outline" : "destructive"}>{p.stock} unidades</Badge>
                    </div>
                    <div className="flex justify-between items-center">
                      <span className="text-xs">Sugestão Reposição:</span>
                      <span className="text-xs font-bold text-primary">+{p.forecast?.suggestion || 0} un</span>
                    </div>
                    <div className="flex justify-between items-center">
                      <span className="text-xs">Precisão Análise:</span>
                      <span className="text-xs">{(p.forecast?.accuracy || 0) * 100}%</span>
                    </div>
                  </div>
                </div>
                <div className="p-4 rounded-xl bg-secondary/30 border border-border">
                  <p className="text-xs font-bold text-muted-foreground mb-2">Status de Venda</p>
                  <div className="space-y-2">
                    <div className="flex justify-between items-center">
                      <span className="text-xs">Preço Efetivo:</span>
                      <span className="text-xs font-bold">{fmt(p.effective_price)}</span>
                    </div>
                    <div className="flex justify-between items-center">
                      <span className="text-xs">Views (Histórico):</span>
                      <span className="text-xs">{p.report?.views || 0} visualizações</span>
                    </div>
                    <div className="flex justify-between items-center">
                      <span className="text-xs">URL Ativa:</span>
                      <LinkCell url={p.url} />
                    </div>
                  </div>
                </div>
              </div>
            </div>

            {p.url && (
              <div className="flex justify-center pt-4">
                <Button variant="outline" className="gap-2" onClick={() => window.open(p.url!, '_blank')}>
                  <ExternalLink className="w-4 h-4" /> Ver no Site Real
                </Button>
              </div>
            )}
          </div>
        </DialogContent>
      </Dialog>
    );
  };


  return (
    <div className="space-y-6">
      <AnalysisDialog />

      <div className="flex flex-col xl:flex-row gap-4 justify-between items-stretch xl:items-center bg-card p-4 rounded-xl border border-border mb-6">
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 flex-1">
          <div className="flex flex-col gap-1.5">
            <label className="text-[10px] font-mono font-bold text-muted-foreground uppercase tracking-widest px-1">Mês de Análise</label>
            <select 
              value={filterMonth}
              onChange={(e) => setFilterMonth(Number(e.target.value))}
              className="w-full px-3 py-2 bg-secondary/50 border border-border rounded-lg text-xs font-mono focus:ring-1 focus:ring-primary outline-none transition-all"
            >
              {["Janeiro", "Fevereiro", "Março", "Abril", "Maio", "Junho", "Julho", "Agosto", "Setembro", "Outubro", "Novembro", "Dezembro"].map((m, i) => <option key={i} value={i}>{m}</option>)}
            </select>
          </div>
          <div className="flex flex-col gap-1.5">
            <label className="text-[10px] font-mono font-bold text-muted-foreground uppercase tracking-widest px-1">Ano</label>
            <select 
              value={filterYear}
              onChange={(e) => setFilterYear(Number(e.target.value))}
              className="w-full px-3 py-2 bg-secondary/50 border border-border rounded-lg text-xs font-mono focus:ring-1 focus:ring-primary outline-none transition-all"
            >
              {[2024, 2025, 2026].map(y => <option key={y} value={y}>{y}</option>)}
            </select>
          </div>
        </div>

        <div className="flex gap-2">
          <Button onClick={handleUpdate} disabled={loading} size="sm" className="gap-2 bg-primary">
            {loading ? <Loader2 className="w-4 h-4 animate-spin" /> : <RefreshCw className="w-4 h-4" />}
            Atualizar Auditoria
          </Button>
        </div>
      </div>

      {/* Dashboard Cards */}
      <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-9 gap-3">
        {cards.map(c => (
          <Card key={c.label} className={`border ${c.bg}`}>
            <CardContent className="p-3 flex items-center gap-2.5">
              <div className={`w-9 h-9 rounded-lg flex items-center justify-center ${c.bg}`}>
                <c.icon className={`w-4 h-4 ${c.color}`} />
              </div>
              <div>
                <p className="text-[9px] font-mono uppercase text-muted-foreground leading-tight">{c.label}</p>
                <p className={`text-lg font-mono font-bold ${c.color}`}>{c.value}</p>
              </div>
            </CardContent>
          </Card>
        ))}
      </div>

      {/* Controls */}
      <div className="flex flex-col gap-3">
        <div className="flex flex-col sm:flex-row gap-3">
          <div className="relative flex-1 max-w-md">
            <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-muted-foreground" />
            <Input value={search} onChange={e => setSearch(e.target.value)} placeholder="Buscar por SKU ou nome..." className="pl-10 bg-secondary/50" />
          </div>
          <Button
            onClick={() => checkLinks(allFiltered)}
            disabled={checkingLinks || allFiltered.length === 0}
            variant="outline"
            className="gap-2 font-mono"
            title="Verifica HTTP status (200/404/erro) das URLs dos produtos da aba atual"
          >
            {checkingLinks ? <Loader2 className="w-4 h-4 animate-spin" /> : <Globe className="w-4 h-4" />}
            {checkingLinks
              ? `Verificando ${linkProgress.done}/${linkProgress.total}`
              : "Verificar Links"}
          </Button>
          <Button variant="outline" size="sm" onClick={() => setShowFilters(f => !f)} className={`gap-1.5 text-xs font-mono ${showFilters ? "border-primary text-primary" : ""}`}>
            <Filter className="w-3.5 h-3.5" />
            Filtros
            {hasActiveFilters && <span className="ml-1 w-2 h-2 rounded-full bg-primary" />}
          </Button>
          {summary && (
            <p className="text-[10px] text-muted-foreground font-mono self-center">
              Última análise: {new Date(summary.fetched_at).toLocaleString("pt-BR")}
            </p>
          )}
        </div>

        {/* Filter Panel */}
        {showFilters && (
          <Card className="border border-border">
            <CardContent className="p-4">
              <div className="flex flex-wrap gap-4 items-end">
                <div className="space-y-1">
                  <label className="text-[10px] font-mono uppercase text-muted-foreground">Limite "Preço Zero"</label>
                  <Input type="number" step="0.001" value={priceThreshold} onChange={e => setPriceThreshold(e.target.value)} placeholder="0.01" className="w-32 bg-secondary/50 font-mono text-xs border-destructive/40" />
                </div>
                <div className="space-y-1">
                  <label className="text-[10px] font-mono uppercase text-muted-foreground">Preço Mínimo</label>
                  <Input type="number" value={minPrice} onChange={e => setMinPrice(e.target.value)} placeholder="0,00" className="w-32 bg-secondary/50 font-mono text-xs" />
                </div>
                <div className="space-y-1">
                  <label className="text-[10px] font-mono uppercase text-muted-foreground">Preço Máximo</label>
                  <Input type="number" value={maxPrice} onChange={e => setMaxPrice(e.target.value)} placeholder="999,00" className="w-32 bg-secondary/50 font-mono text-xs" />
                </div>
                <div className="space-y-1">
                  <label className="text-[10px] font-mono uppercase text-muted-foreground">Data De</label>
                  <Input type="date" value={dateFrom} onChange={e => setDateFrom(e.target.value)} className="w-40 bg-secondary/50 font-mono text-xs" />
                </div>
                <div className="space-y-1">
                  <label className="text-[10px] font-mono uppercase text-muted-foreground">Data Até</label>
                  <Input type="date" value={dateTo} onChange={e => setDateTo(e.target.value)} className="w-40 bg-secondary/50 font-mono text-xs" />
                </div>
                <div className="space-y-1">
                  <label className="text-[10px] font-mono uppercase text-muted-foreground">Status</label>
                  <Select value={statusFilter} onValueChange={setStatusFilter}>
                    <SelectTrigger className="w-40 bg-secondary/50 font-mono text-xs">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="all">Todos</SelectItem>
                      <SelectItem value="ok">OK</SelectItem>
                      <SelectItem value="zero_price">Preço ≤ {thresholdValue}</SelectItem>
                      <SelectItem value="no_stock">Sem Estoque</SelectItem>
                      <SelectItem value="problematic">Problemático</SelectItem>
                    </SelectContent>
                  </Select>
                </div>
                {hasActiveFilters && (
                  <Button variant="ghost" size="sm" onClick={clearFilters} className="gap-1 text-xs font-mono text-muted-foreground">
                    <X className="w-3 h-3" /> Limpar
                  </Button>
                )}
              </div>
            </CardContent>
          </Card>
        )}
      </div>

      {/* Tabs */}
      <Tabs defaultValue="stock-intelligent">
        <TabsList className="bg-secondary/50 border border-border flex-wrap h-auto gap-1 p-1">
          <TabsTrigger value="stock-intelligent" className="text-xs font-mono gap-1.5 bg-primary/5 text-primary border-primary/20">
            <Brain className="w-3.5 h-3.5" /> Estoque Inteligente ({stockIntelligentProducts.length})
          </TabsTrigger>
          <TabsTrigger value="all" className="text-xs font-mono gap-1.5">

            <ShoppingBag className="w-3.5 h-3.5" /> Todos ({allFiltered.length})
          </TabsTrigger>
          <TabsTrigger value="with-promo" className="text-xs font-mono gap-1.5">
            <Tag className="w-3.5 h-3.5" /> Com Promoção ({withPromoProducts.length})
          </TabsTrigger>
          <TabsTrigger value="without-promo" className="text-xs font-mono gap-1.5">
            <TagsIcon className="w-3.5 h-3.5" /> Sem Promoção ({withoutPromoProducts.length})
          </TabsTrigger>
          <TabsTrigger value="zero" className="text-xs font-mono gap-1.5">
            <XCircle className="w-3.5 h-3.5" /> Preço ≤ {thresholdValue} ({zeroPriceProducts.length})
          </TabsTrigger>
          <TabsTrigger value="nostock" className="text-xs font-mono gap-1.5">
            <PackageX className="w-3.5 h-3.5" /> Sem Estoque ({noStockProducts.length})
          </TabsTrigger>
          <TabsTrigger value="problem" className="text-xs font-mono gap-1.5">
            <AlertTriangle className="w-3.5 h-3.5" /> Problemáticos ({problematicProducts.length})
          </TabsTrigger>
          <TabsTrigger value="blocked" className="text-xs font-mono gap-1.5">
            <Lock className="w-3.5 h-3.5" /> Estoque Bloqueado ({blockedStockProducts.length})
          </TabsTrigger>
          <TabsTrigger value="broken" className="text-xs font-mono gap-1.5">
            <XCircle className="w-3.5 h-3.5" /> Links Quebrados ({brokenLinksProducts.length})
          </TabsTrigger>
        </TabsList>

        <TabsContent value="stock-intelligent">
          <div className="flex justify-between items-center mb-4 bg-primary/5 p-4 rounded-xl border border-primary/10">
            <div>
              <h3 className="text-sm font-bold font-mono text-primary flex items-center gap-2">
                <Brain className="w-4 h-4" /> Análise de Giro e Previsão de Demanda
              </h3>
              <p className="text-[10px] text-muted-foreground font-mono">
                Produtos com risco de ruptura ou necessidade de reposição baseada em IA e dados reais do Magento.
              </p>
            </div>
            <div className="flex items-center gap-4">
              <div className="flex items-center gap-2">
                <div className="flex -space-x-2">
                  <div className="w-6 h-6 rounded-full bg-rose-500/20 border border-rose-500/50 flex items-center justify-center" title="Críticos">
                    <AlertTriangle className="w-3 h-3 text-rose-500" />
                  </div>
                  <div className="w-6 h-6 rounded-full bg-yellow-500/20 border border-yellow-500/50 flex items-center justify-center" title="Atenção">
                    <History className="w-3 h-3 text-yellow-500" />
                  </div>
                </div>
                <span className="text-[10px] font-mono text-muted-foreground">Cruzamento de dados ativo</span>
              </div>
              <Button variant="outline" size="sm" onClick={() => exportCsv(stockIntelligentProducts, "estoque_inteligente")} disabled={stockIntelligentProducts.length === 0} className="gap-1.5 text-xs font-mono">
                <Download className="w-3.5 h-3.5" /> Exportar Análise
              </Button>
            </div>
          </div>

          <ProductTable data={stockIntelligentProducts} />
        </TabsContent>

        <TabsContent value="all">

          <div className="flex justify-end mb-2">
            <Button variant="outline" size="sm" onClick={() => exportCsv(allFiltered, "todos_produtos")} disabled={allFiltered.length === 0} className="gap-1.5 text-xs font-mono">
              <Download className="w-3.5 h-3.5" /> Exportar CSV
            </Button>
          </div>
          <ProductTable data={allFiltered} />
        </TabsContent>

        <TabsContent value="with-promo">
          <div className="flex justify-end mb-2">
            <Button variant="outline" size="sm" onClick={() => exportCsv(withPromoProducts, "com_promocao", true)} disabled={withPromoProducts.length === 0} className="gap-1.5 text-xs font-mono">
              <Download className="w-3.5 h-3.5" /> Exportar CSV
            </Button>
          </div>
          <PromoTable data={withPromoProducts} />
        </TabsContent>

        <TabsContent value="without-promo">
          <div className="flex justify-end mb-2">
            <Button variant="outline" size="sm" onClick={() => exportCsv(withoutPromoProducts, "sem_promocao", true)} disabled={withoutPromoProducts.length === 0} className="gap-1.5 text-xs font-mono">
              <Download className="w-3.5 h-3.5" /> Exportar CSV
            </Button>
          </div>
          <PromoTable data={withoutPromoProducts} />
        </TabsContent>

        <TabsContent value="zero">
          <div className="flex justify-end mb-2">
            <Button variant="outline" size="sm" onClick={() => exportCsv(zeroPriceProducts, "preco_zero")} disabled={zeroPriceProducts.length === 0} className="gap-1.5 text-xs font-mono">
              <Download className="w-3.5 h-3.5" /> Exportar CSV
            </Button>
          </div>
          <ProductTable data={zeroPriceProducts} />
        </TabsContent>
        <TabsContent value="nostock">
          <div className="flex justify-end mb-2">
            <Button variant="outline" size="sm" onClick={() => exportCsv(noStockProducts, "sem_estoque")} disabled={noStockProducts.length === 0} className="gap-1.5 text-xs font-mono">
              <Download className="w-3.5 h-3.5" /> Exportar CSV
            </Button>
          </div>
          <ProductTable data={noStockProducts} />
        </TabsContent>
        <TabsContent value="problem">
          <div className="flex justify-end mb-2">
            <Button variant="outline" size="sm" onClick={() => exportCsv(problematicProducts, "problematicos")} disabled={problematicProducts.length === 0} className="gap-1.5 text-xs font-mono">
              <Download className="w-3.5 h-3.5" /> Exportar CSV
            </Button>
          </div>
          <ProductTable data={problematicProducts} />
        </TabsContent>
        <TabsContent value="blocked">
          <div className="flex justify-end mb-2">
            <Button variant="outline" size="sm" onClick={() => exportCsv(blockedStockProducts, "estoque_bloqueado")} disabled={blockedStockProducts.length === 0} className="gap-1.5 text-xs font-mono">
              <Download className="w-3.5 h-3.5" /> Exportar CSV
            </Button>
          </div>
          <div className="rounded-lg border border-border overflow-auto max-h-[60vh]">
            <Table>
              <TableHeader className="sticky top-0 z-10">
                <TableRow className="bg-muted/30">
                  <SortHeader field="sku" label="SKU" />
                  <SortHeader field="name" label="Nome" />
                  <SortHeader field="effective_price" label="Preço Efetivo" />
                  <SortHeader field="stock" label="Estoque" />
                  <TableHead>Status Magento</TableHead>
                  <TableHead>Estoque Status</TableHead>
                  <SortHeader field="updated_at" label="Atualização" />
                  <TableHead>Link</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {blockedStockProducts.length === 0 ? (
                  <TableRow>
                    <TableCell colSpan={8} className="text-center text-muted-foreground py-8">
                      {products.length === 0 ? "Clique em \"Analisar Catálogo\" para buscar os dados" : "Nenhum produto encontrado"}
                    </TableCell>
                  </TableRow>
                ) : blockedStockProducts.map(p => (
                  <TableRow key={p.sku} className="bg-orange-500/5">
                    <TableCell className="font-mono text-xs">{p.sku}</TableCell>
                    <TableCell className="text-xs max-w-[200px] truncate" title={p.name}>{p.name}</TableCell>
                    <TableCell className="font-mono text-xs font-bold">{fmt(p.effective_price)}</TableCell>
                    <TableCell className="font-mono text-xs font-bold text-orange-500">{p.stock}</TableCell>
                    <TableCell>
                      {p.is_disabled ? (
                        <span className="inline-flex items-center gap-1 text-xs font-mono text-destructive"><Ban className="w-3 h-3" /> Desabilitado</span>
                      ) : (
                        <span className="inline-flex items-center gap-1 text-xs font-mono text-green-500">Ativo</span>
                      )}
                    </TableCell>
                    <TableCell>
                      {!p.is_in_stock ? (
                        <span className="inline-flex items-center gap-1 text-xs font-mono text-yellow-500"><PackageX className="w-3 h-3" /> Fora de Estoque</span>
                      ) : (
                        <span className="inline-flex items-center gap-1 text-xs font-mono text-green-500">Em Estoque</span>
                      )}
                    </TableCell>
                    <TableCell className="font-mono text-xs text-muted-foreground">{p.updated_at}</TableCell>
                    <TableCell><LinkCell url={p.url} /></TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </div>
        </TabsContent>
        <TabsContent value="broken">
          <div className="flex justify-end mb-2">
            <Button 
              variant="outline" 
              size="sm" 
              onClick={() => exportCsv(brokenLinksProducts, "links_quebrados")} 
              disabled={brokenLinksProducts.length === 0} 
              className="gap-1.5 text-xs font-mono"
            >
              <Download className="w-3.5 h-3.5" /> Exportar CSV
            </Button>
          </div>
          <ProductTable data={brokenLinksProducts} />
        </TabsContent>
      </Tabs>
    </div>
  );
};

export default EcommerceHealth;
