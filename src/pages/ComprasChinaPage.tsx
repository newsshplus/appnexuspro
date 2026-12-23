import { notifyDataChanged } from "@/lib/data-refresh";
import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode, type UIEvent, type PointerEvent } from "react";
import { read, SSF, utils as XLSXUtils, type WorkSheet } from "xlsx";
import {
  AlertCircle, ExternalLink, Package, RefreshCw, Search, Ship, Wallet,
  TrendingUp, TrendingDown, AlertTriangle, BarChart3, Boxes, Clock, ImageOff,
  BadgeDollarSign, CalendarDays, ArrowUpDown, CheckCircle2, XCircle, Factory, ShoppingCart, FileText
} from "lucide-react";
import { DashboardHeader } from "@/components/DashboardHeader";
import { AnimatedCard, AnimatedPage } from "@/components/AnimatedComponents";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { toast } from "sonner";
import { Badge } from "@/components/ui/badge";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Table, TableHeader, TableBody, TableRow, TableHead as TableHeaderCell, TableCell } from "@/components/ui/table";
import { useCachedData } from "@/hooks/useCachedData";
import { sheetUrlToCsv } from "@/lib/google-sheets";
import { supabase } from "@/integrations/supabase/client";
import { isCountableSale, saleValue } from "@/lib/salesRules";
import ChinaBuyPlan, { type ChinaProduct } from "@/components/ChinaBuyPlan";
import PreSale from "@/components/PreSale";
import StackedTables, { MobileSort } from "@/components/StackedTables";
import SupplierScore from "@/components/SupplierScore";
import LotDefects from "@/components/LotDefects";
import ChinaCodes from "@/components/ChinaCodes";
import ChinaShipments from "@/components/ChinaShipments";
import ChinaResult from "@/components/ChinaResult";
import { okRate } from "@/lib/intelligence/containerResult";
import { isOrderRow, readShipments, sameOrder } from "@/lib/china-shipments";
import { useSearchParams } from "react-router-dom";
import { arrivedOn, blockInfo, brDate, eansIn, fixHeader, ncmsIn, NOT_SUPPLIER, readAll, volumeIn, type CodeRow } from "../../supabase/functions/_shared/china-codes";
import { decimal, type Lot } from "@/lib/intelligence/lot5";
import { computeStockoutRisks, parseBrDate } from "@/lib/compras-china-stockout";

// Cache em memória (30 min) dos lotes de imagens do Magento: evita repetir chamadas ao trocar de tela.
let usdBrlCache: { at: number; rate: number } | null = null;
const magentoBatchCache = new Map<string, { at: number; result: any }>();

const SHEET_URL = "https://docs.google.com/spreadsheets/d/1_3-HqgglVEQw37jICmjvFT_XX6z9bccyjOgoML2SSg4";
const IGNORED_TABS = new Set(["Planner - Datas Comemorativas", "Clif"]);
const AUX_TABS = new Set(["DI", "FRETES", "Fabrica ou Representante", "HC POR ANO", "ListaSKU"]);

