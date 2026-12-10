import { useCallback, useMemo, useState } from "react";
import { read, utils as XLSXUtils } from "xlsx";
import { AlertCircle, ExternalLink, Package, RefreshCw, Search, Ship, Wallet } from "lucide-react";
import { DashboardHeader } from "@/components/DashboardHeader";
import { AnimatedCard, AnimatedPage } from "@/components/AnimatedComponents";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { useCachedData } from "@/hooks/useCachedData";
import { fetchSheetData, sheetUrlToCsv } from "@/lib/google-sheets";

const SHEET_URL = "https://docs.google.com/spreadsheets/d/1_3-HqgglVEQw37jICmjvFT_XX6z9bccyjOgoML2SSg4";
const IGNORED_TABS = new Set(["Planner - Datas Comemorativas", "Clif"]);
const AUX_TABS = new Set(["DI", "FRETES", "Fabrica ou Representante", "HC POR ANO", "ListaSKU"]);

type AnyRow = Record<string, any>;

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

export interface ComprasChinaData {
  fetchedAt: string;
  source: "xlsx" | "csv";
  cronograma: CronogramaItem[];
  suppliers: SupplierSheet[];
  aux: AuxSheet[];
  ignored: string[];
  warnings: string[];
}

const toText = (v: unknown) => String(v ?? "").trim();
const norm = (v: unknown) => toText(v).toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/[^a-z0-9]+/g, " ").trim();

function parseNumber(v: unknown): number | null {
  if (v === null || v === undefined || v === "") return null;
  if (typeof v === "number") return Number.isFinite(v) ? v : null;
  let s = String(v).trim();
  if (!s) return null;
  s = s.replace(/[%\s]/g, "").replace(/USD|US\$|R\$/gi, "").replace(/\.(?=\d{3}(\D|$))/g, "");
  // handle "1,234.56" and "1234,56"
  if (/,\d{1,2}$/.test(s) && !/\.\d{1,2}$/.test(s)) s = s.replace(/\./g, "").replace(",", ".");
  else s = s.replace(/,/g, "");
  const n = Number(s);
  return Number.isFinite(n) ? n : null;
}

function parseDateText(v: unknown): string {
  if (v === null || v === undefined || v === "") return "";
  if (typeof v === "number") {
    // Excel serial
    const d = XLSXUtils.SSF?.parse_date_code?.(v);
    if (d && d.y) return `${String(d.d).padStart(2, "0")}/${String(d.m).padStart(2, "0")}/${d.y}`;
    return String(v);
  }
  const s = String(v).trim();
  if (!s) return "";
  // already dd/mm/yyyy or d/m/yyyy
  const m = s.match(/^(\d{1,2})[\/\-](\d{1,2})[\/\-](\d{2,4})/);
  if (m) {
    const y = m[3].length === 2 ? `20${m[3]}` : m[3];
    return `${m[1].padStart(2, "0")}/${m[2].padStart(2, "0")}/${y}`;
  }
  // ISO
  const iso = s.match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (iso) return `${iso[3]}/${iso[2]}/${iso[1]}`;
  return s;
}

