/**
 * Parse a Google Sheets shared URL into a CSV export URL.
 */
export function sheetUrlToCsv(sheetUrl: string, gid = "0"): string | null {
  const match = sheetUrl.match(/\/spreadsheets\/d\/([a-zA-Z0-9_-]+)/);
  if (!match) return null;
  const id = match[1];
  return `https://docs.google.com/spreadsheets/d/${id}/gviz/tq?tqx=out:csv&gid=${gid}`;
}

function sheetUrlToExportCsv(sheetUrl: string, gid = "0"): string | null {
  const match = sheetUrl.match(/\/spreadsheets\/d\/([a-zA-Z0-9_-]+)/);
  if (!match) return null;
  return `https://docs.google.com/spreadsheets/d/${match[1]}/export?format=csv&gid=${gid}`;
}

function csvUrlToXlsx(csvUrl: string): string | null {
  const match = csvUrl.match(/\/spreadsheets\/d\/([a-zA-Z0-9_-]+)/);
  if (!match) return null;
  return `https://docs.google.com/spreadsheets/d/${match[1]}/export?format=xlsx`;
}

export interface SalesRow {
  data: string;
  nota: string;
  cliente: string;
  valorItens: number;
  representante: string;
  empresa: string;
  formaPagto?: string;
  ncm?: string;
  // Extended fields
  status?: string;
  sku?: string;
  descricao?: string;
  quantidade?: number;
  valorUnitario?: number;
  valorFrete?: number;
  valorSemFrete?: number;
  icmsUfDestino?: number;
  canal?: string;
  cidade?: string;
  estado?: string;
  tipoCliente?: string;
  observacoes?: string;
  categoria?: string;
  matrizFilial?: string;
  tipoFrete?: string; // FOB or CIF
  transportadora?: string;
  requisicaoParceiro?: string; // Magento order number
  nomeCliente?: string; // Razão social / nome do cliente (coluna "Nome")
}

export function normalizeSheetIdentifier(value: string | number | null | undefined): string {
  if (value === null || value === undefined) return "";
  const cleaned = String(value).trim().replace(/^"|"$/g, "").replace(/\s+/g, " ");
  if (!cleaned) return "";
  if (/^\d+(?:[.,]0+)?$/.test(cleaned)) return cleaned.replace(/[.,]0+$/, "");
  return cleaned;
}

function mergeText<T extends Record<string, any>>(base: T, next: T, key: keyof T) {
  const value = next[key];
  return value !== undefined && value !== null && String(value).trim() !== "" ? value : base[key];
}

export function dedupeSalesOrderUpserts<T extends { numero_pedido: string; sku?: string | null; valor_frete?: number | null; valor_total?: number | null; valor_sem_frete?: number | null }>(rows: T[]): T[] {
  // Um pedido pode conter vários SKUs. A chave precisa identificar a linha do
  // pedido, não apenas o número da encomenda, para nunca fundir produtos distintos.
  const byOrderLine = new Map<string, T>();

  for (const row of rows) {
    const numeroPedido = normalizeSheetIdentifier(row.numero_pedido);
    const sku = normalizeSheetIdentifier(row.sku);
    // Sem número de pedido não há como identificar a linha. Já a falta de SKU é normal em planilhas
    // por nota fiscal (uma linha por pedido): essas linhas entram com SKU vazio e são tratadas por pedido.
    if (!numeroPedido) continue;

    const normalizedRow = { ...row, numero_pedido: numeroPedido, sku };
    // Número de nota repetido em empresas diferentes (HF x M Horus) ou com status diferentes
    // (Faturada x Cancelada) são linhas distintas: fundi-las misturava vendedor, status e empresa.
    const empresa = normalizeSheetIdentifier((row as any).empresa).toLowerCase();
    const status = normalizeSheetIdentifier((row as any).status).toLowerCase();
    const key = `${numeroPedido}| ${sku}| ${empresa}| ${status}`.toLowerCase();
    const existing = byOrderLine.get(key);
    if (!existing) {
      byOrderLine.set(key, normalizedRow);
      continue;
    }

    const merged = { ...existing } as T;
    Object.keys(normalizedRow).forEach((field) => {
      (merged as any)[field] = mergeText(existing as any, normalizedRow as any, field);
    });
    // Valores da mesma linha são consolidados sem misturar SKUs diferentes.
    merged.valor_frete = Math.max(Number(existing.valor_frete || 0), Number(normalizedRow.valor_frete || 0)) as any;
    merged.valor_total = (Number(existing.valor_total || 0) + Number(normalizedRow.valor_total || 0)) as any;
    merged.valor_sem_frete = (Number(existing.valor_sem_frete || 0) + Number(normalizedRow.valor_sem_frete || 0)) as any;
    byOrderLine.set(key, merged);
  }

  return [...byOrderLine.values()];
}

