import { notifyDataChanged, startLoading, useOnDataChanged } from "@/lib/data-refresh";
import { useState, useMemo, useEffect } from "react";
import { magentoResultFailure } from "@/lib/magento-result";
import { edgeErrorMessage } from "@/lib/edgeError";
import { supabase } from "@/integrations/supabase/client";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Button } from "@/components/ui/button";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { toast } from "@/hooks/use-toast";
import { motion } from "framer-motion";
import { 
  BarChart3, 
  Package, 
  TrendingUp, 
  AlertTriangle, 
  RefreshCw, 
  Loader2, 
  Brain,
  History,
  ShoppingCart,
  Users,
  Search,
  ArrowUpRight,
  ArrowDownRight,
  Clock,
  CheckCircle,
  DollarSign,
  Download,
  Filter,
  FileText,
  Mail,
  Zap,
  LayoutGrid,
  CreditCard,
  Monitor,
  MessageCircle,
  Undo2
} from "lucide-react";
import {
  AreaChart, Area, BarChart, Bar, ResponsiveContainer, XAxis, YAxis, Tooltip, CartesianGrid, PieChart, Pie, Cell, LineChart, Line, Legend
} from "recharts";
import EcommerceHealth from "./EcommerceHealth";
import AdvancedBIPage from "@/pages/AdvancedBIPage";
import { Input } from "./ui/input";
import { format, startOfMonth, endOfMonth } from "date-fns";
import { ptBR } from "date-fns/locale";

const COLORS = ["#0ea5e9", "#f43f5e", "#10b981", "#f59e0b", "#8b5cf6", "#ec4899"];

