import { notifyDataChanged, startLoading, useOnDataChanged } from "@/lib/data-refresh";
import { useState, useEffect, useMemo, useCallback } from "react";
import { runJob } from "@/components/DashboardHeader";
import { edgeErrorMessage } from "@/lib/edgeError";
import { supabase } from "@/integrations/supabase/client";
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
import { cn } from "@/lib/utils";
import { openExternalProductUrl } from "@/lib/external-links";
import { toast } from "sonner";
import {
  XAxis, YAxis, CartesianGrid, Tooltip as RechartsTooltip, ResponsiveContainer, AreaChart, Area
} from "recharts";
import { Badge } from "@/components/ui/badge";
import { useCouponPerformance } from "@/hooks/useCouponPerformance";
import { useAbandonedCartsPeriod } from "@/hooks/useAbandonedCartsPeriod";
import { useComplaintProductMentions } from "@/hooks/useComplaintProductMentions";
import CouponReportPanel from "@/components/CouponReportPanel";

import { RfmMatrixPanel } from "@/components/bi/RfmMatrixPanel";
import { PredictiveInventoryPanel } from "@/components/bi/PredictiveInventoryPanel";
import { PriceMonitorPanel } from "@/components/bi/PriceMonitorPanel";

const MONTHS_LIST = [
  "Janeiro", "Fevereiro", "Março", "Abril", "Maio", "Junho",
  "Julho", "Agosto", "Setembro", "Outubro", "Novembro", "Dezembro"
];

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

  const [globalMonth, setGlobalMonth] = useState<string>((new Date().getMonth() + 1).toString());
  const [globalYear, setGlobalYear] = useState<string>(new Date().getFullYear().toString());

  const date = useMemo(() => {
    const m = parseInt(globalMonth) - 1;
    const y = parseInt(globalYear);
    return {
      from: startOfMonth(new Date(y, m, 1)),
      to: endOfMonth(new Date(y, m, 1)),
    };
  }, [globalMonth, globalYear]);

  const [loading, setLoading] = useState(false);
  const [syncing, setSyncing] = useState(false);
  const [scanning, setScanning] = useState(false);
  const [inventorySearch, setInventorySearch] = useState("");
  const [inventoryFilter, setInventoryFilter] = useState("all");

  const [sellerNames, setSellerNames] = useState<string[]>([]);
  const [sellerCoupons, setSellerCoupons] = useState<string[]>([]);
  const [isAdmin, setIsAdmin] = useState(false);

  const [vitals, setVitals] = useState({ gross: 0, net: 0, ticket: 0, orders: 0, abandonRate: 0, conversionRate: 2.4 });
  const [chartData, setChartData] = useState<any[]>([]);
  const [inventory, setInventory] = useState<any[]>([]);
  const [competitors, setCompetitors] = useState<any[]>([]);
  const [rfmCustomers, setRfmCustomers] = useState<any[]>([]);
  const [selectedSegment, setSelectedSegment] = useState<string>("Campeões");

  const [highlightSku, setHighlightSku] = useState<string>("");
  const [monitorCollapsed, setMonitorCollapsed] = useState<boolean>(true);
  const [monitorPageSize, setMonitorPageSize] = useState<string>("10");
  const [monitorSearch, setMonitorSearch] = useState<string>("");

  const { mentions: complaintMentions } = useComplaintProductMentions(200);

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

  const { raw: abandonedCarts, count: abandonedCartsCount, totalValue: cartTotal, avgValue: cartAvg } = useAbandonedCartsPeriod({
    source: "magento",
    from: startOfDay(date.from),
    to: endOfDay(date.to),
  });

  const { data: coupons } = useCouponPerformance({
    from: startOfDay(date.from),
    to: endOfDay(date.to),
    allowedCoupons: isAdmin ? null : (sellerCoupons.length > 0 ? sellerCoupons : null),
  });

  const magentoDirectFetch = async (endpoint: string, params: string) => {
    // O token do Magento fica só no servidor: a consulta passa pelo proxy somente-leitura (função magento-proxy).
    const { data, error } = await supabase.functions.invoke("magento-proxy", { body: { path: endpoint, query: params } });
    if (error) throw new Error(await edgeErrorMessage(error));
    if (data?.error) throw new Error(data.error);
    return data;
  };

  const fetchAuditoria = useCallback(async () => {
    if (!date?.from || !date?.to) return;
    setLoading(startLoading());
    try {
      const fromStr = startOfDay(date.from).toISOString();
      const toStr = endOfDay(date.to).toISOString();
      
      let orders: any[] = [];
      try {
        const params = `searchCriteria[filter_groups][0][filters][0][field]=created_at&searchCriteria[filter_groups][0][filters][0][value]=${fromStr}&searchCriteria[filter_groups][0][filters][0][condition_type]=gteq&searchCriteria[filter_groups][1][filters][0][field]=created_at&searchCriteria[filter_groups][1][filters][0][value]=${toStr}&searchCriteria[filter_groups][1][filters][0][condition_type]=lteq`;
        const magentoData = await magentoDirectFetch("/rest/V1/orders", params);
        orders = (magentoData.items || []).map((i: any) => ({
          total_amount: i.base_grand_total,
          discount_amount: i.discount_amount,
          order_date: i.created_at,
          coupon_code: i.coupon_code
        }));
      } catch (e) {
        console.warn("Fallback para base de dados local:", e);
        orders = await fetchAll(() =>
          supabase.from("magento_orders").select("*").gte("order_date", fromStr).lte("order_date", toStr)
        );
      }
      
      const net = orders.reduce((a: number, o: any) => a + Number(o.total_amount || 0), 0);
      const discounts = orders.reduce((a: number, o: any) => a + Math.abs(Number(o.discount_amount || 0)), 0);
      const gross = net + discounts;
      const totalOrders = orders.length;
      setVitals({ gross, net, ticket: totalOrders > 0 ? net / totalOrders : 0, orders: totalOrders, abandonRate: 0, conversionRate: 2.4 });
      
      const daily: Record<string, number> = {};
      orders.forEach((o: any) => {
        const d = format(parseISO(o.order_date), "dd/MM");
        daily[d] = (daily[d] || 0) + Number(o.total_amount || 0);
      });
      setChartData(Object.entries(daily).map(([name, value]) => ({ name, value })).sort((a, b) => {
        const [da, ma] = a.name.split('/');
        const [db, mb] = b.name.split('/');
        return new Date(2000, Number(ma) - 1, Number(da)).getTime() - new Date(2000, Number(mb) - 1, Number(db)).getTime();
      }));
    } catch (error: any) {
      console.error(error);
      toast.error("Erro ao carregar dados do BI: " + error.message);
    } finally {
      setLoading(false);
    }
  }, [date]);

  const fetchRFM = useCallback(async () => {
    setLoading(startLoading());
    try {
      const fromStr = startOfDay(date.from).toISOString();
      const toStr = endOfDay(date.to).toISOString();
      
      let allOrders: any[] = [];
      try {
        const params = `searchCriteria[filter_groups][0][filters][0][field]=created_at&searchCriteria[filter_groups][0][filters][0][value]=${fromStr}&searchCriteria[filter_groups][0][filters][0][condition_type]=gteq`;
        const magentoData = await magentoDirectFetch("/rest/V1/orders", params);
        allOrders = (magentoData.items || []).map((i: any) => ({
          customer_id: i.customer_id,
          customer_email: i.customer_email,
          customer_name: `${i.customer_firstname || ''} ${i.customer_lastname || ''}`.trim(),
          total_amount: i.base_grand_total,
          order_date: i.created_at
        }));
      } catch (e) {
        console.warn("Fallback para RFM local:", e);
        allOrders = await fetchAll(() =>
          supabase.from("magento_orders").select("customer_id,customer_email,customer_name,total_amount,order_date").gte("order_date", fromStr).lte("order_date", toStr)
        );
      }
      
      const refDate = endOfDay(date.to);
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
        const recDays = Math.max(0, differenceInDays(refDate, new Date(c.last)));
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
  }, [date]);

  const fetchEstoque = useCallback(async () => {
    setLoading(startLoading());
    try {
      const fromStr = startOfDay(date.from).toISOString().split("T")[0];
      const toStr = endOfDay(date.to).toISOString().split("T")[0];
      const periodDays = differenceInDays(date.to, date.from) + 1;

      let inv: any[] = [];
      try {
        const magentoData = await magentoDirectFetch("/rest/V1/stockItems", "searchCriteria[pageSize]=200");
        inv = (magentoData.items || []).map((i: any) => ({
          sku: i.sku || String(i.item_id),
          qty: i.qty,
          product_name: i.name || `Produto #${i.item_id}`,
          is_in_stock: i.is_in_stock
        }));
      } catch (e) {
        console.warn("Fallback para Estoque local:", e);
        inv = await fetchAll(() => supabase.from("magento_inventory").select("sku,qty,product_name,is_in_stock"));
      }

      const [feed, reports] = await Promise.all([
        fetchAll(() => supabase.from("google_feed_products").select("product_id,title,price,availability,image_link,link,description")),
        fetchAll(() => supabase.from("magento_product_reports").select("sku,name,sold_count,revenue,report_date").gte("report_date", fromStr).lte("report_date", toStr)),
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
        const soldPeriod = sold[sku] || 0;
        const velocity = soldPeriod / (periodDays || 30);
        const effectiveQty = invQty > 0 ? invQty : (isInStock ? 30 : 0);
        const daysLeft = velocity > 0 ? effectiveQty / velocity : 0;
        return {
          sku,
          name: f.title || i.product_name || reportName[sku] || "",
          description: f.description || "",
          qty,
          inStock: isInStock,
          velocity: Number(velocity.toFixed(2)),
          soldPeriod,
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
  }, [date]);

  const fetchConcorrentes = useCallback(async () => {
    setLoading(startLoading());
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
    return fetchAuditoria();
  }, [activeTab, fetchAuditoria, fetchRFM, fetchEstoque, fetchConcorrentes]);

  useEffect(() => {
    fetchData();
  }, [fetchData]);
  useOnDataChanged(fetchData);

  const handleSync = async () => {
    setSyncing(true);
    try {
      let failure: string | undefined;
      await runJob({
        label: "Pedidos Magento",
        fn: "magento-sync-orders",
        body: { startDate: format(date.from, "yyyy-MM-dd"), endDate: format(date.to, "yyyy-MM-dd"), currentPage: 1, maxPages: 1 },
        paginate: (data, prev) => data?.hasMore && data?.nextPage ? { ...prev, currentPage: data.nextPage } : null,
      }, (patch) => { if (patch.status === "error") failure = patch.message; });
      if (failure) throw new Error(failure);
      toast.success("Sincronização concluída");
      notifyDataChanged("sync");
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Falha na sincronização");
    } finally {
      setSyncing(false);
    }
  };

  const exportTable = (data: any[], fileName: string) => {
    if (!data || data.length === 0) return;
    const headers = Object.keys(data[0]);
    const csvContent = [
      headers.join(","),
      ...data.map(row => headers.map(h => `"${String(row[h] || "").replace(/"/g, '""')}"`).join(","))
    ].join("\n");
    const blob = new Blob([csvContent], { type: "text/csv;charset=utf-8;" });
    const link = document.createElement("a");
    const url = URL.createObjectURL(blob);
    link.setAttribute("href", url);
    link.setAttribute("download", `${fileName}.csv`);
    link.style.visibility = "hidden";
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
  };

  const deleteCompetitor = async (id: string) => {
    if (!confirm("Excluir este monitoramento?")) return;
    const { error } = await supabase.from("magento_competitor_prices").delete().eq("id", id);
    if (error) toast.error("Erro ao remover");
    else { toast.success("Removido"); fetchData(); }
  };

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

  const scanGoogleShopping = async () => {
    setScanning(true);
    try {
      const targets = await buildBestSellerTargets(10);
      if (targets.length === 0) {
        toast.error("Sem produtos mais vendidos para escanear. Sincronize o Magento primeiro.");
        return;
      }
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

  const [monitorOpen, setMonitorOpen] = useState(false);
  const [monitorSku, setMonitorSku] = useState("");
  const [monitorQuery, setMonitorQuery] = useState("");
  const [monitorPrice, setMonitorPrice] = useState<number>(0);

  const openMonitorDialog = (preset?: { sku?: string; query?: string; price?: number }) => {
    setMonitorSku(preset?.sku || "");
    setMonitorQuery(preset?.query || "");
    const cash = preset?.price ? Number((preset.price * 0.9).toFixed(2)) : 0;
    setMonitorPrice(cash);
    setMonitorOpen(true);
  };

  const scanTop100 = async () => {
    setScanning(true);
    try {
      const targets = await buildBestSellerTargets(100);
      if (targets.length === 0) {
        toast.error("Sem produtos mais vendidos para escanear.");
        return;
      }
      let dispatched = 0;
      for (let i = 0; i < targets.length; i += 10) {
        const chunk = targets.slice(i, i + 10);
        const { error } = await supabase.functions.invoke("monitor-shopping-prices", {
          body: { items: chunk, background: true },
        });
        if (error) throw error;
        dispatched += chunk.length;
      }
      toast.success(`Top ${dispatched} disparados em segundo plano. Os resultados aparecem na aba Concorrentes conforme processados.`);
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
      if (inventoryFilter === "critical")
        return i.soldPeriod > 0 && (i.qty === 0 || (i.daysLeft > 0 && i.daysLeft < 14));
      if (inventoryFilter === "attention")
        return i.soldPeriod > 0 && i.daysLeft >= 14 && i.daysLeft < 45;
      if (inventoryFilter === "high_velocity") return i.soldPeriod > 0;
      if (inventoryFilter === "no_velocity") return i.soldPeriod === 0;
      return true;
    }).sort((a, b) => {
      if (b.soldPeriod !== a.soldPeriod) return b.soldPeriod - a.soldPeriod;
      return a.daysLeft - b.daysLeft;
    });
  }, [inventory, inventorySearch, inventoryFilter]);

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
            <Select value={globalMonth} onValueChange={setGlobalMonth}>
              <SelectTrigger className="w-[130px]">
                <SelectValue placeholder="Mês" />
              </SelectTrigger>
              <SelectContent>
                {MONTHS_LIST.map((m, i) => (
                  <SelectItem key={i + 1} value={(i + 1).toString()}>
                    {m}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
            <Select value={globalYear} onValueChange={setGlobalYear}>
              <SelectTrigger className="w-[100px]">
                <SelectValue placeholder="Ano" />
              </SelectTrigger>
              <SelectContent>
                {[2023, 2024, 2025, 2026].map((y) => (
                  <SelectItem key={y} value={y.toString()}>
                    {y}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
            <Button onClick={handleSync} disabled={syncing} className="gap-2 bg-primary hover:bg-primary/90">
              {syncing ? <Loader2 className="w-4 h-4 animate-spin" /> : <Activity className="w-4 h-4" />}
              Sincronizar Magento
            </Button>
          </div>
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
          <StatCard title="Taxa de Conversão" value="2.4%" icon={Activity} sub="Visitas vs Compras (Estimado)" />
        </div>
      )}

      <Tabs value={activeTab} onValueChange={setActiveTab} className="space-y-4">
        {!embedded && (
          <TabsList className="grid w-full grid-cols-2 lg:grid-cols-5 h-auto">
            <TabsTrigger value="auditoria">Auditoria de Cupons</TabsTrigger>
            <TabsTrigger value="checkout">Checkout Health</TabsTrigger>
            <TabsTrigger value="clientes">Matriz RFM</TabsTrigger>
            <TabsTrigger value="estoque">Estoque Preditivo</TabsTrigger>
            <TabsTrigger value="concorrentes">Monitor de Margens</TabsTrigger>
          </TabsList>
        )}

        {/* ---------- AUDITORIA DE CUPONS ---------- */}
        <TabsContent value="auditoria" className="space-y-4">
          <CouponReportPanel globalMonth={globalMonth} globalYear={globalYear} hideFilters={true} />
          
          <div className="grid grid-cols-1 lg:grid-cols-3 gap-6 mt-6">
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
          <Card>
            <CardHeader className="flex flex-row items-center justify-between pb-2">
              <div className="space-y-1">
                <CardTitle>Checkout Health & Carrinhos Abandonados</CardTitle>
                <CardDescription>Visão geral de perdas no checkout do período</CardDescription>
              </div>
              <Button onClick={handleSync} disabled={syncing} size="sm" variant="outline" className="gap-2">
                <RefreshCw className={cn("w-4 h-4", syncing && "animate-spin")} />
                Sincronizar Carrinhos
              </Button>
            </CardHeader>
            <CardContent>
              <div className="grid grid-cols-1 md:grid-cols-3 gap-4 mb-6">
                <StatCard title="Carrinhos Abandonados" value={abandonedCartsCount.toString()} icon={ShoppingCart} sub="No período selecionado" />
                <StatCard title="Valor Total Retido" value={brl(cartTotal)} icon={DollarSign} sub="Receita potencial perdida" />
                <StatCard title="Ticket Médio Abandonado" value={brl(cartAvg)} icon={TrendingUp} sub="Por carrinho" />
              </div>
              <div className="rounded-md border">
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead>Data</TableHead>
                      <TableHead>Cliente</TableHead>
                      <TableHead>E-mail</TableHead>
                      <TableHead className="text-right">Valor</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {!abandonedCarts || abandonedCarts.length === 0 ? (
                      <TableRow>
                        <TableCell colSpan={4} className="text-center py-6 text-muted-foreground">Nenhum carrinho abandonado encontrado no período.</TableCell>
                      </TableRow>
                    ) : (
                      abandonedCarts.map((cart: any) => (
                        <TableRow key={cart.id}>
                          <TableCell>{(cart.updatedAt || cart.createdAt) ? format(new Date((cart.updatedAt || cart.createdAt) as string), "dd/MM/yyyy HH:mm") : "—"}</TableCell>
                          <TableCell>{cart.customerName || "Visitante"}</TableCell>
                          <TableCell>{cart.customerEmail || "—"}</TableCell>
                          <TableCell className="text-right text-destructive font-semibold">{brl(cart.totalValue)}</TableCell>
                        </TableRow>
                      ))
                    )}
                  </TableBody>
                </Table>
              </div>
            </CardContent>
          </Card>
        </TabsContent>

        {/* ---------- MATRIZ RFM ---------- */}
        <TabsContent value="clientes" className="space-y-4">
          <RfmMatrixPanel
            segments={segments}
            selectedSegment={selectedSegment}
            setSelectedSegment={setSelectedSegment}
            SEGMENT_DESC={SEGMENT_DESC}
            exportTable={exportTable}
            brl={brl}
          />
        </TabsContent>

        {/* ---------- ESTOQUE PREDITIVO ---------- */}
        <TabsContent value="estoque" className="space-y-4">
          <PredictiveInventoryPanel
            inventory={inventory}
            filteredInventory={filteredInventory}
            inventorySearch={inventorySearch}
            setInventorySearch={setInventorySearch}
            inventoryFilter={inventoryFilter}
            setInventoryFilter={setInventoryFilter}
            complaintMentions={complaintMentions}
            openMonitorDialog={openMonitorDialog}
          />
        </TabsContent>

        {/* ---------- MONITOR DE MARGENS ---------- */}
        <TabsContent value="concorrentes" className="space-y-4">
          {isAdmin && (
            <div className="rounded-md border border-amber-500/40 bg-amber-500/10 px-3 py-2 text-xs text-amber-700 dark:text-amber-300 mb-4">
              ⚠️ <b>Google Shopping</b> usa cota paga limitada (SerpAPI) — uso recomendado: manual, 1x por semana.
              A rotina automática diária usa a fonte gratuita <b>Mercado Livre</b>.
            </div>
          )}
          <PriceMonitorPanel
            isAdmin={isAdmin}
            monitorCollapsed={monitorCollapsed}
            setMonitorCollapsed={setMonitorCollapsed}
            monitorSearch={monitorSearch}
            setMonitorSearch={setMonitorSearch}
            monitorPageSize={monitorPageSize}
            setMonitorPageSize={setMonitorPageSize}
            openMonitorDialog={openMonitorDialog}
            scanning={scanning}
            scanGoogleShopping={scanGoogleShopping}
            scanTop100={scanTop100}
            competitorsBySku={competitorsBySku}
            highlightSku={highlightSku}
            brl={brl}
            format={format}
            parseISO={parseISO}
            openExternalProductUrl={openExternalProductUrl}
            deleteCompetitor={deleteCompetitor}
          />
        </TabsContent>
      </Tabs>
    </>
  );

  if (embedded) {
    return mainContent;
  }

  return (
    <div className="p-3 sm:p-6 lg:p-8 overflow-auto">
      <AnimatedPage>
        {mainContent}
      </AnimatedPage>
    </div>
  );
};

export default AdvancedBIPage;
