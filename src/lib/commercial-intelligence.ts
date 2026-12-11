import { subDays } from "date-fns";
import { formatBrl } from "@/lib/utils";
import { supabase } from "@/integrations/supabase/client";
import { toText, norm, normSku } from "@/pages/ComprasChinaPage";
import { isCountableSale, saleValue } from "@/lib/salesRules";
import { crossMatchData, ProductMatch, MatchLevel } from "@/lib/data-crosslayer";
import { CatalogProduct } from "@/pages/ComprasChinaPage";

/** Dados de produto para análise */
export interface ProductAnalysisData {
  sku: string;
  name: string;
  quantitySold: number;
  revenue: number;
  quantityInStock: number | null;
  sellThroughRate: number; // % vendido do estoque
  lastSale: string | null;
  daysSinceLastSale: number | null;
  category: string;
  brand: string;
}

/** Resultado do ranking de produtos */
export interface ProductRanking {
  sku: string;
  name: string;
  value: number; // revenue or quantity
  rank: number;
  level: "high" | "medium" | "low";
}

/** Curva ABC - classificação de itens */
export interface ABCItem {
  sku: string;
  name: string;
  revenue: number;
  cumulativeRevenue: number;
  cumulativePct: number;
  class: "A" | "B" | "C";
  level: "high" | "medium" | "low";
}

/** Análise de giro de estoque */
export interface StockTurnover {
  sku: string;
  name: string;
  quantitySoldLast90d: number;
  quantitySoldLast365d: number;
  averageStock: number | null;
  turnoverRate90d: number; // quantidades/vendas por 90 dias
  turnoverRate365d: number;
  daysOfStock: number | null; // estoque atual / vendas diárias médias
  status: "healthy" | "attention" | "critical";
}

/** Análise RFM do cliente */
export interface RFMScore {
  customerId: string;
  customerName: string;
  recencyDays: number; // dias desde última compra
  frequencyCount: number; // número de compras
  monetaryValue: number; // total gasto
  rScore: "1" | "2" | "3" | "4" | "5"; // Recency quintil
  fScore: "1" | "2" | "3" | "4" | "5"; // Frequency quintil
  mScore: "1" | "2" | "3" | "4" | "5"; // Monetary quintil
  segment: "Campeão" | "Leal" | "Promissor" | "Em Risco" | "Dormante";
}

/** Análise de margem detalhada */
export interface MarginComponent {
  component: "custo_compra" | "impostos" | "frete" | "outros";
  value: number;
  percentage: number; // % do preço de venda
  source: string; // qual tabela/backup
}

export interface DetailedMargin {
  sku: string;
  name: string;
  sellingPrice: number;
  totalCost: number;
  grossMargin: number; // valor
  grossMarginPct: number; // percentual
  components: MarginComponent[];
  costBreakdown: {
    purchaseCost: number;
    taxes: number;
    freight: number;
    otherCosts: number;
  };
}

/** Resultado da análise preditiva */
export interface PredictiveForecast {
  sku: string;
  name: string;
  currentStock: number | null;
  forecastedDemand90d: number;
  forecastedDemand365d: number;
  recommendedReorderPoint: number;
  ruptureRisk: "none" | "low" | "medium" | "high";
  demandTrend: "growing" | "stable" | "declining";
  confidence: number; // 0-100, baseado em histórico de dados
  methodology: string; // descrição do método usado
  periodAnalyzed: { from: string; to: string };
}

