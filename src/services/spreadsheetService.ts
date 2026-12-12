import { supabase } from "@/integrations/supabase/client";
import { read, utils as XLSXUtils } from "xlsx";
import {
  analyzeSheet,
  analyzeWorkbook,
  autoMapColumns,
  detectDuplicateRows,
  detectDateFormat,
  parseValueSmart,
  extractSku,
  mapRowByMapping,
  TARGET_FIELDS_SALE,
  TARGET_FIELDS_PURCHASE,
  type SheetAnalysis,
  type ColumnMapping,
} from "@/lib/intelligent-motor";
import { dedupeSalesOrderUpserts, parseSheetDate, detectAmbiguousDateFormat } from "@/lib/google-sheets";

export enum ImportType {
  PURCHASE = "purchase",
  SALE = "sale",
  GENERAL = "general",
}

export interface IntelligentImportOptions {
  type: ImportType;
  targetTable?: "sales_orders" | "purchases" | "custom";
  skipRows?: number;
  forceLocale?: "pt-BR" | "en-US";
  onProgress?: (pct: number) => void;
}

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

export interface SheetPreview {
  name: string;
  analysis: SheetAnalysis;
  suggestedMapping: ColumnMapping;
  previewRows: string[][];
  duplicateCount: number;
  duplicateRowIndexes: number[];
}

export interface ImportAnalysisResult {
  fileName: string;
  sourceType: "xlsx" | "csv" | "google_sheets";
  sheets: SheetPreview[];
  rawWorkbookSheets: string[];
  warnings: string[];
}

export interface ImportHistoryEntry {
  id: string;
  createdAt: string;
  fileName: string;
  sourceType: string;
  sheetName: string;
  type: string;
  totalRows: number;
  imported: number;
  skippedDuplicates: number;
  errors: number;
  confidence: "high" | "medium" | "low";
  status: "completed" | "partial" | "failed" | "analyzed";
  warnings: string[];
}

const HISTORY_KEY = "nexuspro_import_history_v1";
const RAW_SNAPSHOT_KEY = "nexuspro_import_raw_snapshot_v1";

function uid() {
  return `${Date.now()}_${Math.random().toString(36).slice(2, 9)}`;
}

export function getImportHistory(): ImportHistoryEntry[] {
  try { return JSON.parse(localStorage.getItem(HISTORY_KEY) || "[]"); } catch { return []; }
}

export function saveImportHistory(entry: ImportHistoryEntry) {
  const list = getImportHistory();
  list.unshift(entry);
  localStorage.setItem(HISTORY_KEY, JSON.stringify(list.slice(0, 30)));
}

export function saveRawSnapshot(snapshot: { id: string; fileName: string; sheetName: string; headers: string[]; rows: string[][]; createdAt: string; }) {
  try {
    // keep only last snapshot (can be large) - bounded
    const bounded = { ...snapshot, rows: snapshot.rows.slice(0, 500) };
    localStorage.setItem(RAW_SNAPSHOT_KEY, JSON.stringify(bounded));
  } catch { /* ignore quota */ }
}

export function getRawSnapshot(): any | null {
  try { return JSON.parse(localStorage.getItem(RAW_SNAPSHOT_KEY) || "null"); } catch { return null; }
}

function normalizeKey(v: unknown) {
  return String(v ?? "").trim().toLowerCase();
}

function rowKeyForSale(row: Record<string, any>) {
  // natural key: numero_pedido + sku + data + valor_total (avoid duplicates on reimport)
  const nota = normalizeKey(row.numero_pedido || row.nota);
  const sku = normalizeKey(row.sku);
  const data = normalizeKey(row.data_pedido || row.data);
  const total = normalizeKey(row.valor_total);
  return [nota, sku, data, total].join("|");
}

function rowKeyForPurchase(row: Record<string, any>) {
  const sku = normalizeKey(row.sku);
  const date = normalizeKey(row.purchase_date);
  const qty = normalizeKey(row.quantity_bought);
  const total = normalizeKey(row.total_value_usd || row.total_value_brl);
  const supplier = normalizeKey(row.supplier);
  return [sku, date, qty, total, supplier].join("|");
}

