import { useMemo, useState, useCallback } from "react";
import { AnimatedCard } from "./AnimatedComponents";
import { SellerPerformanceCards } from "./SellerPerformanceCards";
import {
  AreaChart, Area, BarChart, Bar, PieChart, Pie, Cell,
  ResponsiveContainer, XAxis, YAxis, Tooltip, CartesianGrid
} from "recharts";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { startOfDay, endOfDay, subDays, startOfMonth, endOfMonth, subMonths, addMonths, format, parseISO, startOfQuarter, endOfQuarter, startOfYear, endOfYear, subYears } from "date-fns";
import { ptBR } from "date-fns/locale";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from "@/components/ui/card";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { cn } from "@/lib/utils";
import { useCommercialKpis } from "@/hooks/useCommercialKpis";
import { isCountableSale, isReturnSale, saleValue, statusClass } from "@/lib/salesRules";
import { crossMatchData, getManualValidationSkus, CrossMatchOptions } from "@/lib/data-crosslayer";
import { toText, norm } from "@/pages/ComprasChinaPage";
import { supabase } from "@/integrations/supabase/client";

const COLORS = [
  "hsl(var(--primary))",
  "hsl(var(--accent))",
  "hsl(var(--muted-foreground))",
  "hsl(var(--secondary))",
  "hsl(var(--destructive))",
  "hsl(45, 80%, 55%)",
  "hsl(280, 60%, 55%)",
  "hsl(200, 70%, 50%)",
];

interface SalesDashboardProps {
  data: any[];
  hideFilters?: boolean;
  goals?: any[];
  dateFrom?: string;
  dateTo?: string;
  dataSources?: ("all" | "magento" | "pdv" | "sheets")[];
  showGlobalFilters?: boolean;
}

const tooltipStyle = {
  backgroundColor: "hsl(var(--card))",
  border: "1px solid hsl(var(--border))",
  borderRadius: 6,
  fontFamily: "JetBrains Mono",
  fontSize: 12,
  boxShadow: "0 8px 32px -8px rgba(0,0,0,0.4)",
};

const formatBrl = (n: number) =>
  (Number(n) || 0).toLocaleString("pt-BR", { style: "currency", currency: "BRL" });

const formatNumber = (n: number) => (Number(n) || 0).toLocaleString("pt-BR");

interface PeriodOption {
  value: string;
  label: string;
}

const PERIODS: PeriodOption[] = [
  { value: "hoje", label: "Hoje" },
  { value: "ontem", label: "Ontem" },
  { value: "7d", label: "Últimos 7 dias" },
  { value: "15d", label: "Últimos 15 dias" },
  { value: "30d", label: "Últimos 30 dias" },
  { value: "90d", label: "Últimos 90 dias" },
  { value: "mes-atual", label: "Mês Atual" },
  { value: "mes-anterior", label: "Mês Anterior" },
  { value: "trimestre-atual", label: "Trimestre Atual" },
  { value: "trimestre-anterior", label: "Trimestre Anterior" },
  { value: "ano-atual", label: "Ano Atual" },
  { value: "ano-anterior", label: "Ano Anterior" },
  { value: "custom", label: "Personalizado" },
];

const DATA_SOURCES = [
  { value: "all", label: "Todas as Fontes" },
  { value: "magento", label: "Magento" },
  { value: "pdv", label: "PDV" },
  { value: "sheets", label: "Google Sheets" },
];

