import { useState, useEffect, useCallback, useRef } from "react";
import { AnimatedCard } from "./AnimatedComponents";
import { Shield, AlertTriangle, XCircle, Search, Loader2, Download, Sparkles, ChevronDown, ChevronUp, BarChart3, CheckCircle, Upload, FileSpreadsheet, ArrowRight, Lock } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { toast } from "sonner";
import { motion, AnimatePresence } from "framer-motion";
import * as XLSX from "xlsx";
import { useAuth } from "@/hooks/useAuth";
import { useActivityLog } from "@/hooks/useActivityLog";

// ---- Types ----

interface AuditItem {
  sku: string;
  descricao_planilha: string;
  ncm_planilha: string;
  ipi_planilha: number;
  descricao_google: string | null;
  product_type_google: string | null;
  found_in_google: boolean;
  ncm_tipi_descricao: string | null;
  ncm_tipi_aliquota: string | null;
  ncm_valido: boolean;
  ipi_divergente: boolean;
  status: "correto" | "ncm_incorreto" | "nao_encontrado" | "sem_google";
  ai_result?: AiAuditResult;
  ai_loading?: boolean;
}

interface AiAuditResult {
  ncm_atual: string;
  ncm_sugerido: string;
  ipi_atual: string;
  ipi_sugerido: string;
  diferenca: string;
  justificativa: string;
  risco: "BAIXO" | "MEDIO" | "ALTO";
}

interface ExcelRow {
  sku: string;
  descricao: string;
  ncm: string;
  ipi: number;
}

const PAGE_SIZE = 50;

// Format raw NCM "82055900" -> "8205.59.00" for TIPI lookup
const formatNcmForTipi = (ncm: string): string => {
  const clean = ncm.replace(/\D/g, "");
  if (clean.length === 8) {
    return `${clean.slice(0, 4)}.${clean.slice(4, 6)}.${clean.slice(6, 8)}`;
  }
  return clean;
};

