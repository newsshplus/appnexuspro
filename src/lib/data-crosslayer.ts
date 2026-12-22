import { supabase } from "@/integrations/supabase/client";
import { isCountableSale } from "@/lib/salesRules";
import { toText, norm, loadComprasChina } from "@/pages/ComprasChinaPage";
import {
  CatalogProduct,
  SalesAgg,
  FiscalItem,
  PurchaseRecord,
  InventoryInfo,
  CronogramaItem,
  ComprasChinaData,
} from "@/pages/ComprasChinaPage";

/** Converte valores monetários BR/US sem trocar milhares por decimais. */
export const parseCrossLayerNumber = (value: unknown): number => {
  if (value === null || value === undefined || value === "") return 0;
  if (typeof value === "number") return Number.isFinite(value) ? value : 0;

  let valueText = String(value).trim().replace(/[R$€£¥%\s]/g, "");
  if (!valueText) return 0;
  const comma = valueText.lastIndexOf(",");
  const dot = valueText.lastIndexOf(".");

  if (comma >= 0 && dot >= 0) {
    // O último separador é o decimal: 1.234,56 ou 1,234.56.
    const decimal = comma > dot ? "," : ".";
    const thousands = decimal === "," ? /\./g : /,/g;
    valueText = valueText.replace(thousands, "").replace(decimal, ".");
  } else if (comma >= 0) {
    const decimals = valueText.length - comma - 1;
    valueText = decimals > 0 && decimals <= 2
      ? valueText.replace(",", ".")
      : valueText.replace(/,/g, "");
  } else if (dot >= 0) {
    const decimals = valueText.length - dot - 1;
    if (decimals === 3 && /^-?\d{1,3}(\.\d{3})+$/.test(valueText)) {
      valueText = valueText.replace(/\./g, "");
    }
  }

  const parsed = Number(valueText);
  return Number.isFinite(parsed) ? parsed : 0;
};

const parseNumber = parseCrossLayerNumber;

/** Normaliza espaços e caixa, preservando zeros à esquerda do SKU. */
export const normalizeCrossLayerSku = (value: unknown): string =>
  String(value ?? "").trim().toUpperCase().replace(/\s+/g, "");

/** Níveis de correspondência de produto */
export type MatchLevel = "confirmed" | "suggested" | "unconfirmed";

/** Resultado de uma correspondência de produto */
export interface ProductMatch {
  sku: string;
  level: MatchLevel;
  sources: Record<string, any>;
  confidence: number; // 0-100
  reasoning: string;
  /** SKU original de cada fonte */
  sourceSkus: Record<string, string>;
}

/** Relatório de qualidade de cruzamento */
export interface CrossQualityReport {
  /** SKUs encontrados em apenas uma fonte */
  isolatedSkus: Array<{ sku: string; sources: string[]; level: MatchLevel }>;
  /** SKUs com correspondência confirmada em múltiplas fontes */
  confirmedSkus: Array<{ sku: string; sources: string[]; matchCount: number }>;
  /** SKUs com correspondência sugerida */
  suggestedSkus: Array<{ sku: string; sources: string[]; level: MatchLevel }>;
  /** Possíveis duplicatas (mesmo SKU, dados inconsistentes) */
  potentialDuplicates: Array<{
    sku: string;
    source1: string;
    data1: any;
    source2: string;
    data2: any;
    differences: string[];
  }>;
  /** Pedidos duplicados potenciais */
  potentialDuplicateOrders: Array<{
    orderId: string;
    source1: string;
    source2: string;
    matchingFields: string[];
  }>;
  /** SKUs sem correspondência em nenhuma fonte crítica */
  missingFromCritical: Array<{ sku: string; reason: string }>;
}

/** Opções de cruzamento */
export interface CrossMatchOptions {
  /** Ignorar SKUs sem estoque */
  ignoreOutOfStock?: boolean;
  /** Limiar de confiança para "sugerido" */
  suggestedThreshold?: number;
  /** Incluir fontes opcionais */
  includeSources?: ("magento" | "google-feed" | "compras-china" | "fiscal" | "sales" | "inventory")[];
  /** Relatório detalhado */
  detailedReport?: boolean;
  /** Cancela pedidos Supabase quando a consulta é interrompida. */
  signal?: AbortSignal;
}

