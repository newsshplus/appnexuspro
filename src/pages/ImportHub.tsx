import { notifyDataChanged } from "@/lib/data-refresh";
import { useEffect, useMemo, useRef, useState } from "react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Upload, FileSpreadsheet, AlertCircle, ArrowLeft, CheckCircle2, XCircle, Eye, Shield, History, Loader2 } from "lucide-react";
import { toast } from "sonner";
import { useNavigate } from "react-router-dom";
import GoogleSheetsSync from "@/components/GoogleSheetsSync";
import { supabase } from "@/integrations/supabase/client";
import { type SalesRow, parseSheetDate, detectAmbiguousDateFormat, dedupeSalesOrderUpserts } from "@/lib/google-sheets";
import {
  analyzeImportFile,
  commitImport,
  getImportHistory,
  saveImportHistory,
  ImportType,
  type ImportAnalysisResult,
  type SheetPreview,
  type CommitImportResult,
} from "@/services/spreadsheetService";
import { TARGET_FIELDS_SALE, TARGET_FIELDS_PURCHASE, type ColumnMapping } from "@/lib/intelligent-motor";

const PURCHASE_ACCEPT = ".xlsx,.xls,.xlsm,.xlsb,.csv,.tsv,.txt,.ods,.numbers";

function SyncedHorizontalTable({ children, minWidth = "1100px" }: { children: React.ReactNode; minWidth?: string }) {
  const topRef = useRef<HTMLDivElement>(null);
  const contentRef = useRef<HTMLDivElement>(null);
  const [contentWidth, setContentWidth] = useState(0);

  useEffect(() => {
    const content = contentRef.current;
    if (!content) return;
    const updateWidth = () => setContentWidth(content.scrollWidth);
    updateWidth();
    const observer = new ResizeObserver(updateWidth);
    observer.observe(content);
    return () => observer.disconnect();
  }, [children]);

  const syncFromTop = (event: React.UIEvent<HTMLDivElement>) => {
    if (contentRef.current) contentRef.current.scrollLeft = event.currentTarget.scrollLeft;
  };
  const syncFromContent = (event: React.UIEvent<HTMLDivElement>) => {
    if (topRef.current) topRef.current.scrollLeft = event.currentTarget.scrollLeft;
  };

  return (
    <div className="space-y-1">
      <div className="flex items-center justify-between gap-2 text-xs text-muted-foreground">
        <span>Deslocamento horizontal</span>
        <span>Use esta barra para ver as colunas à direita</span>
      </div>
      <div ref={topRef} onScroll={syncFromTop} className="h-4 overflow-x-auto overflow-y-hidden rounded bg-muted/40">
        <div style={{ width: `max(${contentWidth}px, ${minWidth})`, height: "1px" }} />
      </div>
      <div ref={contentRef} onScroll={syncFromContent} className="overflow-auto border rounded-md">
        {children}
      </div>
    </div>
  );
}

type Step = "idle" | "analyzing" | "preview" | "importing" | "done";