export function parsePtNumber(v: string): number {
  if (v == null || v === "") return 0;
  const s = String(v).trim().replace(/\s/g, "").replace(/R\$/g, "").replace(/USD/gi, "").replace(/\$/g, "");
  if (!s) return 0;
  // pt-BR: 1.234,56 ou 2.500 (milhar sem casas decimais)
  if (/^-?\d{1,3}(\.\d{3})+,\d+$/.test(s)) return Number(s.replace(/\./g, "").replace(",", ".")) || 0;
  if (/^-?\d{1,3}(\.\d{3})+$/.test(s)) return Number(s.replace(/\./g, "")) || 0;
  if (/^-?\d+,\d+$/.test(s)) return Number(s.replace(",", ".")) || 0;
  if (/^-?\d+(\.\d+)?$/.test(s)) return Number(s) || 0;
  // fallback
  const n = parseValueSmart(s, "pt-BR");
  return typeof n === "number" ? n : 0;
}

export function parseDateToIso(v: string): string | null {
  if (!v) return null;
  const s = String(v).trim();
  const toValidIso = (year: number, month: number, day: number): string | null => {
    if (year < 1991 || year > 2099 || month < 1 || month > 12 || day < 1 || day > 31) return null;
    const date = new Date(Date.UTC(year, month - 1, day));
    if (date.getUTCFullYear() !== year || date.getUTCMonth() !== month - 1 || date.getUTCDate() !== day) return null;
    return `${year}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
  };

  const iso = s.match(/^(\d{4})-(\d{2})-(\d{2})(?:[T ].*)?$/);
  if (iso) return toValidIso(Number(iso[1]), Number(iso[2]), Number(iso[3]));

  // Em contexto português, datas com barras são interpretadas como DD/MM/AAAA.
  const br = s.match(/^(\d{1,2})[/-](\d{1,2})[/-](\d{2,4})$/);
  if (br) {
    const year = br[3].length === 2 ? Number(`20${br[3]}`) : Number(br[3]);
    return toValidIso(year, Number(br[2]), Number(br[1]));
  }

  // Não interpretar formatos desconhecidos com Date(), pois isso pode trocar dia e mês.
  return null;
}

async function readWorkbookFromFile(file: File): Promise<{ workbook: any; sourceType: "xlsx" | "csv" }> {
  const name = file.name.toLowerCase();
  const isCsv = name.endsWith(".csv");
  const buffer = await file.arrayBuffer();
  if (isCsv) {
    // try utf-8 then latin1
    let text = new TextDecoder("utf-8").decode(buffer);
    // if lots of replacement chars, fallback
    if ((text.match(/\uFFFD/g) || []).length > 5) text = new TextDecoder("iso-8859-1").decode(buffer);
    const wb = read(text, { type: "string", raw: false });
    return { workbook: wb, sourceType: "csv" };
  }
  const wb = read(buffer, { type: "array", cellDates: false });
  return { workbook: wb, sourceType: "xlsx" };
}

export async function analyzeImportFile(file: File, options: { type: ImportType; skipRows?: number; locale?: "pt-BR" | "en-US" | "auto" }): Promise<ImportAnalysisResult> {
  const { workbook, sourceType } = await readWorkbookFromFile(file);
  const analyses = analyzeWorkbook(workbook, { skipRows: options.skipRows ?? 0, locale: options.locale ?? "auto" });
  const targetFields = options.type === ImportType.PURCHASE ? [...TARGET_FIELDS_PURCHASE] : [...TARGET_FIELDS_SALE];

  const sheets: SheetPreview[] = analyses.map((analysis) => {
    const suggestedMapping = autoMapColumns(analysis.detectedHeaders, targetFields);
    // duplicate detection based on mapped key columns
    const keyIdxs: number[] = [];
    if (options.type === ImportType.SALE) {
      ["numero_pedido", "sku", "data_pedido", "valor_total"].forEach((f) => { const i = suggestedMapping[f]; if (typeof i === "number") keyIdxs.push(i); });
    } else {
      ["sku", "purchase_date", "quantity_bought", "supplier"].forEach((f) => { const i = suggestedMapping[f]; if (typeof i === "number") keyIdxs.push(i); });
    }
    const dup = keyIdxs.length > 0 ? detectDuplicateRows(analysis.rows, keyIdxs) : { duplicates: 0, duplicateIndexes: [] as number[] };
    if (dup.duplicates > 0) {
      analysis.warnings.push(`${dup.duplicates} linha(s) possivelmente duplicadas detectadas (mesma chave).`);
      analysis.issues.push({ type: "duplicate", message: `${dup.duplicates} possível(is) duplicata(s) na aba.`, severity: "medium" });
    }

    // required field check
    const required = options.type === ImportType.SALE ? ["numero_pedido", "sku"] : ["sku"];
    const missingRequired = required.filter((f) => suggestedMapping[f] === undefined);
    if (missingRequired.length > 0) {
      analysis.issues.push({ type: "missing_field", message: `Campos obrigatórios sem mapeamento: ${missingRequired.join(", ")}`, severity: "high" });
      analysis.warnings.push(`Campos obrigatórios não mapeados: ${missingRequired.join(", ")}.`);
      if (analysis.confidence === "high") analysis.confidence = "medium";
    }

    // invalid values sampling
    let invalidDates = 0; let invalidNumbers = 0;
    const dateIdx = suggestedMapping["data_pedido"] ?? suggestedMapping["purchase_date"];
    const numIdx = suggestedMapping["valor_total"] ?? suggestedMapping["total_value_usd"];
    for (const row of analysis.rows.slice(0, 200)) {
      if (dateIdx !== undefined) {
        const v = String(row[dateIdx] ?? "").trim();
        if (v && !parseDateToIso(v) && detectDateFormat(v).format === "unknown") invalidDates++;
      }
      if (numIdx !== undefined) {
        const v = String(row[numIdx] ?? "").trim();
        if (v && parsePtNumber(v) === 0 && !/^0([,.]0+)?$/.test(v)) invalidNumbers++;
      }
    }
    if (invalidDates > 0) analysis.issues.push({ type: "invalid_date", message: `${invalidDates} valor(es) de data possivelmente inválidos (amostra).`, severity: "medium" });
    if (invalidNumbers > 0) analysis.issues.push({ type: "invalid_number", message: `${invalidNumbers} valor(es) numérico(s) possivelmente inválidos (amostra).`, severity: "low" });

    return {
      name: analysis.name,
      analysis,
      suggestedMapping,
      previewRows: analysis.rows.slice(0, 50),
      duplicateCount: dup.duplicates,
      duplicateRowIndexes: dup.duplicateIndexes.slice(0, 200),
    };
  });

  // save raw snapshot (first sheet) for preservation
  const first = sheets[0];
  if (first) {
    saveRawSnapshot({
      id: uid(),
      fileName: file.name,
      sheetName: first.name,
      headers: first.analysis.detectedHeaders,
      rows: first.analysis.rows,
      createdAt: new Date().toISOString(),
    });
  }

  return {
    fileName: file.name,
    sourceType,
    sheets,
    rawWorkbookSheets: sheets.map((s) => s.name),
    warnings: sheets.flatMap((s) => s.analysis.warnings).slice(0, 20),
  };
}

export interface CommitImportInput {
  type: ImportType;
  fileName: string;
  sourceType: string;
  sheetName: string;
  headers: string[];
  rawRows: string[][];
  mapping: ColumnMapping;
  confidence: "high" | "medium" | "low";
  onProgress?: (pct: number) => void;
}

export interface CommitImportResult {
  success: boolean;
  imported: number;
  skippedDuplicates: number;
  errors: number;
  warnings: string[];
  error?: string;
}

export async function commitImport(input: CommitImportInput): Promise<CommitImportResult> {
  const { type, rawRows, mapping, onProgress } = input;
  const warnings: string[] = [];
  let imported = 0;
  let skippedDuplicates = 0;
  let errors = 0;

  // Build mapped records
  const records: Record<string, any>[] = [];
  const seen = new Set<string>();

  for (const row of rawRows) {
    const base = mapRowByMapping(row, mapping);
    const key = type === ImportType.PURCHASE ? rowKeyForPurchase(base) : rowKeyForSale(base);
    if (!key.replace(/\|/g, "")) { continue; }
    if (seen.has(key)) { skippedDuplicates++; continue; }
    seen.add(key);

    if (type === ImportType.PURCHASE) {
      const sku = String(base.sku || "").trim();
      const purchaseDate = parseDateToIso(base.purchase_date);
      const quantity = parsePtNumber(base.quantity_bought);
      if (!sku || !purchaseDate || !Number.isFinite(quantity) || quantity <= 0) {
        errors++;
        if (errors <= 10) warnings.push("Linha de compra ignorada: SKU, data válida e quantidade positiva são obrigatórios.");
        continue;
      }
      const rec: any = {
        sku,
        product_name: String(base.product_name || "").trim(),
        supplier: String(base.supplier || "").trim(),
        purchase_date: purchaseDate,
        quantity_bought: Math.round(quantity),
        unit_value_usd: parsePtNumber(base.unit_value_usd),
        total_value_usd: parsePtNumber(base.total_value_usd),
        taxes_usd: parsePtNumber(base.taxes_usd),
        exchange_rate_brl: base.exchange_rate_brl == null || String(base.exchange_rate_brl).trim() === ""
          ? null
          : parsePtNumber(base.exchange_rate_brl),
        total_value_brl: base.total_value_brl == null || String(base.total_value_brl).trim() === ""
          ? null
          : parsePtNumber(base.total_value_brl),
      };
      records.push(rec);
    } else {
      // SALE / GENERAL -> sales_orders
      const valorTotal = parsePtNumber(base.valor_total);
      const valorFrete = parsePtNumber(base.valor_frete);
      const qty = Math.max(1, Math.round(parsePtNumber(base.quantidade || "1")) || 1);
      const numeroPedido = String(base.numero_pedido || "").trim();
      const sku = String(base.sku || "").trim();
      const dataPedido = parseDateToIso(base.data_pedido);
      // Não inventar número de pedido nem data actual: isso cria vendas falsas
      // e pode contaminar faturamento, comissões e relatórios.
      if (!numeroPedido || !sku || !dataPedido) {
        errors++;
        if (errors <= 10) warnings.push("Linha ignorada: número do pedido, SKU ou data inválidos/ausentes.");
        continue;
      }
      const rec: any = {
        numero_pedido: numeroPedido,
        data_pedido: dataPedido,
        nome_cliente: String(base.nome_cliente || "").trim(),
        sku: String(base.sku || "").trim(),
        descricao: String(base.descricao || "").trim(),
        quantidade: qty,
        valor_unitario: parsePtNumber(base.valor_unitario) || (qty > 0 ? valorTotal / qty : valorTotal),
        valor_total: valorTotal,
        status: String(base.status || "Faturada").trim(),
        empresa: String(base.empresa || "").trim(),
        forma_pagto: String(base.forma_pagto || "").trim(),
        ncm: String(base.ncm || "").trim(),
        valor_frete: valorFrete,
        // O valor oficial sem frete deve vir da origem; não o estimar por subtração.
        valor_sem_frete: base.valor_sem_frete == null || String(base.valor_sem_frete).trim() === ""
          ? null
          : parsePtNumber(base.valor_sem_frete),
        icms_uf_destino: base.icms_uf_destino == null || String(base.icms_uf_destino).trim() === ""
          ? null
          : parsePtNumber(base.icms_uf_destino),
        categoria: String(base.categoria || "").trim(),
        cidade: String(base.cidade || "").trim(),
        estado: String(base.estado || "").trim().toUpperCase(),
        tipo_cliente: String(base.tipo_cliente || "").trim(),
        observacoes: String(base.observacoes || "").trim(),
        requisicao_parceiro: "",
        tipo_frete: String(base.tipo_frete || "").trim(),
        transportadora: String(base.transportadora || "").trim(),
        canal: String(base.canal || "").trim(),
        matriz_filial: "",
        vendedora: String(base.vendedora || "").trim(),
      };
      if (!rec.sku && !rec.nome_cliente && !rec.numero_pedido) { errors++; continue; }
      records.push(rec);
    }
  }

  if (records.length === 0) {
    const result = { success: false, imported: 0, skippedDuplicates, errors, warnings, error: "Nenhum registro válido para importar." };
    saveImportHistory({ id: uid(), createdAt: new Date().toISOString(), fileName: input.fileName, sourceType: input.sourceType, sheetName: input.sheetName, type: input.type, totalRows: rawRows.length, imported: 0, skippedDuplicates, errors, confidence: input.confidence, status: "failed", warnings });
    return result;
  }

  // Batch insert/upsert
  const batchSize = 200;
  try {
    if (type === ImportType.PURCHASE) {
      for (let i = 0; i < records.length; i += batchSize) {
        const batch = records.slice(i, i + batchSize);
        const { error } = await supabase.from("purchases").upsert(batch, { onConflict: "sku" });
        if (error) { errors += batch.length; warnings.push(`Lote ${Math.floor(i / batchSize) + 1}: ${error.message}`); }
        else { imported += batch.length; }
        onProgress?.(Math.round(((i + batch.length) / records.length) * 100));
      }
    } else {
      // sales_orders: dedupe by existing natural key (numero_pedido,sku) is not fully unique in schema,
      // but we avoid reimport duplicates by our own key and use insert in batches.
      // Try upsert by numero_pedido,sku when possible; fallback to insert.
      for (let i = 0; i < records.length; i += batchSize) {
        const batch = records.slice(i, i + batchSize);
        // Use insert; duplicates within file already removed. For reimport, check existing keys in this batch.
        const keys = batch.map((r) => ({ numero_pedido: r.numero_pedido, sku: r.sku, data_pedido: r.data_pedido, valor_total: r.valor_total }));
        // best-effort dedupe against DB: query existing for same numero_pedido set
        const numeros = Array.from(new Set(batch.map((r) => r.numero_pedido).filter(Boolean)));
        const existingKeys = new Set<string>();
        if (numeros.length > 0 && numeros.length <= 500) {
          const { data: existing } = await supabase
            .from("sales_orders")
            .select("numero_pedido,sku,data_pedido,valor_total")
            .in("numero_pedido", numeros.slice(0, 200));
          (existing || []).forEach((e: any) => {
            existingKeys.add([normalizeKey(e.numero_pedido), normalizeKey(e.sku), normalizeKey(String(e.data_pedido || "").slice(0, 10)), normalizeKey(e.valor_total)].join("|"));
          });
        }
        const toInsert = batch.filter((r) => {
          const k = [normalizeKey(r.numero_pedido), normalizeKey(r.sku), normalizeKey(r.data_pedido), normalizeKey(r.valor_total)].join("|");
          if (existingKeys.has(k)) { skippedDuplicates++; return false; }
          existingKeys.add(k); // prevent same-batch duplicates against db
          return true;
        });
        if (toInsert.length === 0) { onProgress?.(Math.round(((i + batch.length) / records.length) * 100)); continue; }
        const { error } = await supabase.from("sales_orders").insert(toInsert);
        if (error) {
          // fallback: try one by one to salvage
          for (const rec of toInsert) {
            const { error: e2 } = await supabase.from("sales_orders").insert(rec);
            if (e2) { errors++; warnings.push(e2.message); }
            else imported++;
          }
        } else {
          imported += toInsert.length;
        }
        onProgress?.(Math.round(((i + batch.length) / records.length) * 100));
      }
    }
  } catch (err: any) {
    warnings.push(err?.message || String(err));
    saveImportHistory({ id: uid(), createdAt: new Date().toISOString(), fileName: input.fileName, sourceType: input.sourceType, sheetName: input.sheetName, type: input.type, totalRows: rawRows.length, imported, skippedDuplicates, errors, confidence: input.confidence, status: imported > 0 ? "partial" : "failed", warnings });
    return { success: imported > 0, imported, skippedDuplicates, errors, warnings, error: err?.message };
  }

  const status = errors > 0 && imported > 0 ? "partial" : imported > 0 ? "completed" : "failed";
  saveImportHistory({ id: uid(), createdAt: new Date().toISOString(), fileName: input.fileName, sourceType: input.sourceType, sheetName: input.sheetName, type: input.type, totalRows: rawRows.length, imported, skippedDuplicates, errors, confidence: input.confidence, status, warnings: warnings.slice(0, 10) });

  return { success: imported > 0, imported, skippedDuplicates, errors, warnings };
}

// ----------------------
// Backward-compatible exports (used by existing UI)
// ----------------------
export async function processSpreadsheet(file: File, type: "compras" | "vendas"): Promise<{ success: boolean; count: number }> {
  const importType = type === "compras" ? ImportType.PURCHASE : ImportType.SALE;
  const analysis = await analyzeImportFile(file, { type: importType });
  const sheet = analysis.sheets[0];
  if (!sheet) throw new Error("Nenhuma aba encontrada no arquivo.");

  const result = await commitImport({
    type: importType,
    fileName: file.name,
    sourceType: analysis.sourceType,
    sheetName: sheet.name,
    headers: sheet.analysis.detectedHeaders,
    rawRows: sheet.analysis.rows,
    mapping: sheet.suggestedMapping,
    confidence: sheet.analysis.confidence,
  });
  if (!result.success) throw new Error(result.error || "Falha na importação");
  return { success: true, count: result.imported };
}

// Keep named export used by some code
export async function processIntelligentSpreadsheet(file: File, options: IntelligentImportOptions): Promise<{ success: boolean; details: IntelligentImportDetails; mappedRows: any[]; rawRows: string[][]; error?: string; }> {
  try {
    const analysis = await analyzeImportFile(file, { type: options.type, skipRows: options.skipRows, locale: options.forceLocale ?? "auto" });
    const sheet = analysis.sheets[0];
    const details: IntelligentImportDetails = sheet ? {
      sheetName: sheet.name,
      confidence: sheet.analysis.confidence,
      headersDetected: sheet.analysis.detectedHeaders,
      columnsMapped: Object.keys(sheet.suggestedMapping).length,
      rowsAnalyzed: sheet.analysis.rows.length,
      warnings: sheet.analysis.warnings,
      issues: sheet.analysis.issues,
      requiresHumanReview: sheet.analysis.confidence !== "high" || sheet.analysis.issues.length > 0,
      recommendedAction: sheet.analysis.issues.some(i => i.severity === "high") ? "review" : "import",
    } : {
      sheetName: "unknown", confidence: "low", headersDetected: [], columnsMapped: 0, rowsAnalyzed: 0, warnings: ["Nenhuma aba"], issues: [], requiresHumanReview: true, recommendedAction: "reject"
    };
    const mappedRows = sheet ? sheet.analysis.rows.map((row) => mapRowByMapping(row, sheet.suggestedMapping)) : [];
    return { success: true, details, mappedRows, rawRows: sheet?.analysis.rows || [] };
  } catch (e: any) {
    return { success: false, details: { sheetName: "unknown", confidence: "low", headersDetected: [], columnsMapped: 0, rowsAnalyzed: 0, warnings: [e.message], issues: [], requiresHumanReview: true, recommendedAction: "reject" }, mappedRows: [], rawRows: [], error: e.message };
  }
}
