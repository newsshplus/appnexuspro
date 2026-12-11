import { supabase } from "@/integrations/supabase/client";
import { useAbandonedCartsPeriod } from "@/hooks/useAbandonedCartsPeriod";
import { toText, norm } from "@/pages/ComprasChinaPage";
import { isCountableSale, saleValue } from "@/lib/salesRules";
import { useQuery } from "@tanstack/react-query";
import { subDays } from "date-fns";
import { useMemo } from "react";

/** Tipos de fonte de carrinho abandonado */
export type AbandonedCartsSource = "crm" | "magento";

/** Dados normalizados de carrinho abandonado */
export interface AbandonedCartNormalized {
  id: string;
  quoteId: string | null;
  customerName: string | null;
  customerEmail: string | null;
  customerPhone: string | null;
  totalValue: number;
  itemsCount: number;
  items: any[];
  createdAt: string | null;
  updatedAt: string | null;
  checkoutStep: string | null;
  raw: any;
  source: AbandonedCartsSource;
}

/** Status do PDV */
export type PdvStatus = 
  | "draft"
  | "awaiting_payment" 
  | "sent"
  | "paid"
  | "canceled"
  | "expired";

/** Dados do PDV order */
export interface PdvOrder {
  id: string;
  seller_id: string | null;
  seller_name: string | null;
  customer_name: string | null;
  customer_email: string | null;
  customer_phone: string | null;
  total_value: number | null;
  status: PdvStatus;
  source: "pdv" | "abandoned_cart" | "whatsapp";
  payment_link: string | null;
  quote_id: string | null;
  sent_via_whatsapp_at: string | null;
  created_at: string;
}

/** Resultado da análise de carrinhos abandonados */
export interface AbandonedCartAnalysis {
  totalAbandoned: number;
  totalValue: number;
  totalRecovered: number;
  recoveryRate: number; // percentage
  productsAbandoned: Array<{ sku: string; name: string; count: number; value: number }>;
  categoriesAbandoned: Array<{ category: string; count: number; value: number }>;
  recurrentCustomers: Array<{ customerId: string; name: string; orderCount: number }>;
  abandonmentReasons: Array<{ reason: string; count: number }>;
  avgTimeToRecovery: number | null; // em dias
  confirmedConversions: number;
  opportunitiesRecovery: number;
  sourceBreakdown: {
    crm: number;
    magento: number;
  };
}

/** Dados do PDV analysis */
export interface PdvAnalysis {
  totalProposals: number;
  proposalsCreated: number;
  proposalsConverted: number;
  proposalsPending: number;
  proposalsExpired: number;
  totalValue: number;
  convertedValue: number;
  ticketMedio: number;
  productsSold: Array<{ sku: string; name: string; quantity: number; value: number }>;
  paymentForms: Array<{ form: string; count: number; value: number }>;
  checkoutLinks: Array<{ link: string; status: PdvStatus; count: number }>;
  conversionRate: number; // percentage
  statusBreakdown: Record<PdvStatus, { count: number; value: number }>;
}

/** Dashboard conjunto de PDV + Carrinhos */
export interface PdvCartDashboard {
  dateRange: { from: string; to: string };
  cartAnalysis: AbandonedCartAnalysis;
  pdvAnalysis: PdvAnalysis;
  combinedInsights: string[];
  filtersApplied: {
    source: AbandonedCartsSource | "all";
    status: PdvStatus | "all";
    dateFrom: string;
    dateTo: string;
  };
}

/** Função: normalizar carrinho da fonte CRM */
function normalizeCartCrm(row: any): AbandonedCartNormalized {
  const items = Array.isArray(row.items) ? row.items : [];
  return {
    id: row.id,
    quoteId: row.magento_quote_id ?? null,
    customerName: row.customer_name ?? null,
    customerEmail: row.customer_email ?? null,
    customerPhone: row.phone ?? null,
    totalValue: Number(row.total_value || 0),
    itemsCount: Number(row.items_count ?? items.length ?? 0),
    items,
    createdAt: row.created_at ?? row.updated_at ?? null,
    updatedAt: row.updated_at ?? null,
    checkoutStep: null,
    raw: row,
    source: "crm",
  };
}