const EcommerceDashboard = ({ initialTab = "health" }: { initialTab?: string }) => {
  const [activeTab, setActiveTab] = useState(initialTab);
  const [syncing, setSyncing] = useState(false);
  const [analyzing, setAnalyzing] = useState(false);
  const [orders, setOrders] = useState<any[]>([]);
  const [forecasts, setForecasts] = useState<any[]>([]);
  const [searchTerms, setSearchTerms] = useState<any[]>([]);
  
  const [productReports, setProductReports] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  
  const [filterYear, setFilterYear] = useState(new Date().getFullYear());
  const [filterMonth, setFilterMonth] = useState(new Date().getMonth());
  const [filterDay, setFilterMonthDay] = useState<string>("all");
  const [abandonedCustomerType, setAbandonedCustomerType] = useState<"all" | "registered" | "guest">("all");
  const [cartMinTotal, setCartMinTotal] = useState<string>("");
  const [cartMaxTotal, setCartMaxTotal] = useState<string>("");
  const [skuFilter, setSkuFilter] = useState("");

  // New metric states
  const [recoveredCartsCount, setRecoveredCartsCount] = useState(0);
  const [recoveredCartsValue, setRecoveredCartsValue] = useState(0);
  const [whatsappProposalsCount, setWhatsappProposalsCount] = useState(0);
  const [pdvTotalSales, setPdvTotalSales] = useState(0);
  const [pdvDiscountTotal, setPdvDiscountTotal] = useState(0);

  const fetchDashboardData = async () => {
    setLoading(startLoading());
    try {
      const monthStr = String(filterMonth + 1).padStart(2, '0');
      let startDateStr = `${filterYear}-${monthStr}-01`;
      const lastDay = new Date(filterYear, filterMonth + 1, 0).getDate();
      let endDateStr = `${filterYear}-${monthStr}-${String(lastDay).padStart(2, '0')}`;
      
      if (filterDay !== "all") {
        const day = String(filterDay).padStart(2, '0');
        const month = String(filterMonth + 1).padStart(2, '0');
        startDateStr = `${filterYear}-${month}-${day}`;
        endDateStr = `${filterYear}-${month}-${day}`;
      }

      const [ordersRes, forecastsRes, searchRes, prodRes, salesRes, recoveredRes, whatsappRes, pdvRes, discountRes] = await Promise.all([
        supabase.from("magento_orders").select("*").gte("order_date", `${startDateStr}T00:00:00`).lte("order_date", `${endDateStr}T23:59:59`).order("order_date", { ascending: false }),
        supabase.from("ecommerce_ai_forecasts").select("*"),
        supabase.from("magento_search_terms").select("*").gte("report_date", startDateStr).lte("report_date", endDateStr).order("uses_count", { ascending: false }).limit(20),
        supabase.from("magento_product_reports").select("*").gte("report_date", startDateStr).lte("report_date", endDateStr),
        supabase.from("sales_orders").select("*").gte("data_pedido", startDateStr).lte("data_pedido", endDateStr),
        // Recovered carts
        supabase.from("abandoned_carts").select("id, recovered_value, recovered_at").eq("recovery_status", "recovered").gte("recovered_at", `${startDateStr}T00:00:00`).lte("recovered_at", `${endDateStr}T23:59:59`),
        // WhatsApp proposals sent
        supabase.from("whatsapp_messages").select("id").eq("direction", "outbound").eq("context_type", "abandoned_cart").gte("created_at", `${startDateStr}T00:00:00`).lte("created_at", `${endDateStr}T23:59:59`),
        // PDV orders total
        supabase.from("pdv_pedidos_assistidos").select("id, valor_total, status").gte("created_at", `${startDateStr}T00:00:00`).lte("created_at", `${endDateStr}T23:59:59`),
        // PDV discount authorizations
        supabase.from("pdv_discount_authorizations").select("id, original_price, discounted_price, status").eq("status", "approved").gte("created_at", `${startDateStr}T00:00:00`).lte("created_at", `${endDateStr}T23:59:59`),
      ]);

      if (ordersRes.data) {
        let combined = [...ordersRes.data];
        if (salesRes.data) {
          const sheetsSales = salesRes.data.filter(s => 
            String(s.numero_pedido).startsWith("SHEET-") || 
            String(s.canal).toLowerCase().includes("sheet") ||
            String(s.categoria).toLowerCase().includes("planilha")
          ).map(s => ({
            id: s.id,
            increment_id: s.numero_pedido,
            customer_name: s.cliente || "Cliente Sheets",
            total_amount: s.valor_total || s.valor_sem_frete || 0,
            status: s.status || "complete",
            order_date: s.data_pedido,
            source_platform: "Google Sheets",
            payment_method: s.forma_pagto || "N/A"
          }));
          combined = [...combined, ...sheetsSales].sort((a,b) => new Date(b.order_date).getTime() - new Date(a.order_date).getTime());
        }
        setOrders(combined);
      }
      
      if (forecastsRes.data) setForecasts(forecastsRes.data);
      if (searchRes.data) setSearchTerms(searchRes.data);
      if (prodRes.data) setProductReports(prodRes.data);

      // Set recovered carts metrics
      const recoveredData = recoveredRes.data || [];
      setRecoveredCartsCount(recoveredData.length);
      setRecoveredCartsValue(recoveredData.reduce((acc, c) => acc + Number(c.recovered_value || 0), 0));

      // Set WhatsApp proposals count
      setWhatsappProposalsCount((whatsappRes.data || []).length);

      // Set PDV metrics
      const pdvData = pdvRes.data || [];
      setPdvTotalSales(pdvData.reduce((acc, p) => acc + Number(p.valor_total || 0), 0));

      const discountData = discountRes.data || [];
      setPdvDiscountTotal(discountData.reduce((acc, d) => acc + (Number(d.original_price || 0) - Number(d.discounted_price || 0)), 0));
    } catch (err: any) {
      toast({ title: "Erro ao carregar dados", description: err.message, variant: "destructive" });
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchDashboardData();
  }, [filterYear, filterMonth, filterDay]);
  useOnDataChanged(fetchDashboardData);

  const syncMagento = async () => {
    setSyncing(true);
    let totalSynced = 0;
    
    try {
      const monthStr = String(filterMonth + 1).padStart(2, '0');
      const startDate = `${filterYear}-${monthStr}-01`;
      const lastDay = new Date(filterYear, filterMonth + 1, 0).getDate();
      const endDate = `${filterYear}-${monthStr}-${String(lastDay).padStart(2, '0')}`;

      // O catálogo é sincronizado pela própria magento-products; o resultado
      // aqui é descartado. Uma falha nela não deve impedir a sincronização de
      // pedidos/carrinhos.
      supabase.functions.invoke("magento-products", {
        body: { fetchAll: true, pageSize: 1000 }
      }).catch((e) => console.warn("[sync] magento-products falhou (não bloqueia):", e));

      const { data, error } = await supabase.functions.invoke("magento-sync", {
        body: {
          startDate,
          endDate,
          syncOrders: true,
          syncQuotes: true
        }
      });

      if (error) throw new Error(await edgeErrorMessage(error));
      const failure = magentoResultFailure(data);
      if (failure) throw new Error(await edgeErrorMessage({ message: failure }));
      if (data?.cached) {
        toast({ title: "Dados já atualizados", description: data.message });
        notifyDataChanged("sync");
        return;
      }
      totalSynced = data.ordersCount || 0;

      toast({ 
        title: "Sincronização concluída", 
        description: `${totalSynced} pedidos e ${data.quotesCount || 0} carrinhos atualizados para o período selecionado.${data.warning ? ` Aviso: ${data.warning}` : ""}` 
      });
      
      notifyDataChanged("sync");
    } catch (err: any) {
      toast({ title: "Erro na sincronização", description: err.message, variant: "destructive" });
    } finally {
      setSyncing(false);
    }
  };


  const runAiAnalysis = async () => {
    setAnalyzing(true);
    try {
      const { data: { session } } = await supabase.auth.getSession();
      const healthData = await supabase.functions.invoke("magento-products", {
        body: { page: 1, pageSize: 100 },
        headers: { Authorization: `Bearer ${session?.access_token}` },
      });

      const { data, error } = await supabase.functions.invoke("ecommerce-ai-analysis", {
        body: { 
          orders: orders.slice(0, 200), 
          inventory: healthData.data?.products?.slice(0, 100) || [],
          settings: { forecast_days: 30 }
        }
      });

      if (error) throw error;
      
      if (data.forecasts) {
        for (const f of data.forecasts) {
          await supabase.from("ecommerce_ai_forecasts").upsert(f, { onConflict: 'sku' });
        }
      }
      
      toast({ title: "Análise IA Concluída", description: "Previsões de demanda atualizadas." });
      fetchDashboardData();
    } catch (err: any) {
      toast({ title: "Erro na análise IA", description: err.message, variant: "destructive" });
    } finally {
      setAnalyzing(false);
    }
  };

  const totalSales = useMemo(() => orders.reduce((acc, o) => acc + Number(o.total_amount), 0), [orders]);
  const avgOrderValue = useMemo(() => orders.length > 0 ? totalSales / orders.length : 0, [orders, totalSales]);

  const salesChartData = useMemo(() => {
    const daily: Record<string, number> = {};
    orders.forEach(o => {
      const d = o.order_date.split("T")[0];
      daily[d] = (daily[d] || 0) + Number(o.total_amount);
    });
    return Object.entries(daily)
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([date, value]) => ({ date, value }));
  }, [orders]);

  const filteredForecasts = useMemo(() => {
    if (!skuFilter) return forecasts;
    const s = skuFilter.toLowerCase();
    return forecasts.filter(f => f.sku.toLowerCase().includes(s));
  }, [forecasts, skuFilter]);

  return (
    <div className="space-y-6">
      <div className="flex flex-col xl:flex-row gap-4 justify-between items-stretch xl:items-center bg-card p-4 rounded-xl border border-border">
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 flex-1">
          <div className="flex flex-col gap-1.5">
            <label className="text-[10px] font-mono font-bold text-muted-foreground uppercase tracking-widest px-1">Mês de Análise</label>
            <select 
              value={filterMonth}
              onChange={(e) => setFilterMonth(Number(e.target.value))}
              className="w-full px-3 py-2 bg-secondary/50 border border-border rounded-lg text-xs font-mono focus:ring-1 focus:ring-primary outline-none transition-all"
            >
              {["Janeiro", "Fevereiro", "Março", "Abril", "Maio", "Junho", "Julho", "Agosto", "Setembro", "Outubro", "Novembro", "Dezembro"].map((m, i) => (
                <option key={i} value={i}>{m}</option>
              ))}
            </select>
          </div>
          <div className="flex flex-col gap-1.5">
            <label className="text-[10px] font-mono font-bold text-muted-foreground uppercase tracking-widest px-1">Ano</label>
            <select 
              value={filterYear}
              onChange={(e) => setFilterYear(Number(e.target.value))}
              className="w-full px-3 py-2 bg-secondary/50 border border-border rounded-lg text-xs font-mono focus:ring-1 focus:ring-primary outline-none transition-all"
            >
              {[2024, 2025, 2026].map(y => (
                <option key={y} value={y}>{y}</option>
              ))}
            </select>
          </div>
        </div>

        <div className="flex flex-col sm:flex-row gap-2 mt-2 xl:mt-0">
          <Button onClick={syncMagento} disabled={syncing} variant="outline" size="sm" className="gap-2 w-full sm:w-auto justify-center">
            {syncing ? <Loader2 className="w-4 h-4 animate-spin" /> : <RefreshCw className="w-4 h-4" />}
            <span className="truncate">Sincronizar Magento</span>
          </Button>
          <Button onClick={runAiAnalysis} disabled={analyzing} size="sm" className="gap-2 w-full sm:w-auto justify-center bg-gradient-to-r from-violet-600 to-indigo-600">
            {analyzing ? <Loader2 className="w-4 h-4 animate-spin" /> : <Brain className="w-4 h-4" />}
            <span className="truncate">Análise IA</span>
          </Button>
        </div>
      </div>

      {/* New Metric Cards Row */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <Card className="border-emerald-500/20">
          <CardContent className="p-4">
            <div className="flex items-center gap-3">
              <div className="p-2.5 rounded-lg bg-emerald-500/10">
                <Undo2 className="w-5 h-5 text-emerald-500" />
              </div>
              <div>
                <p className="text-[10px] font-mono uppercase tracking-wider text-muted-foreground">Carrinhos Recuperados</p>
                <p className="text-xl font-bold font-mono text-emerald-500">{recoveredCartsCount}</p>
                <p className="text-[10px] text-muted-foreground">
                  {recoveredCartsValue.toLocaleString("pt-BR", { style: "currency", currency: "BRL" })} recuperados
                </p>
              </div>
            </div>
          </CardContent>
        </Card>

        <Card className="border-blue-500/20">
          <CardContent className="p-4">
            <div className="flex items-center gap-3">
              <div className="p-2.5 rounded-lg bg-blue-500/10">
                <MessageCircle className="w-5 h-5 text-blue-500" />
              </div>
              <div>
                <p className="text-[10px] font-mono uppercase tracking-wider text-muted-foreground">Propostas WhatsApp</p>
                <p className="text-xl font-bold font-mono text-blue-500">{whatsappProposalsCount}</p>
                <p className="text-[10px] text-muted-foreground">mensagens de recuperação enviadas</p>
              </div>
            </div>
          </CardContent>
        </Card>

        <Card className="border-primary/20">
          <CardContent className="p-4">
            <div className="flex items-center gap-3">
              <div className="p-2.5 rounded-lg bg-primary/10">
                <DollarSign className="w-5 h-5 text-primary" />
              </div>
              <div>
                <p className="text-[10px] font-mono uppercase tracking-wider text-muted-foreground">Vendas PDV</p>
                <p className="text-xl font-bold font-mono text-primary">
                  {pdvTotalSales.toLocaleString("pt-BR", { style: "currency", currency: "BRL" })}
                </p>
                <p className="text-[10px] text-muted-foreground">total de pedidos assistidos</p>
              </div>
            </div>
          </CardContent>
        </Card>

        <Card className="border-amber-500/20">
          <CardContent className="p-4">
            <div className="flex items-center gap-3">
              <div className="p-2.5 rounded-lg bg-amber-500/10">
                <AlertTriangle className="w-5 h-5 text-amber-500" />
              </div>
              <div>
                <p className="text-[10px] font-mono uppercase tracking-wider text-muted-foreground">Descontos Aplicados (PDV)</p>
                <p className="text-xl font-bold font-mono text-amber-500">
                  {pdvDiscountTotal.toLocaleString("pt-BR", { style: "currency", currency: "BRL" })}
                </p>
                <p className="text-[10px] text-muted-foreground">total de descontos autorizados</p>
              </div>
            </div>
          </CardContent>
        </Card>
      </div>

      <Tabs value={activeTab} onValueChange={setActiveTab}>
        <TabsList className="bg-secondary/50 border border-border">
          <TabsTrigger value="health" className="gap-2">
            <TrendingUp className="w-4 h-4" /> E-commerce Health
          </TabsTrigger>
          <TabsTrigger value="ruptura" className="gap-2">
            <AlertTriangle className="w-4 h-4 text-amber-500" /> Auditoria Ruptura
          </TabsTrigger>
          <TabsTrigger value="overview" className="gap-2">
            <BarChart3 className="w-4 h-4" /> Visão Geral
          </TabsTrigger>
        </TabsList>

        <TabsContent value="health" className="space-y-6 animate-in fade-in duration-500">
          <EcommerceHealth initialMonth={filterMonth} initialYear={filterYear} />
        </TabsContent>

        <TabsContent value="ruptura" className="space-y-6 animate-in fade-in duration-500">
           <AdvancedBIPage key={`ruptura-${filterMonth}-${filterYear}`} embedded initialTab="estoque" />
        </TabsContent>

        <TabsContent value="overview" className="space-y-6 animate-in fade-in duration-500">
          {(() => {
            const statusStats = orders.reduce((acc: any, o) => {
              const status = o.status || 'other';
              acc[status] = (acc[status] || 0) + 1;
              return acc;
            }, {});

            const platformStats = orders.reduce((acc: any, o) => {
              const platform = o.source_platform || 'Site';
              acc[platform] = (acc[platform] || 0) + 1;
              return acc;
            }, {});

            const paymentStats = orders.reduce((acc: any, o) => {
              const method = o.payment_method || 'N/A';
              acc[method] = (acc[method] || 0) + 1;
              return acc;
            }, {});

            return (
              <div className="space-y-6">
                <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-4">
                  <Card>
                    <CardContent className="p-6">
                      <p className="text-sm font-medium text-muted-foreground">Vendas Faturadas</p>
                      <div className="text-2xl font-bold text-emerald-500">
                        {totalSales.toLocaleString("pt-BR", {
                          style: "currency",
                          currency: "BRL",
                        })}
                      </div>
                      <p className="text-[10px] text-muted-foreground mt-1">{orders.length} pedidos no período</p>
                    </CardContent>
                  </Card>
                  <Card>
                    <CardContent className="p-6">
                      <p className="text-sm font-medium text-muted-foreground">Status do Pedido</p>
                      <div className="mt-2 space-y-1">
                        {Object.entries(statusStats).map(([status, count]: [string, any]) => (
                          <div key={status} className="flex justify-between text-xs capitalize">
                            <span className="text-muted-foreground">{status}</span>
                            <span className="font-bold">{count}</span>
                          </div>
                        ))}
                      </div>
                    </CardContent>
                  </Card>
                  <Card>
                    <CardContent className="p-6">
                      <p className="text-sm font-medium text-muted-foreground">Plataforma</p>
                      <div className="mt-2 space-y-1">
                        {Object.entries(platformStats).map(([platform, count]: [string, any]) => (
                          <div key={platform} className="flex justify-between text-xs">
                            <span className="text-muted-foreground">{platform}</span>
                            <span className="font-bold">{count}</span>
                          </div>
                        ))}
                      </div>
                    </CardContent>
                  </Card>
                  <Card>
                    <CardContent className="p-6">
                      <p className="text-sm font-medium text-muted-foreground">Método de pagamento</p>
                      <div className="mt-2 space-y-1 overflow-auto max-h-24">
                        {Object.entries(paymentStats).map(([method, count]: [string, any]) => (
                          <div key={method} className="flex justify-between text-xs">
                            <span className="text-muted-foreground truncate max-w-[100px]">{method}</span>
                            <span className="font-bold">{count}</span>
                          </div>
                        ))}
                      </div>
                    </CardContent>
                  </Card>
                </div>

                <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
                  <Card className="lg:col-span-2">
                    <CardHeader>
                      <CardTitle className="text-sm font-mono uppercase tracking-wider">Desempenho de Vendas (Diário)</CardTitle>
                    </CardHeader>
                    <CardContent>
                      <div className="h-[300px]">
                        <ResponsiveContainer width="100%" height="100%">
                          <AreaChart data={salesChartData}>
                            <defs>
                              <linearGradient id="colorSales" x1="0" y1="0" x2="0" y2="1">
                                <stop offset="5%" stopColor="#3b82f6" stopOpacity={0.3}/>
                                <stop offset="95%" stopColor="#3b82f6" stopOpacity={0}/>
                              </linearGradient>
                            </defs>
                            <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="#374151" />
                            <XAxis dataKey="date" stroke="#94a3b8" fontSize={10} />
                            <YAxis stroke="#94a3b8" fontSize={10} tickFormatter={(v) => `R$${v}`} />
                            <Tooltip contentStyle={{ backgroundColor: '#1e293b', border: 'none', borderRadius: '8px', color: '#f8fafc' }} />
                            <Area type="monotone" dataKey="value" stroke="#3b82f6" fillOpacity={1} fill="url(#colorSales)" strokeWidth={2} />
                          </AreaChart>
                        </ResponsiveContainer>
                      </div>
                    </CardContent>
                  </Card>

                  <Card>
                    <CardHeader>
                      <CardTitle className="text-sm font-mono uppercase tracking-wider flex items-center gap-2">
                         <LayoutGrid className="w-4 h-4" /> Distribuição por Canal
                      </CardTitle>
                    </CardHeader>
                    <CardContent className="h-[300px]">
                       <ResponsiveContainer width="100%" height="100%">
                          <PieChart>
                            <Pie
                              data={Object.entries(platformStats).map(([name, value]) => ({ name, value }))}
                              cx="50%"
                              cy="50%"
                              innerRadius={60}
                              outerRadius={80}
                              paddingAngle={5}
                              dataKey="value"
                            >
                              {Object.entries(platformStats).map((_, index) => (
                                <Cell key={`cell-${index}`} fill={COLORS[index % COLORS.length]} />
                              ))}
                            </Pie>
                            <Tooltip contentStyle={{ backgroundColor: '#1e293b', border: 'none', borderRadius: '8px' }} />
                            <Legend />
                          </PieChart>
                       </ResponsiveContainer>
                    </CardContent>
                  </Card>
                </div>

                <Card>
                  <CardHeader>
                    <CardTitle className="text-sm font-mono uppercase tracking-wider">Últimos Pedidos Detalhados</CardTitle>
                  </CardHeader>
                  <CardContent>
                    <Table>
                      <TableHeader>
                        <TableRow>
                          <TableHead className="text-xs font-mono">Pedido</TableHead>
                          <TableHead className="text-xs font-mono">Plataforma</TableHead>
                          <TableHead className="text-xs font-mono">Pagamento</TableHead>
                          <TableHead className="text-xs font-mono">Status</TableHead>
                          <TableHead className="text-xs font-mono text-right">Total</TableHead>
                        </TableRow>
                      </TableHeader>
                      <TableBody>
                        {orders.slice(0, 10).map(order => (
                          <TableRow key={order.id}>
                            <TableCell>
                              <div className="font-bold text-xs">{order.customer_name}</div>
                              <div className="text-[10px] text-muted-foreground">#{order.increment_id}</div>
                            </TableCell>
                            <TableCell className="text-xs">{order.source_platform || 'Site'}</TableCell>
                            <TableCell className="text-xs">{order.payment_method || 'N/A'}</TableCell>
                            <TableCell>
                               <span className={`px-2 py-0.5 rounded-full text-[10px] font-bold ${
                                 order.status === 'complete' || order.status === 'processing' ? 'bg-emerald-500/10 text-emerald-500' : 'bg-orange-500/10 text-orange-500'
                               }`}>
                                 {order.status}
                               </span>
                            </TableCell>
                            <TableCell className="text-right font-mono text-xs font-bold">R$ {Number(order.total_amount).toFixed(2)}</TableCell>
                          </TableRow>
                        ))}
                      </TableBody>
                    </Table>
                  </CardContent>
                </Card>
              </div>
            );
          })()}
        </TabsContent>
      </Tabs>
    </div>
  );
};

export default EcommerceDashboard;