function money(v: number | null | undefined, currency: "USD" | "BRL" = "USD") {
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
  // Find header/data start: rows where col0 is a sequence number and col1 has supplier
  const items: CronogramaItem[] = [];
  for (let i = 0; i < rows.length; i++) {
    const r = rows[i] || [];
    const c0 = toText(r[0]);
    const c1 = toText(r[1]);
    // data rows: first col numeric-like, second col has a name
    if (!/^\d+$/.test(c0) || !c1) continue;
    // skip obvious header/summary artifacts
    if (norm(c1) === "fornecedor") continue;

    const saldoHf = parseNumber(r[12]);
    const saldoHorus = parseNumber(r[13]);
    const empresaRaw = toText(r[13]) || toText(r[12]);
    const mergedEmpresa = `${toText(r[12])} ${toText(r[13])} ${toText(r[1])}`.toUpperCase();
    const empresa = detectEmpresa(saldoHf, saldoHorus, mergedEmpresa);

    items.push({
      numero: c0,
      fornecedor: c1,
      status: toText(r[2]),
      valorTotalUsd: parseNumber(r[3]),
      pag30Status: parseDateText(r[4]) || toText(r[4]),
      pag30Valor: parseNumber(r[5]),
      pag30Dolar: parseNumber(r[6]),
      pag70Status: parseDateText(r[7]) || toText(r[7]),
      pag70Valor: parseNumber(r[8]),
      pag70Dolar: parseNumber(r[9]),
      freteUsd: parseNumber(r[10]),
      impostos: toText(r[11]),
      saldoHf,
      saldoHorus,
      peso: parseNumber(r[14]),
      cbm: parseNumber(r[15]),
      qty: parseNumber(r[16]),
      consolidado: toText(r[17]),
      invoice: toText(r[18]),
      trade: toText(r[19]),
      embarqueChina: parseDateText(r[20]),
      previsaoNavio: parseDateText(r[21]),
      importacao: parseDateText(r[22]),
      chegadaGalpao: parseDateText(r[23]),
      estadoPedido: toText(r[24]),
      empresa,
      raw: r.map(toText),
    });
  }
  return items;
}

function findHeaderIndex(rows: string[][], predicate: (cells: string[]) => boolean, maxScan = 40): number {
  for (let i = 0; i < Math.min(rows.length, maxScan); i++) {
    const cells = (rows[i] || []).map((c) => norm(c));
    if (predicate(cells)) return i;
  }
  return -1;
}

function parseSupplierSheet(name: string, rows: string[][]): SupplierSheet {
  const quotes: SupplierQuote[] = [];
  // Identify QUOTE blocks by scanning for rows where col0 is 'QUOTE' or a quote number row follows metadata labels
  let i = 0;
  while (i < rows.length) {
    const r = (rows[i] || []).map(toText);
    const c0 = norm(r[0]);
    const c1 = norm(r[1]);
    const isQuoteHeader = c0 === "quote" && (c1.includes("importador") || norm(r[2]).includes("pagamento"));
    if (!isQuoteHeader) { i++; continue; }

    // Next row is usually metadata values
    const meta = (rows[i + 1] || []).map(toText);
    const meta2 = (rows[i + 2] || []).map(toText); // sometimes dates/values
    // Try to detect item header
    let itemHeaderIdx = -1;
    for (let j = i + 1; j < Math.min(i + 8, rows.length); j++) {
      const cells = (rows[j] || []).map((c) => norm(c));
      const score = ["produto", "qty", "valor", "sku", "codigo", "barcode", "ncm"].filter((k) => cells.some((c) => c.includes(k))).length;
      if (score >= 2) { itemHeaderIdx = j; break; }
    }

    const header = itemHeaderIdx >= 0 ? (rows[itemHeaderIdx] || []).map(toText) : [];
    const items: AnyRow[] = [];
    if (itemHeaderIdx >= 0) {
      for (let k = itemHeaderIdx + 1; k < rows.length; k++) {
        const row = rows[k] || [];
        const rowNorm0 = norm(row[0]);
        const joined = row.map(toText).join(" ").trim();
        if (!joined) continue;
        if (rowNorm0 === "quote") break; // next block
        // summary row heuristic
        const isSummary = !toText(row[1]) && (parseNumber(row[3]) !== null || parseNumber(row[5]) !== null);
        if (isSummary && !toText(row[2]) && !toText(row[6])) continue;
        const obj: AnyRow = {};
        header.forEach((h, idx) => { if (h) obj[h] = toText(row[idx]); });
        // only keep rows that look like items
        const hasProduct = toText(row[1]).length > 1;
        const hasQty = parseNumber(row[3]) !== null;
        const hasValue = parseNumber(row[4]) !== null || parseNumber(row[5]) !== null;
        if (hasProduct && (hasQty || hasValue || toText(row[6]) || toText(row[7]))) items.push(obj);
      }
    }

    // metadata extraction (best effort based on observed layout)
    const quoteNo = toText(meta[0]) || toText(r[0]);
    const importador = toText(meta[1]);
    const totalUsd = parseNumber(meta[2]) ?? parseNumber(meta2[2]) ?? items.reduce((s, it) => s + (parseNumber(it["TOTAL QTYxVALOR"] ?? it["TOTAL"] ?? it["VALOR TOTAL"]) || 0), 0);
    const pagamentos = [toText(meta[4]), toText(meta[5]), toText(meta[7]), toText(meta[8])].filter(Boolean).join(" | ");
    // container/dates may be on meta or meta2 depending on layout
    const pesoKg = parseNumber(meta[9]) ?? parseNumber(meta2[9]);
    const cbm = parseNumber(meta[10]) ?? parseNumber(meta2[10]);
    const qty = toText(meta[11]) || toText(meta2[11]);
    const invoice = toText(meta[12]) || toText(meta2[12]);
    const consolidado = toText(meta[13]) || toText(meta2[13]);
    const trade = toText(meta[15]) || toText(meta2[15]);
    const embarqueChina = parseDateText(meta[17]) || parseDateText(meta2[17]);
    const previsaoNavio = parseDateText(meta[19]) || parseDateText(meta2[19]);

    quotes.push({
      quote: quoteNo,
      importador,
      totalUsd: totalUsd ?? null,
      pagamentos,
      pesoKg,
      cbm,
      qty,
      invoice,
      consolidado,
      trade,
      embarqueChina,
      previsaoNavio,
      items,
    });

    // advance past this block
    i = itemHeaderIdx >= 0 ? itemHeaderIdx + Math.max(items.length, 1) + 1 : i + 2;
  }

  const totalUsd = quotes.reduce((s, q) => s + (q.totalUsd || 0), 0);
  const itemCount = quotes.reduce((s, q) => s + q.items.length, 0);
  return { name, quotes, itemCount, totalUsd };
}