/** Função: normalizar carrinho da fonte Magento */
function normalizeCartMagento(row: any): AbandonedCartNormalized {
  const items = Array.isArray(row.items) ? row.items : [];
  return {
    id: row.id,
    quoteId: row.quote_id ?? null,
    customerName: row.customer_name ?? null,
    customerEmail: row.customer_email ?? null,
    customerPhone: row.customer_phone ?? null,
    totalValue: Number(row.total_value || 0),
    itemsCount: items.length,
    items,
    createdAt: row.created_at ?? null,
    updatedAt: row.updated_at ?? null,
    checkoutStep: row.checkout_step ?? null,
    raw: row,
    source: "magento",
  };
}

/** Hook: obter carrinhos abandonados normalizados */
export function useNormalizedAbandonedCarts(opts: {
  source?: AbandonedCartsSource;
  from?: Date;
  to?: Date;
  includeFollowUps?: boolean;
}) {
  const { source = "magento", from, to, includeFollowUps = false } = opts;
  
  const { data, count, totalValue, avgValue, loading, error, refetch } = 
    useAbandonedCartsPeriod({
      source,
      from,
      to,
      includeFollowUps,
    });
  
  // Normalizar os dados para o formato unificado
  const normalizedData = useMemo(() => {
    if (!data) return [];
    return data.map((cart: any) => {
      if (source === "crm") return normalizeCartCrm(cart);
      return normalizeCartMagento(cart);
    });
  }, [data, source]);
  
  return {
    data: normalizedData,
    count,
    totalValue,
    avgValue,
    loading,
    error,
    refetch,
    source,
  };
}

/** Função: verificar se carrinho foi convertido em pedido */
function isCartConverted(cart: AbandonedCartNormalized, pdvOrders: PdvOrder[]): boolean {
  if (!cart.quoteId) return false;
  
  // Verificar se existe um pedido PDV com o quoteId correspondente
  return pdvOrders.some((order) =>
    order.source === "abandoned_cart" &&
    order.status === "paid" &&
    order.quote_id === cart.quoteId
  );
}