/**
 * A tabela sales_orders tem índice único em numero_pedido. Se a planilha traz o mesmo número em linhas
 * distintas (empresas/status/SKUs diferentes), o upsert sobrescrevia uma pela outra e o valor sumia.
 * Mantém o número original na primeira ocorrência e dá sufixo estável nas demais (ex.: 1234-M HORUS).
 */
export function ensureUniqueOrderIds<T extends { numero_pedido: string; empresa?: string | null; status?: string | null; sku?: string | null }>(rows: T[]): T[] {
  const seen = new Map<string, number>();
  return rows.map((row) => {
    const base = String(row.numero_pedido);
    const baseKey = base.toLowerCase();
    const n = seen.get(baseKey) ?? 0;
    seen.set(baseKey, n + 1);
    if (n === 0) return row;
    const tag = [row.empresa, row.sku, row.status].map((v) => String(v ?? "").trim()).find(Boolean) || String(n + 1);
    let candidate = `${base}-${tag}`;
    while (seen.has(candidate.toLowerCase())) candidate = `${candidate}~`;
    seen.set(candidate.toLowerCase(), 1);
    return { ...row, numero_pedido: candidate };
  });
}

/**
 * Load saved column mapping overrides from system_settings.
 */
export async function loadColumnMapping(): Promise<Record<string, number>> {
  try {
    const mod = await import("@/integrations/supabase/client");
    const { data } = await mod.supabase
      .from("system_settings")
      .select("value")
      .eq("key", "column_mapping")
      .single();
    if (data?.value) {
      const mapping = JSON.parse(data.value) as Record<string, string>;
      const result: Record<string, number> = {};
      const COLUMNS = "ABCDEFGHIJKLMNOPQRSTUVWXYZ".split("").concat(
        "ABCDEFGHIJKLMNOPQRSTUVWXYZ".split("").map(c => "A" + c)
      );
      Object.entries(mapping).forEach(([field, col]) => {
        if (col) {
          const idx = COLUMNS.indexOf(col.toUpperCase());
          if (idx >= 0) result[field] = idx;
        }
      });
      return result;
    }
  } catch { /* ignore */ }
  return {};
}

/**
 * Fetch CSV from a Google Sheets shared URL and parse it into SalesRow[].
 */