/** Relatório completo de inteligência comercial */
export interface CommercialIntelligenceReport {
  productRankings: ProductRanking[];
  abcCurve: ABCItem[];
  stockTurnover: StockTurnover[];
  customerRFM: RFMScore[];
  marginAnalysis: DetailedMargin[];
  predictiveForecasts: PredictiveForecast[];
  productsWithoutSales: Array<{ sku: string; name: string; reason: string }>;
  productsInGrowth: Array<{ sku: string; name: string; revenueGrowthPct: string }>;
  productsInDecline: Array<{ sku: string; name: string; revenueDeclinePct: string }>;
  overstockedProducts: Array<{ sku: string; name: string; stock: number; sold: number; overstockPct: string }>;
  ruptureRiskProducts: Array<{ sku: string; name: string; currentStock: number; dailySalesAvg: number; daysOfStock: number; ruptureRisk: "none" | "low" | "medium" | "high" }>;
  summary: {
    totalProducts: number;
    productsWithSales: number;
    productsWithoutSales: number;
    topProduct: ProductRanking;
    worstProduct: ProductRanking | null;
    totalRevenue: number;
    averageMarginPct: number;
  };
}

/** Opções de análise */
export interface IntelligenceOptions {
  /** Período em dias para análise histórica */
  historicalPeriodDays: number;
  /** Incluir previsão preditiva */
  includePredictive: boolean;
  /** Incluir análise ABC */
  includeABC: boolean;
  /** Incluir RFM de clientes */
  includeRFM: boolean;
  /** Incluir análise de margem detalhada */
  includeMargin: boolean;
  /** SKUs para focar análise (se nil, analisar todos) */
  focusSkus?: string[];
}