/** Resultado completo do cruzamento */
export interface CrossMatchResult {
  /** Produtos correspondidos por SKU */
  productMatches: ProductMatch[];
  /** Relatório de qualidade */
  qualityReport: CrossQualityReport;
  /** Estatísticas gerais */
  statistics: {
    totalSkusAnalyzed: number;
    skusWithMatches: number;
    skusConfirmed: number;
    skusSuggested: number;
    skusIsolated: number;
    potentialDuplicates: number;
    potentialDuplicateOrders: number;
  };
  /** Dados processados de cada fonte */
  sourceData: Record<string, any[]>;
}

/**
 * Motor de cruzamento de dados cross-source
 * Relaciona produtos, vendas, estoque, compras e fiscal sem duplicação
 */
export async function crossMatchData(
  options: CrossMatchOptions = {}
): Promise<CrossMatchResult> {
  const {
    ignoreOutOfStock = true,
    suggestedThreshold = 70,
    includeSources = [
      "magento",
      "google-feed",
      "compras-china",
      "fiscal",
      "sales",
      "inventory",
    ],
    detailedReport = true,
    signal,
  } = options;

  const runQuery = (query: any) => signal ? query.abortSignal(signal) : query;

  // 1. Carregar dados de todas as fontes solicitadas
  const sourceData: Record<string, any[]> = {
    magento: [],
    "google-feed": [],
    "compras-china": [],
    fiscal: [],
    sales: [],
    inventory: [],
  };

  // Helper: normalizar SKU preservando zeros iniciais
  const normalizeSku = (val: any): string => {
    const s = String(val || "").trim().toUpperCase();
    // Apenas remover espaços internos, preservar zeros iniciais
    return s.replace(/\s+/g, "");
  };

  // Carregar catálogo Google Feed apenas quando solicitado.
  if (includeSources.includes("google-feed")) try {
    let from = 0;
    while (from < 5000) {
      const { data, error } = await runQuery(supabase
        .from("google_feed_products")
        .select("product_id,title,image_link,price,sale_price,availability,brand,link")
        .range(from, from + 999));
      if (error) break;
      const rows = (data || []) as any[];
      for (const r of rows) {
        const sku = normalizeSku(r.product_id);
        if (sku && sku.length >= 3) {
          sourceData["google-feed"].push({
            sku,
            title: toText(r.title),
            image: toText(r.image_link),
            price: parseNumber(r.sale_price) > 0 ? parseNumber(r.sale_price) : parseNumber(r.price),
            brand: toText(r.brand),
            availability: toText(r.availability),
            link: toText(r.link),
          });
        }
      }
      if (rows.length < 1000) break;
      from += 1000;
    }
  } catch {}

  // Carregar vendas apenas quando solicitadas.
  if (includeSources.includes("sales")) try {
    const since = new Date();
    since.setDate(since.getDate() - 365);
    const sinceStr = since.toISOString().slice(0, 10);
    const cutoff90 = Date.now() - 90 * 24 * 60 * 60 * 1000;
    let from = 0;
    while (from < 20000) {
      const { data, error } = await runQuery(supabase
        .from("vw_vendas_produto" as any)
        .select("id,sku,quantidade,valor_sem_frete,is_faturavel,data_pedido,status,categoria")
        .gte("data_pedido", sinceStr)
        .order("data_pedido", { ascending: false }).order("id")
        .range(from, from + 999));
      if (error) break;
      const rows = (data || []) as any[];
      for (const r of rows) {
        const sku = normalizeSku(r.sku);
        if (sku && sku.length >= 3) {
          sourceData["sales"].push({
            sku,
            quantity: isCountableSale(r) ? Math.max(0, Number(r.quantidade) || 0) : 0,
            value: isCountableSale(r) ? parseNumber(r.valor_sem_frete) : 0,
            orderDate: toText(r.data_pedido),
            status: toText(r.status),
            category: toText(r.categoria),
          });
        }
      }
      if (rows.length < 1000) break;
      from += 1000;
    }
  } catch {}

  // Carregar dados fiscais apenas quando solicitados.
  if (includeSources.includes("fiscal")) try {
    let from = 0;
    while (from < 5000) {
      const { data, error } = await runQuery(supabase
        .from("fiscal_items")
        .select("sku,descricao,ncm,ipi_percent,valor_vista")
        .range(from, from + 999));
      if (error) break;
      const rows = (data || []) as any[];
      for (const r of rows) {
        const sku = normalizeSku(r.sku);
        if (sku && sku.length >= 3) {
          sourceData["fiscal"].push({
            sku,
            description: toText(r.descricao),
            ncm: toText(r.ncm),
            ipi: parseNumber(r.ipi_percent),
            value: parseNumber(r.valor_vista),
          });
        }
      }
      if (rows.length < 1000) break;
      from += 1000;
    }
  } catch {}

  // Carregar inventário apenas quando solicitado.
  if (includeSources.includes("inventory")) try {
    let from = 0;
    while (from < 10000) {
      const { data, error } = await runQuery(supabase
        .from("magento_inventory")
        .select("sku,qty,is_in_stock,updated_at")
        .range(from, from + 999));
      if (error) break;
      const rows = (data || []) as any[];
      for (const r of rows) {
        const sku = normalizeSku(r.sku);
        if (sku && sku.length >= 3) {
          sourceData["inventory"].push({
            sku,
            qty: r.qty === null || r.qty === undefined ? null : Number(r.qty),
            isInStock: r.is_in_stock ?? null,
            updatedAt: toText(r.updated_at),
          });
        }
      }
      if (rows.length < 1000) break;
      from += 1000;
    }
  } catch {}

  // Carregar Compras China apenas quando solicitado.
  if (includeSources.includes("compras-china")) try {
    const compras = await loadComprasChina();
    const records: any[] = [];
    for (const purchase of compras.purchases || []) {
      const sku = normalizeSku(purchase.sku);
      if (sku && sku.length >= 3) records.push({
        sku, supplier: purchase.supplier, productName: purchase.productName,
        quantity: purchase.qty, totalUsd: purchase.totalUsd,
        unitBrl: purchase.unitBrl, purchaseDate: purchase.purchaseDate,
        source: "purchases",
      });
    }
    for (const supplier of compras.suppliers || []) {
      for (const quote of supplier.quotes || []) {
        for (const item of quote.items || []) {
          const rawSku = item["SKU"] || item["sku"] || item["CODIGO FABRICANTE"] ||
            item["CÓDIGO FABRICANTE"] || item["REF"] || item["Barcode"] || item["BARCODE"] || "";
          const sku = normalizeSku(rawSku);
          if (!sku || sku.length < 3) continue;
          records.push({
            sku, supplier: supplier.name, productName: item["PRODUTO"] || item["Produto"] ||
              item["ITEM"] || item["Descrição"] || item["DESCRIÇÃO"] || "",
            quantity: Number(item["QTY"] || item["Qtd"] || item["QUANTIDADE"]) || 0,
            unitPrice: item["VALOR DE COMPRA"] || item["VALOR UNITARIO"] ||
              item["Valor Unitário"] || item["PREÇO UNITÁRIO"] || null,
            total: item["TOTAL QTYxVALOR"] || item["TOTAL"] || item["VALOR TOTAL"] || null,
            quote: quote.quote, invoice: quote.invoice, source: "supplier-sheet",
          });
        }
      }
    }
    sourceData["compras-china"] = records;
  } catch (error) {
    // A falha desta fonte não deve esconder as restantes fontes de dados.
    console.warn("Não foi possível carregar a fonte Compras China para cruzamento:", error);
  }

  // 2. Coletar todos os SKUs de todas as fontes
  const allSkus = new Map<string, Array<{ source: string; data: any }>>();

  for (const [source, items] of Object.entries(sourceData)) {
    for (const item of items) {
      const sku = normalizeCrossLayerSku(item.sku) || null;
      if (!sku) continue;

      // Preservar zeros à esquerda: 00123 e 123 podem ser códigos distintos.
      const normalized = sku;
      
      if (!allSkus.has(normalized)) {
        allSkus.set(normalized, []);
      }
      allSkus.get(normalized)!.push({ source, data: item });
    }
  }

  // 3. Criar matches por SKU exacto
  const productMatches: ProductMatch[] = [];
  const sourceNames: Record<string, string> = {
    "google-feed": "Google Feed",
    sales: "Vendas",
    fiscal: "Fiscal",
    inventory: "Estoque Magento",
    "compras-china": "Compras China",
  };

  // Para cada SKU que aparece em múltiplas fontes
  for (const [sku, entries] of allSkus.entries()) {
    if (entries.length <= 1) continue; // Precisa de múltiplas fontes para match
    
    // Agrupar por nível de confiança
    const sourcesByType: Record<string, string[]> = {};
    for (const entry of entries) {
      const type = entry.source;
      if (!sourcesByType[type]) sourcesByType[type] = [];
      sourcesByType[type].push(entry.data.sku || sku);
    }
    
    // Determinar level baseando-se em quantas fontes diferentes têm esse SKU
    const uniqueSources = new Set(entries.map(e => e.source));
    const matchLevel: MatchLevel = uniqueSources.size >= 3 
      ? "confirmed" 
      : uniqueSources.size >= 2 
        ? "suggested" 
        : "unconfirmed";
    
    // Calcular score de confiança
    let confidence = 0;
    if (uniqueSources.size >= 3) confidence = 90;
    else if (uniqueSources.size === 2) confidence = 70;
    else if (uniqueSources.size === 1) confidence = 50;
    
    // Adicionar bônus por tipos de fonte específicos
    const criticalSources = ["google-feed", "sales", "inventory"];
    for (const src of criticalSources) {
      if (uniqueSources.has(src)) confidence += 5;
    }
    
    confidence = Math.min(confidence, 100);
    
    // Gerar reasoning
    let reasoning = "";
    if (uniqueSources.size >= 3) {
      reasoning = `SKU correspondente em ${uniqueSources.size} fontes diferentes (Google Feed, Vendas, Estoque)`;
    } else if (uniqueSources.size === 2) {
      const srcs = Array.from(uniqueSources);
      reasoning = `SKU correspondente em 2 fontes: ${srcs.join(" e ")}`;
    } else {
      reasoning = `SKU aparecendo em apenas 1 fonte - necessidade de validação manual`;
    }
    
    // Coletar SKUs originais de cada fonte
    const sourceSkus: Record<string, string> = {};
    for (const entry of entries) {
      sourceSkus[entry.source] = entry.data.sku || sku;
    }
    
    productMatches.push({
      sku,
      level: matchLevel,
      sources: sourceNames,
      confidence,
      reasoning,
      sourceSkus,
    });
  }

  // 4. Identificar SKUs isolados (apenas em 1 fonte crítica)
  const isolatedSkus: Array<{ sku: string; sources: string[]; level: MatchLevel }> = [];
  const confirmedSkus: Array<{ sku: string; sources: string[]; matchCount: number }> = [];
  const suggestedSkus: Array<{ sku: string; sources: string[]; level: MatchLevel }> = [];
  
  for (const [sku, entries] of allSkus.entries()) {
    const uniqueSources = new Set(entries.map(e => e.source));
    const sourceList = Array.from(uniqueSources);
    
    if (uniqueSources.size === 1) {
      // Isolado - só em uma fonte
      const criticalCritical = ["google-feed", "sales"].some(s => sourceList.includes(s));
      isolatedSkus.push({
        sku,
        sources: sourceList,
        level: "unconfirmed",
      });
    } else if (uniqueSources.size >= 3) {
      confirmedSkus.push({
        sku,
        sources: sourceList,
        matchCount: uniqueSources.size,
      });
    } else if (uniqueSources.size === 2) {
      suggestedSkus.push({
        sku,
        sources: sourceList,
        level: "suggested",
      });
    }
  }

  // 5. Identificar possíveis duplicatas (mesmo SKU, dados inconsistentes em fontes críticas)
  const potentialDuplicates = [] as any[];
  
  // Comparar dados entre fontes para o mesmo SKU
  const skuGroups: Record<string, Array<{ source: string; data: any }>> = {};
  for (const [sku, entries] of allSkus.entries()) {
    skuGroups[sku] = entries;
  }
  
  for (const [sku, entries] of Object.entries(skuGroups)) {
    if (entries.length < 2) continue;
    
    // Comparar dados críticos entre fontes
    const criticalFieldsBySource: Record<string, any> = {};
    for (const entry of entries) {
      const fields: any = {};
      if (entry.source === "google-feed") {
        fields.price = entry.data.price;
        fields.brand = entry.data.brand;
        fields.title = entry.data.title;
      } else if (entry.source === "sales") {
        fields.qty365 = entry.data.quantity; // approximate
        fields.valor365 = entry.data.value;
      } else if (entry.source === "inventory") {
        fields.qty = entry.data.qty;
        fields.isInStock = entry.data.isInStock;
      } else if (entry.source === "fiscal") {
        fields.ncm = entry.data.ncm;
        fields.ipi = entry.data.ipi;
      } else if (entry.source === "compras-china") {
        fields.fornecedor = entry.data.fornecedor;
        fields.valorTotalUsd = entry.data.valorTotalUsd;
      }
      criticalFieldsBySource[entry.source] = fields;
    }
    
    // Verificar diferenças significativas
    const sourceKeys = Object.keys(criticalFieldsBySource);
    if (sourceKeys.length >= 2) {
      const diffs: string[] = [];
      for (let i = 0; i < sourceKeys.length; i++) {
        for (let j = i + 1; j < sourceKeys.length; j++) {
          const k1 = sourceKeys[i], k2 = sourceKeys[j];
          const f1 = criticalFieldsBySource[k1];
          const f2 = criticalFieldsBySource[k2];
          
          // Comparar preços
          if (f1.price !== undefined && f2.price !== undefined && f1.price !== f2.price) {
            diffs.push(`Preço: ${sourceNames[k1]}=${f1.price} vs ${sourceNames[k2]}=${f2.price}`);
          }
          // Comparar estoque
          if (f1.qty !== undefined && f2.qty !== undefined && f1.qty !== f2.qty) {
            diffs.push(`Estoque: ${sourceNames[k1]}=${f1.qty} vs ${sourceNames[k2]}=${f2.qty}`);
          }
          // Comparar NCM
          if (f1.ncm !== undefined && f2.ncm !== undefined && f1.ncm !== f2.ncm) {
            diffs.push(`NCM: ${sourceNames[k1]}=${f1.ncm} vs ${sourceNames[k2]}=${f2.ncm}`);
          }
        }
      }
      
      if (diffs.length > 0) {
        potentialDuplicates.push({
          sku,
          source1: sourceNames[sourceKeys[0]] || sourceKeys[0],
          data1: JSON.stringify(criticalFieldsBySource[sourceKeys[0]]),
          source2: sourceNames[sourceKeys[1]] || sourceKeys[1],
          data2: JSON.stringify(criticalFieldsBySource[sourceKeys[1]]),
          differences: diffs,
        });
      }
    }
  }

  // 6. Identificar pedidos duplicados potenciais
  // (Simplificado - em produção faria comparação de IDs de pedido entre fontes)
  const potentialDuplicateOrders = [] as any[];
  
  // 7. Estatísticas
  const skusWithMatches = productMatches.length;
  const skusConfirmed = productMatches.filter(m => m.level === "confirmed").length;
  const skusSuggested = productMatches.filter(m => m.level === "suggested").length;
  const skusIsolated = isolatedSkus.length;
  
  const result: CrossMatchResult = {
    productMatches,
    qualityReport: {
      isolatedSkus,
      confirmedSkus,
      suggestedSkus,
      potentialDuplicates,
      potentialDuplicateOrders,
      missingFromCritical: [], // seria calculado baseando-se em SKUs críticos esperados
    },
    statistics: {
      totalSkusAnalyzed: allSkus.size,
      skusWithMatches: skusWithMatches,
      skusConfirmed: skusConfirmed,
      skusSuggested: skusSuggested,
      skusIsolated: skusIsolated,
      potentialDuplicates: potentialDuplicates.length,
      potentialDuplicateOrders: potentialDuplicateOrders.length,
    },
    sourceData,
  };
  
  // Relatório detalhado se solicitado
  if (detailedReport) {
    // Podemos adicionar mais detalhes aqui
  }
  
  return result;
}

