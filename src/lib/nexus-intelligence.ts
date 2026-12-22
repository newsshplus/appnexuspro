import { startOfDay, endOfDay, startOfMonth, endOfMonth } from "date-fns";
import { supabase } from "@/integrations/supabase/client";
import { toText, norm, normSku } from "@/pages/ComprasChinaPage";
import { isCountableSale, saleValue } from "@/lib/salesRules";
import { crossMatchData, ProductMatch, MatchLevel } from "@/lib/data-crosslayer";
import { generateCommercialIntelligence } from "@/lib/commercial-intelligence";
import { parseNumber } from "@/pages/ComprasChinaPage";
import { formatBrl, formatNumber } from "@/lib/utils";


const daysAgo = (n: number) => new Date(Date.now() - n * 86400000);

function withAbortSignal(query: any, signal?: AbortSignal) {
  return signal ? query.abortSignal(signal) : query;
}

async function loadAbandonedCartSummary(days: number, includeRecovery = false, signal?: AbortSignal) {
  const since = daysAgo(days).toISOString();
  const { data: rows, error } = await withAbortSignal(
    supabase
      .from("magento_abandoned_carts")
      .select("id,magento_quote_id,total_value,updated_at,items,checkout_step")
      .gte("updated_at", since)
      .lte("updated_at", new Date().toISOString())
      .order("updated_at", { ascending: false }),
    signal,
  );
  if (error) return { data: null, error };
  const carts = (rows || []).map((row: any) => ({
    ...row, created_at: row.updated_at, quoteId: row.magento_quote_id ?? null, totalValue: Number(row.total_value) || 0, raw: row,
  }));
  const totalValue = carts.reduce((sum: number, cart: any) => sum + cart.totalValue, 0);
  const summary: any = { data: carts, count: carts.length, totalValue, avgValue: carts.length ? totalValue / carts.length : 0 };
  if (includeRecovery) {
    const { data: paidOrders, error: ordersError } = await withAbortSignal(
      supabase
        .from("pdv_orders")
        .select("quote_id,status,source,total_value,created_at")
        .eq("source", "abandoned_cart")
        .eq("status", "paid")
        .not("quote_id", "is", null)
        .gte("created_at", since)
        .order("created_at", { ascending: false }),
      signal,
    );
    if (ordersError) return { data: null, error: ordersError };
    const paidByQuote = new Map<string, number>();
    (paidOrders || []).forEach((order: any) => {
      const quoteId = String(order.quote_id || "").trim();
      if (quoteId && !paidByQuote.has(quoteId)) paidByQuote.set(quoteId, Number(order.total_value) || 0);
    });
    const recovered = carts.filter((cart: any) => cart.quoteId && paidByQuote.has(String(cart.quoteId)));
    summary.recoveredCount = recovered.length;
    summary.recoveredValue = recovered.reduce((sum: number, cart: any) => sum + (paidByQuote.get(String(cart.quoteId)) || 0), 0);
    summary.recoveryRate = carts.length ? (recovered.length / carts.length) * 100 : 0;
  }
  return { data: summary, error: null };
}

function formatSectorTrend(data: any[], direction: "growth" | "decline"): string {
  const now = Date.now();
  const currentCutoff = now - 45 * 86400000;
  const previousCutoff = now - 90 * 86400000;
  const sectors = new Map<string, { current: number; previous: number }>();
  (data || []).filter((row) => isCountableSale(row)).forEach((row) => {
    const timestamp = row.data_pedido ? new Date(row.data_pedido).getTime() : NaN;
    if (!Number.isFinite(timestamp) || timestamp > now || timestamp < previousCutoff) return;
    const category = String(row.categoria || "Não informado").trim();
    const values = sectors.get(category) || { current: 0, previous: 0 };
    if (timestamp >= currentCutoff) values.current += saleValue(row);
    else values.previous += saleValue(row);
    sectors.set(category, values);
  });
  const comparable = [...sectors.entries()]
    .filter(([, values]) => values.previous > 0)
    .map(([category, values]) => ({
      category, current: values.current, previous: values.previous,
      change: ((values.current - values.previous) / values.previous) * 100,
    }));
  const ordered = comparable.sort((a, b) => direction === "growth" ? b.change - a.change : a.change - b.change).slice(0, 5);
  if (!ordered.length) return "Não há histórico comparável suficiente por setor nos últimos 90 dias.";
  const title = direction === "growth" ? "Setores com maior crescimento (45 dias vs 45 dias anteriores):" : "Setores com maior queda (45 dias vs 45 dias anteriores):";
  return title + "\n" + ordered.map((item) =>
    `- ${item.category}: ${item.change >= 0 ? "+" : ""}${item.change.toFixed(1)}% | actual R$ ${formatBrl(item.current)} | anterior R$ ${formatBrl(item.previous)}`
  ).join("\n");
}


/** Tipos de intenção reconhecida */
export type IntentType =
  | "sales_daily" // Quanto vendemos hoje?
  | "sales_best_day" // Qual foi o melhor dia deste mês?
  | "top_products" // Quais os 20 produtos mais vendidos?
  | "sector_growth" // Qual setor está a crescer?
  | "sector_decline" // Qual setor está a perder vendas?
  | "products_restock" // Quais produtos precisam de reposição?
  | "china_products" // Quais produtos comprados na China ainda não venderam?
  | "supplier_prices" // Quais fornecedores têm melhores preços?
  | "abandoned_carts" // Quantos carrinhos abandonados?
  | "abandoned_recovery" // Quanto recuperámos?
  | "pdv_performance" // Qual é o desempenho do PDV?
  | "high_margin" // Quais produtos têm maior margem?
  | "sales_evolution" // Evolução das vendas nos últimos 90 dias?
  | "custom"; // Consulta personalizada