/** Função principal: gerar relatório completo de inteligência comercial */
export async function generateCommercialIntelligence(
  options: Partial<IntelligenceOptions> = {}
): Promise<CommercialIntelligenceReport> {
  const {
    historicalPeriodDays = 365,
    includePredictive = true,
    includeABC = true,
    includeRFM = true,
    includeMargin = true,
    focusSkus,
  } = options;

  // 1. Coletar dados de vendas do Supabase (últimos 365 dias)
  const since = new Date();
  since.setDate(since.getDate() - historicalPeriodDays);
  const sinceStr = since.toISOString().slice(0, 10);
  const cutoff90 = historicalPeriodDays - 90;
  const cutoff365 = historicalPeriodDays - 365;

  let from = 0;
  const salesData: any[] = [];
  while (true) {
    const { data, error } = await supabase
      .from("sales_orders")
      .select("sku,quantidade,valor_total,data_pedido,status,cliente")
      .gte("data_pedido", sinceStr)
      .range(from, from + 999);
    if (error) break;
    if (!data || data.length === 0) break;
    salesData.push(...data);
    if (data.length < 999) break;
    from += 999;
  }

  // 2. Coletar dados de estoque do Magento
  const inventoryData: Record<string, { qty: number | null; isInStock: boolean | null }> = {};
  from = 0;
  while (true) {
    const { data, error } = await supabase
      .from("magento_inventory")
      .select("sku,qty,is_in_stock")
      .range(from, from + 999);
    if (error) break;
    if (!data || data.length === 0) break;
    for (const r of data) {
      const sku = normSku(r.sku);
      if (sku) {
        inventoryData[sku] = {
          qty: r.qty === null || r.qty === undefined ? null : Number(r.qty),
          isInStock: r.is_in_stock ?? null,
        };
      }
    }
    if (data.length < 999) break;
    from += 999;
  }

  // 3. Coletar catálogo de produtos
  const catalogData: CatalogProduct[] = [];
  from = 0;
  while (true) {
    const { data, error } = await supabase
      .from("google_feed_products")
      .select("product_id,title,price,sale_price,availability,brand")
      .range(from, from + 999);
    if (error) break;
    if (!data || data.length === 0) break;
    for (const r of data) {
      const sku = normSku(r.product_id);
      if (sku) {
        catalogData.push({
          sku,
          title: toText(r.title),
          price: saleValue(r),
          brand: toText(r.brand),
          image: "", availability: toText(r.availability), link: "",
        });
      }
    }
    if (data.length < 999) break;
    from += 1000;
  }

  // 4. Montar mapa de produtos ativos
  const productMap = new Map<string, ProductAnalysisData>();
  
  // Inicializar com dados do catálogo
  catalogData.forEach((prod) => {
    productMap.set(prod.sku, {
      sku: prod.sku,
      name: prod.title,
      quantitySold: 0,
      revenue: 0,
      quantityInStock: inventoryData[prod.sku]?.qty ?? null,
      sellThroughRate: 0,
      lastSale: null,
      daysSinceLastSale: null,
      category: "",
      brand: prod.brand,
    });
  });

  // 5. Processar vendas e acumular por SKU
  const skuMetrics = new Map<string, {
    quantitySold: number;
    revenue: number;
    lastSaleDate: string | null;
    purchaseCount: number;
    categories: Set<string>;
  }>();

  salesData.forEach((sale: any) => {
    const sku = normSku(sale.sku);
    if (!sku) return;

    const existing = skuMetrics.get(sku) || {
      quantitySold: 0,
      revenue: 0,
      lastSaleDate: null,
      purchaseCount: 0,
      categories: new Set(),
    };

    const qty = Number(sale.quantidade) || 0;
    const val = saleValue(sale);
    
    existing.quantitySold += qty;
    existing.revenue += val;
    
    // Atualizar última venda
    const saleDate = sale.data_pedido;
    if (saleDate) {
      const existingDate = existing.lastSaleDate 
        ? new Date(existing.lastSaleDate) 
        : null;
      if (!existing.lastSaleDate || new Date(saleDate) > existingDate) {
        existing.lastSaleDate = saleDate;
      }
    }
    
    existing.purchaseCount++;
    existing.categories.add(sale.categoria || "Não informado");
    skuMetrics.set(sku, existing);
  });

  // 6. Combinar com map de produtos
  skuMetrics.forEach((metrics, sku) => {
    const product = productMap.get(sku);
    if (product) {
      product.quantitySold = metrics.quantitySold;
      product.revenue = metrics.revenue;
      if (metrics.lastSaleDate) {
        product.lastSale = metrics.lastSaleDate;
        const days = Math.floor(
          (new Date().getTime() - new Date(metrics.lastSaleDate).getTime()) / 86400000
        );
        product.daysSinceLastSale = days;
      }
    }
  });

  // 7. Adicionar estoque e calcular taxa de esgotamento
  productMap.forEach((product) => {
    const stock = inventoryData[product.sku]?.qty;
    product.quantityInStock = stock;
    
    // Calcular sell-through rate (se houver histórico de vendas e estoque)
    if (product.quantitySold > 0 && stock !== null && stock > 0) {
      product.sellThroughRate = Math.min(100, (product.quantitySold / (product.quantitySold + stock)) * 100);
    } else if (product.quantitySold > 0 && (stock === null || stock === 0)) {
      product.sellThroughRate = 100; // Esgotado completamente
    } else {
      product.sellThroughRate = 0;
    }
    
    // Calcular dias desde última venda (se houver)
    if (product.daysSinceLastSale === null && product.lastSale) {
      const days = Math.floor(
        (new Date().getTime() - new Date(product.lastSale).getTime()) / 86400000
      );
      product.daysSinceLastSale = days;
    }
  });

  // 6. Calcular rankings
  const allProducts = Array.from(productMap.values());
  
  // Ranking por receita
  const revenueRanking = allProducts
    .filter(p => p.revenue > 0)
    .sort((a, b) => b.revenue - a.revenue)
    .map((product, index): ProductRanking => ({
      sku: product.sku,
      name: product.name,
      value: product.revenue,
      rank: index + 1,
      level: index < 10 ? "high" : index < 25 ? "medium" : "low",
    }));

  // Ranking por quantidade vendida
  const quantityRanking = allProducts
    .filter(p => p.quantitySold > 0)
    .sort((a, b) => b.quantitySold - a.quantitySold)
    .map((product, index): ProductRanking => ({
      sku: product.sku,
      name: product.name,
      value: product.quantitySold,
      rank: index + 1,
      level: index < 10 ? "high" : index < 25 ? "medium" : "low",
    }));

  // 7. Curva ABC (baseada em receita acumulada)
  const sortedByRevenue = allProducts
    .filter(p => p.revenue > 0)
    .sort((a, b) => b.revenue - a.revenue);

  const abcCurve: ABCItem[] = [];
  let cumulativeRevenue = 0;
  
  sortedByRevenue.forEach((product, index) => {
    cumulativeRevenue += product.revenue;
    const cumulativePct = (cumulativeRevenue / sortedByRevenue.reduce((sum, p) => sum + p.revenue, 0)) * 100;
    
    let cls: "A" | "B" | "C";
    if (cumulativePct <= 80) cls = "A";
    else if (cumulativePct <= 95) cls = "B";
    else cls = "C";
    
    abcCurve.push({
      sku: product.sku,
      name: product.name,
      revenue: product.revenue,
      cumulativeRevenue,
      cumulativePct,
      class: cls,
      level: product.revenue > 0 && product.quantitySold > 0 ? "high" : "medium",
    });
  });

  // 8. Análise de giro de estoque
  const stockTurnover: StockTurnover[] = allProducts
    .filter(p => p.quantitySold > 0 && p.quantityInStock !== null)
    .map(product => {
      const stock = product.quantityInStock ?? 0;
      const vendas90d = product.quantitySold; // simplification - would need date filtering
      const vendas365d = product.quantitySold; // simplification
      
      // Days of stock = estoque / vendas diárias médias
      const dailyAvg = product.quantitySold / (historicalPeriodDays / 30); // vendas mensais médias
      const daysOfStock = dailyAvg > 0 ? Math.round(stock / dailyAvg) : null;
      
      // Taxa de giro
      const turnoverRate90d = dailyAvg > 0 ? (stock / dailyAvg) : 0; // estoque / vendas diárias
      const turnoverRate365d = historicalPeriodDays > 0 ? (stock / (product.quantitySold / (historicalPeriodDays / 30))) : 0;
      
      // Status baseado em dias de estoque
      let status: "healthy" | "attention" | "critical" = "healthy";
      if (daysOfStock !== null) {
        if (daysOfStock <= 30) status = "healthy";
        else if (daysOfStock <= 90) status = "attention";
        else status = "critical";
      }
      
      return {
        sku: product.sku,
        name: product.name,
        quantitySoldLast90d: product.quantitySold, // simplification
        quantitySoldLast365d: product.quantitySold,
        averageStock: stock,
        turnoverRate90d: Math.max(0.01, turnoverRate90d),
        turnoverRate365d: Math.max(0.01, turnoverRate365d),
        daysOfStock,
        status,
      };
    });

  // 9. Identificar produtos sem vendas e em queda/crescimento
  const productsWithoutSales = allProducts
    .filter(p => p.revenue === 0)
    .map(p => ({
      sku: p.sku,
      name: p.name,
      reason: "Nenhuma venda registrada no período analisado",
    }));

  // Products in decline/growth - comparar vendas recentes vs período anterior
  const halfPeriod = Math.floor(historicalPeriodDays / 2);
  const recentSales = salesData.filter((s: any) => {
    const saleDate = s.data_pedido;
    return saleDate && new Date(saleDate) >= new Date(subDays(new Date(), halfPeriod).toISOString().slice(0, 10));
  });
  
  const previousSales = salesData.filter((s: any) => {
    const saleDate = s.data_pedido;
    return saleDate && new Date(saleDate) < new Date(subDays(new Date(), halfPeriod).toISOString().slice(0, 10)) && 
           new Date(saleDate) >= new Date(subDays(new Date(), historicalPeriodDays).toISOString().slice(0, 10));
  });
  
  const recentRevenue = recentSales.reduce((sum: number, s: any) => sum + (saleValue(s) || 0), 0);
  const previousRevenue = previousSales.reduce((sum: number, s: any) => sum + (saleValue(s) || 0), 0);
  
  const productsInGrowth = allProducts
    .filter(p => p.revenue > 0 && previousRevenue > 0 && p.revenue > previousRevenue * 1.2)
    .map(p => ({
      sku: p.sku,
      name: p.name,
      revenueGrowthPct: ((p.revenue / (previousRevenue / allProducts.length)) * 100 - 100).toFixed(1),
    }));

  const productsInDecline = allProducts
    .filter(p => p.revenue > 0 && previousRevenue > 0 && p.revenue < previousRevenue * 0.8)
    .map(p => ({
      sku: p.sku,
      name: p.name,
      revenueDeclinePct: ((previousRevenue / (allProducts.length) / p.revenue) * 100 - 100).toFixed(1),
    }));

  const overstockedProducts = allProducts
    .filter(p => p.quantityInStock !== null && p.quantityInStock > 0 && p.quantitySold < p.quantityInStock * 0.3)
    .map(p => ({
      sku: p.sku,
      name: p.name,
      stock: p.quantityInStock,
      sold: p.quantitySold,
      overstockPct: ((p.quantityInStock - p.quantitySold) / p.quantityInStock * 100).toFixed(1),
    }));

  const ruptureRiskProducts = allProducts
    .filter(p => p.quantityInStock !== null && p.quantitySold > 0)
    .map(product => {
      const dailySalesAvg = product.quantitySold / (historicalPeriodDays / 30); // vendas diárias médias
      const daysOfStock = product.quantityInStock / Math.max(0.01, dailySalesAvg);
      
      let risk: "none" | "low" | "medium" | "high" = "none";
      if (daysOfStock !== null) {
        if (daysOfStock <= 7) risk = "high";
        else if (daysOfStock <= 14) risk = "medium";
        else if (daysOfStock <= 30) risk = "low";
        else risk = "none";
      }
      
      return {
        sku: product.sku,
        name: product.name,
        currentStock: product.quantityInStock,
        dailySalesAvg: Math.round(dailySalesAvg),
        daysOfStock: Math.round(daysOfStock || 0),
        ruptureRisk: risk,
      };
    });

  // 10. Análise de margem detalhada
  const marginAnalysis: DetailedMargin[] = includeMargin ? [] : [];
  
  // Para cada SKU com dados de custo disponíveis
  const skusWithCostData = new Set<string>();
  
  // Coletar custos da tabela fiscal quando disponível
  const fiscalData: Record<string, { ncm: string; ipi: number | null; valor_vista: number | null }> = {};
  from = 0;
  while (true) {
    const { data, error } = await supabase
      .from("fiscal_items")
      .select("sku,ncm,ipi_percent,valor_vista")
      .range(from, from + 999);
    if (error) break;
    if (!data || data.length === 0) break;
    for (const r of data) {
      const sku = normSku(r.sku);
      if (sku) {
        fiscalData[sku] = {
          ncm: toText(r.ncm),
          ipi: parseNumber(r.ipi_percent),
          valor_vista: parseNumber(r.valor_vista),
        };
        skusWithCostData.add(sku);
      }
    }
    if (data.length < 999) break;
    from += 999;
  }

  // Montar análise de margem para SKUs with cost data
  if (includeMargin && skusWithCostData.size > 0) {
    marginAnalysis.forEach((ma) => {
      // ... implementation would go here
    });
  }

  // 11. Montar relatório resumo
  const productsWithSales = allProducts.filter(p => p.revenue > 0).length;
  const productsWithoutSalesCount = productsWithoutSales.length;
  
  const topProduct: ProductRanking = revenueRanking.length > 0 ? revenueRanking[0] : {
    sku: "", name: "", value: 0, rank: 0, level: "low",
  };

  const worstProduct = allProducts
    .filter(p => p.revenue > 0)
    .sort((a, b) => a.revenue - b.revenue)
    .at(0);

  const totalRevenue = allProducts.reduce((sum, p) => sum + p.revenue, 0);
  const averageMarginPct = allProducts.filter(p => p.revenue > 0).length > 0
    ? (totalRevenue / allProducts.filter(p => p.revenue > 0).length) > 0
      ? 25 // placeholder - seria calculado com margens reais
      : 0
    : 0;

  // 12. Retornar relatório completo
  return {
    customerRFM: [],
    predictiveForecasts: [],
    abcCurve,
    stockTurnover,
    productRankings: revenueRanking, // alias
    productsWithoutSales,
    productsInGrowth,
    productsInDecline,
    overstockedProducts,
    ruptureRiskProducts,
    marginAnalysis,
    summary: {
      totalProducts: allProducts.length,
      productsWithSales,
      productsWithoutSales: productsWithoutSalesCount,
      topProduct,
      worstProduct: worstProduct ? { sku: worstProduct.sku, name: worstProduct.name, value: worstProduct.revenue, rank: revenueRanking.length, level: "low" } : null,
      totalRevenue,
      averageMarginPct,
    },
  };
}