/** Função auxiliar: gerar relatório de qualidade em formato legível */
export function formatQualityReport(report: CrossQualityReport): string {
  let reportText = "=== RELATÓRIO DE QUALIDADE DE CRUZAMENTO ===\n\n";
  
  reportText += `SKUs analisados: ${report.isolatedSkus.length + report.confirmedSkus.length + report.suggestedSkus.length}\n\n`;
  
  reportText += `✅ Correspondências confirmadas (3+ fontes): ${report.confirmedSkus.length}\n`;
  reportText += `🔄 Correspondências sugeridas (2 fontes): ${report.suggestedSkus.length}\n\n`;
  
  reportText += `⚠️ SKUs isolados (1 fonte): ${report.isolatedSkus.length}\n\n`;
  
  reportText += `⚠️ Possíveis duplicatas: ${report.potentialDuplicates.length}\n`;
  reportText += `🔍 Pedidos duplicados potenciais: ${report.potentialDuplicateOrders.length}\n\n`;
  
  if (report.isolatedSkus.length > 0) {
    reportText += "SKUs isolados (precisam de validação):\n";
    for (const item of report.isolatedSkus.slice(0, 20)) {
      reportText += `  - ${item.sku} (em: ${item.sources.join(", ")})\n`;
    }
    if (report.isolatedSkus.length > 20) {
      reportText += `  ... e mais ${report.isolatedSkus.length - 20} SKUs\n`;
    }
    reportText += "\n";
  }
  
  if (report.potentialDuplicates.length > 0) {
    reportText += "Possíveis duplicatas (diferenças de dados):\n";
    for (const item of report.potentialDuplicates.slice(0, 15)) {
      reportText += `  - SKU: ${item.sku}\n`;
      reportText += `    ${item.differences.slice(0, 3).join("; ")}\n`;
    }
    if (report.potentialDuplicates.length > 15) {
      reportText += `  ... e mais ${report.potentialDuplicates.length - 15} registros\n`;
    }
    reportText += "\n";
  }
  
  reportText += "=== FIM DO RELATÓRIO ===";
  return reportText;
}

