import React, { useState, useEffect, useCallback, useMemo } from "react";
import { supabase } from "@/integrations/supabase/client";
import AppSidebar from "@/components/AppSidebar";
import { AnimatedPage } from "@/components/AnimatedComponents";
import {
  BarChart3, Users, Search,
  ShoppingCart, Loader2, Calendar as CalendarIcon,
  TrendingUp, AlertTriangle, Download, DollarSign, Activity,
  Eye, Edit2, Trash2, Info, RefreshCw, ExternalLink, ChevronDown, ChevronUp
} from "lucide-react";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { format, startOfMonth, endOfMonth, parseISO, startOfDay, endOfDay, subDays, differenceInDays } from "date-fns";
import { ptBR } from "date-fns/locale";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from "@/components/ui/card";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription, DialogFooter } from "@/components/ui/dialog";
import { Textarea } from "@/components/ui/textarea";
import { Label } from "@/components/ui/label";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { Calendar } from "@/components/ui/calendar";
import { DateRange } from "react-day-picker";
import { cn } from "@/lib/utils";
import { openExternalProductUrl } from "@/lib/external-links";
import { toast } from "sonner";
import {
  XAxis, YAxis, CartesianGrid, Tooltip as RechartsTooltip, ResponsiveContainer, AreaChart, Area
} from "recharts";
import { utils, writeFile } from "xlsx";
import { Badge } from "@/components/ui/badge";
import { useCouponPerformance } from "@/hooks/useCouponPerformance";
import { useAbandonedCartsPeriod } from "@/hooks/useAbandonedCartsPeriod";
import { useComplaintProductMentions } from "@/hooks/useComplaintProductMentions";
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from "@/components/ui/tooltip";
import { MessageSquareWarning } from "lucide-react";

/** ---------- helpers ---------- */
const brl = (n: number) =>
  (Number(n) || 0).toLocaleString("pt-BR", { style: "currency", currency: "BRL" });

async function fetchAll<T = any>(builder: () => any, pageSize = 1000): Promise<T[]> {
  const all: T[] = [];
  let from = 0;
  while (true) {
    const { data, error } = await builder().range(from, from + pageSize - 1);
    if (error) throw error;
    if (!data || data.length === 0) break;
    all.push(...(data as T[]));
    if (data.length < pageSize) break;
    from += pageSize;
  }
  return all;
}

/** RFM scoring (1-5 buckets via quintiles) */
function quintile(sorted: number[], v: number) {
  if (!sorted.length) return 1;
  const idx = sorted.findIndex((x) => x >= v);
  const pos = idx === -1 ? sorted.length - 1 : idx;
  const q = Math.ceil(((pos + 1) / sorted.length) * 5);
  return Math.max(1, Math.min(5, q));
}
function segmentFromRFM(r: number, f: number, m: number) {
  if (r >= 4 && f >= 4 && m >= 4) return "Campeões";
  if (r >= 3 && f >= 3) return "Clientes Leais";
  if (r >= 4 && f <= 2) return "Novos Promissores";
  if (r <= 2 && f >= 4) return "Em Risco";
  if (r <= 2 && f <= 2 && m >= 4) return "Não Posso Perdê-los";
  if (r <= 1 && f <= 2) return "Hibernando";
  return "Atenção";
}
const SEGMENT_DESC: Record<string, string> = {
  "Campeões": "Compraram recentemente, com frequência e alto valor. Trate como VIP.",
  "Clientes Leais": "Compram com regularidade. Mantenha engajamento e ofertas exclusivas.",
  "Novos Promissores": "Recentes, ainda sem repetição. Ativar com fluxo de boas-vindas.",
  "Em Risco": "Já gastaram bem, mas faz tempo. Recuperar com oferta personalizada.",
  "Não Posso Perdê-los": "Alto ticket histórico, sumiram. Win-back urgente.",
  "Hibernando": "Inativos de baixa frequência. Campanha massa, baixo custo.",
  "Atenção": "Métricas medianas. Estímulo a próxima compra.",
};