function SyncedCronogramaScroller({ children }: { children: ReactNode }) {
  const topRef = useRef<HTMLDivElement>(null);
  const tableRef = useRef<HTMLDivElement>(null);
  const [scrollWidth, setScrollWidth] = useState(1900);

  useEffect(() => {
    const element = tableRef.current;
    if (!element) return;
    const update = () => setScrollWidth(Math.max(element.scrollWidth, element.clientWidth));
    update();
    // ResizeObserver is not available in every test/browser environment.
    if (typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(update);
    observer.observe(element);
    if (element.firstElementChild) observer.observe(element.firstElementChild);
    return () => observer.disconnect();
  }, [children]);

  const syncTop = (event: UIEvent<HTMLDivElement>) => {
    if (tableRef.current) tableRef.current.scrollLeft = event.currentTarget.scrollLeft;
  };
  const syncTable = (event: UIEvent<HTMLDivElement>) => {
    if (topRef.current) topRef.current.scrollLeft = event.currentTarget.scrollLeft;
  };

  return (
    <div className="space-y-1">
      <div className="table-drag-bar sticky top-0 z-30 -mx-1 bg-background/95 px-1 pb-2 pt-1 backdrop-blur supports-[backdrop-filter]:bg-background/80">
        <div className="mb-1 flex items-center justify-between gap-2 text-[13px] text-muted-foreground">
          <span className="font-medium">Navegação horizontal da tabela</span>
          <span>Arraste aqui para ver as colunas seguintes</span>
        </div>
        <div ref={topRef} onScroll={syncTop} className="h-5 overflow-x-auto overflow-y-hidden rounded-md border bg-muted/40">
          <div style={{ width: scrollWidth, height: 1 }} />
        </div>
      </div>
      <div ref={tableRef} onScroll={syncTable} className="max-h-[68vh] overflow-auto rounded-lg border">
        {children}
      </div>
    </div>
  );
}

type AnyRow = Record<string, any>;

type SortState = { key: string; dir: "asc" | "desc" } | null;
const nextSort = (prev: SortState, key: string): SortState =>
  prev?.key === key ? (prev.dir === "desc" ? { key, dir: "asc" } : null) : { key, dir: "desc" };
function sortRows<T>(rows: T[], sort: SortState, acc: Record<string, (row: T) => number | string | null | undefined>): T[] {
  const fn = sort ? acc[sort.key] : undefined;
  if (!sort || !fn) return rows;
  const dir = sort.dir === "asc" ? 1 : -1;
  return [...rows].sort((a, b) => {
    const x = fn(a) ?? null, y = fn(b) ?? null;
    if (x === null && y === null) return 0;
    if (x === null) return 1;
    if (y === null) return -1;
    return (typeof x === "string" || typeof y === "string" ? String(x).localeCompare(String(y), "pt", { numeric: true }) : (x as number) - (y as number)) * dir;
  });
}
function SortLabel({ label, k, sort, onSort }: { label: string; k: string; sort: SortState; onSort: (k: string) => void }) {
  return (
    <button type="button" className="inline-flex items-center gap-1 whitespace-nowrap hover:text-foreground" onClick={() => onSort(k)} title="Clique: maior→menor, de novo: menor→maior, de novo: limpa">
      {label}{sort?.key === k ? (sort.dir === "desc" ? " ▼" : " ▲") : " ⇅"}
    </button>
  );
}
const dateKey = (v: unknown): string => { const t = toText(v); const m = t.match(/(\d{1,2})[/.-](\d{1,2})[/.-](\d{2,4})/); return m ? `${m[3].length === 2 ? "20" + m[3] : m[3]}-${m[2].padStart(2, "0")}-${m[1].padStart(2, "0")}` : t; };

function ProductPhoto({ sources, size = "w-9 h-9" }: { sources: string[]; size?: string }) {
  const candidates = Array.from(new Set(sources.map((value) => toText(value)).filter((value) => /^https?:\/\//i.test(value))));
  const [failed, setFailed] = useState<string[]>([]);
  const current = candidates.find((url) => !failed.includes(url));
  return current ? (
    <img src={current} alt="" loading="lazy" referrerPolicy="no-referrer"
      className={`${size} rounded object-contain border bg-white p-0.5`}
      onError={() => setFailed((previous) => previous.includes(current) ? previous : [...previous, current])} />
  ) : (
    <div className={`${size} rounded border bg-muted/40 flex items-center justify-center`} title="Imagem indisponível">
      <ImageOff className="w-4 h-4 text-muted-foreground" />
    </div>
  );
}

export interface CronogramaItem {
  numero: string;
  fornecedor: string;
  status: string;
  valorTotalUsd: number | null;
  pag30Status: string;
  pag30Valor: number | null;
  pag30Dolar: number | null;
  pag70Status: string;
  pag70Valor: number | null;
  pag70Dolar: number | null;
  freteUsd: number | null;
  impostos: string;
  saldoHf: number | null;
  saldoHorus: number | null;
  peso: number | null;
  cbm: number | null;
  qty: number | null;
  consolidado: string;
  invoice: string;
  trade: string;
  embarqueChina: string;
  previsaoNavio: string;
  importacao: string;
  chegadaGalpao: string;
  estadoPedido: string;
  empresa: "HF" | "HORUS" | "MISTO" | "";
  raw: string[];
  factoryCost: number | null; // Custo de fábrica por item
  otherCosts: number | null; // Outros custos por item
}

export interface SupplierQuote {
  quote: string;
  importador: string;
  totalUsd: number | null;
  pagamentos: string;
  pesoKg: number | null;
  cbm: number | null;
  qty: string;
  invoice: string;
  consolidado: string;
  trade: string;
  embarqueChina: string;
  previsaoNavio: string;
  /** Chegada no galpão escrita no próprio bloco do pedido. */
  chegadaGalpao?: string;
  items: AnyRow[];
}

export interface SupplierSheet {
  name: string;
  quotes: SupplierQuote[];
  itemCount: number;
  totalUsd: number;
}

export interface AuxSheet {
  name: string;
  headers: string[];
  rows: AnyRow[];
}

export interface CatalogProduct {
  sku: string;
  title: string;
  image: string;
  price: number | null;
  /** Preço à vista: sale_price do feed; sem ele, preço do Magento − 10%. */
  priceVista?: number | null;
  /** Preço cheio do site, o de até 10x. */
  priceCheio?: number | null;
  brand: string;
  availability: string;
  link: string;
}

export interface SalesAgg {
  sku: string;
  qty30?: number;
  qty60?: number;
  qty180?: number;
  qty90: number;
  qty365: number;
  valor90: number;
  valor365: number;
  pedidos: number;
  ultimaVenda: string;
}

/**
 * Agrega apenas vendas faturáveis usando a regra oficial do sistema.
 * Reutiliza as colunas calculadas no banco e nunca usa valor_total como fallback.
 */
export function aggregateSalesRows(
  rows: any[],
  cutoff90: number,
  initial: Record<string, SalesAgg> = {},
): Record<string, SalesAgg> {
  const map = Object.fromEntries(
    Object.entries(initial).map(([key, value]) => [key, { ...value }]),
  ) as Record<string, SalesAgg>;
  for (const row of rows || []) {
    if (!isCountableSale(row)) continue;
    const sku = normalizeInventorySku(row.sku);
    if (!sku) continue;
    const qty = Math.max(0, Number(row.quantidade) || 0);
    const value = saleValue(row);
    if (qty <= 0 && value <= 0) continue;
    const date = toText(row.data_pedido);
    const timestamp = date ? new Date(date).getTime() : 0;
    if (!map[sku]) {
      map[sku] = { sku, qty30: 0, qty60: 0, qty180: 0, qty90: 0, qty365: 0, valor90: 0, valor365: 0, pedidos: 0, ultimaVenda: "" };
    }
    const current = map[sku];
    current.qty365 += qty;
    current.valor365 += value;
    current.pedidos += 1;
    const nowTs = cutoff90 + 90 * 86400000;
    if (timestamp >= nowTs - 30 * 86400000) current.qty30 = (current.qty30 || 0) + qty;
    if (timestamp >= nowTs - 60 * 86400000) current.qty60 = (current.qty60 || 0) + qty;
    if (timestamp >= nowTs - 180 * 86400000) current.qty180 = (current.qty180 || 0) + qty;
    if (timestamp >= cutoff90) {
      current.qty90 += qty;
      current.valor90 += value;
    }
    if (date && date > current.ultimaVenda) current.ultimaVenda = date;
  }
  return map;
}

export interface FiscalItem {
  sku: string;
  descricao: string;
  ncm: string;
  ipi: number | null;
  valorVista: number | null;
}

export interface PurchaseRecord {
  sku: string;
  productName: string;
  supplier: string;
  purchaseDate: string;
  qty: number;
  totalUsd: number | null;
  unitBrl: number | null;
}

export interface InventoryInfo {
  sku: string;
  qty: number | null;
  isInStock: boolean | null;
  updatedAt: string;
}

export interface ComprasChinaData {
  fetchedAt: string;
  source: "xlsx" | "csv";
  cronograma: CronogramaItem[];
  suppliers: SupplierSheet[];
  aux: AuxSheet[];
  ignored: string[];
  warnings: string[];
  catalog: CatalogProduct[];
  salesBySku: Record<string, SalesAgg>;
  fiscalBySku: Record<string, FiscalItem>;
  purchases: PurchaseRecord[];
  inventoryBySku: Record<string, InventoryInfo>;
  /** SKU, código, EAN e NCM de cada linha, com a posição na planilha. */
  codes?: CodeRow[];
}

export const toText = (v: unknown) => String(v ?? "").trim();
export const norm = (v: unknown) => toText(v).toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/[^a-z0-9]+/g, " ").trim();
export const normSku = (v: unknown) => toText(v).toUpperCase().replace(/\s+/g, "").replace(/^0+/, "") || toText(v).toUpperCase();

/** Sem CBM unitário: usa o total da linha, as medidas do texto ou a parte do contêiner que sobra, dividida pelo valor. */
export function fillSizes(items: { cbm: number | null; qty: number | null; total: number | null; unit: number | null; sized?: boolean; size: number | null; lineCbm: number | null }[], q: { cbm: number | null }) {
  for (const i of items) {
    if (i.cbm && i.qty && i.cbm * i.qty > 300) i.cbm = null; // unidade errada: não caberia em quatro contêineres
    if (!i.cbm && i.lineCbm && i.qty && i.lineCbm <= 300) i.cbm = i.lineCbm / i.qty;
    if (!i.cbm && i.size && (!i.qty || i.size * i.qty <= 300)) { i.cbm = i.size; i.sized = true; }
  }
  const worth = (i: (typeof items)[number]) => i.total || (i.unit || 0) * (i.qty || 0), open = items.filter((i) => !i.cbm && i.qty && worth(i) > 0), left = (q.cbm || 0) - items.reduce((a, i) => a + (i.cbm || 0) * (i.qty || 0), 0), all = open.reduce((a, i) => a + worth(i), 0);
  if (q.cbm && q.cbm <= 300 && left > q.cbm * 0.02) for (const i of open) { i.cbm = (left * worth(i)) / all / i.qty!; i.sized = true; }
}

/** Medida unitária do item (CBM ou peso), só da coluna "unitário" da aba do fornecedor: a de total encheria o contêiner errado. */
export function getItemMeasure(item: Record<string, unknown>, column: RegExp, max: number): number | null {
  const keys = Object.keys(item).filter((k) => column.test(norm(k)) && !/total/.test(norm(k))), pick = keys.find((k) => /unit|\bun\b/.test(norm(k))), v = pick ? decimal(item[pick]) : null;
  return v !== null && v <= max ? v : null;
}

export function parseNumber(v: unknown): number | null {
  if (v === null || v === undefined || v === "") return null;
  if (typeof v === "number") return Number.isFinite(v) ? v : null;
  let s = String(v).trim();
  if (!s) return null;
  s = s.replace(/[%\s]/g, "").replace(/USD|US\$|BRL|EUR|CNY|RMB|R\$|\$|€|¥/gi, "").replace(/\.(?=\d{3}(\D|$))/g, "");
  if (/,\d{1,2}$/.test(s) && !/\.\d{1,2}$/.test(s)) s = s.replace(/\./g, "").replace(",", ".");
  else s = s.replace(/,/g, "");
  const n = Number(s);
  return Number.isFinite(n) ? n : null;
}

function parseDateText(v: unknown): string {
  if (v === null || v === undefined || v === "") return "";
  if (typeof v === "number") {
    const d = (XLSXUtils as any).SSF?.parse_date_code?.(v);
    if (d && d.y) return `${String(d.d).padStart(2, "0")}/${String(d.m).padStart(2, "0")}/${d.y}`;
    return String(v);
  }
  const s = String(v).trim();
  if (!s) return "";
  const m = s.match(/^(\d{1,2})[/-](\d{1,2})[/-](\d{2,4})/);
  if (m) { const y = m[3].length === 2 ? `20${m[3]}` : m[3]; return `${m[1].padStart(2, "0")}/${m[2].padStart(2, "0")}/${y}`; }
  const iso = s.match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (iso) return `${iso[3]}/${iso[2]}/${iso[1]}`;
  return s;
}

function dateToTs(s: string): number {
  const m = s.match(/^(\d{2})\/(\d{2})\/(\d{4})/);
  if (!m) return 0;
  return new Date(Number(m[3]), Number(m[2]) - 1, Number(m[1])).getTime();
}

function monthKeyFromDate(s: string): string {
  const m = s.match(/^(\d{2})\/(\d{2})\/(\d{4})/);
  if (m) return `${m[3]}-${m[2]}`;
  const iso = s.match(/^(\d{4})-(\d{2})/);
  if (iso) return `${iso[1]}-${iso[2]}`;
  return "";
}

function money(v: number | null | undefined, currency: "USD" | "BRL" | "EUR" | "CNY" = "USD") {
  if (v === null || v === undefined || !Number.isFinite(v)) return "—";
  return v.toLocaleString("pt-BR", { style: "currency", currency, maximumFractionDigits: 2 });
}
function num(v: number | null | undefined) {
  if (v === null || v === undefined || !Number.isFinite(v)) return "—";
  return v.toLocaleString("pt-BR", { maximumFractionDigits: 2 });
}

function detectEmpresa(hf: number | null, horus: number | null, raw: string): "HF" | "HORUS" | "MISTO" | "" {
  const r = raw.toUpperCase();
  const hasHf = (hf !== null && hf !== 0) || r.includes("HF");
  const hasHorus = (horus !== null && horus !== 0) || r.includes("HORUS") || r.includes("HÓRUS");
  if (hasHf && hasHorus) return "MISTO";
  if (hasHorus) return "HORUS";
  if (hasHf) return "HF";
  return "";
}


function parseImportacoes(rows: string[][]): CronogramaItem[] {
  const items: CronogramaItem[] = [];
  for (let i = 0; i < rows.length; i++) {
    const r = rows[i] || [];
    const c0 = toText(r[0]);
    const c1 = toText(r[1]);
    if (!isOrderRow(r.map(toText))) continue;
    if (norm(c1) === "fornecedor") continue;
    const saldoHf = parseNumber(r[12]);
    const saldoHorus = parseNumber(r[13]);
    const mergedEmpresa = `${toText(r[12])} ${toText(r[13])} ${toText(r[1])}`.toUpperCase();
    const empresa = detectEmpresa(saldoHf, saldoHorus, mergedEmpresa);
    items.push({
      numero: c0, fornecedor: c1, status: toText(r[2]), valorTotalUsd: parseNumber(r[3]),
      pag30Status: parseDateText(r[4]) || toText(r[4]), pag30Valor: parseNumber(r[5]), pag30Dolar: parseNumber(r[6]),
      pag70Status: parseDateText(r[7]) || toText(r[7]), pag70Valor: parseNumber(r[8]), pag70Dolar: parseNumber(r[9]),
      freteUsd: parseNumber(r[10]), impostos: toText(r[11]), saldoHf, saldoHorus,
      peso: parseNumber(r[14]), cbm: parseNumber(r[15]), qty: parseNumber(r[16]),
      consolidado: toText(r[17]), invoice: toText(r[18]), trade: toText(r[19]),
      embarqueChina: parseDateText(r[20]), previsaoNavio: parseDateText(r[21]),
      importacao: parseDateText(r[22]), chegadaGalpao: parseDateText(r[23]), estadoPedido: toText(r[24]),
      empresa, raw: r.map(toText),
      factoryCost: parseNumber(r[25]) || null,
      otherCosts: parseNumber(r[26]) || null,
    });
  }
  return items;
}

export function getDeclaredQuoteTotalUsd(
  quoteHeaders: string[],
  meta: string[],
  meta2: string[],
  items: AnyRow[],
): number {
  // Só aceita o total da cotação quando o próprio cabeçalho declara USD.
  // Cabeçalhos genéricos ou outras moedas não podem alimentar agregados USD.
  const totalIndex = (quoteHeaders || []).findIndex(header => {
    const normalizedHeader = norm(header);
    return /\busd\b/.test(normalizedHeader) && /(total|amount|valor)/.test(normalizedHeader);
  });
  if (totalIndex >= 0) {
    const declaredUsdTotal = parseNumber(meta?.[totalIndex]) ?? parseNumber(meta2?.[totalIndex]);
    if (declaredUsdTotal !== null) return declaredUsdTotal;
  }
  return sumItemTotalsUsd(items || []);
}

function parseSupplierSheet(name: string, rows: string[][]): SupplierSheet {
  const quotes: SupplierQuote[] = [];
  const isQuoteHeader = (row: string[]) => {
    const first = norm(row?.[0]);
    const second = norm(row?.[1]);
    return first === "quote" && (second.includes("importador") || norm(row?.[2]).includes("pagamento"));
  };
  const findHeader = (from: number, to: number) => {
    for (let index = from; index < Math.min(to, rows.length); index++) {
      const cells = (rows[index] || []).map(norm);
      const hasProduct = cells.some(value => /produto|product|descricao|description|item name|nome/.test(value));
      const hasIdentifier = cells.some(value => /sku|codigo|code|referencia|reference|barcode|ean|gtin/.test(value));
      const hasMeasure = cells.some(value => /qty|qtd|quantidade|quantity|valor|price|preco|total/.test(value));
      if ((hasProduct || hasIdentifier) && hasMeasure) return index;
    }
    return -1;
  };
  const findColumn = (header: string[], patterns: RegExp[]) => header.findIndex(value => patterns.some(pattern => pattern.test(norm(value))));
  // Algumas abas de fornecedores são tabelas simples, sem blocos "Quote".
  // Não as descartar: ler o cabeçalho real e transformar cada linha num registo de compra.
  if (!rows.some(row => isQuoteHeader(row || []))) {
    const headerIdx = findHeader(0, rows.length);
    if (headerIdx >= 0) {
      const header = (rows[headerIdx] || []).map(toText);
      const items: AnyRow[] = [];
      for (let rowIdx = headerIdx + 1; rowIdx < rows.length; rowIdx++) {
        const row = (rows[rowIdx] || []).map(toText);
        if (!row.some(Boolean)) continue;
        const obj: AnyRow = {};
        header.forEach((column, index) => { if (column) obj[column] = row[index] || ""; });
        const hasIdentifier = !!getItemSku(obj) || !!getItemManufacturerCode(obj);
        const hasName = !!getItemName(obj);
        const hasQuantityOrValue = getItemQty(obj) !== null || getItemUnit(obj) !== null || getItemTotal(obj) !== null;
        if ((hasIdentifier || hasName) && hasQuantityOrValue) items.push(obj);
      }
      const quote: SupplierQuote = {
        quote: name, importador: name, totalUsd: sumItemTotalsUsd(items),
        pagamentos: "", pesoKg: null, cbm: null, qty: "", invoice: "", consolidado: "", trade: "",
        embarqueChina: "", previsaoNavio: "", items,
      };
      return { name, quotes: [quote], itemCount: items.length, totalUsd: quote.totalUsd || 0 };
    }
  }
  let cursor = 0;
  while (cursor < rows.length) {
    while (cursor < rows.length && !isQuoteHeader(rows[cursor] || [])) cursor++;
    if (cursor >= rows.length) break;
    const quoteRow = (rows[cursor] || []).map(toText);
    const nextQuote = (() => {
      for (let index = cursor + 1; index < rows.length; index++) if (isQuoteHeader(rows[index] || [])) return index;
      return rows.length;
    })();
    const meta = (rows[cursor + 1] || []).map(toText);
    const meta2 = (rows[cursor + 2] || []).map(toText);
    const itemHeaderIdx = findHeader(cursor + 1, nextQuote);
    const items: AnyRow[] = [];
    if (itemHeaderIdx >= 0) {
      const header = fixHeader((rows[itemHeaderIdx] || []).map(toText));
      const productIdx = findColumn(header, [/produto/, /product/, /descricao/, /description/, /product name/, /^item$/]);
      const identifierIdx = findColumn(header, [/sku/, /codigo/, /code/, /referencia/, /reference/, /barcode/, /ean/, /gtin/]);
      const qtyIdx = findColumn(header, [/^qty$/, /qtd/, /quantidade/, /quantity/]);
      const valueIdx = findColumn(header, [/^(unit price|price per unit|unit purchase price|valor de compra)$/, /unit.*price/, /valor.*unit/, /preco.*unit/]);
      const totalIdx = findColumn(header, [/total/]);
      const imageIdx = findColumn(header, [/foto/, /imagem/, /image/, /photo/, /picture/]);
      for (let rowIdx = itemHeaderIdx + 1; rowIdx < nextQuote; rowIdx++) {
        const row = (rows[rowIdx] || []).map(toText);
        if (!row.some(Boolean)) continue;
        const obj: AnyRow = {};
        header.forEach((column, index) => { if (column) obj[column] = row[index] || ""; });
        const product = productIdx >= 0 ? row[productIdx] : "";
        const identifier = identifierIdx >= 0 ? row[identifierIdx] : "";
        const hasCommercialData = [qtyIdx, valueIdx, totalIdx].some(index => index >= 0 && parseNumber(row[index]) !== null);
        const hasImage = imageIdx >= 0 && /^https?:\/\//i.test(row[imageIdx] || "");
        if ((product || identifier) && (hasCommercialData || hasImage || Object.values(obj).some(value => /^https?:\/\//i.test(toText(value))))) items.push(obj);
      }
    }
    const quoteNo = toText(meta[0]) || toText(quoteRow[0]);
    const totalUsd = getDeclaredQuoteTotalUsd(quoteRow, meta, meta2, items);
    // Linha de títulos e, embaixo, os valores. Sem títulos, vale a posição antiga.
    const info = blockInfo(meta, meta2), pay = info ? meta2 : meta;
    const pagamentos = [toText(pay[4]), toText(pay[5]), toText(pay[7]), toText(pay[8])].filter(Boolean).join(" | ");
    quotes.push({
      quote: quoteNo, importador: toText(meta[1]), totalUsd: totalUsd ?? null, pagamentos,
      pesoKg: info ? parseNumber(info.kg) : parseNumber(meta[9]) ?? parseNumber(meta2[9]),
      cbm: info ? parseNumber(info.cbm) : parseNumber(meta[10]) ?? parseNumber(meta2[10]),
      qty: info ? info.qty : toText(meta[11]) || toText(meta2[11]),
      invoice: info ? info.invoice : toText(meta[12]) || toText(meta2[12]),
      consolidado: info ? info.consolidado : toText(meta[13]) || toText(meta2[13]),
      trade: info ? info.trade : toText(meta[15]) || toText(meta2[15]),
      embarqueChina: info ? brDate(info.embarque) : parseDateText(meta[17]) || parseDateText(meta2[17]),
      chegadaGalpao: info ? arrivedOn(info.chegada) : "",
      previsaoNavio: info ? brDate(info.previsao) : parseDateText(meta[19]) || parseDateText(meta2[19]),
      items,
    });
    cursor = nextQuote;
  }
  const totalUsd = quotes.reduce((sum, quote) => sum + (quote.totalUsd || 0), 0);
  const itemCount = quotes.reduce((sum, quote) => sum + quote.items.length, 0);
  return { name, quotes, itemCount, totalUsd };
}

export function shouldIncludeSupplierSheet(sheet: SupplierSheet): boolean {
  // Uma aba só é fornecedor quando o parser encontrou pelo menos um produto.
  // Abas com notas, listas auxiliares ou cabeçalhos soltos não devem inflar a lista.
  return sheet.itemCount > 0;
}

function parseAuxSheet(name: string, rows: string[][]): AuxSheet {
  let headerIdx = 0;
  while (headerIdx < rows.length && (rows[headerIdx] || []).every((c) => !toText(c))) headerIdx++;
  const headers = (rows[headerIdx] || []).map((c, idx) => toText(c) || `Coluna ${idx + 1}`);
  const dataRows = rows.slice(headerIdx + 1).filter((r) => (r || []).some((c) => toText(c)));
  const mapped = dataRows.slice(0, 500).map((r) => { const obj: AnyRow = {}; headers.forEach((h, idx) => { obj[h] = toText(r[idx]); }); return obj; });
  return { name, headers: headers.filter((h) => !/^Coluna \d+$/.test(h) || mapped.some((r) => toText(r[h]))), rows: mapped };
}


export const COMPRAS_CHINA_SHEETS = [
  {
    "name": "IMPORTAÇÕES",
    "gid": 348555235
  },
  {
    "name": "ABC TOOLS Serena",
    "gid": 1397566175
  },
  {
    "name": "BELLA_Moveis_Metaniture",
    "gid": 1525213624
  },
  {
    "name": "Longarina Winner",
    "gid": 348333388
  },
  {
    "name": "DONG",
    "gid": 1234865056
  },
  {
    "name": "LONGWIN",
    "gid": 977087256
  },
  {
    "name": "WOXIN",
    "gid": 322321356
  },
  {
    "name": "XIEHENG Xenia sales6@",
    "gid": 1985599962
  },
  {
    "name": "WELFOR",
    "gid": 1925900974
  },
  {
    "name": "SLN Empilhadeiras Pobre Nana",
    "gid": 308045462
  },
  {
    "name": "XIAN XIAN Joy",
    "gid": 1591290116
  },
  {
    "name": "ETK",
    "gid": 1759240113
  },
  {
    "name": "GLORIES Steven",
    "gid": 1899681100
  },
  {
    "name": "JBS TECH - Doris",
    "gid": 1546264390
  },
  {
    "name": "HF",
    "gid": 1933004639
  },
  {
    "name": "GUICHANG Nora",
    "gid": 1206666720
  },
  {
    "name": "CROWNMAN",
    "gid": 1399871124
  },
  {
    "name": "HUAFENG _moveis",
    "gid": 738060358
  },
  {
    "name": "BAWA",
    "gid": 1313938790
  },
  {
    "name": "LEE-DING",
    "gid": 114093612
  },
  {
    "name": "FIXMAN",
    "gid": 1628045981
  },
  {
    "name": "MAOBANG-Torres",
    "gid": 381832110
  },
  {
    "name": "Gift Promos - Flora - Baldes e Guarda Sol",
    "gid": 1100207297
  },
  {
    "name": "FINGTEX Maquinas de Costura",
    "gid": 1926681837
  },
  {
    "name": "XIESHENG - Churrasqueiras Gas",
    "gid": 711533153
  },
  {
    "name": "MONSTER",
    "gid": 1891988602
  },
  {
    "name": "PERFECT",
    "gid": 668478771
  },
  {
    "name": "NINGBO MIND",
    "gid": 1061032408
  },
  {
    "name": "EAGLE - LUCY",
    "gid": 653180308
  },
  {
    "name": "DATONG",
    "gid": 965808280
  },
  {
    "name": "SUMORE",
    "gid": 1478502516
  },
  {
    "name": "MODEL Taixing Empilhadeira YVONNE",
    "gid": 1234984642
  },
  {
    "name": "NYLONKONG_Churrasq",
    "gid": 884916601
  },
  {
    "name": "USA",
    "gid": 1504292420
  },
  {
    "name": "Ex: Modelo para pesquisa JY - Churrasqueira",
    "gid": 809497572
  },
  {
    "name": "QDELIT",
    "gid": 706999264
  },
  {
    "name": "SINSKI_Scooter",
    "gid": 971993589
  },
  {
    "name": "DI",
    "gid": 1950679296
  },
  {
    "name": "ListaSKU",
    "gid": 1812914286
  },
  {
    "name": "Fabrica ou Representante",
    "gid": 1782128321
  },
  {
    "name": "JY - Churrasqueira Carvao",
    "gid": 450795495
  },
  {
    "name": "HC POR ANO",
    "gid": 1508346262
  },
  {
    "name": "FRETES",
    "gid": 409517387
  },
  {
    "name": "Clif",
    "gid": 627228495
  },
  {
    "name": "Planner - Datas Comemorativas",
    "gid": 1404313888
  }
] as const;

export function parseCsvRows(csv: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = "";
  let quoted = false;
  const input = csv.replace(/^\uFEFF/, "");
  for (let index = 0; index < input.length; index++) {
    const char = input[index];
    if (char === '"') {
      if (quoted && input[index + 1] === '"') { cell += '"'; index++; }
      else quoted = !quoted;
    } else if (char === "," && !quoted) {
      row.push(cell); cell = "";
    } else if ((char === "\n" || char === "\r") && !quoted) {
      if (char === "\r" && input[index + 1] === "\n") index++;
      row.push(cell); rows.push(row); row = []; cell = "";
    } else {
      cell += char;
    }
  }
  if (cell.length > 0 || row.length > 0 || input.endsWith(",")) {
    row.push(cell);
    rows.push(row);
  }
  return rows;
}

/** Datas em dia/mês/ano, EAN sem notação científica e linhas contadas desde a primeira, como na planilha. */
export function exactCells(ws: WorkSheet) {
  for (const [at, c] of Object.entries(ws) as [string, any][]) {
    if (at[0] === "!" || c?.t !== "n") continue;
    if (c.z && SSF.is_date(c.z)) { const d = SSF.parse_date_code(c.v); if (d && d.y > 2000) c.w = `${String(d.d).padStart(2, "0")}/${String(d.m).padStart(2, "0")}/${d.y}`; }
    else if (Number.isInteger(c.v) && c.v >= 1e10) c.w = String(c.v);
  }
  if (ws["!ref"]) ws["!ref"] = `A1:${ws["!ref"].split(":").pop()}`;
}

async function fetchWorkbook(): Promise<{ rowsBySheet: Record<string, string[][]>; source: "xlsx" | "csv"; warnings: string[] }> {
  const warnings: string[] = [];
  const xlsxUrl = `https://docs.google.com/spreadsheets/d/1_3-HqgglVEQw37jICmjvFT_XX6z9bccyjOgoML2SSg4/export?format=xlsx`;
  try {
    const res = await fetch(xlsxUrl);
    if (!res.ok) throw new Error(`XLSX export falhou (${res.status})`);
    const buf = await res.arrayBuffer();
    const wb = read(new Uint8Array(buf), { type: "array", cellNF: true });
    const rowsBySheet: Record<string, string[][]> = {};
    for (const name of wb.SheetNames) {
      const ws = wb.Sheets[name];
      exactCells(ws);
      rowsBySheet[name] = (XLSXUtils.sheet_to_json(ws, { header: 1, defval: "", raw: false }) as any[][])
        .map((r) => (r || []).map((c) => toText(c)));
    }
    return { rowsBySheet, source: "xlsx", warnings };
  } catch (err: any) {
    warnings.push(`Leitura XLSX completa indisponível (${err?.message || "erro"}). A iniciar fallback CSV individual das 45 abas.`);
    const rowsBySheet: Record<string, string[][]> = {};
    const failures: string[] = [];
    let nextIndex = 0;
    const worker = async () => {
      while (true) {
        const current = nextIndex++;
        if (current >= COMPRAS_CHINA_SHEETS.length) return;
        const sheet = COMPRAS_CHINA_SHEETS[current];
        try {
          const url = `https://docs.google.com/spreadsheets/d/1_3-HqgglVEQw37jICmjvFT_XX6z9bccyjOgoML2SSg4/export?format=csv&gid=${sheet.gid}`;
          const response = await fetch(url);
          if (!response.ok) throw new Error(`HTTP ${response.status}`);
          rowsBySheet[sheet.name] = parseCsvRows(await response.text());
        } catch (error: any) {
          failures.push(`${sheet.name}: ${error?.message || "falha de leitura"}`);
        }
      }
    };
    await Promise.all(Array.from({ length: Math.min(4, COMPRAS_CHINA_SHEETS.length) }, () => worker()));
    if (Object.keys(rowsBySheet).length === 0) {
      throw new Error("Não foi possível ler nenhuma aba da planilha pelo fallback CSV.");
    }
    if (failures.length > 0) {
      warnings.push(`Falha ao ler ${failures.length} de ${COMPRAS_CHINA_SHEETS.length} abas: ${failures.join("; ")}`);
    }
    return { rowsBySheet, source: "csv", warnings };
  }
}

async function loadCatalog(warnings: string[] = []): Promise<CatalogProduct[]> {
  const all: CatalogProduct[] = [];
  let from = 0;
  try {
    while (from < 5000) {
      const { data, error } = await supabase
        .from("google_feed_products")
        .select("product_id,title,image_link,price,sale_price,availability,brand,link")
        .order("product_id", { ascending: true })
        .range(from, from + 999);
      if (error) {
        warnings.push(`Catálogo: falha ao carregar a partir do registo ${from + 1}. Os dados apresentados podem estar incompletos (${error.message}).`);
        break;
      }
      const rows = (data || []) as any[];
      for (const r of rows) {
        all.push({
          sku: toText(r.product_id),
          title: toText(r.title),
          image: toText(r.image_link),
          price: parseNumber(r.sale_price) ?? parseNumber(r.price),
          priceCheio: parseNumber(r.price),
          priceVista: parseNumber(r.sale_price) ?? (parseNumber(r.price) !== null ? Math.round(parseNumber(r.price)! * 0.9 * 100) / 100 : null),
          brand: toText(r.brand),
          availability: toText(r.availability),
          link: toText(r.link),
        });
      }
      if (rows.length < 1000) break;
      from += 1000;
    }
    if (from >= 5000) warnings.push("Catálogo: foi atingido o limite de 5.000 registos. Podem existir produtos que não foram carregados.");
  } catch (error: any) {
    warnings.push(`Catálogo: erro inesperado durante a leitura. Os dados apresentados podem estar incompletos (${error?.message || "erro desconhecido"}).`);
  }
  return all;
}

async function loadSalesAgg(warnings: string[] = []): Promise<Record<string, SalesAgg>> {
  let map: Record<string, SalesAgg> = {};
  let from = 0;
  try {
    const since = new Date();
    since.setDate(since.getDate() - 365);
    const sinceStr = since.toISOString().slice(0, 10);
    const cutoff90 = Date.now() - 90 * 24 * 60 * 60 * 1000;
    while (from < 20000) {
      const { data, error } = await supabase
        .from("vw_vendas_produto" as any)
        .select("id,sku,quantidade,valor_sem_frete,valor_faturavel,is_faturavel,status_class,data_pedido,status,categoria")
        .gte("data_pedido", sinceStr)
        .order("id", { ascending: true })
        .range(from, from + 999);
      if (error) {
        warnings.push(`Vendas: falha ao carregar a partir do registo ${from + 1}. As métricas de vendas podem estar incompletas (${error.message}).`);
        break;
      }
      const rows = (data || []) as any[];
      map = aggregateSalesRows(rows, cutoff90, map);
      if (rows.length < 1000) break;
      from += 1000;
    }
    if (from >= 20000) warnings.push("Vendas: foi atingido o limite de 20.000 registos dos últimos 365 dias. As métricas podem estar incompletas.");
  } catch (error: any) {
    warnings.push(`Vendas: erro inesperado durante a leitura. As métricas podem estar incompletas (${error?.message || "erro desconhecido"}).`);
  }
  return map;
}

async function loadFiscalMap(warnings: string[] = []): Promise<Record<string, FiscalItem>> {
  const map: Record<string, FiscalItem> = {};
  let from = 0;
  try {
    while (from < 5000) {
      const { data, error } = await supabase
        .from("fiscal_items")
        .select("sku,descricao,ncm,ipi_percent,valor_vista")
        .order("sku", { ascending: true })
        .range(from, from + 999);
      if (error) {
        warnings.push(`Dados fiscais: falha ao carregar a partir do registo ${from + 1}. O cruzamento fiscal pode estar incompleto (${error.message}).`);
        break;
      }
      const rows = (data || []) as any[];
      for (const r of rows) {
        const sku = normalizeInventorySku(r.sku);
        if (!sku) continue;
        map[sku] = { sku: toText(r.sku), descricao: toText(r.descricao), ncm: toText(r.ncm), ipi: parseNumber(r.ipi_percent), valorVista: parseNumber(r.valor_vista) };
      }
      if (rows.length < 1000) break;
      from += 1000;
    }
    if (from >= 5000) warnings.push("Dados fiscais: foi atingido o limite de 5.000 registos. O cruzamento fiscal pode estar incompleto.");
  } catch (error: any) {
    warnings.push(`Dados fiscais: erro inesperado durante a leitura. O cruzamento pode estar incompleto (${error?.message || "erro desconhecido"}).`);
  }
  return map;
}

async function loadPurchases(warnings: string[] = []): Promise<PurchaseRecord[]> {
  try {
    const { data, error } = await supabase
      .from("purchases")
      .select("sku,product_name,supplier,purchase_date,quantity_bought,total_value_usd,unit_cost_total_brl")
      .order("purchase_date", { ascending: false })
      .limit(2000);
    if (error) {
      warnings.push(`Histórico de compras: não foi possível carregar os registos (${error.message}).`);
      return [];
    }
    const rows = (data || []) as any[];
    if (rows.length === 2000) warnings.push("Histórico de compras: foram carregados 2.000 registos, o limite actual. O histórico pode não estar completo.");
    return rows.map((r) => ({
      sku: toText(r.sku),
      productName: toText(r.product_name),
      supplier: toText(r.supplier),
      purchaseDate: toText(r.purchase_date),
      qty: Number(r.quantity_bought) || 0,
      totalUsd: parseNumber(r.total_value_usd),
      unitBrl: parseNumber(r.unit_cost_total_brl),
    }));
  } catch (error: any) {
    warnings.push(`Histórico de compras: erro inesperado durante a leitura (${error?.message || "erro desconhecido"}).`);
    return [];
  }
}

async function loadInventoryMap(warnings: string[] = []): Promise<Record<string, InventoryInfo>> {
  const map: Record<string, InventoryInfo> = {};
  let from = 0;
  try {
    while (from < 10000) {
      const { data, error } = await supabase
        .from("magento_inventory")
        .select("sku,qty,is_in_stock,updated_at")
        .order("sku", { ascending: true })
        .range(from, from + 999);
      if (error) {
        warnings.push(`Stock Magento: falha ao carregar a partir do registo ${from + 1}. O cruzamento de stock pode estar incompleto (${error.message}).`);
        break;
      }
      const rows = (data || []) as any[];
      for (const r of rows) {
        const sku = normalizeInventorySku(r.sku);
        if (!sku) continue;
        const parsedQty = r.qty === null || r.qty === undefined || r.qty === "" ? null : Number(r.qty);
        map[sku] = { sku: toText(r.sku), qty: parsedQty !== null && Number.isFinite(parsedQty) ? parsedQty : null, isInStock: r.is_in_stock ?? null, updatedAt: toText(r.updated_at) };
      }
      if (rows.length < 1000) break;
      from += 1000;
    }
    if (from >= 10000) warnings.push("Stock Magento: foi atingido o limite de 10.000 registos. O cruzamento de stock pode estar incompleto.");
  } catch (error: any) {
    warnings.push(`Stock Magento: erro inesperado durante a leitura. O cruzamento pode estar incompleto (${error?.message || "erro desconhecido"}).`);
  }
  return map;
}

function buildData(rowsBySheet: Record<string, string[][]>, source: "xlsx" | "csv", warnings: string[], catalog: CatalogProduct[], salesBySku: Record<string, SalesAgg>, fiscalBySku: Record<string, FiscalItem>, purchases: PurchaseRecord[], inventoryBySku: Record<string, InventoryInfo>): ComprasChinaData {
  const names = Object.keys(rowsBySheet);
  const cronograma = parseImportacoes(rowsBySheet["IMPORTAÇÕES"] || []);
  const suppliers: SupplierSheet[] = [];
  const aux: AuxSheet[] = [];
  const ignored: string[] = [];
  for (const name of names) {
    if (name === "IMPORTAÇÕES") continue;
    if (IGNORED_TABS.has(name)) { ignored.push(name); continue; }
    const rows = rowsBySheet[name] || [];
    if (AUX_TABS.has(name)) { aux.push(parseAuxSheet(name, rows)); continue; }
    const parsed = parseSupplierSheet(name, rows);
    if (shouldIncludeSupplierSheet(parsed)) suppliers.push(parsed);
  }
  suppliers.sort((a, b) => b.totalUsd - a.totalUsd);
  return { fetchedAt: new Date().toISOString(), source, cronograma, suppliers, aux, ignored, warnings, catalog, salesBySku, fiscalBySku, purchases, inventoryBySku, codes: readAll(rowsBySheet, NOT_SUPPLIER) };
}

export async function loadComprasChina(): Promise<ComprasChinaData> {
  const sourceWarnings: string[] = [];
  const [wb, catalog, salesBySku, fiscalBySku, purchases, inventoryBySku] = await Promise.all([
    fetchWorkbook(),
    loadCatalog(sourceWarnings),
    loadSalesAgg(sourceWarnings),
    loadFiscalMap(sourceWarnings),
    loadPurchases(sourceWarnings),
    loadInventoryMap(sourceWarnings),
  ]);
  return buildData(wb.rowsBySheet, wb.source, [...wb.warnings, ...sourceWarnings], catalog, salesBySku, fiscalBySku, purchases, inventoryBySku);
}

const statusColor = (s: string) => {
  const n = norm(s);
  if (!n) return "bg-muted text-muted-foreground";
  if (n.includes("entregue") || n.includes("conclu")) return "bg-emerald-100 text-emerald-800 border-emerald-200";
  if (n.includes("transito") || n.includes("embar")) return "bg-blue-100 text-blue-800 border-blue-200";
  if (n.includes("produc") || n.includes("fabric")) return "bg-amber-100 text-amber-800 border-amber-200";
  if (n.includes("aguard") || n.includes("pend")) return "bg-orange-100 text-orange-800 border-orange-200";
  if (n.includes("cancel")) return "bg-red-100 text-red-800 border-red-200";
  return "bg-slate-100 text-slate-800 border-slate-200";
};

function getCellByHeader(it: AnyRow, aliases: string[]): string {
  const wanted = aliases.map(norm).filter(Boolean);
  const entries = Object.entries(it || {}).filter(([, value]) => !!toText(value));
  // Exact header first; then contains, preferring the most specific alias.
  for (const alias of wanted) {
    const exact = entries.find(([key]) => norm(key) === alias);
    if (exact) return toText(exact[1]);
  }
  for (const alias of [...wanted].sort((a, b) => b.length - a.length)) {
    const found = entries.find(([key]) => norm(key).includes(alias));
    if (found) return toText(found[1]);
  }
  return "";
}
function getCellByHeaderIncludes(it: AnyRow, aliases: string[], excluded: RegExp[] = []): string {
  const wanted = aliases.map(norm).filter(Boolean).sort((a, b) => b.length - a.length);
  const entries = Object.entries(it || {}).filter(([key, value]) => !!toText(value) && !excluded.some(pattern => pattern.test(norm(key))));
  for (const alias of wanted) {
    const exact = entries.find(([key]) => norm(key) === alias);
    if (exact) return toText(exact[1]);
  }
  for (const alias of wanted) {
    const found = entries.find(([key]) => norm(key).includes(alias));
    if (found) return toText(found[1]);
  }
  return "";
}
export function getItemSku(it: AnyRow): string {
  // SKU é um identificador próprio. Nunca inferir SKU a partir de EAN/GTIN,
  // código de barras ou de um campo genérico "Código".
  return getCellByHeaderIncludes(
    it,
    ["SKU COMPRA", "SKU DO PRODUTO", "PRODUCT SKU", "ITEM SKU", "SELLER SKU", "MERCHANT SKU", "SKU"],
    [/ean|gtin|barcode|codigo fabricante|manufacturer|factory|mfr/],
  );
}
export function getItemManufacturerCode(it: AnyRow): string {
  return getCellByHeaderIncludes(it, [
    "CODIGO FABRICANTE", "CODIGO DO FABRICANTE", "COD FABRICANTE",
    "CODIGO DE FABRICA", "CODIGO FABRICA", "MANUFACTURER CODE",
    "FACTORY CODE", "MFR CODE", "FACTORY SKU",
  ], [/ean|gtin|barcode|sku/]);
}
export function getItemEan(it: AnyRow): string {
  const cell = getCellByHeaderIncludes(it, [
    "GTIN EAN", "EAN GTIN", "EAN", "GTIN", "BARCODE",
    "CODIGO DE BARRAS", "UPC", "ISBN",
  ], [/sku|fabricante|manufacturer|factory|mfr/]);
  // Várias abas guardam o NCM (8 dígitos) ou o código HS da China (10) no campo do código de barras.
  return eansIn(cell)[0] || (ncmsIn(cell).length || /^\d{8,10}$/.test(cell) ? "" : cell);
}
export function getItemName(it: AnyRow): string {
  return getCellByHeader(it, ["NOME DO PRODUTO", "PRODUCT NAME", "DESCRICAO DO PRODUTO", "DESCRICAO", "DESCRIPTION", "PRODUTO", "PRODUCT", "NOME", "ITEM"]);
}
export function getItemQty(it: AnyRow): number | null { return parseNumber(getCellByHeader(it, ["QTY", "QTD", "QUANTIDADE", "QUANTITY", "ORDER QTY"])); }
/** Custo unitário em USD "da mercadoria com imposto" (a coluna muda de lugar entre planilhas: é achada pelo cabeçalho). */
export function getItemCostWithTaxUsd(it: AnyRow): number | null {
  const entry = Object.entries(it || {}).find(([key, value]) => {
    const header = norm(key);
    return !!toText(value) && /(mercadoria.*imposto|com imposto|valor.*c\/?\s*imposto|landed|custo.*imposto)/.test(header) && !/total/.test(header);
  });
  const v = entry ? parseNumber(entry[1]) : null;
  return v !== null && v > 0 ? v : null;
}

export function getItemUnit(it: AnyRow): number | null {
  return parseNumber(getCellByHeaderIncludes(it, ["VALOR UNITARIO", "PRECO UNITARIO", "UNIT PRICE", "PURCHASE PRICE", "VALOR DE COMPRA"], [/total|qty|qtd|quantity|frete|freight|shipping|amount|price.*(total|list|retail)|valor.*(total|compra.*total)/]));
}
type ItemCurrency = "USD" | "BRL" | "EUR" | "CNY";

function getDeclaredCurrency(raw: string): ItemCurrency | null {
  if (/R\$|\bBRL\b/.test(raw)) return "BRL";
  if (/€|\bEUR\b/.test(raw)) return "EUR";
  if (/¥|\bCNY\b|\bRMB\b/.test(raw)) return "CNY";
  if (/US\$|\bUSD\b/.test(raw)) return "USD";
  return null;
}

function getItemCurrencyEntry(it: AnyRow, aliases: string[]): string {
  const excluded = [/order|pedido|invoice|fatura|quote|cotacao|freight|frete|shipping|payment|pagamento|deposit|balance|saldo|tax|imposto|fee|tarifa|subtotal|grand|total geral|total da compra/];
  const entry = Object.entries(it || {}).find(([key, value]) => {
    const header = norm(key);
    return !!toText(value) && !excluded.some(pattern => pattern.test(header))
      && aliases.some(alias => header === alias || header.includes(alias));
  });
  return entry ? `${entry[0]} ${toText(entry[1])}`.toUpperCase() : "";
}

export function getItemTotalCurrency(it: AnyRow): ItemCurrency | null {
  const aliases = ["TOTAL QTYxVALOR", "VALOR TOTAL", "TOTAL VALUE", "ITEM TOTAL", "LINE TOTAL", "TOTAL"].map(norm);
  return getDeclaredCurrency(getItemCurrencyEntry(it, aliases));
}

function getItemUnitCurrency(it: AnyRow): ItemCurrency | null {
  const aliases = ["VALOR UNITARIO", "PRECO UNITARIO", "UNIT PRICE", "PURCHASE PRICE", "VALOR DE COMPRA"].map(norm);
  return getDeclaredCurrency(getItemCurrencyEntry(it, aliases));
}

export function getItemCurrency(it: AnyRow): ItemCurrency {
  // A moeda do preço unitário continua a orientar a comparação de preços.
  return getItemUnitCurrency(it) || getItemTotalCurrency(it) || "USD";
}

export function getItemDisplayCurrencies(it: AnyRow): {
  unitCurrency: ItemCurrency;
  totalCurrency: ItemCurrency;
  conflict: boolean;
} {
  const unitCurrency = getItemUnitCurrency(it) || getItemTotalCurrency(it) || "USD";
  const declaredTotalCurrency = getItemTotalCurrency(it);
  const hasExplicitTotal = getItemTotal(it) !== null;
  return {
    unitCurrency,
    totalCurrency: hasExplicitTotal ? declaredTotalCurrency || unitCurrency : unitCurrency,
    conflict: hasItemCurrencyConflict(it),
  };
}
export function hasItemCurrencyConflict(it: AnyRow): boolean {
  const unitCurrency = getItemUnitCurrency(it);
  const totalCurrency = getItemTotalCurrency(it);
  return unitCurrency !== null && totalCurrency !== null && unitCurrency !== totalCurrency;
}
export function getItemTotal(it: AnyRow): number | null {
  return parseNumber(getCellByHeaderIncludes(it,
    ["TOTAL QTYxVALOR", "VALOR TOTAL", "TOTAL VALUE", "ITEM TOTAL", "LINE TOTAL", "TOTAL"],
    [/order|pedido|invoice|fatura|quote|cotacao|freight|frete|shipping|payment|pagamento|deposit|balance|saldo|tax|imposto|fee|tarifa|subtotal|grand|total geral|total da compra/],
  ));
}
export function sumItemTotalsUsd(items: AnyRow[]): number {
  return (items || []).reduce((sum, item) => {
    const unitCurrency = getItemUnitCurrency(item);
    const totalCurrency = getItemTotalCurrency(item);
    // Uma linha com moedas explicitamente diferentes é inconsistente e não entra
    // em nenhum agregado, mesmo que uma das duas moedas seja USD.
    if (hasItemCurrencyConflict(item)) return sum;
    // Sem moeda declarada, não assumir USD: isso pode somar EUR/CNY/BRL como dólares.
    const currency = totalCurrency || unitCurrency;
    if (currency !== "USD") return sum;
    return sum + (getItemTotal(item) || 0);
  }, 0);
}

export function summarizeSupplierPrices(items: Array<{ unit: number | null; qty: number | null; currency: "USD" | "BRL" | "EUR" | "CNY" }>) {
  const byCurrency = new Map<string, Array<{ unit: number; qty: number | null }>>();
  for (const item of items) {
    if (item.unit === null || !Number.isFinite(item.unit) || item.unit <= 0) continue;
    const currency = item.currency || "USD";
    if (!byCurrency.has(currency)) byCurrency.set(currency, []);
    byCurrency.get(currency)!.push({ unit: item.unit, qty: item.qty });
  }
  return Array.from(byCurrency.entries()).map(([currency, entries]) => {
    const prices = entries.map(entry => entry.unit);
    const weightedEntries = entries.filter(entry => entry.qty !== null && Number.isFinite(entry.qty) && entry.qty > 0);
    const weightedQty = weightedEntries.reduce((sum, entry) => sum + (entry.qty || 0), 0);
    // Uma média ponderada só é representativa quando todas as cotações têm quantidade válida.
    const weightedAverage = weightedEntries.length === entries.length && weightedQty > 0
      ? weightedEntries.reduce((sum, entry) => sum + entry.unit * (entry.qty || 0), 0) / weightedQty
      : null;
    return {
      currency: currency as "USD" | "BRL" | "EUR" | "CNY",
      min: Math.min(...prices),
      max: Math.max(...prices),
      weightedAverage,
      quoteCount: entries.length,
      weightedQty,
      missingQtyCount: entries.length - weightedEntries.length,
    };
  }).sort((a, b) => a.currency.localeCompare(b.currency));
}
export function getItemPhotoCandidates(it: AnyRow): string[] {
  const candidates: string[] = [];
  const imageHeaders = ["FOTO", "FOTO PRODUTO", "IMAGEM", "IMAGE", "IMAGE URL", "URL IMAGEM", "LINK IMAGEM", "PHOTO", "PICTURE", "PRODUCT IMAGE", "URL FOTO", "FOTO URL"];
  for (const [key, raw] of Object.entries(it || {})) {
    const value = toText(raw).trim();
    if (!value) continue;
    const keyLooksLikeImage = imageHeaders.some((header) => norm(key).includes(norm(header)));
    // O CSV pode trazer a fórmula =IMAGE("https://...") em vez do URL puro.
    // Extrai o endereço sem executar nem interpretar a fórmula da folha.
    const urls = value.match(/https?:\/\/[^\s"'<>),]+/gi) || [];
    for (const rawUrl of urls) {
      const url = rawUrl.replace(/[.;]+$/, "");
      const urlLooksLikeImage = /\.(png|jpe?g|webp|gif|avif)(\?|#|$)/i.test(url)
        || /googleusercontent\.com|drive\.google\.com\/.*(thumbnail|uc\?)/i.test(url);
      if (keyLooksLikeImage || urlLooksLikeImage) candidates.push(url);
    }
  }
  return Array.from(new Set(candidates));
}
function getItemPhoto(it: AnyRow): string {
  return getItemPhotoCandidates(it)[0] || "";
}
function productNameKey(value: unknown): string {
  return norm(value).replace(/\b(kit|conjunto|produto|item|original|unidade)\b/g, " ").replace(/\s+/g, " ").trim();
}

const GENERIC_PRODUCT_TOKENS = new Set([
  "com", "para", "de", "da", "do", "das", "dos", "e", "em", "a", "o", "as", "os", "the", "and", "new", "model", "kit", "conjunto", "produto", "item",
  "original", "unidade", "profissional", "industrial", "ergonomico", "ergonomica",
  "universal", "manual", "eletrico", "eletrica", "portatil", "premium", "resistente",
  "reforcado", "reforcada", "compacto", "compacta", "novo", "nova",
]);

function productComparisonTokens(value: unknown): Set<string> {
  return new Set(
    productNameKey(value).split(/[^a-z0-9]+/)
      .filter(token => token.length >= 2 && !/^\d+$/.test(token) && !GENERIC_PRODUCT_TOKENS.has(token)),
  );
}

const PRODUCT_TYPE_SYNONYMS: Record<string, string> = {
  berbequim: "furadeira",
  rebarbadora: "esmerilhadeira",
  lixadora: "lixadeira",
  aparafusadora: "parafusadeira",
};

const COMPOUND_PRODUCT_TYPES = new Set([
  "serra circular", "serra sabre", "serra tico", "serra esquadria",
  "chave impacto", "furadeira impacto", "esmerilhadeira angular",
  "lixadeira orbital", "parafusadeira impacto", "martelo demolidor",
  "martelo perfurador", "pistola pintura", "compressor ar",
]);

function productIdentityAnchor(value: unknown): string {
  const tokens = productNameKey(value).split(/[^a-z0-9]+/)
    .filter(token => token.length >= 2 && !/^\d+$/.test(token) && !GENERIC_PRODUCT_TOKENS.has(token));
  if (!tokens.length) return "";
  const first = PRODUCT_TYPE_SYNONYMS[tokens[0]] || tokens[0];
  const second = tokens[1] || "";
  const compound = `${first} ${second}`;
  // Algumas famílias precisam do subtipo para não cruzar variantes diferentes.
  if (COMPOUND_PRODUCT_TYPES.has(compound)) return compound;
  // Mantém a equivalência entre termos usados em Portugal e no Brasil.
  if (tokens[0] === "berbequim" && second === "impacto") return "furadeira impacto";
  if (tokens[0] === "rebarbadora" && second === "angular") return "esmerilhadeira angular";
  if (tokens[0] === "lixadora" && second === "orbital") return "lixadeira orbital";
  if (tokens[0] === "aparafusadora" && second === "impacto") return "parafusadeira impacto";
  return first;
}

export function buildMagentoImageMap(products: Array<{ sku?: unknown; image_url?: unknown }>): Record<string, string> {
  const images: Record<string, string> = {};
  for (const product of products) {
    const sku = normalizeCrossMatchSku(product.sku);
    const image = toText(product.image_url).trim();
    if (sku && /^https?:\/\//i.test(image)) images[sku] = image;
  }
  return images;
}

export function buildUniqueCatalogNameIndex(products: CatalogProduct[]): Map<string, CatalogProduct | null> {
  const index = new Map<string, CatalogProduct | null>();
  for (const product of products) {
    const key = productNameKey(product.title);
    if (key.length < 6) continue;
    if (index.has(key)) index.set(key, null);
    else index.set(key, product);
  }
  return index;
}

export function findCatalogProductByUniqueName(
  index: ReadonlyMap<string, CatalogProduct | null>,
  name: unknown,
): CatalogProduct | undefined {
  const key = productNameKey(name);
  if (key.length < 6) return undefined;
  return index.get(key) || undefined;
}

// SKU usado no cruzamento: mantém zeros à esquerda para não unir códigos diferentes.
export function normalizeInventorySku(value: unknown): string {
  return toText(value).toUpperCase().replace(/\s+/g, "");
}

export function resolveReorderProductName(catalogTitle: unknown, purchaseName: unknown, sku: unknown): string {
  return toText(catalogTitle) || toText(purchaseName) || toText(sku) || "—";
}

export function isLowStockWithoutRecentSales(qty90: number, stockQty: number | null | undefined): boolean {
  return qty90 <= 0 && stockQty !== null && stockQty !== undefined && Number.isFinite(stockQty) && stockQty < 20;
}

export function shouldIncludeReorderCandidate(qty90: number, stockQty: number | null | undefined): boolean {
  return qty90 > 0 || isLowStockWithoutRecentSales(qty90, stockQty);
}

export function buildReorderCandidateSkus(
  salesBySku: Record<string, SalesAgg>,
  inventoryBySku: Record<string, InventoryInfo>,
): string[] {
  return Array.from(new Set([
    ...Object.keys(salesBySku || {}),
    ...Object.keys(inventoryBySku || {}),
  ])).filter((sku) => {
    const sales = salesBySku?.[sku];
    const stock = inventoryBySku?.[normalizeInventorySku(sku)]?.qty;
    return shouldIncludeReorderCandidate(sales?.qty90 || 0, stock);
  });
}

export function isPurchaseHistoryLimited(warnings: string[] = []): boolean {
  return warnings.some((warning) => warning.includes("Histórico de compras: foram carregados 2.000 registos"));
}
 
export interface PurchasePricePoint {
  date: string;
  supplier: string;
  price: number;
  qty: number | null;
  source: "planilha" | "historico";
}

export interface PurchasePriceAnalysis {
  sku: string;
  productName: string;
  currency: "USD" | "BRL" | "EUR" | "CNY";
  points: PurchasePricePoint[];
  min: number;
  max: number;
  weightedAverage: number | null;
  variationPct: number;
  supplierCount: number;
  suppliers: Array<{ name: string; weightedAverage: number | null; observations: number }>;
}

/**
 * Compara preços apenas dentro do mesmo SKU e moeda.
 * O histórico antigo guarda custo unitário em BRL; não converte nem mistura
 * esse valor com total USD ou com preços noutras moedas.
 */
export function buildPurchasePriceAnalysis(
  currentItems: Array<{ sku?: unknown; nome?: unknown; fornecedor?: unknown; unit?: number | null; qty?: number | null; currency?: string; embarque?: string; previsao?: string }>,
  historicalPurchases: PurchaseRecord[] = [],
): PurchasePriceAnalysis[] {
  const groups = new Map<string, {
    sku: string; productName: string; currency: PurchasePriceAnalysis["currency"];
    points: PurchasePricePoint[];
  }>();
  const add = (skuValue: unknown, name: unknown, supplier: unknown, currencyValue: string,
    priceValue: number | null | undefined, qtyValue: number | null | undefined, date: string, source: PurchasePricePoint["source"]) => {
    const sku = normalizeInventorySku(skuValue);
    const price = Number(priceValue);
    if (!sku || !Number.isFinite(price) || price <= 0) return;
    if (!["USD", "BRL", "EUR", "CNY"].includes(currencyValue)) return;
    const currency = currencyValue as PurchasePriceAnalysis["currency"];
    const key = `${sku}::${currency}`;
    const group = groups.get(key) || { sku, productName: toText(name) || sku, currency, points: [] };
    if (!group.productName || group.productName === sku) group.productName = toText(name) || group.productName;
    group.points.push({
      date: toText(date), supplier: toText(supplier) || "Fornecedor não identificado",
      price,
      qty: qtyValue !== null && qtyValue !== undefined && Number.isFinite(Number(qtyValue)) && Number(qtyValue) > 0
        ? Number(qtyValue) : null,
      source,
    });
    groups.set(key, group);
  };
  for (const item of currentItems || []) {
    add(item.sku, item.nome, item.fornecedor, item.currency || "USD", item.unit, item.qty,
      item.embarque || item.previsao || "", "planilha");
  }
  for (const purchase of historicalPurchases || []) {
    // unitBrl é explicitamente BRL. totalUsd não é usado como custo unitário.
    add(purchase.sku, purchase.productName, purchase.supplier, "BRL", purchase.unitBrl,
      purchase.qty, purchase.purchaseDate, "historico");
  }
  return Array.from(groups.values()).map(group => {
    const points = [...group.points].sort((a, b) => a.date.localeCompare(b.date));
    const min = Math.min(...points.map(point => point.price));
    const max = Math.max(...points.map(point => point.price));
    const knownQtyPoints = points.filter(point => point.qty !== null && point.qty > 0);
    const totalQty = knownQtyPoints.reduce((sum, point) => sum + (point.qty || 0), 0);
    // Não apresentar uma média ponderada parcial como se incluísse todas as observações.
    const weightedAverage = knownQtyPoints.length === points.length && totalQty > 0
      ? points.reduce((sum, point) => sum + point.price * (point.qty || 0), 0) / totalQty
      : null;
    const bySupplier = new Map<string, PurchasePricePoint[]>();
    for (const point of points) {
      if (!bySupplier.has(point.supplier)) bySupplier.set(point.supplier, []);
      bySupplier.get(point.supplier)!.push(point);
    }
    const suppliers = Array.from(bySupplier.entries()).map(([name, supplierPoints]) => {
      const knownQtyPoints = supplierPoints.filter(point => point.qty !== null && point.qty > 0);
      const qty = knownQtyPoints.reduce((sum, point) => sum + (point.qty || 0), 0);
      return {
        name,
        weightedAverage: knownQtyPoints.length === supplierPoints.length && qty > 0
          ? supplierPoints.reduce((sum, point) => sum + point.price * (point.qty || 0), 0) / qty
          : null,
        observations: supplierPoints.length,
      };
    }).sort((a, b) => (a.weightedAverage ?? Number.POSITIVE_INFINITY) - (b.weightedAverage ?? Number.POSITIVE_INFINITY));
    return {
      ...group, points, min, max, weightedAverage,
      variationPct: min > 0 ? ((max - min) / min) * 100 : 0,
      supplierCount: suppliers.length, suppliers,
    };
  }).sort((a, b) => (b.variationPct - a.variationPct) || (b.points.length - a.points.length));
}


export function buildLatestPurchaseBySku(purchases: PurchaseRecord[]): Map<string, PurchaseRecord> {
  const latest = new Map<string, PurchaseRecord>();
  for (const purchase of purchases || []) {
    const sku = normalizeInventorySku(purchase.sku);
    if (!sku) continue;
    const current = latest.get(sku);
    if (!current || toText(purchase.purchaseDate).localeCompare(toText(current.purchaseDate)) > 0) {
      latest.set(sku, purchase);
    }
  }
  return latest;
}

export function countUniqueSkuMatches<T extends { sku?: unknown }>(
  items: T[],
  predicate: (item: T) => boolean,
): number {
  const matched = new Set<string>();
  for (const item of items) {
    const sku = normalizeCrossMatchSku(item.sku);
    if (sku && predicate(item)) matched.add(sku);
  }
  return matched.size;
}

function normalizeCrossMatchSku(value: unknown): string {
  return toText(value).toUpperCase().replace(/\s+/g, "");
}

export function buildUniqueCatalogSkuIndex(
  products: CatalogProduct[],
  normalizeSku: (value: unknown) => string,
): Map<string, CatalogProduct | null> {
  const index = new Map<string, CatalogProduct | null>();
  for (const product of products) {
    const key = normalizeSku(product.sku);
    if (!key) continue;
    if (index.has(key)) index.set(key, null);
    else index.set(key, product);
  }
  return index;
}

export function findCatalogProductByUniqueSku(
  index: ReadonlyMap<string, CatalogProduct | null>,
  sku: unknown,
  normalizeSku: (value: unknown) => string,
): CatalogProduct | undefined {
  const key = normalizeSku(sku);
  if (!key) return undefined;
  return index.get(key) || undefined;
}

export function getExactProductCodeMatch(
  left: { sku?: unknown; codigoFabricante?: unknown; ean?: unknown },
  right: { sku?: unknown; codigoFabricante?: unknown; ean?: unknown },
): "SKU igual" | "Código do fabricante igual" | "EAN/GTIN igual" | null {
  const pairs = [
    [left.sku, right.sku, "SKU igual"],
    [left.codigoFabricante, right.codigoFabricante, "Código do fabricante igual"],
    [left.ean, right.ean, "EAN/GTIN igual"],
  ] as const;
  for (const [a, b, reason] of pairs) {
    const normalizedA = normalizeCrossMatchSku(a);
    const normalizedB = normalizeCrossMatchSku(b);
    if (normalizedA && normalizedB && normalizedA === normalizedB) return reason;
  }
  return null;
}

export function buildProductComparisonCandidates<T extends {
  fornecedor: string;
  nome?: string;
  catalog?: { title?: string } | null;
  sku?: unknown;
  codigoFabricante?: unknown;
  ean?: unknown;
}>(items: T[]): Array<[number, number]> {
  const candidates = new Set<string>();
  const addPair = (left: number, right: number) => {
    if (left === right || norm(items[left].fornecedor) === norm(items[right].fornecedor)) return;
    const a = Math.min(left, right);
    const b = Math.max(left, right);
    candidates.add(`${a}:${b}`);
  };

  // Identificadores exactos são indexados separadamente por tipo.
  const identifierIndexes = [
    (item: T) => item.sku,
    (item: T) => item.codigoFabricante,
    (item: T) => item.ean,
  ];
  for (const getIdentifier of identifierIndexes) {
    const index = new Map<string, number[]>();
    items.forEach((item, itemIndex) => {
      const key = normalizeCrossMatchSku(getIdentifier(item));
      if (!key) return;
      if (!index.has(key)) index.set(key, []);
      index.get(key)!.push(itemIndex);
    });
    for (const indexes of index.values()) {
      for (let i = 0; i < indexes.length; i++) {
        for (let j = i + 1; j < indexes.length; j++) addPair(indexes[i], indexes[j]);
      }
    }
  }

  // A regra de semelhança exige pelo menos três tokens partilhados.
  // Indexar combinações de três tokens gera todos os pares elegíveis sem
  // percorrer indiscriminadamente todas as combinações de produtos.
  const tripleIndex = new Map<string, number[]>();
  items.forEach((item, itemIndex) => {
    const text = `${item.nome || ""} ${item.catalog?.title || ""}`;
    const tokens = [...productComparisonTokens(text)].sort();
    for (let a = 0; a < tokens.length - 2; a++) {
      for (let b = a + 1; b < tokens.length - 1; b++) {
        for (let c = b + 1; c < tokens.length; c++) {
          const key = `${tokens[a]}|${tokens[b]}|${tokens[c]}`;
          if (!tripleIndex.has(key)) tripleIndex.set(key, []);
          tripleIndex.get(key)!.push(itemIndex);
        }
      }
    }
  });
  const identityAnchors = items.map(item =>
    productIdentityAnchor(`${item.nome || ""} ${item.catalog?.title || ""}`),
  );
  for (const indexes of tripleIndex.values()) {
    for (let i = 0; i < indexes.length; i++) {
      for (let j = i + 1; j < indexes.length; j++) {
        const left = indexes[i], right = indexes[j];
        // Nomes parecidos só são candidatos quando começam pelo mesmo tipo de produto.
        // Correspondências por SKU/código/EAN continuam independentes desta regra.
        if (identityAnchors[left] && identityAnchors[left] === identityAnchors[right]) {
          addPair(left, right);
        }
      }
    }
  }

  return [...candidates]
    .map(key => key.split(":").map(Number) as [number, number])
    .sort((left, right) => left[0] - right[0] || left[1] - right[1]);
}
export function productSpecSignature(value: unknown): Set<string> {
  const source = norm(value).replace(/(\d)\s+(v|w|kg|mm|cm|pol|inch|l|litros?|pcs?|pecas?|unidades?|unid)\b/g, "$1$2");
  const specs = source.match(/\b\d+(?:[.,]\d+)?(?:x\d+(?:[.,]\d+)?)?(?:v|w|kg|g|mm|cm|m|psi|rpm|pol|inch|l|litros?|pcs?|pecas?|unidades?|unid)\b/g) || [];
  return new Set(specs.map(item => {
    const normalized = item.replace(/,/g, ".");
    const match = normalized.match(/^(\d+(?:\.\d+)?(?:x\d+(?:\.\d+)?)?)(.+)$/);
    if (!match) return normalized;
    const unit = match[2];
    const canonicalUnit = /^(pcs?|pecas?|unidades?|unid)$/.test(unit) ? "pcs" : /^litros?$/.test(unit) ? "l" : unit;
    return match[1] + canonicalUnit;
  }));
}
export function hasConflictingProductSpecs(left: Set<string>, right: Set<string>): boolean {
  if (!left.size || !right.size) return false;
  const dimensions = [
    { name: "voltage", units: ["v"] }, { name: "power", units: ["w"] },
    { name: "mass-kg", units: ["kg"] }, { name: "mass-g", units: ["g"] },
    { name: "length-mm", units: ["mm"] }, { name: "length-cm", units: ["cm"] },
    { name: "length-m", units: ["m"] }, { name: "pressure", units: ["psi"] },
    { name: "speed", units: ["rpm"] }, { name: "length-inch", units: ["pol", "inch"] },
    { name: "volume", units: ["l"] }, { name: "count", units: ["pcs"] },
  ];
  const getUnit = (value: string) => value.match(/(rpm|psi|inch|pol|pcs|kg|mm|cm|unidades?|unid|pecas?|litros?|v|w|g|m|l)$/)?.[1];
  const canonicalUnit = (unit: string | undefined) => !unit ? undefined : /^(unidades?|unid|pecas?)$/.test(unit) ? "pcs" : /^litros?$/.test(unit) ? "l" : unit;
  const getKind = (value: string) => { const unit = canonicalUnit(getUnit(value)); return dimensions.find(d => d.units.includes(unit || ""))?.name; };
  const leftKinds = [...left].map(getKind).filter(Boolean);
  const rightKinds = [...right].map(getKind).filter(Boolean);
  if (leftKinds.length && rightKinds.length && !leftKinds.some(kind => rightKinds.includes(kind))) return true;
  for (const dimension of dimensions) {
    const a = [...left].filter(value => getKind(value) === dimension.name);
    const b = [...right].filter(value => getKind(value) === dimension.name);
    if (a.length && b.length && !a.some(value => b.includes(value))) return true;
  }
  return false;
}

export function areProductClustersCompatible(left: Set<string>[], right: Set<string>[]): boolean {
  // A compatibilidade tem de valer entre todos os pares dos dois grupos.
  // Um produto sem especificações não pode servir de ponte entre variantes incompatíveis.
  for (const leftSpecs of left) {
    for (const rightSpecs of right) {
      if (hasConflictingProductSpecs(leftSpecs, rightSpecs)) return false;
    }
  }
  return true;
}


export default function ComprasChinaPage() {
  // O dashboard abre direto no pedido escolhido.
  const [params] = useSearchParams(), askedOrder = params.get("pedido");
  const [activeTab, setActiveTab] = useState(askedOrder ? "embarques" : "painel");
  useEffect(() => { if (askedOrder) setActiveTab("embarques"); }, [askedOrder]);
  const [search, setSearch] = useState("");
  const [supplierFilter, setSupplierFilter] = useState("all");
  const [empresaFilter, setEmpresaFilter] = useState("all");
  const [scheduleView, setScheduleView] = useState<"financeiro" | "logistica">("financeiro");
  const [selectedSupplier, setSelectedSupplier] = useState<string>("");
  const [productSearch, setProductSearch] = useState("");
  const [expandedProductSku, setExpandedProductSku] = useState<string | null>(null);
  const [expandedComparisonKey, setExpandedComparisonKey] = useState<string | null>(null);
  const [productSupplierFilter, setProductSupplierFilter] = useState("all");
  const [productMatchFilter, setProductMatchFilter] = useState<"all" | "catalogo" | "sem_catalogo" | "com_sku" | "sem_sku" | "divergencia">("all");
  const [productFilter, setProductFilter] = useState<"all" | "giro" | "sem_giro" | "sem_catalogo" | "sem_sku" | "com_foto" | "sem_foto" | "sem_estoque_vendeu" | "margem_negativa">("all");
  const [compSort, setCompSort] = useState<SortState>(null);
  const [recSort, setRecSort] = useState<SortState>(null);
  const [catSort, setCatSort] = useState<SortState>(null);
  const [issueSort, setIssueSort] = useState<SortState>(null);
  const [cronoSort, setCronoSort] = useState<SortState>(null);
  const [colSort, setColSort] = useState<{ key: string; dir: "asc" | "desc" } | null>(null);
  const [productSort, setProductSort] = useState<"giro90" | "valor_compra" | "valor_venda" | "ultima_venda">("giro90");
  const [usdBrl, setUsdBrl] = useState<number | null>(usdBrlCache?.rate ?? null);
  useEffect(() => {
    if (usdBrlCache && Date.now() - usdBrlCache.at < 30 * 60 * 1000) return;
    fetch("https://economia.awesomeapi.com.br/json/last/USD-BRL")
      .then(r => r.json())
      .then(j => { const r = parseFloat(j?.USDBRL?.bid); if (Number.isFinite(r) && r > 0) { usdBrlCache = { at: Date.now(), rate: r }; setUsdBrl(r); } })
      .catch(() => {});
  }, []);
  const [magentoImages, setMagentoImages] = useState<Record<string, string>>({});
  const [magentoImagesLoading, setMagentoImagesLoading] = useState(false);
  const [magentoImagesError, setMagentoImagesError] = useState<string | null>(null);
  const [comparisonWidths, setComparisonWidths] = useState([290, 190, 110, 120, 120, 110, 180]);
  const comparisonResize = useRef<{ index: number; startX: number; startWidth: number } | null>(null);
  const startComparisonResize = (event: PointerEvent<HTMLDivElement>, index: number) => {
    event.preventDefault();
    event.currentTarget.setPointerCapture(event.pointerId);
    comparisonResize.current = { index, startX: event.clientX, startWidth: comparisonWidths[index] };
  };
  const moveComparisonResize = (event: PointerEvent<HTMLDivElement>) => {
    const active = comparisonResize.current;
    if (!active) return;
    const next = [...comparisonWidths];
    next[active.index] = Math.max(75, Math.min(560, active.startWidth + event.clientX - active.startX));
    setComparisonWidths(next);
  };
  const stopComparisonResize = () => { comparisonResize.current = null; };

  const { data, loading, refreshing, refresh, error } = useCachedData<ComprasChinaData>(
    "compras_china_v7",
    loadComprasChina,
    { maxAgeMs: 2 * 60 * 1000 },
  );

  const cronograma = data?.cronograma || [];

  const catalogBySku = useMemo(
    () => buildUniqueCatalogSkuIndex(data?.catalog || [], normSku),
    [data?.catalog],
  );

  const catalogByExactSku = useMemo(
    () => buildUniqueCatalogSkuIndex(data?.catalog || [], normalizeCrossMatchSku),
    [data?.catalog],
  );

  const catalogByName = useMemo(
    () => buildUniqueCatalogNameIndex(data?.catalog || []),
    [data?.catalog],
  );

  // Vínculos manuais SKU fornecedor -> SKU do catálogo (validados por pessoa).
  const [skuLinks, setSkuLinks] = useState<Record<string, string>>({});
  const [linkTarget, setLinkTarget] = useState<{ sku: string; nome: string; codigoFabricante: string } | null>(null);
  const [linkQuery, setLinkQuery] = useState("");
  const [linkPick, setLinkPick] = useState<CatalogProduct | null>(null);
  const [linkSaving, setLinkSaving] = useState(false);
  useEffect(() => {
    try {
      const q = (supabase as any).from("compras_china_sku_links").select("supplier_sku,catalog_sku").limit(5000);
      Promise.resolve(q).then(({ data: rows, error }: any) => {
        if (error || !rows) return;
        const m: Record<string, string> = {};
        for (const r of rows) m[r.supplier_sku] = r.catalog_sku;
        setSkuLinks(m);
      }).catch(() => {});
    } catch { /* tabela/cliente indisponível: segue sem vínculos */ }
  }, []);

  const findCatalogProduct = useCallback((sku: unknown, name: unknown) => {
    const exactSku = normalizeCrossMatchSku(sku);
    const linked = exactSku ? skuLinks[exactSku] : undefined;
    if (linked) {
      const hit = findCatalogProductByUniqueSku(catalogByExactSku, normalizeCrossMatchSku(linked), normalizeCrossMatchSku);
      if (hit) return hit;
    }
    if (exactSku) {
      const exact = findCatalogProductByUniqueSku(catalogByExactSku, exactSku, normalizeCrossMatchSku);
      if (exact) return exact;
    }
    const normalizedSku = normSku(sku);
    if (normalizedSku) {
      const compatible = findCatalogProductByUniqueSku(catalogBySku, normalizedSku, normSku);
      if (compatible) return compatible;
    }
    const exactName = findCatalogProductByUniqueName(catalogByName, name);
    if (exactName) return exactName;
    return undefined;
  }, [catalogByExactSku, catalogBySku, catalogByName, skuLinks]);

  const filtered = useMemo(() => {
    const q = norm(search);
    return cronograma.filter((r) => {
      if (empresaFilter !== "all" && r.empresa !== empresaFilter) return false;
      if (supplierFilter !== "all" && norm(r.fornecedor) !== norm(supplierFilter)) return false;
      if (!q) return true;
      return [r.fornecedor, r.invoice, r.trade, r.status, r.consolidado, r.estadoPedido, r.numero].some((v) => norm(v).includes(q));
    });
  }, [cronograma, search, supplierFilter, empresaFilter]);

  const totals = useMemo(() => {
    const base = filtered;
    const sum = (fn: (r: CronogramaItem) => number | null) => base.reduce((s, r) => s + (fn(r) || 0), 0);
    const pend70 = base.filter((r) => (r.pag70Valor || 0) > 0 && /a pagar|pend|aguard|nao|não/i.test(r.pag70Status || "")).reduce((s, r) => s + (r.pag70Valor || 0), 0);
    return { count: base.length, valor: sum((r) => r.valorTotalUsd), pago30: sum((r) => r.pag30Valor), pago70: sum((r) => r.pag70Valor), frete: sum((r) => r.freteUsd), saldoHf: sum((r) => r.saldoHf), saldoHorus: sum((r) => r.saldoHorus), pend70 };
  }, [filtered]);

  const fornecedores = useMemo(() => Array.from(new Set(cronograma.map((r) => r.fornecedor).filter(Boolean))).sort((a, b) => a.localeCompare(b)), [cronograma]);

  // Flatten supplier items with enrichment
  const allItems = useMemo(() => {
    const out: Array<{
      fornecedor: string; quote: string; invoice: string; trade: string; embarque: string; previsao: string; chegada: string; sized?: boolean;
      sku: string; skuNorm: string; codigoFabricante: string; ean: string; nome: string; qty: number | null; unit: number | null; costTaxUsd: number | null; currency: "USD" | "BRL" | "EUR" | "CNY"; total: number | null; currencyConflict: boolean; cbm: number | null; kg: number | null; size: number | null; lineCbm: number | null;
      photo: string; catalog?: CatalogProduct; sales?: SalesAgg; inventory?: InventoryInfo;
    }> = [];
    for (const s of data?.suppliers || []) {
      for (const q of s.quotes) {
        for (const it of q.items) {
          const sku = getItemSku(it);
          const codigoFabricante = getItemManufacturerCode(it);
          const ean = getItemEan(it);
          const skuNorm = normalizeInventorySku(sku);
          const nome = getItemName(it);
          const cat = findCatalogProduct(sku, nome);
          const sales = skuNorm ? data?.salesBySku?.[skuNorm] : undefined;
          out.push({
            fornecedor: s.name, quote: q.quote, invoice: q.invoice, trade: q.trade,
            embarque: q.embarqueChina, previsao: q.previsaoNavio, chegada: q.chegadaGalpao || "",
            sku, skuNorm, codigoFabricante, ean, nome, qty: getItemQty(it), unit: getItemUnit(it), costTaxUsd: getItemCostWithTaxUsd(it), currency: getItemCurrency(it), total: getItemTotal(it), currencyConflict: hasItemCurrencyConflict(it), cbm: getItemMeasure(it, /cbm|m3|cubagem/, 20), size: volumeIn(Object.values(it).join(" \n ")), lineCbm: decimal(getCellByHeaderIncludes(it, ["CBM TOTAL", "CBM"], [/unit|\bun\b/])), kg: getItemMeasure(it, /peso|weight|\bkg\b/, 20000),
            photo: getItemPhoto(it) || cat?.image || "",
            catalog: cat, sales, inventory: sku ? data?.inventoryBySku?.[normalizeInventorySku(sku)] : undefined,
          });
        }
        if (q.items.length) fillSizes(out.slice(-q.items.length), q);
      }
    }
    return out;
  }, [data?.suppliers, findCatalogProduct, data?.salesBySku, data?.inventoryBySku]);

  const currencyConflictCount = allItems.filter(item => item.currencyConflict).length;

  // Alerta "vai faltar antes do navio chegar": só lê estoque, vendas 90d e previsão do navio (não altera cálculos).
  const [stockoutBuffer, setStockoutBuffer] = useState<number>(() => { try { const v = Number(localStorage.getItem("cc_stockout_buffer")); return v >= 0 && v <= 90 && localStorage.getItem("cc_stockout_buffer") !== null ? v : 20; } catch { return 20; } });
  // Demanda reprimida: clientes esperando o produto na lista de espera do WhatsApp (só leitura).
  const [waitlistBySku, setWaitlistBySku] = useState<Record<string, number>>({});
  useEffect(() => {
    let alive = true;
    void (async () => {
      try {
        const { data } = await (supabase as any).from("whatsapp_product_waitlist").select("sku").eq("status", "waiting").limit(2000);
        if (!alive) return;
        const m: Record<string, number> = {};
        for (const r of (data || []) as { sku: string }[]) { const k = normalizeInventorySku(r.sku); if (k) m[k] = (m[k] || 0) + 1; }
        setWaitlistBySku(m);
      } catch { /* tabela ainda não criada: sem lista de espera */ }
    })();
    return () => { alive = false; };
  }, []);
  const shipmentRows = useMemo(() => cronograma.map((r) => r.raw), [cronograma]);
  const shipmentItems = useMemo(() => allItems.map((i) => ({ ...i, stock: i.inventory?.qty ?? null, price: i.catalog?.priceCheio ?? null })), [allItems]);
  const arrived = useMemo(() => {
    const m = new Map<string, string>();
    const orders: { ref: string; at: string }[] = [];
    // "DATONG 7" no cronograma é o 7º pedido da aba DATONG. O número da linha não serve: é só uma contagem.
    for (const r of cronograma) { if (!r.chegadaGalpao) continue; if (r.invoice) m.set(norm(r.invoice), r.chegadaGalpao); orders.push({ ref: r.fornecedor, at: r.chegadaGalpao }); }
    return (i: { chegada: string; invoice: string; quote: string; fornecedor: string }) => i.chegada || (i.invoice && m.get(norm(i.invoice))) || orders.find((o) => sameOrder(o.ref, i.fornecedor, i.quote))?.at || "";
  }, [cronograma]);
  // Produtos comprados na China com o que está a caminho, para o plano de compra (só leitura).
  const chinaProducts = useMemo(() => {
    const m = new Map<string, ChinaProduct>();
    for (const i of allItems) {
      if (!i.skuNorm) continue;
      const p = m.get(i.skuNorm) ?? { sku: i.skuNorm, name: i.catalog?.title || i.nome || i.skuNorm, supplier: i.fornecedor, stock: i.inventory?.qty ?? null, unitUsd: null, price: i.catalog?.priceCheio ?? null, priceVista: i.catalog?.priceCheio ? i.catalog.priceVista ?? null : null, coming: [], cbm: null, kg: null };
      if (i.cbm && (!i.sized || !p.cbm || p.sized)) { p.cbm = i.cbm; p.sized = !!i.sized; } if (i.kg) p.kg = i.kg;
      if (i.unit && i.currency === "USD" && !i.currencyConflict) p.unitUsd = i.unit;
      if (i.qty && !arrived(i)) p.coming.push({ eta: parseBrDate(i.previsao), qty: i.qty });
      m.set(i.skuNorm, p);
    }
    return [...m.values()];
  }, [allItems, arrived]);
  // Lotes que já chegaram, para ligar as devoluções à compra de origem.
  const arrivedLots = useMemo((): Lot[] => allItems.flatMap((i) => {
    const d = parseBrDate(arrived(i)); if (!i.skuNorm || !d) return [];
    return [{ sku: i.skuNorm, name: i.catalog?.title || i.nome || i.skuNorm, supplier: i.fornecedor, order: i.invoice || i.quote, arrived: `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`, qty: i.qty || 0 }];
  }), [allItems, arrived]);
  // Tudo o que o resultado por contêiner precisa, tirado do que já foi lido. Nada é gravado na planilha.
  const boxData = useMemo(() => {
    const all = allItems.flatMap((i) => {
      if (!i.skuNorm || !i.qty) return [];
      const r = cronograma.find((x) => sameOrder(x.fornecedor, i.fornecedor, i.quote)), a = okRate(r?.pag30Dolar), b = okRate(r?.pag70Dolar), d = parseBrDate(arrived(i)), unitUsd = i.currency === "USD" && !i.currencyConflict && i.unit ? i.unit : null;
      // "Com imposto" menor que a fábrica ou mais de 5 vezes maior é outra conta na mesma coluna: não usa.
      const taxedUsd = i.costTaxUsd && (!unitUsd || (i.costTaxUsd >= unitUsd && i.costTaxUsd <= unitUsd * 5)) ? i.costTaxUsd : null;
      return [{ order: `${i.fornecedor}|${i.quote}`, quote: i.quote, ref: r?.fornecedor || `${i.fornecedor} ${i.quote}`, supplier: i.fornecedor, sku: i.skuNorm, name: i.catalog?.title || i.nome || i.skuNorm, qty: i.qty, unitUsd, taxedUsd, rate: a && b ? a * 0.3 + b * 0.7 : b || a,
        arrived: d ? `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}` : "" }];
    });
    return {
      lines: all.filter((l) => l.arrived), way: all.filter((l) => !l.arrived), ships: readShipments(shipmentRows).list,
      stock: new Map(Object.entries(data?.inventoryBySku || {}).flatMap(([k, v]): [string, number][] => (v.qty === null ? [] : [[k, Math.max(0, v.qty)]]))),
      price: new Map(allItems.flatMap((i): [string, number][] => { const p = i.catalog?.priceVista ?? i.catalog?.price; return i.skuNorm && p ? [[i.skuNorm, p]] : []; })),
      bought: (data?.purchases || []).flatMap((p) => (p.unitBrl && p.purchaseDate ? [{ sku: normalizeInventorySku(p.sku), date: p.purchaseDate.slice(0, 10), unit: p.unitBrl }] : [])),
    };
  }, [allItems, arrived, cronograma, shipmentRows, data?.inventoryBySku, data?.purchases]);
  const lotUnits = useMemo(() => new Map(chinaProducts.flatMap((p): [string, number][] => (p.unitUsd ? [[p.sku, p.unitUsd]] : []))), [chinaProducts]);
  const stockoutRisks = useMemo(() => {
    return computeStockoutRisks(allItems.filter(i => i.skuNorm).map(i => ({
      sku: i.skuNorm, nome: i.catalog?.title || i.nome, fornecedor: i.fornecedor, quote: i.quote, previsao: i.previsao,
      chegadaGalpao: arrived(i),
      qtyComing: i.qty, stock: i.inventory?.qty ?? null, qty90: i.sales ? i.sales.qty90 : null,
    })), { bufferDays: stockoutBuffer });
  }, [allItems, arrived, stockoutBuffer]);

  // Comparação entre fornecedores: códigos exactos OU nomes suficientemente semelhantes.
  // SKU/código diferente não elimina um possível produto equivalente.
  const similarGroups = useMemo(() => {
    // Linhas em que preço unitário e total declaram moedas diferentes não podem
    // participar do cruzamento, mesmo que o preço unitário isolado pareça válido.
    const items = allItems.filter(item => !item.currencyConflict);
    const parent = items.map((_, index) => index);
    // Um grupo de comparação nunca pode conter dois registos do mesmo fornecedor.
    // Isto impede que uma correspondência indirecta (A≈B e B≈C) una produtos
    // diferentes do fornecedor B no mesmo grupo.
    const clusterSuppliers = items.map(item => new Set([norm(item.fornecedor)]));
    const clusterMembers = items.map((_, index) => new Set([index]));
    const reasons = new Map<string, Set<string>>();
    const find = (value: number): number => {
      let root = value;
      while (parent[root] !== root) root = parent[root];
      while (parent[value] !== value) { const next = parent[value]; parent[value] = root; value = next; }
      return root;
    };
    const join = (a: number, b: number, reason: string) => {
      const ra = find(a), rb = find(b);
      if (ra === rb) return;
      const leftSuppliers = clusterSuppliers[ra];
      const rightSuppliers = clusterSuppliers[rb];
      // Não permitir grupos com mais de um produto do mesmo fornecedor.
      for (const supplier of leftSuppliers) {
        if (rightSuppliers.has(supplier)) return;
      }
      const leftSpecs = Array.from(clusterMembers[ra], index => specSets[index]);
      const rightSpecs = Array.from(clusterMembers[rb], index => specSets[index]);
      if (!areProductClustersCompatible(leftSpecs, rightSpecs)) return;
      parent[rb] = ra;
      for (const supplier of rightSuppliers) leftSuppliers.add(supplier);
      for (const index of clusterMembers[rb]) clusterMembers[ra].add(index);
      const key = [Math.min(a, b), Math.max(a, b)].join(":");
      if (!reasons.has(key)) reasons.set(key, new Set());
      reasons.get(key)!.add(reason);
    };
    const productTexts = items.map(item => `${item.nome || ""} ${item.catalog?.title || ""}`);
    const tokenSets = productTexts.map(productComparisonTokens);
    const specSets = productTexts.map(productSpecSignature);
    const candidatePairs = buildProductComparisonCandidates(items);
    for (const [a, b] of candidatePairs) {
        const exactMatch = getExactProductCodeMatch(items[a], items[b]);
        // Só compara identificadores da mesma natureza: SKU com SKU,
        // código do fabricante com código do fabricante e EAN com EAN.
        // Mesmo código não basta quando a descrição indica variantes incompatíveis.
        if (exactMatch) {
          if (!hasConflictingProductSpecs(specSets[a], specSets[b])) join(a, b, exactMatch);
          continue;
        }
        const left = tokenSets[a], right = tokenSets[b];
        if (left.size < 3 || right.size < 3) continue;
        if (hasConflictingProductSpecs(specSets[a], specSets[b])) continue;
        let shared = 0;
        for (const token of left) if (right.has(token)) shared++;
        const smaller = Math.min(left.size, right.size);
        const union = left.size + right.size - shared;
        const jaccard = union ? shared / union : 0;
        const containment = smaller ? shared / smaller : 0;
        if (shared >= 3 && (jaccard >= 0.65 || (containment >= 0.85 && shared >= 4))) {
          join(a, b, "Nome semelhante");
        }
    }
    const clusters = new Map<number, number[]>();
    items.forEach((_, index) => {
      const root = find(index);
      if (!clusters.has(root)) clusters.set(root, []);
      clusters.get(root)!.push(index);
    });
    const groups = Array.from(clusters.values()).map(indices => {
      const groupItems = indices.map(index => items[index]);
      const suppliers = Array.from(new Set(groupItems.map(item => item.fornecedor)));
      const pricedItems = groupItems.filter(item => item.unit !== null && item.unit > 0);
      const currencyComparisons = summarizeSupplierPrices(pricedItems);
      const currencies = currencyComparisons.map(item => item.currency);
      const mixedCurrencies = currencies.length > 1;
      const currency = currencies[0] || "USD";
      // Nunca comparar numericamente moedas diferentes sem uma taxa de câmbio validada.
      const singleCurrency = !mixedCurrencies ? currencyComparisons[0] : undefined;
      const min = singleCurrency?.min ?? null;
      const max = singleCurrency?.max ?? null;
      const avg = singleCurrency?.weightedAverage ?? null;
      const variationPct = min !== null && max !== null && min > 0 ? ((max - min) / min) * 100 : null;
      const totalQty = groupItems.reduce((sum, item) => sum + (item.qty || 0), 0);
      const sample = groupItems[0];
      const indexSet = new Set(indices);
      const matchTypes = new Set<string>();
      for (const [pair, pairReasons] of reasons) {
        const [a, b] = pair.split(":").map(Number);
        if (indexSet.has(a) && indexSet.has(b)) pairReasons.forEach(reason => matchTypes.add(reason));
      }
      return { key: `similar:${indices.join("-")}`, items: groupItems, suppliers, min, max, avg, variationPct, currency, mixedCurrencies, currencyComparisons, totalQty, sample, matchTypes: Array.from(matchTypes) };
    }).filter(group => group.suppliers.length > 1 && group.items.length > 1)
      .sort((a, b) => (b.suppliers.length - a.suppliers.length) || (b.variationPct - a.variationPct) || (b.totalQty - a.totalQty));
    return groups.slice(0, 120);
  }, [allItems]);


  // Nota dos fornecedores: datas da aba IMPORTAÇÕES, preços já comparados acima e vendas por SKU.
  const scoreShipments = useMemo(() => cronograma.map((r) => ({ supplier: r.fornecedor, order: r.numero || r.fornecedor, paid: r.pag30Status, shipped: r.embarqueChina, arrived: r.chegadaGalpao })), [cronograma]);
  const scorePrices = useMemo(() => similarGroups.map((g) => ({ currency: g.currency, mixed: g.mixedCurrencies, items: g.items.map((i) => ({ supplier: i.fornecedor, unit: i.unit })) })), [similarGroups]);
  const scoreProducts = useMemo(() => allItems.map((i) => ({ supplier: i.fornecedor, sku: i.sales ? i.sales.sku : "", sold: i.sales?.qty365 || 0 })), [allItems]);

  useEffect(() => {
    let cancelled = false;
    // Um único carregador abastece tanto o cruzamento como a aba Por fornecedor.
    // Evita duas consultas Magento para os mesmos SKUs.
    const skuList = Array.from(new Set(
      [...allItems.map(item => normalizeCrossMatchSku(item.sku)), ...Object.values(skuLinks).map(normalizeCrossMatchSku)].filter(Boolean)
    ));
    if (!skuList.length) {
      setMagentoImages({});
      setMagentoImagesLoading(false);
      setMagentoImagesError(null);
      return;
    }

    const loadMagentoImages = async () => {
      setMagentoImagesLoading(true);
      setMagentoImagesError(null);
      const images: Record<string, string> = {};
      const batches = Array.from({ length: Math.ceil(skuList.length / 50) }, (_, index) =>
        skuList.slice(index * 50, (index + 1) * 50)
      );
      let nextBatch = 0;
      let failedBatches = 0;

      // A função Magento recebe até 50 SKUs por chamada. Limita a concorrência
      // para não sobrecarregar a API quando a planilha contém muitos produtos.
      const worker = async () => {
        while (!cancelled) {
          const batchIndex = nextBatch++;
          if (batchIndex >= batches.length) return;
          try {
            const cacheKey = batches[batchIndex].join(",");
            const cached = magentoBatchCache.get(cacheKey);
            let result: any; let invokeError: any = null;
            if (cached && Date.now() - cached.at < 30 * 60 * 1000) {
              result = cached.result;
            } else {
              const resp = await supabase.functions.invoke("magento-products", {
                body: { sku_list: batches[batchIndex], page: 1, pageSize: 50 },
              });
              result = resp.data; invokeError = resp.error;
              if (!invokeError && result && result.success !== false && !result.error && Array.isArray(result.products)) {
                magentoBatchCache.set(cacheKey, { at: Date.now(), result });
              }
            }
            if (invokeError || !result || result.success === false || result.error || !Array.isArray(result.products)) {
              failedBatches += 1;
              continue;
            }
            Object.assign(images, buildMagentoImageMap(result.products));
          } catch (error) {
            failedBatches += 1;
            console.warn("Falha ao carregar imagens Magento para um lote de SKUs:", error);
          }
        }
      };

      await Promise.all(Array.from({ length: Math.min(3, batches.length) }, worker));
      if (!cancelled) {
        setMagentoImages(images);
        if (failedBatches) setMagentoImagesError("Algumas imagens não puderam ser consultadas no Magento.");
        setMagentoImagesLoading(false);
      }
    };

    void loadMagentoImages();
    return () => { cancelled = true; };
  }, [allItems, skuLinks]);
  // Alerts / issues
  const issues = useMemo(() => {
    const list: Array<{ tipo: string; severidade: "alta" | "media" | "baixa"; fornecedor: string; detalhe: string; ref: string }> = [];
    const today = Date.now();
    for (const r of cronograma) {
      const ref = `${r.numero ? `#${r.numero} ` : ""}${r.fornecedor}`;
      if ((r.valorTotalUsd || 0) > 0 && (r.pag70Valor || 0) === 0 && (r.pag30Valor || 0) > 0) list.push({ tipo: "Pagamento 70% ausente", severidade: "media", fornecedor: r.fornecedor, detalhe: "Tem 30% mas não há registro de 70%.", ref });
      if (/a pagar|pend|aguard/i.test(r.pag70Status || "") && (r.pag70Valor || 0) > 0) list.push({ tipo: "70% pendente", severidade: "alta", fornecedor: r.fornecedor, detalhe: `Saldo 70% pendente: ${money(r.pag70Valor)}.`, ref });
      if (!r.invoice) list.push({ tipo: "Sem invoice", severidade: "media", fornecedor: r.fornecedor, detalhe: "Pedido sem número de invoice.", ref });
      if (!r.embarqueChina && !r.previsaoNavio && (r.valorTotalUsd || 0) > 0) list.push({ tipo: "Sem datas logísticas", severidade: "media", fornecedor: r.fornecedor, detalhe: "Sem embarque/previsão de navio.", ref });
      const prevTs = dateToTs(r.previsaoNavio);
      if (prevTs && prevTs < today - 7 * 86400000 && !r.chegadaGalpao) list.push({ tipo: "Atraso provável", severidade: "alta", fornecedor: r.fornecedor, detalhe: `Previsão ${r.previsaoNavio} passou e sem chegada no galpão.`, ref });
      if (!r.trade && (r.valorTotalUsd || 0) > 1000) list.push({ tipo: "Sem trade/termo", severidade: "baixa", fornecedor: r.fornecedor, detalhe: "Pedido de valor relevante sem trade definido.", ref });
      if ((r.valorTotalUsd || 0) <= 0) list.push({ tipo: "Valor zerado", severidade: "baixa", fornecedor: r.fornecedor, detalhe: "Registro sem valor total USD.", ref });
    }
    // duplicates by invoice
    const byInv = new Map<string, CronogramaItem[]>();
    for (const r of cronograma) { const k = norm(r.invoice); if (!k || k.length < 4) continue; if (!byInv.has(k)) byInv.set(k, []); byInv.get(k)!.push(r); }
    for (const [inv, rows] of byInv) { if (rows.length > 1) list.push({ tipo: "Invoice duplicada", severidade: "media", fornecedor: rows[0].fornecedor, detalhe: `Invoice "${rows[0].invoice}" aparece em ${rows.length} registros.`, ref: inv }); }
    // items without SKU
    let noSku = 0; for (const it of allItems) if (!it.skuNorm && it.nome) noSku++;
    if (noSku > 0) list.push({ tipo: "Itens sem SKU/código", severidade: "media", fornecedor: "Geral", detalhe: `${noSku} itens de fornecedor sem SKU/código vinculado.`, ref: "catalogo" });
    return list;
  }, [cronograma, allItems]);

  // CEO metrics
  const ceo = useMemo(() => {
    const total = cronograma.reduce((s, r) => s + (r.valorTotalUsd || 0), 0);
    const saldoHf = cronograma.reduce((s, r) => s + (r.saldoHf || 0), 0);
    const saldoHorus = cronograma.reduce((s, r) => s + (r.saldoHorus || 0), 0);
    const pend70 = cronograma.filter(r => /a pagar|pend|aguard/i.test(r.pag70Status || "")).reduce((s, r) => s + (r.pag70Valor || 0), 0);
    const emTransito = cronograma.filter(r => /transito|embar|navio/i.test(norm(`${r.status} ${r.estadoPedido}`))).length;
    const emProducao = cronograma.filter(r => /produc|fabric/i.test(norm(`${r.status} ${r.estadoPedido}`))).length;
    const concluidos = cronograma.filter(r => /entreg|conclu|chegou|galpao ok/i.test(norm(`${r.status} ${r.estadoPedido}`))).length;
    const alertasAltos = issues.filter(i => i.severidade === "alta").length;
    // monthly
    const byMonth = new Map<string, number>();
    for (const r of cronograma) {
      const mk = monthKeyFromDate(r.embarqueChina) || monthKeyFromDate(r.previsaoNavio) || monthKeyFromDate(r.pag30Status);
      if (!mk) continue;
      byMonth.set(mk, (byMonth.get(mk) || 0) + (r.valorTotalUsd || 0));
    }
    const monthly = Array.from(byMonth.entries()).sort((a,b)=>a[0].localeCompare(b[0])).slice(-12);
    // top suppliers
    const bySup = new Map<string, { valor: number; pedidos: number }>();
    for (const r of cronograma) { const k = r.fornecedor || "(sem)"; const e = bySup.get(k) || { valor: 0, pedidos: 0 }; e.valor += r.valorTotalUsd || 0; e.pedidos++; bySup.set(k, e); }
    const topSuppliers = Array.from(bySup.entries()).map(([name,v]) => ({ name, ...v })).sort((a,b)=>b.valor-a.valor).slice(0,10);
    // Cost totals breakdown (from cronograma items)
    const factoryCost = cronograma.reduce((s, r) => s + (r.factoryCost || 0), 0);
    const freightUsd = cronograma.reduce((s, r) => s + (r.freteUsd || 0), 0);
    const taxes = cronograma.reduce((s, r) => s + (parseNumber(r.impostos) || 0), 0);
    const otherCosts = cronograma.reduce((s, r) => s + (r.otherCosts || 0), 0);
    return { total, saldoHf, saldoHorus, pend70, emTransito, emProducao, concluidos, alertasAltos, monthly, topSuppliers, factoryCost, freightUsd, taxes, otherCosts };
  }, [cronograma, issues]);

  const hasPhoto = (it: any) => !!((it.photo ? it.photo : "") || it.catalog?.image || it.photo || magentoImages[normalizeCrossMatchSku(it.sku)] || magentoImages[normalizeCrossMatchSku(skuLinks[normalizeCrossMatchSku(it.sku)] || "")]);
  const marginOf = (it: any): number | null => {
    const venda = it.catalog?.priceVista ?? it.catalog?.price ?? null;
    const custo = it.costTaxUsd && usdBrl ? it.costTaxUsd * usdBrl : null;
    return venda && custo ? ((venda - custo) / venda) * 100 : null;
  };
  const productResults = useMemo(() => {
    const q = norm(productSearch);
    let list = allItems.filter(it => {
      if (productSupplierFilter !== "all" && norm(it.fornecedor) !== norm(productSupplierFilter)) return false;
      if (productMatchFilter === "catalogo" && !it.catalog) return false;
      if (productMatchFilter === "sem_catalogo" && it.catalog) return false;
      if (productMatchFilter === "com_sku" && !it.skuNorm) return false;
      if (productMatchFilter === "sem_sku" && it.skuNorm) return false;
      if (productMatchFilter === "divergencia" && !(it.catalog && normalizeCrossMatchSku(it.sku) && normalizeCrossMatchSku(it.sku) !== normalizeCrossMatchSku(it.catalog.sku))) return false;
      if (q && ![it.sku, it.codigoFabricante, it.ean, it.nome, it.fornecedor, it.invoice, it.quote, it.catalog?.title, it.catalog?.brand, ...Object.values(it).filter(value => typeof value === "string")].some(v => norm(v).includes(q))) return false;
      if (productFilter === "giro") return (it.sales?.qty90 || 0) >= 5;
      if (productFilter === "sem_giro") return !it.sales || (it.sales.qty365 === 0);
      if (productFilter === "sem_catalogo") return !it.catalog;
      if (productFilter === "sem_sku") return !it.skuNorm;
      if (productFilter === "com_foto") return hasPhoto(it);
      if (productFilter === "sem_foto") return !hasPhoto(it);
      if (productFilter === "sem_estoque_vendeu") return (it.inventory?.qty ?? 0) <= 0 && (it.sales?.qty365 || 0) >= 10;
      if (productFilter === "margem_negativa") { const m = marginOf(it); return m !== null && m < 0; }
      return true;
    });
    if (colSort) {
      const val = (it: any): number | string | null => {
        switch (colSort.key) {
          case "produto": return norm(it.catalog?.title || it.nome);
          case "sku": return norm(it.sku);
          case "fornecedor": return norm(it.fornecedor);
          case "qtd": return it.qty;
          case "unit": return it.unit;
          case "custo": return it.costTaxUsd;
          case "total": return it.total;
          case "importacoes": return allItems.filter(o => o.skuNorm && o.skuNorm === it.skuNorm).reduce((sum, o) => sum + (o.qty || 0), 0);
          case "embarque": return it.embarque || it.previsao || "";
          case "stock": return it.inventory?.qty ?? null;
          case "venda": return it.catalog?.priceVista ?? it.catalog?.price ?? null;
          case "margem": return marginOf(it);
          case "v30": return it.sales?.qty30 ?? 0;
          case "v60": return it.sales?.qty60 ?? 0;
          case "v90": return it.sales?.qty90 ?? 0;
          case "v180": return it.sales?.qty180 ?? 0;
          case "v365": return it.sales?.qty365 ?? 0;
          case "vxc": { const c = allItems.filter(o => o.skuNorm && o.skuNorm === it.skuNorm).reduce((sum, o) => sum + (o.qty || 0), 0); const e = it.inventory?.qty ?? null; return c > 0 && e !== null ? Math.max(0, c - e) / c : null; }
          case "ultima": return it.sales?.ultimaVenda || "";
          default: return null;
        }
      };
      const dir = colSort.dir === "asc" ? 1 : -1;
      return [...list].sort((a, b) => {
        const x = val(a), y = val(b);
        if (x === null && y === null) return 0;
        if (x === null) return 1;
        if (y === null) return -1;
        return (typeof x === "string" || typeof y === "string" ? String(x).localeCompare(String(y), "pt") : (x as number) - (y as number)) * dir;
      });
    }
    list = [...list].sort((a,b) => {
      if (productSort === "valor_compra") return (b.total || 0) - (a.total || 0);
      if (productSort === "valor_venda") return (b.sales?.valor90 || 0) - (a.sales?.valor90 || 0);
      if (productSort === "ultima_venda") return (b.sales?.ultimaVenda || "").localeCompare(a.sales?.ultimaVenda || "");
      return (b.sales?.qty90 || 0) - (a.sales?.qty90 || 0);
    });
    return list;
  }, [allItems, productSearch, productFilter, productSort, productSupplierFilter, productMatchFilter, colSort, magentoImages, skuLinks, usdBrl]);

  const crossMatchSummary = useMemo(() => {
    const catalog = data?.catalog || [];
    // O cruzamento com o catálogo é exclusivamente por SKU real. Código de fabricante
    // e EAN permanecem identificadores próprios e nunca são tratados como SKU.
    const supplierSkus = new Set(allItems.map(item => normalizeCrossMatchSku(item.sku)).filter(Boolean));
    const catalogSkuIndex = buildUniqueCatalogSkuIndex(catalog, normalizeCrossMatchSku);
    const catalogSkus = new Set(catalog.map(item => normalizeCrossMatchSku(item.sku)).filter(Boolean));
    const matchedSkus = [...supplierSkus].filter(sku => !!findCatalogProductByUniqueSku(catalogSkuIndex, sku, normalizeCrossMatchSku));
    const ambiguousSkus = [...supplierSkus].filter(sku => catalogSkuIndex.has(sku) && !catalogSkuIndex.get(sku));
    const missingSkus = [...supplierSkus].filter(sku => !catalogSkuIndex.has(sku));
    // Contabiliza o stock uma única vez por SKU de compra, mesmo que apareça
    // em várias quotes/fornecedores. Só conta quantidades realmente conhecidas.
    const purchaseStockBySku = new Map<string, number>();
    const matchedWithoutStock = new Set<string>();
    const matchedOutOfStock = new Set<string>();
    for (const item of allItems) {
      const sku = normalizeCrossMatchSku(item.sku);
      if (!sku || !findCatalogProductByUniqueSku(catalogSkuIndex, sku, normalizeCrossMatchSku)) continue;
      const inventory = item.inventory;
      if (inventory?.qty === null || inventory?.qty === undefined || !Number.isFinite(inventory.qty)) {
        matchedWithoutStock.add(sku);
        continue;
      }
      if (inventory.qty <= 0 || inventory.isInStock === false) matchedOutOfStock.add(sku);
      if (!purchaseStockBySku.has(sku)) purchaseStockBySku.set(sku, inventory.qty);
    }
    const catalogOnly = catalog
      .filter(item => {
        const sku = normalizeCrossMatchSku(item.sku);
        return !!sku && !supplierSkus.has(sku);
      })
      .map(item => {
        const exactKey = normalizeInventorySku(item.sku);
        return {
          ...item,
          sales: data?.salesBySku?.[exactKey],
          inventory: data?.inventoryBySku?.[normalizeInventorySku(item.sku)],
          fiscal: data?.fiscalBySku?.[exactKey],
        };
      })
      .sort((a, b) => (b.sales?.qty90 || 0) - (a.sales?.qty90 || 0));
    return {
      catalogCount: catalogSkus.size,
      supplierCount: supplierSkus.size,
      matchedCount: matchedSkus.length,
      missingSkuCount: missingSkus.length,
      ambiguousSkuCount: ambiguousSkus.length,
      withoutSkuCount: allItems.filter(item => !normalizeCrossMatchSku(item.sku)).length,
      matchedWithoutStockCount: matchedWithoutStock.size,
      matchedOutOfStockCount: matchedOutOfStock.size,
      purchaseStockCount: purchaseStockBySku.size,
      purchaseStockQty: [...purchaseStockBySku.values()].reduce((total, qty) => total + qty, 0),
      catalogOnly,
      purchaseOnlyCount: allItems.filter(item => {
        const sku = normalizeCrossMatchSku(item.sku);
        return !!sku && !catalogSkus.has(sku);
      }).length,
      salesMatchedCount: countUniqueSkuMatches(allItems, item => (item.sales?.qty365 || 0) > 0),
      fiscalMatchedCount: countUniqueSkuMatches(allItems, item => !!item.skuNorm && !!data?.fiscalBySku?.[item.skuNorm]),
      inventoryMatchedCount: countUniqueSkuMatches(allItems, item => {
        const inventory = data?.inventoryBySku?.[normalizeInventorySku(item.sku)];
        return inventory?.qty !== null && inventory?.qty !== undefined;
      }),
    };
  }, [allItems, data?.catalog, data?.salesBySku, data?.inventoryBySku, data?.fiscalBySku]);

  const recompras = useMemo(() => {
    // SKUs com giro nos últimos 90d que aparecem no catálogo/sistema, ordenados por giro.
    const map = new Map<string, { sku: string; nome: string; image: string; qty90: number; qty365: number; ultimaVenda: string; compradoUsd: number; ultimaCompra: string; fornecedores: Set<string> }>();
    for (const it of allItems) {
      const k = it.skuNorm;
      if (!k) continue;
      const e = map.get(k) || { sku: it.sku || k, nome: it.catalog?.title || it.nome || k, image: it.catalog?.image || it.photo || "", qty90: it.sales?.qty90 || 0, qty365: it.sales?.qty365 || 0, ultimaVenda: it.sales?.ultimaVenda || "", compradoUsd: 0, ultimaCompra: "", fornecedores: new Set<string>() };
      e.compradoUsd += it.total || 0;
      e.fornecedores.add(it.fornecedor);
      if (!e.image && (it.catalog?.image || it.photo)) e.image = it.catalog?.image || it.photo;
      if (!e.nome || e.nome === k) e.nome = it.catalog?.title || it.nome || e.nome;
      const dt = it.embarque || it.previsao || "";
      if (dt && dt > e.ultimaCompra) e.ultimaCompra = dt;
      map.set(k, e);
    }

    // Completa a tabela com SKUs que existem no catálogo/stock/vendas,
    // mesmo quando ainda não aparecem nas folhas de fornecedores.
    const catalogBySku = new Map<string, CatalogProduct>();
    for (const product of data?.catalog || []) {
      const key = normalizeInventorySku(product.sku);
      if (key && !catalogBySku.has(key)) catalogBySku.set(key, product);
    }
    const candidateKeys = new Set([
      ...Object.keys(data?.salesBySku || {}),
      ...Object.keys(data?.inventoryBySku || {}),
    ].map(normalizeInventorySku).filter(Boolean));
    for (const key of candidateKeys) {
      if (map.has(key)) continue;
      const sales = data?.salesBySku?.[key];
      const stock = data?.inventoryBySku?.[key]?.qty;
      const lowKnownStock = stock !== null && stock !== undefined && Number.isFinite(stock) && stock < 20;
      const qty90 = sales?.qty90 || 0;
      if (qty90 < 3 && !lowKnownStock) continue;
      const product = catalogBySku.get(key);
      map.set(key, {
        sku: product?.sku || data?.inventoryBySku?.[key]?.sku || sales?.sku || key,
        nome: product?.title || key,
        image: product?.image || "",
        qty90,
        qty365: sales?.qty365 || 0,
        ultimaVenda: sales?.ultimaVenda || "",
        compradoUsd: 0,
        ultimaCompra: "",
        fornecedores: new Set<string>(),
      });
    }
    return Array.from(map.values())
      .filter(x => {
        const stock = data?.inventoryBySku?.[normalizeInventorySku(x.sku)]?.qty;
        return x.qty90 >= 3 || (stock !== null && stock !== undefined && Number.isFinite(stock) && stock < 20);
      })
      .sort((a,b)=> b.qty90 - a.qty90)
      .slice(0, 20);
  }, [allItems, data?.inventoryBySku, data?.salesBySku, data?.catalog]);

  const activeSupplier = useMemo(() => {
    const list = data?.suppliers || [];
    if (!list.length) return null;
    return list.find((s) => s.name === selectedSupplier) || list[0];
  }, [data?.suppliers, selectedSupplier]);
  const priceAnalysis = useMemo(
    () => buildPurchasePriceAnalysis(allItems.filter(item => !item.currencyConflict), data?.purchases || []),
    [allItems, data?.purchases],
  );
  const priceComparisons = useMemo(
    () => priceAnalysis.filter(item => item.supplierCount > 1),
    [priceAnalysis],
  );
  const topSupplierSpend = useMemo(
    () => (data?.suppliers || []).map(supplier => ({
      name: supplier.name, totalUsd: supplier.totalUsd, itemCount: supplier.itemCount,
    })).sort((a, b) => b.totalUsd - a.totalUsd).slice(0, 8),
    [data?.suppliers],
  );


  const onRefresh = useCallback(() => notifyDataChanged(), []);
  const maxMonthly = Math.max(1, ...ceo.monthly.map(([,v]) => v));

  const scheduleColumns = scheduleView === "financeiro"
    ? ["#","Fornecedor","Status","Valor USD","30% (data/valor)","70% (data/valor)","Frete USD","Impostos","Saldo HF","Saldo Hórus","Alerta"]
    : ["#","Fornecedor","Status","Peso","CBM","QTY","Invoice","Trade","Embarque","Prev. Navio","Chegada Galpão","Empresa","Alerta"];

  return (
    <AnimatedPage>
      <StackedTables className="min-w-0 space-y-6 overflow-x-hidden">
        <DashboardHeader title="Compras China" subtitle="Inteligência de compras: planilha (somente leitura) + catálogo + vendas do sistema, tudo cruzado em uma visão executiva" />

        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex flex-wrap items-center gap-2 text-sm text-muted-foreground">
            <Badge variant="outline" className="font-mono">Fonte: Google Sheets (somente leitura)</Badge>
            {data?.source && <Badge variant="secondary" className="font-mono">modo {data.source.toUpperCase()}</Badge>}
            {data?.catalog?.length ? <Badge variant="secondary" className="font-mono">{data.catalog.length} produtos catálogo</Badge> : null}
            {data?.salesBySku ? <Badge variant="secondary" className="font-mono">{Object.keys(data.salesBySku).length} SKUs com vendas</Badge> : null}
            {data?.fiscalBySku ? <Badge variant="secondary" className="font-mono">{Object.keys(data.fiscalBySku).length} SKUs fiscais</Badge> : null}
            {data?.purchases?.length ? <Badge variant="secondary" className="font-mono">{data.purchases.length} compras (histórico)</Badge> : null}
            {data?.inventoryBySku ? <Badge variant="secondary" className="font-mono">{Object.keys(data.inventoryBySku).length} SKUs estoque Magento</Badge> : null}
            {data?.fetchedAt && <span>Atualizado: {new Date(data.fetchedAt).toLocaleString("pt-BR")}</span>}
            <a href={SHEET_URL} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 text-primary hover:underline">Abrir planilha <ExternalLink className="w-3 h-3" /></a>
          </div>
          <Button onClick={onRefresh} disabled={loading || refreshing} className="gap-2">
            <RefreshCw className={`w-4 h-4 ${(loading || refreshing) ? "animate-spin" : ""}`} />
            {loading || refreshing ? "Atualizando..." : "Atualizar"}
          </Button>
        </div>

        {error && (
          <div className="flex items-start gap-2 rounded-lg border border-destructive/30 bg-destructive/5 p-3 text-base text-destructive">
            <AlertCircle className="w-4 h-4 mt-0.5" />
            <div><p className="font-medium">Não foi possível ler a planilha.</p><p className="text-sm opacity-90">{error.message}</p></div>
          </div>
        )}
        {data?.warnings?.length ? (
          <div className="rounded-lg border border-amber-300/40 bg-amber-500/10 p-3 text-sm text-foreground space-y-1">{data.warnings.map((w, i) => <p key={i}>• {w}</p>)}</div>
        ) : null}

        <div className="grid grid-cols-2 lg:grid-cols-6 gap-3">
          <AnimatedCard className="p-4"><p className="text-[12px] uppercase tracking-wider text-muted-foreground font-mono">Pedidos importação</p><p className="text-2xl font-bold mt-1">{totals.count}</p><p className="text-[12px] text-muted-foreground mt-1">{ceo.emTransito} em trânsito · {ceo.emProducao} produção</p></AnimatedCard>
          <AnimatedCard className="p-4"><p className="text-[12px] uppercase tracking-wider text-muted-foreground font-mono">Valor total (USD)</p><p className="text-xl font-bold mt-1">{money(totals.valor)}</p><p className="text-[12px] text-muted-foreground mt-1">Frete {money(totals.frete)}</p></AnimatedCard>
          <AnimatedCard className="p-4"><p className="text-[12px] uppercase tracking-wider text-muted-foreground font-mono">Pago 30% / 70%</p><p className="text-base font-bold mt-1">{money(totals.pago30)}</p><p className="text-[13px] text-muted-foreground">{money(totals.pago70)}</p></AnimatedCard>
          <AnimatedCard className="p-4"><p className="text-[12px] uppercase tracking-wider text-muted-foreground font-mono">70% pendente</p><p className="text-xl font-bold mt-1 text-amber-600">{money(ceo.pend70)}</p><p className="text-[12px] text-muted-foreground mt-1">atenção ao caixa</p></AnimatedCard>
          <AnimatedCard className="p-4"><p className="text-[12px] uppercase tracking-wider text-muted-foreground font-mono">Saldo HF</p><p className="text-xl font-bold mt-1">{money(totals.saldoHf)}</p></AnimatedCard>
          <AnimatedCard className="p-4"><p className="text-[12px] uppercase tracking-wider text-muted-foreground font-mono">Saldo Hórus</p><p className="text-xl font-bold mt-1">{money(totals.saldoHorus)}</p><p className="text-[12px] text-red-500 mt-1">{ceo.alertasAltos} alertas altos</p></AnimatedCard>
        </div>


        <Tabs value={activeTab} onValueChange={setActiveTab} className="space-y-4">
          <TabsList className="flex flex-wrap h-auto gap-1">
            <TabsTrigger value="painel" className="gap-2"><BarChart3 className="w-4 h-4" />Painel central</TabsTrigger>
            <TabsTrigger value="ceo" className="gap-2"><BarChart3 className="w-4 h-4" />Visão CEO</TabsTrigger>
            <TabsTrigger value="produtos" className="gap-2"><Boxes className="w-4 h-4" />Produtos & cruzamento</TabsTrigger>
            <TabsTrigger value="embarques" className="gap-2"><Ship className="w-4 h-4" />Embarques</TabsTrigger>
            <TabsTrigger value="resultado" className="gap-2"><BadgeDollarSign className="w-4 h-4" />Resultado</TabsTrigger>
            <TabsTrigger value="codigos" className="gap-2"><FileText className="w-4 h-4" />EAN e NCM</TabsTrigger>
            <TabsTrigger value="cronograma" className="gap-2"><Ship className="w-4 h-4" />Cronograma</TabsTrigger>
            <TabsTrigger value="erros" className="gap-2"><AlertTriangle className="w-4 h-4" />Alertas & erros ({issues.length})</TabsTrigger>
            <TabsTrigger value="fornecedores" className="gap-2"><Package className="w-4 h-4" />Por fornecedor ({data?.suppliers?.length || 0})</TabsTrigger>
            <TabsTrigger value="aux" className="gap-2"><Wallet className="w-4 h-4" />DI / Fretes / Aux</TabsTrigger>
            <TabsTrigger value="custos" className="gap-2"><TrendingUp className="w-4 h-4" />Custos & Histórico</TabsTrigger>
          </TabsList>


          <TabsContent value="embarques" className="space-y-4"><ChinaShipments rows={shipmentRows} items={shipmentItems} /></TabsContent>
          <TabsContent value="resultado" className="space-y-4"><ChinaResult {...boxData} fx={usdBrl} fetchedAt={data?.fetchedAt} /></TabsContent>
          <TabsContent value="codigos" className="space-y-4"><ChinaCodes rows={data?.codes || []} onSaved={refresh} /></TabsContent>

          <TabsContent value="painel" className="space-y-4">
            <div className="grid grid-cols-2 xl:grid-cols-4 gap-3">
              <Card><CardContent className="p-4"><p className="text-[12px] uppercase tracking-wide text-muted-foreground">Compras na planilha</p><p className="mt-1 text-2xl font-bold">{data?.suppliers?.reduce((sum, supplier) => sum + supplier.itemCount, 0) || 0}</p><p className="text-[12px] text-muted-foreground">Itens reconhecidos por fornecedor</p></CardContent></Card>
              <Card><CardContent className="p-4"><p className="text-[12px] uppercase tracking-wide text-muted-foreground">Fornecedores</p><p className="mt-1 text-2xl font-bold">{data?.suppliers?.length || 0}</p><p className="text-[12px] text-muted-foreground">Abas com dados carregados</p></CardContent></Card>
              <Card><CardContent className="p-4"><p className="text-[12px] uppercase tracking-wide text-muted-foreground">Comparações de preço</p><p className="mt-1 text-2xl font-bold">{priceComparisons.length}</p><p className="text-[12px] text-muted-foreground">Mesmo SKU e mesma moeda</p></CardContent></Card>
              <Card><CardContent className="p-4"><p className="text-[12px] uppercase tracking-wide text-muted-foreground">Alertas prioritários</p><p className="mt-1 text-2xl font-bold">{issues.filter(issue => issue.severidade === "alta").length}</p><p className="text-[12px] text-muted-foreground">Verificar pagamentos e logística</p></CardContent></Card>
            </div>
            {(
              <Card className="border-red-200/70">
                <CardHeader className="pb-2">
                  <CardTitle className="text-base flex flex-wrap items-center justify-between gap-2">
                    <span className="flex items-center gap-2"><AlertTriangle className="w-4 h-4 text-red-500" />Vai faltar antes do navio chegar ({stockoutRisks.length})</span>
                    <label className="flex items-center gap-2 text-[12px] font-normal text-muted-foreground">Dias do navio até poder vender
                      <Input type="number" min={0} max={90} value={stockoutBuffer} onChange={(e) => { const v = Math.max(0, Math.min(90, Number(e.target.value) || 0)); setStockoutBuffer(v); try { localStorage.setItem("cc_stockout_buffer", String(v)); } catch { /* ignora */ } }} className="h-8 w-16" />
                    </label>
                  </CardTitle>
                  <p className="text-[12px] text-muted-foreground">Compara o estoque atual e o ritmo de vendas (90 dias) com a previsão do navio. Referência operacional: não altera nenhum custo nem cálculo.</p>
                </CardHeader>
                <CardContent>
                  <div className="space-y-2 max-h-[420px] overflow-auto">
                    {stockoutRisks.length === 0 && <p className="text-sm text-muted-foreground">Nenhum produto com compra a caminho deve faltar antes da chegada, com os dados carregados.</p>}
                    {[...stockoutRisks].sort((x, y) => (waitlistBySku[y.sku] || 0) - (waitlistBySku[x.sku] || 0)).slice(0, 40).map((r) => (
                      <div key={r.sku + r.quote} className={`p-2 rounded border text-sm ${r.severity === "alta" ? "bg-red-500/10 border-red-500/40" : "bg-amber-500/10 border-amber-500/40"}`}>
                        <div className="flex items-center justify-between gap-2">
                          <span className="font-medium truncate">{r.nome || r.sku}</span>
                          <Badge variant={r.severity === "alta" ? "destructive" : "outline"}>{r.kind === "sem_estoque" ? "sem estoque" : r.kind === "sem_previsao" ? "sem previsão" : `~${r.gapDays} dias sem produto`}</Badge>
                        </div>
                        <div className="text-muted-foreground mt-0.5">{r.message}</div>
                        {(waitlistBySku[r.sku] || 0) > 0 && <div className="mt-1 text-[12px] font-semibold text-red-700">{waitlistBySku[r.sku]} cliente(s) esperando este produto no WhatsApp</div>}
                        <div className="font-mono text-[12px] mt-1">SKU {r.sku} · estoque {r.stock} · vende ~{r.dailySales.toFixed(1)}/dia · a caminho {r.qtyComing} un · {r.fornecedor} · {r.quote}</div>
                      </div>
                    ))}
                  </div>
                </CardContent>
              </Card>
            )}


            <div className="grid grid-cols-1 xl:grid-cols-2 gap-4">
              <Card>
                <CardHeader className="pb-2"><CardTitle className="text-base flex items-center gap-2"><AlertTriangle className="w-4 h-4" />O que precisa de atenção</CardTitle></CardHeader>
                <CardContent className="space-y-2">
                  {ceo.pend70 > 0 && <div className="flex items-center justify-between rounded border p-2 text-base"><span>Pagamentos 70% pendentes</span><strong>{money(ceo.pend70)}</strong></div>}
                  {ceo.alertasAltos > 0 && <div className="flex items-center justify-between rounded border p-2 text-base"><span>Alertas de prioridade alta</span><strong>{ceo.alertasAltos}</strong></div>}
                  {isPurchaseHistoryLimited(data?.warnings || []) && <div className="rounded border border-amber-300/60 bg-amber-500/10 p-2 text-sm text-foreground">O histórico de compras está limitado aos 2.000 registos mais recentes. As análises históricas podem estar incompletas.</div>}
                  {issues.length === 0 && ceo.pend70 <= 0 && !isPurchaseHistoryLimited(data?.warnings || []) && <p className="text-base text-muted-foreground">Não existem alertas prioritários identificados nos dados carregados.</p>}
                  <Button size="sm" variant="outline" onClick={() => setActiveTab("erros")}>Abrir alertas e erros</Button>
                </CardContent>
              </Card>
              <Card>
                <CardHeader className="pb-2"><CardTitle className="text-base flex items-center gap-2"><Factory className="w-4 h-4" />Fornecedores com maior volume</CardTitle></CardHeader>
                <CardContent className="space-y-2">
                  {topSupplierSpend.length ? topSupplierSpend.map((supplier, index) => (
                    <div key={supplier.name} className="flex items-center justify-between gap-3 border-b pb-2 last:border-0">
                      <div className="min-w-0"><p className="truncate text-base font-medium">{index + 1}. {supplier.name}</p><p className="text-[12px] text-muted-foreground">{supplier.itemCount} itens</p></div>
                      <strong className="shrink-0 text-base">{money(supplier.totalUsd)}</strong>
                    </div>
                  )) : <p className="text-base text-muted-foreground">Sem dados de fornecedores carregados.</p>}
                  <Button size="sm" variant="outline" onClick={() => setActiveTab("fornecedores")}>Ver todos os fornecedores</Button>
                </CardContent>
              </Card>
            </div>

            <Card>
              <CardHeader className="pb-2"><CardTitle className="text-base flex items-center gap-2"><TrendingUp className="w-4 h-4" />Oportunidades de negociação</CardTitle></CardHeader>
              <CardContent className="space-y-3">
                {priceComparisons.length ? (
                  <div className="overflow-auto rounded-md border">
                    <Table>
                      <TableHeader><TableRow><TableHeaderCell>Produto / SKU</TableHeaderCell><TableHeaderCell>Moeda</TableHeaderCell><TableHeaderCell className="text-right">Menor preço</TableHeaderCell><TableHeaderCell className="text-right">Maior preço</TableHeaderCell><TableHeaderCell className="text-right">Variação</TableHeaderCell><TableHeaderCell>Fornecedores</TableHeaderCell></TableRow></TableHeader>
                      <TableBody>{priceComparisons.slice(0, 8).map(item => <TableRow key={item.sku + item.currency}><TableCell><div className="font-medium">{item.productName}</div><div className="text-[12px] text-muted-foreground">{item.sku}</div></TableCell><TableCell>{item.currency}</TableCell><TableCell className="text-right font-mono">{money(item.min, item.currency)}</TableCell><TableCell className="text-right font-mono">{money(item.max, item.currency)}</TableCell><TableCell className="text-right font-semibold">{num(item.variationPct)}%</TableCell><TableCell className="text-sm">{item.suppliers.map(supplier => supplier.name).join(", ")}</TableCell></TableRow>)}</TableBody>
                    </Table>
                  </div>
                ) : <p className="text-base text-muted-foreground">Ainda não há dois fornecedores com preços válidos para o mesmo SKU e moeda. Não são feitas conversões cambiais automáticas.</p>}
                <div className="flex flex-wrap gap-2">
                  <Button size="sm" onClick={() => setActiveTab("custos")}>Abrir histórico e evolução de preços</Button>
                  <Button size="sm" variant="outline" onClick={() => setActiveTab("produtos")}>Abrir produtos e cruzamentos</Button>
                  <Button size="sm" variant="outline" onClick={() => setActiveTab("cronograma")}>Abrir cronograma</Button>
                </div>
              </CardContent>
            </Card>
          </TabsContent>

          <TabsContent value="ceo" className="space-y-4">
            <div className="grid grid-cols-1 xl:grid-cols-3 gap-4">
              <Card className="xl:col-span-2">
                <CardHeader className="pb-2"><CardTitle className="text-base flex items-center gap-2"><CalendarDays className="w-4 h-4" />Evolução de compras (USD por mês)</CardTitle></CardHeader>
                <CardContent>
                  {ceo.monthly.length === 0 ? <p className="text-base text-muted-foreground">Sem datas suficientes para montar evolução mensal.</p> : (
                    <div className="space-y-2">
                      {ceo.monthly.map(([m, v]) => (
                        <div key={m} className="flex items-center gap-3">
                          <div className="w-20 text-sm font-mono text-muted-foreground">{m}</div>
                          <div className="flex-1 h-7 bg-muted/40 rounded overflow-hidden">
                            <div className="h-full bg-primary/70 rounded flex items-center justify-end pr-2 text-[12px] text-primary-foreground font-mono" style={{ width: `${Math.max(4, (v / maxMonthly) * 100)}%` }}>
                              {v > maxMonthly * 0.18 ? money(v) : ""}
                            </div>
                          </div>
                          <div className="w-28 text-right text-sm font-mono">{money(v)}</div>
                        </div>
                      ))}
                    </div>
                  )}
                </CardContent>
              </Card>

              <Card>
                <CardHeader className="pb-2"><CardTitle className="text-base flex items-center gap-2"><Factory className="w-4 h-4" />Top fornecedores (USD)</CardTitle></CardHeader>
                <CardContent className="space-y-2">
                  {ceo.topSuppliers.map((s, i) => (
                    <div key={s.name} className="flex items-center gap-2 text-sm">
                      <span className="w-5 text-muted-foreground font-mono">{i + 1}</span>
                      <div className="flex-1 min-w-0">
                        <div className="truncate font-medium">{s.name}</div>
                        <div className="text-muted-foreground">{s.pedidos} pedidos</div>
                      </div>
                      <div className="font-mono text-right">{money(s.valor)}</div>
                    </div>
                  ))}
                  {ceo.topSuppliers.length === 0 && <p className="text-base text-muted-foreground">Sem dados.</p>}
                </CardContent>
              </Card>
            </div>

            <div className="grid grid-cols-1 xl:grid-cols-2 gap-4">
              <Card>
                <CardHeader className="pb-2"><CardTitle className="text-base flex items-center gap-2"><TrendingUp className="w-4 h-4" />Produtos similares / comparação entre fornecedores</CardTitle></CardHeader>
                <CardContent>
                  <p className="text-[13px] text-muted-foreground mb-3">Mesmo SKU/código (ou nome parecido) comprado em fornecedores diferentes. Mostra variação de preço para negociação.</p>
                  <MobileSort options={["Produto / SKU","Fornecedores","Qtd total","Menor preço","Maior preço","Variação","Vendas 90d (sistema)"]} sort={compSort} onSort={setCompSort} />
                  <div className="overflow-auto border rounded-md max-h-[420px]">
                    <table className="w-full text-[13px] min-w-[900px] table-fixed">
                      <colgroup>{comparisonWidths.map((width, index) => <col key={index} style={{ width }} />)}</colgroup>
                      <thead className="bg-card sticky top-0 z-20 shadow-[0_1px_0_hsl(var(--border))]"><tr>
                        {["Produto / SKU","Fornecedores","Qtd total","Menor preço","Maior preço","Variação","Vendas 90d (sistema)"].map((h, index) => <th key={h} style={{ width: comparisonWidths[index] }} className="relative px-3 py-2 text-left font-mono text-muted-foreground whitespace-normal break-words">
                          <SortLabel label={h} k={h} sort={compSort} onSort={(k) => setCompSort(prev => nextSort(prev, k))} /><div role="separator" aria-orientation="vertical" aria-label={"Ajustar largura de " + h} onPointerDown={event => startComparisonResize(event, index)} onPointerMove={moveComparisonResize} onPointerUp={stopComparisonResize} onPointerCancel={stopComparisonResize} className="absolute right-0 top-0 z-10 h-full w-2 cursor-col-resize touch-none hover:bg-primary/30" />
                        </th>)}
                      </tr></thead>
                      <tbody>
                        {similarGroups.length === 0 ? <tr><td colSpan={7} className="px-2 py-6 text-center text-muted-foreground">Nenhuma similaridade relevante encontrada.</td></tr> :
                          sortRows(similarGroups, compSort, {
                            "Produto / SKU": (g: any) => norm(g.sample.nome), "Fornecedores": (g: any) => g.suppliers.length, "Qtd total": (g: any) => g.totalQty,
                            "Menor preço": (g: any) => g.min, "Maior preço": (g: any) => g.max, "Variação": (g: any) => g.variationPct, "Vendas 90d (sistema)": (g: any) => g.sample.sales?.qty90 ?? 0,
                          }).slice(0, 30).map((g) => {
                            const cat = g.sample.catalog;
                            const sales = g.sample.sales;
                            const expanded = expandedComparisonKey === g.key;
                            return (
                              <>
                                <tr key={g.key} className="border-t align-top">
                                  <td className="px-2 py-2 min-w-[260px]">
                                    <div className="flex items-center gap-2 min-w-0">
                                      <ProductPhoto sources={g.items.flatMap(item => [item.photo, item.catalog?.image || "", magentoImages[normalizeCrossMatchSku(item.sku)] || ""])} size="w-12 h-12 shrink-0" />
                                      <div className="min-w-0">
                                        <div className="font-medium leading-snug line-clamp-2">{cat?.title || g.sample.nome || "—"}</div>
                                        <div className="text-muted-foreground font-mono text-[12px] whitespace-nowrap">{g.sample.sku || g.key}</div>
                                        <div className="mt-1 flex flex-wrap gap-1">
                                          {g.matchTypes.map((reason: string) => <Badge key={reason} variant="outline" className="text-[11px]">{reason}</Badge>)}
                                        </div>
                                        <button type="button" className="mt-1 text-[12px] font-medium text-primary underline-offset-2 hover:underline" onClick={() => setExpandedComparisonKey(expanded ? null : g.key)}>
                                          {expanded ? "Fechar detalhes" : "Ver preços e dados por fornecedor"}
                                        </button>
                                      </div>
                                    </div>
                                  </td>
                                  <td className="px-2 py-2 min-w-[150px] leading-snug">{g.suppliers.slice(0,3).join(", ")}{g.suppliers.length>3 ? " +" + (g.suppliers.length-3) : ""}</td>
                                  <td className="px-2 py-2 font-mono text-right tabular-nums whitespace-nowrap">{num(g.totalQty)}</td>
                                  <td className="px-2 py-2 font-mono text-right tabular-nums whitespace-nowrap min-w-[100px]">{g.mixedCurrencies ? g.currencyComparisons.map((price: any) => <div key={price.currency}>{price.currency}: {money(price.min, price.currency)}</div>) : money(g.min, g.currency)}</td>
                                  <td className="px-2 py-2 font-mono text-right tabular-nums whitespace-nowrap min-w-[100px]">{g.mixedCurrencies ? g.currencyComparisons.map((price: any) => <div key={price.currency}>{price.currency}: {money(price.max, price.currency)}</div>) : money(g.max, g.currency)}</td>
                                  <td className="px-2 py-2 whitespace-nowrap min-w-[92px]">{g.mixedCurrencies ? <span className="text-amber-700 font-medium">Sem câmbio para comparar</span> : g.variationPct !== null && g.variationPct > 0 ? <span className="inline-flex min-w-[76px] items-center justify-center rounded-md border border-border bg-muted/50 px-2.5 py-1 text-sm font-semibold tabular-nums text-foreground whitespace-nowrap">{g.variationPct.toFixed(1)}%</span> : "—"}</td>
                                  <td className="px-2 py-2 font-mono tabular-nums whitespace-nowrap min-w-[150px]">{sales ? num(sales.qty90) + " un / " + money(sales.valor90, "BRL") : "—"}</td>
                                </tr>
                                {expanded && (
                                  <tr key={g.key + "-details"} className="border-t bg-muted/20">
                                    <td colSpan={7} className="px-3 py-3">
                                      <div className="mb-2 text-[13px] font-medium">Comparação detalhada por fornecedor</div>
                                      <div className="overflow-x-auto">
                                        <table className="w-full min-w-[850px] text-[12px]">
                                          <thead><tr className="text-muted-foreground">
                                            {["Fornecedor","Produto informado","SKU","Código fabricante","EAN/GTIN","Quantidade","Preço unitário","Total"].map(label => <th key={label} className="px-2 py-1.5 text-left font-mono">{label}</th>)}
                                          </tr></thead>
                                          <tbody>
                                            {g.items.map((item: any, index: number) => (
                                              <tr key={g.key + "-item-" + index} className="border-t">
                                                <td className="px-2 py-2 font-medium">{item.fornecedor}</td>
                                                <td className="px-2 py-2 min-w-[180px]">{item.nome || "—"}</td>
                                                <td className="px-2 py-2 font-mono">{item.sku || "—"}</td>
                                                <td className="px-2 py-2 font-mono">{item.codigoFabricante || "—"}</td>
                                                <td className="px-2 py-2 font-mono">{item.ean || "—"}</td>
                                                <td className="px-2 py-2 font-mono">{num(item.qty)}</td>
                                                <td className="px-2 py-2 font-mono font-semibold">{money(item.unit, item.currency || getItemCurrency(item))}</td>
                                                <td className="px-2 py-2 font-mono">{money(item.total, item.currency || getItemCurrency(item))}</td>
                                              </tr>
                                            ))}
                                          </tbody>
                                        </table>
                                      </div>
                                    </td>
                                  </tr>
                                )}
                              </>
                            );
                          })}
                      </tbody>
                    </table>
                  </div>
                </CardContent>
              </Card>

              <Card>
                <CardHeader className="pb-2"><CardTitle className="text-base flex items-center gap-2"><AlertTriangle className="w-4 h-4 text-amber-500" />Alertas prioritários (o que precisa de ação)</CardTitle></CardHeader>
                <CardContent>
                  <div className="space-y-2 max-h-[420px] overflow-auto">
                    {issues.filter(i=>i.severidade!=="baixa").slice(0,20).map((i, idx) => (
                      <div key={idx} className={`p-2 rounded border text-sm ${i.severidade==="alta"?"bg-red-500/10 border-red-500/40":"bg-amber-500/10 border-amber-500/40"}`}>
                        <div className="flex items-center justify-between gap-2">
                          <span className="font-medium">{i.tipo}</span>
                          <Badge variant={i.severidade==="alta"?"destructive":"outline"}>{i.severidade}</Badge>
                        </div>
                        <div className="text-muted-foreground mt-0.5">{i.detalhe}</div>
                        <div className="font-mono text-[12px] mt-1">{i.ref} · {i.fornecedor}</div>
                      </div>
                    ))}
                    {issues.filter(i=>i.severidade!=="baixa").length === 0 && <p className="text-base text-muted-foreground">Nenhum alerta crítico encontrado.</p>}
                  </div>
                </CardContent>
              </Card>
            </div>

            <ChinaBuyPlan products={chinaProducts} bufferDays={stockoutBuffer} />

            <PreSale products={chinaProducts} bufferDays={stockoutBuffer} />

            <Card>
              <CardHeader className="pb-2">
                <CardTitle className="text-base flex items-center gap-2"><ShoppingCart className="w-4 h-4" />Sugestão de recompra</CardTitle>
              </CardHeader>
              <CardContent>
                <MobileSort options={["Produto", "SKU", "Estoque", "Cobertura (dias)", "Vendas 90d", "Vendas 365d", "Comprado (USD)", "Última compra", "Sinal"]} sort={recSort} onSort={setRecSort} />
                <div className="overflow-auto max-h-[520px]">
                  <table className="w-full text-[13px] min-w-[920px]">
                    <thead className="bg-card sticky top-0 z-20 shadow-[0_1px_0_hsl(var(--border))]">
                      <tr>
                        {["Produto", "SKU", "Estoque", "Cobertura (dias)", "Vendas 90d", "Vendas 365d", "Comprado (USD)", "Última compra", "Sinal"].map(h => <th key={h} className="bg-card px-2 py-1.5 text-left font-mono text-muted-foreground"><SortLabel label={h} k={h} sort={recSort} onSort={(k) => setRecSort(prev => nextSort(prev, k))} /></th>)}
                      </tr>
                    </thead>
                    <tbody>
                      {recompras.length === 0 ? <tr><td colSpan={9} className="px-2 py-6 text-center text-muted-foreground">Sem dados suficientes para sugestão (precisa de match por SKU entre compras e vendas).</td></tr> :
                        sortRows(recompras, recSort, {
                          "Produto": (r: any) => norm(r.nome), "SKU": (r: any) => norm(r.sku),
                          "Estoque": (r: any) => data?.inventoryBySku?.[normalizeInventorySku(r.sku)]?.qty ?? null,
                          "Cobertura (dias)": (r: any) => { const q = data?.inventoryBySku?.[normalizeInventorySku(r.sku)]?.qty ?? null; return q !== null && r.qty90 > 0 ? q / (r.qty90 / 90) : null; },
                          "Vendas 90d": (r: any) => r.qty90, "Vendas 365d": (r: any) => r.qty365, "Comprado (USD)": (r: any) => r.compradoUsd,
                          "Última compra": (r: any) => dateKey(r.ultimaCompra), "Sinal": (r: any) => { const q = data?.inventoryBySku?.[normalizeInventorySku(r.sku)]?.qty ?? null; return q === null ? 3 : q <= 0 && r.qty90 > 0 ? 0 : 1; },
                        }).map((r: any) => {
                          const inv = data?.inventoryBySku?.[normalizeInventorySku(r.sku)];
                          const qt = inv?.qty ?? null;
                          const coberturaDias = qt !== null && r.qty90 > 0 ? Math.round(qt / (r.qty90 / 90)) : null;
                          const sugere = qt === null ? "Sem dado de estoque" : qt <= 0 && r.qty90 > 0 ? "Sem estoque" : coberturaDias !== null && coberturaDias <= 30 ? "Cobertura baixa" : "Acompanhar";
                          const sugClass = qt === null ? "bg-slate-100 text-slate-700" : qt <= 0 && r.qty90 > 0 ? "bg-red-500 text-white" : coberturaDias !== null && coberturaDias <= 30 ? "bg-amber-500 text-white" : "bg-emerald-600 text-white";
                          return (
                            <tr key={r.sku} className="border-t align-top">
                              <td className="px-2 py-2 min-w-[240px]">
                                <div className="flex items-center gap-2">
                                  <ProductPhoto sources={[r.image]} size="w-8 h-8" />
                                  <span className="font-medium line-clamp-2">{r.nome}</span>
                                </div>
                              </td>
                              <td className="px-2 py-2 font-mono">{r.sku || "—"}</td>
                              <td className="px-2 py-2 font-mono">{qt !== null ? num(qt) : "—"}</td>
                              <td className="px-2 py-2 font-mono">{coberturaDias !== null ? `${num(coberturaDias)} dias` : "—"}</td>
                              <td className="px-2 py-2 font-mono font-semibold text-emerald-700">{num(r.qty90)}</td>
                              <td className="px-2 py-2 font-mono">{num(r.qty365)}</td>
                              <td className="px-2 py-2 font-mono">{money(r.compradoUsd)}</td>
                              <td className="px-2 py-2 whitespace-nowrap">{r.ultimaCompra || "—"}</td>
                              <td className="px-2 py-2 font-mono"><span className={`inline-flex px-2 py-0.5 rounded text-[12px] font-semibold ${sugClass}`}>{sugere}</span></td>
                            </tr>
                          );
                        })}
                    </tbody>
                  </table>
                </div>
              </CardContent>
            </Card>
            <Card>
              <CardHeader className="pb-2"><CardTitle className="text-base">Painel de decisão executiva</CardTitle></CardHeader>
              <CardContent className="space-y-4">
                <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
                  <div className="rounded-lg border p-3"><p className="text-sm text-muted-foreground">Itens ligados ao catálogo</p><p className="text-2xl font-semibold">{allItems.filter(item => item.catalog).length} / {allItems.length}</p><p className="text-sm text-muted-foreground">Correspondência por SKU ou nome exacto.</p></div>
                  <div className="rounded-lg border p-3"><p className="text-sm text-muted-foreground">Itens sem venda identificada em 365 dias</p><p className="text-2xl font-semibold">{allItems.filter(item => !item.sales || item.sales.qty365 === 0).length}</p><p className="text-sm text-muted-foreground">Podem ser novos, sazonais ou estar sem correspondência.</p></div>
                  <div className="rounded-lg border p-3"><p className="text-sm text-muted-foreground">Maior fornecedor por valor</p><p className="text-lg font-semibold">{ceo.topSuppliers[0]?.name || "Sem dados"}</p><p className="text-sm text-muted-foreground">{ceo.topSuppliers[0] ? money(ceo.topSuppliers[0].valor) : "Não há valor de fornecedor disponível."}</p></div>
                </div>
                <div className="grid grid-cols-1 md:grid-cols-2 gap-3 border-t pt-3">
                  <div><p className="text-sm font-medium">Compromissos de pagamento 70%</p><p className="text-xl font-semibold">{money(ceo.pend70)}</p><p className="text-sm text-muted-foreground">Marcados como pendentes, aguardando ou a pagar. Confirmar vencimentos na planilha.</p></div>
                  <div><p className="text-sm font-medium">Situação logística</p><p className="text-xl font-semibold">{ceo.emTransito} em trânsito · {ceo.emProducao} em produção · {ceo.concluidos} concluídos</p><p className="text-sm text-muted-foreground">Contagem baseada nos estados identificados no cronograma.</p></div>
                </div>
                <div className="border-t pt-3"><p className="mb-2 text-sm font-semibold">Prioridades que exigem decisão</p>
                  {issues.filter(issue => issue.severidade === "alta").length ? issues.filter(issue => issue.severidade === "alta").slice(0, 6).map((issue, index) => <div key={index} className="mb-2 rounded-lg border border-destructive/20 bg-destructive/5 p-3"><div className="flex flex-wrap items-center justify-between gap-2"><p className="text-base font-medium">{issue.tipo} · {issue.fornecedor}</p><Badge variant="destructive">Prioridade alta</Badge></div><p className="text-sm text-muted-foreground">{issue.detalhe}</p></div>) : <p className="text-base text-muted-foreground">Não há alertas de prioridade alta nos dados carregados.</p>}
                </div>
              </CardContent>
            </Card>
          </TabsContent>


          <TabsContent value="produtos" className="space-y-4">
            {currencyConflictCount > 0 && <div className="rounded-md border border-amber-300/70 bg-amber-500/10 p-3 text-sm text-foreground">{currencyConflictCount} linha(s) com moeda diferente entre preço unitário e total foram excluídas das comparações. Corrija a moeda na planilha para voltar a incluir esses registos.</div>}
            <div className="grid grid-cols-2 lg:grid-cols-5 gap-3">
              <Card><CardContent className="p-3"><p className="text-[12px] uppercase tracking-wide text-muted-foreground">SKUs no catálogo</p><p className="text-2xl font-semibold">{crossMatchSummary.catalogCount}</p></CardContent></Card>
              <Card><CardContent className="p-3"><p className="text-[12px] uppercase tracking-wide text-muted-foreground">SKUs em compras</p><p className="text-2xl font-semibold">{crossMatchSummary.supplierCount}</p></CardContent></Card>
              <Card><CardContent className="p-3"><p className="text-[12px] uppercase tracking-wide text-muted-foreground">Correspondência exacta</p><p className="text-2xl font-semibold text-emerald-600">{crossMatchSummary.matchedCount}</p></CardContent></Card>
              <Card><CardContent className="p-3"><p className="text-[12px] uppercase tracking-wide text-muted-foreground">Compras sem catálogo</p><p className="text-2xl font-semibold">{crossMatchSummary.purchaseOnlyCount}</p></CardContent></Card>
              <Card><CardContent className="p-3"><p className="text-[12px] uppercase tracking-wide text-muted-foreground">Produtos com stock Magento</p><p className="text-2xl font-semibold">{crossMatchSummary.purchaseStockCount}</p><p className="text-[12px] text-muted-foreground">{num(crossMatchSummary.purchaseStockQty)} unidades actuais</p></CardContent></Card>
            </div>

            <Card>
              <CardHeader className="pb-2">
                <CardTitle className="text-base">Qualidade do cruzamento por SKU</CardTitle>
                <p className="text-sm text-muted-foreground">Contagem por SKU único. Códigos de fabricante e EAN não são tratados como SKU. Correspondências ambíguas ficam separadas para evitar ligar a compra ao produto errado.</p>
              </CardHeader>
              <CardContent className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-6 gap-3">
                <div className="rounded-md border p-2"><span className="text-sm text-muted-foreground">SKUs encontrados</span><p className="text-xl font-semibold text-emerald-600">{crossMatchSummary.matchedCount}</p></div>
                <div className="rounded-md border p-2"><span className="text-sm text-muted-foreground">SKUs sem catálogo</span><p className="text-xl font-semibold">{crossMatchSummary.missingSkuCount}</p></div>
                <div className="rounded-md border p-2"><span className="text-sm text-muted-foreground">SKUs ambíguos</span><p className="text-xl font-semibold text-amber-600">{crossMatchSummary.ambiguousSkuCount}</p></div>
                <div className="rounded-md border p-2"><span className="text-sm text-muted-foreground">Itens sem SKU</span><p className="text-xl font-semibold">{crossMatchSummary.withoutSkuCount}</p></div>
                <div className="rounded-md border p-2"><span className="text-sm text-muted-foreground">Encontrados sem stock</span><p className="text-xl font-semibold">{crossMatchSummary.matchedWithoutStockCount}</p></div>
                <div className="rounded-md border p-2"><span className="text-sm text-muted-foreground">Sem stock / stock zero</span><p className="text-xl font-semibold">{crossMatchSummary.matchedOutOfStockCount}</p></div>
              </CardContent>
            </Card>

            <Card>
              <CardHeader className="pb-2">
                <CardTitle className="text-base">Produtos existentes no sistema que não aparecem nas compras</CardTitle>
                <p className="text-sm text-muted-foreground">Cruza o catálogo do sistema com a planilha por SKU exacto. Mostra vendas, stock e dados fiscais quando existem. Estes produtos não são descartados só porque não aparecem na planilha.</p>
              </CardHeader>
              <CardContent className="space-y-3">
                <div className="grid grid-cols-2 md:grid-cols-3 gap-2 text-sm">
                  <div className="rounded-md border p-2"><span className="text-muted-foreground">Com vendas ligadas</span><p className="text-lg font-semibold">{crossMatchSummary.salesMatchedCount}</p></div>
                  <div className="rounded-md border p-2"><span className="text-muted-foreground">Com dados fiscais</span><p className="text-lg font-semibold">{crossMatchSummary.fiscalMatchedCount}</p></div>
                  <div className="rounded-md border p-2"><span className="text-muted-foreground">Com registo de stock</span><p className="text-lg font-semibold">{crossMatchSummary.inventoryMatchedCount}</p></div>
                </div>
                <MobileSort options={["Produto do sistema","SKU","Preço catálogo","Vendas 90d","Vendas 365d","Stock","NCM","Estado do cruzamento"]} sort={catSort} onSort={setCatSort} />
                <div className="overflow-auto border rounded-md max-h-[360px]">
                  <table className="w-full text-sm min-w-[850px]">
                    <thead className="bg-card sticky top-0 z-20 shadow-[0_1px_0_hsl(var(--border))]"><tr>
                      {["Produto do sistema","SKU","Preço catálogo","Vendas 90d","Vendas 365d","Stock","NCM","Estado do cruzamento"].map(h => <th key={h} className="bg-card px-2 py-2 text-left font-mono text-muted-foreground"><SortLabel label={h} k={h} sort={catSort} onSort={(k) => setCatSort(prev => nextSort(prev, k))} /></th>)}
                    </tr></thead>
                    <tbody>
                      {crossMatchSummary.catalogOnly.length === 0 ? (
                        <tr><td colSpan={8} className="px-3 py-6 text-center text-muted-foreground">Todos os SKUs válidos do catálogo também aparecem na planilha, ou não há catálogo carregado.</td></tr>
                      ) : sortRows(crossMatchSummary.catalogOnly as any[], catSort, {
                        "Produto do sistema": (i: any) => norm(i.title), "SKU": (i: any) => norm(i.sku), "Preço catálogo": (i: any) => i.price, "Vendas 90d": (i: any) => i.sales?.qty90 ?? null,
                        "Vendas 365d": (i: any) => i.sales?.qty365 ?? null, "Stock": (i: any) => i.inventory?.qty ?? null, "NCM": (i: any) => i.fiscal?.ncm || "",
                      }).slice(0, 40).map((item: any) => (
                        <tr key={item.sku} className="border-t align-top hover:bg-muted/20">
                          <td className="px-2 py-2 min-w-[220px]">
                            <div className="flex items-center gap-2">
                              {item.image ? <img src={item.image} alt="" className="w-9 h-9 rounded object-cover border bg-white" loading="lazy" onError={(e) => { (e.currentTarget as HTMLImageElement).style.display = "none"; }} /> : <div className="w-9 h-9 rounded border bg-muted/40 flex items-center justify-center"><ImageOff className="w-3 h-3 text-muted-foreground" /></div>}
                              <span className="font-medium">{item.title || "Produto sem nome"}</span>
                            </div>
                          </td>
                          <td className="px-2 py-2 font-mono">{item.sku}</td>
                          <td className="px-2 py-2 font-mono">{item.price !== null ? money(item.price, "BRL") : "—"}</td>
                          <td className="px-2 py-2 font-mono">{item.sales ? num(item.sales.qty90) : "—"}</td>
                          <td className="px-2 py-2 font-mono">{item.sales ? num(item.sales.qty365) : "—"}</td>
                          <td className="px-2 py-2 font-mono">{item.inventory?.qty ?? "—"}</td>
                          <td className="px-2 py-2 font-mono">{item.fiscal?.ncm || "—"}</td>
                          <td className="px-2 py-2"><Badge variant="outline">No catálogo, sem compra ligada</Badge></td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
                {crossMatchSummary.catalogOnly.length > 40 ? <p className="text-[12px] text-muted-foreground">A mostrar 40 de {crossMatchSummary.catalogOnly.length} produtos. Use a pesquisa abaixo para consultar os itens da planilha.</p> : null}
              </CardContent>
            </Card>

            <Card>
              <CardHeader className="pb-3">
                <CardTitle className="text-base flex items-center gap-2"><Boxes className="w-4 h-4" />Inteligência de produtos (compras x catálogo x stock Magento x vendas x fiscal)</CardTitle>
                <p className="text-sm text-muted-foreground">Cruza os itens das abas de fornecedores com o catálogo, consulta o stock actual do Magento pelo SKU e apresenta vendas e dados fiscais quando disponíveis. O cruzamento não depende de saídas ou movimentos de stock.</p>
              </CardHeader>
              <CardContent className="space-y-3">
                <div className="grid grid-cols-1 md:grid-cols-6 gap-3">
                  <div className="relative md:col-span-2">
                    <Search className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground" />
                    <Input value={productSearch} onChange={(e) => setProductSearch(e.target.value)} placeholder="Buscar SKU, produto, fornecedor, invoice, marca..." className="pl-9" />
                  </div>
                  <select value={productFilter} onChange={(e) => setProductFilter(e.target.value as any)} className="h-10 rounded-md border border-input bg-background px-3 text-base">
                    <option value="all">Todos os itens</option>
                    <option value="giro">Giro alto (90d)</option>
                    <option value="sem_giro">Sem giro 365d</option>
                    <option value="sem_catalogo">Sem vínculo catálogo</option>
                    <option value="sem_sku">Sem SKU/código fabricante</option>
                    <option value="com_foto">Só com foto</option>
                    <option value="sem_foto">Sem foto (sem imagem vinculada)</option>
                    <option value="sem_estoque_vendeu">Sem estoque e vendeu muito (365d ≥ 10)</option>
                    <option value="margem_negativa">Margem negativa</option>
                  </select>
                  <select value={productSort} onChange={(e) => setProductSort(e.target.value as any)} className="h-10 rounded-md border border-input bg-background px-3 text-base">
                    <option value="giro90">Ordenar: giro 90d</option>
                    <option value="valor_venda">Ordenar: venda 90d (R$)</option>
                    <option value="valor_compra">Ordenar: valor compra USD</option>
                    <option value="ultima_venda">Ordenar: última venda</option>
                  </select>
                  <select value={productSupplierFilter} onChange={(e) => setProductSupplierFilter(e.target.value)} className="h-10 rounded-md border border-input bg-background px-3 text-base">
                    <option value="all">Todos os fornecedores</option>
                    {Array.from(new Set(allItems.map(item => item.fornecedor).filter(Boolean))).sort((a, b) => a.localeCompare(b)).map(name => <option key={name} value={name}>{name}</option>)}
                  </select>
                  <select value={productMatchFilter} onChange={(e) => setProductMatchFilter(e.target.value as any)} className="h-10 rounded-md border border-input bg-background px-3 text-base">
                    <option value="all">Todos os vínculos</option>
                    <option value="catalogo">Com produto no catálogo</option>
                    <option value="sem_catalogo">Sem produto no catálogo</option>
                    <option value="com_sku">Com SKU ou código fabricante</option>
                    <option value="sem_sku">Sem SKU</option>
                    <option value="divergencia">Possível divergência de código</option>
                  </select>
                  <div className="text-sm text-muted-foreground flex flex-col justify-center">
                    <span>Resultados: {productResults.length} / {allItems.length}</span>
                    <span className="text-emerald-600">{allItems.filter(i=>i.catalog).length} com match catálogo</span>
                  </div>
                </div>
                <MobileSort options={[["Produto","produto"],["SKU / Código fabricante","sku"],["Fornecedor / Quote","fornecedor"],["Qtd compra","qtd"],["Valor unit.","unit"],["Custo c/ imposto","custo"],["Total USD","total"],["Importações","importacoes"],["Data embarque","embarque"],["Stock Magento","stock"],["Preço venda (catálogo)","margem"],["Vend. 30d","v30"],["Vend. 60d","v60"],["Vend. 90d","v90"],["Vend. 6 meses","v180"],["Vend. 12 meses","v365"],["Compras × Estoque × Vendas","vxc"],["Última venda","ultima"],["Sinal",""]]} sort={colSort} onSort={setColSort} />
                <div className="overflow-auto border rounded-lg max-h-[78vh]">
                  <table className="w-full text-[13px] min-w-[1300px]">
                    <thead className="bg-card sticky top-0 z-20 shadow-[0_1px_0_hsl(var(--border))]">
                      <tr className="text-left">
                        {([["Produto","produto"],["SKU / Código fabricante","sku"],["Fornecedor / Quote","fornecedor"],["Qtd compra","qtd"],["Valor unit.","unit"],["Custo c/ imposto","custo"],["Total USD","total"],["Importações","importacoes"],["Data embarque","embarque"],["Stock Magento","stock"],["Preço venda (catálogo)","margem"],["Vend. 30d","v30"],["Vend. 60d","v60"],["Vend. 90d","v90"],["Vend. 6 meses","v180"],["Vend. 12 meses","v365"],["Compras × Estoque × Vendas","vxc"],["Última venda","ultima"],["Sinal",""]] as const).map(([h, key]) => (
                          <th key={h} className="bg-card px-2 py-2 font-mono text-muted-foreground whitespace-nowrap">
                            {key ? <button type="button" className="inline-flex items-center gap-1 hover:text-foreground" onClick={() => setColSort(prev => prev?.key === key ? (prev.dir === "desc" ? { key, dir: "asc" } : null) : { key, dir: "desc" })} title="Clique: maior→menor, de novo: menor→maior, de novo: limpa">{h}{colSort?.key === key ? (colSort.dir === "desc" ? " ▼" : " ▲") : " ⇅"}</button> : h}
                          </th>
                        ))}
                      </tr>
                    </thead>
                    <tbody>
                      {loading && !data ? (
                        <tr><td colSpan={19} className="px-3 py-10 text-center text-muted-foreground">Carregando e cruzando dados...</td></tr>
                      ) : productResults.length === 0 ? (
                        <tr><td colSpan={19} className="px-3 py-10 text-center text-muted-foreground">Nenhum item encontrado.</td></tr>
                      ) : productResults.slice(0, 250).map((it, idx) => {
                        const cat = it.catalog || findCatalogProduct(it.sku, it.nome);
                        const s = it.sales;
                        const fiscal = data?.fiscalBySku?.[it.skuNorm];
                        const custoBrl = it.costTaxUsd && usdBrl ? it.costTaxUsd * usdBrl : null;
                        const vendaVista = cat?.priceVista ?? cat?.price ?? null;
                        const margem = (vendaVista && custoBrl) ? ((vendaVista - custoBrl) / vendaVista) * 100 : null;
                        const lucroUn = (vendaVista && custoBrl) ? vendaVista - custoBrl : null;
                        const giroAlto = (s?.qty90 || 0) >= 10;
                        const semVenda = !s || (s.qty365 === 0);
                        const codigoDivergente = !!(cat && normalizeCrossMatchSku(it.sku) && normalizeCrossMatchSku(it.sku) !== normalizeCrossMatchSku(cat.sku));
                        const sinal = codigoDivergente ? "Rever código" : !cat ? "Sem vínculo catálogo" : semVenda ? "Sem giro 365d" : giroAlto ? "Giro alto" : "OK";
                        const sinalClass = codigoDivergente ? "bg-red-100 text-red-800" : !cat ? "bg-slate-100 text-slate-700" : semVenda ? "bg-amber-100 text-amber-800" : giroAlto ? "bg-emerald-100 text-emerald-800" : "bg-blue-100 text-blue-800";
                        return (
                          <tr key={`${it.fornecedor}-${it.skuNorm}-${idx}`} className="border-t align-top hover:bg-muted/20">
                            <td className="px-2 py-2 min-w-[200px] max-w-[240px]">
                              <div className="flex items-center gap-2">
                                <ProductPhoto sources={[getItemPhoto(it), cat?.image || "", it.photo, magentoImages[normalizeCrossMatchSku(it.sku)] || "", magentoImages[normalizeCrossMatchSku(skuLinks[normalizeCrossMatchSku(it.sku)] || "")] || ""]} size="w-10 h-10" />
                                <div className="min-w-0">
                                  <div className="font-medium line-clamp-2">{cat?.title || it.nome || "—"}</div>
                                  <div className="text-muted-foreground truncate">{cat?.brand || ""}{cat?.availability ? ` · ${cat.availability}` : ""}</div>
                                  {fiscal?.ncm ? <div className="text-[12px] text-muted-foreground font-mono">NCM {fiscal.ncm}{fiscal.ipi ? ` · IPI ${fiscal.ipi}%` : ""}</div> : null}
                                  {cat?.link ? <a href={cat.link} target="_blank" rel="noreferrer" className="text-[12px] text-primary hover:underline">ver no site</a> : null}
                                </div>
                              </div>
                            </td>
                            <td className="px-2 py-2 font-mono max-w-[190px] break-words whitespace-normal">{it.sku || <span className="text-amber-600">sem SKU identificado</span>}{it.codigoFabricante ? <div className="text-[12px] text-muted-foreground">Fab.: {it.codigoFabricante}</div> : null}{it.ean ? <div className="text-[12px] text-muted-foreground">EAN: {it.ean}</div> : null}</td>
                            <td className="px-2 py-2 min-w-[180px]"><div className="font-medium">{it.fornecedor}</div><div className="text-muted-foreground">Q:{it.quote || "—"} · Inv:{it.invoice || "—"}</div></td>
                            <td className="px-2 py-2 font-mono whitespace-nowrap">{num(it.qty)}</td>
                            <td className="px-2 py-2 font-mono whitespace-nowrap">{money(it.unit)}</td>
                            <td className="px-2 py-2 font-mono whitespace-nowrap">{it.costTaxUsd ? <>{money(it.costTaxUsd, "USD")}{custoBrl ? <div className="text-[12px] text-muted-foreground">{money(custoBrl, "BRL")} @ {usdBrl?.toFixed(2)}</div> : null}</> : "—"}</td>
                            <td className="px-2 py-2 font-mono whitespace-nowrap">{money(it.total)}</td>
                            <td className="px-2 py-2 text-[12px] min-w-[150px]"><div className="font-medium">{allItems.filter(other => other.skuNorm && other.skuNorm === it.skuNorm).length} importações do mesmo SKU</div><div className="text-muted-foreground">{num(allItems.filter(other => other.skuNorm && other.skuNorm === it.skuNorm).reduce((sum, other) => sum + (other.qty || 0), 0))} un. compradas no total (não é estoque)</div></td>
                            <td className="px-2 py-2 whitespace-nowrap">{it.embarque || it.previsao || "—"}</td>
                            <td className="px-2 py-2 font-mono whitespace-nowrap">{it.inventory?.qty ?? "—"}{it.inventory?.isInStock === false ? <div className="text-[12px] text-red-600">Indisponível</div> : it.inventory?.isInStock === true ? <div className="text-[12px] text-emerald-600">Disponível</div> : null}</td>
                            <td className="px-2 py-2 font-mono whitespace-nowrap">{vendaVista ? <><span className="text-[12px] text-muted-foreground">à vista </span>{money(vendaVista, "BRL")}</> : "—"}{margem !== null ? <div className={`text-[12px] ${margem>=0?"text-emerald-600":"text-red-600"}`}>margem {margem.toFixed(1)}%{lucroUn !== null ? ` · lucro ${money(lucroUn, "BRL")}/un` : ""} s/ venda à vista</div> : null}{fiscal?.valorVista ? <div className="text-[12px] text-muted-foreground">custo fisc. {money(fiscal.valorVista, "BRL")}</div> : null}</td>
                            {([s?.qty30, s?.qty60, s?.qty90, s?.qty180, s?.qty365] as Array<number | undefined>).map((q, qi) => (
                              <td key={qi} className="px-2 py-2 font-mono whitespace-nowrap">{s && q !== undefined ? `${num(q)} un` : "—"}</td>
                            ))}
                            <td className="px-2 py-2 font-mono whitespace-nowrap">{(() => { const comprado = allItems.filter(o => o.skuNorm && o.skuNorm === it.skuNorm).reduce((sum, o) => sum + (o.qty || 0), 0); const vend = s?.qty365 || 0; const est = it.inventory?.qty ?? null; const saida = est !== null && comprado > 0 ? Math.max(0, comprado - est) : null; return <>Comprado: {num(comprado)}<div className="text-[12px] text-muted-foreground">Estoque atual: {est !== null ? num(est) : "—"}</div><div className="text-[12px]">Saída estimada: {saida !== null ? `${num(saida)} (${Math.round((saida / comprado) * 100)}%)` : "—"}</div><div className="text-[12px] text-muted-foreground">Vendido no sistema (12m): {num(vend)}</div></>; })()}</td>
                            <td className="px-2 py-2 whitespace-nowrap">{s?.ultimaVenda ? s.ultimaVenda.slice(0,10) : "—"}</td>
                            <td className="px-2 py-2"><span className={`inline-flex px-2 py-0.5 rounded text-[12px] font-mono ${sinalClass}`}>{sinal}</span><Button type="button" size="sm" variant="outline" className="mt-1 h-7 px-2 text-[12px] block" onClick={() => { setLinkTarget({ sku: it.sku, nome: it.nome, codigoFabricante: it.codigoFabricante }); setLinkQuery(""); setLinkPick(null); }}>{skuLinks[normalizeCrossMatchSku(it.sku)] ? `Vinculado: ${skuLinks[normalizeCrossMatchSku(it.sku)]}` : "Vincular SKU"}</Button>{it.skuNorm ? <Button type="button" size="sm" variant="ghost" className="mt-1 h-7 px-2 text-[12px]" onClick={() => setExpandedProductSku(expandedProductSku === it.skuNorm ? null : it.skuNorm)}>{expandedProductSku === it.skuNorm ? "Fechar histórico" : "Ver histórico"}</Button> : null}</td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
                <Dialog open={!!linkTarget} onOpenChange={(open) => { if (!open) { setLinkTarget(null); setLinkPick(null); } }}>
                  <DialogContent className="max-w-2xl max-h-[85vh] overflow-y-auto">
                    <DialogHeader><DialogTitle>Vincular SKU do fornecedor ao catálogo</DialogTitle></DialogHeader>
                    {linkTarget ? (() => {
                      const tokens = (v: string) => new Set(norm(v).split(" ").filter(t => t.length > 1));
                      const src = tokens(`${linkTarget.nome} ${linkTarget.codigoFabricante} ${linkTarget.sku}`);
                      const q = norm(linkQuery);
                      const scored = (data?.catalog || [])
                        .map(c => {
                          const t = tokens(`${c.title} ${c.sku}`);
                          let inter = 0; src.forEach(x => { if (t.has(x)) inter++; });
                          const score = inter / Math.max(1, Math.min(src.size, t.size));
                          return { c, score };
                        })
                        .filter(x => q ? norm(`${x.c.title} ${x.c.sku}`).includes(q) : x.score > 0)
                        .sort((a, b) => b.score - a.score)
                        .slice(0, 8);
                      const keyNorm = normalizeCrossMatchSku(linkTarget.sku);
                      const save = async (catalogSku: string | null) => {
                        if (!keyNorm) { toast.error("Este item não tem SKU/código para vincular."); return; }
                        setLinkSaving(true);
                        try {
                          const tbl = (supabase as any).from("compras_china_sku_links");
                          const { error } = catalogSku
                            ? await tbl.upsert({ supplier_sku: keyNorm, catalog_sku: catalogSku }, { onConflict: "supplier_sku" })
                            : await tbl.delete().eq("supplier_sku", keyNorm);
                          if (error) throw error;
                          setSkuLinks(prev => { const n = { ...prev }; if (catalogSku) n[keyNorm] = catalogSku; else delete n[keyNorm]; return n; });
                          toast.success(catalogSku ? "SKU vinculado." : "Vínculo removido.");
                          setLinkTarget(null); setLinkPick(null);
                        } catch (e: any) {
                          toast.error(e?.message || "Não foi possível salvar o vínculo (a tabela compras_china_sku_links existe?).");
                        } finally { setLinkSaving(false); }
                      };
                      return (
                        <div className="space-y-3 text-base">
                          <div className="rounded border p-2 bg-muted/30"><div className="text-[12px] text-muted-foreground">Item da planilha</div><div className="font-medium">{linkTarget.nome || "—"}</div><div className="font-mono text-sm">{linkTarget.sku || "sem SKU"}{linkTarget.codigoFabricante ? ` · Fab.: ${linkTarget.codigoFabricante}` : ""}</div></div>
                          <Input placeholder="Buscar no catálogo por nome ou SKU (vazio = sugestões por descrição parecida)" value={linkQuery} onChange={(e) => setLinkQuery(e.target.value)} />
                          <div className="space-y-1">
                            {scored.length === 0 ? <div className="text-sm text-muted-foreground">Nenhuma sugestão. Busque pelo nome ou SKU.</div> : scored.map(({ c, score }) => (
                              <button key={c.sku} type="button" onClick={() => setLinkPick(c)} className={`w-full flex items-center gap-2 rounded border p-2 text-left hover:bg-muted/40 ${linkPick?.sku === c.sku ? "border-primary bg-primary/5" : ""}`}>
                                <ProductPhoto sources={[c.image, magentoImages[normalizeCrossMatchSku(c.sku)] || ""]} size="w-10 h-10" />
                                <div className="min-w-0 flex-1"><div className="line-clamp-2">{c.title}</div><div className="font-mono text-[12px] text-muted-foreground">{c.sku}{c.priceVista ? ` · à vista ${money(c.priceVista, "BRL")}` : ""}</div></div>
                                {!q ? <span className="text-[12px] font-mono text-muted-foreground">{Math.round(score * 100)}%</span> : null}
                              </button>
                            ))}
                          </div>
                          {linkPick ? <div className="rounded border border-primary/40 p-2 text-sm">Unir <b>{linkTarget.sku || linkTarget.nome}</b> com <b>{linkPick.sku}</b> ({linkPick.title})? Confira antes de confirmar: o vínculo vale para todas as planilhas.</div> : null}
                          <div className="flex justify-between gap-2">
                            <Button type="button" variant="ghost" size="sm" disabled={linkSaving || !skuLinks[keyNorm]} onClick={() => save(null)}>Remover vínculo</Button>
                            <Button type="button" size="sm" disabled={!linkPick || linkSaving} onClick={() => linkPick && save(linkPick.sku)}>Confirmar vínculo</Button>
                          </div>
                        </div>
                      );
                    })() : null}
                  </DialogContent>
                </Dialog>
                {expandedProductSku ? (() => {
                  const current = allItems.filter(item => item.skuNorm === expandedProductSku);
                  const past = (data?.purchases || []).filter(item => normalizeInventorySku(item.sku) === expandedProductSku);
                  const purchaseHistoryLimited = isPurchaseHistoryLimited(data?.warnings || []);
                  const qty = current.reduce((sum, item) => sum + (item.qty || 0), 0);
                  const total = current.reduce((sum, item) => sum + (item.total || 0), 0);
                  return (
                    <Card className="mt-3">
                      <CardHeader className="pb-2"><div className="flex items-center justify-between gap-2"><CardTitle className="text-base">Histórico de compras · {expandedProductSku}</CardTitle><Button size="sm" variant="ghost" onClick={() => setExpandedProductSku(null)}>Fechar</Button></div></CardHeader>
                      <CardContent className="space-y-3">
                        <div className="grid grid-cols-2 md:grid-cols-4 gap-2">
                          <div className="rounded border p-2"><div className="text-[12px] text-muted-foreground">Registos actuais</div><div className="font-semibold">{current.length}</div></div>
                          <div className="rounded border p-2"><div className="text-[12px] text-muted-foreground">Quantidade actual</div><div className="font-semibold">{num(qty)} un.</div></div>
                          <div className="rounded border p-2"><div className="text-[12px] text-muted-foreground">Total actual USD</div><div className="font-semibold">{money(total)}</div></div>
                          <div className="rounded border p-2"><div className="text-[12px] text-muted-foreground">Compras anteriores</div><div className="font-semibold">{past.length}</div></div>
                        </div>
                        <div className="grid grid-cols-1 xl:grid-cols-2 gap-3">
                          <div className="rounded border p-2"><div className="mb-2 text-sm font-semibold">Importações actuais</div>
                            {current.length ? <div className="overflow-x-auto"><table className="w-full text-[13px]"><thead><tr className="border-b text-left"><th className="p-2">Fornecedor</th><th className="p-2">Quote / Invoice</th><th className="p-2">Qtd.</th><th className="p-2">Unit. USD</th><th className="p-2">Total USD</th><th className="p-2">Embarque</th></tr></thead><tbody>{current.map((item, index) => <tr key={index} className="border-b"><td className="p-2">{item.fornecedor}</td><td className="p-2">{item.quote || "—"} / {item.invoice || "—"}</td><td className="p-2">{num(item.qty)}</td><td className="p-2">{money(item.unit, item.currency || getItemCurrency(item))}</td><td className="p-2">{money(item.total, item.currency || getItemCurrency(item))}</td><td className="p-2">{item.embarque || item.previsao || "—"}</td></tr>)}</tbody></table></div> : <p className="text-sm text-muted-foreground">Sem registos actuais.</p>}
                          </div>
                          <div className="rounded border p-2"><div className="mb-2 text-sm font-semibold">Histórico anterior no sistema</div>
                            {past.length ? <div className="space-y-2"><div className="overflow-x-auto"><table className="w-full text-[13px]"><thead><tr className="border-b text-left"><th className="p-2">Data</th><th className="p-2">Fornecedor</th><th className="p-2">Qtd.</th><th className="p-2">Total USD</th><th className="p-2">Unit. BRL</th></tr></thead><tbody>{past.map((item, index) => <tr key={index} className="border-b"><td className="p-2">{item.purchaseDate || "—"}</td><td className="p-2">{item.supplier || "—"}</td><td className="p-2">{num(item.qty)}</td><td className="p-2">{money(item.totalUsd)}</td><td className="p-2">{money(item.unitBrl, "BRL")}</td></tr>)}</tbody></table></div>{purchaseHistoryLimited ? <p className="text-[12px] text-amber-700">Atenção: o sistema carregou apenas os 2.000 registos mais recentes. Podem existir compras mais antigas deste SKU que não aparecem aqui.</p> : null}</div> : <p className="text-sm text-muted-foreground">{purchaseHistoryLimited ? "Este SKU não aparece nos 2.000 registos mais recentes. Podem existir compras anteriores fora do limite carregado." : "Não há compras anteriores deste SKU na tabela de histórico."}</p>}
                          </div>
                        </div>
                        <p className="text-[12px] text-muted-foreground">Correspondência por código exacto normalizado. Os valores actuais em USD e os custos históricos em BRL ficam separados para evitar comparar moedas diferentes.</p>
                      </CardContent>
                    </Card>
                  );
                })() : null}
                <p className="text-[13px] text-muted-foreground">A tabela mostra até 250 resultados por vez. Use a pesquisa e os filtros de fornecedor e vínculo para reduzir a lista. Itens com "Giro alto" merecem análise de recompra; "Sem giro 365d" podem indicar stock parado, mas confirme se o SKU está correctamente associado.</p>
              </CardContent>
            </Card>
          </TabsContent>


          <TabsContent value="cronograma" className="space-y-4">
            <Card>
              <CardHeader className="pb-3"><CardTitle className="text-base">Cronograma unificado (IMPORTAÇÕES)</CardTitle></CardHeader>
              <CardContent className="space-y-3">
                <div className="grid grid-cols-1 md:grid-cols-4 gap-3">
                  <div className="relative md:col-span-2">
                    <Search className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground" />
                    <Input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Buscar fornecedor, invoice, trade, status..." className="pl-9" />
                  </div>
                  <select value={supplierFilter} onChange={(e) => setSupplierFilter(e.target.value)} className="h-10 rounded-md border border-input bg-background px-3 text-base">
                    <option value="all">Todos fornecedores</option>
                    {fornecedores.map((f) => <option key={f} value={f}>{f}</option>)}
                  </select>
                  <select value={empresaFilter} onChange={(e) => setEmpresaFilter(e.target.value)} className="h-10 rounded-md border border-input bg-background px-3 text-base">
                    <option value="all">HF + Hórus</option>
                    <option value="HF">HF</option>
                    <option value="HORUS">Hórus</option>
                    <option value="MISTO">Misto</option>
                  </select>
                </div>
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="inline-flex rounded-lg border bg-muted/30 p-1" role="group" aria-label="Visualização do cronograma">
                    <Button type="button" size="sm" variant={scheduleView === "financeiro" ? "default" : "ghost"} onClick={() => setScheduleView("financeiro")}>Financeiro</Button>
                    <Button type="button" size="sm" variant={scheduleView === "logistica" ? "default" : "ghost"} onClick={() => setScheduleView("logistica")}>Logística</Button>
                  </div>
                  <span className="text-sm text-muted-foreground">{scheduleView === "financeiro" ? "Pagamentos, valores e saldos" : "Volumes, documentos e percurso da carga"}</span>
                </div>
                <MobileSort options={scheduleColumns} sort={cronoSort} onSort={setCronoSort} />
                <SyncedCronogramaScroller>
                  <table className={`w-full text-sm table-auto ${scheduleView === "financeiro" ? "min-w-[1180px]" : "min-w-[1300px]"}`}>
                    <thead className="bg-card sticky top-0 z-20 shadow-[0_1px_0_hsl(var(--border))]"><tr className="text-left">
                      {scheduleColumns.map((h) => (
                        <th key={h} className={`px-3 py-2 font-mono font-semibold text-muted-foreground whitespace-nowrap ${h === "#" ? "sticky left-0 z-30 w-[56px] min-w-[56px] bg-muted text-center" : h === "Fornecedor" ? "sticky left-[56px] z-30 w-[190px] min-w-[190px] bg-muted" : ""}`}><SortLabel label={h} k={h} sort={cronoSort} onSort={(k) => setCronoSort(prev => nextSort(prev, k))} /></th>
                      ))}
                    </tr></thead>
                    <tbody>
                      {loading && !data ? (
                        <tr><td colSpan={scheduleColumns.length} className="px-3 py-10 text-center text-muted-foreground">Lendo planilha e normalizando dados...</td></tr>
                      ) : filtered.length === 0 ? (
                        <tr><td colSpan={scheduleColumns.length} className="px-3 py-10 text-center text-muted-foreground">Nenhum registro encontrado.</td></tr>
                      ) : sortRows(filtered as any[], cronoSort, {
                        "#": (r: any) => Number(r.numero) || 0, "Fornecedor": (r: any) => norm(r.fornecedor), "Status": (r: any) => norm(r.status), "Valor USD": (r: any) => r.valorTotalUsd,
                        "30% (data/valor)": (r: any) => r.pag30Valor, "70% (data/valor)": (r: any) => r.pag70Valor, "Frete USD": (r: any) => r.freteUsd, "Impostos": (r: any) => parseNumber(r.impostos) ?? norm(r.impostos),
                        "Saldo HF": (r: any) => r.saldoHf, "Saldo Hórus": (r: any) => r.saldoHorus, "Peso": (r: any) => r.peso, "CBM": (r: any) => r.cbm, "QTY": (r: any) => parseNumber(r.qty),
                        "Invoice": (r: any) => norm(r.invoice), "Trade": (r: any) => norm(r.trade), "Embarque": (r: any) => dateKey(r.embarqueChina), "Prev. Navio": (r: any) => dateKey(r.previsaoNavio),
                        "Chegada Galpão": (r: any) => dateKey(r.chegadaGalpao), "Empresa": (r: any) => norm(r.empresa),
                        "Alerta": (r: any) => (dateToTs(r.previsaoNavio) > 0 && dateToTs(r.previsaoNavio) < Date.now() - 7 * 86400000 && !r.chegadaGalpao ? 0 : !r.invoice ? 1 : 2),
                      }).map((r: any, idx: number) => {
                        const atrasado = dateToTs(r.previsaoNavio) > 0 && dateToTs(r.previsaoNavio) < Date.now() - 7*86400000 && !r.chegadaGalpao;
                        const pend70 = /a pagar|pend|aguard/i.test(r.pag70Status || "") && (r.pag70Valor || 0) > 0;
                        const alerta = atrasado ? "Atraso" : pend70 ? "70% pendente" : (!r.invoice ? "Sem invoice" : "");
                        const values: Record<string, ReactNode> = {
                          "#": <span className="whitespace-nowrap tabular-nums">{r.numero}</span>,
                          "Fornecedor": <span className="font-medium">{r.fornecedor}</span>,
                          "Status": <span className={`inline-flex px-2 py-0.5 rounded border text-[12px] font-mono ${statusColor(r.status)}`}>{r.status || "—"}</span>,
                          "Valor USD": <span className="font-mono">{money(r.valorTotalUsd)}</span>,
                          "30% (data/valor)": <><div>{r.pag30Status || "—"}</div><div className="text-muted-foreground">{money(r.pag30Valor)} {r.pag30Dolar ? `(USD ${num(r.pag30Dolar)})` : ""}</div></>,
                          "70% (data/valor)": <><div>{r.pag70Status || "—"}</div><div className="text-muted-foreground">{money(r.pag70Valor)} {r.pag70Dolar ? `(USD ${num(r.pag70Dolar)})` : ""}</div></>,
                          "Frete USD": <span className="font-mono">{money(r.freteUsd)}</span>,
                          "Impostos": <span className="font-mono">{r.impostos || "—"}</span>,
                          "Saldo HF": <span className="font-mono">{money(r.saldoHf)}</span>,
                          "Saldo Hórus": <span className="font-mono">{money(r.saldoHorus)}</span>,
                          "Peso": <span className="font-mono">{num(r.peso)}</span>,
                          "CBM": <span className="font-mono">{num(r.cbm)}</span>,
                          "QTY": <span className="font-mono">{num(r.qty)}</span>,
                          "Invoice": <span className="block max-w-[180px] truncate" title={r.invoice}>{r.invoice || "—"}</span>,
                          "Trade": <span className="block max-w-[160px] truncate" title={r.trade}>{r.trade || "—"}</span>,
                          "Embarque": <span className="whitespace-nowrap">{r.embarqueChina || "—"}</span>,
                          "Prev. Navio": <span className="whitespace-nowrap">{r.previsaoNavio || "—"}</span>,
                          "Chegada Galpão": <span className="whitespace-nowrap">{r.chegadaGalpao || "—"}</span>,
                          "Empresa": <Badge variant="outline">{r.empresa || "—"}</Badge>,
                          "Alerta": alerta ? <Badge variant={atrasado ? "destructive" : "outline"}>{alerta}</Badge> : <span className="text-muted-foreground">—</span>,
                        };
                        return (
                          <tr key={`${r.numero}-${r.fornecedor}-${idx}`} className="border-t hover:bg-muted/20 align-top">
                            {scheduleColumns.map((column) => (
                              <td key={column} className={`px-3 py-2 ${column === "#" ? "sticky left-0 z-20 w-[56px] min-w-[56px] whitespace-nowrap bg-background text-center font-mono" : column === "Fornecedor" ? "sticky left-[56px] z-20 w-[190px] min-w-[190px] bg-background font-medium shadow-[2px_0_3px_-2px_hsl(var(--border))]" : ""} ${["30% (data/valor)","70% (data/valor)","Embarque","Prev. Navio","Chegada Galpão"].includes(column) ? "whitespace-nowrap" : ""}`}>{values[column]}</td>
                            ))}
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </SyncedCronogramaScroller>
                <p className="text-[13px] text-muted-foreground">Mostrando {filtered.length} de {cronograma.length} registros normalizados da aba IMPORTAÇÕES. Dados lidos somente da planilha (sem escrita no Google).</p>
              </CardContent>
            </Card>
          </TabsContent>

          <TabsContent value="erros" className="space-y-4">
            <Card>
              <CardHeader className="pb-2"><CardTitle className="text-base flex items-center gap-2"><AlertTriangle className="w-4 h-4 text-amber-500" />Alertas e possíveis erros de informação</CardTitle>
                <p className="text-sm text-muted-foreground">Validações automáticas para agir rápido: pagamentos pendentes, datas faltando, atraso, invoice duplicada, itens sem SKU, etc.</p>
              </CardHeader>
              <CardContent>
                <div className="flex gap-2 mb-3 flex-wrap">
                  <Badge variant="destructive">{issues.filter(i=>i.severidade==='alta').length} altos</Badge>
                  <Badge variant="outline" className="border-amber-300 text-amber-700">{issues.filter(i=>i.severidade==='media').length} médios</Badge>
                  <Badge variant="secondary">{issues.filter(i=>i.severidade==='baixa').length} baixos</Badge>
                </div>
                <MobileSort options={["Severidade","Tipo","Fornecedor","Detalhe","Referência"]} sort={issueSort} onSort={setIssueSort} />
                <div className="overflow-auto border rounded-md max-h-[560px]">
                  <table className="w-full text-sm min-w-[900px]">
                    <thead className="bg-card sticky top-0 z-20 shadow-[0_1px_0_hsl(var(--border))]"><tr>
                      {["Severidade","Tipo","Fornecedor","Detalhe","Referência"].map(h => <th key={h} className="bg-card px-3 py-2 text-left font-mono text-muted-foreground"><SortLabel label={h} k={h} sort={issueSort} onSort={(k) => setIssueSort(prev => nextSort(prev, k))} /></th>)}
                    </tr></thead>
                    <tbody>
                      {issues.length === 0 ? <tr><td colSpan={5} className="px-3 py-8 text-center text-muted-foreground">Nenhum alerta encontrado.</td></tr> :
                        sortRows(issues as any[], issueSort, {
                          "Severidade": (i: any) => (i.severidade === "alta" ? 3 : i.severidade === "media" ? 2 : 1), "Tipo": (i: any) => norm(i.tipo),
                          "Fornecedor": (i: any) => norm(i.fornecedor), "Detalhe": (i: any) => norm(i.detalhe), "Referência": (i: any) => norm(i.ref),
                        }).map((i: any, idx: number) => (
                          <tr key={idx} className="border-t align-top">
                            <td className="px-3 py-2"><Badge variant={i.severidade==='alta'?'destructive':i.severidade==='media'?'outline':'secondary'}>{i.severidade}</Badge></td>
                            <td className="px-3 py-2 font-medium">{i.tipo}</td>
                            <td className="px-3 py-2">{i.fornecedor}</td>
                            <td className="px-3 py-2 text-muted-foreground">{i.detalhe}</td>
                            <td className="px-3 py-2 font-mono">{i.ref}</td>
                          </tr>
                        ))}
                    </tbody>
                  </table>
                </div>
              </CardContent>
            </Card>
          </TabsContent>


          <TabsContent value="fornecedores" className="space-y-4">
            <SupplierScore shipments={scoreShipments} prices={scorePrices} products={scoreProducts} />
            <LotDefects lots={arrivedLots} units={lotUnits} />
            <div className="grid grid-cols-1 lg:grid-cols-4 gap-4">
              <Card className="lg:col-span-1">
                <CardHeader className="pb-2"><CardTitle className="text-base">Fornecedores / abas</CardTitle></CardHeader>
                <CardContent className="p-2">
                  <div className="max-h-[560px] overflow-auto space-y-1">
                    {(data?.suppliers || []).map((s) => (
                      <button key={s.name} onClick={() => setSelectedSupplier(s.name)} className={`w-full text-left px-3 py-2 rounded-md border text-sm transition-colors ${(activeSupplier?.name === s.name) ? "bg-primary/10 border-primary/30" : "hover:bg-muted border-transparent"}`}>
                        <div className="font-medium truncate">{s.name}</div>
                        <div className="text-muted-foreground font-mono">{s.quotes.length} quotes · {s.itemCount} itens · {money(s.totalUsd || null)}</div>
                      </button>
                    ))}
                    {!loading && (data?.suppliers?.length || 0) === 0 && <p className="text-sm text-muted-foreground p-2">Nenhuma aba de fornecedor carregada (ou fallback CSV ativo).</p>}
                  </div>
                </CardContent>
              </Card>
              <Card className="lg:col-span-3">
                <CardHeader className="pb-2"><CardTitle className="text-base flex items-center justify-between gap-2"><span>{activeSupplier?.name || "Selecione um fornecedor"}</span>{activeSupplier && <Badge variant="secondary">{activeSupplier.itemCount} itens normalizados</Badge>}</CardTitle>{activeSupplier && <p className="text-[13px] text-muted-foreground">{magentoImagesLoading ? "A procurar imagens dos SKUs no Magento…" : magentoImagesError || `${Object.keys(magentoImages).length} imagens do Magento carregadas por SKU`}</p>}</CardHeader>
                <CardContent className="space-y-4">
                  {!activeSupplier ? (
                    <p className="text-base text-muted-foreground">Selecione uma aba de fornecedor para ver os dados unificados.</p>
                  ) : activeSupplier.quotes.length === 0 ? (
                    <p className="text-base text-muted-foreground">Aba sem blocos QUOTE reconhecidos automaticamente. Os dados brutos existem na planilha.</p>
                  ) : activeSupplier.quotes.map((q, qi) => (
                    <div key={`${q.quote}-${qi}`} className="border rounded-lg p-3 space-y-3">
                      <div className="flex flex-wrap items-center gap-2 justify-between">
                        <div className="flex flex-wrap items-center gap-2">
                          <Badge>QUOTE {q.quote || qi + 1}</Badge>
                          {q.importador && <Badge variant="outline">Importador: {q.importador}</Badge>}
                          {q.invoice && <Badge variant="outline">Invoice: {q.invoice}</Badge>}
                          {q.trade && <Badge variant="outline">Trade: {q.trade}</Badge>}
                        </div>
                        <div className="text-sm font-mono text-muted-foreground">{money(q.totalUsd)} · Peso {num(q.pesoKg)} kg · CBM {num(q.cbm)} · QTY {q.qty || "—"}</div>
                      </div>
                      <div className="text-[13px] text-muted-foreground flex flex-wrap gap-x-4 gap-y-1">
                        {q.embarqueChina && <span>Embarque: {q.embarqueChina}</span>}
                        {q.previsaoNavio && <span>Prev. navio: {q.previsaoNavio}</span>}
                        {q.pagamentos && <span>Pagamentos: {q.pagamentos}</span>}
                      </div>
                      <div className="overflow-auto border rounded-md">
                        <table className="w-full text-[13px] min-w-[980px]">
                          <thead className="bg-muted/40"><tr>{["Foto","Produto","Característica","QTY","Valor compra","Total","SKU/Código","Peso un.","CBM un.","Match catálogo / vendas"].map(h => (<th key={h} className="px-2 py-1.5 text-left font-mono text-muted-foreground">{h}</th>))}</tr></thead>
                          <tbody>
                            {q.items.length === 0 ? (
                              <tr><td colSpan={10} className="px-2 py-4 text-center text-muted-foreground">Sem itens reconhecidos neste bloco.</td></tr>
                            ) : q.items.map((it, ii) => {
                              const get = (...keys: string[]) => keys.map(k => it[k]).find(v => toText(v)) || "";
                              const sku = getItemSku(it);
                              const productName = getItemName(it) || get("PRODUTO", "Produto", "ITEM", "Descrição");
                              const quantity = getItemQty(it);
                              const unitPrice = getItemUnit(it);
                              const declaredTotal = getItemTotal(it);
                              const totalPrice = declaredTotal ?? (unitPrice !== null && quantity !== null ? unitPrice * quantity : null);
                              const displayCurrencies = getItemDisplayCurrencies(it);
                              const cat = findCatalogProduct(sku, productName);
                              const sales = data?.salesBySku?.[normalizeInventorySku(sku)];
                              const imageSources = [...getItemPhotoCandidates(it), cat?.image || "", magentoImages[normalizeCrossMatchSku(sku)] || ""];
                              return (
                                <tr key={ii} className="border-t align-top">
                                  <td className="px-2 py-1.5"><ProductPhoto sources={imageSources} /></td>
                                  <td className="px-2 py-1.5 min-w-[220px]"><div className="font-medium">{productName || "—"}</div>{cat?.title && cat.title !== productName && <div className="text-muted-foreground line-clamp-1">{cat.title}</div>}</td>
                                  <td className="px-2 py-1.5 min-w-[200px] text-muted-foreground whitespace-pre-wrap">{get("Caracteristica","Característica","DESCRIÇÃO","Descricao","Description","Specification") || "—"}</td>
                                  <td className="px-2 py-1.5 font-mono">{quantity !== null ? num(quantity) : "—"}</td>
                                  <td className="px-2 py-1.5 font-mono">{unitPrice !== null ? money(unitPrice, displayCurrencies.unitCurrency) : "—"}</td>
                                  <td className="px-2 py-1.5 font-mono">
                                    {totalPrice !== null ? money(totalPrice, displayCurrencies.totalCurrency) : "—"}
                                    {displayCurrencies.conflict ? <div className="text-[12px] text-amber-700 font-sans" title="A moeda do preço unitário difere da moeda do total da linha.">Moedas divergentes: unitário {displayCurrencies.unitCurrency} · total {displayCurrencies.totalCurrency}</div> : null}
                                  </td>
                                  <td className="px-2 py-1.5 font-mono">{sku || getItemManufacturerCode(it) || getItemEan(it) || "—"}</td>
                                  <td className="px-2 py-1.5 font-mono">{get("PESO UNITARIO ","PESO UNITARIO","PESO UNITARIO COM EMBALAGEM EM KILO")}</td>
                                  <td className="px-2 py-1.5 font-mono">{get("CBM UNITARIO","CBM UNITARIO ")}</td>
                                  <td className="px-2 py-1.5">{cat ? <div className="text-emerald-700">Catálogo: {money(cat.price, "BRL")}</div> : <div className="text-muted-foreground">Sem match</div>}{sales ? <div className="text-muted-foreground">Vendas 90d: {num(sales.qty90)} un</div> : null}</td>
                                </tr>
                              );
                            })}
                          </tbody>
                        </table>
                      </div>
                    </div>
                  ))}
                </CardContent>
              </Card>
            </div>
          </TabsContent>

          <TabsContent value="aux" className="space-y-4">
            <div className="grid grid-cols-1 gap-4">
              {(data?.aux || []).map((sheet) => (
                <Card key={sheet.name}>
                  <CardHeader className="pb-2"><CardTitle className="text-base flex items-center justify-between"><span>{sheet.name}</span><Badge variant="outline">{sheet.rows.length} linhas</Badge></CardTitle></CardHeader>
                  <CardContent>
                    <div className="overflow-auto border rounded-md max-h-[420px]">
                      <table className="w-full text-[13px] min-w-[700px]">
                        <thead className="bg-card sticky top-0 z-20 shadow-[0_1px_0_hsl(var(--border))]"><tr>{sheet.headers.slice(0, 16).map((h) => <th key={h} className="px-2 py-1.5 text-left font-mono text-muted-foreground whitespace-nowrap">{h}</th>)}</tr></thead>
                        <tbody>
                          {sheet.rows.slice(0, 200).map((r, i) => (
                            <tr key={i} className="border-t">{sheet.headers.slice(0, 16).map((h) => <td key={h} className="px-2 py-1.5 whitespace-nowrap max-w-[260px] truncate" title={toText(r[h])}>{toText(r[h]) || "—"}</td>)}</tr>
                          ))}
                          {sheet.rows.length === 0 && <tr><td colSpan={sheet.headers.length || 1} className="px-2 py-6 text-center text-muted-foreground">Sem dados.</td></tr>}
                        </tbody>
                      </table>
                    </div>
                  </CardContent>
                </Card>
              ))}
              {!loading && (data?.aux?.length || 0) === 0 && <Card><CardContent className="py-8 text-base text-muted-foreground">Abas auxiliares não carregadas (fallback CSV lê apenas IMPORTAÇÕES).</CardContent></Card>}
              {(data?.ignored?.length || 0) > 0 && <p className="text-[13px] text-muted-foreground">Abas ignoradas (fora do escopo Compras China): {data?.ignored.join(", ")}</p>}
            </div>
          </TabsContent>

          <TabsContent value="custos" className="space-y-4">
            <Card>
              <CardHeader className="pb-2"><CardTitle className="text-base flex items-center gap-2"><TrendingUp className="w-4 h-4" />Evolução de preços e comparação por fornecedor</CardTitle></CardHeader>
              <CardContent className="space-y-3">
                <p className="text-[13px] text-muted-foreground">Cada análise mantém SKU e moeda separados. A média ponderada só aparece quando todas as observações têm quantidade válida. O histórico antigo em BRL não é comparado com preços USD, EUR ou CNY. Linhas com moeda diferente entre preço unitário e total ficam fora das análises até serem corrigidas.</p>
                {priceAnalysis.length ? (
                  <div className="overflow-auto rounded-md border">
                    <Table>
                      <TableHeader><TableRow><TableHeaderCell>Produto / SKU</TableHeaderCell><TableHeaderCell>Moeda</TableHeaderCell><TableHeaderCell>Menor</TableHeaderCell><TableHeaderCell>Maior</TableHeaderCell><TableHeaderCell>Média ponderada</TableHeaderCell><TableHeaderCell>Variação</TableHeaderCell><TableHeaderCell>Evolução por data</TableHeaderCell><TableHeaderCell>Fornecedores e registos</TableHeaderCell></TableRow></TableHeader>
                      <TableBody>
                        {priceAnalysis.slice(0, 50).map(item => <TableRow key={item.sku + item.currency}>
                          <TableCell><div className="font-medium">{item.productName}</div><div className="text-[12px] text-muted-foreground">{item.sku}</div></TableCell>
                          <TableCell>{item.currency}</TableCell>
                          <TableCell className="font-mono">{money(item.min, item.currency)}</TableCell>
                          <TableCell className="font-mono">{money(item.max, item.currency)}</TableCell>
                          <TableCell className="font-mono">{item.weightedAverage !== null ? money(item.weightedAverage, item.currency) : <span className="text-muted-foreground">Quantidade em falta</span>}</TableCell>
                          <TableCell className="font-semibold">{num(item.variationPct)}%</TableCell>
                          <TableCell className="min-w-[180px] text-sm">{item.points.slice(-4).map((point, index) => <div key={point.date + point.supplier + index} className="whitespace-nowrap"><span className="text-muted-foreground">{point.date || "Data não indicada"}</span>: {money(point.price, item.currency)}</div>)}</TableCell>
                          <TableCell className="min-w-[220px] text-sm">{item.suppliers.map(supplier => <div key={supplier.name}>{supplier.name}: {supplier.weightedAverage !== null ? money(supplier.weightedAverage, item.currency) : "Quantidade em falta"} ({supplier.observations} reg.)</div>)}</TableCell>
                        </TableRow>)}
                      </TableBody>
                    </Table>
                  </div>
                ) : <p className="text-base text-muted-foreground">Sem preços unitários válidos para analisar. Verifica se as folhas têm SKU, fornecedor, moeda e preço unitário.</p>}
                {priceAnalysis.some(item => item.points.length > 1) && <p className="text-[12px] text-muted-foreground">A variação mostra a diferença entre o menor e o maior preço observado no conjunto carregado. Datas disponíveis são preservadas na sequência de observações.</p>}
              </CardContent>
            </Card>

            <div className="grid grid-cols-1 xl:grid-cols-2 gap-4">
              <Card>
                <CardHeader className="pb-2"><CardTitle className="text-base flex items-center gap-2"><FileText className="w-4 h-4" />Análise de Custos</CardTitle></CardHeader>
                <CardContent>
                  <p className="text-[13px] text-muted-foreground mb-3">Breakdown de custos totais por item de despesa</p>
                  <div className="overflow-auto border rounded-md max-h-[420px]">
                    <Table>
                      <TableHeader>
                        <TableRow>
                          <TableHeaderCell>Item</TableHeaderCell>
                          <TableHeaderCell className="text-right">Valor (USD)</TableHeaderCell>
                        </TableRow>
                      </TableHeader>
                      <TableBody>
                        <TableRow>
                          <TableCell>Preço de Fábrica</TableCell>
                          <TableCell className="text-right">{money(ceo.factoryCost || 0)}</TableCell>
                        </TableRow>
                        <TableRow>
                          <TableCell>Frete</TableCell>
                          <TableCell className="text-right">{money(ceo.freightUsd || 0)}</TableCell>
                        </TableRow>
                        <TableRow>
                          <TableCell>Impostos</TableCell>
                          <TableCell className="text-right">{money(ceo.taxes || 0)}</TableCell>
                        </TableRow>
                        <TableRow><TableCell>Câmbio USD/BRL</TableCell><TableCell className="text-right text-muted-foreground">Não configurado</TableCell></TableRow>
                        <TableRow>
                          <TableCell>Outros Custos</TableCell>
                          <TableCell className="text-right">{money(ceo.otherCosts || 0)}</TableCell>
                        </TableRow>
                        <TableRow className="font-medium border-t pt-2">
                          <TableCell>CUSTO TOTAL</TableCell>
                          <TableCell className="font-medium text-emerald-600 text-right">{money(ceo.total || 0)}</TableCell>
                        </TableRow>
                      </TableBody>
                    </Table>
                  </div>
                  <p className="text-[12px] text-muted-foreground mt-2">Quando algum campo não está disponível, o custo total não é calculado automaticamente.</p>
                </CardContent>
              </Card>

              <Card>
                <CardHeader className="pb-2"><CardTitle className="text-base flex items-center gap-2"><Clock className="w-4 h-4" />Histórico de Compras</CardTitle></CardHeader>
                <CardContent>
                  <p className="text-[13px] text-muted-foreground mb-3">Últimas compras registradas</p>
                  <div className="overflow-auto border rounded-md max-h-[420px]">
                    <Table>
                      <TableHeader>
                        <TableRow>
                          <TableHeaderCell>Data</TableHeaderCell>
                          <TableHeaderCell>Fornecedor</TableHeaderCell>
                          <TableHeaderCell className="text-right">Qtde</TableHeaderCell>
                          <TableHeaderCell className="text-right">Total USD</TableHeaderCell>
                          <TableHeaderCell>SKU</TableHeaderCell>
                        </TableRow>
                      </TableHeader>
                      <TableBody>
                        {(data?.purchases || []).slice(0, 15).map((r, i) => (
                          <TableRow key={i}>
                            <TableCell>{r.purchaseDate}</TableCell>
                            <TableCell>{r.supplier}</TableCell>
                            <TableCell className="text-right">{num(r.qty)}</TableCell>
                            <TableCell className="text-right">{money(r.totalUsd)}</TableCell>
                            <TableCell>{r.sku}</TableCell>
                          </TableRow>
                        ))}
                        {((data?.purchases || []).length === 0) && <tr><td colSpan={5} className="px-2 py-6 text-center text-muted-foreground">Nenhuma compra registrada.</td></tr>}
                      </TableBody>
                    </Table>
                  </div>
                  <p className="text-[12px] text-muted-foreground mt-2">Dados da tabela `purchases` no Supabase (até 2000 registros).</p>
                </CardContent>
              </Card>
            </div>

            <Card>
              <CardHeader className="pb-2"><CardTitle className="text-base flex items-center gap-2"><TrendingUp className="w-4 h-4" />Sugestão de Recompra Inteligente</CardTitle></CardHeader>
              <CardContent>
                <p className="text-[13px] text-muted-foreground mb-3">Cruzar vendas (30/90/180/365d) com estoque e histórico de compras para identificar necessidade de reposição</p>
                <div className="space-y-4">
                  {(() => {
                    const salesBySku = data?.salesBySku || {};
                    const inventoryBySku = data?.inventoryBySku || {};
                    const purchases = data?.purchases || [];
                    const catalog = data?.catalog || [];
                    const latestPurchaseBySku = buildLatestPurchaseBySku(purchases);
                    const catalogBySku = new Map<string, CatalogProduct>();
                    for (const product of catalog) {
                      const key = normalizeInventorySku(product.sku);
                      if (key && !catalogBySku.has(key)) catalogBySku.set(key, product);
                    }
                    const recompras = buildReorderCandidateSkus(salesBySku, inventoryBySku).map(sku => {
                      const sales = salesBySku[sku];
                      const inv = inventoryBySku[normalizeInventorySku(sku)];
                      const skuKey = normalizeInventorySku(sku);
                      const lastPurchase = latestPurchaseBySku.get(skuKey);
                      const qty90 = sales?.qty90 || 0;
                      const qty365 = sales?.qty365 || 0;
                      const estoqueAtual = inv?.qty ?? null;
                      const coberturaDias = estoqueAtual !== null && qty90 > 0 ? Math.round(estoqueAtual / (qty90 / 90)) : null;
                      const alvo60Dias = qty90 > 0 ? Math.ceil((qty90 / 90) * 60) : 0;
                      const quantidadeSugerida = estoqueAtual !== null && qty90 > 0 ? Math.max(0, alvo60Dias - estoqueAtual) : null;
                      const falta = estoqueAtual !== null && qty90 > 0 && (estoqueAtual <= 0 || (coberturaDias !== null && coberturaDias <= 30));
                      const stockBaixoSemVendas = isLowStockWithoutRecentSales(qty90, estoqueAtual);
                      const sugerir = estoqueAtual === null ? "Sem dado de stock" : stockBaixoSemVendas ? "Stock baixo, validar vendas" : qty90 <= 0 ? "Sem vendas recentes" : estoqueAtual <= 0 ? "Sem stock" : coberturaDias !== null && coberturaDias <= 30 ? "Cobertura baixa" : "Acompanhar";
                      const classe = estoqueAtual === null ? "bg-slate-100 text-slate-700" : falta ? "bg-amber-500 text-white" : "bg-emerald-600 text-white";
                      const catalogProduct = catalogBySku.get(skuKey);
                      return { sku, nome: resolveReorderProductName(catalogProduct?.title, lastPurchase?.productName, sku), qty90, qty365, estoqueAtual, coberturaDias, alvo60Dias, quantidadeSugerida, falta, stockBaixoSemVendas, sugerir, classe, ultimaCompra: lastPurchase?.purchaseDate || "—", ultimoFornecedor: lastPurchase?.supplier || "—", ultimoPreco: lastPurchase?.totalUsd != null && lastPurchase.qty > 0 ? money(lastPurchase.totalUsd / lastPurchase.qty) : "—", matchCatalog: !!catalogProduct };
                    });

                    return (
                      <div>
                        {recompras.length === 0 ? (
                          <p className="text-base text-muted-foreground">Nenhum produto com vendas recentes ou stock Magento conhecido abaixo de 20 unidades para análise de recompra.</p>
                        ) : (
                          <Table>
                            <TableHeader>
                              <TableRow>
                                <TableHeaderCell>SKU</TableHeaderCell>
                                <TableHeaderCell>Produto</TableHeaderCell>
                                <TableHeaderCell className="text-right">Vendas 90d</TableHeaderCell>
                                <TableHeaderCell className="text-right">Vendas 365d</TableHeaderCell>
                                <TableHeaderCell className="text-right">Stock actual</TableHeaderCell>
                                <TableHeaderCell className="text-right">Cobertura</TableHeaderCell>
                                <TableHeaderCell className="text-right">Reposição estimada (60d)</TableHeaderCell>
                                <TableHeaderCell>Última compra</TableHeaderCell>
                                <TableHeaderCell>Fornecedor</TableHeaderCell>
                                <TableHeaderCell>Último preço unit.</TableHeaderCell>
                                <TableHeaderCell>Status</TableHeaderCell>
                              </TableRow>
                            </TableHeader>
                            <TableBody>
                              {recompras.slice(0, 30).map((r) => (
                                <TableRow key={r.sku} className="border-t align-top">
                                  <TableCell className="font-medium line-clamp-2">{r.sku}</TableCell>
                                  <TableCell>{r.nome}</TableCell>
                                  <TableCell className="text-right font-mono">{num(r.qty90)}</TableCell>
                                  <TableCell className="text-right font-mono">{num(r.qty365)}</TableCell>
                                  <TableCell className="text-right font-mono">{r.estoqueAtual === null ? "Sem dados" : num(r.estoqueAtual)}</TableCell>
                                  <TableCell className="text-right font-mono">{r.coberturaDias !== null ? num(r.coberturaDias) + " dias" : "—"}</TableCell>
                                  <TableCell className="text-right font-mono font-semibold">{r.quantidadeSugerida === null ? "Indisponível" : num(r.quantidadeSugerida)}</TableCell>
                                  <TableCell>{r.ultimaCompra}</TableCell>
                                  <TableCell>{r.ultimoFornecedor}</TableCell>
                                  <TableCell className="font-mono">{r.ultimoPreco}</TableCell>
                                  <TableCell><Badge variant={r.falta || r.stockBaixoSemVendas ? "destructive" : r.estoqueAtual === null ? "outline" : "secondary"}>{r.sugerir}</Badge></TableCell>
                                </TableRow>
                              ))}
                            </TableBody>
                          </Table>
                        )}
                      </div>
                    );
                  })()}
                </div>
                <p className="text-[12px] text-muted-foreground mt-2">A reposição estimada procura cobrir 60 dias de vendas médias (vendas 90d ÷ 90 × 60), descontando o stock actual. É uma referência operacional, não uma ordem de compra. Sem dados de stock, a quantidade fica indisponível. O último preço e fornecedor vêm do histórico de compras registado.</p>
              </CardContent>
            </Card>
          </TabsContent>
        </Tabs>
      </StackedTables>
    </AnimatedPage>
  );
}