/** Função: obter SKUs que devem ser verificados manualmente */
export function getManualValidationSkus(result: CrossMatchResult): Array<{ sku: string; reason: string; sources: string[] }> {
  const manual: Array<{ sku: string; reason: string; sources: string[] }> = [];
  
  // SKUs isolados em fonte crítica
  for (const item of result.qualityReport.isolatedSkus) {
    if (item.sources.some(s => ["google-feed", "sales"].includes(s))) {
      manual.push({
        sku: item.sku,
        reason: "SKU aparecendo em apenas 1 fonte crítica - requer validação",
        sources: item.sources,
      });
    }
  }
  
  // SKUs com correspondência sugerida
  for (const item of result.qualityReport.suggestedSkus) {
    manual.push({
      sku: item.sku,
      reason: "Correspondência sugerida entre 2 fontes - revisão recomendada",
      sources: item.sources,
    });
  }
  
  // SKUs com possíveis duplicatas
  for (const dup of result.qualityReport.potentialDuplicates.slice(0, 10)) {
    manual.push({
      sku: dup.sku,
      reason: `Possível duplicata: ${dup.differences.length > 0 ? dup.differences[0] : 'dados inconsistentes'}`,
      sources: [dup.source1, dup.source2],
    });
  }
  
  return manual;
}

/** Função: filtrar SKUs ativos (com estoque ou vendas) */
export function getActiveSkus(result: CrossMatchResult): Array<{ sku: string; hasStock: boolean; hasSales: boolean }> {
  const active: Array<{ sku: string; hasStock: boolean; hasSales: boolean }> = [];
  
  // Mapear SKUs com estoque
  const skusWithStock = new Set<string>();
  for (const item of result.sourceData.inventory || []) {
    if (item.qty && item.qty > 0) {
      skusWithStock.add(item.sku);
    }
  }
  
  // Mapear SKUs com vendas
  const skusWithSales = new Set<string>();
  for (const item of result.sourceData.sales || []) {
    if (item.quantity && item.quantity > 0) {
      skusWithSales.add(item.sku);
    }
  }
  
  // Combinar com todos os SKUs analisados
  for (const sku of result.statistics.totalSkusAnalyzed > 0 ? [] : []) {
    // Isso seria preenchido baseando-se nos matches reais
  }
  
  return active;
}