/** Função: calcular análise de carrinhos abandonados */
function calculateAbandonedCartAnalysis(
  carts: AbandonedCartNormalized[],
  pdvOrders: PdvOrder[]
): AbandonedCartAnalysis {
  const totalAbandoned = carts.length;
  const totalValue = carts.reduce((sum, cart) => sum + cart.totalValue, 0);
  
  // Identificar carrinhos convertidos (com pedido correspondente)
  const convertedCarts = carts.filter((cart) => isCartConverted(cart, pdvOrders));
  const totalRecovered = convertedCarts.reduce((sum, cart) => sum + cart.totalValue, 0);
  const recoveryRate = totalAbandoned > 0 ? (convertedCarts.length / totalAbandoned) * 100 : 0;
  
  // Produtos mais abandonados (contar itens em todos os carrinhos)
  const productCounts = new Map<string, { sku: string; count: number; value: number; name: string }>();
  carts.forEach((cart) => {
    cart.items.forEach((item: any) => {
      const sku = String(item.sku || item.productSku || item.id || "").trim();
      const key = sku || String(item.name || item.productName || "produto-sem-identificador").trim();
      const name = item.name || item.productName || "Produto sem nome";
      const parsedQty = Number(item.quantity);
      const qty = Number.isFinite(parsedQty) && parsedQty > 0 ? parsedQty : 1;
      const parsedValue = Number(item.value ?? item.price ?? 0);
      const value = Number.isFinite(parsedValue) ? parsedValue : 0;

      if (!productCounts.has(key)) {
        productCounts.set(key, { sku, count: 0, value: 0, name });
      }
      const existing = productCounts.get(key)!;
      existing.count += qty;
      existing.value += value;
    });
  });

  const productsAbandoned = Array.from(productCounts.values())
    .sort((a, b) => b.count - a.count)
    .slice(0, 10)
    .map((product) => ({
      sku: product.sku,
      name: product.name,
      count: product.count,
      value: product.value,
    }));
  
  // Categorias mais abandonadas
  const categoryCounts = new Map<string, { count: number; value: number }>();
  carts.forEach((cart) => {
    cart.items.forEach((item: any) => {
      const category = item.category || item.categoryName || "Não informado";
      if (!categoryCounts.has(category)) {
        categoryCounts.set(category, { count: 0, value: 0 });
      }
      const existing = categoryCounts.get(category)!;
      existing.count += 1;
      existing.value += (item.value || 0);
    });
  });
  
  const categoriesAbandoned = Array.from(categoryCounts.entries())
    .sort(([, a], [, b]) => b.count - a.count)
    .slice(0, 10)
    .map(([category, c]) => ({ category, count: c.count, value: c.value }));
  
  // Clientes recorrentes (que têm mais de um carrinho abandonado)
  const customerCounts = new Map<string, { count: number; value: number; name: string }>();
  carts.forEach((cart) => {
    const customerKey = cart.customerEmail || cart.customerPhone || "anonimo";
    const customerName = cart.customerName || "Cliente sem nome";
    if (!customerCounts.has(customerKey)) {
      customerCounts.set(customerKey, { count: 0, value: 0, name: customerName });
    }
    const existing = customerCounts.get(customerKey)!;
    existing.count += 1;
    existing.value += cart.totalValue;
  });
  
  const recurrentCustomers = Array.from(customerCounts.entries())
    .filter(([, c]) => c.count > 1)
    .sort(([, a], [, b]) => b.count - a.count)
    .slice(0, 5)
    .map(([customerId, c]) => ({ customerId, name: c.name, orderCount: c.count }));
  
  // Motivos de abandono (baseado no checkout step e status raw)
  const reasonCounts = new Map<string, number>();
  carts.forEach((cart) => {
    const raw = cart.raw;
    if (raw.checkout_step) {
      const step = raw.checkout_step.toLowerCase();
      if (step.includes("pagamento") || step.includes("payment")) {
        reasonCounts.set("Pagamento não concluído", (reasonCounts.get("Pagamento não concluído") || 0) + 1);
      } else if (step.includes("finalizar") || step.includes("complete")) {
        reasonCounts.set("Checkout incompleto", (reasonCounts.get("Checkout incompleto") || 0) + 1);
      } else {
        reasonCounts.set("Outro", (reasonCounts.get("Outro") || 0) + 1);
      }
    } else {
      reasonCounts.set("Motivo não especificado", (reasonCounts.get("Motivo não especificado") || 0) + 1);
    }
  });
  
  const abandonmentReasons = Array.from(reasonCounts.entries())
    .map(([reason, count]) => ({ reason, count }))
    .sort((a, b) => b.count - a.count);
  
  // Tempo de recuperação só é calculado com pedido pago ligado ao quote_id.
  // updated_at do carrinho não representa necessariamente o momento da conversão.
  let totalDaysToRecovery = 0;
  let recoveryCount = 0;
  convertedCarts.forEach((cart) => {
    const paidOrder = pdvOrders.find((order) =>
      order.source === "abandoned_cart" &&
      order.status === "paid" &&
      order.quote_id === cart.quoteId
    );
    if (!cart.createdAt || !paidOrder?.created_at) return;
    const created = new Date(cart.createdAt).getTime();
    const paid = new Date(paidOrder.created_at).getTime();
    if (!Number.isFinite(created) || !Number.isFinite(paid) || paid < created) return;
    totalDaysToRecovery += (paid - created) / 86400000;
    recoveryCount++;
  });
  const avgTimeToRecovery = recoveryCount > 0 ? totalDaysToRecovery / recoveryCount : null;

  // Conversões confirmadas (pedido correspondente)
  const confirmedConversions = convertedCarts.length;
  
  // Oportunidades de recuperação (carros não convertidos)
  const opportunitiesRecovery = totalAbandoned - convertedCarts.length;
  
  // Breakdown por fonte
  const sourceBreakdown = {
    crm: carts.filter((c) => c.source === "crm").length,
    magento: carts.filter((c) => c.source === "magento").length,
  };
  
  return {
    totalAbandoned,
    totalValue,
    totalRecovered,
    recoveryRate,
    productsAbandoned,
    categoriesAbandoned,
    recurrentCustomers,
    abandonmentReasons,
    avgTimeToRecovery,
    confirmedConversions,
    opportunitiesRecovery,
    sourceBreakdown,
  };
}

