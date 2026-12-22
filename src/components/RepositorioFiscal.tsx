import { notifyDataChanged } from "@/lib/data-refresh";
import { useState, useEffect, useCallback } from "react";
import { AnimatedCard } from "./AnimatedComponents";
import { Database, Upload, FileSpreadsheet, FileText, Loader2, CheckCircle, Trash2, AlertCircle, Lock } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import * as XLSX from "xlsx";
import { toast } from "sonner";
import { useAuth } from "@/hooks/useAuth";
import { edgeErrorMessage } from "@/lib/edgeError";

interface RepoCategory {
  key: string;
  label: string;
  table: string;
  accepts: string;
  count: number;
  /** Tabelas carregadas pelo servidor (arquivo ou link): tabela da função fiscal-tables-sync. */
  server?: string;
  /** Chave do link cadastrado em system_settings. */
  setting?: string;
}

const CATEGORIES: RepoCategory[] = [
  { key: "fiscal_items", label: "CDItem (Industrial)", table: "fiscal_items", accepts: ".xlsx,.xls,.csv", count: 0 },
  { key: "google_feed", label: "Google Feed (Preços)", table: "google_feed_products", accepts: ".xml", count: 0 },
  { key: "tipi_ncm", label: "TIPI Oficial (NCM)", table: "tipi_ncm", accepts: ".xlsx,.xls,.csv", count: 0 },
  { key: "ncm_directory", label: "Diretório NESH", table: "ncm_directory", accepts: ".csv,.xlsx,.xls,.json", count: 0, server: "ncm", setting: "fiscal_src_ncm" },
  { key: "tec_ii", label: "TEC (Imposto de Importação)", table: "tec_ii", accepts: ".csv,.json,.xlsx,.xls", count: 0, server: "tec", setting: "fiscal_src_tec" },
  { key: "cest", label: "CEST", table: "cest", accepts: ".csv,.json,.xlsx,.xls", count: 0, server: "cest", setting: "fiscal_src_cest" },
  { key: "cest_ncm", label: "CEST × NCM", table: "cest_ncm", accepts: ".csv,.json,.xlsx,.xls", count: 0, server: "cest_ncm", setting: "fiscal_src_cest_ncm" },
  { key: "cfop", label: "CFOP", table: "cfop", accepts: ".csv,.json,.xlsx,.xls", count: 0, server: "cfop", setting: "fiscal_src_cfop" },
];
// A TIPI também é carregada pelo servidor (arquivo ou link), com os mesmos campos do site de tabelas fiscais.
CATEGORIES.find((c) => c.key === "tipi_ncm")!.accepts = ".xlsx,.xls,.csv,.json";
CATEGORIES.find((c) => c.key === "tipi_ncm")!.server = "tipi";
CATEGORIES.find((c) => c.key === "tipi_ncm")!.setting = "fiscal_src_tipi";