export async function fetchSheetData(csvUrl: string): Promise<SalesRow[]> {
  const overrides = await loadColumnMapping();
  const res = await fetch(csvUrl);
  if (!res.ok) throw new Error(`Failed to fetch sheet: ${res.status}`);
  const text = await res.text();

  // Check if response is HTML (login page = sheet not shared publicly)
  if (text.trim().startsWith("<!DOCTYPE") || text.trim().startsWith("<html")) {
    console.error("[GoogleSheets] Received HTML instead of CSV — sheet is not publicly shared");
    throw new Error("A planilha não está acessível. Verifique se está compartilhada como 'Qualquer pessoa com o link pode visualizar'.");
  }

  if (text.trim()) {
    return parseCsv(text, overrides);
  }

  // gviz endpoint returned empty — try export?format=csv fallback
  const exportCsvUrl = csvUrl.replace(/\/gviz\/tq\?tqx=out:csv/, "/export?format=csv");
  if (exportCsvUrl !== csvUrl) {
    console.warn("[GoogleSheets] CSV gviz export returned empty, trying export?format=csv fallback");
    try {
      const res2 = await fetch(exportCsvUrl);
      if (res2.ok) {
        const text2 = await res2.text();
        if (text2.trim() && !text2.trim().startsWith("<!DOCTYPE") && !text2.trim().startsWith("<html")) {
          return parseCsv(text2, overrides);
        }
      }
    } catch (e) {
      console.warn("[GoogleSheets] export?format=csv fallback failed:", e);
    }
  }

  const xlsxUrl = csvUrlToXlsx(csvUrl);
  if (!xlsxUrl) {
    console.error("[GoogleSheets] Todos os métodos de exportação falharam. A planilha pode não estar compartilhada publicamente.");
    throw new Error("Não foi possível ler os dados da planilha. Verifique se está compartilhada como 'Qualquer pessoa com o link pode visualizar'.");
  }

  console.warn("[GoogleSheets] CSV exports returned empty, trying XLSX fallback");
  const rows = await fetchSheetDataFromXlsx(xlsxUrl, overrides);
  
  if (rows.length === 0) {
    console.error("[GoogleSheets] XLSX fallback also returned empty. Sheet likely not publicly accessible.");
    throw new Error("Planilha sem dados acessíveis. Verifique o compartilhamento: 'Qualquer pessoa com o link pode visualizar'.");
  }
  
  return rows;
}

async function fetchSheetDataFromXlsx(
  xlsxUrl: string,
  overrides: Record<string, number>
): Promise<SalesRow[]> {
  const [{ read, utils }, res] = await Promise.all([
    import("xlsx"),
    fetch(xlsxUrl),
  ]);

  if (!res.ok) {
    throw new Error(`Failed to fetch sheet fallback: ${res.status}`);
  }

  const buffer = await res.arrayBuffer();
  const workbook = read(new Uint8Array(buffer), { type: "array" });
  const worksheetName = workbook.SheetNames[0];
  if (!worksheetName) return [];

  const worksheet = workbook.Sheets[worksheetName];
  const rows = utils.sheet_to_json(worksheet, {
    header: 1,
    raw: false,
    defval: "",
  }) as Array<Array<string | number | boolean | null>>;

  return parseCsv(rowsToCsv(rows), overrides);
}