/** Resposta da IA */
export interface NexusResponse {
  success: boolean;
  answer: string;
  intent: IntentType;
  data: any;
  charts?: any;
  table?: any;
  explanation: string;
  data_source: string;
  confidence: number; // 0-100
  has_more: boolean; // Se há mais dados disponíveis
  suggestions: string[]; // Próximas perguntas sugeridas
}

/** Contexto da pergunta para melhorar o entendimento */
export interface QuestionContext {
  user_role: "admin" | "seller" | "viewer";
  allowed_sources: ("magento" | "google-feed" | "compras-china" | "fiscal" | "sales" | "inventory" | "pdv" | "abandoned")[];
  date_range?: { from: string; to: string };
  filters?: Record<string, any>;
  previous_intent?: IntentType;
  previous_answer?: string;
  previous_explanation?: string;
  previous_data_source?: string;
  signal?: AbortSignal;
}

/** Mapeamento de intenções para consultas */
const INTENT_MAPPING: Partial<Record<IntentType, {
  title: string;
  description: string;
  query_builder: (context: QuestionContext) => any;
  formatter: (data: any) => string;
  chart_config?: {
    type: "bar" | "line" | "pie" | "area";
    title: string;
    x_axis: string;
    y_axis: string;
  };
}>> = {
  ["sales_daily"]: {
    title: "Faturamento de Hoje",
    description: "Total vendido no dia atual",
    query_builder: (context) => {
      const today = new Date();
      return withAbortSignal(
        supabase
          .from("sales_orders")
          .select("sku,quantidade,valor_total,valor_sem_frete,data_pedido,status,categoria")
          .gte("data_pedido", startOfDay(today).toISOString())
          .lte("data_pedido", endOfDay(today).toISOString()),
        context.signal,
      );
    },
    formatter: (rows: any[]) => {
      const validRows = (rows || []).filter((row) => isCountableSale(row));
      const value = validRows.reduce((total, row) => total + saleValue(row), 0);
      return `Faturamento válido de hoje: R$ ${formatBrl(value)} em ${validRows.length} registo(s).`;
    },
  },
  ["sales_best_day"]: {
    title: "Melhor Dia do Mês",
    description: "Dia com maior faturamento no mês atual",
    query_builder: (context) => {
      const month_start = startOfMonth(new Date()).toISOString();
      const month_end = endOfMonth(new Date()).toISOString();
      return withAbortSignal(
        supabase
        .from("sales_orders")
        .select("data_pedido,valor_sem_frete,status,categoria")
        .gte("data_pedido", month_start)
        .lte("data_pedido", month_end),
        context.signal,
      );
    },
    formatter: (data: any[]) => {
      const validRows = (data || []).filter((row: any) => isCountableSale(row) && row.data_pedido);
      if (validRows.length === 0) return "Não há vendas faturáveis para este mês.";
      const byDay = new Map<string, number>();
      validRows.forEach((row: any) => {
        const day = String(row.data_pedido).slice(0, 10);
        byDay.set(day, (byDay.get(day) || 0) + saleValue(row));
      });
      const [bestDay, bestValue] = [...byDay.entries()].sort((a, b) => b[1] - a[1])[0];
      return `O melhor dia foi ${new Date(`${bestDay}T12:00:00`).toLocaleDateString(
        "pt-BR"
      )} com R$ ${formatBrl(bestValue)} em faturamento válido.`;
    },
  },
  ["top_products"]: {
    title: "Top 20 Produtos Mais Vendidos",
    description: "Ranking de produtos por quantidade vendida",
    query_builder: (context) => {
      return withAbortSignal(
        supabase
          .from("vw_vendas_produto" as any)
          .select("sku,quantidade,valor_faturavel,is_faturavel,data_pedido")
          .gte("data_pedido", daysAgo(30).toISOString())
          .order("data_pedido", { ascending: false })
          .limit(5000),
        context.signal,
      );
    },
    formatter: (data: any[]) => {
      const totals = new Map<string, { quantity: number; value: number }>();
      (data || []).filter((row: any) => isCountableSale(row)).forEach((row: any) => {
        const sku = String(row.sku || "").trim();
        if (!sku) return;
        const current = totals.get(sku) || { quantity: 0, value: 0 };
        current.quantity += Math.max(0, Number(row.quantidade) || 0);
        current.value += saleValue(row);
        totals.set(sku, current);
      });
      if (totals.size === 0) return "Não há produtos com vendas faturáveis nos últimos 30 dias.";
      return [...totals.entries()].sort((a, b) => b[1].quantity - a[1].quantity).slice(0, 20)
        .map(([sku, total], i) => `${i + 1}. ${sku} | ${formatNumber(total.quantity)} un. | R$ ${formatBrl(total.value)}`)
        .join("\n");
    },
    chart_config: {
      type: "bar",
      title: "Top 20 Produtos por Quantidade",
      x_axis: "Produto (SKU)",
      y_axis: "Quantidade Vendida",
    },
  },
  ["sector_growth"]: {
    title: "Setor em Crescimento",
    description: "Setor com maior crescimento de vendas",
    query_builder: (context) => {
      return withAbortSignal(
        supabase
        .from("sales_orders")
        .select("categoria,sku,quantidade,valor_sem_frete,status,data_pedido")
        .gte("data_pedido", daysAgo(90).toISOString())
        .limit(10000),
        context.signal,
      );
    },
    formatter: (data: any[]) => formatSectorTrend(data, "growth"),
    chart_config: {
      type: "bar",
      title: "Faturamento por Setor (Últimos 90 dias)",
      x_axis: "Setor",
      y_axis: "Faturamento (R$)",
    },
  },
  ["sector_decline"]: {
    title: "Setor com Queda de Vendas",
    description: "Setor com maior diminuição de vendas",
    query_builder: (context) => {
      return withAbortSignal(
        supabase
          .from("sales_orders")
          .select("categoria,sku,quantidade,valor_sem_frete,status,data_pedido")
          .gte("data_pedido", daysAgo(90).toISOString())
          .limit(10000),
        context.signal,
      );
    },
    formatter: (data: any[]) => formatSectorTrend(data, "decline"),
    chart_config: {
      type: "bar",
      title: "Faturamento por Setor (Queda)",
      x_axis: "Setor",
      y_axis: "Faturamento (R$)",
    },
  },
  ["products_restock"]: {
    title: "Produtos com Necessidade de Reposição",
    description: "Produtos com cobertura de estoque calculada pela média de vendas faturáveis dos últimos 365 dias",
    query_builder: (context) => {
      // Usar inteligência comercial
      return generateCommercialIntelligence({
        signal: context.signal,
        historicalPeriodDays: 90,
        includePredictive: true,
        includeABC: true,
        includeRFM: false,
        includeMargin: true,
        focusSkus: undefined,
      });
    },
    formatter: (data: any) => {
      const stockTurnover = Array.isArray(data?.stockTurnover) ? data.stockTurnover : [];
      if (stockTurnover.length === 0) {
        return "Não há dados suficientes de vendas faturáveis e estoque atual para avaliar a necessidade de reposição. Confirme se as fontes de vendas e inventário estão sincronizadas.";
      }

      const critical = stockTurnover
        .filter((item: any) => item.status === "critical")
        .sort((a: any, b: any) => (a.daysOfStock ?? 0) - (b.daysOfStock ?? 0))
        .slice(0, 10);
      const attention = stockTurnover
        .filter((item: any) => item.status === "attention")
        .sort((a: any, b: any) => (a.daysOfStock ?? 0) - (b.daysOfStock ?? 0))
        .slice(0, 10);
      const overstock = stockTurnover
        .filter((item: any) => item.daysOfStock !== null && item.daysOfStock > 90)
        .sort((a: any, b: any) => (b.daysOfStock ?? 0) - (a.daysOfStock ?? 0))
        .slice(0, 5);

      const lines = [
        "ANÁLISE DE REPOSIÇÃO",
        "Base: vendas faturáveis dos últimos 365 dias e stock atual disponível.",
        "Critérios operacionais: crítico até 7 dias de cobertura; atenção de 8 a 30 dias. Estes limites são alertas de acompanhamento, não uma regra oficial de stock de segurança.",
        "",
      ];

      if (critical.length) {
        lines.push("CRÍTICO · até 7 dias de cobertura");
        critical.forEach((item: any) => lines.push(
          `- ${item.sku} | ${item.name} | stock: ${formatNumber(item.averageStock ?? 0)} | cobertura: ${item.daysOfStock ?? 0} dias | vendas 365d: ${formatNumber(item.quantitySoldLast365d)} un.`
        ));
        lines.push("");
      }
      if (attention.length) {
        lines.push("ATENÇÃO · 8 a 30 dias de cobertura");
        attention.forEach((item: any) => lines.push(
          `- ${item.sku} | ${item.name} | stock: ${formatNumber(item.averageStock ?? 0)} | cobertura: ${item.daysOfStock ?? 0} dias | vendas 365d: ${formatNumber(item.quantitySoldLast365d)} un.`
        ));
        lines.push("");
      }
      if (overstock.length) {
        lines.push("COBERTURA SUPERIOR A 90 DIAS · avaliar compra futura");
        overstock.forEach((item: any) => lines.push(
          `- ${item.sku} | ${item.name} | cobertura: ${item.daysOfStock} dias | stock atual: ${formatNumber(item.averageStock ?? 0)}`
        ));
        lines.push("");
      }
      if (!critical.length && !attention.length && !overstock.length) {
        lines.push("Não foram encontrados produtos nos limites de alerta definidos. Isto não substitui uma revisão de stock por fornecedor ou prazo de entrega.");
      }
      return lines.join("\n");
    },
    chart_config: {
      type: "bar",
      title: "Cobertura de Estoque por SKU",
      x_axis: "SKU",
      y_axis: "Dias de Estoque",
    },
  },
  ["china_products"]: {
    title: "Produtos China que ainda não venderam",
    description: "Produtos importados da China sem vendas registradas",
    query_builder: async (context) => {
      const cross = await crossMatchData({ includeSources: ["compras-china", "sales"], signal: context.signal });
      const purchases = cross.sourceData["compras-china"] || [];
      const soldSkus = new Set((cross.sourceData.sales || [])
        .filter((sale: any) => Number(sale.quantity) > 0 || Number(sale.value) > 0)
        .map((sale: any) => String(sale.sku || "").trim().toUpperCase()));
      const purchasedBySku = new Map<string, any>();
      purchases.filter((purchase: any) => purchase.source === "purchases").forEach((purchase: any) => {
        const sku = String(purchase.sku || "").trim().toUpperCase();
        if (sku && !purchasedBySku.has(sku)) purchasedBySku.set(sku, purchase);
      });
      const products = [...purchasedBySku.entries()]
        .filter(([sku]) => !soldSkus.has(sku))
        .map(([sku, purchase]) => ({
          sku, name: purchase.productName || sku,
          supplier: purchase.supplier || "Fornecedor não identificado",
          quantity: Number(purchase.quantity) || 0,
          purchaseDate: purchase.purchaseDate || null,
        }));
      return { products, totalPurchased: purchasedBySku.size, totalWithoutSales: products.length };
    },
    formatter: (data: any) => {
      const products = data?.products || [];
      if (products.length === 0) return "Não foram encontrados produtos com compra registada na China sem vendas no período disponível.";
      return `Produtos comprados sem vendas: ${products.length} de ${data.totalPurchased} SKUs comprados.\\n` +
        products.slice(0, 20).map((product: any, index: number) =>
          `${index + 1}. ${product.sku} | ${product.name} | fornecedor: ${product.supplier} | quantidade: ${product.quantity}${product.purchaseDate ? ` | compra: ${product.purchaseDate}` : ""}`
        ).join("\n");
    },  },
  ["supplier_prices"]: {
    title: "Comparação de Preços por Fornecedor",
    description: "Compara o custo unitário histórico por SKU entre fornecedores com compras registadas",
    query_builder: (context) => withAbortSignal(
      supabase
        .from("purchases")
        .select("sku,product_name,supplier,purchase_date,quantity_bought,total_value_usd")
        .not("sku", "is", null)
        .not("supplier", "is", null)
        .gt("quantity_bought", 0)
        .gt("total_value_usd", 0)
        .order("purchase_date", { ascending: false })
        .limit(5000),
      context.signal,
    ),
    formatter: (data: any[]) => {
      const bySku = new Map<string, Map<string, { name: string; quantity: number; totalUsd: number; latest: string }>>();
      (Array.isArray(data) ? data : []).forEach((row: any) => {
        const sku = String(row.sku || "").trim();
        const supplier = String(row.supplier || "").trim();
        const quantity = Number(row.quantity_bought) || 0;
        const totalUsd = Number(row.total_value_usd) || 0;
        if (!sku || !supplier || quantity <= 0 || totalUsd <= 0) return;
        if (!bySku.has(sku)) bySku.set(sku, new Map());
        const suppliers = bySku.get(sku)!;
        const current = suppliers.get(supplier) || { name: String(row.product_name || sku), quantity: 0, totalUsd: 0, latest: "" };
        current.quantity += quantity;
        current.totalUsd += totalUsd;
        const date = String(row.purchase_date || "");
        if (date > current.latest) current.latest = date;
        suppliers.set(supplier, current);
      });

      const comparisons = [...bySku.entries()].flatMap(([sku, suppliers]) => {
        if (suppliers.size < 2) return [];
        const ranked = [...suppliers.entries()].map(([supplier, values]) => ({
          sku, name: values.name, supplier,
          unitUsd: values.totalUsd / values.quantity,
          latest: values.latest,
        })).filter((item) => Number.isFinite(item.unitUsd) && item.unitUsd > 0)
          .sort((a, b) => a.unitUsd - b.unitUsd);
        if (ranked.length < 2) return [];
        const best = ranked[0];
        const highest = ranked[ranked.length - 1];
        return [{
          ...best, alternatives: ranked.length - 1,
          highestSupplier: highest.supplier, highestUnitUsd: highest.unitUsd,
          savingPct: ((highest.unitUsd - best.unitUsd) / highest.unitUsd) * 100,
        }];
      }).sort((a, b) => b.savingPct - a.savingPct).slice(0, 20);

      if (!comparisons.length) {
        const validRows = (Array.isArray(data) ? data : []).filter((row: any) =>
          String(row.sku || "").trim() && String(row.supplier || "").trim() &&
          Number(row.quantity_bought) > 0 && Number(row.total_value_usd) > 0
        );
        return validRows.length
          ? "Existem compras registadas, mas ainda não há SKUs com pelo menos dois fornecedores comparáveis."
          : "Não existem compras com SKU, fornecedor, quantidade e valor total válidos para comparar. Verifique o histórico de compras.";
      }

      return "MELHOR PREÇO HISTÓRICO POR SKU (USD por unidade)\\n" +
        comparisons.map((item, index) =>
          `${index + 1}. ${item.sku} | ${item.name}\\n   Melhor fornecedor: ${item.supplier} | USD ${item.unitUsd.toFixed(2)}/un.\\n   Maior preço observado: ${item.highestSupplier} | USD ${item.highestUnitUsd.toFixed(2)}/un.\\n   Diferença potencial: ${item.savingPct.toFixed(1)}% | ${item.alternatives + 1} fornecedores | última compra: ${item.latest || "não informada"}`
        ).join("\n");
    },
  },
  ["abandoned_carts"]: {
    title: "Carrinhos Abandonados",
    description: "Total e valor dos carrinhos abandonados",
    query_builder: (context) => loadAbandonedCartSummary(30, false, context.signal),
    formatter: (data: any) => {
      const { data: carts, count, totalValue, avgValue } = data || {};
      if (!carts || carts.length === 0) return "Não há carrinhos abandonados registrados.";
      return `Total de carrinhos: ${count}\nValor total abandonado: R$ ${formatBrl(totalValue)}\nMédia por carrinho: R$ ${formatBrl(avgValue)}`;
    },
    chart_config: {
      type: "pie",
      title: "Distribuição de Carrinhos Abandonados",
      x_axis: "Status",
      y_axis: "Quantidade",
    },
  },
  ["abandoned_recovery"]: {
    title: "Recuperação de Carrinhos",
    description: "Valor recuperado e taxa de sucesso",
    query_builder: (context) => loadAbandonedCartSummary(90, true, context.signal),
    formatter: (data: any) => {
      const { data: carts, count, totalValue, avgValue, loading } = data || {};
      if (loading || !carts || carts.length === 0)
        return "Não há dados de carrinhos abandonados disponíveis.";
      
      return `Total abandonado: R$ ${formatBrl(totalValue)}\\nRecuperados: ${data.recoveredCount || 0} de ${count} carrinhos\\nValor recuperado: R$ ${formatBrl(data.recoveredValue || 0)}\\nTaxa de recuperação: ${(data.recoveryRate || 0).toFixed(1)}%`;
    },
    chart_config: {
      type: "pie",
      title: "Recuperação de Carrinhos",
      x_axis: "Status",
      y_axis: "Valor (R$)",
    },
  },
  ["pdv_performance"]: {
    title: "Desempenho do PDV",
    description: "Indicadores do PDV: propostas, conversões, ticket médio",
    query_builder: (context) => {
      const since = daysAgo(30).toISOString();
      return withAbortSignal(
        supabase
        .from("pdv_orders")
        .select(
          "id,status,total_value,sent_via_whatsapp_at,created_at,payment_link"
        )
        .gte("created_at", since),
        context.signal,
      );
    },
    formatter: (data: any[]) => {
      if (!data || data.length === 0) return "Não há propostas PDV registradas.";
      
      const total = data.length;
      const paid = data.filter((o) => o.status === "paid").length;
      const sent = data.filter((o) => o.sent_via_whatsapp_at).length;
      const totalValue = data.reduce(
        (sum, o) => sum + (o.total_value || 0),
        0
      );
      const convertedValue = data
        .filter((o) => o.status === "paid")
        .reduce((sum, o) => sum + (o.total_value || 0), 0);
      
      const conversionRate = total > 0 ? (paid / total) * 100 : 0;
      const sentConversion = total > 0 ? (sent / total) * 100 : 0;
      
      return [
        "DESEMPENHO DO PDV (últimos 30 dias)",
        `Propostas registadas: ${total}`,
        `Propostas enviadas por WhatsApp: ${sent} (${sentConversion.toFixed(1)}%)`,
        `Propostas pagas: ${paid}`,
        `Taxa de conversão em pagamento: ${conversionRate.toFixed(1)}%`,
        `Valor total das propostas: R$ ${formatBrl(totalValue)}`,
        `Valor convertido em pagamentos: R$ ${formatBrl(convertedValue)}`,
        `Ticket médio das propostas: R$ ${formatBrl(total ? totalValue / total : 0)}`,
      ].join("\n");
    },
    chart_config: {
      type: "bar",
      title: "Desempenho do PDV (Últimos 30 dias)",
      x_axis: "Status",
      y_axis: "Quantidade",
    },
  },
  ["high_margin"]: {
    title: "Produtos com Maior Margem",
    description: "Produtos com maior margem de lucro",
    query_builder: (context) => {
      return generateCommercialIntelligence({
        signal: context.signal,
        historicalPeriodDays: 365,
        includePredictive: false,
        includeABC: true,
        includeRFM: false,
        includeMargin: true,
        focusSkus: undefined,
      });
    },
    formatter: (data: any) => {
      const marginAnalysis = Array.isArray(data?.marginAnalysis) ? data.marginAnalysis : [];
      if (!marginAnalysis || marginAnalysis.length === 0) {
        return "Não há dados de margem disponíveis.";
      }
      return marginAnalysis
        .slice(0, 10)
        .map(
          (m: any, i: number) =>
            `${i + 1}. ${m.sku}: margem ${m.marginPct.toFixed(1)}% (R$ ${m.marginEstimada.toFixed(0)})`
        )
        .join("\n");
    },
    chart_config: {
      type: "bar",
      title: "Top 10 Produtos por Margem",
      x_axis: "SKU",
      y_axis: "Margem %",
    },
  },
  ["sales_evolution"]: {
    title: "Evolução das Vendas (90 dias)",
    description: "Evolução diária/semanal/mensal das vendas",
    query_builder: (context) => {
      return withAbortSignal(
        supabase
        .from("sales_orders")
        .select("data_pedido,quantidade,valor_sem_frete,status,categoria")
        .gte("data_pedido", daysAgo(90).toISOString())
        .order("data_pedido", { ascending: true }),
        context.signal,
      );
    },
    formatter: (data: any[]) => {
      if (!data || data.length === 0) return "Não há dados de vendas para os últimos 90 dias.";
      
      // Agrupar por dia
      const daily = data.filter((row: any) => isCountableSale(row)).reduce((acc: any, row) => {
        const timestamp = row.data_pedido ? new Date(row.data_pedido).getTime() : NaN;
        if (!Number.isFinite(timestamp) || timestamp > Date.now()) return acc;
        const date = new Date(timestamp).toISOString().slice(0, 10);
        if (!acc[date]) acc[date] = { quantity: 0, value: 0 };
        acc[date].quantity += Math.max(0, Number(row.quantidade) || 0);
        acc[date].value += saleValue(row);
        return acc;
      }, {});
      
      let response = "Evolução das vendas (últimos 90 dias):\n";
      const sortedDates = Object.keys(daily).sort();
      // Mostrar últimos 15 dias
      const recent = sortedDates.slice(-15);
      recent.forEach((date) => {
        const d = daily[date];
        response += `- ${new Date(date).toLocaleDateString("pt-BR")}: R$ ${formatBrl(
          d.value
        )} (${formatNumber(d.quantity)} unid)\n`;
      });
      if (sortedDates.length > 15) {
        response += `... e mais ${sortedDates.length - 15} dias.\n`;
      }
      return response;
    },
    chart_config: {
      type: "line",
      title: "Evolução de Vendas - Últimos 90 dias",
      x_axis: "Data",
      y_axis: "Faturamento (R$)",
    },
  },
};