function parseAuxSheet(name: string, rows: string[][]): AuxSheet {
  // pick first non-empty row as header
  let headerIdx = 0;
  while (headerIdx < rows.length && (rows[headerIdx] || []).every((c) => !toText(c))) headerIdx++;
  const headers = (rows[headerIdx] || []).map((c, idx) => toText(c) || `Coluna ${idx + 1}`);
  const dataRows = rows.slice(headerIdx + 1).filter((r) => (r || []).some((c) => toText(c)));
  const mapped = dataRows.slice(0, 500).map((r) => {
    const obj: AnyRow = {};
    headers.forEach((h, idx) => { obj[h] = toText(r[idx]); });
    return obj;
  });
  return { name, headers: headers.filter((h) => !/^Coluna \d+$/.test(h) || mapped.some((r) => toText(r[h]))), rows: mapped };
}

async function fetchWorkbook(): Promise<{ rowsBySheet: Record<string, string[][]>; source: "xlsx" | "csv"; warnings: string[] }> {
  const warnings: string[] = [];
  const xlsxUrl = `https://docs.google.com/spreadsheets/d/1_3-HqgglVEQw37jICmjvFT_XX6z9bccyjOgoML2SSg4/export?format=xlsx`;
  try {
    const res = await fetch(xlsxUrl);
    if (!res.ok) throw new Error(`XLSX export falhou (${res.status})`);
    const buf = await res.arrayBuffer();
    const wb = read(new Uint8Array(buf), { type: "array" });
    const rowsBySheet: Record<string, string[][]> = {};
    for (const name of wb.SheetNames) {
      const ws = wb.Sheets[name];
      rowsBySheet[name] = (XLSXUtils.sheet_to_json(ws, { header: 1, defval: "", raw: false }) as any[][])
        .map((r) => (r || []).map((c) => toText(c)));
    }
    return { rowsBySheet, source: "xlsx", warnings };
  } catch (err: any) {
    warnings.push(`Leitura XLSX completa indisponÃ­vel (${err?.message || "erro"}). Usando fallback CSV da aba IMPORTAÃ‡Ã•ES.`);
    const rowsBySheet: Record<string, string[][]> = {};
    const byNameUrl = `https://docs.google.com/spreadsheets/d/1_3-HqgglVEQw37jICmjvFT_XX6z9bccyjOgoML2SSg4/gviz/tq?tqx=out:csv&sheet=${encodeURIComponent("IMPORTAÃ‡Ã•ES")}`;
    const res = await fetch(byNameUrl);
    if (!res.ok) throw new Error(`Falha ao ler planilha (${res.status})`);
    const text = await res.text();
    const lines = text.split(/\r?\n/).filter((l) => l.length > 0);
    rowsBySheet["IMPORTAÃ‡Ã•ES"] = lines.map((line) => {
      const out: string[] = []; let cur = ""; let q = false;
      for (let i = 0; i < line.length; i++) {
        const ch = line[i];
        if (ch === '"') { if (q && line[i + 1] === '"') { cur += '"'; i++; } else q = !q; }
        else if (ch === "," && !q) { out.push(cur); cur = ""; }
        else cur += ch;
      }
      out.push(cur); return out;
    });
    return { rowsBySheet, source: "csv", warnings };
  }
}