function parseCsv(csv: string, overrides: Record<string, number> = {}): SalesRow[] {
  const lines = csv.split("\n").filter(Boolean);
  if (lines.length < 2) return [];

  // Find header row by scanning first 10 rows
  let headerIndex = 0;
  let headers: string[] = [];
  const expectedFields = ["data", "nota", "client", "valor", "representante", "vendedor", "empresa", "status", "pedido"];

  for (let i = 0; i < Math.min(10, lines.length); i++) {
    const cells = splitCsvLine(lines[i]).map((h) => normalizeHeader(h));
    const matchCount = expectedFields.filter((f) => cells.some((c) => c.includes(f))).length;
    if (matchCount >= 3) {
      headerIndex = i;
      headers = cells;
      break;
    }
    if (i === 0) headers = cells;
  }

  if (headers.length === 0) return [];

  // Build dynamic column map
  const colMap: Record<string, number> = {};
  headers.forEach((h, i) => {
    if (h.includes("data") || h.includes("date")) colMap["data"] ??= i;
    if (h.includes("nota") || h.includes("invoice") || h.includes("nf") || h.includes("pedido") || h.includes("numero")) colMap["nota"] ??= i;
    if (h.includes("client") || h.includes("cliente")) colMap["cliente"] ??= i;

    // valor_sem_frete: "valor s/frete", "valor sem frete", "valoe s/fret", etc.
    if (h.includes("valor") && (h.includes("sem") || h.includes("sfret") || h.includes("s_fret") || h.includes("sfrete") || h.includes("semfrete") || h.includes("sem_frete"))) colMap["valorSemFrete"] ??= i;
    if (h.match(/^valo.*sfret/)) colMap["valorSemFrete"] ??= i;

    // tipo_frete: column header "Frete" containing FOB/CIF (not valor, not vl)
    if ((h === "frete" || h.startsWith("frete") || h === "tipofrete" || h === "tipo_frete" || h === "tipdefrete" || h === "modalidadefrete" || h === "tipodefrete") && !h.includes("valor") && !h.includes("vl") && !h.includes("sem")) colMap["tipoFrete"] ??= i;

    // valor_frete (only pure frete value, not "sem frete", not tipo frete)
    // Match: "valor frete", "valorfrete", "valor fre", "valorfre", "vl frete", "vlfrete", etc.
    if ((h.includes("fret") || h.includes("frete")) && !h.includes("sem") && !h.includes("s_") && !h.includes("sfret") && !h.includes("tipo")) {
      if (h.includes("valor") || h.includes("vl") || h.match(/^(val|vl)/)) colMap["valorFrete"] ??= i;
    }
    // Additional exact matches
    if ((h === "vlfrete" || h === "vl_frete" || h === "vlrfrete" || h === "valor_frete" || h === "valorfrete" || h === "valorfre" || h.match(/^valor.*fret/)) && !h.includes("sem")) colMap["valorFrete"] ??= i;

    // valor_unitario
    if ((h.includes("valor") && (h.includes("unit") || h.includes("vl_unit"))) || h === "valorunitario" || h === "vl_unit" || h === "vlunit") colMap["valorUnitario"] ??= i;

    // valor_total
    if ((h.includes("valor") && (h.includes("total") || h.includes("vl_total"))) || h === "valortotal" || h === "vl_total" || h === "vltotal" || h === "total") colMap["valorItens"] ??= i;

    // Generic "valor" as fallback for valorItens (exclude sem/frete/unit/icms)
    if ((h.includes("valor") || h.includes("value")) && !h.includes("unit") && !h.includes("frete") && !h.includes("sem") && !h.includes("icms") && !h.includes("sfret")) colMap["valorItens"] ??= i;

    if (h.includes("representante") || h.includes("vendedor") || h.includes("vendedora")) colMap["representante"] ??= i;
    // "seller" only for canal, not representante
    if (h.includes("empresa") || h.includes("company")) colMap["empresa"] ??= i;
    if (h.includes("pagamento") || h.includes("pagto") || h.includes("payment")) colMap["formaPagto"] ??= i;
    if (h.includes("ncm")) colMap["ncm"] ??= i;
    if (h.includes("status")) colMap["status"] ??= i;
    if (h.includes("sku") || h.includes("cditem") || h.includes("codigo") || h.includes("code")) colMap["sku"] ??= i;
    if (h.includes("descricao") || h.includes("descri") || h.includes("produto") || h.includes("product") || h.includes("deitem")) colMap["descricao"] ??= i;
    if (h.includes("qtd") || h.includes("quantidade") || h.includes("quantity")) colMap["quantidade"] ??= i;
    if (h.includes("canal") || h.includes("channel")) colMap["canal"] ??= i;
    if (h.includes("cidade") || h.includes("city")) colMap["cidade"] ??= i;
    if (h.includes("estado") || h.includes("state") || h.includes("sigla")) colMap["estado"] ??= i;
    // UF: only match standalone "uf" to avoid matching "manufatura" etc.
    if (h === "uf" || h.startsWith("uf_") || h.endsWith("_uf")) colMap["estado"] ??= i;
    // tipoCliente: must specifically match PJ/PF related headers, NOT "tipo de pagamento"
    if ((h.includes("tipo") && (h.includes("client") || h.includes("pessoa"))) || h.includes("pjpf") || h.includes("pj_pf") || h === "pj" || h === "pf" || h === "tipocliente" || h === "tipo_cliente" || h === "tipo") colMap["tipoCliente"] ??= i;
    if (h.includes("icms") && (h.includes("uf") || h.includes("dest"))) colMap["icmsUfDestino"] ??= i;
    if (h.includes("obs") || h.includes("observa")) colMap["observacoes"] ??= i;
    // seller/seller agrupado for canal
    if (h.includes("seller") && !h.includes("representante") && !h.includes("vendedor")) colMap["canal"] ??= i;
    // Categoria (column N) - origin of invoice
    if (h.includes("categoria") || h.includes("category")) colMap["categoria"] ??= i;
    // Matriz/Filial (column M)
    if (h === "m" || h === "mf" || h.includes("matriz") || h.includes("filial") || h === "matrizfilial" || h === "matriz_filial") colMap["matrizFilial"] ??= i;
    // Transportadora
    if (h.includes("transportadora") || h.includes("carrier") || h.includes("transp")) colMap["transportadora"] ??= i;
    // Requisição Parceiro (Magento order)
    if (h.includes("requisicao") || h.includes("parceiro") || h.includes("magento") || h.includes("req_parceiro") || h.includes("requisicaoparceiro")) colMap["requisicaoParceiro"] ??= i;
    // Nome do cliente (razão social) — coluna separada do código do cliente
    if (h === "nome" || h === "nomecliente" || h === "nome_cliente" || h === "razaosocial" || h === "razao_social" || h === "razao social" || h.includes("razaosocial") || (h.startsWith("nome") && !h.includes("fantasia") && !h.includes("vendedor") && !h.includes("representante"))) colMap["nomeCliente"] ??= i;
  });

  // POSITIONAL FALLBACKS based on user's known spreadsheet layout:
  // Column E (4) = Status, G (6) = Tipo Pagto, H (7) = Forma Pagto
  // Column I (8) = Frete (FOB/CIF), Column L (11) = Valor Frete
  // Column M (12) = Matriz/Filial, N (13) = Categoria
  // Column V (21) = Transportadora, W (22) = Requisição Parceiro (Magento)
  // Column X (23) = Empresa, Y (24) = Valor S/Frete
  if (colMap["status"] === undefined && headers.length > 4) colMap["status"] = 4;
  if (colMap["formaPagto"] === undefined && headers.length > 7) colMap["formaPagto"] = 7;
  if (colMap["tipoFrete"] === undefined && headers.length > 8) colMap["tipoFrete"] = 8;
  if (colMap["valorFrete"] === undefined && headers.length > 11) colMap["valorFrete"] = 11;
  if (colMap["matrizFilial"] === undefined && headers.length > 12) colMap["matrizFilial"] = 12;
  if (colMap["categoria"] === undefined && headers.length > 13) colMap["categoria"] = 13;
  if (colMap["transportadora"] === undefined && headers.length > 21) colMap["transportadora"] = 21;
  if (colMap["requisicaoParceiro"] === undefined && headers.length > 22) colMap["requisicaoParceiro"] = 22;
  if (colMap["empresa"] === undefined && headers.length > 23) colMap["empresa"] = 23;
  if (colMap["valorSemFrete"] === undefined && headers.length > 24) colMap["valorSemFrete"] = 24;
  // Column Q (16) = Tipo Cliente (PJ/PF)
  if (colMap["tipoCliente"] === undefined && headers.length > 16) colMap["tipoCliente"] = 16;

  // Apply admin overrides (from system_settings column_mapping)
  Object.entries(overrides).forEach(([field, idx]) => {
    colMap[field] = idx;
  });

  // Debug: log headers with indices and column map
  console.log("[GoogleSheets] Headers:", headers.map((h, i) => `${i}:${h}`).join(", "));
  console.log("[GoogleSheets] Column map:", JSON.stringify(colMap));
  if (Object.keys(overrides).length > 0) console.log("[GoogleSheets] Admin overrides applied:", JSON.stringify(overrides));

  const rows: SalesRow[] = [];
  for (let i = headerIndex + 1; i < lines.length; i++) {
    const cols = splitCsvLine(lines[i]);
    const get = (key: string) => (colMap[key] !== undefined ? (cols[colMap[key]] || "").trim() : "");
    const getNum = (key: string) => parseNumericValue(get(key)) ?? 0;

    const valorItens = getNum("valorItens");
    const valorSemFrete = getNum("valorSemFrete");
    const valorUnitario = getNum("valorUnitario");

    // Debug first 3 data rows
    if (i <= headerIndex + 3) {
      const valorFreteRaw = cols[colMap["valorFrete"] ?? -1];
      const tipoFreteRaw = cols[colMap["tipoFrete"] ?? -1];
      console.log(`[GoogleSheets] Row ${i}: valorFrete col[${colMap["valorFrete"]}]="${valorFreteRaw}" => ${getNum("valorFrete")}, tipoFrete col[${colMap["tipoFrete"]}]="${tipoFreteRaw}", valorSemFrete=${valorSemFrete}, valorItens=${valorItens}, status="${get("status")}"`);
    }

    // Skip blank rows — must have at least nota/pedido and some value
    const nota = normalizeSheetIdentifier(get("nota"));
    const cliente = normalizeSheetIdentifier(get("cliente"));
    const data = get("data");
    if (!nota && !cliente && !data && valorItens === 0 && valorSemFrete === 0) {
      continue;
    }

    rows.push({
      data,
      nota,
      cliente,
      valorItens: valorItens,
      representante: get("representante"),
      empresa: get("empresa"),
      formaPagto: get("formaPagto") || undefined,
      ncm: get("ncm") || undefined,
      status: get("status") || undefined,
      sku: get("sku") || undefined,
      descricao: get("descricao") || undefined,
      quantidade: getNum("quantidade") || 1,
      valorUnitario: valorUnitario || valorItens,
      valorFrete: getNum("valorFrete"),
      // Igual ao Power BI: se a coluna "Valor S/Frete" existe, o valor é exatamente o dela (célula vazia = 0).
      // Só usa o valor dos itens quando a planilha não tem essa coluna.
      valorSemFrete: colMap["valorSemFrete"] !== undefined ? valorSemFrete : valorItens,
      icmsUfDestino: getNum("icmsUfDestino"),
      canal: get("canal") || undefined,
      cidade: get("cidade") || undefined,
      estado: get("estado") || undefined,
      tipoCliente: get("tipoCliente") || undefined,
      observacoes: get("observacoes") || undefined,
      categoria: get("categoria") || undefined,
      matrizFilial: get("matrizFilial") || undefined,
      tipoFrete: get("tipoFrete")?.toUpperCase() || undefined,
      transportadora: get("transportadora") || undefined,
      requisicaoParceiro: normalizeSheetIdentifier(get("requisicaoParceiro")) || undefined,
      nomeCliente: get("nomeCliente") || undefined,
    });
  }

  // Debug: totals summary
  const totalSemFrete = rows.reduce((s, r) => s + (r.valorSemFrete || 0), 0);
  const totalItens = rows.reduce((s, r) => s + (r.valorItens || 0), 0);
  const statusCounts = rows.reduce((acc, r) => { acc[r.status || "undefined"] = (acc[r.status || "undefined"] || 0) + 1; return acc; }, {} as Record<string, number>);
  console.log(`[GoogleSheets] Parsed ${rows.length} rows. Total valorSemFrete=${totalSemFrete.toFixed(2)}, Total valorItens=${totalItens.toFixed(2)}`);
  console.log(`[GoogleSheets] Status distribution:`, JSON.stringify(statusCounts));
  const freteCounts = rows.reduce((acc, r) => { acc[r.tipoFrete || "empty"] = (acc[r.tipoFrete || "empty"] || 0) + 1; return acc; }, {} as Record<string, number>);
  console.log(`[GoogleSheets] TipoFrete distribution:`, JSON.stringify(freteCounts));

  return rows;
}