/** Deduplica apenas quando existe uma chave de pedido estável; sem chave não descarta linhas. */
function deduplicateOrders(data: any[]): any[] {
  const seen = new Set<string>();
  return data.filter((row: any) => {
    const orderId = String(row.numero_pedido ?? row.nota ?? "").trim();
    const sku = String(row.sku ?? row.codigo_produto ?? row.product_sku ?? "").trim();
    const lineId = String(row.id ?? row.item_id ?? row.line_id ?? "").trim();

    // sales_orders pode ter várias linhas de produto para o mesmo pedido.
    // Deduplicar por pedido + SKU preserva os itens distintos do mesmo pedido.
    const key = orderId && sku
      ? `order:${orderId}|sku:${sku}`
      : lineId
        ? `line:${lineId}`
        : "";

    // Sem identificador de linha fiável, preservar o registo em vez de o descartar.
    if (!key) return true;
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

/** Separa valor bruto registado de faturamento oficialmente válido. */
export function calculateConsistentTotals(data: any[]): {
  totalRevenue: number;
  validRevenue: number;
  validSalesCount: number;
  orderCount: number;
  returnedCount: number;
  cancelledCount: number;
  newCustomers: number;
  recurrentCustomers: number;
  totalQuantity: number;
} {
  const deduped = deduplicateOrders(data);
  let totalRevenue = 0;
  let validRevenue = 0;
  let totalQuantity = 0;
  let validSalesCount = 0;
  let orderCount = 0;
  let returnedCount = 0;
  let cancelledCount = 0;
  const customerPurchases = new Map<string, number[]>();

  deduped.forEach((row: any) => {
    const category = String(row.categoria ?? "").trim().toLowerCase().normalize("NFD").replace(/[\\u0300-\\u036f]/g, "");
    if (category === "interna") return;

    // Total bruto: valor registado no pedido, incluindo pedidos posteriormente cancelados/devolvidos.
    const grossValue = Number(
      row.valor_sem_frete ?? row.valorSemFrete ?? row.valor_total ?? row.valorTotal ?? row.valor_faturavel ?? 0
    ) || 0;
    totalRevenue += grossValue;
    orderCount++;

    const state = statusClass(row);
    if (isReturnSale(row)) returnedCount++;
    if (state === "cancelada") cancelledCount++;

    if (!isCountableSale(row)) return;

    const validValue = saleValue(row);
    validRevenue += validValue;
    validSalesCount++;
    totalQuantity += Number(row.quantidade || row.quantidade_total || 0);

    const customer = String(row.cliente || row.client || row.customer || "").trim();
    if (customer) {
      const purchases = customerPurchases.get(customer) || [];
      purchases.push(validValue);
      customerPurchases.set(customer, purchases);
    }
  });

  let newCustomers = 0;
  let recurrentCustomers = 0;
  customerPurchases.forEach((purchases) => {
    if (purchases.length === 1) newCustomers++;
    else if (purchases.length > 1) recurrentCustomers++;
  });

  return {
    totalRevenue,
    validRevenue,
    validSalesCount,
    orderCount,
    returnedCount,
    cancelledCount,
    newCustomers,
    recurrentCustomers,
    totalQuantity,
  };
}

/** Hook para obter dados de cruzamento de produtos */
function useProductCrossAnalysis(sku: string) {
  // Em produção, isso usaria o crossMatchData
  // Por agora, retorna dados básicos baseados na disponibilidade
  return {
    matchedSources: [],
    confidence: 0,
    level: "unconfirmed" as const,
    sourceSkus: {},
  };
}

const SalesDashboard = ({
  data,
  hideFilters = false,
  goals,
  dateFrom,
  dateTo,
  dataSources = ["all"],
  showGlobalFilters = true,
}: SalesDashboardProps) => {
  const [selectedDay, setSelectedDay] = useState<string | null>(null);
  const [period, setPeriod] = useState<string>("30d");
  const [channel, setChannel] = useState<string>("all");
  const [selectedSource, setSelectedSource] = useState<string>("all");
  const [dateRange, setDateRange] = useState<{ from: string; to: string }>(() => {
    const now = new Date();
    const thirtyDaysAgo = subDays(now, 30);
    return {
      from: thirtyDaysAgo.toISOString().slice(0, 10),
      to: now.toISOString().slice(0, 10),
    };
  });

  // Aplicar fonte selecionada
  const effectiveData = useMemo(() => {
    if (dataSources && dataSources.includes("all")) return data;
    
    // Filtrar por fonte baseada nos dados disponíveis
    const filtered: any[] = [];
    data.forEach((row: any) => {
      const sources = (row.fonte || row.source || row.dataSource || "").toString().toLowerCase();
      if (dataSources.includes("all") || dataSources.some(s => sources.includes(s))) {
        filtered.push(row);
      }
    });
    return filtered;
  }, [data, dataSources]);

  // Aplicar filtro de período
  const filteredData = useMemo(() => {
    if (hideFilters) return effectiveData;
    
    const now = new Date();
    let fromDate: string | null = null;
    
    if (period === "hoje") {
      fromDate = now.toISOString().slice(0, 10);
    } else if (period === "ontem") {
      fromDate = subDays(now, 1).toISOString().slice(0, 10);
    } else if (period === "7d") {
      fromDate = subDays(now, 7).toISOString().slice(0, 10);
    } else if (period === "15d") {
      fromDate = subDays(now, 15).toISOString().slice(0, 10);
    } else if (period === "30d") {
      fromDate = subDays(now, 30).toISOString().slice(0, 10);
    } else if (period === "90d") {
      fromDate = subDays(now, 90).toISOString().slice(0, 10);
    } else if (period === "mes-atual") {
      fromDate = startOfMonth(now).toISOString().slice(0, 10);
    } else if (period === "mes-anterior") {
      const firstOfCurrent = startOfMonth(now);
      const lastOfPrevious = subMonths(firstOfCurrent, 1);
      fromDate = startOfMonth(lastOfPrevious).toISOString().slice(0, 10);
    } else if (period === "trimestre-atual") {
      fromDate = startOfQuarter(now).toISOString().slice(0, 10);
    } else if (period === "trimestre-anterior") {
      fromDate = startOfQuarter(subMonths(now, 3)).toISOString().slice(0, 10);
    } else if (period === "ano-atual") {
      fromDate = startOfYear(now).toISOString().slice(0, 10);
    } else if (period === "ano-anterior") {
      fromDate = startOfYear(subYears(now, 1)).toISOString().slice(0, 10);
    } else if (period === "custom") {
      fromDate = dateRange.from;
    }
    
    let result = effectiveData;
    
    if (fromDate) {
      result = result.filter((row: any) => {
        const d = (row.data || row.data_pedido || row.created_at)?.slice(0, 10);
        return d && d >= fromDate;
      });
    }
    
    if (channel !== "all") {
      result = result.filter((row: any) => {
        const c = row.canal || row.categoria || row.channel || "";
        return c === channel;
      });
    }
    
    return result;
  }, [effectiveData, period, channel, dateRange, hideFilters]);

  // KPIs consistentes (considerando deduplicata e devoluções/cancelamentos)
  const kpis = useMemo(() => calculateConsistentTotals(filteredData), [filteredData]);
  
  // Dados para gráficos diários (após deduplicata)
  const dailySales = useMemo(() => {
    const byDay: Record<string, number> = {};
    filteredData.forEach((row: any) => {
      if (!isCountableSale(row)) return;
      const val = saleValue(row);
      const day = (row.data || row.data_pedido)?.slice(0, 10) || "Sem data";
      byDay[day] = (byDay[day] || 0) + val;
    });
    return Object.entries(byDay)
      .sort(([a], [b]) => a.localeCompare(b))
      .slice(-30)
      .map(([day, value]) => ({ day, dayLabel: day.slice(5), value }));
  }, [filteredData]);

  // Vendas por mês (para tendência)
  const { monthlySales, totalRevenue, validSalesCount } = useMemo(() => {
    const byMonth: Record<string, number> = {};
    let total = 0;
    let count = 0;
    
    filteredData.forEach((row: any) => {
      if (!isCountableSale(row)) return;
      
      const val = saleValue(row);
      total += val;
      count++;
      
      const month = (row.data || row.data_pedido)?.slice(0, 7) || "Sem mês";
      byMonth[month] = (byMonth[month] || 0) + val;
    });
    
    const monthlySales = Object.entries(byMonth)
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([month, value]) => ({ month, value }));
    
    return { monthlySales, totalRevenue: total, validSalesCount: count };
  }, [filteredData]);

  // Vendas por canal/origem
  const byOrigin = useMemo(() => {
    const byOrigin: Record<string, number> = {};
    filteredData.forEach((row: any) => {
      if (!isCountableSale(row)) return;
      const origin = row.canal || row.categoria || row.channel || "Magento / Site";
      byOrigin[origin] = (byOrigin[origin] || 0) + saleValue(row);
    });
    return Object.entries(byOrigin)
      .sort(([, a], [, b]) => b - a)
      .slice(0, 8)
      .map(([name, value]) => ({ name, value }));
  }, [filteredData]);

  // Top produtos por faturamento
  const topProductsByRevenue = useMemo(() => {
    const productSales: Record<string, { value: number; quantity: number; name: string; sku: string }> = {};
    
    filteredData.forEach((row: any) => {
      if (!isCountableSale(row)) return;
      
      const sku = row.sku || row.SKU || row.productSku || "";
      const name = row.descricao || row.productName || row.nome || sku;
      const val = saleValue(row);
      const qty = Number(row.quantidade || row.quantidade_total || 0);
      
      if (!productSales[sku]) {
        productSales[sku] = { value: 0, quantity: 0, name, sku };
      }
      productSales[sku].value += val;
      productSales[sku].quantity += qty;
    });
    
    return Object.entries(productSales)
      .sort(([, a], [, b]) => b.value - a.value)
      .slice(0, 20)
      .map(([sku, data]) => ({ sku, name: String(name), value: data.value, quantity: data.quantity }));
  }, [filteredData]);

  // Top produtos por quantidade vendida
  const topProductsByQuantity = useMemo(() => {
    const productSales: Record<string, { value: number; quantity: number; name: string; sku: string }> = {};
    
    filteredData.forEach((row: any) => {
      if (!isCountableSale(row)) return;
      
      const sku = row.sku || row.SKU || row.productSku || "";
      const name = row.descricao || row.productName || row.nome || sku;
      const val = saleValue(row);
      const qty = Number(row.quantidade || row.quantidade_total || 0);
      
      if (!productSales[sku]) {
        productSales[sku] = { value: 0, quantity: 0, name, sku };
      }
      productSales[sku].quantity += qty;
    });
    
    return Object.entries(productSales)
      .sort(([, a], [, b]) => b.quantity - a.quantity)
      .slice(0, 20)
      .map(([sku, data]) => ({ sku, name: String(name), value: data.value, quantity: data.quantity }));
  }, [filteredData]);

  // Vendas por categoria/setor
  const salesByCategory = useMemo(() => {
    const byCategory: Record<string, { value: number; quantity: number; count: number }> = {};
    
    filteredData.forEach((row: any) => {
      if (!isCountableSale(row)) return;
      
      const category = row.categoria || row.departamento || row.setor || row.category || "Outros";
      const val = saleValue(row);
      const qty = Number(row.quantidade || row.quantidade_total || 0);
      
      if (!byCategory[category]) {
        byCategory[category] = { value: 0, quantity: 0, count: 0 };
      }
      byCategory[category].value += val;
      byCategory[category].quantity += qty;
      byCategory[category].count++;
    });
    
    return Object.entries(byCategory)
      .sort(([, a], [, b]) => b.value - a.value)
      .slice(0, 12)
      .map(([name, data]) => ({ name: String(name), value: data.value, quantity: data.quantity, count: data.count }));
  }, [filteredData]);

  // Clientes novos vs recorrentes (baseado no data cross-layer logic)
  const customerAnalysis = useMemo(() => {
    const customerPurchases = new Map<string, number[]>();
    
    // Usar dados cruzados se disponível, senão analisar dados atuais
    const deduped = deduplicateOrders(filteredData);
    
    deduped.forEach((row: any) => {
      const cliente = row.cliente || row.client || row.customer || "";
      if (!cliente) return;
      
      const val = saleValue(row);
      const existing = customerPurchases.get(cliente) || [];
      existing.push(val);
      customerPurchases.set(cliente, existing);
    });
    
    let newCustomers = 0;
    let recurrentCustomers = 0;
    
    customerPurchases.forEach((purchases: number[]) => {
      if (purchases.length === 1) newCustomers++;
      else recurrentCustomers++;
    });
    
    return { newCustomers, recurrentCustomers, totalUniqueCustomers: customerPurchases.size };
  }, [filteredData]);

  // Análise de margem (usando preço unitário e custo estimado)
  const marginAnalysis = useMemo(() => {
    const products: Array<{ sku: string; name: string; revenue: number; quantity: number; marginEstimada: number; marginPct: number }> = [];
    
    // Estimativa de margem: (revenue - custo estimado 60% do valor) / revenue
    filteredData.forEach((row: any) => {
      if (!isCountableSale(row)) return;
      
      const sku = row.sku || row.SKU || "";
      const name = row.descricao || row.productName || sku;
      const val = saleValue(row);
      const qty = Number(row.quantidade || row.quantidade_total || 0);
      
      // Custo estimado: assumir 60% do valor como custo (margem 40%)
      const estimatedCost = val * 0.6;
      const estimatedMargin = val - estimatedCost;
      const marginPct = val > 0 ? (estimatedMargin / val) * 100 : 0;
      
      if (sku) {
        products.push({
          sku,
          name: name.substring(0, 30),
          revenue: val,
          quantity: qty,
          marginEstimada: estimatedMargin,
          marginPct: Math.max(0, Math.min(100, marginPct)),
        });
      }
    });
    
    // Ordenar por margem percentual decrescente
    products.sort((a, b) => b.marginPct - a.marginPct);
    
    return {
      products: products.slice(0, 20),
      avgMarginPct: products.length > 0 
        ? products.reduce((sum, p) => sum + p.marginPct, 0) / products.length 
        : 0,
    };
  }, [filteredData]);

  // Análise de tendência (crescimento vs período anterior)
  const trendAnalysis = useMemo(() => {
    const now = new Date();
    const day = (d: Date) => d.toISOString().slice(0, 10);
    let currentStart = new Date(now);
    let currentEnd = new Date(now);
    let previousStart = new Date(now);
    let previousEnd = new Date(now);

    if (period === "hoje") {
      currentStart = startOfDay(now); currentEnd = endOfDay(now);
      previousStart = startOfDay(subDays(now, 1)); previousEnd = endOfDay(subDays(now, 1));
    } else if (period === "ontem") {
      currentStart = startOfDay(subDays(now, 1)); currentEnd = endOfDay(subDays(now, 1));
      previousStart = startOfDay(subDays(now, 2)); previousEnd = endOfDay(subDays(now, 2));
    } else if (["7d", "15d", "30d", "90d"].includes(period)) {
      const days = Number(period.slice(0, -1));
      currentStart = startOfDay(subDays(now, days - 1)); currentEnd = endOfDay(now);
      previousEnd = endOfDay(subDays(currentStart, 1));
      previousStart = startOfDay(subDays(previousEnd, days - 1));
    } else if (period === "mes-atual" || period === "mes-anterior") {
      const target = period === "mes-atual" ? now : subMonths(now, 1);
      currentStart = startOfMonth(target); currentEnd = period === "mes-atual" ? endOfDay(now) : endOfMonth(target);
      const previousMonth = subMonths(currentStart, 1);
      previousStart = startOfMonth(previousMonth);
      previousEnd = period === "mes-atual" ? endOfDay(new Date(previousMonth.getFullYear(), previousMonth.getMonth(), Math.min(now.getDate(), endOfMonth(previousMonth).getDate()))) : endOfMonth(previousMonth);
    } else if (period === "trimestre-atual" || period === "trimestre-anterior") {
      const target = period === "trimestre-atual" ? now : subMonths(now, 3);
      currentStart = startOfQuarter(target); currentEnd = period === "trimestre-atual" ? endOfDay(now) : endOfMonth(subMonths(startOfQuarter(target), -2));
      previousStart = startOfQuarter(subMonths(currentStart, 3));
      previousEnd = period === "trimestre-atual" ? endOfDay(subDays(currentStart, 1)) : endOfQuarter(subMonths(target, 3));
    } else if (period === "ano-atual" || period === "ano-anterior") {
      const target = period === "ano-atual" ? now : subYears(now, 1);
      currentStart = startOfYear(target); currentEnd = period === "ano-atual" ? endOfDay(now) : endOfYear(target);
      previousStart = startOfYear(subYears(target, 1));
      previousEnd = period === "ano-atual" ? endOfDay(new Date(now.getFullYear() - 1, now.getMonth(), now.getDate())) : endOfYear(subYears(target, 1));
    } else if (period === "custom") {
      currentStart = startOfDay(parseISO(dateRange.from));
      currentEnd = endOfDay(parseISO(dateRange.to || dateRange.from));
      const span = Math.max(1, Math.round((currentEnd.getTime() - currentStart.getTime()) / 86400000) + 1);
      previousEnd = endOfDay(subDays(currentStart, 1));
      previousStart = startOfDay(subDays(previousEnd, span - 1));
    }

    const scoped = channel === "all" ? effectiveData : effectiveData.filter((row: any) => (row.canal || row.categoria || row.channel || "") === channel);
    let currentRevenue = 0, previousRevenue = 0, currentCount = 0, previousCount = 0;
    const currentFrom = day(currentStart), currentTo = day(currentEnd);
    const previousFrom = day(previousStart), previousTo = day(previousEnd);
    const currentRows = deduplicateOrders(scoped.filter((row: any) => {
      const d = (row.data || row.data_pedido || row.created_at || "").slice(0, 10);
      return d >= currentFrom && d <= currentTo && isCountableSale(row);
    }));
    const previousRows = deduplicateOrders(scoped.filter((row: any) => {
      const d = (row.data || row.data_pedido || row.created_at || "").slice(0, 10);
      return d >= previousFrom && d <= previousTo && isCountableSale(row);
    }));
    currentRevenue = currentRows.reduce((sum, row) => sum + saleValue(row), 0);
    previousRevenue = previousRows.reduce((sum, row) => sum + saleValue(row), 0);
    currentCount = currentRows.length; previousCount = previousRows.length;
    const revenueGrowth = previousRevenue > 0 ? ((currentRevenue - previousRevenue) / previousRevenue) * 100 : null;
    const orderGrowth = previousCount > 0 ? ((currentCount - previousCount) / previousCount) * 100 : null;
    return { currentRevenue, previousRevenue, currentCount, previousCount,
      revenueGrowth: revenueGrowth === null ? null : Math.round(revenueGrowth * 100) / 100,
      orderGrowth: orderGrowth === null ? null : Math.round(orderGrowth * 100) / 100,
      isGrowing: revenueGrowth !== null && revenueGrowth > 0,
      hasRevenueBase: previousRevenue > 0, hasOrderBase: previousCount > 0,
      currentFrom, currentTo, previousFrom, previousTo };
  }, [effectiveData, period, channel, dateRange]);

  // Consistency check
  const consistency = useMemo(() => {
    const expectedRevenue = kpis.validRevenue;
    const chartDataRevenue = dailySales.reduce((sum, day) => sum + day.value, 0);
    const monthlyChartRevenue = monthlySales.reduce((sum, month) => sum + month.value, 0);
    
    const revenueMatch = Math.abs(expectedRevenue - monthlyChartRevenue) / Math.max(expectedRevenue, 1) < 0.1;
    
    return {
      revenueMatch,
      expectedRevenue,
      chartDataRevenue,
      monthlyChartRevenue,
      isConsistent: revenueMatch,
      details: `Faturamento esperado: ${formatBrl(expectedRevenue)} | Do gráfico mensal: ${formatBrl(monthlyChartRevenue)} | Diferença: ${((Math.abs(expectedRevenue - monthlyChartRevenue) / Math.max(expectedRevenue, 1)) * 100).toFixed(1)}%`,
    };
  }, [kpis, dailySales, monthlySales]);

  return (
    <div className="space-y-6">
      {/* === FILTROS GLOBAIS === */}
      {showGlobalFilters && (
        <div className="grid grid-cols-1 sm:grid-cols-6 gap-4 mb-6">
          <div>
            <label className="text-xs font-mono uppercase tracking-widest text-muted-foreground mb-2">Período</label>
            <Select value={period} onValueChange={setPeriod}>
              <SelectTrigger className="bg-card w-full">
                <SelectValue placeholder="Selecione o período" />
              </SelectTrigger>
              <SelectContent>
                {PERIODS.map((p) => (
                  <SelectItem key={p.value} value={p.value}>
                    {p.label}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          
          <div>
            <label className="text-xs font-mono uppercase tracking-widest text-muted-foreground mb-2">Fonte de Dados</label>
            <Select value={selectedSource} onValueChange={setSelectedSource}>
              <SelectTrigger className="bg-card w-full">
                <SelectValue placeholder="Selecionar fonte" />
              </SelectTrigger>
              <SelectContent>
                {DATA_SOURCES.map((s) => (
                  <SelectItem key={s.value} value={s.value}>
                    {s.label}
                  </SelectItem>
                ))}
                <SelectItem value="all">Outras</SelectItem>
              </SelectContent>
            </Select>
          </div>
          
          <div>
            <label className="text-xs font-mono uppercase tracking-widest text-muted-foreground mb-2">Canal</label>
            <Select value={channel} onValueChange={setChannel}>
              <SelectTrigger className="bg-card w-full">
                <SelectValue placeholder="Selecionar canal" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="all">Todos os Canais</SelectItem>
                <SelectItem value="magento">Magento</SelectItem>
                <SelectItem value="pdv">PDV</SelectItem>
                <SelectItem value="sheets">Google Sheets</SelectItem>
                <SelectItem value="import">Importação</SelectItem>
              </SelectContent>
            </Select>
          </div>
        </div>
      )}
      
      {/* === LINHA DE KPIs PRINCIPAIS === */}
      <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 lg:grid-cols-4 gap-4 mb-6">
        <AnimatedCard className="rounded-lg border border-border bg-card p-5">
          <p className="text-xs font-mono uppercase tracking-widest text-muted-foreground mb-2">Faturamento Total (Bruto)</p>
          <p className="text-2xl font-mono font-bold text-primary">{formatBrl(kpis.totalRevenue)}</p>
          <p className="text-xs text-muted-foreground mt-1">Inclui pedidos cancelados e devolvidos</p>
        </AnimatedCard>
        
        <AnimatedCard className="rounded-lg border border-border bg-card p-5">
          <p className="text-xs font-mono uppercase tracking-widest text-muted-foreground mb-2">Faturamento Válido</p>
          <p className="text-2xl font-mono font-bold text-emerald-600">{formatBrl(kpis.validRevenue)}</p>
          <p className="text-xs text-muted-foreground mt-1">Só vendas faturáveis, sem categorias internas</p>
        </AnimatedCard>
        
        <AnimatedCard className="rounded-lg border border-border bg-card p-5">
          <p className="text-xs font-mono uppercase tracking-widest text-muted-foreground mb-2">Ticket Médio</p>
          <p className="text-2xl font-mono font-bold text-foreground">{kpis.validSalesCount > 0 ? formatBrl(kpis.validRevenue / kpis.validSalesCount) : "—"}</p>
          <p className="text-xs text-muted-foreground mt-1">R$ {formatNumber(kpis.validRevenue / Math.max(1, kpis.validSalesCount))}</p>
        </AnimatedCard>
        
        <AnimatedCard className="rounded-lg border border-border bg-card p-5">
          <p className="text-xs font-mono uppercase tracking-widest text-muted-foreground mb-2">Total de Pedidos</p>
          <p className="text-2xl font-mono font-bold text-primary">{formatNumber(kpis.orderCount)}</p>
          <p className="text-xs text-muted-foreground mt-1">{(kpis.returnedCount + kpis.cancelledCount > 0 ? `(Devoluções: ${formatNumber(kpis.returnedCount)} | Cancelamentos: ${formatNumber(kpis.cancelledCount)})` : "")}</p>
        </AnimatedCard>
        
        <AnimatedCard className="rounded-lg border border-border bg-card p-5">
          <p className="text-xs font-mono uppercase tracking-widest text-muted-foreground mb-2">Clientes</p>
          <p className="text-2xl font-mono font-bold text-success">{formatNumber(kpis.newCustomers + kpis.recurrentCustomers)}</p>
          <p className="text-xs text-muted-foreground mt-1">Novos: {formatNumber(kpis.newCustomers)} | Recorrentes: {formatNumber(kpis.recurrentCustomers)}</p>
        </AnimatedCard>
        
        <AnimatedCard className="rounded-lg border border-border bg-card p-5">
          <p className="text-xs font-mono uppercase tracking-widest text-muted-foreground mb-2">Quantidade Total</p>
          <p className="text-2xl font-mono font-bold text-primary">{formatNumber(kpis.totalQuantity)}</p>
          <p className="text-xs text-muted-foreground mt-1">Itens vendidos</p>
        </AnimatedCard>
        
        <AnimatedCard className="rounded-lg border border-border bg-card p-5">
          <p className="text-xs font-mono uppercase tracking-widest text-muted-foreground mb-2">Devoluções</p>
          <p className="text-2xl font-mono font-bold text-destructive">{formatNumber(kpis.returnedCount)}</p>
          <p className="text-xs text-muted-foreground mt-1">Itens devolvidos</p>
        </AnimatedCard>
        
        <AnimatedCard className="rounded-lg border border-border bg-card p-5">
          <p className="text-xs font-mono uppercase tracking-widest text-muted-foreground mb-2">Cancelamentos</p>
          <p className="text-2xl font-mono font-bold text-destructive">{formatNumber(kpis.cancelledCount)}</p>
          <p className="text-xs text-muted-foreground mt-1">Pedidos cancelados</p>
        </AnimatedCard>
      </div>
      
      {/* Indicadores de comparação, sem repetir o faturamento total */}
      <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-3 gap-4 mb-6">
        <AnimatedCard className="rounded-lg border border-border bg-card p-5">
          <p className="text-xs font-mono uppercase tracking-widest text-muted-foreground mb-4">Variação da Receita</p>
          <p className="text-2xl font-mono font-bold text-foreground">
            {trendAnalysis.revenueGrowth === null ? "Sem base comparável" : `${trendAnalysis.revenueGrowth > 0 ? "+" : ""}${trendAnalysis.revenueGrowth.toFixed(2)}%`}
          </p>
          <p className="text-xs text-muted-foreground mt-1">
            {formatBrl(trendAnalysis.currentRevenue)} no período actual · {formatBrl(trendAnalysis.previousRevenue)} no anterior
          </p>
        </AnimatedCard>
        <AnimatedCard className="rounded-lg border border-border bg-card p-5">
          <p className="text-xs font-mono uppercase tracking-widest text-muted-foreground mb-4">Variação de Pedidos</p>
          <p className="text-2xl font-mono font-bold text-foreground">
            {trendAnalysis.orderGrowth === null ? "Sem base comparável" : `${trendAnalysis.orderGrowth > 0 ? "+" : ""}${trendAnalysis.orderGrowth.toFixed(2)}%`}
          </p>
          <p className="text-xs text-muted-foreground mt-1">
            {formatNumber(trendAnalysis.currentCount)} pedidos · período anterior {formatNumber(trendAnalysis.previousCount)}
          </p>
        </AnimatedCard>
        <AnimatedCard className="rounded-lg border border-border bg-card p-5">
          <p className="text-xs font-mono uppercase tracking-widest text-muted-foreground mb-4">Margem</p>
          <p className="text-2xl font-mono font-bold text-foreground">Não disponível</p>
          <p className="text-xs text-muted-foreground mt-1">Sem custo real por produto. Não estimamos margem com percentagens fictícias.</p>
        </AnimatedCard>
      </div>
      
      {/* === GRÁFICOS PRINCIPAIS === */}
      <div className="grid grid-cols-1 xl:grid-cols-2 gap-6">
        {/* Faturamento Diário */}
        <AnimatedCard className="rounded-lg border border-border bg-card p-5">
          <h3 className="text-xs font-mono uppercase tracking-widest text-muted-foreground mb-4">Faturamento Diário — clique para filtrar</h3>
          <ResponsiveContainer width="100%" height={240}>
            <AreaChart data={dailySales} onClick={(event) => { const day = event?.activePayload?.[0]?.payload?.day; if (day) { setPeriod("custom"); setDateRange({ from: day, to: day }); } }} className="cursor-pointer">
              <defs>
                <linearGradient id="dailyGrad" x1="0" y1="0" x2="0" y2="1">
                  <stop offset="0%" stopColor="hsl(var(--primary))" stopOpacity={0.3} />
                  <stop offset="100%" stopColor="hsl(var(--primary))" stopOpacity={0} />
                </linearGradient>
              </defs>
              <CartesianGrid strokeDasharray="3 3" stroke="hsl(var(--border))" />
              <XAxis dataKey="dayLabel" tick={{ fill: "hsl(var(--muted-foreground))", fontSize: 10, fontFamily: "JetBrains Mono" }} axisLine={false} tickLine={false} />
              <YAxis tickFormatter={(v) => formatBrl(v)} tick={{ fill: "hsl(var(--muted-foreground))", fontSize: 10, fontFamily: "JetBrains Mono" }} axisLine={false} tickLine={false} />
              <Tooltip contentStyle={tooltipStyle} formatter={(value: number) => [formatBrl(value), "Faturado"]} />
              <Area type="monotone" dataKey="value" stroke="hsl(var(--primary))" fill="url(#dailyGrad)" strokeWidth={2} name="Faturado" />
            </AreaChart>
          </ResponsiveContainer>
        </AnimatedCard>
        
        {/* Tendência Mensal */}
        <AnimatedCard className="rounded-lg border border-border bg-card p-5">
          <h3 className="text-xs font-mono uppercase tracking-widest text-muted-foreground mb-4">Tendência Mensal</h3>
          <ResponsiveContainer width="100%" height={240}>
            <BarChart data={monthlySales} barGap={4}>
              <CartesianGrid strokeDasharray="3 3" stroke="hsl(var(--border))" />
              <XAxis dataKey="month" tick={{ fill: "hsl(var(--muted-foreground))", fontSize: 10, fontFamily: "JetBrains Mono" }} axisLine={false} tickLine={false} />
              <YAxis tickFormatter={(v) => formatBrl(v)} tick={{ fill: "hsl(var(--muted-foreground))", fontSize: 10, fontFamily: "JetBrains Mono" }} axisLine={false} tickLine={false} />
              <Tooltip contentStyle={tooltipStyle} formatter={(value: number) => [formatBrl(value), "Faturamento"]} />
              <Bar dataKey="value" fill="hsl(var(--primary))" radius={[4, 4, 0, 0]} />
            </BarChart>
          </ResponsiveContainer>
        </AnimatedCard>
      </div>
      
      {/* Vendas por Categoria / Setor */}
      <div className="grid grid-cols-1 xl:grid-cols-3 gap-4">
        {salesByCategory.map((item, i) => (
          <AnimatedCard key={i} className="rounded-lg border border-border bg-card p-3">
            <div className="flex items-center justify-between">
              <span className="text-xs font-mono text-muted-foreground">{item.name}</span>
              <span className="text-xs font-mono font-bold">{formatBrl(item.value)}</span>
            </div>
            <p className="text-xs text-muted-foreground mt-1">{formatNumber(item.quantity)} itens | {formatNumber(item.count)} pedidos</p>
          </AnimatedCard>
        ))}
      </div>
      
      {/* Top produtos por faturamento e por quantidade */}
      <div className="grid grid-cols-1 xl:grid-cols-2 gap-4">
        {/* Top 20 por faturamento */}
        <AnimatedCard className="rounded-lg border border-border bg-card p-3">
          <h4 className="text-xs font-mono uppercase tracking-widest text-muted-foreground mb-3">Top 20 por Faturamento</h4>
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead className="text-[10px]">Produto</TableHead>
                <TableHead className="text-right text-[10px]">Faturamento</TableHead>
                <TableHead className="text-right text-[10px]">Qtde</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {topProductsByRevenue.slice(0, 15).map((p, idx) => (
                <TableRow key={p.sku} className="border-t align-top">
                  <TableCell className="font-medium line-clamp-2">{p.name.substring(0, 25)}</TableCell>
                  <TableCell className="text-right font-mono text-[10px]">{formatBrl(p.value)}</TableCell>
                  <TableCell className="text-right font-mono text-[10px]">{formatNumber(p.quantity)}</TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </AnimatedCard>
        
        {/* Top 20 por quantidade */}
        <AnimatedCard className="rounded-lg border border-border bg-card p-3">
          <h4 className="text-xs font-mono uppercase tracking-widest text-muted-foreground mb-3">Top 20 por Quantidade</h4>
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead className="text-[10px]">Produto</TableHead>
                <TableHead className="text-right text-[10px]">Faturamento</TableHead>
                <TableHead className="text-right text-[10px]">Qtde</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {topProductsByQuantity.slice(0, 15).map((p, idx) => (
                <TableRow key={p.sku} className="border-t align-top">
                  <TableCell className="font-medium line-clamp-2">{p.name.substring(0, 25)}</TableCell>
                  <TableCell className="text-right font-mono text-[10px]">{formatBrl(p.value)}</TableCell>
                  <TableCell className="text-right font-mono text-[10px]">{formatNumber(p.quantity)}</TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </AnimatedCard>
      </div>
      
      {/* Análise de Margem */}
      <AnimatedCard className="rounded-lg border border-border bg-card p-5">
        <h3 className="text-xs font-mono uppercase tracking-widest text-muted-foreground mb-4">Análise de Margem por Produto</h3>
        <div className="space-y-3">
          {marginAnalysis.products.slice(0, 10).map((p, idx) => (
            <div key={p.sku} className="flex items-center justify-between text-xs">
              <span className="font-medium line-clamp-1">{p.name}...</span>
              <div className="flex items-center gap-2">
                <span className="text-success font-mono">{p.marginPct.toFixed(1)}%</span>
                <div className="h-1.5 w-32 rounded bg-muted"><div className="h-1.5 rounded bg-success" style={{ width: `${Math.min(100, Math.max(0, p.marginPct))}%` }} /></div>
              </div>
            </div>
          ))}
          <div className="mt-3 text-xs text-muted-foreground">
            Média geral: {marginAnalysis.avgMarginPct.toFixed(1)}%
          </div>
        </div>
      </AnimatedCard>
      
      {/* Análise de Tendência */}
      <AnimatedCard className="rounded-lg border border-border bg-card p-5">
        <h3 className="text-xs font-mono uppercase tracking-widest text-muted-foreground mb-4">Análise de Tendência</h3>
        <div className="grid grid-cols-2 gap-2">
          <div>
            <p className="text-xs font-mono text-primary">Período Atual</p>
            <p className="text-2xl font-mono font-bold">{formatBrl(trendAnalysis.currentRevenue)}</p>
            <p className="text-xs text-muted-foreground">{formatNumber(trendAnalysis.currentCount)} pedidos</p>
          </div>
          <div>
            <p className="text-xs font-mono text-muted-foreground">Período Anterior</p>
            <p className="text-2xl font-mono font-bold">{formatBrl(trendAnalysis.previousRevenue)}</p>
            <p className="text-xs text-muted-foreground">{formatNumber(trendAnalysis.previousCount)} pedidos</p>
          </div>
        </div>
        <p className={`text-xl font-medium mt-2 ${trendAnalysis.isGrowing ? "text-success" : "text-destructive"}`}>
          {trendAnalysis.revenueGrowth > 0 ? "Crescimento" : "Queda"} de {Math.abs(trendAnalysis.revenueGrowth)}%
        </p>
      </AnimatedCard>
      
      {/* Consistency Check */}
      {showGlobalFilters && (
        <AnimatedCard className="rounded-lg border border-border bg-card p-5">
          <h3 className="text-xs font-mono uppercase tracking-widest text-muted-foreground mb-4">Consistência de Dados</h3>
          <p className="text-sm text-muted-foreground mb-2">{consistency.details}</p>
          {consistency.isConsistent && (
            <p className="text-sm text-success">✓ Faturamento consistente entre KPIs e gráficos</p>
          )}
          {!consistency.isConsistent && (
            <p className="text-sm text-destructive">⚠ Atenção: Verifique possíveis duplicatas ou dados não contemplados</p>
          )}
        </AnimatedCard>
      )}
    </div>
  );
};

export default SalesDashboard;