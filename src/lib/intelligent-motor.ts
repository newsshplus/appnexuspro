import { read, utils as XLSXUtils } from "xlsx";

/**
 * TYPE: Planilha detectada com metadados de confiança
 */
export interface SheetAnalysis {
  name: string;
  confidence: "high" | "medium" | "low";
  detectedHeaders: string[]; // headers encontrados (normalizados)
  columnMap: Record<string, number>; // mapeamento coluna->indice
  rows: string[][]; // linhas de dados (após header)
  warnings: string[]; // avisos de interpretação
  issues: Array<{ type: string; message: string; severity: "high" | "medium" | "low" }>;
}

/**
 * Analisa uma planilha XLSX/CSV e detecta automaticamente:
 * - Cabeçalhos (em qualquer posição)
 * - Tipos de dados
 * - Pós-header structure
 * - Possíveis problemas
 */
export function analyzeSheet(
  workbook: any,
  options: {
    skipRows?: number; // linhas para pular antes do header
    maxScanRows?: number; // max rows para detectar header (padrão: 20)
    locale?: "pt-BR" | "en-US" | "auto"
  } = {}
): SheetAnalysis {
  const { skipRows = 0, maxScanRows = 20, locale = "auto" } = options;
  const warnings: string[] = [];
  const issues: Array<{ type: string; message: string; severity: "high" | "medium" | "low" }> = [];

  const sheet = workbook.Sheets?.[workbook.SheetNames?.[0]];
  if (!sheet) {
    return {
      name: "unknown",
      confidence: "low",
      detectedHeaders: [],
      columnMap: {},
      rows: [],
      warnings: ["Planilha sem abas detectadas"],
      issues: [{ type: "structure", message: "Nenhuma aba encontrada na planilha", severity: "high" }],
    };
  }

  // Converter para JSON raw (linhas/colunas)
  const rawData = XLSXUtils.sheet_to_json(sheet, { header: 1, defval: "", raw: false }) as string[][];

  if (rawData.length === 0) {
    return {
      name: "unknown",
      confidence: "low",
      detectedHeaders: [],
      columnMap: {},
      rows: [],
      warnings: ["Planilha vazia"],
      issues: [{ type: "data", message: "Planilha não contém linhas", severity: "high" }],
    };
  }

  // Determinar nome da aba
  const sheetName = workbook.SheetNames?.[0] || "Planilha1";

  // Detectar o header escaneando as primeiras linhas
  let headerRowIndex = -1;
  let detectedHeaders: string[] = [];
  let columnMap: Record<string, number> = {};

  // Estratégia 1: Header na linha skipRows (se especificado e existir)
  if (skipRows >= 0 && skipRows < rawData.length) {
    const candidate = rawData[skipRows].map((c: string) => String(c || "").trim());
    if (candidate.some(c => c)) {
      headerRowIndex = skipRows;
      detectedHeaders = candidate;
      // Build column map based on detected headers
      detectedHeaders.forEach((h, i) => {
        columnMap[normalizeHeaderForMap(h)] = i;
      });
      warnings.push(`Header detectado na linha ${skipRows + 1} (especificado)`);
    }
  }

  // Estratégia 2: Scanner automático nas primeiras linhas
  if (headerRowIndex < 0) {
    for (let i = Math.max(0, skipRows); i < Math.min(maxScanRows, rawData.length); i++) {
      const row = rawData[i].map((c: string) => String(c || "").trim());
      const nonEmptyCount = row.filter(c => c.length > 0).length;
      const ratio = nonEmptyCount / row.length;

      // Header tem pelo menos 30% de células não-vazias E contém campos esperados
      if (ratio >= 0.3 && i > 0) {
        const hasExpected = row.some(h =>
          /data|nota|cliente|sku|valor|quantidade|status|fornecedor|produto/i.test(h)
        );

        if (hasExpected && nonEmptyCount >= 3) {
          headerRowIndex = i;
          detectedHeaders = row;
          // Build column map
          detectedHeaders.forEach((h, idx) => {
            columnMap[normalizeHeaderForMap(h)] = idx;
          });
          warnings.push(`Header detectado automaticamente na linha ${i + 1} (${nonEmptyCount} colunas preenchidas de ${row.length})`);
          break;
        }
      }
    }
  }

  // Fallback: se nada detectado, usar primeira linha
  if (headerRowIndex < 0) {
    headerRowIndex = 0;
    detectedHeaders = rawData[0].map((c: string) => String(c || "").trim());
    detectedHeaders.forEach((h, idx) => {
      columnMap[normalizeHeaderForMap(h)] = idx;
    });
    warnings.push("Nenhum header detectado automaticamente - usando primeira linha como header");
    issues.push({ type: "detection", message: "Não foi possível identificar o header automaticamente. Revise o mapeamento manual.", severity: "medium" });
  }

  // Extrair dados (linhas após o header)
  const dataRows = rawData.slice(headerRowIndex + 1).filter((row: string[]) =>
    row.some((cell: string) => cell.trim().length > 0)
  );

  // Normalizar headers
  const normalizedHeaders = detectedHeaders.map(h => normalizeHeader(h));

  // Análise de confiança
  const confidence = calculateConfidence(detectedHeaders, dataRows, locale);

  // Detectar problemas específicos
  detectIssues(dataRows, detectedHeaders, locale, issues, warnings);

  return {
    name: sheetName,
    confidence,
    detectedHeaders: normalizedHeaders,
    columnMap,
    rows: dataRows,
    warnings,
    issues,
  };
}