/** Normaliza acentos e espaços para comparar perguntas em português. */
function normalizeIntentQuestion(question: string): string {
  return question
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/\s+/g, " ")
    .trim();
}

/** Classificador de intenções em linguagem natural */
function classifyIntent(question: string, previousIntent?: IntentType): {
  intent: IntentType;
  confidence: number;
  extracted: Record<string, any>;
} {
  const normalized = normalizeIntentQuestion(question);
  const extracted: Record<string, any> = {};

  const patterns: Array<{ regex: RegExp; intent: IntentType; weight: number }> = [
    { regex: /\bquanto\s+(?:vendemos|vendeu|faturamos|faturou|foi vendido)\s+(?:nos?\s+)?hoje\b|\bvendas?\s+de\s+hoje\b/, intent: "sales_daily", weight: 0.95 },
    { regex: /\bmelhor\s+dia\b.*\bmes\b|\bdia\s+com\s+maior\s+faturamento\b/, intent: "sales_best_day", weight: 0.9 },
    { regex: /\b(?:top\s*\d+\s+produtos?|produtos?\s+mais\s+vendidos|\d+\s+produtos?\s+mais\s+vendidos)\b/, intent: "top_products", weight: 0.95 },
    { regex: /\bsetor\b.*\b(?:crescer|crescimento|aumentar)\b/, intent: "sector_growth", weight: 0.85 },
    { regex: /\bsetor\b.*\b(?:perder\s+vendas|queda|cair|diminuir)\b/, intent: "sector_decline", weight: 0.85 },
    { regex: /\bprodutos?\b.*\b(?:reposicao|repor|estoque baixo|stock baixo)\b|\bprecisam?\s+de\s+reposicao\b/, intent: "products_restock", weight: 0.9 },
    { regex: /\bprodutos?\b.*\bchina\b.*\b(?:nao\s+(?:venderam|foram vendidos)|sem vendas|ainda nao venderam)\b|\bcompras?\s+da\s+china\b.*\bsem vendas\b/, intent: "china_products", weight: 0.9 },
    { regex: /\bfornecedores?\b.*\b(?:melhores?\s+precos?|menor(?:es)?\s+precos?|comparar\s+precos?)\b/, intent: "supplier_prices", weight: 0.85 },
    { regex: /\bcarrinhos?\b.*\babandonad\w*\b/, intent: "abandoned_carts", weight: 0.9 },
    { regex: /\b(?:recuperamos|recuperado|recuperacao)\b.*\bcarrinhos?\b|\bquanto\s+recuperamos\b/, intent: "abandoned_recovery", weight: 0.85 },
    { regex: /\bpdv\b.*\b(?:desempenho|performance|resultados?)\b|\bdesempenho\s+do\s+pdv\b/, intent: "pdv_performance", weight: 0.85 },
    { regex: /\bprodutos?\b.*\bmaior\s+margem\b|\bmargem\s+(?:de\s+lucro\s+)?dos?\s+produtos?\b/, intent: "high_margin", weight: 0.85 },
    { regex: /\bevolucao\b.*\bvendas?\b|\bvendas?\b.*\bevolucao\b/, intent: "sales_evolution", weight: 0.9 },
  ];

  let bestMatch: { intent: IntentType; confidence: number } = { intent: "custom", confidence: 0 };
  for (const pattern of patterns) {
    if (pattern.regex.test(normalized) && pattern.weight > bestMatch.confidence) {
      bestMatch = { intent: pattern.intent, confidence: pattern.weight };
    }
  }

  const isContextualFollowUp = /^(?:e\s+)?(?:desses?|dessas?|destes?|destas?|nesse|nessa|neste|nesta|nisso|sobre isso|mais detalhes|detalhe melhor|explique melhor|por que|porque|qual deles|qual delas)\b/.test(normalized);
  if (bestMatch.intent === "custom" && previousIntent && isContextualFollowUp) {
    bestMatch = { intent: previousIntent, confidence: 0.65 };
  }

  const timeMatch = normalized.match(/(\d+)\s*dias?/);
  if (timeMatch) extracted.days = Number.parseInt(timeMatch[1], 10);

  const sectorMatch = normalized.match(/\b(?:setor|categoria|departamento)\s+([a-z0-9_-]+)/);
  if (sectorMatch) extracted.sector = sectorMatch[1];

  return { intent: bestMatch.intent, confidence: bestMatch.confidence, extracted };
}

