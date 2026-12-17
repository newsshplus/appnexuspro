import { useMagentoSalesSplit, MagentoSplitStrip } from "@/lib/magentoSalesSplit";
import { useMemo, useState, useCallback, useEffect } from "react";
import { AnimatedCard } from "./AnimatedComponents";
import { SellerPerformanceCards } from "./SellerPerformanceCards";
import {
  AreaChart, Area, BarChart, Bar, PieChart, Pie, Cell,
  ResponsiveContainer, XAxis, YAxis, Tooltip, CartesianGrid, Legend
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
import { toText, norm, parseNumber } from "@/pages/ComprasChinaPage";
import { supabase } from "@/integrations/supabase/client";
import { SalesBreakdowns } from "@/components/SalesBreakdowns";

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
  comparisonData?: any[];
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
  borderRadius: 12,
  fontFamily: "Inter, sans-serif",
  fontSize: 12,
  boxShadow: "0 14px 36px -12px rgba(0,0,0,0.5)",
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

// Referência estável: um array literal como valor padrão mudava a cada render e disparava efeitos em loop.
const DEFAULT_DATA_SOURCES: ("all" | "magento" | "pdv" | "sheets")[] = ["all"];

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
  const allOrderKeys = new Set<string>();
  const validOrderKeys = new Set<string>();
  let returnedCount = 0;
  let cancelledCount = 0;
  const customerPurchases = new Map<string, Set<string>>();

  deduped.forEach((row: any) => {
    const category = String(row.categoria ?? "").trim().toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "");
    if (category === "interna") return;

    // Total bruto: valor registado no pedido, incluindo pedidos posteriormente cancelados/devolvidos.
    const grossRaw = row.valor_sem_frete ?? row.valorSemFrete ?? row.valor_total ?? row.valorTotal ?? row.valor_faturavel ?? 0;
    totalRevenue += parseNumber(grossRaw) ?? 0;
    const orderKey = String(row.numero_pedido || row.nota || row.id || "").trim();
    if (orderKey) allOrderKeys.add(orderKey);

    const state = statusClass(row);
    if (isReturnSale(row)) returnedCount++;
    if (state === "cancelada") cancelledCount++;

    if (!isCountableSale(row)) return;

    const validValue = saleValue(row);
    validRevenue += validValue;
    if (orderKey) validOrderKeys.add(orderKey);
    totalQuantity += Number(row.quantidade || row.quantidade_total || 0);

    const customer = String(row.cliente || row.client || row.customer || "").trim();
    if (customer && orderKey) {
      const purchases = customerPurchases.get(customer) || new Set<string>();
      purchases.add(orderKey);
      customerPurchases.set(customer, purchases);
    }
  });

  orderCount = allOrderKeys.size;
  validSalesCount = validOrderKeys.size;
  let newCustomers = 0;
  let recurrentCustomers = 0;
  customerPurchases.forEach((purchases) => {
    if (purchases.size === 1) newCustomers++;
    else if (purchases.size > 1) recurrentCustomers++;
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
  comparisonData,
  hideFilters = false,
  goals,
  dateFrom,
  dateTo,
  dataSources = DEFAULT_DATA_SOURCES,
  showGlobalFilters = true,
}: SalesDashboardProps) => {
  const [selectedDay, setSelectedDay] = useState<string | null>(null);
  const [period, setPeriod] = useState<string>("30d");
  const [channel, setChannel] = useState<string>("all");
  const [selectedSource, setSelectedSource] = useState<string>("all");
  const [magentoProductRows, setMagentoProductRows] = useState<any[]>([]);
  const [magentoProductsLoading, setMagentoProductsLoading] = useState(false);
  const [dateRange, setDateRange] = useState<{ from: string; to: string }>(() => {
    const now = new Date();
    const thirtyDaysAgo = subDays(now, 30);
    return {
      from: format(thirtyDaysAgo, "yyyy-MM-dd"),
      to: format(now, "yyyy-MM-dd"),
    };
  });

  // Aplicar a restrição de fontes recebida pelo componente e o filtro escolhido no ecrã.
  // O filtro visível não pode ficar apenas decorativo: deve afectar todos os KPIs e gráficos.
  const effectiveData = useMemo(() => {
    const allowedSources = dataSources || ["all"];
    return data.filter((row: any) => {
      const source = String(row.fonte || row.source || row.dataSource || "").trim().toLowerCase();
      const allowedByProps = allowedSources.includes("all") ||
        allowedSources.some((item) => source.includes(item.toLowerCase()));
      const allowedBySelection = selectedSource === "all" ||
        source.includes(selectedSource.toLowerCase());
      return allowedByProps && allowedBySelection;
    });
  }, [data, dataSources, selectedSource]);

  // Aplicar filtro de período
  const filteredData = useMemo(() => {
    if (hideFilters) return effectiveData;
    
    const now = new Date();
    let fromDate: string | null = null;
    let toDate: string | null = null;

    if (period === "hoje") {
      fromDate = format(now, "yyyy-MM-dd");
    } else if (period === "ontem") {
      fromDate = format(subDays(now, 1), "yyyy-MM-dd");
    } else if (period === "7d") {
      fromDate = format(subDays(now, 7), "yyyy-MM-dd");
    } else if (period === "15d") {
      fromDate = format(subDays(now, 15), "yyyy-MM-dd");
    } else if (period === "30d") {
      fromDate = format(subDays(now, 30), "yyyy-MM-dd");
    } else if (period === "90d") {
      fromDate = format(subDays(now, 90), "yyyy-MM-dd");
    } else if (period === "mes-atual") {
      fromDate = format(startOfMonth(now), "yyyy-MM-dd");
    } else if (period === "mes-anterior") {
      const firstOfCurrent = startOfMonth(now);
      const lastOfPrevious = subMonths(firstOfCurrent, 1);
      fromDate = format(startOfMonth(lastOfPrevious), "yyyy-MM-dd");
    } else if (period === "trimestre-atual") {
      fromDate = format(startOfQuarter(now), "yyyy-MM-dd");
    } else if (period === "trimestre-anterior") {
      fromDate = format(startOfQuarter(subMonths(now, 3)), "yyyy-MM-dd");
    } else if (period === "ano-atual") {
      fromDate = format(startOfYear(now), "yyyy-MM-dd");
    } else if (period === "ano-anterior") {
      fromDate = format(startOfYear(subYears(now, 1)), "yyyy-MM-dd");
    } else if (period === "custom") {
      fromDate = dateRange.from;
      toDate = dateRange.to || dateRange.from;
    }
    
    let result = effectiveData;
    
    if (fromDate) {
      result = result.filter((row: any) => {
        const d = (row.data || row.data_pedido || row.created_at)?.slice(0, 10);
        return d && d >= fromDate && (!toDate || d <= toDate);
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

  // Produtos e quantidades vêm exclusivamente dos itens reais dos pedidos no Magento.
  // A planilha de vendas não é usada como fonte de SKU/nome/quantidade de produto.
  const productRefsKey = useMemo(() => {
    const countableSales = filteredData.filter((row: any) => isCountableSale(row));
    return Array.from(new Set(countableSales.flatMap((row: any) => [
      row.requisicao_parceiro,
      row.numero_pedido,
      row.magento_order_id,
    ]).map((value: any) => String(value || "").trim()).filter(Boolean))).sort().join("|");
  }, [filteredData]);

  useEffect(() => {
    let cancelled = false;
    const loadMagentoProducts = async () => {
      // Só considera pedidos válidos e tenta as três referências disponíveis no registo comercial.
      const orderRefs = productRefsKey ? productRefsKey.split("|") : [];
      if (!orderRefs.length) {
        setMagentoProductRows([]);
        setMagentoProductsLoading(false);
        return;
      }
      setMagentoProductsLoading(true);
      try {
        const ordersById = new Map<string, any>();
        for (let i = 0; i < orderRefs.length; i += 100) {
          const refs = orderRefs.slice(i, i + 100);
          const [byIncrement, byMagentoId] = await Promise.all([
            supabase.from("magento_orders")
              .select("id,increment_id,magento_order_id,order_date,source_platform,status")
              .in("increment_id", refs),
            supabase.from("magento_orders")
              .select("id,increment_id,magento_order_id,order_date,source_platform,status")
              .in("magento_order_id", refs),
          ]);
          if (byIncrement.error) throw byIncrement.error;
          if (byMagentoId.error) throw byMagentoId.error;
          [...(byIncrement.data || []), ...(byMagentoId.data || [])]
            .forEach((order: any) => ordersById.set(String(order.id), order));
        }
        const orders = Array.from(ordersById.values());
        const orderIds = orders.map((order: any) => order.id).filter(Boolean);
        const orderById = new Map(orders.map((order: any) => [String(order.id), order]));
        const items: any[] = [];
        for (let i = 0; i < orderIds.length; i += 100) {
          const { data: batch, error } = await supabase
            .from("magento_order_items")
            .select("order_id,sku,name,qty_ordered,row_total")
            .in("order_id", orderIds.slice(i, i + 100));
          if (error) throw error;
          items.push(...(batch || []));
        }
        const rows = items.filter((item: any) => String(item.sku || "").trim() && Number(item.qty_ordered) > 0)
          .map((item: any) => ({
            ...item,
            sku: String(item.sku).trim(),
            name: String(item.name || item.sku).trim(),
            quantity: Number(item.qty_ordered) || 0,
            revenue: Number(item.row_total) || 0,
            order: orderById.get(String(item.order_id)),
          }));
        if (!cancelled) setMagentoProductRows(rows);
      } catch (error) {
        console.error("[sales-dashboard] Falha ao carregar itens do Magento:", error);
        if (!cancelled) setMagentoProductRows([]);
      } finally {
        if (!cancelled) setMagentoProductsLoading(false);
      }
    };
    void loadMagentoProducts();
    return () => { cancelled = true; };
  }, [productRefsKey]);

  // KPIs consistentes (considerando deduplicata e devoluções/cancelamentos)
  const kpis = useMemo(() => calculateConsistentTotals(filteredData), [filteredData]);
  const countableRows = useMemo(() => filteredData.filter((row: any) => isCountableSale(row)), [filteredData]);
  const magentoSplit = useMagentoSalesSplit(countableRows, saleValue);
  
  // Mesmo dia/mês do ano anterior, vindo do histórico completo (comparisonData). Só para comparação visual.
  const { prevYearDaily, prevYearMonthly } = useMemo(() => {
    const daily: Record<string, number> = {};
    const monthly: Record<string, number> = {};
    (comparisonData ?? effectiveData).forEach((row: any) => {
      if (!isCountableSale(row)) return;
      const day = String(row.data || row.data_pedido || "").slice(0, 10);
      if (day.length < 10) return;
      const v = saleValue(row);
      daily[day] = (daily[day] || 0) + v;
      monthly[day.slice(0, 7)] = (monthly[day.slice(0, 7)] || 0) + v;
    });
    return { prevYearDaily: daily, prevYearMonthly: monthly };
  }, [comparisonData, effectiveData]);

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
      .map(([day, value]) => ({ day, dayLabel: day.slice(5), value, prev: prevYearDaily[`${Number(day.slice(0, 4)) - 1}${day.slice(4)}`] ?? 0 }));
  }, [filteredData, prevYearDaily]);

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
      .map(([month, value]) => ({ month, value, prev: prevYearMonthly[`${Number(month.slice(0, 4)) - 1}${month.slice(4)}`] ?? 0 }));
    
    return { monthlySales, totalRevenue: total, validSalesCount: count };
  }, [filteredData, prevYearMonthly]);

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

  // Rankings de produtos usam apenas itens reais sincronizados do Magento.
  const productSales = useMemo(() => {
    const grouped: Record<string, { value: number; quantity: number; name: string; sku: string }> = {};
    magentoProductRows.forEach((row: any) => {
      const sku = String(row.sku || "").trim();
      if (!sku) return;
      if (!grouped[sku]) grouped[sku] = { value: 0, quantity: 0, name: row.name || sku, sku };
      grouped[sku].value += Number(row.revenue) || 0;
      grouped[sku].quantity += Number(row.quantity) || 0;
    });
    return Object.values(grouped);
  }, [magentoProductRows]);

  const topProductsByRevenue = useMemo(() => productSales
    .filter((product) => product.value > 0)
    .sort((a, b) => b.value - a.value)
    .slice(0, 20), [productSales]);

  const topProductsByQuantity = useMemo(() => productSales
    .filter((product) => product.quantity > 0)
    .sort((a, b) => b.quantity - a.quantity)
    .slice(0, 20), [productSales]);

  const totalQuantitySold = useMemo(
    () => magentoProductRows.reduce((total, row: any) => total + (Number(row.quantity) || 0), 0),
    [magentoProductRows],
  );
  const soldSkuCount = useMemo(() => new Set(magentoProductRows.map((row: any) => String(row.sku || "").trim()).filter(Boolean)).size, [magentoProductRows]);
  const averageItemValue = useMemo(() => {
    const quantity = magentoProductRows.reduce((total, row: any) => total + (Number(row.quantity) || 0), 0);
    const revenue = magentoProductRows.reduce((total, row: any) => total + (Number(row.revenue) || 0), 0);
    return quantity > 0 ? revenue / quantity : 0;
  }, [magentoProductRows]);
  const leadingProduct = useMemo(() => [...productSales].sort((a, b) => b.quantity - a.quantity)[0] || null, [productSales]);

  // Vendas por categoria/setor
  const salesByCategory = useMemo(() => {
    const byCategory: Record<string, { value: number; orders: Set<string> }> = {};
    filteredData.forEach((row: any) => {
      if (!isCountableSale(row)) return;
      const category = String(row.categoria || row.departamento || row.setor || row.category || "").trim();
      if (!category) return;
      if (!byCategory[category]) byCategory[category] = { value: 0, orders: new Set<string>() };
      byCategory[category].value += saleValue(row);
      const order = String(row.numero_pedido || row.nota || row.requisicao_parceiro || row.id || "").trim();
      if (order) byCategory[category].orders.add(order);
    });
    return Object.entries(byCategory)
      .sort(([, a], [, b]) => b.value - a.value)
      .slice(0, 12)
      .map(([name, data]) => ({ name, value: data.value, orderCount: data.orders.size }));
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


  // Análise de tendência (crescimento vs período anterior)
  const trendAnalysis = useMemo(() => {
    const now = new Date();
    const day = (d: Date) => format(d, "yyyy-MM-dd");
    let currentStart = new Date(now);
    let currentEnd = new Date(now);
    let previousStart = new Date(now);
    let previousEnd = new Date(now);

    if (hideFilters && dateFrom && dateTo) {
      // Relatórios incorporados recebem o intervalo escolhido no filtro da página pai.
      // A comparação deve respeitar esse intervalo, não o período local padrão de 30 dias.
      currentStart = startOfDay(parseISO(dateFrom));
      currentEnd = endOfDay(parseISO(dateTo));
      const span = Math.max(1, Math.round((currentEnd.getTime() - currentStart.getTime()) / 86400000) + 1);
      previousEnd = endOfDay(subDays(currentStart, 1));
      previousStart = startOfDay(subDays(previousEnd, span - 1));
    } else if (period === "hoje") {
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
    const historicalSource = comparisonData ?? effectiveData;
    const comparisonScoped = channel === "all" ? historicalSource : historicalSource.filter((row: any) => (row.canal || row.categoria || row.channel || "") === channel);
    const currentFrom = day(currentStart), currentTo = day(currentEnd);
    const previousFrom = day(previousStart), previousTo = day(previousEnd);
    // Mesma janela de calendário no ano anterior, sem comparar acumulados de durações diferentes.
    const yearStart = subYears(currentStart, 1);
    const yearEnd = subYears(currentEnd, 1);
    const yearFrom = day(yearStart), yearTo = day(yearEnd);
    const rowsInRange = (sourceRows: any[], from: string, to: string) => deduplicateOrders(sourceRows.filter((row: any) => {
      const rawDate = row.data || row.data_pedido || row.created_at || "";
      const d = String(rawDate).slice(0, 10);
      return d.length === 10 && d >= from && d <= to && isCountableSale(row);
    }));
    const currentRows = rowsInRange(scoped, currentFrom, currentTo);
    const previousRows = rowsInRange(comparisonScoped, previousFrom, previousTo);
    const yearRows = rowsInRange(comparisonScoped, yearFrom, yearTo);
    const sumRevenue = (rows: any[]) => rows.reduce((sum, row) => sum + saleValue(row), 0);
    const currentRevenue = sumRevenue(currentRows);
    const previousRevenue = sumRevenue(previousRows);
    const yearRevenue = sumRevenue(yearRows);
    const currentCount = currentRows.length;
    const previousCount = previousRows.length;
    const yearCount = yearRows.length;
    const growth = (current: number, base: number) => base > 0 ? Math.round(((current - base) / base) * 10000) / 100 : null;
    const revenueGrowth = growth(currentRevenue, previousRevenue);
    const orderGrowth = growth(currentCount, previousCount);
    const yearRevenueGrowth = growth(currentRevenue, yearRevenue);
    const yearOrderGrowth = growth(currentCount, yearCount);
    return {
      currentRevenue, previousRevenue, currentCount, previousCount,
      yearRevenue, yearCount, yearFrom, yearTo, yearRevenueGrowth, yearOrderGrowth,
      revenueGrowth, orderGrowth,
      isGrowing: revenueGrowth !== null && revenueGrowth > 0,
      hasRevenueBase: previousRevenue > 0, hasOrderBase: previousCount > 0,
      hasYearRevenueBase: yearRevenue > 0, hasYearOrderBase: yearCount > 0,
      currentFrom, currentTo, previousFrom, previousTo,
    };
  }, [effectiveData, comparisonData, period, channel, dateRange, hideFilters, dateFrom, dateTo]);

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
    <div className="nexus-page space-y-6">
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
        <AnimatedCard className="nexus-panel p-5">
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

      <MagentoSplitStrip split={magentoSplit} />
      
      {/* Acompanhamento detalhado: metas semanais e mensais por vendedor */}
      <section className="space-y-3">
        <div className="flex flex-col gap-1 sm:flex-row sm:items-end sm:justify-between">
          <div>
            <p className="nexus-eyebrow">Desempenho da equipa</p>
            <h2 className="text-lg font-semibold text-foreground">Vendas por vendedor</h2>
            <p className="text-sm text-muted-foreground">Acompanhamento semanal e mensal, com realizado, meta, percentagem e valor em falta.</p>
          </div>
          <span className="text-xs text-muted-foreground">Semana e mês actuais</span>
        </div>
        <SellerPerformanceCards data={effectiveData} goals={goals || []} />
      </section>

      {/* Indicadores de comparação, sem repetir o faturamento total */}
      <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4 mb-6">
        <AnimatedCard className="rounded-lg border border-border bg-card p-5">
          <p className="text-xs font-mono uppercase tracking-widest text-muted-foreground mb-4">Comparação com período anterior</p>
          <p className="text-2xl font-mono font-bold text-foreground">
            {trendAnalysis.revenueGrowth === null ? "Sem base comparável" : `${trendAnalysis.revenueGrowth > 0 ? "+" : ""}${trendAnalysis.revenueGrowth.toFixed(2)}%`}
          </p>
          <p className="text-xs text-muted-foreground mt-1">
            {formatBrl(trendAnalysis.currentRevenue)} no período actual · {formatBrl(trendAnalysis.previousRevenue)} no período imediatamente anterior
          </p>
        </AnimatedCard>
        <AnimatedCard className="rounded-lg border border-border bg-card p-5">
          <p className="text-xs font-mono uppercase tracking-widest text-muted-foreground mb-4">Pedidos vs período anterior</p>
          <p className="text-2xl font-mono font-bold text-foreground">
            {trendAnalysis.orderGrowth === null ? "Sem base comparável" : `${trendAnalysis.orderGrowth > 0 ? "+" : ""}${trendAnalysis.orderGrowth.toFixed(2)}%`}
          </p>
          <p className="text-xs text-muted-foreground mt-1">
            {formatNumber(trendAnalysis.currentCount)} pedidos · período anterior {formatNumber(trendAnalysis.previousCount)}
          </p>
        </AnimatedCard>
        <AnimatedCard className="rounded-lg border border-border bg-card p-5">
          <p className="text-xs font-mono uppercase tracking-widest text-muted-foreground mb-4">Comparação Anual</p>
          <p className={`text-2xl font-mono font-bold ${trendAnalysis.yearRevenueGrowth === null ? "text-muted-foreground" : trendAnalysis.yearRevenueGrowth >= 0 ? "text-emerald-600" : "text-destructive"}`}>
            {trendAnalysis.yearRevenueGrowth === null ? "Sem base no ano anterior" : `${trendAnalysis.yearRevenueGrowth > 0 ? "+" : ""}${trendAnalysis.yearRevenueGrowth.toFixed(2)}%`}
          </p>
          <p className="text-xs text-muted-foreground mt-1">
            {formatBrl(trendAnalysis.currentRevenue)} agora · {formatBrl(trendAnalysis.yearRevenue)} no mesmo período do ano anterior
          </p>
          <p className="text-xs text-muted-foreground mt-1">{trendAnalysis.yearFrom} a {trendAnalysis.yearTo} · {formatNumber(trendAnalysis.yearCount)} pedidos</p>
        </AnimatedCard>
        <AnimatedCard className="rounded-lg border border-border bg-card p-5">
          <p className="text-xs font-mono uppercase tracking-widest text-muted-foreground mb-4">Produtos com vendas</p>
          <p className="text-2xl font-mono font-bold text-foreground">{formatNumber(soldSkuCount)}</p>
          <p className="text-xs text-muted-foreground mt-1">SKUs diferentes vendidos no período seleccionado</p>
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
              <CartesianGrid strokeDasharray="4 5" stroke="hsl(var(--border))" vertical={false} />
              <XAxis dataKey="dayLabel" tick={{ fill: "hsl(var(--muted-foreground))", fontSize: 10, fontFamily: "JetBrains Mono" }} axisLine={false} tickLine={false} />
              <YAxis tickFormatter={(v) => formatBrl(v)} tick={{ fill: "hsl(var(--muted-foreground))", fontSize: 10, fontFamily: "JetBrains Mono" }} axisLine={false} tickLine={false} />
              <Tooltip contentStyle={tooltipStyle} formatter={(value: number, name: string) => [formatBrl(value), name === "prev" || name === "Mesmo dia do ano anterior" ? "Ano anterior" : "Faturado"]} />
              <Area type="monotone" dataKey="value" stroke="hsl(var(--primary))" fill="url(#dailyGrad)" strokeWidth={3} name="Faturamento válido" />
              <Area type="monotone" dataKey="prev" stroke="hsl(var(--muted-foreground))" fill="none" strokeWidth={2} strokeDasharray="5 4" name="Mesmo dia do ano anterior" />
              <Legend wrapperStyle={{ fontSize: 12 }} />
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
              <Tooltip contentStyle={tooltipStyle} formatter={(value: number, name: string) => [formatBrl(value), name]} />
              <Legend wrapperStyle={{ fontSize: 12 }} />
              <Bar dataKey="value" name="Faturamento" fill="hsl(var(--primary))" radius={[7, 7, 0, 0]} />
              <Bar dataKey="prev" name="Mesmo mês do ano anterior" fill="hsl(var(--muted-foreground))" fillOpacity={0.55} radius={[7, 7, 0, 0]} />
            </BarChart>
          </ResponsiveContainer>
        </AnimatedCard>
      </div>
      
      {/* Faturamento por classificação comercial registada na planilha */}
      <div>
        <h3 className="text-xs font-mono uppercase tracking-widest text-muted-foreground mb-3">Faturamento por classificação registada</h3>
        <p className="text-xs text-muted-foreground mb-3">Valores e pedidos vêm dos registos comerciais. Quantidades de produtos são apresentadas separadamente, com base nos itens do Magento.</p>
        <div className="grid grid-cols-1 xl:grid-cols-3 gap-4">
        {salesByCategory.map((item, i) => (
          <AnimatedCard key={i} className="nexus-panel p-4">
            <div className="flex items-center justify-between">
              <span className="text-xs font-mono text-muted-foreground">{item.name}</span>
              <span className="text-xs font-mono font-bold">{formatBrl(item.value)}</span>
            </div>
            <p className="text-xs text-muted-foreground mt-1">{formatNumber(item.orderCount)} pedidos</p>
          </AnimatedCard>
        ))}
        </div>
      </div>
      
      {/* Resumo de produtos com indicadores que vêm exclusivamente dos itens Magento */}
      <section className="space-y-3">
        <div>
          <h3 className="text-xs font-mono uppercase tracking-widest text-muted-foreground">Resumo de produtos vendidos</h3>
          <p className="text-xs text-muted-foreground mt-1">SKUs, unidades e preço médio calculados a partir dos itens reais dos pedidos no Magento.</p>
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-3">
          <AnimatedCard className="rounded-lg border border-border bg-card p-4">
            <p className="text-xs text-muted-foreground">SKUs vendidos</p>
            <p className="text-2xl font-mono font-bold">{magentoProductsLoading ? "…" : formatNumber(soldSkuCount)}</p>
            <p className="text-xs text-muted-foreground mt-1">Referências de produto distintas</p>
          </AnimatedCard>
          <AnimatedCard className="rounded-lg border border-border bg-card p-4">
            <p className="text-xs text-muted-foreground">Unidades vendidas</p>
            <p className="text-2xl font-mono font-bold">{magentoProductsLoading ? "…" : formatNumber(totalQuantitySold)}</p>
            <p className="text-xs text-muted-foreground mt-1">Soma das quantidades dos itens</p>
          </AnimatedCard>
          <AnimatedCard className="rounded-lg border border-border bg-card p-4">
            <p className="text-xs text-muted-foreground">Preço médio por unidade</p>
            <p className="text-2xl font-mono font-bold">{magentoProductsLoading ? "…" : formatBrl(averageItemValue)}</p>
            <p className="text-xs text-muted-foreground mt-1">Valor dos itens ÷ unidades</p>
          </AnimatedCard>
          <AnimatedCard className="rounded-lg border border-border bg-card p-4">
            <p className="text-xs text-muted-foreground">Produto mais vendido</p>
            <p className="text-sm font-semibold mt-2 line-clamp-2">{magentoProductsLoading ? "A carregar…" : leadingProduct?.name || "Sem dados Magento"}</p>
            <p className="text-xs text-muted-foreground mt-1">{leadingProduct ? `${formatNumber(leadingProduct.quantity)} unidades · SKU ${leadingProduct.sku}` : "Aguardando sincronização dos itens"}</p>
          </AnimatedCard>
        </div>
      </section>

      {/* Top produtos por faturamento e por quantidade */}
      <div className="grid grid-cols-1 xl:grid-cols-2 gap-4">
        {/* Top 20 por faturamento */}
        <AnimatedCard className="rounded-lg border border-border bg-card p-3">
          <h4 className="text-xs font-mono uppercase tracking-widest text-muted-foreground mb-3">Top 20 produtos por faturamento · Magento</h4>
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead className="text-[10px]">Produto</TableHead>
                <TableHead className="text-right text-[10px]">Faturamento</TableHead>
                <TableHead className="text-right text-[10px]">Qtde</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {topProductsByRevenue.slice(0, 15).map((p) => (
                <TableRow key={p.sku} className="border-t align-top">
                  <TableCell className="font-medium line-clamp-2">{p.name.substring(0, 25)}</TableCell>
                  <TableCell className="text-right font-mono text-[10px]">{formatBrl(p.value)}</TableCell>
                  <TableCell className="text-right font-mono text-[10px]">{formatNumber(p.quantity)}</TableCell>
                </TableRow>
              ))}
              {topProductsByRevenue.length === 0 && <TableRow><TableCell colSpan={3} className="py-6 text-center text-muted-foreground">{magentoProductsLoading ? "A carregar itens do Magento..." : "Sem itens de produto do Magento neste período."}</TableCell></TableRow>}
            </TableBody>
          </Table>
        </AnimatedCard>
        
        {/* Top 20 por quantidade */}
        <AnimatedCard className="rounded-lg border border-border bg-card p-3">
          <h4 className="text-xs font-mono uppercase tracking-widest text-muted-foreground mb-3">Top 20 produtos por quantidade · Magento</h4>
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead className="text-[10px]">Produto</TableHead>
                <TableHead className="text-right text-[10px]">Participação</TableHead>
                <TableHead className="text-right text-[10px]">Qtde</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {topProductsByQuantity.slice(0, 15).map((p) => (
                <TableRow key={p.sku} className="border-t align-top">
                  <TableCell className="font-medium line-clamp-2">{p.name.substring(0, 25)}</TableCell>
                  <TableCell className="text-right font-mono text-[10px]">{totalQuantitySold > 0 ? (p.quantity / totalQuantitySold * 100).toLocaleString("pt-BR", { maximumFractionDigits: 1 }) + "%" : "—"}</TableCell>
                  <TableCell className="text-right font-mono text-[10px]">{formatNumber(p.quantity)}</TableCell>
                </TableRow>
              ))}
              {topProductsByQuantity.length === 0 && <TableRow><TableCell colSpan={3} className="py-6 text-center text-muted-foreground">{magentoProductsLoading ? "A carregar itens do Magento..." : "Sem itens de produto do Magento neste período."}</TableCell></TableRow>}
            </TableBody>
          </Table>
        </AnimatedCard>
      </div>
      
      {/* Indicador operacional sem exposição de custos ou margens */}
      <AnimatedCard className="nexus-panel p-5">
        <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <h3 className="text-sm font-semibold text-foreground mb-1">Desempenho de produtos</h3>
            <p className="text-sm text-muted-foreground">Dados de SKU, descrição e quantidade sincronizados dos itens dos pedidos no Magento. Não apresenta custos, lucro ou margem.</p>
          </div>
          <div className="shrink-0 rounded-lg bg-muted px-4 py-3">
            <p className="text-xs text-muted-foreground">Itens vendidos</p>
            <p className="text-xl font-mono font-semibold text-foreground">{formatNumber(totalQuantitySold)}</p>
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
      
      <SalesBreakdowns data={filteredData} />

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