function normalizeHeader(header: string): string {
  return header
    .trim()
    .toLowerCase()
    .replace(/^"|"$/g, "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-z0-9_]/g, "");
}

function parseNumericValue(value: string | number | null): number | null {
  if (value === null || value === undefined || value === "") return null;
  if (typeof value === "number") return value;

  let cleaned = value.toString().replace(/\s/g, "").replace(/[R$€\u20AC£¥¤]/g, "").replace(/^"|"$/g, "");
  if (!cleaned) return null;

  const lastDot = cleaned.lastIndexOf(".");
  const lastComma = cleaned.lastIndexOf(",");

  if (lastDot === -1 && lastComma === -1) {
    return parseFloat(cleaned) || null;
  }

  // "1.500" / "12.345.678" (milhar BR sem casas decimais) não pode virar 1,5 — era subcontagem silenciosa.
  if (lastComma === -1 && /^-?[1-9]\d{0,2}(\.\d{3})+$/.test(cleaned)) {
    return parseFloat(cleaned.replace(/\./g, "")) || null;
  }

  if (lastDot > lastComma) {
    cleaned = cleaned.replace(/,/g, "");
  } else if (lastComma > lastDot) {
    cleaned = cleaned.replace(/\./g, "").replace(",", ".");
  }

  const num = parseFloat(cleaned);
  return isNaN(num) ? null : num;
}

function splitCsvLine(line: string): string[] {
  const result: string[] = [];
  let current = "";
  let inQuotes = false;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (ch === '"') {
      if (inQuotes && i + 1 < line.length && line[i + 1] === '"') {
        current += '"';
        i++;
      } else {
        inQuotes = !inQuotes;
      }
    } else if (ch === "," && !inQuotes) {
      result.push(current);
      current = "";
    } else {
      current += ch;
    }
  }
  result.push(current);
  return result;
}

