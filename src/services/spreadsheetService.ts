import { supabase } from "@/integrations/supabase/client";
import { read, utils as XLSXUtils } from "xlsx";
import {
  analyzeSheet,
  ProcessedImportResult,
  SheetAnalysis,
  ProcessedImportResult as ImportResult,
  detectDateFormat,
  parseValueSmart,
  extractSku,
  ProcessedImportResult as ResultType,
} from "@/lib/intelligent-motor";

/**
 * Tipos de importação suportados
 */
export enum ImportType {
  PURCHASE = "purchase",
  SALE = "sale",
  GENERAL = "general",
}

/**
 * Opções de importação inteligente
 */
export interface IntelligentImportOptions {
  type: ImportType;
  targetTable?: "sales_orders" | "purchases" | "custom";
  skipRows?: number; // linhas para pular antes de localizar o header
  forceLocale?: "pt-BR" | "en-US"; // forçar locale de data/currency
  onProgress?: (pct: number) => void;
}

/**
 * Resultado detalhado da importação inteligente
 */
export interface IntelligentImportDetails {
  sheetName: string;
  confidence: "high" | "medium" | "low";
  headersDetected: string[];
  columnsMapped: number;
  rowsAnalyzed: number;
  warnings: string[];
  issues: Array<{ type: string; message: string; severity: "high" | "medium" | "low" }>;
  requiresHumanReview: boolean;
  recommendedAction: "import" | "review" | "reject";
}

/**
 * Processa planilha com inteligência aumentada
 * Reutiliza a arquitetura existente + detecção automática de headers/estrutura
 */

export async function processSpreadsheet(file: File, type: 'purchase' | 'sale') {
  const buffer = await file.arrayBuffer();
  try {
    const workbook = read(buffer, { type: "array" });
    const worksheet = workbook.Sheets[workbook.SheetNames[0]];
    const rows = XLSXUtils.sheet_to_json<Record<string, any>>(worksheet);

    if (rows.length === 0) throw new Error("Planilha vazia.");

    const parseDate = (val: any): string | null => {
      if (!val) return null;
      if (typeof val === "number") return new Date((val - 25569) * 86400000).toISOString().substring(0, 10);
      const s = String(val).trim();
      if (!s) return null;
      if (/^\d{4}-\d{2}-\d{2}/.test(s)) return s.substring(0, 10);
      if (/^\d{2}\/\d{2}\/\d{4}/.test(s)) { const [dd, mm, yyyy] = s.split("/"); return `${yyyy}-${mm}-${dd}`; }
      const parsed = new Date(s);
      return isNaN(parsed.getTime()) ? null : parsed.toISOString().substring(0, 10);
    };

    if (type === 'sale') {
      const mapped = rows.map((r) => {
        const parsedDate = parseDate(r["DATA"] || r["data_pedido"] || r["Data"] || r["Data Pedido"]);
        if (!parsedDate) return null;
        const numPedido = String(r["PEDIDO"] || r["numero_pedido"] || r["Pedido"] || r["NF"] || r["Número"] || "");
        const fallbackId = `SHEET-${parsedDate}-${String(r["CLIENTE"] || r["Cliente"] || "").slice(0, 10)}`;
        return {
          numero_pedido: numPedido || fallbackId,
          data_pedido: parsedDate,
          vendedora: String(r["VENDEDORA"] || r["vendedora"] || r["Vendedora"] || r["Representante"] || ""),
          cliente: String(r["CLIENTE"] || r["cliente"] || r["Cliente"] || ""),
          sku: String(r["SKU"] || r["sku"] || r["CDITEM"] || ""),
          descricao: String(r["DESCRICAO"] || r["descricao"] || r["Descrição"] || ""),
          quantidade: Number(r["QTD"] || r["quantidade"] || 1),
          valor_unitario: Number(r["VALOR_UNIT"] || r["valor_unitario"] || 0),
          valor_total: Number(r["VALOR_TOTAL"] || r["valor_total"] || r["Valor Total"] || 0),
          valor_sem_frete: Number(r["VALOR_S_FRETE"] || r["valor_sem_frete"] || r["VALOR_TOTAL"] || r["Valor Total"] || 0),
          status: String(r["STATUS"] || r["status"] || "Faturada"),
          empresa: String(r["EMPRESA"] || r["empresa"] || ""),
          canal: String(r["CANAL"] || r["canal"] || "Google Sheets"),
          forma_pagto: String(r["FORMA_PAGTO"] || r["forma_pagto"] || ""),
          categoria: String(r["CATEGORIA"] || r["categoria"] || "Planilha"),
        };
      }).filter((r): r is NonNullable<typeof r> => !!r);

      const batchSize = 200;
      for (let i = 0; i < mapped.length; i += batchSize) {
        const { error } = await supabase.from("sales_orders").upsert(mapped.slice(i, i + batchSize), { onConflict: "numero_pedido" });
        if (error) throw new Error(error.message);
      }
      return { success: true, count: mapped.length };
    } else {
      const mapped = rows.map((r) => {
        const parsedDate = parseDate(r["DATA"] || r["purchase_date"] || r["Data"]);
        if (!parsedDate) return null;
        return {
          sku: String(r["SKU"] || r["sku"] || ""),
          product_name: String(r["PRODUTO"] || r["product_name"] || r["Produto"] || ""),
          supplier: String(r["FORNECEDOR"] || r["supplier"] || r["Fornecedor"] || ""),
          purchase_date: parsedDate,
          quantity_bought: Number(r["QTD"] || r["quantity_bought"] || 0),
          unit_value_usd: Number(r["UNIT_USD"] || r["unit_value_usd"] || 0),
          total_value_usd: Number(r["TOTAL_USD"] || r["total_value_usd"] || 0),
          taxes_usd: Number(r["TAX_USD"] || r["taxes_usd"] || 0),
          exchange_rate_brl: Number(r["CAMBIO"] || r["exchange_rate_brl"] || 5),
          total_value_brl: Number(r["TOTAL_BRL"] || r["total_value_brl"] || 0),
        };
      }).filter((r): r is NonNullable<typeof r> => !!r && !!r.sku);

      const batchSize = 200;
      for (let i = 0; i < mapped.length; i += batchSize) {
        const { error } = await supabase.from("purchases").upsert(mapped.slice(i, i + batchSize), { onConflict: "sku" });
        if (error) throw new Error(error.message);
      }
      return { success: true, count: mapped.length };
    }
  } catch (err: any) {
    throw new Error(`Falha ao processar planilha: ${err.message}`);
  }
}