const NcmAuditor = () => {
  const { canUpload } = useAuth();
  const { logAction } = useActivityLog();
  const [items, setItems] = useState<AuditItem[]>([]);
  const [allItems, setAllItems] = useState<AuditItem[]>([]);
  const [loading, setLoading] = useState(false);
  const [importing, setImporting] = useState(false);
  const [searchTerm, setSearchTerm] = useState("");
  const [filter, setFilter] = useState<"all" | "correto" | "ncm_incorreto" | "nao_encontrado" | "sem_google">("all");
  const [expandedSku, setExpandedSku] = useState<string | null>(null);
  const [page, setPage] = useState(0);
  const [excelData, setExcelData] = useState<ExcelRow[]>([]);
  const [importProgress, setImportProgress] = useState<string>("");
  const [bulkAuditRunning, setBulkAuditRunning] = useState(false);
  const [bulkAuditProgress, setBulkAuditProgress] = useState({ done: 0, total: 0 });
  const fileInputRef = useRef<HTMLInputElement>(null);

  // Parse uploaded Excel file
  const handleFileUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    setImporting(true);
    setImportProgress("Lendo planilha...");

    try {
      const data = await file.arrayBuffer();
      const workbook = XLSX.read(data, { type: "array" });
      const sheet = workbook.Sheets[workbook.SheetNames[0]];
      const rows = XLSX.utils.sheet_to_json<any>(sheet);

      const parsed: ExcelRow[] = rows.map((row: any) => ({
        sku: String(row["CDITEM"] || row["SKU"] || row["sku"] || "").trim(),
        descricao: String(row["DEITEM"] || row["DESCRICAO"] || row["descricao"] || "").trim(),
        ncm: String(row["NCM"] || row["ncm"] || "").trim(),
        ipi: parseFloat(row["PERIPI"] || row["IPI"] || row["ipi"] || "0") || 0,
      })).filter(r => r.sku && r.ncm);

      setExcelData(parsed);
      setImportProgress(`${parsed.length} itens encontrados na planilha. Salvando NCMs no banco...`);

      // Batch upload NCMs to fiscal_items via edge function
      const batchSize = 500;
      let totalUpdated = 0;
      for (let i = 0; i < parsed.length; i += batchSize) {
        const batch = parsed.slice(i, i + batchSize).map(r => ({ sku: r.sku, ncm: r.ncm }));
        setImportProgress(`Salvando lote ${Math.floor(i / batchSize) + 1}/${Math.ceil(parsed.length / batchSize)}...`);

        const { data: result, error } = await supabase.functions.invoke("import-ncm", {
          body: { items: batch },
        });
        if (error) console.error("Batch error:", error);
        if (result?.updated) totalUpdated += result.updated;
      }

      setImportProgress(`✅ ${totalUpdated} NCMs atualizados. Iniciando auditoria...`);
      toast.success(`${totalUpdated} NCMs importados com sucesso`);

      // Now run the audit
      await runAudit(parsed);
    } catch (err: any) {
      toast.error("Erro ao processar planilha: " + (err.message || "erro desconhecido"));
      setImportProgress("");
    } finally {
      setImporting(false);
    }
  };

  // Run the full audit cross-referencing Excel × Google Feed × TIPI
  const runAudit = async (excelRows: ExcelRow[]) => {
    setLoading(true);
    setImportProgress("Carregando dados do Google Feed...");

    try {
      // Load ALL google_feed_products
      const allGoogleProducts: any[] = [];
      let from = 0;
      const fetchSize = 1000;
      while (true) {
        const { data, error } = await supabase
          .from("google_feed_products")
          .select("product_id, title, product_type")
          .range(from, from + fetchSize - 1);
        if (error) throw error;
        if (!data || data.length === 0) break;
        allGoogleProducts.push(...data);
        from += fetchSize;
        if (data.length < fetchSize) break;
      }

      setImportProgress("Carregando tabela TIPI NCM...");

      // Load ALL tipi_ncm
      const allTipi: any[] = [];
      from = 0;
      while (true) {
        const { data, error } = await supabase
          .from("tipi_ncm")
          .select("ncm, descricao, aliquota")
          .range(from, from + fetchSize - 1);
        if (error) throw error;
        if (!data || data.length === 0) break;
        allTipi.push(...data);
        from += fetchSize;
        if (data.length < fetchSize) break;
      }

      // Build lookup maps
      const googleMap = new Map<string, { title: string; product_type: string | null }>();
      allGoogleProducts.forEach(p => googleMap.set(p.product_id, { title: p.title, product_type: p.product_type }));

      const tipiMap = new Map<string, { descricao: string; aliquota: string | null }>();
      allTipi.forEach(t => tipiMap.set(t.ncm, { descricao: t.descricao, aliquota: t.aliquota }));

      setImportProgress("Cruzando dados e identificando inconsistências...");

      // Cross-reference each Excel row
      const auditResults: AuditItem[] = excelRows.map(row => {
        const googleEntry = googleMap.get(row.sku);
        const ncmFormatted = formatNcmForTipi(row.ncm);
        const tipiEntry = tipiMap.get(ncmFormatted);

        const found_in_google = !!googleEntry;
        const ncm_valido = !!tipiEntry;

        // Check IPI divergence: compare Excel IPI with TIPI aliquota
        let ipi_divergente = false;
        if (tipiEntry && tipiEntry.aliquota) {
          const tipiIpi = parseFloat(tipiEntry.aliquota);
          if (!isNaN(tipiIpi) && Math.abs(tipiIpi - row.ipi) > 0.01) {
            ipi_divergente = true;
          }
        }

        // Determine status
        let status: AuditItem["status"] = "correto";
        if (!found_in_google) {
          status = "sem_google";
        } else if (!ncm_valido) {
          status = "nao_encontrado";
        } else if (ipi_divergente) {
          status = "ncm_incorreto";
        }

        return {
          sku: row.sku,
          descricao_planilha: row.descricao,
          ncm_planilha: row.ncm,
          ipi_planilha: row.ipi,
          descricao_google: googleEntry?.title || null,
          product_type_google: googleEntry?.product_type || null,
          found_in_google,
          ncm_tipi_descricao: tipiEntry?.descricao || null,
          ncm_tipi_aliquota: tipiEntry?.aliquota || null,
          ncm_valido,
          ipi_divergente,
          status,
        };
      });

      setAllItems(auditResults);
      setPage(0);
      setImportProgress("");
    } catch (err: any) {
      toast.error("Erro na auditoria: " + (err.message || "erro desconhecido"));
      setImportProgress("");
    } finally {
      setLoading(false);
    }
  };

  // Auto-load if fiscal_items already has NCM data
  useEffect(() => {
    const autoLoad = async () => {
      const { data, error } = await supabase
        .from("fiscal_items")
        .select("sku, descricao, ncm, ipi_percent")
        .not("ncm", "is", null)
        .limit(1);

      if (data && data.length > 0) {
        // NCM data exists, auto-load all
        setLoading(true);
        setImportProgress("Carregando dados do banco...");
        const allFiscal: any[] = [];
        let from = 0;
        while (true) {
          const { data: batch, error: bErr } = await supabase
            .from("fiscal_items")
            .select("sku, descricao, ncm, ipi_percent")
            .not("ncm", "is", null)
            .range(from, from + 999);
          if (bErr || !batch || batch.length === 0) break;
          allFiscal.push(...batch);
          from += 1000;
          if (batch.length < 1000) break;
        }

        const rows: ExcelRow[] = allFiscal.map(f => ({
          sku: f.sku,
          descricao: f.descricao,
          ncm: f.ncm,
          ipi: f.ipi_percent || 0,
        }));

        setExcelData(rows);
        await runAudit(rows);
      }
    };
    autoLoad();
  }, []);

  // Pagination & filtering
  const filtered = allItems.filter(i => {
    if (filter !== "all" && i.status !== filter) return false;
    if (searchTerm) {
      const q = searchTerm.toLowerCase();
      return i.sku.toLowerCase().includes(q) || i.descricao_planilha.toLowerCase().includes(q) || i.ncm_planilha.includes(q);
    }
    return true;
  });

  const totalPages = Math.ceil(filtered.length / PAGE_SIZE);
  const paged = filtered.slice(page * PAGE_SIZE, (page + 1) * PAGE_SIZE);

  const counts = { correto: 0, ncm_incorreto: 0, nao_encontrado: 0, sem_google: 0 };
  allItems.forEach(i => counts[i.status]++);

  // AI audit for individual item
  const runAiAudit = async (sku: string) => {
    setAllItems(prev => prev.map(i => i.sku === sku ? { ...i, ai_loading: true } : i));
    try {
      const item = allItems.find(i => i.sku === sku);
      if (!item) return;

      const { data, error } = await supabase.functions.invoke("classify-ncm", {
        body: {
          description: `SKU ${item.sku}: ${item.descricao_planilha}. NCM atual: ${item.ncm_planilha} (${item.ncm_tipi_descricao || "sem descrição TIPI"}). IPI planilha: ${item.ipi_planilha}%. IPI TIPI: ${item.ncm_tipi_aliquota || "N/A"}%. Categoria Google: ${item.product_type_google || "N/A"}.`,
          mode: "audit",
        },
      });
      if (error) throw error;

      const c = data?.cenarios?.[0];
      if (c) {
        const aiResult: AiAuditResult = {
          ncm_atual: item.ncm_planilha,
          ncm_sugerido: c.ncm,
          ipi_atual: `${item.ipi_planilha}%`,
          ipi_sugerido: `${c.ipi_percent}%`,
          diferenca: c.embasamento_nesh,
          justificativa: c.fundamento_menor_taxa,
          risco: c.risco,
        };
        setAllItems(prev => prev.map(i => i.sku === sku ? { ...i, ai_result: aiResult, ai_loading: false } : i));
        setExpandedSku(sku);
      }
    } catch (e: any) {
      toast.error(e.message || "Erro na auditoria IA");
      setAllItems(prev => prev.map(i => i.sku === sku ? { ...i, ai_loading: false } : i));
    }
  };

  // Bulk AI audit - processes all items sequentially
  const runBulkAiAudit = async () => {
    const itemsToAudit = allItems.filter(i => !i.ai_result);
    if (itemsToAudit.length === 0) {
      toast.info("Todos os itens já foram auditados pela IA.");
      return;
    }

    setBulkAuditRunning(true);
    setBulkAuditProgress({ done: 0, total: itemsToAudit.length });
    let successCount = 0;
    let errorCount = 0;

    for (let idx = 0; idx < itemsToAudit.length; idx++) {
      const item = itemsToAudit[idx];
      setBulkAuditProgress({ done: idx, total: itemsToAudit.length });
      setAllItems(prev => prev.map(i => i.sku === item.sku ? { ...i, ai_loading: true } : i));

      let retries = 0;
      const maxRetries = 3;
      let success = false;

      while (retries <= maxRetries && !success) {
        try {
          if (retries > 0) {
            // Exponential backoff on retry
            const backoff = Math.min(retries * 10000, 30000);
            setBulkAuditProgress({ done: idx, total: itemsToAudit.length });
            await new Promise(r => setTimeout(r, backoff));
          }

          const { data, error } = await supabase.functions.invoke("classify-ncm", {
            body: {
              description: `SKU ${item.sku}: ${item.descricao_planilha}. NCM atual: ${item.ncm_planilha} (${item.ncm_tipi_descricao || "sem descrição TIPI"}). IPI planilha: ${item.ipi_planilha}%. IPI TIPI: ${item.ncm_tipi_aliquota || "N/A"}%. Categoria Google: ${item.product_type_google || "N/A"}.`,
              mode: "audit",
            },
          });

          if (error) {
            const errMsg = typeof error === "object" && error !== null ? JSON.stringify(error) : String(error);
            if (errMsg.includes("429") || errMsg.includes("Rate limit")) {
              retries++;
              if (retries > maxRetries) throw new Error("Rate limit persistente");
              continue;
            }
            throw error;
          }

          const c = data?.cenarios?.[0];
          if (c) {
            const aiResult: AiAuditResult = {
              ncm_atual: item.ncm_planilha,
              ncm_sugerido: c.ncm,
              ipi_atual: `${item.ipi_planilha}%`,
              ipi_sugerido: `${c.ipi_percent}%`,
              diferenca: c.embasamento_nesh,
              justificativa: c.fundamento_menor_taxa,
              risco: c.risco,
            };
            setAllItems(prev => prev.map(i => i.sku === item.sku ? { ...i, ai_result: aiResult, ai_loading: false } : i));
            successCount++;
          }
          success = true;
        } catch {
          if (retries >= maxRetries) {
            errorCount++;
            setAllItems(prev => prev.map(i => i.sku === item.sku ? { ...i, ai_loading: false } : i));
            break;
          }
          retries++;
        }
      }

      // 5 second delay between items to avoid rate limiting
      if (idx < itemsToAudit.length - 1) {
        await new Promise(r => setTimeout(r, 5000));
      }
    }

    setBulkAuditRunning(false);
    setBulkAuditProgress({ done: itemsToAudit.length, total: itemsToAudit.length });
    toast.success(`Auditoria IA concluída: ${successCount} analisados, ${errorCount} erros.`);
  };

  // Export PDF
  const exportPdf = () => {
    logAction("pdf_export", "Relatório Auditoria NCM PDF", "/fiscal");
    const toExport = filtered.length > 0 ? filtered : allItems;
    if (toExport.length === 0) {
      toast.error("Nenhum item para exportar.");
      return;
    }

    const html = `
      <html><head><title>Relatório Auditoria NCM</title>
      <style>
        body { font-family: 'Courier New', monospace; padding: 20px; color: #333; font-size: 11px; }
        h1 { font-size: 16px; margin-bottom: 4px; }
        h2 { font-size: 12px; color: #666; margin-bottom: 10px; }
        .summary { display: flex; gap: 20px; margin-bottom: 15px; }
        .summary-item { padding: 8px 12px; border: 1px solid #ddd; border-radius: 4px; }
        .summary-item strong { display: block; font-size: 18px; }
        table { width: 100%; border-collapse: collapse; font-size: 10px; }
        th, td { border: 1px solid #ccc; padding: 5px 6px; text-align: left; }
        th { background: #f0f0f0; font-weight: bold; text-transform: uppercase; font-size: 9px; }
        .divergent { background: #fff3cd; }
        .not-found { background: #fce4ec; }
        .correct { background: #e8f5e9; }
        .badge { padding: 2px 6px; border-radius: 3px; font-size: 9px; font-weight: bold; }
        .badge-ok { background: #c8e6c9; color: #2e7d32; }
        .badge-warn { background: #fff9c4; color: #f57f17; }
        .badge-err { background: #ffcdd2; color: #c62828; }
        .badge-na { background: #e0e0e0; color: #616161; }
        @media print { button { display: none; } body { padding: 10px; } }
      </style></head><body>
      <h1>📋 RELATÓRIO DE AUDITORIA NCM</h1>
      <h2>Gerado em ${new Date().toLocaleDateString("pt-BR")} às ${new Date().toLocaleTimeString("pt-BR")} — ${toExport.length} itens</h2>
      <div class="summary">
        <div class="summary-item"><strong>${counts.correto}</strong>Corretos</div>
        <div class="summary-item"><strong>${counts.ncm_incorreto}</strong>IPI Divergente</div>
        <div class="summary-item"><strong>${counts.nao_encontrado}</strong>NCM não encontrado na TIPI</div>
        <div class="summary-item"><strong>${counts.sem_google}</strong>Sem Google Feed</div>
      </div>
      <table>
        <thead><tr>
          <th>SKU</th><th>Descrição</th><th>NCM Planilha</th><th>IPI Plan.</th>
          <th>IPI TIPI</th><th>Desc. TIPI</th><th>Google Feed</th><th>Status</th>
          ${toExport.some(i => i.ai_result) ? "<th>NCM Sugerido IA</th><th>Justificativa IA</th>" : ""}
        </tr></thead>
        <tbody>${toExport.map(i => {
          const rowClass = i.status === "correto" ? "correct" : i.status === "ncm_incorreto" ? "divergent" : i.status === "nao_encontrado" ? "not-found" : "";
          const badgeClass = i.status === "correto" ? "badge-ok" : i.status === "ncm_incorreto" ? "badge-warn" : i.status === "nao_encontrado" ? "badge-err" : "badge-na";
          const statusLabel = i.status === "correto" ? "OK" : i.status === "ncm_incorreto" ? "IPI DIVERG." : i.status === "nao_encontrado" ? "NCM N/E" : "S/ GOOGLE";
          return `<tr class="${rowClass}">
            <td>${i.sku}</td>
            <td>${i.descricao_planilha.substring(0, 60)}</td>
            <td>${i.ncm_planilha}</td>
            <td>${i.ipi_planilha}%</td>
            <td>${i.ncm_tipi_aliquota || "—"}</td>
            <td>${(i.ncm_tipi_descricao || "—").substring(0, 40)}</td>
            <td>${i.found_in_google ? "✓" : "✗"}</td>
            <td><span class="badge ${badgeClass}">${statusLabel}</span></td>
            ${i.ai_result ? `<td>${i.ai_result.ncm_sugerido}</td><td>${i.ai_result.justificativa?.substring(0, 80) || "—"}</td>` : toExport.some(x => x.ai_result) ? "<td>—</td><td>—</td>" : ""}
          </tr>`;
        }).join("")}</tbody>
      </table>
      <script>window.print();</script>
      </body></html>
    `;
    const w = window.open("", "_blank");
    if (w) { w.document.write(html); w.document.close(); }
  };

  const statusIcon = (s: AuditItem["status"]) => {
    if (s === "correto") return <CheckCircle className="w-4 h-4 text-chart-up" />;
    if (s === "ncm_incorreto") return <AlertTriangle className="w-4 h-4 text-yellow-400" />;
    if (s === "nao_encontrado") return <XCircle className="w-4 h-4 text-chart-down" />;
    return <Shield className="w-4 h-4 text-muted-foreground" />;
  };

  const statusLabel = (s: AuditItem["status"]) => {
    const styles: Record<string, string> = {
      correto: "bg-chart-up/10 text-chart-up border-chart-up/20",
      ncm_incorreto: "bg-yellow-400/10 text-yellow-400 border-yellow-400/20",
      nao_encontrado: "bg-chart-down/10 text-chart-down border-chart-down/20",
      sem_google: "bg-muted text-muted-foreground border-border",
    };
    const labels: Record<string, string> = {
      correto: "VALIDADO",
      ncm_incorreto: "IPI DIVERGENTE",
      nao_encontrado: "NCM NÃO ENCONTRADO",
      sem_google: "SEM GOOGLE FEED",
    };
    return <span className={`px-2 py-0.5 rounded text-[10px] font-mono border ${styles[s]}`}>{labels[s]}</span>;
  };

  return (
    <div className="space-y-6">
      {/* Upload / Import Section */}
      {allItems.length === 0 && !loading && (
        <AnimatedCard delay={0.05} hover className="rounded-lg border border-border bg-card p-8">
          <div className="flex flex-col items-center justify-center gap-4">
            <div className="p-4 rounded-full bg-primary/10">
              <FileSpreadsheet className="w-8 h-8 text-primary" />
            </div>
            <div className="text-center">
              <h3 className="text-sm font-mono font-bold text-foreground mb-1">Importar Planilha IPI</h3>
              <p className="text-xs text-muted-foreground max-w-md">
                Faça upload da planilha Excel com as colunas CDITEM (SKU), DEITEM (descrição), PERIPI (IPI) e NCM.
                O sistema irá cruzar automaticamente com o Google Feed e a tabela TIPI NCM.
              </p>
            </div>
            {canUpload ? (
              <>
                <input
                  ref={fileInputRef}
                  type="file"
                  accept=".xlsx,.xls,.csv"
                  onChange={handleFileUpload}
                  className="hidden"
                />
                <button
                  onClick={() => fileInputRef.current?.click()}
                  disabled={importing}
                  className="flex items-center gap-2 px-5 py-2.5 rounded-lg bg-primary text-primary-foreground text-sm font-mono font-bold hover:bg-primary/90 transition-colors disabled:opacity-50"
                >
                  {importing ? <Loader2 className="w-4 h-4 animate-spin" /> : <Upload className="w-4 h-4" />}
                  {importing ? "Processando..." : "Selecionar Planilha"}
                </button>
              </>
            ) : (
              <div className="flex items-center gap-2 px-4 py-2 rounded-lg bg-secondary/50 border border-border">
                <Lock className="w-4 h-4 text-muted-foreground/50" />
                <span className="text-xs font-mono text-muted-foreground/70">Upload restrito — solicite acesso ao administrador</span>
              </div>
            )}
            {importProgress && (
              <p className="text-xs font-mono text-muted-foreground animate-pulse">{importProgress}</p>
            )}
          </div>
        </AnimatedCard>
      )}

      {/* Loading state */}
      {loading && (
        <div className="flex flex-col items-center justify-center py-16 gap-3">
          <Loader2 className="w-8 h-8 text-primary animate-spin" />
          <span className="text-sm font-mono text-muted-foreground">{importProgress || "Carregando..."}</span>
        </div>
      )}

      {/* Results */}
      {allItems.length > 0 && !loading && (
        <>
          {/* Summary KPIs */}
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-4">
            <AnimatedCard delay={0.05} hover className="rounded-lg border border-border bg-card p-5">
              <div className="flex items-center gap-3">
                <div className="p-2 rounded-lg bg-primary/10">
                  <BarChart3 className="w-5 h-5 text-primary" />
                </div>
                <div>
                  <p className="text-[10px] font-mono uppercase tracking-widest text-muted-foreground">Total Analisado</p>
                  <p className="text-3xl font-mono font-bold text-foreground">{allItems.length}</p>
                </div>
              </div>
            </AnimatedCard>
            <AnimatedCard delay={0.1} hover className="rounded-lg border border-border bg-card p-5">
              <div className="flex items-center gap-3">
                <div className="p-2 rounded-lg bg-chart-up/10">
                  <CheckCircle className="w-5 h-5 text-chart-up" />
                </div>
                <div>
                  <p className="text-[10px] font-mono uppercase tracking-widest text-muted-foreground">NCMs Corretos</p>
                  <p className="text-3xl font-mono font-bold text-foreground">{counts.correto}</p>
                </div>
              </div>
            </AnimatedCard>
            <AnimatedCard delay={0.15} hover className="rounded-lg border border-border bg-card p-5">
              <div className="flex items-center gap-3">
                <div className="p-2 rounded-lg bg-yellow-400/10">
                  <AlertTriangle className="w-5 h-5 text-yellow-400" />
                </div>
                <div>
                  <p className="text-[10px] font-mono uppercase tracking-widest text-muted-foreground">IPI Divergente</p>
                  <p className="text-3xl font-mono font-bold text-foreground">{counts.ncm_incorreto}</p>
                </div>
              </div>
            </AnimatedCard>
            <AnimatedCard delay={0.2} hover className="rounded-lg border border-border bg-card p-5">
              <div className="flex items-center gap-3">
                <div className="p-2 rounded-lg bg-chart-down/10">
                  <XCircle className="w-5 h-5 text-chart-down" />
                </div>
                <div>
                  <p className="text-[10px] font-mono uppercase tracking-widest text-muted-foreground">NCM Não Encontrado</p>
                  <p className="text-3xl font-mono font-bold text-foreground">{counts.nao_encontrado}</p>
                </div>
              </div>
            </AnimatedCard>
          </div>

          {/* Main table */}
          <AnimatedCard delay={0.25} hover={false} className="rounded-lg border border-border bg-card p-5">
            <div className="flex items-center justify-between mb-5 flex-wrap gap-3">
              <div className="flex items-center gap-2">
                <Shield className="w-4 h-4 text-primary" />
                <h3 className="text-xs font-mono uppercase tracking-widest text-muted-foreground">Relatório de Auditoria NCM</h3>
              </div>
              <div className="flex items-center gap-2 flex-wrap">
                <button onClick={runBulkAiAudit} disabled={bulkAuditRunning || allItems.length === 0}
                  className="flex items-center gap-1.5 px-4 py-1.5 rounded-md bg-primary text-primary-foreground text-xs font-mono font-bold hover:bg-primary/90 transition-colors disabled:opacity-50">
                  {bulkAuditRunning ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Sparkles className="w-3.5 h-3.5" />}
                  {bulkAuditRunning ? `Auditando ${bulkAuditProgress.done}/${bulkAuditProgress.total}...` : "🔍 Auditar Todos com IA"}
                </button>
                <button onClick={exportPdf}
                  className="flex items-center gap-1 px-3 py-1.5 rounded-md bg-primary/10 text-primary text-xs font-mono hover:bg-primary/20 transition-colors border border-primary/20">
                  <Download className="w-3.5 h-3.5" /> Exportar PDF
                </button>
                {canUpload && (
                  <>
                    <button onClick={() => fileInputRef.current?.click()}
                      className="flex items-center gap-1 px-3 py-1.5 rounded-md bg-secondary text-muted-foreground text-xs font-mono hover:text-foreground transition-colors border border-border">
                      <Upload className="w-3.5 h-3.5" /> Nova Planilha
                    </button>
                    <input ref={fileInputRef} type="file" accept=".xlsx,.xls,.csv" onChange={handleFileUpload} className="hidden" />
                  </>
                )}
              </div>
            </div>

            {/* Filters */}
            <div className="flex items-center gap-3 mb-4 flex-wrap">
              <div className="relative flex-1 min-w-[200px]">
                <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-muted-foreground" />
                <input type="text" placeholder="Buscar SKU, produto ou NCM..."
                  value={searchTerm} onChange={(e) => { setSearchTerm(e.target.value); setPage(0); }}
                  className="w-full pl-10 pr-4 py-2 bg-secondary border border-border rounded-md text-sm text-foreground placeholder:text-muted-foreground focus:outline-none focus:ring-1 focus:ring-primary" />
              </div>
              <div className="flex gap-1 flex-wrap">
                {([
                  { key: "all" as const, label: "Todos", count: allItems.length },
                  { key: "correto" as const, label: "Corretos", count: counts.correto },
                  { key: "ncm_incorreto" as const, label: "IPI Diverg.", count: counts.ncm_incorreto },
                  { key: "nao_encontrado" as const, label: "NCM N/E", count: counts.nao_encontrado },
                  { key: "sem_google" as const, label: "S/ Google", count: counts.sem_google },
                ]).map(f => (
                  <button key={f.key} onClick={() => { setFilter(f.key); setPage(0); }}
                    className={`px-3 py-1.5 rounded-md text-xs font-mono transition-colors ${
                      filter === f.key ? "bg-primary/10 text-primary border border-primary/20" : "bg-secondary text-muted-foreground hover:text-foreground border border-transparent"
                    }`}>
                    {f.label} ({f.count})
                  </button>
                ))}
              </div>
            </div>

            {/* Table */}
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead>
                  <tr className="border-b border-border">
                    {["SKU", "Descrição Planilha", "NCM Planilha", "IPI Plan.", "IPI TIPI", "Google Feed", "Status", "Ação"].map(h => (
                      <th key={h} className="text-left py-3 px-2 text-[10px] font-mono uppercase tracking-wider text-muted-foreground font-medium">{h}</th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {paged.map((item) => (
                    <AnimatePresence key={item.sku}>
                      <tr className="border-b border-border/50 hover:bg-secondary/50 transition-colors">
                        <td className="py-3 px-2">
                          <span className="text-xs font-mono text-muted-foreground">#{item.sku}</span>
                        </td>
                        <td className="py-3 px-2 max-w-[200px]">
                          <p className="text-xs text-foreground truncate">{item.descricao_planilha}</p>
                          {item.descricao_google && item.descricao_google !== item.descricao_planilha && (
                            <p className="text-[10px] text-muted-foreground truncate mt-0.5">Google: {item.descricao_google}</p>
                          )}
                        </td>
                        <td className="py-3 px-2">
                          <button onClick={() => setExpandedSku(expandedSku === item.sku ? null : item.sku)}
                            className="text-xs font-mono text-primary underline underline-offset-2 hover:text-primary/80 flex items-center gap-1">
                            {item.ncm_planilha}
                            {expandedSku === item.sku ? <ChevronUp className="w-3 h-3" /> : <ChevronDown className="w-3 h-3" />}
                          </button>
                        </td>
                        <td className="py-3 px-2">
                          <span className={`text-xs font-mono ${item.ipi_divergente ? "text-yellow-400 font-bold" : "text-foreground"}`}>
                            {item.ipi_planilha}%
                          </span>
                        </td>
                        <td className="py-3 px-2">
                          <span className={`text-xs font-mono ${item.ipi_divergente ? "text-chart-up font-bold" : "text-foreground"}`}>
                            {item.ncm_tipi_aliquota || "—"}
                          </span>
                        </td>
                        <td className="py-3 px-2">
                          {item.found_in_google ? (
                            <CheckCircle className="w-4 h-4 text-chart-up" />
                          ) : (
                            <XCircle className="w-4 h-4 text-muted-foreground" />
                          )}
                        </td>
                        <td className="py-3 px-2">{statusLabel(item.status)}</td>
                        <td className="py-3 px-2">
                          <button onClick={() => runAiAudit(item.sku)} disabled={item.ai_loading}
                            className="flex items-center gap-1 px-2 py-1.5 rounded-md bg-card border border-border text-[10px] font-mono font-bold text-foreground hover:bg-secondary transition-colors disabled:opacity-50">
                            {item.ai_loading ? <Loader2 className="w-3 h-3 animate-spin" /> : <Sparkles className="w-3 h-3 text-primary" />}
                            IA AUDIT
                          </button>
                        </td>
                      </tr>

                      {/* Expanded detail */}
                      {expandedSku === item.sku && (
                        <tr>
                          <td colSpan={8} className="p-0">
                            <motion.div initial={{ opacity: 0, height: 0 }} animate={{ opacity: 1, height: "auto" }} exit={{ opacity: 0, height: 0 }}
                              className="p-5 bg-secondary/30 border-b border-border">
                              <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
                                {/* NCM Details */}
                                <div>
                                  <p className="text-[10px] font-mono text-muted-foreground uppercase tracking-wider mb-3">Detalhes NCM</p>
                                  <div className="space-y-2">
                                    <div className="p-3 rounded-lg bg-card border border-border">
                                      <p className="text-[10px] font-mono text-muted-foreground">NCM Planilha</p>
                                      <p className="text-sm font-mono font-bold text-foreground">{item.ncm_planilha}</p>
                                      <p className="text-[10px] text-muted-foreground mt-1">Formato TIPI: {formatNcmForTipi(item.ncm_planilha)}</p>
                                    </div>
                                    <div className="p-3 rounded-lg bg-card border border-border">
                                      <p className="text-[10px] font-mono text-muted-foreground">Descrição TIPI</p>
                                      <p className="text-xs text-foreground">{item.ncm_tipi_descricao || "NCM não encontrado na tabela TIPI"}</p>
                                    </div>
                                    <div className="grid grid-cols-2 gap-2">
                                      <div className={`p-3 rounded-lg border text-center ${item.ipi_divergente ? "bg-yellow-400/5 border-yellow-400/20" : "bg-card border-border"}`}>
                                        <p className="text-[10px] font-mono text-muted-foreground">IPI Planilha</p>
                                        <p className={`text-lg font-mono font-bold ${item.ipi_divergente ? "text-yellow-400" : "text-foreground"}`}>{item.ipi_planilha}%</p>
                                      </div>
                                      <div className={`p-3 rounded-lg border text-center ${item.ipi_divergente ? "bg-chart-up/5 border-chart-up/20" : "bg-card border-border"}`}>
                                        <p className="text-[10px] font-mono text-muted-foreground">IPI TIPI</p>
                                        <p className={`text-lg font-mono font-bold ${item.ipi_divergente ? "text-chart-up" : "text-foreground"}`}>{item.ncm_tipi_aliquota || "—"}</p>
                                      </div>
                                    </div>
                                  </div>
                                </div>

                                {/* AI Result or Google Info */}
                                <div>
                                  {item.ai_result ? (
                                    <>
                                      <p className="text-[10px] font-mono text-muted-foreground uppercase tracking-wider mb-3">Análise IA</p>
                                      <div className="space-y-2">
                                        <div className="flex items-center gap-2 p-3 rounded-lg bg-primary/5 border border-primary/20">
                                          <ArrowRight className="w-4 h-4 text-primary" />
                                          <div>
                                            <p className="text-[10px] font-mono text-muted-foreground">NCM Sugerido pela IA</p>
                                            <p className="text-sm font-mono font-bold text-primary">{item.ai_result.ncm_sugerido}</p>
                                          </div>
                                          <span className={`ml-auto text-[10px] font-mono font-bold px-2 py-0.5 rounded ${
                                            item.ai_result.risco === "BAIXO" ? "bg-chart-up/10 text-chart-up" :
                                            item.ai_result.risco === "MEDIO" ? "bg-yellow-400/10 text-yellow-400" :
                                            "bg-chart-down/10 text-chart-down"
                                          }`}>
                                            RISCO {item.ai_result.risco}
                                          </span>
                                        </div>
                                        <div className="p-3 rounded-lg bg-card border border-border">
                                          <p className="text-[10px] font-mono text-muted-foreground mb-1">Embasamento NESH</p>
                                          <p className="text-xs text-foreground leading-relaxed">{item.ai_result.diferenca}</p>
                                        </div>
                                        <div className="p-3 rounded-lg bg-card border border-border">
                                          <p className="text-[10px] font-mono text-muted-foreground mb-1">Justificativa</p>
                                          <p className="text-xs text-foreground leading-relaxed">{item.ai_result.justificativa}</p>
                                        </div>
                                      </div>
                                    </>
                                  ) : (
                                    <>
                                      <p className="text-[10px] font-mono text-muted-foreground uppercase tracking-wider mb-3">Dados Google Feed</p>
                                      <div className="space-y-2">
                                        <div className="p-3 rounded-lg bg-card border border-border">
                                          <p className="text-[10px] font-mono text-muted-foreground">Título no Google</p>
                                          <p className="text-xs text-foreground">{item.descricao_google || "Produto não encontrado no Google Feed"}</p>
                                        </div>
                                        <div className="p-3 rounded-lg bg-card border border-border">
                                          <p className="text-[10px] font-mono text-muted-foreground">Categoria Google</p>
                                          <p className="text-xs text-foreground">{item.product_type_google || "—"}</p>
                                        </div>
                                        <div className="p-3 rounded-lg bg-primary/5 border border-primary/20 text-center">
                                          <p className="text-[10px] font-mono text-muted-foreground mb-2">Clique em "IA AUDIT" para obter sugestão de NCM correto</p>
                                          <button onClick={() => runAiAudit(item.sku)} disabled={item.ai_loading}
                                            className="flex items-center gap-1.5 mx-auto px-4 py-2 rounded-md bg-primary text-primary-foreground text-xs font-mono font-bold hover:bg-primary/90 transition-colors disabled:opacity-50">
                                            {item.ai_loading ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Sparkles className="w-3.5 h-3.5" />}
                                            EXECUTAR AUDITORIA IA
                                          </button>
                                        </div>
                                      </div>
                                    </>
                                  )}
                                </div>
                              </div>
                            </motion.div>
                          </td>
                        </tr>
                      )}
                    </AnimatePresence>
                  ))}
                </tbody>
              </table>
            </div>

            {/* Pagination */}
            {totalPages > 1 && (
              <div className="flex items-center justify-between mt-4 pt-4 border-t border-border">
                <span className="text-[10px] font-mono text-muted-foreground">
                  Página {page + 1} de {totalPages} ({filtered.length} itens)
                </span>
                <div className="flex gap-1">
                  <button onClick={() => setPage(Math.max(0, page - 1))} disabled={page === 0}
                    className="px-3 py-1 rounded-md bg-secondary text-xs font-mono text-foreground hover:bg-secondary/80 disabled:opacity-30">
                    ← Anterior
                  </button>
                  <button onClick={() => setPage(Math.min(totalPages - 1, page + 1))} disabled={page >= totalPages - 1}
                    className="px-3 py-1 rounded-md bg-secondary text-xs font-mono text-foreground hover:bg-secondary/80 disabled:opacity-30">
                    Próxima →
                  </button>
                </div>
              </div>
            )}
          </AnimatedCard>
        </>
      )}
    </div>
  );
};

export default NcmAuditor;