const AdvancedBIPage = ({ initialTab: providedInitialTab, embedded: providedEmbedded }: { initialTab?: string; embedded?: boolean } = {}) => {
  const embedded = providedEmbedded ?? (typeof window !== "undefined" && new URLSearchParams(window.location.search).has("sub"));
  const [activeTab, setActiveTab] = useState<string>(() => {
    if (providedInitialTab) return providedInitialTab;
    if (typeof window === "undefined") return "auditoria";
    const sub = new URLSearchParams(window.location.search).get("sub");
    return sub || "auditoria";
  });
  const [date, setDate] = useState<DateRange | undefined>(() => {
    const searchParams = new URLSearchParams(window.location.search);
    const m = searchParams.get("month");
    const y = searchParams.get("year");
    
    if (m !== null && y !== null) {
      const monthIdx = parseInt(m);
      const year = parseInt(y);
      return {
        from: startOfMonth(new Date(year, monthIdx, 1)),
        to: endOfMonth(new Date(year, monthIdx, 1)),
      };
    }
    
    return {
      from: startOfMonth(new Date()),
      to: endOfMonth(new Date()),
    };
  });
  const [loading, setLoading] = useState(false);
  const [syncing, setSyncing] = useState(false);
  const [scanning, setScanning] = useState(false);
  const [inventorySearch, setInventorySearch] = useState("");
  const [inventoryFilter, setInventoryFilter] = useState("all");

  // Seller scope
  const [sellerNames, setSellerNames] = useState<string[]>([]);
  const [sellerCoupons, setSellerCoupons] = useState<string[]>([]);
  const [isAdmin, setIsAdmin] = useState(false);

  // Data
  const [vitals, setVitals] = useState({ gross: 0, net: 0, ticket: 0, orders: 0, abandonRate: 0 });
  const [chartData, setChartData] = useState<any[]>([]);
  const [inventory, setInventory] = useState<any[]>([]);
  const [competitors, setCompetitors] = useState<any[]>([]);
  const [rfmCustomers, setRfmCustomers] = useState<any[]>([]);
  const [selectedSegment, setSelectedSegment] = useState<string>("Campeões");


  const [highlightSku, setHighlightSku] = useState<string>("");
  const [monitorCollapsed, setMonitorCollapsed] = useState<boolean>(true);
  const [monitorPageSize, setMonitorPageSize] = useState<string>("10");
  const [monitorSearch, setMonitorSearch] = useState<string>("");

  /** ---------- mentions em reclamações do Reclame Aqui (correspondência simples) ---------- */
  const { mentions: complaintMentions } = useComplaintProductMentions(200);

  /** ---------- seller scope ---------- */
  useEffect(() => {
    (async () => {
      const { data: u } = await supabase.auth.getUser();
      if (!u.user) return;
      const [{ data: rolesData }, { data: assigns }] = await Promise.all([
        supabase.from("user_roles").select("role").eq("user_id", u.user.id),
        supabase.from("seller_assignments").select("seller_name").eq("user_id", u.user.id),
      ]);
      const admin = (rolesData || []).some((r: any) => r.role === "admin");
      setIsAdmin(admin);
      const names = Array.from(new Set((assigns || []).map((a: any) => a.seller_name).filter(Boolean)));
      setSellerNames(names);
      if (names.length > 0) {
        const { data: sc } = await supabase.from("seller_coupons").select("coupon_code").in("seller_name", names);
        setSellerCoupons((sc || []).map((s: any) => String(s.coupon_code).toUpperCase()));
      } else {
        setSellerCoupons([]);
      }
    })();
  }, []);

  /** ---------- carrinhos abandonados no período (hook único, fonte canônica Magento) ---------- */
  const {
    raw: abandonedCarts,
    count: abandonedCartsCount,
    totalValue: cartTotal,
    avgValue: cartAvg,
  } = useAbandonedCartsPeriod({
    source: "magento",
    from: date?.from ? startOfDay(date.from) : null,
    to: date?.to ? endOfDay(date.to) : null,
  });

  /** ---------- desempenho de cupons (hook único) ---------- */
  const { data: coupons } = useCouponPerformance({
    from: date?.from ? startOfDay(date.from) : null,
    to: date?.to ? endOfDay(date.to) : null,
    allowedCoupons: isAdmin ? null : (sellerCoupons.length > 0 ? sellerCoupons : null),
  });

  const fetchAuditoria = useCallback(async () => {
    if (!date?.from || !date?.to) return;
    setLoading(true);
    try {
      const fromStr = startOfDay(date.from).toISOString();
      const toStr = endOfDay(date.to).toISOString();
      const orders = await fetchAll(() =>
        supabase.from("magento_orders").select("*").gte("order_date", fromStr).lte("order_date", toStr)
      );
      const gross = orders.reduce((a, o: any) => a + Number(o.total_amount || 0), 0);
      const discounts = orders.reduce((a, o: any) => a + Number(o.discount_amount || 0), 0);
      const net = gross - discounts;
      const totalOrders = orders.length;
      setVitals({ gross, net, ticket: totalOrders > 0 ? net / totalOrders : 0, orders: totalOrders, abandonRate: 0 });
      const daily: Record<string, number> = {};
      orders.forEach((o: any) => {
        const d = format(parseISO(o.order_date), "dd/MM");
        daily[d] = (daily[d] || 0) + Number(o.total_amount || 0);
      });
      setChartData(Object.entries(daily).map(([name, value]) => ({ name, value })));
    } catch (error: any) {
      console.error(error);
      toast.error("Erro ao carregar dados do BI: " + error.message);
    } finally {
      setLoading(false);
    }
  }, [date]);

  const fetchRFM = useCallback(async () => {
    setLoading(true);
    try {
      const refDate = new Date();
      const since = subDays(refDate, 365).toISOString();
      const allOrders = await fetchAll(() =>
        supabase.from("magento_orders").select("customer_id,customer_email,customer_name,total_amount,order_date").gte("order_date", since)
      );
      const byCust: Record<string, any> = {};
      allOrders.forEach((o: any) => {
        const key = o.customer_id || o.customer_email;
        if (!key) return;
        if (!byCust[key]) byCust[key] = { id: key, email: o.customer_email, name: o.customer_name, count: 0, total: 0, last: o.order_date };
        byCust[key].count++;
        byCust[key].total += Number(o.total_amount || 0);
        if (new Date(o.order_date) > new Date(byCust[key].last)) byCust[key].last = o.order_date;
      });
      const customers = Object.values(byCust) as any[];
      const recencies = customers.map((c) => differenceInDays(refDate, new Date(c.last))).sort((a, b) => a - b);
      const freqs = customers.map((c) => c.count).sort((a, b) => a - b);
      const mons = customers.map((c) => c.total).sort((a, b) => a - b);
      const scored = customers.map((c) => {
        const recDays = differenceInDays(refDate, new Date(c.last));
        const R = 6 - quintile(recencies, recDays);
        const F = quintile(freqs, c.count);
        const M = quintile(mons, c.total);
        return { ...c, R, F, M, segment: segmentFromRFM(R, F, M), recencyDays: recDays };
      });
      setRfmCustomers(scored);
    } catch (error: any) {
      console.error(error);
      toast.error("Erro ao carregar RFM: " + error.message);
    } finally {
      setLoading(false);
    }
  }, []);

  const fetchEstoque = useCallback(async () => {
    setLoading(true);
    try {
      const refDate = new Date();
      const since60Date = subDays(refDate, 60).toISOString().split("T")[0];
      const [feed, inv, reports] = await Promise.all([
        fetchAll(() => supabase.from("google_feed_products").select("product_id,title,price,availability,image_link,link,description")),
        fetchAll(() => supabase.from("magento_inventory").select("sku,qty,product_name,is_in_stock")),
        fetchAll(() => supabase.from("magento_product_reports").select("sku,name,sold_count,revenue,report_date").gte("report_date", since60Date)),
      ]);
      const sold: Record<string, number> = {};
      const reportName: Record<string, string> = {};
      reports.forEach((r: any) => {
        const k = String(r.sku);
        sold[k] = (sold[k] || 0) + Number(r.sold_count || 0);
        if (r.name && !reportName[k]) reportName[k] = r.name;
      });
      const invMap = new Map(inv.map((i: any) => [String(i.sku), i]));
      const allSkus = new Set([...feed.map((f: any) => String(f.product_id)), ...inv.map((i: any) => String(i.sku))]);
      const invRows = Array.from(allSkus).map((sku) => {
        const f: any = feed.find((item: any) => String(item.product_id) === sku) || {};
        const i: any = invMap.get(sku) || {};
        const invQty = Number(i.qty || 0);
        const isInStock = (f.availability || "").toLowerCase().includes("stock") || i.is_in_stock === true || invQty > 0;
        const qty = invQty > 0 ? invQty : (isInStock ? null : 0);
        const sold60 = sold[sku] || 0;
        const velocity = sold60 / 60;
        const effectiveQty = invQty > 0 ? invQty : (isInStock ? 30 : 0);
        const daysLeft = velocity > 0 ? effectiveQty / velocity : 0;
        return {
          sku,
          name: f.title || i.product_name || reportName[sku] || "",
          description: f.description || "",
          qty,
          inStock: isInStock,
          velocity: Number(velocity.toFixed(2)),
          sold60,
          daysLeft,
          price: Number(f.price || 0),
          availability: f.availability || (isInStock ? "in stock" : "out_of_stock"),
          image: f.image_link || null,
          url: f.link || null,
        };
      });
      setInventory(invRows);
    } catch (error: any) {
      console.error(error);
      toast.error("Erro ao carregar estoque: " + error.message);
    } finally {
      setLoading(false);
    }
  }, []);

  const fetchConcorrentes = useCallback(async () => {
    setLoading(true);
    try {
      const comp = await fetchAll(() =>
        supabase.from("magento_competitor_prices").select("*").order("competitor_price", { ascending: true })
      );
      setCompetitors(comp);
    } catch (error: any) {
      console.error(error);
      toast.error("Erro ao carregar concorrentes: " + error.message);
    } finally {
      setLoading(false);
    }
  }, []);

  const fetchData = useCallback(async () => {
    if (activeTab === "auditoria") return fetchAuditoria();
    if (activeTab === "clientes") return fetchRFM();
    if (activeTab === "estoque") return fetchEstoque();
    if (activeTab === "concorrentes") return fetchConcorrentes();
    // checkout usa hook externo; cobre fallback para tabs futuras
    return fetchAuditoria();
  }, [activeTab, fetchAuditoria, fetchRFM, fetchEstoque, fetchConcorrentes]);

  useEffect(() => {
    fetchData();
  }, [fetchData]);

  const handleSync = async () => {
    if (!date?.from || !date?.to) return;
    setSyncing(true);
    try {
      await supabase.functions.invoke("magento-sync-orders", {
        body: { startDate: format(date.from, "yyyy-MM-dd"), endDate: format(date.to, "yyyy-MM-dd") },
      });
      toast.success("Sincronização concluída");
      fetchData();
    } catch {
      toast.error("Falha na sincronização");
    } finally {
      setSyncing(false);
    }
  };

  const exportTable = (data: any[], fileName: string) => {
    const ws = utils.json_to_sheet(data);
    const wb = utils.book_new();
    utils.book_append_sheet(wb, ws, "Dados");
    writeFile(wb, `${fileName}.xlsx`);
  };

  const deleteCompetitor = async (id: string) => {
    if (!confirm("Excluir este monitoramento?")) return;
    const { error } = await supabase.from("magento_competitor_prices").delete().eq("id", id);
    if (error) toast.error("Erro ao remover");
    else { toast.success("Removido"); fetchData(); }
  };

  /** Build targets from top-N best sellers in Magento (magento_product_reports) */
  const buildBestSellerTargets = async (limit: number) => {
    const since = subDays(new Date(), 90).toISOString().split("T")[0];
    const { data: reps, error: rErr } = await supabase
      .from("magento_product_reports")
      .select("sku,name,sold_count")
      .gte("report_date", since);
    if (rErr) throw rErr;
    const agg: Record<string, { sku: string; name: string; sold: number }> = {};
    (reps || []).forEach((r: any) => {
      const k = String(r.sku);
      if (!agg[k]) agg[k] = { sku: k, name: r.name || "", sold: 0 };
      agg[k].sold += Number(r.sold_count || 0);
    });
    const top = Object.values(agg).sort((a, b) => b.sold - a.sold).slice(0, limit);
    const feedMap = new Map((inventory || []).map((i: any) => [i.sku, i]));
    return top
      .map((t) => {
        const f: any = feedMap.get(t.sku) || {};
        return {
          sku: t.sku,
          query: [f.name || t.name || "", f.description ? `Descrição longa: ${f.description}` : ""].filter(Boolean).join("\n\n").slice(0, 5000),
          our_price: f.price ? Number((Number(f.price) * 0.9).toFixed(2)) : 0,
        };
      })
      .filter((t) => t.query);
  };

  /** Scan top 10 best-selling SKUs on Google Shopping (real Magento data) */
  const scanGoogleShopping = async () => {
    setScanning(true);
    try {
      const targets = await buildBestSellerTargets(10);
      if (targets.length === 0) {
        toast.error("Sem produtos mais vendidos para escanear. Sincronize o Magento primeiro.");
        return;
      }
      // chunks of 3 to stay under edge timeout / Groq TPM
      let scanned = 0;
      for (let i = 0; i < targets.length; i += 3) {
        const chunk = targets.slice(i, i + 3);
        const { error } = await supabase.functions.invoke("monitor-shopping-prices", { body: { items: chunk } });
        if (error) throw error;
        scanned += chunk.length;
        toast.message(`Escaneados ${scanned}/${targets.length}...`);
      }
      toast.success(`Top ${scanned} mais vendidos do Magento escaneados`);
      fetchData();
    } catch (e: any) {
      toast.error("Falha ao escanear: " + (e.message || ""));
    } finally {
      setScanning(false);
    }
  };

  // Custom monitor dialog (allows long name/title/description)
  const [monitorOpen, setMonitorOpen] = useState(false);
  const [monitorSku, setMonitorSku] = useState("");
  const [monitorQuery, setMonitorQuery] = useState("");
  const [monitorPrice, setMonitorPrice] = useState<number>(0);

  const openMonitorDialog = (preset?: { sku?: string; query?: string; price?: number }) => {
    setMonitorSku(preset?.sku || "");
    setMonitorQuery(preset?.query || "");
    // Nosso preço = preço à vista (10% off do preço cheio do catálogo)
    const cash = preset?.price ? Number((preset.price * 0.9).toFixed(2)) : 0;
    setMonitorPrice(cash);
    setMonitorOpen(true);
  };

  // Auto-preenche nome e preço à vista (-10%) quando o usuário digita um SKU existente
  const handleMonitorSkuChange = (val: string) => {
    setMonitorSku(val);
    const hit = inventory.find((i) => i.sku.toLowerCase() === val.trim().toLowerCase());
    if (hit) {
      if (!monitorQuery.trim()) setMonitorQuery([hit.name, hit.description ? `Descrição longa: ${hit.description}` : ""].filter(Boolean).join("\n\n"));
      if (!monitorPrice) setMonitorPrice(Number((Number(hit.price || 0) * 0.9).toFixed(2)));
    }
  };

  const submitMonitor = async () => {
    if (!monitorSku.trim() || !monitorQuery.trim()) {
      toast.error("Informe SKU e termo de busca");
      return;
    }
    setScanning(true);
    try {
      const { error } = await supabase.functions.invoke("monitor-shopping-prices", {
        body: { sku: monitorSku.trim(), query: monitorQuery.trim().slice(0, 5000), our_price: monitorPrice || 0 },
      });
      if (error) throw error;
      toast.success("Monitoramento atualizado");
      const sku = monitorSku.trim();
      setMonitorOpen(false);
      setActiveTab("concorrentes");
      setHighlightSku(sku);
      setMonitorCollapsed(false);
      await fetchData();
      setTimeout(() => {
        const el = document.getElementById(`sku-card-${sku}`);
        if (el) el.scrollIntoView({ behavior: "smooth", block: "start" });
      }, 500);
    } catch (e: any) {
      toast.error("Falha: " + (e.message || ""));
    } finally {
      setScanning(false);
    }
  };

  /** Scan top 100 best-selling SKUs from Magento (background mode to avoid 504) */
  const scanTop100 = async () => {
    setScanning(true);
    try {
      const targets = await buildBestSellerTargets(100);
      if (targets.length === 0) {
        toast.error("Sem produtos mais vendidos para escanear. Sincronize o Magento primeiro.");
        return;
      }
      // Dispara em background no edge (waitUntil) em lotes de 10 para não estourar o limite de 150s
      let dispatched = 0;
      for (let i = 0; i < targets.length; i += 10) {
        const chunk = targets.slice(i, i + 10);
        const { error } = await supabase.functions.invoke("monitor-shopping-prices", {
          body: { items: chunk, background: true },
        });
        if (error) throw error;
        dispatched += chunk.length;
      }
      toast.success(`Top ${dispatched} disparados em segundo plano. Os resultados aparecem na aba Concorrentes conforme forem processados.`);
      // Polling leve para atualizar a aba enquanto processa
      const start = Date.now();
      const poll = setInterval(() => {
        fetchData();
        if (Date.now() - start > 10 * 60 * 1000) clearInterval(poll);
      }, 20000);
    } catch (e: any) {
      toast.error("Falha ao escanear: " + (e.message || ""));
    } finally {
      setScanning(false);
    }
  };

  const filteredInventory = useMemo(() => {
    const q = inventorySearch.toLowerCase();
    return inventory.filter((i) => {
      const matches = i.sku.toLowerCase().includes(q) || (i.name && i.name.toLowerCase().includes(q));
      if (!matches) return false;
      // Crítico: vende e está sem estoque (qty 0) OU tem menos de 14 dias de cobertura
      if (inventoryFilter === "critical")
        return i.sold60 > 0 && (i.qty === 0 || (i.daysLeft > 0 && i.daysLeft < 14));
      // Atenção: vende mas cobertura entre 14 e 45 dias
      if (inventoryFilter === "attention")
        return i.sold60 > 0 && i.daysLeft >= 14 && i.daysLeft < 45;
      // Mais vendidos: qualquer produto com venda nos últimos 60 dias
      if (inventoryFilter === "high_velocity") return i.sold60 > 0;
      // Sem giro: zero vendas no período
      if (inventoryFilter === "no_velocity") return i.sold60 === 0;
      return true;
    }).sort((a, b) => {
      // ordem decrescente de vendas (mais vendido primeiro)
      if (b.sold60 !== a.sold60) return b.sold60 - a.sold60;
      // empate: menor cobertura primeiro
      return a.daysLeft - b.daysLeft;
    });
  }, [inventory, inventorySearch, inventoryFilter]);

  // grouped competitors by sku (cheapest first)
  const competitorsBySku = useMemo(() => {
    const map: Record<string, any[]> = {};
    competitors.forEach((c) => {
      (map[c.sku] = map[c.sku] || []).push(c);
    });
    Object.values(map).forEach((arr) =>
      arr.sort((a, b) => Number(a.competitor_price) - Number(b.competitor_price))
    );
    return map;
  }, [competitors]);

  const segments = useMemo(() => {
    const out: Record<string, any[]> = {};
    rfmCustomers.forEach((c) => {
      (out[c.segment] = out[c.segment] || []).push(c);
    });
    return out;
  }, [rfmCustomers]);

  const StatCard = ({ title, value, icon: Icon, sub }: any) => (
    <Card>
      <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
        <CardTitle className="text-sm font-medium">{title}</CardTitle>
        <Icon className="h-4 w-4 text-muted-foreground" />
      </CardHeader>
      <CardContent>
        <div className="text-2xl font-bold">{value}</div>
        <p className="text-xs text-muted-foreground mt-1">{sub}</p>
      </CardContent>
    </Card>
  );

  // cartTotal / cartAvg vêm do hook useAbandonedCartsPeriod
  const abandonRate = abandonedCartsCount + vitals.orders > 0
    ? (abandonedCartsCount / (abandonedCartsCount + vitals.orders)) * 100
    : 0;

  const mainContent = (
    <>
      {!embedded && (
        <div className="flex flex-col md:flex-row justify-between items-start md:items-center gap-4">
          <div>
            <h1 className="text-3xl font-bold tracking-tight flex items-center gap-2">
              <BarChart3 className="w-8 h-8 text-primary" /> Magento Advanced BI
            </h1>
            <p className="text-muted-foreground mt-1">
              Estratégia e auditoria em tempo real
              {sellerNames.length > 0 && !isAdmin && (
                <span> · cupons filtrados para <strong>{sellerNames.join(", ")}</strong></span>
              )}
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-3">
            <Popover>
              <PopoverTrigger asChild>
                <Button variant="outline" className={cn("justify-start text-left font-normal w-[280px]", !date && "text-muted-foreground")}>
                  <CalendarIcon className="mr-2 h-4 w-4" />
                  {date?.from ? (date.to ? `${format(date.from, "dd/MM/yyyy")} - ${format(date.to, "dd/MM/yyyy")}` : format(date.from, "dd/MM/yyyy")) : <span>Período</span>}
                </Button>
              </PopoverTrigger>
              <PopoverContent className="w-auto p-0" align="end">
                <Calendar initialFocus mode="range" selected={date} onSelect={setDate} numberOfMonths={2} locale={ptBR} />
              </PopoverContent>
            </Popover>
            <Button onClick={handleSync} disabled={syncing} className="gap-2 bg-primary hover:bg-primary/90">
              {syncing ? <Loader2 className="w-4 h-4 animate-spin" /> : <Activity className="w-4 h-4" />}
              Sincronizar Magento
            </Button>
          </div>
        </div>
      )}

      {embedded && (
        <div className="flex justify-end mb-4">
          <Button onClick={handleSync} disabled={syncing} size="sm" className="gap-2 bg-primary hover:bg-primary/90">
            {syncing ? <Loader2 className="w-4 h-4 animate-spin" /> : <Activity className="w-4 h-4" />}
            Sincronizar Dados Magento
          </Button>
        </div>
      )}

      {embedded && (
        <div className="flex justify-end gap-3 mb-4">
          <Button 
            variant="outline" 
            size="sm" 
            onClick={() => {
              void fetchData();
              toast.success("Dados locais atualizados");
            }}
            disabled={loading}
            className="gap-2"
          >
            <RefreshCw className={cn("w-3.5 h-3.5", loading && "animate-spin")} />
            Atualizar Dashboard
          </Button>
          <Button onClick={handleSync} disabled={syncing} size="sm" className="gap-2 bg-primary hover:bg-primary/90">
            {syncing ? <Loader2 className="w-4 h-4 animate-spin" /> : <Activity className="w-4 h-4" />}
            Sincronizar Magento
          </Button>
        </div>
      )}

      {!embedded && (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-4">
          <StatCard title="Faturamento Bruto" value={brl(vitals.gross)} icon={DollarSign} sub={`${vitals.orders} pedidos no período`} />
          <StatCard title="Faturamento Líquido" value={brl(vitals.net)} icon={TrendingUp} sub="Pós descontos de cupons" />
          <StatCard title="Ticket Médio" value={brl(vitals.ticket)} icon={ShoppingCart} sub="Valor médio por pedido" />
          <StatCard title="Taxa de Abandono" value={`${abandonRate.toFixed(1)}%`} icon={AlertTriangle} sub={`${abandonedCartsCount} carrinhos / ${vitals.orders} pedidos`} />
        </div>
      )}


              <Tabs value={activeTab} onValueChange={setActiveTab} className="space-y-4">
                {!embedded && (
                  <TabsList className="grid w-full grid-cols-2 lg:grid-cols-5 h-auto">
                    <TabsTrigger value="auditoria">Auditoria Comercial</TabsTrigger>
                    <TabsTrigger value="checkout">Checkout Health</TabsTrigger>
                    <TabsTrigger value="clientes">Matriz RFM</TabsTrigger>
                    <TabsTrigger value="estoque">Estoque Preditivo</TabsTrigger>
                    <TabsTrigger value="concorrentes">Monitor de Preços</TabsTrigger>
                  </TabsList>
                )}


                {/* ---------- AUDITORIA ---------- */}
                <TabsContent value="auditoria" className="space-y-4">
                  <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
                    <Card className="lg:col-span-2">
                      <CardHeader>
                        <CardTitle>Evolução de Vendas</CardTitle>
                        <CardDescription>Faturamento diário no período selecionado</CardDescription>
                      </CardHeader>
                      <CardContent className="h-[300px]">
                        <ResponsiveContainer width="100%" height="100%">
                          <AreaChart data={chartData}>
                            <defs>
                              <linearGradient id="colorValue" x1="0" y1="0" x2="0" y2="1">
                                <stop offset="5%" stopColor="hsl(var(--primary))" stopOpacity={0.3} />
                                <stop offset="95%" stopColor="hsl(var(--primary))" stopOpacity={0} />
                              </linearGradient>
                            </defs>
                            <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="hsl(var(--muted-foreground)/0.2)" />
                            <XAxis dataKey="name" fontSize={12} tickLine={false} axisLine={false} />
                            <YAxis fontSize={12} tickLine={false} axisLine={false} tickFormatter={(v) => `R$${v}`} />
                            <RechartsTooltip contentStyle={{ backgroundColor: "hsl(var(--background))", borderColor: "hsl(var(--border))" }} />
                            <Area type="monotone" dataKey="value" stroke="hsl(var(--primary))" fillOpacity={1} fill="url(#colorValue)" strokeWidth={2} />
                          </AreaChart>
                        </ResponsiveContainer>
                      </CardContent>
                    </Card>

                    <Card>
                      <CardHeader>
                        <CardTitle>Desempenho de Cupons</CardTitle>
                        <CardDescription className="flex items-start gap-1 text-xs">
                          <Info className="w-3 h-3 mt-0.5 shrink-0" />
                          {isAdmin
                            ? "Todos os cupons (visão admin)."
                            : sellerCoupons.length > 0
                              ? `Filtrado para os cupons do(s) vendedor(es): ${sellerNames.join(", ")}.`
                              : "Nenhum cupom mapeado para você. Peça ao admin para cadastrar seus códigos em seller_coupons."}
                        </CardDescription>
                      </CardHeader>
                      <CardContent>
                        <Table>
                          <TableHeader>
                            <TableRow>
                              <TableHead>Cupom</TableHead>
                              <TableHead className="text-right">Uso</TableHead>
                              <TableHead className="text-right">Desconto</TableHead>
                            </TableRow>
                          </TableHeader>
                          <TableBody>
                            {coupons.length === 0 ? (
                              <TableRow>
                                <TableCell colSpan={3} className="text-center text-muted-foreground italic py-6">
                                  Sem cupons no período.
                                </TableCell>
                              </TableRow>
                            ) : coupons.map((c) => (
                              <TableRow key={c.code}>
                                <TableCell className="font-mono font-bold text-xs">{c.code}</TableCell>
                                <TableCell className="text-right">{c.count}</TableCell>
                                <TableCell className="text-right text-rose-500 font-medium">{brl(c.discount)}</TableCell>
                              </TableRow>
                            ))}
                          </TableBody>
                        </Table>
                      </CardContent>
                    </Card>
                  </div>
                </TabsContent>

                {/* ---------- CHECKOUT HEALTH ---------- */}
                <TabsContent value="checkout" className="space-y-4">
                  <div className="grid grid-cols-1 md:grid-cols-4 gap-4">
                    <StatCard title="Carrinhos Abandonados" value={abandonedCartsCount} icon={ShoppingCart} sub="No período" />
                    <StatCard title="Valor Total Abandonado" value={brl(cartTotal)} icon={DollarSign} sub="Receita não capturada" />
                    <StatCard title="Ticket Médio Abandonado" value={brl(cartAvg)} icon={TrendingUp} sub="Por carrinho" />
                    <StatCard title="Taxa de Abandono" value={`${abandonRate.toFixed(1)}%`} icon={AlertTriangle} sub="Carrinhos / (carrinhos + pedidos)" />
                  </div>

                  <Card>
                    <CardHeader className="flex flex-row items-center justify-between">
                      <div>
                        <CardTitle>Fila de Abandono</CardTitle>
                        <CardDescription>Lista completa com valores reais para recuperação</CardDescription>
                      </div>
                      <Button variant="outline" size="sm" onClick={() => exportTable(abandonedCarts, "carrinhos_abandonados")}>
                        <Download className="w-4 h-4 mr-2" /> Exportar
                      </Button>
                    </CardHeader>
                    <CardContent>
                      <Table>
                        <TableHeader>
                          <TableRow>
                            <TableHead>Cliente</TableHead>
                            <TableHead>E-mail</TableHead>
                            <TableHead>Etapa</TableHead>
                            <TableHead>Itens</TableHead>
                            <TableHead className="text-right">Valor</TableHead>
                            <TableHead>Criado</TableHead>
                          </TableRow>
                        </TableHeader>
                        <TableBody>
                          {abandonedCartsCount === 0 ? (
                            <TableRow><TableCell colSpan={6} className="text-center italic text-muted-foreground py-6">Sem carrinhos abandonados no período.</TableCell></TableRow>
                          ) : abandonedCarts.map((c) => (
                            <TableRow key={c.id}>
                              <TableCell className="max-w-[160px] truncate">{c.customer_name || "Visitante"}</TableCell>
                              <TableCell className="max-w-[200px] truncate text-xs">{c.customer_email || "—"}</TableCell>
                              <TableCell><Badge variant="outline">{c.checkout_step || "cart"}</Badge></TableCell>
                              <TableCell>{Array.isArray(c.items) ? c.items.length : 0}</TableCell>
                              <TableCell className="text-right font-medium">{brl(Number(c.total_value || 0))}</TableCell>
                              <TableCell className="text-xs text-muted-foreground">{format(parseISO(c.created_at), "dd/MM HH:mm")}</TableCell>
                            </TableRow>
                          ))}
                        </TableBody>
                      </Table>
                    </CardContent>
                  </Card>
                </TabsContent>

                {/* ---------- RFM ---------- */}
                <TabsContent value="clientes" className="space-y-4">
                  <Card>
                    <CardHeader>
                      <CardTitle className="flex items-center gap-2"><Info className="w-5 h-5 text-primary" /> O que é a Matriz RFM?</CardTitle>
                      <CardDescription className="text-sm space-y-1 pt-2">
                        <p><strong>RFM</strong> classifica clientes em 3 dimensões, com nota de 1 a 5:</p>
                        <ul className="list-disc pl-6 space-y-0.5 text-xs">
                          <li><strong>R</strong>ecency — há quantos dias o cliente fez a última compra (quanto mais recente, melhor)</li>
                          <li><strong>F</strong>requency — quantas compras fez nos últimos 12 meses</li>
                          <li><strong>M</strong>onetary — quanto gastou no período</li>
                        </ul>
                        <p className="pt-1">Cada cliente recebe scores R/F/M e cai em um segmento de ação prática.</p>
                      </CardDescription>
                    </CardHeader>
                  </Card>

                  <div className="grid grid-cols-2 md:grid-cols-4 lg:grid-cols-7 gap-3">
                    {Object.keys(SEGMENT_DESC).map((seg) => {
                      const count = (segments[seg] || []).length;
                      const active = selectedSegment === seg;
                      return (
                        <button key={seg} onClick={() => setSelectedSegment(seg)} className={cn("text-left p-3 rounded-lg border transition", active ? "border-primary bg-primary/10" : "border-border hover:border-primary/40")}>
                          <div className="text-xs font-semibold">{seg}</div>
                          <div className="text-2xl font-bold mt-1">{count}</div>
                          <div className="text-[10px] text-muted-foreground mt-1 line-clamp-2">{SEGMENT_DESC[seg]}</div>
                        </button>
                      );
                    })}
                  </div>

                  <Card>
                    <CardHeader className="flex flex-row items-center justify-between">
                      <div>
                        <CardTitle>{selectedSegment}</CardTitle>
                        <CardDescription>{SEGMENT_DESC[selectedSegment]}</CardDescription>
                      </div>
                      <Button variant="outline" size="sm" onClick={() => exportTable(segments[selectedSegment] || [], `rfm_${selectedSegment}`)}>
                        <Download className="w-4 h-4 mr-2" /> Exportar
                      </Button>
                    </CardHeader>
                    <CardContent>
                      <Table>
                        <TableHeader>
                          <TableRow>
                            <TableHead>Cliente</TableHead>
                            <TableHead>E-mail</TableHead>
                            <TableHead className="text-right">R</TableHead>
                            <TableHead className="text-right">F</TableHead>
                            <TableHead className="text-right">M</TableHead>
                            <TableHead className="text-right">Pedidos</TableHead>
                            <TableHead className="text-right">Gasto Total</TableHead>
                            <TableHead className="text-right">Última compra</TableHead>
                          </TableRow>
                        </TableHeader>
                        <TableBody>
                          {(segments[selectedSegment] || []).length === 0 ? (
                            <TableRow><TableCell colSpan={8} className="text-center italic text-muted-foreground py-6">Nenhum cliente neste segmento.</TableCell></TableRow>
                          ) : (segments[selectedSegment] || []).slice(0, 200).map((c: any) => (
                            <TableRow key={c.id}>
                              <TableCell className="max-w-[160px] truncate">{c.name || "—"}</TableCell>
                              <TableCell className="max-w-[200px] truncate text-xs">{c.email || "—"}</TableCell>
                              <TableCell className="text-right font-mono">{c.R}</TableCell>
                              <TableCell className="text-right font-mono">{c.F}</TableCell>
                              <TableCell className="text-right font-mono">{c.M}</TableCell>
                              <TableCell className="text-right">{c.count}</TableCell>
                              <TableCell className="text-right font-medium">{brl(c.total)}</TableCell>
                              <TableCell className="text-right text-xs text-muted-foreground">{c.recencyDays}d atrás</TableCell>
                            </TableRow>
                          ))}
                        </TableBody>
                      </Table>
                    </CardContent>
                  </Card>
                </TabsContent>

                {/* ---------- ESTOQUE ---------- */}
                <TabsContent value="estoque" className="space-y-4">
                  <Card>
                    <CardHeader className="flex flex-col md:flex-row items-start md:items-center justify-between gap-4">
                      <div>
                        <CardTitle>Previsão de Ruptura Inteligente</CardTitle>
                        <CardDescription>
                          Giro real calculado a partir dos pedidos dos últimos 60 dias (Magento) cruzados com o estoque atual.
                          Universo de produtos vindo do feed do Google ativo no sistema.
                        </CardDescription>
                      </div>
                      <div className="flex flex-wrap items-center gap-3 w-full md:w-auto">
                        <div className="relative w-full md:w-64">
                          <Search className="absolute left-3 top-2.5 h-4 w-4 text-muted-foreground" />
                          <Input placeholder="SKU ou nome..." className="pl-9 h-9" value={inventorySearch} onChange={(e) => setInventorySearch(e.target.value)} />
                        </div>
                        <div className="flex bg-secondary/50 rounded-lg p-1 flex-wrap">
                          {[
                            { v: "all", l: "Todos" },
                            { v: "critical", l: "Crítico", c: "text-rose-500" },
                            { v: "attention", l: "Atenção", c: "text-amber-500" },
                            { v: "high_velocity", l: "Mais Vendidos", c: "text-blue-500" },
                            { v: "no_velocity", l: "Sem Giro", c: "text-muted-foreground" },
                          ].map((f) => (
                            <Button key={f.v} variant={inventoryFilter === f.v ? "secondary" : "ghost"} size="sm" className={cn("h-7 text-[10px] uppercase font-bold", f.c)} onClick={() => setInventoryFilter(f.v)}>
                              {f.l}
                            </Button>
                          ))}
                        </div>
                      </div>
                    </CardHeader>
                    <CardContent>
                      <div className="text-xs text-muted-foreground mb-2">
                        {filteredInventory.length} produto(s) exibido(s) · {inventory.length} no catálogo total
                      </div>
                      <Table>
                        <TableHeader>
                          <TableRow>
                            <TableHead>Produto</TableHead>
                            <TableHead className="text-right">Estoque</TableHead>
                            <TableHead className="text-right">Vendas 60d</TableHead>
                            <TableHead className="text-right">Giro/dia</TableHead>
                            <TableHead className="text-right">Dias Restantes</TableHead>
                            <TableHead className="text-right">Status</TableHead>
                            <TableHead className="text-right">Ação</TableHead>
                          </TableRow>
                        </TableHeader>
                        <TableBody>
                          {filteredInventory.length === 0 ? (
                            <TableRow><TableCell colSpan={7} className="text-center py-10 text-muted-foreground italic">Nenhum produto encontrado.</TableCell></TableRow>
                          ) : filteredInventory.slice(0, 1000).map((i) => (
                            <TableRow key={i.sku}>
                              <TableCell className="font-medium">
                                <div className="flex flex-col gap-1">
                                  <div className="flex items-center gap-1.5 flex-wrap">
                                    <span className="font-bold text-xs">{i.sku}</span>
                                    {complaintMentions.get(i.sku) && (
                                      <TooltipProvider>
                                        <Tooltip>
                                          <TooltipTrigger asChild>
                                            <Badge variant="outline" className="h-4 px-1.5 text-[9px] gap-1 bg-amber-500/10 text-amber-600 border-amber-500/30 cursor-help">
                                              <MessageSquareWarning className="w-2.5 h-2.5" />
                                              Mencionado em reclamações
                                            </Badge>
                                          </TooltipTrigger>
                                          <TooltipContent className="max-w-xs text-xs">
                                            <p className="font-semibold mb-1">{complaintMentions.get(i.sku)!.count} termo(s) do nome apareceram no Reclame Aqui</p>
                                            <p className="text-muted-foreground italic line-clamp-4">"…{complaintMentions.get(i.sku)!.sample}…"</p>
                                          </TooltipContent>
                                        </Tooltip>
                                      </TooltipProvider>
                                    )}
                                  </div>
                                  {i.name && <span className="text-[10px] text-muted-foreground truncate max-w-[300px]">{i.name}</span>}
                                </div>
                              </TableCell>
                              <TableCell className="text-right">
                                {i.qty === null ? (
                                  <Badge variant="outline" className="text-[10px] bg-emerald-500/10 text-emerald-600 border-emerald-500/30">Disponível</Badge>
                                ) : i.qty > 0 ? i.qty : (
                                  <Badge variant="outline" className="text-[10px] bg-rose-500/10 text-rose-600 border-rose-500/30">Sem estoque</Badge>
                                )}
                              </TableCell>
                              <TableCell className="text-right">{i.sold60}</TableCell>
                              <TableCell className="text-right">{i.velocity}</TableCell>
                              <TableCell className="text-right">{i.velocity > 0 ? `${Math.round(i.daysLeft)} dias` : "—"}</TableCell>
                              <TableCell className="text-right">
                                <span className={cn(
                                  "px-2 py-0.5 rounded-full text-[10px] font-bold uppercase",
                                  i.velocity === 0 ? "bg-muted text-muted-foreground" :
                                  i.daysLeft < 7 ? "bg-rose-500/10 text-rose-500" :
                                  i.daysLeft < 30 ? "bg-amber-500/10 text-amber-500" : "bg-emerald-500/10 text-emerald-500"
                                )}>
                                  {i.velocity === 0 ? "Sem Giro" : i.daysLeft < 7 ? "Ruptura Crítica" : i.daysLeft < 30 ? "Atenção" : "Saudável"}
                                </span>
                              </TableCell>
                              <TableCell className="text-right">
                                <Button
                                  size="sm"
                                  variant="ghost"
                                  className="h-7 px-2 text-[10px] gap-1"
                                  onClick={() => openMonitorDialog({
                                    sku: i.sku,
                                    query: [i.name, i.description ? `Descrição longa: ${i.description}` : ""].filter(Boolean).join("\n\n"),
                                    price: i.price,
                                  })}
                                  title="Buscar preços de concorrentes para este SKU"
                                >
                                  <Search className="w-3 h-3" /> Preço
                                </Button>
                              </TableCell>
                            </TableRow>
                          ))}
                        </TableBody>
                      </Table>
                    </CardContent>
                  </Card>
                </TabsContent>

                {/* ---------- COMPETIDORES ---------- */}
                <TabsContent value="concorrentes" className="space-y-4">
                  {isAdmin && (
                    <div className="rounded-md border border-amber-500/40 bg-amber-500/10 px-3 py-2 text-xs text-amber-700 dark:text-amber-300">
                      ⚠️ <b>Google Shopping</b> usa cota paga limitada (SerpAPI) — uso recomendado: manual, 1x por semana.
                      A rotina automática diária usa a fonte gratuita <b>Mercado Livre</b>.
                    </div>
                  )}
                  <Card>
                    <CardHeader className="flex flex-col md:flex-row md:items-center md:justify-between gap-3">
                      <div className="flex items-center gap-2">
                        <Button
                          variant="ghost"
                          size="icon"
                          className="h-8 w-8"
                          onClick={() => setMonitorCollapsed((v) => !v)}
                          aria-label={monitorCollapsed ? "Expandir" : "Recolher"}
                        >
                          {monitorCollapsed ? <ChevronDown className="w-4 h-4" /> : <ChevronUp className="w-4 h-4" />}
                        </Button>
                        <div>
                          <CardTitle>Monitor de Preços</CardTitle>
                          <CardDescription>
                            Preços de concorrentes coletados via Mercado Livre (diário, gratuito) e Google Shopping (manual, SerpAPI).
                          </CardDescription>
                        </div>
                      </div>
                      <div className="flex gap-2 flex-wrap items-center">
                        <div className="relative w-full sm:w-56">
                          <Search className="absolute left-2 top-1/2 -translate-y-1/2 w-4 h-4 text-muted-foreground" />
                          <Input
                            value={monitorSearch}
                            onChange={(e) => setMonitorSearch(e.target.value)}
                            placeholder="SKU ou título…"
                            className="pl-8 h-9"
                          />
                        </div>
                        <Select value={monitorPageSize} onValueChange={setMonitorPageSize}>
                          <SelectTrigger className="w-[110px] h-9"><SelectValue /></SelectTrigger>
                          <SelectContent>
                            <SelectItem value="10">10 produtos</SelectItem>
                            <SelectItem value="50">50 produtos</SelectItem>
                            <SelectItem value="100">100 produtos</SelectItem>
                          </SelectContent>
                        </Select>
                        <Button size="sm" variant="outline" onClick={() => openMonitorDialog()} disabled={scanning} className="gap-2">
                          {scanning ? <Loader2 className="w-4 h-4 animate-spin" /> : <Search className="w-4 h-4" />} Buscar 1 produto
                        </Button>
                        <Button size="sm" variant="outline" onClick={scanGoogleShopping} disabled={scanning} className="gap-2">
                          {scanning ? <Loader2 className="w-4 h-4 animate-spin" /> : <RefreshCw className="w-4 h-4" />} Top 10
                        </Button>
                        <Button size="sm" onClick={scanTop100} disabled={scanning} className="gap-2">
                          {scanning ? <Loader2 className="w-4 h-4 animate-spin" /> : <RefreshCw className="w-4 h-4" />} Top 100 Mais Vendidos
                        </Button>
                      </div>
                    </CardHeader>
                    {!monitorCollapsed && (
                    <CardContent className="space-y-6">
                      {(() => {
                        const term = monitorSearch.trim().toLowerCase();
                        const entries = Object.entries(competitorsBySku)
                          .filter(([sku, list]) => {
                            if (!term) return true;
                            const name = String(list[0]?.product_name || "").toLowerCase();
                            return sku.toLowerCase().includes(term) || name.includes(term);
                          })
                          .sort(([a], [b]) => (a === highlightSku ? -1 : b === highlightSku ? 1 : 0))
                          .slice(0, Number(monitorPageSize) || 10);
                        if (entries.length === 0) {
                          return (
                            <div className="text-center text-muted-foreground italic py-10">
                              {Object.keys(competitorsBySku).length === 0
                                ? "Nenhum monitoramento ainda. Use “Escanear Top 10” para coletar concorrentes reais dos seus produtos mais vendidos."
                                : "Nenhum resultado para o filtro aplicado."}
                            </div>
                          );
                        }
                        return entries.map(([sku, list]) => {
                          const ourPrice = Number(list[0]?.our_price || 0);
                          const cheapest = list[0];
                          const isHL = sku === highlightSku;
                          return (
                            <div
                              key={sku}
                              id={`sku-card-${sku}`}
                              className={`border rounded-lg overflow-hidden ${isHL ? "border-primary ring-2 ring-primary/40" : "border-border"}`}
                            >
                              <div className="flex items-center justify-between bg-secondary/40 px-4 py-2">
                                <div>
                                  <div className="font-mono font-bold text-sm">{sku}</div>
                                  <div className="text-xs text-muted-foreground">{list[0].product_name}</div>
                                </div>
                                <div className="text-right text-xs">
                                  <div>Nosso preço: <strong>{brl(ourPrice)}</strong></div>
                                  <div>Menor concorrente: <strong className="text-emerald-500">{brl(Number(cheapest.competitor_price))}</strong></div>
                                </div>
                              </div>
                              <Table>
                                <TableHeader>
                                  <TableRow>
                                    <TableHead>#</TableHead>
                                    <TableHead>Concorrente</TableHead>
                                    <TableHead>Fonte</TableHead>
                                    <TableHead className="text-right">Preço</TableHead>
                                    <TableHead className="text-right">Diferença vs nós</TableHead>
                                    <TableHead className="text-right">Última verificação</TableHead>
                                    <TableHead className="text-right">Ação</TableHead>
                                  </TableRow>
                                </TableHeader>
                                <TableBody>
                                  {list.map((c, idx) => {
                                    const diff = ourPrice > 0 ? ((ourPrice - Number(c.competitor_price)) / Number(c.competitor_price)) * 100 : 0;
                                    const src = (c as any).source || "google_shopping";
                                    const isML = src === "mercado_livre";
                                    return (
                                      <TableRow key={c.id} className={idx === 0 ? "bg-emerald-500/5" : ""}>
                                        <TableCell className="font-mono text-xs">{idx + 1}</TableCell>
                                        <TableCell className="text-xs">{c.competitor_name || "—"}</TableCell>
                                        <TableCell>
                                          <span className={cn(
                                            "inline-flex items-center rounded px-1.5 py-0.5 text-[10px] font-mono border",
                                            isML
                                              ? "border-yellow-500/40 bg-yellow-500/10 text-yellow-700 dark:text-yellow-300"
                                              : "border-blue-500/40 bg-blue-500/10 text-blue-700 dark:text-blue-300"
                                          )}>
                                            {isML ? "Mercado Livre" : "Google Shopping"}
                                          </span>
                                        </TableCell>
                                        <TableCell className="text-right font-medium">{brl(Number(c.competitor_price))}</TableCell>
                                        <TableCell className={cn("text-right font-bold text-xs", diff > 0 ? "text-rose-500" : "text-emerald-500")}>
                                          {ourPrice > 0 ? `${diff > 0 ? "+" : ""}${diff.toFixed(1)}%` : "—"}
                                        </TableCell>
                                        <TableCell className="text-right text-xs text-muted-foreground">{c.last_check_at ? format(parseISO(c.last_check_at), "dd/MM HH:mm") : "—"}</TableCell>
                                        <TableCell className="text-right">
                                          <div className="flex justify-end gap-1">
                                            {c.competitor_url && (
                                              <Button variant="ghost" size="icon" className="h-8 w-8" onClick={() => openExternalProductUrl(c.competitor_url)}>
                                                <ExternalLink className="w-4 h-4" />
                                              </Button>
                                            )}
                                            <Button variant="ghost" size="icon" className="h-8 w-8 text-rose-500" onClick={() => deleteCompetitor(c.id)}>
                                              <Trash2 className="w-4 h-4" />
                                            </Button>
                                          </div>
                                        </TableCell>
                                      </TableRow>
                                    );
                                  })}
                                </TableBody>
                              </Table>
                            </div>
                          );
                        });
                      })()}
                    </CardContent>
                    )}
                  </Card>
                </TabsContent>
              </Tabs>

              {loading && (
                <div className="fixed bottom-6 right-6 bg-background border border-border rounded-lg px-4 py-2 shadow-lg flex items-center gap-2 text-sm">
                  <Loader2 className="w-4 h-4 animate-spin" /> Carregando dados…
                </div>
              )}

              <Dialog open={monitorOpen} onOpenChange={setMonitorOpen}>
                <DialogContent className="max-w-lg">
                  <DialogHeader>
                    <DialogTitle>Buscar concorrentes no Google Shopping</DialogTitle>
                    <DialogDescription>
                      Use título e descrição longa; a IA só aprova concorrentes com características, dimensões e suporte muito próximos.
                    </DialogDescription>
                  </DialogHeader>
                  <div className="space-y-3">
                    <div>
                      <Label className="text-xs">SKU</Label>
                      <Input value={monitorSku} onChange={(e) => handleMonitorSkuChange(e.target.value)} placeholder="Ex: 00237" />
                      <p className="text-[10px] text-muted-foreground mt-1">Ao digitar um SKU do catálogo, nome e preço são preenchidos automaticamente.</p>
                    </div>
                    <div>
                      <Label className="text-xs">Nome / título / descrição longa</Label>
                      <Textarea
                        value={monitorQuery}
                        onChange={(e) => setMonitorQuery(e.target.value)}
                        placeholder="Cole aqui o nome completo, título do anúncio ou descrição longa para uma busca mais precisa"
                        rows={5}
                      />
                      <div className="text-[10px] text-muted-foreground mt-1">{monitorQuery.length}/5000 caracteres</div>
                    </div>
                    <div>
                      <Label className="text-xs">Nosso preço (R$)</Label>
                      <Input type="number" step="0.01" value={monitorPrice} onChange={(e) => setMonitorPrice(Number(e.target.value))} />
                    </div>
                  </div>
                  <DialogFooter>
                    <Button variant="outline" onClick={() => setMonitorOpen(false)}>Cancelar</Button>
                    <Button onClick={submitMonitor} disabled={scanning} className="gap-2">
                      {scanning && <Loader2 className="w-4 h-4 animate-spin" />} Buscar agora
                    </Button>
                  </DialogFooter>
                </DialogContent>
              </Dialog>
    </>
  );

  if (embedded) {
    return <div className="space-y-8 animate-fade-in">{mainContent}</div>;
  }

  return (
    <div className="flex min-h-screen bg-background">
      <AppSidebar />
      <main className="flex-1 overflow-hidden">
        <div className="h-full overflow-y-auto custom-scrollbar">
          <AnimatedPage>
            <div className="container mx-auto p-4 lg:p-6 space-y-8 animate-fade-in">
              {mainContent}
            </div>
          </AnimatedPage>
        </div>
      </main>
    </div>
  );
};

export default AdvancedBIPage;