export async function processIntelligentSpreadsheet(
  file: File,
  options: IntelligentImportOptions
): Promise<{
  success: boolean;
  details: IntelligentImportDetails;
  mappedRows: any[];
  rawRows: string[][];
  error?: string;
}> {
  const warnings: string[] = [];
  let details: IntelligentImportDetails = {
    sheetName: "unknown",
    confidence: "low",
    headersDetected: [],
    columnsMapped: 0,
    rowsAnalyzed: 0,
    warnings: [],
    issues: [],
    requiresHumanReview: true,
    recommendedAction: "reject",
  };

  let mappedRows: any[] = [];
  let rawRows: string[][] = [];

  try {
    const buffer = await file.arrayBuffer();
    const workbook = await new Promise<any>((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = (e) => resolve(XLSXUtils.read(e.target!.result as ArrayBuffer, { type: "array" }));
      reader.onerror = reject;
      reader.readAsArrayBuffer(file);
    });

    // 1. Analisar estrutura da planilha com o motor inteligente
    const analysis = analyzeSheet(workbook, {
      skipRows: options.skipRows ?? 0,
      locale: options.forceLocale ?? "auto",
    });

    details = {
      sheetName: analysis.name,
      confidence: analysis.confidence,
      headersDetected: analysis.detectedHeaders,
      columnsMapped: Object.keys(analysis.columnMap).length,
      rowsAnalyzed: analysis.rows.length,
      warnings: [...analysis.warnings],
      issues: [...analysis.issues],
      requiresHumanReview: analysis.confidence === "low",
      recommendedAction: analysis.confidence === "low" ? "review" : "import",
    };

    warnings.push(...analysis.warnings);
    warnings.push(...analysis.issues?.map((i: any) => i.message).filter(Boolean) || []);

    rawRows = analysis.rows;

    // 2. Se confiança baixa, marcar para revisão humana
    if (analysis.confidence === "low") {
      details.requiresHumanReview = true;
      details.recommendedAction = "review";
      details.warnings.push(
        "Confiança baixa na detecção automática. Revise o mapeamento abaixo antes de importar."
      );
      // Ainda assim retornar dados brutos para revisão
      mappedRows = analysis.rows.map((row: string[], idx: number) => ({
        _raw: row,
        _sheet: analysis.name,
        _row: rowIdx + 1,
        _confidence: analysis.confidence,
        _headers: analysis.detectedHeaders,
        _columnMap: analysis.columnMap,
      }));
      return {
        success: true,
        details,
        mappedRows,
        rawRows,
        error: null,
      };
    }

    // 3. Se confiança média/alta, tentar mapear para o tipo de importação
    if (options.type === ImportType.SALE) {
      mappedRows = mapRowsForSale(rawRows, analysis, options.forceLocale);
    } else if (options.type === ImportType.PURCHASE) {
      mappedRows = mapRowsForPurchase(rawRows, analysis, options.forceLocale);
    } else {
      mappedRows = mapRowsGeneral(rawRows, analysis);
    }

    // confidence tracked in details

    details = {
      ...details,
      headersDetected: analysis.detectedHeaders,
      columnsMapped: Object.keys(analysis.columnMap).length,
      requiresHumanReview: false,
      recommendedAction: "import",
    };

  } catch (error: any) {
    warnings.push(`Erro crítico: ${error.message}`);
    details.warnings.push(error.message);
    return {
      success: false,
      details: {
        ...details,
        requiresHumanReview: true,
        recommendedAction: "reject",
        warnings: [error.message],
      },
      mappedRows: [],
      rawRows: [],
      error: error.message,
    };
  }

  return {
    success: true,
    details,
    mappedRows,
    rawRows,
    error: null,
  };
}