export default function ImportHub() {
  const navigate = useNavigate();
  const [type, setType] = useState<ImportType>(ImportType.SALE);
  const [step, setStep] = useState<Step>("idle");
  const [analysis, setAnalysis] = useState<ImportAnalysisResult | null>(null);
  const [selectedSheet, setSelectedSheet] = useState<string>("");
  const [mapping, setMapping] = useState<ColumnMapping>({});
  const [progress, setProgress] = useState(0);
  const [result, setResult] = useState<CommitImportResult | null>(null);
  const [history, setHistory] = useState(getImportHistory());
  const [gsPreview, setGsPreview] = useState<{ rows: SalesRow[]; headers: string[] } | null>(null);
  const [gsConfirmed, setGsConfirmed] = useState(false);

  const targetFields = type === ImportType.PURCHASE ? [...TARGET_FIELDS_PURCHASE] : [...TARGET_FIELDS_SALE];
  const currentSheet: SheetPreview | undefined = useMemo(
    () => analysis?.sheets.find((s) => s.name === selectedSheet) || analysis?.sheets[0],
    [analysis, selectedSheet]
  );

  const confidenceBadge = (c?: string) => {
    const v = c || "low";
    const cls = v === "high" ? "bg-green-100 text-green-700" : v === "medium" ? "bg-yellow-100 text-yellow-700" : "bg-red-100 text-red-700";
    const label = v === "high" ? "Alta" : v === "medium" ? "Média" : "Baixa";
    return <Badge className={cls}>{label} confiança</Badge>;
  };

  const reset = () => {
    setStep("idle"); setAnalysis(null); setSelectedSheet(""); setMapping({}); setProgress(0); setResult(null); setGsPreview(null); setGsConfirmed(false);
  };

  const handleFileUpload = async (e: React.ChangeEvent<HTMLInputElement>, t: ImportType) => {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;
    setType(t);
    setStep("analyzing");
    setResult(null);
    setGsPreview(null);
    try {
      const a = await analyzeImportFile(file, { type: t });
      setAnalysis(a);
      const first = a.sheets[0];
      setSelectedSheet(first?.name || "");
      setMapping(first?.suggestedMapping || {});
      setStep("preview");
      toast.success(`Arquivo analisado: ${a.sheets.length} aba(s) detectada(s). Revise antes de importar.`);
    } catch (err: any) {
      console.error(err);
      toast.error(`Erro ao analisar: ${err.message}`);
      setStep("idle");
    }
  };

  const onSelectSheet = (name: string) => {
    setSelectedSheet(name);
    const s = analysis?.sheets.find((x) => x.name === name);
    if (s) setMapping(s.suggestedMapping || {});
  };

  const updateMapping = (field: string, col: string) => {
    setMapping((prev) => {
      const next = { ...prev };
      if (col === "__none__") delete next[field];
      else next[field] = Number(col);
      return next;
    });
  };

  const handleConfirmImport = async () => {
    if (!analysis || !currentSheet) return;
    const missingRequired = (type === ImportType.PURCHASE ? ["sku"] : ["numero_pedido", "sku"]).filter((f) => mapping[f] === undefined);
    if (missingRequired.length > 0) {
      toast.error(`Importação bloqueada. Mapeie os campos obrigatórios: ${missingRequired.join(", ")}.`);
      return;
    }
    if (currentSheet.duplicateCount > 0) {
      const ok = window.confirm(`Foram detectadas ${currentSheet.duplicateCount} possíveis duplicatas na planilha. Duplicatas serão ignoradas na importação. Continuar?`);
      if (!ok) return;
    }
    setStep("importing");
    setProgress(0);
    try {
      const res = await commitImport({
        type,
        fileName: analysis.fileName,
        sourceType: analysis.sourceType,
        sheetName: currentSheet.name,
        headers: currentSheet.analysis.detectedHeaders,
        rawRows: currentSheet.analysis.rows,
        mapping,
        confidence: currentSheet.analysis.confidence,
        onProgress: setProgress,
      });
      setResult(res);
      if (res.imported > 0) notifyDataChanged("sync");
      setHistory(getImportHistory());
      setStep("done");
      if (res.success) toast.success(`Importação concluída: ${res.imported} registro(s). Duplicatas ignoradas: ${res.skippedDuplicates}.`);
      else toast.error(res.error || "Falha na importação.");
    } catch (err: any) {
      toast.error(err.message || "Erro na importação");
      setStep("preview");
    }
  };

  // Google Sheets: keep existing logic, but with explicit confirmation + history.
  const handleSheetData = async (rows: SalesRow[]) => {
    if (!rows.length) { toast.error("Nenhum dado encontrado na planilha."); return; }
    // Show a confirmation preview instead of importing immediately
    setGsPreview({ rows, headers: ["data","nota","cliente","sku","descricao","qtdade","valor_total","status","empresa","forma_pagto"] });
    setGsConfirmed(false);
  };

  const confirmGoogleSheetsImport = async () => {
    if (!gsPreview) return;
    const rows = gsPreview.rows;
    const dateFmt = detectAmbiguousDateFormat(rows);
    const validRows = rows.filter((row) => {
      const quantity = Number(row.quantidade);
      return Boolean(
        row.nota?.trim() &&
        row.sku?.trim() &&
        row.data?.trim() &&
        parseSheetDate(row.data, dateFmt) &&
        Number.isFinite(quantity) &&
        quantity > 0
      );
    });
    const invalidCount = rows.length - validRows.length;
    if (invalidCount > 0) {
      toast.error(`${invalidCount} linha(s) sem pedido, SKU, data válida ou quantidade positiva. Corrija a planilha antes de importar.`);
      return;
    }
    if (validRows.length === 0) {
      toast.error("Não há linhas válidas para importar.");
      return;
    }

    setStep("importing");
    setProgress(0);
    try {
      const records = validRows.map((r) => ({
        numero_pedido: r.nota.trim(),
        data_pedido: parseSheetDate(r.data, dateFmt),
        nome_cliente: r.nomeCliente || r.cliente || "",
        sku: r.sku!.trim(),
        descricao: r.descricao || "",
        quantidade: Number(r.quantidade),
        valor_unitario: Number.isFinite(r.valorUnitario) ? r.valorUnitario! : 0,
        valor_total: Number.isFinite(r.valorItens) ? r.valorItens : 0,
        status: r.status || "",
        empresa: r.empresa || "",
        forma_pagto: r.formaPagto || "",
        ncm: r.ncm || "",
        valor_frete: Number.isFinite(r.valorFrete) ? r.valorFrete! : 0,
        // Não converter ausência de valor sem frete em zero: null mantém o dado
        // indisponível e impede que seja confundido com faturamento confirmado.
        valor_sem_frete: Number.isFinite(r.valorSemFrete) ? r.valorSemFrete! : null,
        icms_uf_destino: Number.isFinite(r.icmsUfDestino) ? r.icmsUfDestino! : null,
        categoria: r.categoria || "",
        cidade: r.cidade || "",
        estado: r.estado || "",
        tipo_cliente: r.tipoCliente || "",
        observacoes: r.observacoes || "",
        requisicao_parceiro: r.requisicaoParceiro || "",
        tipo_frete: r.tipoFrete || "",
        transportadora: r.transportadora || "",
        canal: r.canal || "",
        matriz_filial: r.matrizFilial || "",
        vendedora: r.representante || "",
        comissao_vendedor: null,
      }));

      const batchSize = 100;
      let errors = 0;
      let imported = 0;
      let skipped = 0;
      for (let i = 0; i < records.length; i += batchSize) {
        const batch = records.slice(i, i + batchSize);
        const unique = dedupeSalesOrderUpserts(batch);
        skipped += batch.length - unique.length;
        if (unique.length === 0) continue;
        const { error } = await supabase.from("sales_orders").upsert(unique, { onConflict: "numero_pedido,sku", ignoreDuplicates: false });
        if (error) {
          for (const rec of unique) {
            const { error: rowError } = await supabase.from("sales_orders").upsert(rec, { onConflict: "numero_pedido,sku", ignoreDuplicates: false });
            if (rowError) errors++;
            else imported++;
          }
        } else {
          imported += unique.length;
        }
        setProgress(Math.round(((i + batch.length) / records.length) * 100));
      }
      const res: CommitImportResult = {
        success: imported > 0 && errors === 0,
        imported,
        skippedDuplicates: skipped,
        errors,
        warnings: errors > 0 ? ["Algumas linhas não foram gravadas. Consulte os erros e tente novamente após corrigir a origem."] : [],
      };
      setResult(res);
      if (res.imported > 0) notifyDataChanged("sync");
      saveImportHistory({
        id: `${Date.now()}`,
        createdAt: new Date().toISOString(),
        fileName: "Google Sheets",
        sourceType: "google_sheets",
        sheetName: "Pedidos",
        type: "sale",
        totalRows: rows.length,
        imported,
        skippedDuplicates: skipped,
        errors,
        confidence: "high",
        status: errors > 0 && imported > 0 ? "partial" : errors > 0 ? "failed" : "completed",
        warnings: res.warnings,
      });
      setHistory(getImportHistory());
      setStep("done");
      setGsPreview(null);
      if (errors > 0) toast.error(`Importação parcial: ${imported} gravadas e ${errors} com erro.`);
      else toast.success(`${imported} linhas importadas. Duplicatas consolidadas: ${skipped}.`);
    } catch (err: any) {
      toast.error("Erro ao importar: " + (err?.message || "falha desconhecida"));
      setStep("preview");
    }
  };

  const previewRows = currentSheet?.previewRows || [];
  const headers = currentSheet?.analysis.detectedHeaders || [];

  return (
    <div className="min-w-0 bg-background">
      <div className="mx-auto w-full max-w-[1680px] px-4 py-6 sm:px-6 lg:px-8 space-y-6">
        <div className="flex items-center gap-4">
          <Button variant="outline" size="sm" onClick={() => navigate(-1)}>
            <ArrowLeft className="w-4 h-4 mr-2" /> Voltar
          </Button>
          <div>
            <h1 className="text-3xl font-bold">Importação Inteligente de Dados</h1>
            <p className="text-muted-foreground">XLSX, CSV e Google Sheets com análise, mapeamento, validação e aprovação antes de importar.</p>
          </div>
        </div>

        <div className="bg-primary/5 border border-primary/20 p-4 rounded-lg flex items-start gap-3">
          <Shield className="text-primary w-5 h-5 mt-0.5" />
          <div className="text-sm">
            <p className="font-semibold">Segurança do motor</p>
            <p className="text-muted-foreground">O arquivo original não é alterado. Os dados brutos são preservados antes da normalização. A importação só grava após sua confirmação. Duplicatas são detectadas e ignoradas na reimportação. Nenhuma meta/comissão/cálculo de vendedor é alterado.</p>
          </div>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
          <Card>
            <CardHeader>
              <CardTitle className="flex items-center gap-2"><FileSpreadsheet className="text-blue-500" /> Compras (China)</CardTitle>
            </CardHeader>
            <CardContent className="space-y-3">
              <p className="text-sm text-muted-foreground">Envie XLSX/CSV para analisar estrutura, mapear colunas e aprovar antes de importar.</p>
              <div className="flex items-center gap-2">
                <Input type="file" accept={PURCHASE_ACCEPT} onChange={(e) => handleFileUpload(e, ImportType.PURCHASE)} disabled={step === "analyzing" || step === "importing"} />
                <Upload className="w-5 h-5 text-muted-foreground" />
              </div>
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle className="flex items-center gap-2"><Upload className="text-green-500" /> Vendas / Geral</CardTitle>
            </CardHeader>
            <CardContent className="space-y-3">
              <p className="text-sm text-muted-foreground">Importe vendas/planilhas gerais. A IA sugere colunas; você valida antes de gravar.</p>
              <div className="flex items-center gap-2">
                <Input type="file" accept=".xlsx,.xls,.csv,.tsv" onChange={(e) => handleFileUpload(e, ImportType.SALE)} disabled={step === "analyzing" || step === "importing"} />
                <Upload className="w-5 h-5 text-muted-foreground" />
              </div>
            </CardContent>
          </Card>
        </div>

        {step === "analyzing" && (
          <Card><CardContent className="py-8 flex items-center gap-3 text-muted-foreground"><Loader2 className="w-5 h-5 animate-spin" /> Analisando arquivo (abas, cabeçalhos, tipos, duplicatas)...</CardContent></Card>
        )}

        {analysis && currentSheet && (step === "preview" || step === "importing" || step === "done") && (
          <Card>
            <CardHeader>
              <CardTitle className="flex items-center justify-between gap-4 flex-wrap">
                <span className="flex items-center gap-2"><Eye className="w-5 h-5" /> Pré-visualização e mapeamento</span>
                <div className="flex items-center gap-2">{confidenceBadge(currentSheet.analysis.confidence)}<Badge variant="outline">{analysis.sourceType.toUpperCase()}</Badge></div>
              </CardTitle>
            </CardHeader>
            <CardContent className="space-y-4">
              <div className="grid grid-cols-1 md:grid-cols-4 gap-3 text-sm">
                <div className="p-3 border rounded-md"><div className="text-muted-foreground">Arquivo</div><div className="font-medium break-all">{analysis.fileName}</div></div>
                <div className="p-3 border rounded-md"><div className="text-muted-foreground">Linhas detectadas</div><div className="font-medium">{currentSheet.analysis.rows.length}</div></div>
                <div className="p-3 border rounded-md"><div className="text-muted-foreground">Colunas mapeadas</div><div className="font-medium">{Object.keys(mapping).length}</div></div>
                <div className="p-3 border rounded-md"><div className="text-muted-foreground">Duplicatas (amostra/chave)</div><div className="font-medium">{currentSheet.duplicateCount}</div></div>
              </div>

              {analysis.sheets.length > 1 && (
                <div className="flex items-center gap-3">
                  <span className="text-sm font-medium">Aba:</span>
                  <Select value={selectedSheet} onValueChange={onSelectSheet}>
                    <SelectTrigger className="w-[320px]"><SelectValue placeholder="Selecione a aba" /></SelectTrigger>
                    <SelectContent>
                      {analysis.sheets.map((s) => <SelectItem key={s.name} value={s.name}>{s.name} ({s.analysis.rows.length} linhas)</SelectItem>)}
                    </SelectContent>
                  </Select>
                </div>
              )}

              {(currentSheet.analysis.issues.length > 0 || currentSheet.analysis.warnings.length > 0) && (
                <div className="space-y-2">
                  <p className="text-sm font-semibold">Alertas e validações</p>
                  <div className="space-y-1">
                    {currentSheet.analysis.issues.map((issue, i) => (
                      <div key={i} className={`text-sm flex items-start gap-2 ${issue.severity === "high" ? "text-red-600" : issue.severity === "medium" ? "text-amber-600" : "text-muted-foreground"}`}>
                        <AlertCircle className="w-4 h-4 mt-0.5" />
                        <span><b>[{issue.type}]</b> {issue.message}</span>
                      </div>
                    ))}
                    {currentSheet.analysis.warnings.slice(0, 8).map((w, i) => (
                      <div key={`w-${i}`} className="text-sm flex items-start gap-2 text-muted-foreground"><AlertCircle className="w-4 h-4 mt-0.5" /><span>{w}</span></div>
                    ))}
                  </div>
                  {currentSheet.analysis.confidence !== "high" && (
                    <div className="text-sm p-3 rounded-md bg-amber-50 border border-amber-200 text-amber-800">
                      Confiança {currentSheet.analysis.confidence === "medium" ? "média" : "baixa"}: revise o mapeamento abaixo antes de aprovar. A IA apenas sugere o mapeamento; valores financeiros desconhecidos não são inventados.
                    </div>
                  )}
                </div>
              )}

              <div className="space-y-2">
                <p className="text-sm font-semibold">Mapeamento de colunas (edite se necessário)</p>
                <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-2">
                  {targetFields.map((field) => (
                    <div key={field} className="flex items-center gap-2 text-sm">
                      <span className="w-40 text-muted-foreground truncate" title={field}>{field}</span>
                      <Select value={mapping[field] !== undefined ? String(mapping[field]) : "__none__"} onValueChange={(v) => updateMapping(field, v)}>
                        <SelectTrigger className="h-8"><SelectValue placeholder="(não mapear)" /></SelectTrigger>
                        <SelectContent>
                          <SelectItem value="__none__">(não mapear)</SelectItem>
                          {headers.map((h, idx) => <SelectItem key={`${field}-${idx}`} value={String(idx)}>{idx}: {h || `(coluna ${idx + 1})`}</SelectItem>)}
                        </SelectContent>
                      </Select>
                    </div>
                  ))}
                </div>
              </div>

              <div className="space-y-2">
                <p className="text-sm font-semibold">Pré-visualização (primeiras {Math.min(previewRows.length, 20)} linhas)</p>
                <div className="overflow-auto border rounded-md max-h-[360px]">
                  <Table>
                    <TableHeader>
                      <TableRow>
                        <TableHead className="w-12">#</TableHead>
                        {headers.slice(0, 12).map((h, i) => <TableHead key={i} className="whitespace-nowrap">{h || `Col ${i + 1}`}</TableHead>)}
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {previewRows.slice(0, 20).map((row, ri) => (
                        <TableRow key={ri} className={currentSheet.duplicateRowIndexes.includes(ri) ? "bg-amber-50" : ""}>
                          <TableCell className="text-muted-foreground">{ri + 1}</TableCell>
                          {headers.slice(0, 12).map((_, ci) => <TableCell key={ci} className="whitespace-nowrap max-w-[220px] truncate" title={String(row[ci] ?? "")}>{String(row[ci] ?? "")}</TableCell>)}
                        </TableRow>
                      ))}
                    </TableBody>
                  </Table>
                </div>
                {currentSheet.duplicateCount > 0 && <p className="text-xs text-amber-700">Linhas destacadas/amostradas indicam possíveis duplicatas (pela chave mapeada). Elas serão ignoradas na importação.</p>}
              </div>

              <div className="flex items-center gap-3 flex-wrap">
                <Button onClick={handleConfirmImport} disabled={step === "importing" || step === "done"}>
                  {step === "importing" ? <><Loader2 className="w-4 h-4 mr-2 animate-spin" /> Importando... {progress}%</> : <><CheckCircle2 className="w-4 h-4 mr-2" /> Aprovar e importar</>}
                </Button>
                <Button variant="outline" onClick={reset} disabled={step === "importing"}>Cancelar</Button>
                {step === "importing" && <div className="text-sm text-muted-foreground">Processamento em lotes. Não feche esta página.</div>}
              </div>

              {result && (
                <div className={`p-4 rounded-md border ${result.success ? "bg-green-50 border-green-200" : "bg-red-50 border-red-200"}`}>
                  <p className="font-medium flex items-center gap-2">{result.success ? <CheckCircle2 className="w-4 h-4 text-green-600" /> : <XCircle className="w-4 h-4 text-red-600" />} Resultado da importação</p>
                  <p className="text-sm mt-1">Importados: {result.imported} | Duplicatas ignoradas: {result.skippedDuplicates} | Erros: {result.errors}</p>
                  {result.warnings?.length > 0 && <p className="text-xs mt-2 text-muted-foreground">Avisos: {result.warnings.slice(0, 3).join(" | ")}</p>}
                </div>
              )}
            </CardContent>
          </Card>
        )}

        <div className="space-y-2">
          <h2 className="text-xl font-bold flex items-center gap-2"><FileSpreadsheet className="w-5 h-5 text-primary" /> Google Sheets (somente leitura)</h2>
          <p className="text-sm text-muted-foreground">Importe pedidos diretamente de uma planilha Google Sheets compartilhada. O sistema não escreve na planilha original.</p>
          <GoogleSheetsSync onDataLoaded={handleSheetData} />

          {gsPreview && step !== "importing" && (
            <Card className="border-amber-200">
              <CardHeader><CardTitle className="text-base flex items-center gap-2"><Eye className="w-4 h-4" /> Pré-visualização Google Sheets (confirmação obrigatória)</CardTitle></CardHeader>
              <CardContent className="space-y-3">
                <p className="text-sm text-muted-foreground">{gsPreview.rows.length} linha(s) carregadas. Nenhum dado foi gravado ainda. Confirme para importar (duplicatas por número+SKU serão tratadas).</p>
                <div className="overflow-auto border rounded-md max-h-[260px]">
                  <Table>
                    <TableHeader><TableRow>{gsPreview.headers.map(h => <TableHead key={h}>{h}</TableHead>)}</TableRow></TableHeader>
                    <TableBody>
                      {gsPreview.rows.slice(0, 10).map((r, i) => (
                        <TableRow key={i}>
                          <TableCell>{r.data}</TableCell><TableCell>{r.nota}</TableCell><TableCell>{r.nomeCliente}</TableCell><TableCell>{r.sku}</TableCell><TableCell className="max-w-[220px] truncate">{r.descricao}</TableCell><TableCell>{r.quantidade}</TableCell><TableCell>{r.valorItens}</TableCell><TableCell>{r.status}</TableCell><TableCell>{r.empresa}</TableCell><TableCell>{r.formaPagto}</TableCell>
                        </TableRow>
                      ))}
                    </TableBody>
                  </Table>
                </div>
                <div className="flex gap-2">
                  <Button onClick={confirmGoogleSheetsImport}><CheckCircle2 className="w-4 h-4 mr-2" /> Aprovar importação do Google Sheets</Button>
                  <Button variant="outline" onClick={() => setGsPreview(null)}>Cancelar</Button>
                </div>
              </CardContent>
            </Card>
          )}
        </div>

        <Card>
          <CardHeader><CardTitle className="text-base flex items-center gap-2"><History className="w-4 h-4" /> Histórico de importações</CardTitle></CardHeader>
          <CardContent>
            {history.length === 0 ? (
              <p className="text-sm text-muted-foreground">Nenhuma importação registrada neste navegador.</p>
            ) : (
              <SyncedHorizontalTable minWidth="1180px">
                <Table className="min-w-[1180px]">
                  <TableHeader><TableRow><TableHead>Quando</TableHead><TableHead>Arquivo</TableHead><TableHead>Origem</TableHead><TableHead>Aba</TableHead><TableHead>Tipo</TableHead><TableHead>Confiança</TableHead><TableHead>Importados</TableHead><TableHead>Duplicatas</TableHead><TableHead>Erros</TableHead><TableHead>Status</TableHead></TableRow></TableHeader>
                  <TableBody>
                    {history.slice(0, 15).map((h) => (
                      <TableRow key={h.id}>
                        <TableCell className="whitespace-nowrap">{new Date(h.createdAt).toLocaleString("pt-BR")}</TableCell>
                        <TableCell className="max-w-[220px] truncate" title={h.fileName}>{h.fileName}</TableCell>
                        <TableCell>{h.sourceType}</TableCell>
                        <TableCell>{h.sheetName}</TableCell>
                        <TableCell>{h.type}</TableCell>
                        <TableCell>{h.confidence}</TableCell>
                        <TableCell>{h.imported}</TableCell>
                        <TableCell>{h.skippedDuplicates}</TableCell>
                        <TableCell>{h.errors}</TableCell>
                        <TableCell>{h.status}</TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              </SyncedHorizontalTable>
            )}
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