/**
 * Calcula nível de confiança baseado em heurísticas
 */
function calculateConfidence(
  headers: string[],
  rows: string[][],
  locale: "pt-BR" | "en-US" | "auto"
): "high" | "medium" | "low" {
  if (headers.length === 0) return "low";

  let score = 0;
  const total = headers.length;

  // Bônus por ter campos esperados
  const expectedFields = ["data", "nota", "cliente", "sku", "valor", "quantidade", "fornecedor", "produto", "status"];
  headers.forEach(h => {
    if (expectedFields.some(f => h.includes(f))) score += 2;
  });

  // Bônus por número razoável de colunas (3-20 é bom)
  if (total >= 3 && total <= 20) score += 3;

  // Penalty por muitas colunas (>20) sugere mistura
  if (total > 20) score -= 2;

  // Penalty por poucas colunas (<3) sugere possível problema
  if (total < 3) score -= 3;

  // Verificar se dados têm conteúdo
  const hasData = rows.length > 0 && rows.some(r => r.some(c => c.trim().length > 0));
  if (hasData) score += 2;

  // Ajuste por locale
  if (locale === "pt-BR" || locale === "auto") {
    const hasBrDate = headers.some(h => /data|date|dt/i.test(h));
    const hasBrNumber = headers.some(h => /valor|preço|custo|preço/i.test(h));
    if (hasBrDate) score += 1;
    if (hasBrNumber) score += 1;
  }

  if (score >= 10) return "high";
  if (score >= 5) return "medium";
  return "low";
}

/**
 * Detecta issues/alertas nos dados
 */
function detectIssues(
  rows: string[][],
  headers: string[],
  locale: "pt-BR" | "en-US" | "auto",
  issues: Array<{ type: string; message: string; severity: "high" | "medium" | "low" }>,
  warnings: string[]
) {
  // Verificar linhas completamente vazias
  const emptyRows = rows.filter(r => r.every(c => c.trim() === "")).length;
  if (emptyRows > 0) {
    warnings.push(`${emptyRows} linhas completamente vazias detectadas`);
  }

  // Verificar colunas onde todo conteúdo é numérico inválido
  for (let i = 0; i < Math.min(headers.length, 20); i++) {
    const nonNumeric = rows.filter(r => {
      const val = r[i] || "";
      return !/^\d+([.,]\d+)?$/.test(String(val).replace(/[^\d.,]/g, ""));
    }).length;
    if (nonNumeric > rows.length * 0.8) {
      warnings.push(`Coluna ${i + 1} tem > 80% de valores não-numéricos`);
    }
  }

  // Detectar possíveis datas em formato americano vs brasileiro
  if (locale === "auto" || locale === "pt-BR") {
    let brDates = 0, usDates = 0;
    for (const row of rows.slice(0, Math.min(20, rows.length))) {
      for (const cell of row) {
        const s = String(cell).trim();
        if (!s) continue;
        const brMatch = s.match(/^(\d{1,2})[\/\-](\d{1,2})[\/\-](\d{2,4})$/);
        const usMatch = s.match(/^(\d{1,2})[\/\-](\d{1,2})[\/\-](\d{2,4})$/);
        if (brMatch) brDates++;
        if (usMatch) usDates++;
      }
    }
    if (brDates > usDates * 1.5) {
      warnings.push("Formato de data predominantemente brasileiro (DD/MM/AAAA) detectado");
    } else if (usDates > brDates * 1.5) {
      warnings.push("Formato de data predominantemente americano (MM/DD/AAAA) detectado");
    }
  }

  // Detectar possíveis SKUs (padrões comuns)
  const skuPatternCount = rows.filter(r => {
    const cell = (r[0] || "").trim();
    return /^[A-Z0-9]{3,20}$/.test(cell) || /^SKU[-_]?\d+$/i.test(cell);
  }).length;
  if (skuPatternCount > 0) {
    warnings.push(`${skuPatternCount} linhas com possíveis identificadores de produto (SKU) detectados na primeira coluna`);
  }
}

/**
 * Normaliza header para mapeamento - remove acentos, lowercase, underscore
 */
function normalizeHeaderForMap(header: string): string {
  return String(header)
    .trim()
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-z0-9_]/g, "_")
    .replace(/_+/g, "_")
    .replace(/^_|_$/g, "");
}

/**
 * Função principal: processa arquivo e retorna dados estruturados
 * Esta função reutiliza a lógica existente mas adiciona inteligência
 */
export interface ProcessedImportResult {
  success: boolean;
  sheetAnalyses: SheetAnalysis[];
  rows: any[]; // rows já mapeados/normalizados
  warnings: string[];
  confidenceAverage: "high" | "medium" | "low";
  recommendedAction: "import" | "review" | "reject";
  requiresHumanValidation: boolean;
}