/**
 * Mapeia rows para formato de venda (sales_orders)
 */
function mapRowsForSale(
  rows: string[][],
  analysis: SheetAnalysis,
  locale: "pt-BR" | "en-US"
): any[] {
  const mapped: any[] = [];
  const headerOrder = [
    "data", "nota", "cliente", "sku", "descricao", "quantidade",
    "valor_unitario", "valor_total", "valor_frete", "status",
    "empresa", "forma_pagto", "ncm", "categoria", "tipo_frete",
    "transportadora", "cidade", "estado", "tipo_cliente", "observacoes"
  ];

  // Build reverse map from detected headers to target fields
  const fieldMap: Record<string, string> = {};
  analysis.detectedHeaders.forEach((header, idx) => {
    const normalized = header.toLowerCase();
    // Mapeamento heurístico baseado em keywords
    if (/data|date|dt/i.test(normalized)) fieldMap["data"] = idx;
    else if (/nota|invoice|nf|pedido|numero/i.test(normalized)) fieldMap["nota"] = idx;
    else if (/cliente|client|razao.social|razão.social/i.test(normalized)) fieldMap["cliente"] = idx;
    else if (/sku|cditem|codigo|code|barra|barcode/i.test(normalized)) fieldMap["sku"] = idx;
    else if (/descricao|desc|produto|nome|item/i.test(normalized)) fieldMap["descricao"] = idx;
    else if (/quantidade|qtd|qtdade|qty/i.test(normalized)) fieldMap["quantidade"] = idx;
    else if (/valor.unitario|preço.unit|preco.unitario|vl.unit|vl_unit/i.test(normalized)) fieldMap["valor_unitario"] = idx;
    else if (/valor.total|valor.s\/venda|total|vl.total|total.s\/venda/i.test(normalized)) fieldMap["valor_total"] = idx;
    else if (/valor.frete|frete|vl.frete/i.test(normalized)) fieldMap["valor_frete"] = idx;
    else if (/status|situacao|situacao.do.pedido/i.test(normalized)) fieldMap["status"] = idx;
    else if (/empresa|company|loja|filial/i.test(normalized)) fieldMap["empresa"] = idx;
    else if (/forma.pagto|payment|pagamento|pagto/i.test(normalized)) fieldMap["forma_pagto"] = idx;
    else if (/ncm/i.test(normalized)) fieldMap["ncm"] = idx;
    else if (/categoria|category|origem/i.test(normalized)) fieldMap["categoria"] = idx;
    else if (/tipo.frete|frete|modalidade/i.test(normalized) && !fieldMap["valor_frete"]) fieldMap["tipo_frete"] = idx;
    else if (/transportadora|carrier|transportador/i.test(normalized)) fieldMap["transportadora"] = idx;
    else if (/cidade|city/i.test(normalized)) fieldMap["cidade"] = idx;
    else if (/estado|sigla|uf/i.test(normalized)) fieldMap["estado"] = idx;
    else if (/tipo.cliente|pessoa|pf|pj/i.test(normalized)) fieldMap["tipo_cliente"] = idx;
  });

  // Aplicar fallback posicional se muitos campos não mapeados
  const mappedCount = Object.keys(fieldMap).length;
  const unmappedCritical = ["data", "nota", "cliente", "sku", "quantidade", "valor_total"].filter(
    k => !(fieldMap[k] !== undefined)
  );

  if (unmappedCritical.length > 0 && rows.length > 0) {
    // Fallback: usar posições conhecidas (colunas E=4, G=6, etc. do google-sheets)
    warnings.push("Mapeamento heurístico incompleto - aplicando fallback posicional");
    
    if (fieldMap["data"] === undefined && rows[0]?.length > 4) fieldMap["data"] = 4;
    if (fieldMap["nota"] === undefined && rows[0]?.length > 7) fieldMap["nota"] = 7;
    if (fieldMap["cliente"] === undefined && rows[0]?.length > 2) fieldMap["cliente"] = 2;
    if (fieldMap["sku"] === undefined && rows[0]?.length > 31) fieldMap["sku"] = 31;
    if (fieldMap["quantidade"] === undefined && rows[0]?.length > 16) fieldMap["quantidade"] = 16;
    if (fieldMap["valor_total"] === undefined && rows[0]?.length > 24) fieldMap["valor_total"] = 24;
  }

  // Processar cada row
  for (let i = 0; i < rows.length; i++) {
    const row = rows[i] || [];
    const record: any = {
      data: "",
      nota: "",
      cliente: "",
      sku: "",
      descricao: "",
      quantidade: 1,
      valor_unitario: 0,
      valor_total: 0,
      status: "Faturada",
      empresa: "",
      forma_pagto: "",
    };

    // Mapear cada field usando o map ou fallback posicional
    const getValue = (field: string) => {
      const idx = fieldMap[field];
      if (colIdx !== undefined && colIdx < row.length) {
        return row[idx];
      }
      // Fallback: tentar por nome de coluna normalizado
      const normalizedHeader = analysis.detectedHeaders?.[idx];
      if (normalizedHeader) {
        const matchIdx = analysis.detectedHeaders.findIndex(
          h => normalizeHeader(h) === normalizeHeader(normalizedHeader)
        );
        if (matchIdx !== undefined && matchIdx < row.length) {
          return row[matchIdx];
        }
      }
      return "";
    };

    record.data = parseValueSmart(getValue("data"), locale);
    record.nota = String(getValue("nota") || "").trim();
    record.cliente = String(getValue("cliente") || "").trim();
    record.sku = extractSku(String(getValue("sku") || "")).trim();
    record.descricao = String(getValue("descricao") || "").trim();
    
    const qtyVal = parseValueSmart(getValue("quantidade"), locale);
    record.quantidade = qtyVal !== null ? Math.max(1, Math.round(qtyVal)) : 1;
    
    record.valor_unitario = parseValueSmart(getValue("valor_unitario"), locale) || 0;
    record.valor_total = parseValueSmart(getValue("valor_total"), locale) || 0;
    record.status = String(getValue("status") || "Faturada").trim();
    record.empresa = String(getValue("empresa") || "").trim();
    record.forma_pagto = String(getValue("forma_pagto") || "").trim();
    record.ncm = String(getValue("ncm") || "").trim();
    record.categoria = String(getValue("categoria") || "").trim();
    record.tipo_frete = String(getValue("tipo_frete") || "").trim();
    record.transportadora = String(getValue("transportadora") || "").trim();
    record.cidade = String(getValue("cidade") || "").trim();
    record.estado = String(getValue("estado") || "").trim();
    record.tipo_cliente = String(getValue("tipo_cliente") || "").trim();
    record.observacoes = String(getValue("observacoes") || "").trim();

    // Só adicionar se tiver dados mínimos (nota/sku/cliente ou data)
    const hasMinData = record.nota || record.sku || record.cliente || record.data;
    if (hasMinData) {
      mapped.push(record);
    }
  }

  return mapped;
}