/** Executor seguro de consultas com cancelamento real dos pedidos Supabase. */
export async function safeExecuteQuery(
  queryBuilder: any,
  context: QuestionContext
): Promise<any> {
  const controller = new AbortController();
  const externalSignal = context.signal;
  let timeoutId: ReturnType<typeof setTimeout> | undefined;
  let externalAbortHandler: (() => void) | undefined;
  let timedOut = false;

  try {
    if (externalSignal?.aborted) {
      return { error: "Consulta cancelada pelo utilizador.", data: [] };
    }

    let rejectExternalAbort: ((reason?: unknown) => void) | undefined;
    const externalAbort = externalSignal
      ? new Promise((_, reject) => { rejectExternalAbort = reject; })
      : null;
    externalAbortHandler = () => {
      controller.abort();
      rejectExternalAbort?.(new Error("Consulta cancelada pelo utilizador."));
    };
    externalSignal?.addEventListener("abort", externalAbortHandler, { once: true });

    const executionContext: QuestionContext = {
      user_role: "viewer",
      allowed_sources: ["magento", "google-feed", "sales", "inventory"],
      ...context,
      signal: controller.signal,
    };

    const pending = Promise.resolve().then(() =>
      typeof queryBuilder === "function" ? queryBuilder(executionContext) : queryBuilder
    );
    const timeout = new Promise((_, reject) => {
      timeoutId = setTimeout(() => {
        timedOut = true;
        controller.abort();
        reject(new Error("A consulta excedeu 30 segundos. O pedido foi cancelado. Verifique a ligação e tente novamente."));
      }, 30000);
    });

    const result: any = await Promise.race(externalAbort ? [pending, timeout, externalAbort] : [pending, timeout]);
    if (externalSignal?.aborted) {
      return { error: "Consulta cancelada pelo utilizador.", data: [] };
    }

    const isQueryResult = result && typeof result === "object" &&
      (Object.prototype.hasOwnProperty.call(result, "data") || Object.prototype.hasOwnProperty.call(result, "error"));
    const data = isQueryResult ? result.data : result;
    const error = isQueryResult ? result.error : null;

    if (error) {
      if (externalSignal?.aborted) return { error: "Consulta cancelada pelo utilizador.", data: [] };
      console.error("Erro na query segura:", error);
      return { error: error.message || String(error), data: [] };
    }
    if (!data || (Array.isArray(data) && data.length === 0)) {
      return { error: "Nenhum dado encontrado para esta pergunta", data: [] };
    }
    return { error: null, data };
  } catch (err: any) {
    if (externalSignal?.aborted) {
      return { error: "Consulta cancelada pelo utilizador.", data: [] };
    }
    console.error("Erro executando query segura:", err);
    return {
      error: timedOut
        ? "A consulta excedeu 30 segundos. O pedido foi cancelado."
        : err?.message || "Erro desconhecido ao consultar a fonte de dados",
      data: [],
    };
  } finally {
    if (timeoutId !== undefined) clearTimeout(timeoutId);
    if (externalAbortHandler) externalSignal?.removeEventListener("abort", externalAbortHandler);
  }
}