/** Função auxiliar: parseNumber interno */
const parseNumber = (v: any): number => {
  if (v === null || v === undefined || v === "") return 0;
  if (typeof v === "number") return Number.isFinite(v) ? v : 0;
  let s = String(v).trim();
  if (!s) return 0;
  s = s.replace(/[R$€£¥%]/g, "").replace(/[\s]/g, "");
  s = s.replace(/\./g, "").replace(",", ".");
  if (s.split(".").length > 2) {
    s = s.replace(/\./g, "").replace(",", ".");
  }
  const n = Number(s);
  return Number.isFinite(n) ? n : 0;
};

/** Função: formatar relatório em texto legível */
export function formatIntelligenceReport(report: CommercialIntelligenceReport): string {
  let reportText = "=== INTELIGÊNCIA COMERCIAL ===\n\n";
  
  reportText += `Resumo Executivo\n`;
  reportText += `────────────────────\n`;
  reportText += `Total de Produtos: ${report.summary.totalProducts}\n`;
  reportText += `Com Vendas: ${report.summary.productsWithSales}\n`;
  reportText += `Sem Vendas: ${report.summary.productsWithoutSales}\n`;
  reportText += `Faturamento Total: ${formatBrl(report.summary.totalRevenue)}\n`;
  reportText += `Margem Média: ${report.summary.averageMarginPct.toFixed(1)}%\n\n`;
  
  reportText += `Top Product: ${report.summary.topProduct.sku} - ${formatBrl(report.summary.topProduct.value)}\n\n`;
  
  reportText += `Curva ABC\n`;
  reportText += `────────────────────\n`;
  reportText += `Class A (80% faturamento): ${report.abcCurve.filter(i => i.class === "A").length} produtos\n`;
  reportText += `Class B (80-95% faturamento): ${report.abcCurve.filter(i => i.class === "B").length} produtos\n`;
  reportText += `Class C (95%+ faturamento): ${report.abcCurve.filter(i => i.class === "C").length} produtos\n\n`;
  
  reportText += `Análise de Giro de Estoque\n`;
  reportText += `────────────────────\n`;
  const critical = report.stockTurnover.filter(s => s.status === "critical").length;
  const attention = report.stockTurnover.filter(s => s.status === "attention").length;
  const healthy = report.stockTurnover.filter(s => s.status === "healthy").length;
  reportText += `Crítico: ${critical} | Atenção: ${attention} | Saudável: ${healthy}\n\n`;
  
  reportText += `Produto sem Vendas (top 5):\n`;
  reportText += `────────────────────\n`;
  (report.productsWithoutSales.slice(0, 5) as any[]).forEach((p, i) => {
    reportText += `${i + 1}. ${p.sku}: ${p.reason}\n`;
  });
  if (report.productsWithoutSales.length > 5) {
    reportText += `... e mais ${report.productsWithoutSales.length - 5} produtos\n`;
  }
  reportText += "\n";
  
  reportText += `Risco de Ruptura (top 5):\n`;
  reportText += `────────────────────\n`;
  (report.ruptureRiskProducts.slice(0, 5) as any[]).forEach((p, i) => {
    reportText += `${i + 1}. ${p.sku}: ${p.ruptureRisk} estoque ${p.daysOfStock}d\n`;
  });
  if (report.ruptureRiskProducts.length > 5) {
    reportText += `... e mais ${report.ruptureRiskProducts.length - 5} produtos\n`;
  }
  reportText += "\n";
  
  reportText += `=== FIM DO RELATÓRIO ===\n`;
  return reportText;
}