/** Função: análise de PDV */
function calculatePdvAnalysis(
  pdvOrders: PdvOrder[]
): PdvAnalysis {
  const totalProposals = pdvOrders.length;
  
  // Contagem por status
  const statusCounts = new Map<PdvStatus, number>();
  const statusValues = new Map<PdvStatus, number>();
  
  pdvOrders.forEach((order) => {
    const status = order.status;
    statusCounts.set(status, (statusCounts.get(status) || 0) + 1);
    statusValues.set(status, (statusValues.get(status) || 0) + (order.total_value || 0));
  });
  
  // Propostas por status
  const proposalsCreated = statusCounts.get("draft") || 0;
  const proposalsPending = statusCounts.get("awaiting_payment") || 0;
  const proposalsSent = statusCounts.get("sent") || 0;
  const proposalsPaid = statusCounts.get("paid") || 0;
  const proposalsCanceled = statusCounts.get("canceled") || 0;
  const proposalsExpired = statusCounts.get("expired") || 0;
  
  // Valor total e convertido
  const totalValue = statusValues.get("paid") || 0; // Usar valor pago como base, ou somar todos
  // Corrigir: somar valores de todas as propostas
  const totalValueAll = pdvOrders.reduce((sum, order) => sum + (order.total_value || 0), 0);
  const convertedValue = statusValues.get("paid") || 0;
  
  // Ticket médio
  const ticketMedio = totalProposals > 0 ? totalValueAll / totalProposals : 0;
  
  // Produtos mais vendidos (dos itens dos pedidos)
  // Nota: precisaríamos dos itens do pedido, mas vamos usar o que temos
  const productsSold = new Map<string, { quantity: number; value: number; name: string }>();
  
  // Payment forms
  const paymentForms = new Map<string, { count: number; value: number }>();
  // Checkout links
  const checkoutLinks = new Map<string, { status: PdvStatus; count: number; value: number }>();
  
  pdvOrders.forEach((order) => {
    // Forms de pagamento (simplificado - usar status como proxy)
    const form = order.status || "Não informado";
    if (!paymentForms.has(form)) {
      paymentForms.set(form, { count: 0, value: 0 });
    }
    const pf = paymentForms.get(form)!;
    pf.count++;
    pf.value += order.total_value || 0;
    
    // Links de checkout
    if (order.payment_link) {
      if (!checkoutLinks.has(order.payment_link)) {
        checkoutLinks.set(order.payment_link, { status: order.status, count: 0, value: 0 });
      }
      const cl = checkoutLinks.get(order.payment_link)!;
      cl.count++;
      cl.value += order.total_value || 0;
    }
  });
  
  // Conversão rate: paid / total
  const conversionRate = totalProposals > 0 ? (proposalsPaid / totalProposals) * 100 : 0;
  
  // Breakdown por status
  const statusBreakdown: Record<PdvStatus, { count: number; value: number }> = {
    draft: { count: statusCounts.get("draft") || 0, value: statusValues.get("draft") || 0 },
    awaiting_payment: { count: statusCounts.get("awaiting_payment") || 0, value: statusValues.get("awaiting_payment") || 0 },
    sent: { count: statusCounts.get("sent") || 0, value: statusValues.get("sent") || 0 },
    paid: { count: proposalsPaid, value: convertedValue },
    canceled: { count: proposalsCanceled, value: statusValues.get("canceled") || 0 },
    expired: { count: proposalsExpired, value: statusValues.get("expired") || 0 },
  };
  
  return {
    totalProposals,
    proposalsCreated,
    proposalsConverted: proposalsPaid,
    proposalsPending: proposalsPending + proposalsSent, // pending + sent = propostas em andamento
    proposalsExpired,
    totalValue: totalValueAll,
    convertedValue,
    ticketMedio,
    productsSold: Array.from(productsSold.entries()).map(([sku, p]) => ({ ...p, sku })),
    paymentForms: Array.from(paymentForms.entries()).map(([form, data]) => ({ form, count: data.count, value: data.value })),
    checkoutLinks: Array.from(checkoutLinks.entries()).map(([link, data]) => ({ link, status: data.status, count: data.count, value: data.value })),
    conversionRate,
    statusBreakdown,
  };
}

