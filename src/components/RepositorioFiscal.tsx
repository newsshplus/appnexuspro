import { useState, useEffect, useCallback } from "react";
import { AnimatedCard } from "./AnimatedComponents";
import { Database, Upload, FileSpreadsheet, FileText, Loader2, CheckCircle, Trash2, AlertCircle, Lock } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import * as XLSX from "xlsx";
import { toast } from "sonner";
import { useAuth } from "@/hooks/useAuth";

interface RepoCategory {
  key: string;
  label: string;
  table: string;
  accepts: string;
  count: number;
}

const CATEGORIES: RepoCategory[] = [
  { key: "fiscal_items", label: "CDItem (Industrial)", table: "fiscal_items", accepts: ".xlsx,.xls,.csv", count: 0 },
  { key: "google_feed", label: "Google Feed (Preços)", table: "google_feed_products", accepts: ".xml", count: 0 },
  { key: "tipi_ncm", label: "TIPI Oficial (NCM)", table: "tipi_ncm", accepts: ".xlsx,.xls,.csv", count: 0 },
  { key: "ncm_directory", label: "Diretório NESH", table: "ncm_directory", accepts: ".csv,.xlsx,.xls", count: 0 },
];

const RepositorioFiscal = () => {
  const { canUpload } = useAuth();
  const [categories, setCategories] = useState(CATEGORIES);
  const [uploading, setUploading] = useState<string | null>(null);
  const [dragOver, setDragOver] = useState<string | null>(null);

  const fetchCounts = useCallback(async () => {
    const updated = await Promise.all(
      CATEGORIES.map(async (cat) => {
        const { count } = await supabase.from(cat.table as any).select("*", { count: "exact", head: true });
        return { ...cat, count: count ?? 0 };
      })
    );
    setCategories(updated);
  }, []);

  useEffect(() => {
    fetchCounts();
  }, [fetchCounts]);

  const parseNumeric = (val: any): number => {
    if (val === null || val === undefined || val === "") return 0;
    if (typeof val === "number") return val;
    let s = String(val).replace(/\s/g, "").replace(/[R$€]/g, "");
    const lastDot = s.lastIndexOf(".");
    const lastComma = s.lastIndexOf(",");
    if (lastComma > lastDot) {
      s = s.replace(/\./g, "").replace(",", ".");
    } else {
      s = s.replace(/,/g, "");
    }
    return parseFloat(s) || 0;
  };

  const parseFiscalItems = (wb: XLSX.WorkBook) => {
    const sheet = wb.Sheets[wb.SheetNames[0]];
    const rows: any[] = XLSX.utils.sheet_to_json(sheet, { defval: "" });
    if (rows.length === 0) return [];

    // Build a smart column map based on header names
    const headers = Object.keys(rows[0]);
    const normalize = (s: string) => s.toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/[^a-z0-9]/g, "");
    const hNorm = headers.map(normalize);

    const findCol = (...terms: string[]) => {
      const idx = hNorm.findIndex(h => terms.some(t => h.includes(t)));
      return idx >= 0 ? headers[idx] : null;
    };

    const colSku = findCol("sku", "cditem", "codigo", "code") || headers[0];
    const colDesc = findCol("descricao", "descri", "produto", "deitem") || headers[1];
    const colNcm = findCol("ncm");

    // For price columns, find by name; exclude NCM-like columns
    const priceHeaders = headers.filter((h, i) => {
      const n = hNorm[i];
      if (n.includes("ncm") || n.includes("sku") || n.includes("cditem") || n.includes("descri") || n.includes("codigo") || n.includes("deitem") || n.includes("produto")) return false;
      return true;
    });

    const findPriceCol = (...terms: string[]) => {
      const found = priceHeaders.find(h => {
        const n = normalize(h);
        return terms.some(t => n.includes(t));
      });
      return found || null;
    };

    const colValorPrazo = findPriceCol("prazo", "vlprazo", "valorprazo") || findPriceCol("prazo");
    const colValorVista = findPriceCol("vista", "vlvista", "valorvista", "avista");
    const colIpi = findPriceCol("ipi", "aliquota");
    const colPromoVista = findPriceCol("promovista", "promo_vista", "promovst");
    const colPromoPrazo = findPriceCol("promoprazo", "promo_prazo", "promoprz");
    const colLancar = findPriceCol("lancar", "vl_lancar", "vllancar");

    // Fallback to positional if named detection fails
    const numericCols = headers.filter((h, i) => {
      const n = hNorm[i];
      return h !== colSku && h !== colDesc && h !== colNcm && !n.includes("ncm") && !n.includes("sku") && !n.includes("cditem") && !n.includes("descri") && !n.includes("codigo");
    });

    console.log("[FiscalItems] Detected columns:", { colSku, colDesc, colNcm, colValorPrazo, colValorVista, colIpi, numericCols: numericCols.map(c => c) });

    return rows.map((r) => {
      // Determine NCM: check if value looks like an NCM (contains dots/dashes and digits)
      const ncmRaw = colNcm ? String(r[colNcm] || "").trim() : "";
      const ncmVal = ncmRaw || null;

      return {
        sku: String(r[colSku] || "").trim(),
        descricao: String(r[colDesc] || "").trim(),
        ncm: ncmVal,
        valor_prazo: colValorPrazo ? parseNumeric(r[colValorPrazo]) : (numericCols[0] ? parseNumeric(r[numericCols[0]]) : 0),
        valor_vista: colValorVista ? parseNumeric(r[colValorVista]) : (numericCols[1] ? parseNumeric(r[numericCols[1]]) : 0),
        ipi_percent: colIpi ? parseNumeric(r[colIpi]) : (numericCols[2] ? parseNumeric(r[numericCols[2]]) : 0),
        valor_promo_prazo: colPromoPrazo ? parseNumeric(r[colPromoPrazo]) || null : (numericCols[3] ? parseNumeric(r[numericCols[3]]) || null : null),
        valor_promo_vista: colPromoVista ? parseNumeric(r[colPromoVista]) || null : (numericCols[4] ? parseNumeric(r[numericCols[4]]) || null : null),
        valor_lancar: colLancar ? parseNumeric(r[colLancar]) || null : (numericCols[5] ? parseNumeric(r[numericCols[5]]) || null : null),
      };
    }).filter(r => r.sku);
  };

  const parseGoogleFeed = (xmlText: string) => {
    const parser = new DOMParser();
    const doc = parser.parseFromString(xmlText, "text/xml");
    const items = doc.querySelectorAll("item");
    const results: any[] = [];
    items.forEach((item) => {
      const getText = (tag: string) => {
        const el = item.querySelector(tag) || item.getElementsByTagNameNS("http://base.google.com/ns/1.0", tag.replace("g\\:", ""))[0];
        return el?.textContent?.trim() || "";
      };
      const priceStr = (getText("price") || getText("g\\:price")).replace(/[^0-9.,]/g, "");
      const salePriceStr = (getText("sale_price") || getText("g\\:sale_price")).replace(/[^0-9.,]/g, "");
      results.push({
        product_id: getText("id") || getText("g\\:id"),
        title: item.querySelector("title")?.textContent?.trim() || "",
        link: item.querySelector("link")?.textContent?.trim() || "",
        price: parseNumeric(priceStr),
        sale_price: parseNumeric(salePriceStr) || null,
        description: item.querySelector("description")?.textContent?.trim().slice(0, 1000) || "",
        product_type: getText("product_type") || getText("g\\:product_type"),
        image_link: getText("image_link") || getText("g\\:image_link"),
        brand: getText("brand") || getText("g\\:brand"),
        gtin: getText("gtin") || getText("g\\:gtin"),
        availability: getText("availability") || getText("g\\:availability"),
      });
    });
    return results;
  };

  const parseTipi = (wb: XLSX.WorkBook) => {
    const sheet = wb.Sheets[wb.SheetNames[0]];
    const rows: any[] = XLSX.utils.sheet_to_json(sheet, { defval: "" });
    return rows.map((r) => {
      const keys = Object.keys(r);
      return {
        ncm: String(r[keys[0]] || "").trim(),
        ex: String(r[keys[1]] || "").trim() || null,
        descricao: String(r[keys[2]] || "").trim(),
        aliquota: String(r[keys[3]] || "").trim() || null,
      };
    });
  };

  const parseNcmCsv = (text: string) => {
    const lines = text.split("\n").filter(Boolean);
    if (lines.length < 2) return [];
    return lines.slice(1).map((line) => {
      const cols = splitCsv(line);
      return {
        codigo: (cols[0] || "").trim(),
        descricao: (cols[1] || "").trim(),
        data_inicio: (cols[2] || "").trim() || null,
        data_fim: (cols[3] || "").trim() || null,
        tipo_ato: (cols[4] || "").trim() || null,
        numero_ato: (cols[5] || "").trim() || null,
        ano_ato: (cols[6] || "").trim() || null,
      };
    });
  };

  const splitCsv = (line: string): string[] => {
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
  };

  const batchInsert = async (table: string, rows: any[]) => {
    const BATCH = 500;
    for (let i = 0; i < rows.length; i += BATCH) {
      const batch = rows.slice(i, i + BATCH);
      const { error } = await supabase.from(table as any).insert(batch as any);
      if (error) throw new Error(`Erro ao inserir lote ${i / BATCH + 1}: ${error.message}`);
    }
  };

  const handleFile = async (categoryKey: string, file: File) => {
    setUploading(categoryKey);
    try {
      const cat = CATEGORIES.find((c) => c.key === categoryKey)!;

      // Clear existing data
      await supabase.from(cat.table as any).delete().neq("id", "00000000-0000-0000-0000-000000000000");

      let parsed: any[] = [];

      if (categoryKey === "google_feed") {
        const text = await file.text();
        parsed = parseGoogleFeed(text);
      } else if (categoryKey === "ncm_directory" && file.name.endsWith(".csv")) {
        const text = await file.text();
        parsed = parseNcmCsv(text);
      } else {
        const buffer = await file.arrayBuffer();
        const wb = XLSX.read(buffer, { type: "array" });
        if (categoryKey === "fiscal_items") parsed = parseFiscalItems(wb);
        else if (categoryKey === "tipi_ncm") parsed = parseTipi(wb);
        else if (categoryKey === "ncm_directory") {
          // XLSX version of NCM
          const sheet = wb.Sheets[wb.SheetNames[0]];
          const rows: any[] = XLSX.utils.sheet_to_json(sheet, { defval: "" });
          parsed = rows.map((r) => {
            const keys = Object.keys(r);
            return {
              codigo: String(r[keys[0]] || "").trim(),
              descricao: String(r[keys[1]] || "").trim(),
              data_inicio: String(r[keys[2]] || "").trim() || null,
              data_fim: String(r[keys[3]] || "").trim() || null,
              tipo_ato: String(r[keys[4]] || "").trim() || null,
              numero_ato: String(r[keys[5]] || "").trim() || null,
              ano_ato: String(r[keys[6]] || "").trim() || null,
            };
          });
        }
      }

      if (parsed.length === 0) {
        toast.error("Nenhum registro encontrado no arquivo.");
        return;
      }

      await batchInsert(cat.table, parsed);
      toast.success(`${parsed.length.toLocaleString()} registros importados para ${cat.label}`);
      fetchCounts();
    } catch (e: any) {
      console.error(e);
      toast.error(e.message || "Erro ao processar arquivo.");
    } finally {
      setUploading(null);
    }
  };

  const handleClear = async (categoryKey: string) => {
    const cat = CATEGORIES.find((c) => c.key === categoryKey)!;
    await supabase.from(cat.table as any).delete().neq("id", "00000000-0000-0000-0000-000000000000");
    toast.success(`${cat.label} limpo.`);
    fetchCounts();
  };

  const handleDrop = (e: React.DragEvent, key: string) => {
    e.preventDefault();
    setDragOver(null);
    const file = e.dataTransfer.files[0];
    if (file) handleFile(key, file);
  };

  const totalRecords = categories.reduce((a, c) => a + c.count, 0);

  return (
    <div className="space-y-6">
      {/* Header with upload button */}
      <div className="flex items-center justify-between">
        <div className="flex items-center gap-3">
          <div className="p-2 rounded-md bg-primary/10">
            <Database className="w-5 h-5 text-primary" />
          </div>
          <div>
            <h2 className="text-lg font-mono font-bold text-foreground">Repositório Fiscal</h2>
            <p className="text-xs text-muted-foreground">{totalRecords.toLocaleString()} registros no total</p>
          </div>
        </div>
      </div>

      {/* Category cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
        {categories.map((cat) => (
          <AnimatedCard
            key={cat.key}
            delay={0.05}
            hover={false}
            className={`rounded-lg border bg-card p-5 transition-colors ${
              dragOver === cat.key ? "border-primary bg-primary/5" : "border-border"
            }`}
          >
            <div
              onDragOver={(e) => { e.preventDefault(); setDragOver(cat.key); }}
              onDragLeave={() => setDragOver(null)}
              onDrop={(e) => handleDrop(e, cat.key)}
            >
              <div className="flex items-center justify-between mb-3">
                <span className="text-[10px] font-mono uppercase tracking-widest text-muted-foreground">{cat.label}</span>
                {cat.count > 0 && canUpload && (
                  <button
                    onClick={() => handleClear(cat.key)}
                    className="p-1 rounded hover:bg-destructive/10 text-muted-foreground hover:text-destructive transition-colors"
                    title="Limpar dados"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                )}
              </div>

              <div className="flex items-end justify-between mb-4">
                <p className="text-2xl font-mono font-bold text-foreground">
                  {cat.count > 0 ? cat.count.toLocaleString() : "—"}
                </p>
                <span className="text-xs text-muted-foreground">Registros</span>
              </div>

              {canUpload ? (
                uploading === cat.key ? (
                  <div className="flex items-center justify-center gap-2 py-4 rounded-md border border-dashed border-primary/30 bg-primary/5">
                    <Loader2 className="w-4 h-4 text-primary animate-spin" />
                    <span className="text-xs font-mono text-primary">Processando...</span>
                  </div>
                ) : (
                  <label className="flex flex-col items-center justify-center gap-2 py-4 rounded-md border border-dashed border-border hover:border-primary/50 cursor-pointer transition-colors bg-secondary/30 hover:bg-secondary/50">
                    <Upload className="w-5 h-5 text-muted-foreground" />
                    <span className="text-xs text-muted-foreground">Arraste ou clique para carregar</span>
                    <span className="text-[10px] font-mono text-muted-foreground/60">{cat.accepts}</span>
                    <input
                      type="file"
                      accept={cat.accepts}
                      className="hidden"
                      onChange={(e) => {
                        const f = e.target.files?.[0];
                        if (f) handleFile(cat.key, f);
                        e.target.value = "";
                      }}
                    />
                  </label>
                )
              ) : (
                <div className="flex items-center justify-center gap-2 py-4 rounded-md border border-dashed border-border bg-secondary/20">
                  <Lock className="w-4 h-4 text-muted-foreground/50" />
                  <span className="text-[10px] font-mono text-muted-foreground/50">Somente leitura</span>
                </div>
              )}
            </div>
          </AnimatedCard>
        ))}
      </div>
    </div>
  );
};

export default RepositorioFiscal;