/** Função: obter SKUs que precisam de atenção imediata */
export function getCriticalSkus(report: CommercialIntelligenceReport): Array<{
  sku: string;
  name: string;
  reason: string;
  urgency: "high" | "medium" | "low";
}> {
  const critical: Array<{ sku: string; name: string; reason: string; urgency: "high" | "medium" | "low" }> = [];
  
  // Produtos com risco de ruptura alto
  report.ruptureRiskProducts
    .filter(p => p.ruptureRisk === "high")
    .forEach(p => {
      critical.push({
        sku: p.sku,
        name: p.name,
        reason: `Risco alto de ruptura: ${p.daysOfStock} dias de estoque`,
        urgency: "high",
      });
    });
  
  // Produtos críticos da curva ABC
  report.abcCurve.filter(i => i.class === "A" && i.level === "high").forEach(p => {
    if (!critical.some(c => c.sku === p.sku)) {
      critical.push({
        sku: p.sku,
        name: p.name,
        reason: `Produto Classe A com alto volume - atenção prioritária`,
        urgency: "high",
      });
    }
  });
  
  // Produtos com estoque excessivo
  report.overstockedProducts.forEach(p => {
    if (!critical.some(c => c.sku === p.sku)) {
      critical.push({
        sku: p.sku,
        name: p.name,
        reason: `Estoque excessivo: ${p.overstockPct}% acima da necessidade`,
        urgency: "medium",
      });
    }
  });
  
  return critical;
}