/** Função: calcular dashboard conjunto */
function calculateCombinedDashboard(
  carts: AbandonedCartNormalized[],
  pdvOrders: PdvOrder[],
  dateFrom: string,
  dateTo: string
): PdvCartDashboard {
  const cartAnalysis = calculateAbandonedCartAnalysis(carts, pdvOrders);
  const pdvAnalysis = calculatePdvAnalysis(pdvOrders);
  
  // Insights combinados
  const combinedInsights: string[] = [];
  
  // Se há carrinhos abandonados que convertem em PDV
  if (cartAnalysis.confirmedConversions > 0) {
    combinedInsights.push(
      `${cartAnalysis.confirmedConversions} carrinho(s) abandonado(s) converteram em pedido PDV`
    );
  }
  
  // Taxa de recuperação vs conversão PDV
  const recoveryRate = cartAnalysis.recoveryRate;
  const pdvConversionRate = pdvAnalysis.conversionRate;
  
  if (recoveryRate > pdvConversionRate) {
    combinedInsights.push(
      `Taxa de recuperação de carrinhos (${recoveryRate.toFixed(1)}%) supera taxa de conversão do PDV (${pdvConversionRate.toFixed(1)}%)`
    );
  } else {
    combinedInsights.push(
      `Taxa de conversão do PDV (${pdvConversionRate.toFixed(1)}%) é maior que taxa de recuperação de carrinhos (${recoveryRate.toFixed(1)}%)`
    );
  }
  
  // Se muitos carrinhos são da fonte Magento
  if (cartAnalysis.sourceBreakdown.magento > cartAnalysis.sourceBreakdown.crm) {
    combinedInsights.push(
      "Majoritariamente carrinhos Magento identificados - oportunidades de integração com checkout nativo"
    );
  }
  
  // Se há produtos sobrepostos entre carrinhos abandonados e vendas PDV
  combinedInsights.push(
    "Analise cruzada: produtos em carrinhos abandonados vs. produtos mais vendidos no PDV"
  );
  
  return {
    dateRange: { from: dateFrom, to: dateTo },
    cartAnalysis,
    pdvAnalysis,
    combinedInsights,
    filtersApplied: {
      source: "all",
      status: "all",
      dateFrom,
      dateTo,
    },
  };
}

/** Hook principal: inteligência completa de PDV + Carrinhos */
export function usePdvCartIntelligence(opts: {
  source?: AbandonedCartsSource;
  from?: Date;
  to?: Date;
}) {
  const { source = "magento", from, to } = opts;
  
  // 1. Carregar carrinhos abandonados
  const cartHook = useNormalizedAbandonedCarts({
    source,
    from,
    to,
  });
  
  // 2. Carregar ordens PDV (sempre das últimas 30 dias como padrão)
  const defaultFrom = to ? subDays(to, 30) : undefined;
  const defaultTo = to;
  
  const { data: pdvOrdersData, error: pdvError, isLoading: pdvLoading, refetch: refetchPdv } = useQuery({
    queryKey: ["pdv-cart-intelligence", from?.toISOString(), to?.toISOString()],
    queryFn: async () => {
      let query = supabase.from("pdv_orders")
        .select("id, seller_id, seller_name, customer_name, customer_email, customer_phone, total_value, status, source, payment_link, quote_id, sent_via_whatsapp_at, created_at")
        .order("created_at", { ascending: false });
      const start = from || defaultFrom;
      if (start) query = query.gte("created_at", start.toISOString());
      if (defaultTo) query = query.lte("created_at", defaultTo.toISOString());
      const { data, error } = await query;
      if (error) throw error;
      return data;
    },
  });

  const pdvOrders = pdvOrdersData ? pdvOrdersData.map((r: any) => ({
    id: r.id,
    seller_id: r.seller_id,
    seller_name: r.seller_name,
    customer_name: r.customer_name,
    customer_email: r.customer_email,
    customer_phone: r.customer_phone,
    total_value: r.total_value,
    status: r.status as PdvStatus,
    source: r.source as "pdv" | "abandoned_cart" | "whatsapp",
    payment_link: r.payment_link,
    quote_id: r.quote_id,
    sent_via_whatsapp_at: r.sent_via_whatsapp_at,
    created_at: r.created_at,
  })) : [];
  
  // 3. Calcular análises
  const cartAnalysis = useMemo(() => 
    calculateAbandonedCartAnalysis(cartHook.data || [], pdvOrders),
    [cartHook.data, pdvOrders]
  );
  
  const pdvAnalysis = useMemo(() => 
    calculatePdvAnalysis(pdvOrders),
    [pdvOrders]
  );
  
  const dashboard = useMemo(() => 
    calculateCombinedDashboard(cartHook.data || [], pdvOrders, 
      defaultFrom?.toISOString().slice(0, 10) || "", 
      defaultTo?.toISOString().slice(0, 10) || ""),
    [cartHook.data, pdvOrders]
  );
  
  return {
    // Dados brutos
    carts: cartHook.data,
    pdvOrders,
    
    // Análises
    cartAnalysis,
    pdvAnalysis,
    dashboard,
    
    // Metadados
    loading: cartHook.loading || pdvLoading,
    error: cartHook.error || pdvError?.message,
    refetch: () => { void cartHook.refetch(); void refetchPdv(); },
    
    // Métodos auxiliares
    getCartBySource: (src: AbandonedCartsSource) => 
      (cartHook.data || []).filter((c) => c.source === src),
    getConvertedCarts: () => {
      // Em produção, isso cruzaria com pedidos reais do Magento
      return []; // placeholder
    },
  };
}