/**
 * Mapeia rows para formato de compra (purchases)
 */
function mapRowsForPurchase(
  rows: string[][],
  analysis: SheetAnalysis,
  locale: "pt-BR" | "en-US"
): any[] {
  const mapped: any[] = [];

  for (const row of rows) {
    const record: any = {
      sku: "",
      product_name: "",
      supplier: "",
      purchase_date: "",
      quantity_bought: 1,
      unit_value_usd: 0,
      total_value_usd: 0,
      taxes_usd: 0,
      exchange_rate_brl: 5,
      total_value_brl: 0,
    };

    // Mapear baseado em heurísticas
    const getValue = (field: string): string => {
      // Procurar no columnMap primeiro
      const idx = analysis.columnMap[normalizeHeaderForMap(field)];
      if (idx !== undefined && idx < (row?.length || 0)) {
        return row[idx] || "";
      }
      // Fallback: buscar pelo header detectado
      const hIdx = analysis.detectedHeaders?.findIndex(
        (h: string) => normalizeHeaderForMap(h) === normalizeHeaderForMap(field)
      );
      if (hIdx !== undefined && hIdx < (row?.length || 0)) {
        return row[hIdx] || "";
      }
      return "";
    };

    record.sku = extractSku(String(getValue("sku") || "")).trim() || String(getValue("sku") || "").trim();
    record.product_name = String(getValue("product_name") || "").trim();
    record.supplier = String(getValue("supplier") || "").trim();
    
    record.purchase_date = parseValueSmart(getValue("purchase_date"), locale);
    // Se data inválida, tentar detectar em qualquer coluna
    if (!record.purchase_date) {
      // Tentativa heurística: primeira coluna com data parecida
      for (let c = 0; c < Math.min(row?.length || 0, 10); c++) {
        const dt = detectDateFormat(String(row[c] || ""));
        if (dt.format !== "unknown") {
          record.purchase_date = String(row[c] || "").trim();
          break;
        }
      }
    }

    const qtyVal = parseValueSmart(String(getValue("quantity_bought") || "1"), locale);
    record.quantity_bought = qtyVal !== null ? Math.max(1, Math.round(qtyVal)) : 1;

    record.unit_value_usd = parseValueSmart(String(getValue("unit_value_usd") || "0"), locale) || 0;
    record.total_value_usd = parseValueSmart(String(getValue("total_value_usd") || "0"), locale) || 0;
    record.taxes_usd = parseValueSmart(String(getValue("taxes_usd") || "0"), locale) || 0;
    // Taxa de câmbio: se não informada, usar valor padrão ou tentar inferir
    record.exchange_rate_brl = parseValueSmart(String(getValue("exchange_rate_brl") || "5"), locale) || 5;
    record.total_value_brl = parseValueSmart(String(getValue("total_value_brl") || "0"), locale) || 0;

    // Apenas adicionar se tiver SKU ou data de compra
    const hasData = record.sku || record.purchase_date;
    if (hasData) {
      mapped.push(record);
    }
  }

  return mapped;
}

/**
 * Mapeamento geral - retorna rows com metadados de confiança
 */
function mapRowsGeneral(
  rows: string[][],
  analysis: SheetAnalysis
): any[] {
  return rows.map((row: string[], rowIdx: number) => ({
    _raw: row,
    _sheet: analysis.name,
    _row: idx + 1,
    _confidence: analysis.confidence,
    _headers: analysis.detectedHeaders,
    _columnMap: analysis.columnMap,
    // Incluir valores normalizados onde possível
    ...(analysis.confidence !== "low"
      ? analysis.detectedHeaders.reduce((acc: any, header: string) => {
          const colIdx = analysis.columnMap[normalizeHeaderForMap(header)];
          if (idx !== undefined && idx < row.length) {
            acc[header] = row[colIdx];
          }
          return acc;
        }, {} as any)
      : {}),
  }));
}

// Export types for external use
export type { IntelligentImportOptions, IntelligentImportDetails };