const RepositorioFiscal = () => {
  const { canUpload, isAdmin } = useAuth();
  const [syncing, setSyncing] = useState(false);
  const [links, setLinks] = useState<Record<string, string>>({});
  const [autoSync, setAutoSync] = useState(true);
  const [showLinks, setShowLinks] = useState(false);
  const [logs, setLogs] = useState<Record<string, { status: string; registros: number | null; erro: string | null; concluido_em: string | null; origem: string }>>({});

  const loadConfig = useCallback(async () => {
    const { data } = await supabase.from("system_settings").select("key, value").like("key", "fiscal_%");
    const m: Record<string, string> = {};
    (data || []).forEach((r: any) => { m[r.key] = String(r.value ?? ""); });
    setLinks(m);
    setAutoSync(m.fiscal_auto_sync !== "false");
    const { data: lg } = await (supabase as any).from("fiscal_sync_log").select("tabela, status, registros, erro, concluido_em, origem").order("iniciado_em", { ascending: false }).limit(60);
    const last: Record<string, any> = {};
    (lg || []).forEach((l: any) => { if (!last[l.tabela]) last[l.tabela] = l; });
    setLogs(last);
  }, []);
  useEffect(() => { void loadConfig(); }, [loadConfig]);

  const saveLinks = async () => {
    const rows = [...Object.keys(links).filter((k) => k.startsWith("fiscal_src_")).map((k) => ({ key: k, value: links[k].trim() })), { key: "fiscal_auto_sync", value: autoSync ? "true" : "false" }];
    const { error } = await supabase.from("system_settings").upsert(rows as any, { onConflict: "key" });
    if (error) toast.error("Não foi possível salvar: " + error.message); else toast.success("Links e atualização automática salvos.");
  };

  // Baixa todas as tabelas dos links cadastrados (CSV/JSON), no servidor.
  const syncAll = async () => {
    setSyncing(true);
    try {
      const { data, error } = await supabase.functions.invoke("fiscal-tables-sync", { body: { origem: "manual" } });
      if (error) throw new Error(await edgeErrorMessage(error));
      const res: any[] = data?.results || [];
      const ok = res.filter((r) => r.ok && !r.skipped);
      const bad = res.filter((r) => !r.ok);
      if (ok.length) toast.success(ok.map((r) => (r.modo === "mesclar" ? `${r.label}: ${Number(r.atualizados).toLocaleString()} atualizadas, ${Number(r.inseridos).toLocaleString()} novas` : `${r.label}: ${Number(r.registros).toLocaleString()}`)).join(" · "));
      bad.forEach((r) => toast.error(`${r.label}: ${r.erro}`));
      if (!res.length) toast.message("Nada a atualizar.");
      await fetchCounts(); await loadConfig();
      if (ok.length) notifyDataChanged("sync");
    } catch (e: any) { toast.error(e?.message || "Falha ao atualizar as tabelas."); }
    finally { setSyncing(false); }
  };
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
    });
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

  const batchUpsert = async (table: string, rows: any[], conflictColumn: string) => {
    const BATCH = 500;
    for (let i = 0; i < rows.length; i += BATCH) {
      const batch = rows.slice(i, i + BATCH);
      const { error } = await supabase.from(table as any).upsert(batch as any, { onConflict: conflictColumn });
      if (error) throw new Error(`Erro ao actualizar lote ${i / BATCH + 1}: ${error.message}`);
    }
  };

  const dedupeBy = (rows: any[], key: string) => {
    const unique = new Map<string, any>();
    for (const row of rows) {
      const value = String(row?.[key] ?? "").trim();
      if (value) unique.set(value, row);
    }
    return [...unique.values()];
  };

  const handleFile = async (categoryKey: string, file: File) => {
    setUploading(categoryKey);
    try {
      const cat = CATEGORIES.find((c) => c.key === categoryKey)!;

      // Tabelas carregadas pelo servidor (NCM, TIPI, TEC, CEST, CEST×NCM, CFOP): CSV, JSON ou planilha.
      if (cat.server) {
        let conteudo: string; let formato: string;
        if (/\.xlsx?$/i.test(file.name)) {
          const wb = XLSX.read(await file.arrayBuffer(), { type: "array" });
          conteudo = XLSX.utils.sheet_to_csv(wb.Sheets[wb.SheetNames[0]], { FS: ";" }); formato = "csv";
        } else {
          const buf = await file.arrayBuffer();
          try { conteudo = new TextDecoder("utf-8", { fatal: true }).decode(buf); } catch { conteudo = new TextDecoder("windows-1252").decode(buf); }
          formato = /\.json$/i.test(file.name) ? "json" : "csv";
        }
        const { data, error } = await supabase.functions.invoke("fiscal-tables-sync", { body: { tabela: cat.server, conteudo, formato } });
        if (error) throw new Error(await edgeErrorMessage(error));
        const r = data?.results?.[0];
        if (!r?.ok) throw new Error(r?.erro || "Falha ao importar.");
        toast.success(r.modo === "mesclar"
          ? `${cat.label}: ${Number(r.atualizados).toLocaleString()} alíquotas atualizadas e ${Number(r.inseridos).toLocaleString()} códigos novos (nada foi apagado)`
          : `${Number(r.registros).toLocaleString()} registros importados para ${cat.label}`);
        await fetchCounts(); await loadConfig();
        return;
      }

      // Nunca apagar a tabela antes de validar/importar o novo ficheiro.
      // A actualização usa chaves naturais únicas e mantém os registos anteriores em caso de falha.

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
        toast.error("Nenhum registo válido encontrado. Os dados existentes foram mantidos.");
        return;
      }

      let conflictColumn: string;
      if (categoryKey === "fiscal_items") {
        if (parsed.some((row) => !String(row.sku || "").trim())) {
          throw new Error("O ficheiro contém linhas sem SKU. Corrija o ficheiro; os dados existentes foram mantidos.");
        }
        parsed = dedupeBy(parsed, "sku");
        conflictColumn = "sku";
      } else if (categoryKey === "google_feed") {
        if (parsed.some((row) => !String(row.product_id || "").trim())) {
          throw new Error("O feed contém produtos sem identificador. Corrija a origem; os dados existentes foram mantidos.");
        }
        parsed = dedupeBy(parsed, "product_id");
        conflictColumn = "product_id";
      } else {
        throw new Error("Esta categoria deve ser importada pelo serviço fiscal do servidor.");
      }

      if (parsed.length === 0) {
        toast.error("O ficheiro não contém códigos identificadores válidos. Os dados existentes foram mantidos.");
        return;
      }

      await batchUpsert(cat.table, parsed, conflictColumn);
      toast.success(`${parsed.length.toLocaleString()} registos actualizados/importados para ${cat.label}. Os registos anteriores foram preservados se a importação não terminou.`);
      await fetchCounts();
    } catch (e: any) {
      console.error(e);
      toast.error(e.message || "Erro ao processar arquivo.");
    } finally {
      setUploading(null);
    }
  };

  const handleClear = async (categoryKey: string) => {
    if (!isAdmin) {
      toast.error("Apenas um administrador pode limpar esta tabela.");
      return;
    }
    const cat = CATEGORIES.find((c) => c.key === categoryKey);
    if (!cat || cat.server) return;
    const confirmed = window.confirm(`Confirma a eliminação de TODOS os registos de ${cat.label}? Esta acção não pode ser desfeita.`);
    if (!confirmed) return;
    const { error } = await supabase.from(cat.table as any).delete().neq("id", "00000000-0000-0000-0000-000000000000");
    if (error) {
      toast.error(`Não foi possível limpar ${cat.label}: ${error.message}`);
      return;
    }
    toast.success(`${cat.label} limpo.`);
    await fetchCounts();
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
        {canUpload && (
          <div className="flex items-center gap-2">
            {isAdmin && <button onClick={() => setShowLinks((v) => !v)} className="px-3 py-2 rounded-md border border-border text-xs font-mono hover:bg-secondary/50">Links e agenda</button>}
            <button onClick={syncAll} disabled={syncing} className="px-3 py-2 rounded-md bg-primary text-primary-foreground text-xs font-mono font-bold disabled:opacity-60 flex items-center gap-2">
              {syncing ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Database className="w-3.5 h-3.5" />} Atualizar tabelas fiscais
            </button>
          </div>
        )}
      </div>

      {showLinks && isAdmin && (
        <div className="rounded-lg border border-border bg-card p-4 space-y-3">
          <p className="text-sm text-muted-foreground">
            Cole o endereço de cada arquivo (CSV ou JSON) do site de tabelas fiscais — no site, clique com o botão direito em "CSV" ou "JSON" e escolha "Copiar endereço do link".
            Com a atualização automática ligada, o sistema baixa de novo 1 vez por mês (se a última carga tiver mais de 28 dias). Cada carga só substitui os dados antigos se terminar bem.
          </p>
          {CATEGORIES.filter((c) => c.setting).map((c) => (
            <div key={c.key} className="flex items-center gap-2">
              <label className="w-44 text-xs font-mono uppercase text-muted-foreground">{c.label}</label>
              <input value={links[c.setting!] || ""} onChange={(e) => setLinks((l) => ({ ...l, [c.setting!]: e.target.value }))} placeholder="https://…/arquivo.csv  ou  .json"
                className="flex-1 px-3 py-2 bg-secondary border border-border rounded text-xs font-mono" />
            </div>
          ))}
          <div className="flex items-center justify-between pt-1">
            <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={autoSync} onChange={(e) => setAutoSync(e.target.checked)} /> Atualizar automaticamente 1 vez por mês</label>
            <button onClick={saveLinks} className="px-3 py-2 rounded-md bg-primary text-primary-foreground text-xs font-mono font-bold">Salvar</button>
          </div>
        </div>
      )}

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
                {cat.count > 0 && isAdmin && !cat.server && (
                  <button
                    onClick={() => handleClear(cat.key)}
                    className="p-1 rounded hover:bg-destructive/10 text-muted-foreground hover:text-destructive transition-colors"
                    title="Limpar dados"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                )}
              </div>

              <div className="flex items-end justify-between mb-2">
                <p className="text-2xl font-mono font-bold text-foreground">
                  {cat.count > 0 ? cat.count.toLocaleString() : "—"}
                </p>
                <span className="text-xs text-muted-foreground">Registros</span>
              </div>
              {cat.server && (() => {
                const l = logs[cat.server!];
                if (!l) return <p className="mb-3 text-[11px] text-muted-foreground">Nunca atualizada.</p>;
                const when = l.concluido_em ? new Date(l.concluido_em).toLocaleString("pt-BR") : "em andamento";
                return <p className={`mb-3 text-[11px] ${l.status === "ok" ? "text-emerald-600" : "text-destructive"}`} title={l.erro || ""}>
                  {l.status === "ok" ? `✔ ${Number(l.registros || 0).toLocaleString()} registros · ${when} (${l.origem === "auto" ? "automática" : "manual"})` : `✖ ${l.erro || "erro"}`}
                </p>;
              })()}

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