/** Formatar resposta da IA */
function formatResponse(
  intent: IntentType,
  data: any,
  config: any
): { answer: string; charts?: any; table?: any; explanation: string } {
  const formatter = INTENT_MAPPING[intent]?.formatter;
  const chartConfig = INTENT_MAPPING[intent]?.chart_config;
  
  const answer = formatter ? formatter(data) : "Resposta formatada";
  let charts;
  let table;
  
  if (chartConfig) {
    // Gerar configuração de gráfico (simplificada)
    charts = {
      type: chartConfig.type,
      title: chartConfig.title,
      config: {
        data: data,
        x_axis: chartConfig.x_axis,
        y_axis: chartConfig.y_axis,
      },
    };
  }
  
  if (data instanceof Array && data.length > 0 && !answer.includes("\n")) {
    table = data.slice(0, 10).map((row: any, i: number) => ({
      id: i,
      row,
    }));
  }
  
  const explanation = generateExplanation(intent, data, config.extracted || {});
  
  return { answer, charts, table, explanation };
}

/** Gerar explicação contextual */
function generateExplanation(
  intent: IntentType,
  data: any,
  extracted: Record<string, any>
): string {
  let explanation = "";
  
  switch (intent) {
    case "sales_daily":
      explanation = "Baseado nas vendas registradas na tabela sales_orders para hoje.";
      break;
    case "products_restock":
      explanation = "Baseado nas vendas faturáveis dos últimos 365 dias e no stock actual disponível. Os limites de cobertura são alertas operacionais, não regras oficiais de compra.";
      break;
    case "sales_evolution":
      explanation = "Mostra a evolução diária das vendas dos últimos 90 dias a partir da tabela sales_orders.";
      break;
    case "supplier_prices":
      explanation = "Compara o custo unitário histórico em USD por SKU, agrupando quantidade e valor das compras registadas por fornecedor na tabela purchases. Só compara SKUs com pelo menos dois fornecedores.";
      break;
    case "pdv_performance":
      explanation = "Indicadores calculados a partir dos registos de pdv_orders dos últimos 30 dias. A conversão considera apenas o estado paid.";
      break;
    case "abandoned_carts":
      explanation = "Baseado na tabela magento_abandoned_carts ou abandoned_carts, dependendo da fonte configurada.";
      break;
    case "abandoned_recovery":
      explanation = "Taxa de recuperação baseada em carrinhos com status 'paid' ou recuperados recentemente.";
      break;
    case "sector_growth":
      explanation = "Análise de faturamento por categoria nos últimos 90 dias a partir de sales_orders.";
      break;
    default:
      explanation = "Dados extraídos das fontes autorizadas do NexusPro.";
  }
  
  if (extracted.days) {
    explanation += ` (Período analisado: ${extracted.days} dias)`;
  }
  
  return explanation;
}