function buildData(rowsBySheet: Record<string, string[][]>, source: "xlsx" | "csv", warnings: string[]): ComprasChinaData {
  const names = Object.keys(rowsBySheet);
  const cronograma = parseImportacoes(rowsBySheet["IMPORTAÃ‡Ã•ES"] || []);
  const suppliers: SupplierSheet[] = [];
  const aux: AuxSheet[] = [];
  const ignored: string[] = [];
  for (const name of names) {
    if (name === "IMPORTAÃ‡Ã•ES") continue;
    if (IGNORED_TABS.has(name)) { ignored.push(name); continue; }
    const rows = rowsBySheet[name] || [];
    if (AUX_TABS.has(name)) { aux.push(parseAuxSheet(name, rows)); continue; }
    const parsed = parseSupplierSheet(name, rows);
    if (parsed.quotes.length > 0 || parsed.itemCount > 0 || rows.some(r => r.some(c => toText(c)))) suppliers.push(parsed);
  }
  suppliers.sort((a, b) => b.totalUsd - a.totalUsd);
  return { fetchedAt: new Date().toISOString(), source, cronograma, suppliers, aux, ignored, warnings };
}

async function loadComprasChina(): Promise<ComprasChinaData> {
  const { rowsBySheet, source, warnings } = await fetchWorkbook();
  return buildData(rowsBySheet, source, warnings);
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

export default function ComprasChinaPage() {
  const [search, setSearch] = useState("");
  const [supplierFilter, setSupplierFilter] = useState("all");
  const [empresaFilter, setEmpresaFilter] = useState("all");
  const [selectedSupplier, setSelectedSupplier] = useState<string>("");

  const { data, loading, refreshing, refresh, error } = useCachedData<ComprasChinaData>(
    "compras_china_v1",
    loadComprasChina,
    { maxAgeMs: 30 * 60 * 1000 },
  );

  const cronograma = data?.cronograma || [];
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
    return { count: base.length, valor: sum((r) => r.valorTotalUsd), pago30: sum((r) => r.pag30Valor), pago70: sum((r) => r.pag70Valor), frete: sum((r) => r.freteUsd), saldoHf: sum((r) => r.saldoHf), saldoHorus: sum((r) => r.saldoHorus) };
  }, [filtered]);

  const fornecedores = useMemo(() => Array.from(new Set(cronograma.map((r) => r.fornecedor).filter(Boolean))).sort((a, b) => a.localeCompare(b)), [cronograma]);
  const activeSupplier = useMemo(() => {
    const list = data?.suppliers || [];
    if (!list.length) return null;
    return list.find((s) => s.name === selectedSupplier) || list[0];
  }, [data?.suppliers, selectedSupplier]);
  const onRefresh = useCallback(() => { void refresh(); }, [refresh]);

  return (
    <AnimatedPage>
      <div className="space-y-6">
        <DashboardHeader title="Compras China" subtitle="Leitura da planilha Google (somente leitura) com normalizaÃ§Ã£o e unificaÃ§Ã£o no sistema" />
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
            <Badge variant="outline" className="font-mono">Fonte: Google Sheets</Badge>
            {data?.source && <Badge variant="secondary" className="font-mono">modo {data.source.toUpperCase()}</Badge>}
            {data?.fetchedAt && <span>Atualizado: {new Date(data.fetchedAt).toLocaleString("pt-BR")}</span>}
            <a href={SHEET_URL} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 text-primary hover:underline">Abrir planilha <ExternalLink className="w-3 h-3" /></a>
          </div>
          <Button onClick={onRefresh} disabled={loading || refreshing} className="gap-2">
            <RefreshCw className={`w-4 h-4 ${(loading || refreshing) ? "animate-spin" : ""}`} />
            {loading || refreshing ? "Atualizando..." : "Atualizar"}
          </Button>
        </div>

        {error && (
          <div className="flex items-start gap-2 rounded-lg border border-destructive/30 bg-destructive/5 p-3 text-sm text-destructive">
            <AlertCircle className="w-4 h-4 mt-0.5" />
            <div><p className="font-medium">NÃ£o foi possÃ­vel ler a planilha.</p><p className="text-xs opacity-90">{error.message}</p></div>
          </div>
        )}
        {data?.warnings?.length ? (
          <div className="rounded-lg border border-amber-300/40 bg-amber-50/60 p-3 text-xs text-amber-900 space-y-1">{data.warnings.map((w, i) => <p key={i}>â€¢ {w}</p>)}</div>
        ) : null}

        <div className="grid grid-cols-2 lg:grid-cols-6 gap-3">
          <AnimatedCard className="p-4"><p className="text-[10px] uppercase tracking-wider text-muted-foreground font-mono">Pedidos</p><p className="text-2xl font-bold mt-1">{totals.count}</p></AnimatedCard>
          <AnimatedCard className="p-4"><p className="text-[10px] uppercase tracking-wider text-muted-foreground font-mono">Valor total</p><p className="text-xl font-bold mt-1">{money(totals.valor)}</p></AnimatedCard>
          <AnimatedCard className="p-4"><p className="text-[10px] uppercase tracking-wider text-muted-foreground font-mono">Pago 30%</p><p className="text-xl font-bold mt-1">{money(totals.pago30)}</p></AnimatedCard>
          <AnimatedCard className="p-4"><p className="text-[10px] uppercase tracking-wider text-muted-foreground font-mono">Pago 70%</p><p className="text-xl font-bold mt-1">{money(totals.pago70)}</p></AnimatedCard>
          <AnimatedCard className="p-4"><p className="text-[10px] uppercase tracking-wider text-muted-foreground font-mono">Saldo HF</p><p className="text-xl font-bold mt-1">{money(totals.saldoHf)}</p></AnimatedCard>
          <AnimatedCard className="p-4"><p className="text-[10px] uppercase tracking-wider text-muted-foreground font-mono">Saldo HÃ³rus</p><p className="text-xl font-bold mt-1">{money(totals.saldoHorus)}</p></AnimatedCard>
        </div>

        <Tabs defaultValue="cronograma" className="space-y-4">
          <TabsList className="flex flex-wrap h-auto gap-1">
            <TabsTrigger value="cronograma" className="gap-2"><Ship className="w-4 h-4" />Cronograma (ImportaÃ§Ãµes)</TabsTrigger>
            <TabsTrigger value="fornecedores" className="gap-2"><Package className="w-4 h-4" />Por fornecedor ({data?.suppliers?.length || 0})</TabsTrigger>
            <TabsTrigger value="aux" className="gap-2"><Wallet className="w-4 h-4" />DI / Fretes / Auxiliares</TabsTrigger>
          </TabsList>

          <TabsContent value="cronograma" className="space-y-4">
            <Card>
              <CardHeader className="pb-3"><CardTitle className="text-base">Cronograma unificado</CardTitle></CardHeader>
              <CardContent className="space-y-3">
                <div className="grid grid-cols-1 md:grid-cols-4 gap-3">
                  <div className="relative md:col-span-2">
                    <Search className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground" />
                    <Input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Buscar fornecedor, invoice, trade, status..." className="pl-9" />
                  </div>
                  <select value={supplierFilter} onChange={(e) => setSupplierFilter(e.target.value)} className="h-10 rounded-md border border-input bg-background px-3 text-sm">
                    <option value="all">Todos fornecedores</option>
                    {fornecedores.map((f) => <option key={f} value={f}>{f}</option>)}
                  </select>
                  <select value={empresaFilter} onChange={(e) => setEmpresaFilter(e.target.value)} className="h-10 rounded-md border border-input bg-background px-3 text-sm">
                    <option value="all">HF + HÃ³rus</option>
                    <option value="HF">HF</option>
                    <option value="HORUS">HÃ³rus</option>
                    <option value="MISTO">Misto</option>
                  </select>
                </div>
                <div className="overflow-auto border rounded-lg">
                  <table className="w-full text-xs min-w-[1400px]">
                    <thead className="bg-muted/40 sticky top-0">
                      <tr className="text-left">
                        {["#","Fornecedor","Status","Valor USD","30% (data/valor)","70% (data/valor)","Frete USD","Impostos","Saldo HF","Saldo HÃ³rus","Peso","CBM","QTY","Invoice","Trade","Embarque","Prev. Navio","Chegada GalpÃ£o","Empresa"].map((h) => (
                          <th key={h} className="px-3 py-2 font-mono font-semibold text-muted-foreground whitespace-nowrap">{h}</th>
                        ))}
                      </tr>
                    </thead>
                    <tbody>
                      {loading && !data ? (
                        <tr><td colSpan={19} className="px-3 py-10 text-center text-muted-foreground">Lendo planilha e normalizando dados...</td></tr>
                      ) : filtered.length === 0 ? (
                        <tr><td colSpan={19} className="px-3 py-10 text-center text-muted-foreground">Nenhum registro encontrado.</td></tr>
                      ) : filtered.map((r, idx) => (
                        <tr key={`${r.numero}-${r.fornecedor}-${idx}`} className="border-t hover:bg-muted/20 align-top">
                          <td className="px-3 py-2 font-mono">{r.numero}</td>
                          <td className="px-3 py-2 font-medium min-w-[180px]">{r.fornecedor}</td>
                          <td className="px-3 py-2"><span className={`inline-flex px-2 py-0.5 rounded border text-[10px] font-mono ${statusColor(r.status)}`}>{r.status || "â€”"}</span></td>
                          <td className="px-3 py-2 font-mono">{money(r.valorTotalUsd)}</td>
                          <td className="px-3 py-2 whitespace-nowrap"><div>{r.pag30Status || "â€”"}</div><div className="text-muted-foreground">{money(r.pag30Valor)} {r.pag30Dolar ? `(USD ${num(r.pag30Dolar)})` : ""}</div></td>
                          <td className="px-3 py-2 whitespace-nowrap"><div>{r.pag70Status || "â€”"}</div><div className="text-muted-foreground">{money(r.pag70Valor)} {r.pag70Dolar ? `(USD ${num(r.pag70Dolar)})` : ""}</div></td>
                          <td className="px-3 py-2 font-mono">{money(r.freteUsd)}</td>
                          <td className="px-3 py-2 font-mono">{r.impostos || "â€”"}</td>
                          <td className="px-3 py-2 font-mono">{money(r.saldoHf)}</td>
                          <td className="px-3 py-2 font-mono">{money(r.saldoHorus)}</td>
                          <td className="px-3 py-2 font-mono">{num(r.peso)}</td>
                          <td className="px-3 py-2 font-mono">{num(r.cbm)}</td>
                          <td className="px-3 py-2 font-mono">{num(r.qty)}</td>
                          <td className="px-3 py-2 max-w-[180px] truncate" title={r.invoice}>{r.invoice || "â€”"}</td>
                          <td className="px-3 py-2 max-w-[160px] truncate" title={r.trade}>{r.trade || "â€”"}</td>
                          <td className="px-3 py-2 whitespace-nowrap">{r.embarqueChina || "â€”"}</td>
                          <td className="px-3 py-2 whitespace-nowrap">{r.previsaoNavio || "â€”"}</td>
                          <td className="px-3 py-2 whitespace-nowrap">{r.chegadaGalpao || "â€”"}</td>
                          <td className="px-3 py-2"><Badge variant="outline">{r.empresa || "â€”"}</Badge></td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
                <p className="text-[11px] text-muted-foreground">Mostrando {filtered.length} de {cronograma.length} registros normalizados da aba IMPORTAÃ‡Ã•ES. Dados lidos somente da planilha (sem escrita no Google).</p>
              </CardContent>
            </Card>
          </TabsContent>

          <TabsContent value="fornecedores" className="space-y-4">
            <div className="grid grid-cols-1 lg:grid-cols-4 gap-4">
              <Card className="lg:col-span-1">
                <CardHeader className="pb-2"><CardTitle className="text-sm">Fornecedores / abas</CardTitle></CardHeader>
                <CardContent className="p-2">
                  <div className="max-h-[560px] overflow-auto space-y-1">
                    {(data?.suppliers || []).map((s) => (
                      <button key={s.name} onClick={() => setSelectedSupplier(s.name)} className={`w-full text-left px-3 py-2 rounded-md border text-xs transition-colors ${(activeSupplier?.name === s.name) ? "bg-primary/10 border-primary/30" : "hover:bg-muted border-transparent"}`}>
                        <div className="font-medium truncate">{s.name}</div>
                        <div className="text-muted-foreground font-mono">{s.quotes.length} quotes Â· {s.itemCount} itens Â· {money(s.totalUsd || null)}</div>
                      </button>
                    ))}
                    {!loading && (data?.suppliers?.length || 0) === 0 && <p className="text-xs text-muted-foreground p-2">Nenhuma aba de fornecedor carregada (ou fallback CSV ativo).</p>}
                  </div>
                </CardContent>
              </Card>
              <Card className="lg:col-span-3">
                <CardHeader className="pb-2"><CardTitle className="text-sm flex items-center justify-between gap-2"><span>{activeSupplier?.name || "Selecione um fornecedor"}</span>{activeSupplier && <Badge variant="secondary">{activeSupplier.itemCount} itens normalizados</Badge>}</CardTitle></CardHeader>
                <CardContent className="space-y-4">
                  {!activeSupplier ? (
                    <p className="text-sm text-muted-foreground">Selecione uma aba de fornecedor para ver os dados unificados.</p>
                  ) : activeSupplier.quotes.length === 0 ? (
                    <p className="text-sm text-muted-foreground">Aba sem blocos QUOTE reconhecidos automaticamente. Os dados brutos existem na planilha.</p>
                  ) : activeSupplier.quotes.map((q, qi) => (
                    <div key={`${q.quote}-${qi}`} className="border rounded-lg p-3 space-y-3">
                      <div className="flex flex-wrap items-center gap-2 justify-between">
                        <div className="flex flex-wrap items-center gap-2">
                          <Badge>QUOTE {q.quote || qi + 1}</Badge>
                          {q.importador && <Badge variant="outline">Importador: {q.importador}</Badge>}
                          {q.invoice && <Badge variant="outline">Invoice: {q.invoice}</Badge>}
                          {q.trade && <Badge variant="outline">Trade: {q.trade}</Badge>}
                        </div>
                        <div className="text-xs font-mono text-muted-foreground">{money(q.totalUsd)} Â· Peso {num(q.pesoKg)} kg Â· CBM {num(q.cbm)} Â· QTY {q.qty || "â€”"}</div>
                      </div>
                      <div className="text-[11px] text-muted-foreground flex flex-wrap gap-x-4 gap-y-1">
                        {q.embarqueChina && <span>Embarque: {q.embarqueChina}</span>}
                        {q.previsaoNavio && <span>Prev. navio: {q.previsaoNavio}</span>}
                        {q.pagamentos && <span>Pagamentos: {q.pagamentos}</span>}
                      </div>
                      <div className="overflow-auto border rounded-md">
                        <table className="w-full text-[11px] min-w-[900px]">
                          <thead className="bg-muted/40"><tr>{["Produto","CaracterÃ­stica","QTY","Valor compra","Total","CÃ³digo/SKU","NCM/Ref","Peso un.","CBM un.","Valor c/ imposto"].map(h => (<th key={h} className="px-2 py-1.5 text-left font-mono text-muted-foreground">{h}</th>))}</tr></thead>
                          <tbody>
                            {q.items.length === 0 ? (
                              <tr><td colSpan={10} className="px-2 py-4 text-center text-muted-foreground">Sem itens reconhecidos neste bloco.</td></tr>
                            ) : q.items.map((it, ii) => {
                              const get = (...keys: string[]) => keys.map(k => it[k]).find(v => toText(v)) || "";
                              return (
                                <tr key={ii} className="border-t align-top">
                                  <td className="px-2 py-1.5 min-w-[220px]">{get("PRODUTO","Produto","ITEM","DescriÃ§Ã£o")}</td>
                                  <td className="px-2 py-1.5 min-w-[220px] text-muted-foreground whitespace-pre-wrap">{get("Caracteristica","CaracterÃ­stica","DESCRIÃ‡ÃƒO","Descricao")}</td>
                                  <td className="px-2 py-1.5 font-mono">{get("QTY","Qtd","QUANTIDADE")}</td>
                                  <td className="px-2 py-1.5 font-mono">{get("VALOR DE COMPRA","VALOR UNITARIO","Valor UnitÃ¡rio")}</td>
                                  <td className="px-2 py-1.5 font-mono">{get("TOTAL QTYxVALOR","TOTAL","VALOR TOTAL")}</td>
                                  <td className="px-2 py-1.5 font-mono">{get("SKU","CODIGO FABRICANTE","CÃ“DIGO FABRICANTE","REF")}</td>
                                  <td className="px-2 py-1.5 font-mono">{get("NCM","BARCODE")}</td>
                                  <td className="px-2 py-1.5 font-mono">{get("PESO UNITARIO ","PESO UNITARIO","PESO UNITARIO COM EMBALAGEM EM KILO")}</td>
                                  <td className="px-2 py-1.5 font-mono">{get("CBM UNITARIO","CBM UNITARIO ")}</td>
                                  <td className="px-2 py-1.5 font-mono">{get("VALOR DA MERCADORIA COM IMPOSTO")}</td>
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
                  <CardHeader className="pb-2"><CardTitle className="text-sm flex items-center justify-between"><span>{sheet.name}</span><Badge variant="outline">{sheet.rows.length} linhas</Badge></CardTitle></CardHeader>
                  <CardContent>
                    <div className="overflow-auto border rounded-md max-h-[420px]">
                      <table className="w-full text-[11px] min-w-[700px]">
                        <thead className="bg-muted/40 sticky top-0"><tr>{sheet.headers.slice(0, 16).map((h) => <th key={h} className="px-2 py-1.5 text-left font-mono text-muted-foreground whitespace-nowrap">{h}</th>)}</tr></thead>
                        <tbody>
                          {sheet.rows.slice(0, 200).map((r, i) => (
                            <tr key={i} className="border-t">{sheet.headers.slice(0, 16).map((h) => <td key={h} className="px-2 py-1.5 whitespace-nowrap max-w-[260px] truncate" title={toText(r[h])}>{toText(r[h]) || "â€”"}</td>)}</tr>
                          ))}
                          {sheet.rows.length === 0 && <tr><td colSpan={sheet.headers.length || 1} className="px-2 py-6 text-center text-muted-foreground">Sem dados.</td></tr>}
                        </tbody>
                      </table>
                    </div>
                  </CardContent>
                </Card>
              ))}
              {!loading && (data?.aux?.length || 0) === 0 && <Card><CardContent className="py-8 text-sm text-muted-foreground">Abas auxiliares nÃ£o carregadas (fallback CSV lÃª apenas IMPORTAÃ‡Ã•ES).</CardContent></Card>}
              {(data?.ignored?.length || 0) > 0 && <p className="text-[11px] text-muted-foreground">Abas ignoradas (fora do escopo Compras China): {data?.ignored.join(", ")}</p>}
            </div>
          </TabsContent>
        </Tabs>
      </div>
    </AnimatedPage>
  );
}