/**
 * Processa um arquivo (XLSX ou CSV) com inteligência
 */
export interface IntelligentImportOptions {
  type: "purchase" | "sale" | "general";
  targetTable?: "sales_orders" | "purchases" | "custom";
  onProgress?: (pct: number) => void;
  skipRows?: number; // linhas para pular antes de localizar o header
  forceLocale?: "pt-BR" | "en-US"; // forçar locale de data/currency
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

/** Detecta formato de data em uma string */
export function detectDateFormat(dateStr: string): { format: "dd/MM/yyyy" | "MM/dd/yyyy" | "yyyy-MM-dd" | "unknown"; locale: "pt-BR" | "en-US" } {
  const s = String(dateStr).trim();
  if (!s) return { format: "unknown", locale: "pt-BR" };

  // ISO
  if (/^\d{4}-\d{2}-\d{2}$/.test(s)) return { format: "yyyy-MM-dd", locale: "en-US" };

  // Brasileiro: DD/MM/AAAA ou DD/MM/YYYY
  const brMatch = s.match(/^(\d{1,2})[\/\-](\d{1,2})[\/\-](\d{2,4})$/);
  if (brMatch) {
    const [, d, m, y] = brMatch;
    // Se mês > 12, então deve ser dia (DD/MM/YYYY)
    if (Number(m) > 12) return { format: "dd/MM/yyyy", locale: "pt-BR" };
    // Se dia > 12, então deve ser mês (MM/DD/YYYY) mas com dia grande...
    // Regra heurística: se ambos <= 12, verificar contexto
    if (Number(d) <= 12 && Number(m) <= 12) {
      return { format: "dd/MM/yyyy ou MM/dd/yyyy", locale: "auto" };
    }
    return { format: brMatch[3].length === 4 ? "dd/MM/yyyy" : "dd/MM/yy", locale: "pt-BR" };
  }

  // Americano: MM/DD/AAAA
  const usMatch = s.match(/^(\d{1,2})[\/\-](\d{1,2})[\/\-](\d{2,4})$/);
  if (usMatch) {
    const [, m, d, y] = usMatch;
    if (Number(m) > 12) return { format: "dd/MM/yyyy", locale: "pt-BR" }; // Dia > 12, então é brasileiro
    if (Number(d) > 12) return { format: "MM/dd/yyyy", locale: "en-US" }; // Dia > 12, então é americano
    // Ambíguo - ambos <= 12
    return { format: "MM/dd/yyyy ou DD/MM/yyyy", locale: "auto" };
  }

  return { format: "unknown", locale: "pt-BR" };
}

/** Converte valor de string para número, tratando separadores decimais */
export function parseValueSmart(
  value: string | number | null | undefined,
  locale: "pt-BR" | "en-US" = "pt-BR"
): number | null {
  if (value === null || value === undefined || value === "") return null;
  if (typeof value === "number") return Number.isFinite(value) ? value : null;

  let s = String(value).trim();
  if (!s) return null;

  // Remover moeda, percentual, espaços
  s = s.replace(/[R$€£¥]/g).replace(/[%]/g).replace(/\s/g, "");

  if (locale === "pt-BR") {
    // Formato brasileiro: 1.234,56 -> 1234.56
    // Remover pontos de milhar, substituir vírgula por ponto
    s = s.replace(/\./g, "").replace(",", ".");
  } else {
    // Formato americano/euros: 1,234.56 -> 1234.56
    // Remover vírgulas de milhar, ponto é decimal
    s = s.replace(/,/g, "").replace(".", ",");
    // Se após remover vírgulas sobrou dois pontos, inverter
    if (s.split(",").length > 2) {
      s = s.replace(/\./g, "").replace(",", ".");
    }
  }

  const n = Number(s);
  return Number.isFinite(n) ? n : null;
}

/** Extrai SKU de célula - reconhece múltiplos formatos */
export function extractSku(cellValue: string): string | null {
  if (!cellValue) return null;

  const s = String(cellValue).trim().toUpperCase();

  // Padrões comuns de SKU
  const patterns = [
    /^[A-Z0-9]{3,20}$/, // Apenas letras e números
    /^SKU[-_]?\d+$/i, // SKU-123 ou SKU_123
    /^\d{6,15}$/, // Apenas números 6-15 dígitos
    /^[A-Z]{2,5}-\d{3,8}$/, // XX-123 ou XX-12345
    /^[A-Z]{2,10}-\d{2,8}-[A-Z0-9]{0,4}$/, // XX-123-AB12
  ];

  for (const pattern of patterns) {
    if (pattern.test(s)) return s;
  }

  // Se célula já parece um SKU (apenas letras/num sem espaços)
  if (/^[A-Z0-9\s\-]{3,30}$/.test(s) && !s.includes(" ") && s.length >= 3) {
    return s;
  }

  return null;
}

// Export types for use in components
export type { SheetAnalysis, ProcessedImportResult };
export type { IntelligentImportOptions, IntelligentImportDetails };