/** Gerar sugestões de perguntas */
function generateSuggestions(intent: IntentType): string[] {
  const baseSuggestions = [
    "Quanto vendemos ontem?",
    "Quais os 10 produtos mais vendidos?",
    "Qual foi o faturamento do mês passado?",
    "Quais produtos estão com estoque baixo?",
  ];
  
  // Adicionar sugestões específicas por tipo
  const specificSuggestions: Partial<Record<IntentType, string[]>> = {
    ["sales_daily"]: [
      "Quanto vendemos esta semana?",
      "Qual foi o melhor dia da semana?",
    ],
    ["top_products"]: [
      "Top 5 produtos por faturamento?",
      "Produtos com maior margem?",
    ],
    ["sector_growth"]: [
      "Setor mais lucrativo?",
      "Setor com melhor margem?",
    ],
    ["products_restock"]: [
      "Quantos produtos estão com estoque baixo?",
      "Qual o giro médio de estoque?",
    ],
    ["abandoned_carts"]: [
      "Qual a taxa de recuperação?",
      "Quais produtos são mais abandonados?",
    ],
    ["pdv_performance"]: [
      "Taxa de conversão do PDV?",
      "Quantas propostas estão pendentes?",
    ],
    ["sales_evolution"]: [
      "Evolução do mês passado?",
      "Comparação trimestral?",
    ],
  };
  
  return (
    (specificSuggestions[intent] || baseSuggestions).slice(0, 3)
  );
}