export function rowsToCsv(rows: Array<Array<string | number | boolean | null>>): string {
  return rows
    .map((row) =>
      row
        .map((cell) => {
          const value = cell === null || cell === undefined ? "" : String(cell);
          const escaped = value.replace(/"/g, '""');
          return /[",\n]/.test(escaped) ? `"${escaped}"` : escaped;
        })
        .join(",")
    )
    .join("\n");
}

export type AmbiguousDateFormat = "DMY" | "MDY";
export const FLEX_DATE_RE = /^(\d{1,2})[/-](\d{1,2})[/-](\d{4})/;

export function detectAmbiguousDateFormat(rows: Array<{ data?: string }>): AmbiguousDateFormat {
  let dmyVotes = 0, mdyVotes = 0;
  for (const row of rows) {
    const match = row.data?.trim()?.match(FLEX_DATE_RE);
    if (!match) continue;
    const a = Number(match[1]), b = Number(match[2]);
    if (a > 12 && b <= 12) dmyVotes++;
    else if (b > 12 && a <= 12) mdyVotes++;
  }
  return dmyVotes >= mdyVotes ? "DMY" : "MDY";
}

export function parseSheetDate(val: string, fmt: AmbiguousDateFormat = "DMY"): string | null {
  if (!val) return null;
  const trimmed = val.trim();
  if (!trimmed) return null;

  if (/^\d{4}-\d{2}-\d{2}/.test(trimmed)) return trimmed.substring(0, 10);

  const match = trimmed.match(FLEX_DATE_RE);
  if (match) {
    const [, p1, p2, yyyy] = match;
    const a = Number(p1), b = Number(p2);
    let dd = p1, mm = p2;
    if (a > 12 && b <= 12) { dd = p1; mm = p2; }
    else if (b > 12 && a <= 12) { dd = p2; mm = p1; }
    else if (fmt === "MDY") { dd = p2; mm = p1; }
    return `${yyyy}-${mm.padStart(2, "0")}-${dd.padStart(2, "0")}`;
  }

  const d = new Date(trimmed);
  if (!isNaN(d.getTime())) return d.toISOString().substring(0, 10);

  return null;
}