/** Função: formatar relatório de inteligência PDV + Carrinhos */
export function formatPdvCartReport(dashboard: PdvCartDashboard): string {
  let report = "=== INTELIGÊNCIA PDV + CARRINHOS ABANDONADOS ===\n\n";
  
  report += `Período: ${dashboard.dateRange.from} a ${dashboard.dateRange.to}\n\n`;
  
  report += `--- ANÁLISE DE CARRINHOS ABANDONADOS ---\n`;
  report += `Total abandonado: ${dashboard.cartAnalysis.totalAbandoned}\n`;
  report += `Valor total: ${dashboard.cartAnalysis.totalValue.toLocaleString("pt-BR", { style: "currency", currency: "BRL" })}\n`;
  report += `Taxa de recuperação: ${dashboard.cartAnalysis.recoveryRate.toFixed(1)}%\n`;
  report += `Conversões confirmadas: ${dashboard.cartAnalysis.confirmedConversions}\n`;
  report += `Oportunidades de recuperação: ${dashboard.cartAnalysis.opportunitiesRecovery}\n\n`;
  
  report += `--- ANÁLISE PDV ---\n`;
  report += `Total de propostas: ${dashboard.pdvAnalysis.totalProposals}\n`;
  report += `Convertidas: ${dashboard.pdvAnalysis.proposalsConverted}\n`;
  report += `Taxa de conversão: ${dashboard.pdvAnalysis.conversionRate.toFixed(1)}%\n`;
  report += `Ticket médio: ${dashboard.pdvAnalysis.ticketMedio.toLocaleString("pt-BR", { style: "currency", currency: "BRL" })}\n\n`;
  
  report += `--- INSIGHTS COMBINADOS ---\n`;
  dashboard.combinedInsights.forEach((insight, i) => {
    report += `${i + 1}. ${insight}\n`;
  });
  
  report += "\n=== FIM DO RELATÓRIO ===";
  return report;
}

/** Função: validar consistência de dados */
function validatePdvCartConsistency(
  carts: AbandonedCartNormalized[],
  pdvOrders: PdvOrder[]
): { isValid: boolean; issues: string[]; recommendations: string[] } {
  const issues: string[] = [];
  const recommendations: string[] = [];
  
  // Verificar contagem duplicada de mesmos quoteIds
  const quoteIds = carts.map((c) => c.quoteId).filter((id): id is string => id !== null && id !== "");
  const duplicateQuotes = quoteIds.filter((id, idx) => quoteIds.indexOf(id) !== idx);
  
  if (duplicateQuotes.length > 0) {
    issues.push(`${duplicateQuotes.length} quoteIds duplicados em carrinhos abandonados`);
    recommendations.push("Verificar integridade da tabela abandoned_carts ou magento_abandoned_carts");
  }
  
  // Verificar se carrinhos convertidos realmente têm pedido correspondente
  const convertedCarts = carts.filter((c) => c.quoteId !== null);
  const confirmedOrders = pdvOrders.filter((o) => o.source === "abandoned_cart" && o.status === "paid" && o.quote_id !== null);
  
  if (convertedCarts.length > confirmedOrders.length) {
    issues.push(
      `${convertedCarts.length} carrinhos marcados como convertidos, mas apenas ${confirmedOrders.length} pedidos correspondentes encontrados`
    );
    recommendations.push("Verificar regras de conversão: só considerar confirmada recuperação quando existir pedido correspondente");
  }
  
  return {
    isValid: issues.length === 0,
    issues,
    recommendations,
  };
}

export { calculateAbandonedCartAnalysis, calculatePdvAnalysis, calculateCombinedDashboard, validatePdvCartConsistency };