/** Hook principal: Nexus Intelligence */
export async function runNexusIntelligence(
  question: string,
  context: Partial<QuestionContext> = {}
): Promise<NexusResponse> {
  // 1. Classificar intenção
  const { intent, confidence, extracted } = classifyIntent(question, context.previous_intent);
  
  // Perguntas de seguimento são respondidas com o resultado anterior, sem repetir chamadas.
  const normalizedFollowUp = normalizeIntentQuestion(question);
  const hasPreviousAnswer = Boolean(context.previous_answer?.trim() && context.previous_intent);
  const asksForExplanation = /^(?:explique melhor|detalhe melhor|mais detalhes|pode explicar|por que|porque)\b/.test(normalizedFollowUp);
  const asksForTopItems = context.previous_intent === "top_products"
    && /\b(?:desses|dessas|destes|destas)\b/.test(normalizedFollowUp)
    && /\b(?:principais|melhores|top\s*5|cinco)\b/.test(normalizedFollowUp);

  if (hasPreviousAnswer && asksForExplanation) {
    const source = context.previous_data_source || "a fonte indicada na resposta anterior";
    const explanation = context.previous_explanation || "A resposta foi calculada a partir dos registos disponíveis e das permissões da sessão.";
    return {
      success: true,
      answer: `A consulta anterior utilizou ${source}. ${explanation}\n\nResultado anterior:\n${context.previous_answer}`,
      intent: context.previous_intent!,
      data: [],
      explanation,
      data_source: source,
      confidence: 95,
      has_more: false,
      suggestions: generateSuggestions(context.previous_intent!),
    };
  }

  if (hasPreviousAnswer && asksForTopItems) {
    const rankedLines = (context.previous_answer || "").split("\n").filter((line) => /^\s*\d+\./.test(line));
    const answer = rankedLines.length
      ? rankedLines.slice(0, 5).map((line, index) => line.replace(/^\s*\d+\./, `${index + 1}.`)).join("\n")
      : "A resposta anterior não continha um ranking que possa ser reduzido com segurança.";
    return {
      success: true,
      answer,
      intent: "top_products",
      data: [],
      explanation: "Selecção dos cinco primeiros itens do ranking devolvido na mensagem anterior, sem nova consulta à base de dados.",
      data_source: context.previous_data_source || "Contexto da conversa",
      confidence: 95,
      has_more: rankedLines.length > 5,
      suggestions: generateSuggestions("top_products"),
    };
  }

  // 2. Verificar confiança mínima
  const MIN_CONFIDENCE = 0.6;
  if (confidence < MIN_CONFIDENCE) {
    return {
      success: false,
      answer: "Não consegui entender completamente a sua pergunta. Poderia reformular?",
      intent: "custom",
      data: [],
      explanation: "Confiança baixa na interpretação da linguagem natural.",
      data_source: "Desconhecido",
      confidence: confidence * 100,
      has_more: false,
      suggestions: generateSuggestions("custom"),
    };
  }
  
  // 3. Obter configuração da intenção
  const intentConfig = INTENT_MAPPING[intent];
  
  if (!intentConfig) {
    return {
      success: false,
      answer: "Tipo de pergunta não suportado ainda. Tente reformular.",
      intent: "custom",
      data: [],
      explanation: "Intenção não mapeada no sistema.",
      data_source: "Desconhecido",
      confidence: 0,
      has_more: false,
      suggestions: generateSuggestions("custom"),
    };
  }
  
  // 4. Autorizar a intenção antes de construir ou executar qualquer consulta.
  const requiredSources: Partial<Record<IntentType, QuestionContext["allowed_sources"]>> = {
    sales_daily: ["sales"],
    sales_best_day: ["sales"],
    top_products: ["sales"],
    sector_growth: ["sales"],
    sector_decline: ["sales"],
    sales_evolution: ["sales"],
    products_restock: ["sales", "inventory"],
    china_products: ["compras-china", "google-feed"],
    supplier_prices: ["compras-china", "fiscal"],
    abandoned_carts: ["abandoned"],
    abandoned_recovery: ["abandoned"],
    pdv_performance: ["pdv"],
    high_margin: ["sales", "inventory", "compras-china"],
  };
  const allowed = context.allowed_sources || ["sales", "inventory"];
  const required = requiredSources[intent] || [];
  if (required.length === 0 || !required.every((source) => allowed.includes(source))) {
    return {
      success: false,
      answer: "Não tem permissão para consultar esta fonte de dados.",
      intent,
      data: [],
      explanation: "A consulta foi bloqueada porque a função exige fontes que não estão autorizadas para este perfil.",
      data_source: "Controlo de acesso NexusPro",
      confidence: confidence * 100,
      has_more: false,
      suggestions: generateSuggestions(intent),
    };
  }

  // 5. Construir contexto e executar query
  const queryContext: QuestionContext = {
    user_role: context.user_role || "viewer",
    allowed_sources: context.allowed_sources || ["magento", "google-feed", "sales", "inventory"],
    date_range: context.date_range,
    filters: context.filters,
    previous_intent: context.previous_intent,
    previous_answer: context.previous_answer,
    previous_explanation: context.previous_explanation,
    previous_data_source: context.previous_data_source,
    signal: context.signal,
  };

  const { error, data } = await safeExecuteQuery(
    intentConfig.query_builder,
    queryContext
  );
  
  // 5. Formatar resposta
  const { answer, charts, table, explanation } = formatResponse(
    intent,
    data,
    intentConfig
  );
  
  // 6. Gerar sugestões
  const suggestions = generateSuggestions(intent);
  
  // 7. Determinar fonte de dados
  let dataSource = "Fontes autorizadas do NexusPro";
  if (intentConfig) {
    // Mapeamento simplificado
    const sourceMap: Partial<Record<IntentType, string>> = {
      ["sales_daily"]: "sales_orders",
      ["top_products"]: "sales_orders",
      ["sector_growth"]: "sales_orders",
      ["products_restock"]: "commercial-intelligence",
      ["china_products"]: "crossMatchData (compras-china + sales)",
      ["supplier_prices"]: "purchases",
      ["abandoned_carts"]: "magento_abandoned_carts",
      ["abandoned_recovery"]: "magento_abandoned_carts + pdv_orders",
      ["pdv_performance"]: "pdv_orders",
      ["high_margin"]: "commercial-intelligence",
      ["sales_evolution"]: "sales_orders",
    };
    dataSource = sourceMap[intent] || "Fontes autorizadas do NexusPro";
  }
  
  return {
    success: !error,
    answer: !error ? answer : `Não foi possível concluir a consulta. Detalhe: ${error}`,
    intent,
    data: data || [],
    charts,
    table,
    explanation: explanation || "Sem explicação disponível",
    data_source: dataSource,
    confidence: confidence * 100,
    has_more: !!(data && !data.error && (Array.isArray(data) ? data.length > 0 : Object.keys(data).length > 0)),
    suggestions,
  };
}

/** Export types and main function */

export { classifyIntent, formatResponse, generateExplanation, generateSuggestions };