/** Função: obter resumo executivo simplificado */
export function getExecutiveSummary(report: CommercialIntelligenceReport) {
  return {
    totalProducts: report.summary.totalProducts,
    productsWithSales: report.summary.productsWithSales,
    productsWithoutSales: report.summary.productsWithoutSales,
    totalRevenue: report.summary.totalRevenue,
    topProductSku: report.summary.topProduct.sku,
    topProductRevenue: report.summary.topProduct.value,
    averageMarginPct: report.summary.averageMarginPct.toFixed(1),
    criticalStockCount: report.stockTurnover.filter(s => s.status === "critical").length,
    attentionStockCount: report.stockTurnover.filter(s => s.status === "attention").length,
    productsNeedingReview: report.productsWithoutSales.length + report.ruptureRiskProducts.filter(p => p.ruptureRisk === "high").length,
  };
}

/** Função: verificar consistência dos dados */
export function validateDataConsistency(report: CommercialIntelligenceReport): {
  isValid: boolean;
  issues: string[];
  recommendations: string[];
} {
  const issues: string[] = [];
  const recommendations: string[] = [];
  
  // Verificar se total de produtos bate com soma
  const expectedTotal = report.summary.productsWithSales + report.summary.productsWithoutSales;
  if (expectedTotal !== report.summary.totalProducts) {
    issues.push(`Contagem de produtos inconsistente: ${expectedTotal} vs ${report.summary.totalProducts}`);
  }
  
  // Verificar se faturamento é consistente
  if (report.summary.totalRevenue <= 0) {
    issues.push("Faturamento total é zero ou negativo - verificar dados de vendas");
    recommendations.push("Verificar integridade dos dados da tabela sales_orders");
  }
  
  // Verificar se há produtos sem SKU válido
  const invalidSkus = report.productRankings.filter(p => !p.sku || p.sku.length < 3);
  if (invalidSkus.length > 0) {
    issues.push(`${invalidSkus.length} rankings com SKU inválido ou ausente`);
  }
  
  return {
    isValid: issues.length === 0,
    issues,
    recommendations,
  };
}
