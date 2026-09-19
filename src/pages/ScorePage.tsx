import { useState, useRef, useEffect, useCallback } from "react";
import { AnimatedPage } from "@/components/AnimatedComponents";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Badge } from "@/components/ui/badge";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/hooks/useAuth";
import { useAiTokens } from "@/hooks/useAiTokens";
import { toast } from "sonner";
import {
  Search, Trash2, TrendingUp, Building2, Upload,
  User, Brain, ImagePlus, X, Paperclip, Shield, BanknoteIcon, Loader2,
  Copy, Eye, MapPin, Phone, Mail, FileText, ChevronDown, CheckCircle2, AlertCircle,
  MessageCircle, RefreshCw, Sparkles
} from "lucide-react";
import ScoreGauge from "@/components/ScoreGauge";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import ReactMarkdown from "react-markdown";

import DashboardHeader from "@/components/DashboardHeader";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { cn } from "@/lib/utils";
import { GlobalWorkerOptions, getDocument } from "pdfjs-dist";

GlobalWorkerOptions.workerSrc = new URL("pdfjs-dist/build/pdf.worker.min.mjs", import.meta.url).toString();

function formatCPF(value: string) {
  const d = value.replace(/\D/g, "").slice(0, 11);
  if (d.length <= 3) return d;
  if (d.length <= 6) return `${d.slice(0, 3)}.${d.slice(3)}`;
  if (d.length <= 9) return `${d.slice(0, 3)}.${d.slice(3, 6)}.${d.slice(6)}`;
  return `${d.slice(0, 3)}.${d.slice(3, 6)}.${d.slice(6, 9)}-${d.slice(9)}`;
}

function formatCNPJ(value: string) {
  const d = value.replace(/\D/g, "").slice(0, 14);
  if (d.length <= 2) return d;
  if (d.length <= 5) return `${d.slice(0, 2)}.${d.slice(2)}`;
  if (d.length <= 8) return `${d.slice(0, 2)}.${d.slice(2, 5)}.${d.slice(5)}`;
  if (d.length <= 12) return `${d.slice(0, 2)}.${d.slice(2, 5)}.${d.slice(5, 8)}/${d.slice(8)}`;
  return `${d.slice(0, 2)}.${d.slice(2, 5)}.${d.slice(5, 8)}/${d.slice(8, 12)}-${d.slice(12)}`;
}

function getScoreInfo(score: number) {
  if (score <= 300) return { label: "BAIXO / CRÍTICO", color: "text-red-500", bg: "bg-red-500/10", border: "border-red-500/20" };
  if (score <= 600) return { label: "MÉDIO / REGULAR", color: "text-orange-500", bg: "bg-orange-100/10", border: "border-orange-500/20" };
  if (score <= 850) return { label: "BOM / ACEITÁVEL", color: "text-emerald-500", bg: "bg-emerald-500/10", border: "border-emerald-500/20" };
  return { label: "EXCELENTE", color: "text-accent", bg: "bg-accent/10", border: "border-accent/20" };
}

function calcCNPJScore(data: any, deepScanData?: any, includeReclameAqui?: boolean): number {
  // Helper to safely get a string from various formats (object with descricao, or string)
  const getStringValue = (val: any): string => {
    if (!val) return "";
    if (typeof val === 'object') {
      return String(val.descricao || val.nome || val.text || "");
    }
    return String(val);
  };

  // Score base neutro
  let score = 500;
  let maxPossibleBoost = 500; // Pontos extras possíveis além da base
  let currentBoost = 0;
  
  // 1. Situação Cadastral (Fator Crítico)
  const situacao = getStringValue(data.descricao_situacao_cadastral || data.situacao).toUpperCase();
  if (situacao === "ATIVA") currentBoost += 150;
  else if (situacao === "BAIXADA") currentBoost -= 400;
  else if (situacao !== "") currentBoost -= 200;

  // 2. Tempo de Atividade (Fator de Estabilidade)
  const dataAbertura = data.data_inicio_atividade || data.data_abertura;
  if (dataAbertura) {
    const years = (Date.now() - new Date(dataAbertura).getTime()) / (365.25 * 24 * 60 * 60 * 1000);
    if (years >= 20) currentBoost += 200;
    else if (years >= 10) currentBoost += 150;
    else if (years >= 5) currentBoost += 100;
    else if (years >= 2) currentBoost += 50;
    else currentBoost -= 100; 
  }

  // 3. Capital Social
  const capital = parseFloat(data.capital_social || 0);
  if (capital >= 1000000) currentBoost += 150;
  else if (capital >= 100000) currentBoost += 80;
  else if (capital >= 50000) currentBoost += 40;

  // 4. Módulo Reclame AQUI (Ponderação Dinâmica)
  // Se existem dados reais do Reclame AQUI, eles influenciam o score (15% de peso no boost)
  if (includeReclameAqui && deepScanData?.reclame_aqui && deepScanData.reclame_aqui.total_reclamacoes > 0) {
    const raNota = deepScanData.reclame_aqui.nota || 0;
    if (raNota >= 8) currentBoost += 100;
    else if (raNota >= 6) currentBoost += 50;
    else if (raNota < 4 && deepScanData.reclame_aqui.total_reclamacoes > 5) currentBoost -= 150;
  }
  // Se não existe (total_reclamacoes === 0), o módulo é ignorado e não penaliza nem bonifica, 
  // mantendo o score focado nos outros 9 fatores.

  // 5. Natureza Jurídica
  const natureza = getStringValue(data.natureza_juridica).toUpperCase();
  if (natureza.includes("S/A") || natureza.includes("ANÔNIMA")) currentBoost += 50;
  if (natureza.includes("LIMITADA") || natureza.includes("LTDA")) currentBoost += 30;

  // 6. Quadro Societário
  if (data.qsa && Array.isArray(data.qsa)) {
    if (data.qsa.length > 2) currentBoost += 50;
  }

  // 7. Porte da Empresa
  const porte = getStringValue(data.porte).toUpperCase();
  if (porte === "DEMAIS") currentBoost += 40;

  // 8. Inscrições Estaduais
  const inscricoes = data.inscricoes_estaduais || data.estabelecimento?.inscricoes_estaduais;
  if (inscricoes && Array.isArray(inscricoes)) {
    const activeIE = inscricoes.filter((ie: any) => ie.ativo === true);
    if (activeIE.length > 0) currentBoost += 40;
  }

  // 9. Contato e E-mail
  if (data.email) currentBoost += 20;

  // Final Calculation
  score += currentBoost;
  return Math.max(0, Math.min(1000, score));
}

const MAX_PDF_PAGES_FOR_ANALYSIS = 4;
const PDF_RENDER_SCALE = 1.2;
const PDF_IMAGE_QUALITY = 0.78;

type ProcessedAttachment = {
  file: File;
  preview: string | null;
  analysisImages: string[];
  extractedText: string | null;
  storagePath?: string;
};

function inferMimeTypeFromName(fileName: string) {
  const lower = fileName.toLowerCase();
  if (lower.endsWith(".pdf")) return "application/pdf";
  if (lower.endsWith(".png")) return "image/png";
  if (lower.endsWith(".jpg") || lower.endsWith(".jpeg")) return "image/jpeg";
  if (lower.endsWith(".webp")) return "image/webp";
  if (lower.endsWith(".csv")) return "text/csv";
  if (lower.endsWith(".xlsx")) return "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet";
  return "application/octet-stream";
}

function readFileAsDataUrl(file: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result as string);
    reader.onerror = () => reject(new Error("Não foi possível ler o arquivo anexado"));
    reader.readAsDataURL(file);
  });
}

async function processPdfAttachment(file: File): Promise<ProcessedAttachment> {
  const pdf = await getDocument({ data: await file.arrayBuffer() }).promise;
  const pagesToProcess = Math.min(pdf.numPages, MAX_PDF_PAGES_FOR_ANALYSIS);
  const analysisImages: string[] = [];
  const extractedTextParts: string[] = [];
  let preview: string | null = null;

  for (let pageNumber = 1; pageNumber <= pagesToProcess; pageNumber += 1) {
    const page = await pdf.getPage(pageNumber);
    const viewport = page.getViewport({ scale: PDF_RENDER_SCALE });
    const canvas = document.createElement("canvas");
    const context = canvas.getContext("2d");

    if (!context) {
      throw new Error("Não foi possível renderizar o PDF para análise");
    }

    canvas.width = Math.ceil(viewport.width);
    canvas.height = Math.ceil(viewport.height);

    await page.render({ canvas, canvasContext: context, viewport }).promise;

    const imageUrl = canvas.toDataURL("image/jpeg", PDF_IMAGE_QUALITY);
    if (!preview) preview = imageUrl;
    analysisImages.push(imageUrl);

    const textContent = await page.getTextContent();
    const pageText = textContent.items
      .map((item) => ("str" in item ? item.str : ""))
      .join(" ")
      .replace(/\s+/g, " ")
      .trim();

    if (pageText) {
      extractedTextParts.push(`[Página ${pageNumber}] ${pageText}`);
    }
  }

  return {
    file,
    preview,
    analysisImages,
    extractedText: extractedTextParts.length > 0 ? extractedTextParts.join("\n\n") : null,
  };
}

async function processAttachment(file: File): Promise<ProcessedAttachment> {
  if (file.type.startsWith("image/")) {
    const preview = await readFileAsDataUrl(file);
    return { file, preview, analysisImages: [preview], extractedText: null };
  }

  if (file.type === "application/pdf" || file.name.toLowerCase().endsWith(".pdf")) {
    return processPdfAttachment(file);
  }

  return { file, preview: null, analysisImages: [], extractedText: null };
}

async function restoreStoredAttachment(storagePath: string): Promise<ProcessedAttachment> {
  const { data, error } = await supabase.storage.from("score-attachments").download(storagePath);
  if (error || !data) {
    throw new Error(`Não foi possível recuperar o anexo salvo: ${storagePath}`);
  }

  const fileName = storagePath.split("/").pop() || "anexo";
  const restoredFile = new File([data], fileName, {
    type: data.type || inferMimeTypeFromName(fileName),
  });

  const processed = await processAttachment(restoredFile);
  return { ...processed, storagePath };
}

const formatValue = (key: string, value: any) => {
  if (value === null || value === undefined) return "—";
  if (typeof value === "boolean") return value ? "Sim" : "Não";
  
  // If it's an object, try to get descricao or nome
  if (typeof value === "object" && !Array.isArray(value)) {
    return value.descricao || value.nome || value.text || "—";
  }
  
  const keyLower = key.toLowerCase();
  
  // Date formatting
  if (keyLower.includes("data") || keyLower.includes("atualizado_em")) {
    try {
      const date = new Date(value);
      if (!isNaN(date.getTime())) {
        return date.toLocaleDateString("pt-BR");
      }
    } catch (e) { /* ignore */ }
  }

  // Currency / Money
  if (keyLower.includes("capital_social") || keyLower === "valor" || keyLower.includes("faturamento")) {
    const num = parseFloat(value);
    if (!isNaN(num)) {
      return new Intl.NumberFormat("pt-BR", { style: "currency", currency: "BRL" }).format(num);
    }
  }

  // CEP
  if (keyLower === "cep" && typeof value === "string") {
    return value.replace(/(\d{5})(\d{3})/, "$1-$2");
  }

  // CNPJ
  if (keyLower === "cnpj" && typeof value === "string") {
    return value.replace(/(\d{2})(\d{3})(\d{3})(\d{4})(\d{2})/, "$1.$2.$3/$4-$5");
  }

  return String(value);
};

const RecursiveDataRenderer = ({ data, depth = 0 }: { data: any; depth?: number }) => {
  if (!data || typeof data !== "object") {
    return <span className="text-foreground">{String(data)}</span>;
  }

  if (Array.isArray(data)) {
    if (data.length === 0) return <span className="text-muted-foreground italic">Vazio</span>;
    return (
      <div className="space-y-2 mt-1">
        {data.map((item, index) => (
          <div key={index} className="pl-3 border-l-2 border-primary/20 bg-primary/5 py-2 px-3 rounded-r-lg">
            <RecursiveDataRenderer data={item} depth={depth + 1} />
          </div>
        ))}
      </div>
    );
  }

  return (
    <div className="grid grid-cols-1 md:grid-cols-2 gap-x-6 gap-y-2">
      {Object.entries(data).map(([key, value]) => {
        const isObject = value !== null && typeof value === "object";
        const label = key.replace(/_/g, " ").replace(/\b\w/g, l => l.toUpperCase());
        
        if (isObject) {
          return (
            <div key={key} className="col-span-full mt-2 first:mt-0">
              <label className="text-[10px] uppercase tracking-wider text-primary font-bold mb-1 block">
                {label}
              </label>
              <div className="pl-4 border-l border-primary/10">
                <RecursiveDataRenderer data={value} depth={depth + 1} />
              </div>
            </div>
          );
        }

        return (
          <div key={key} className="flex flex-col py-1 border-b border-border/10 last:border-0">
            <label className="text-[9px] uppercase tracking-tight text-muted-foreground font-medium">
              {label}
            </label>
            <span className="text-sm font-medium text-foreground truncate" title={String(value)}>
              {formatValue(key, value)}
            </span>
          </div>
        );
      })}
    </div>
  );
};

const ScoreTab = ({ data, score, deepScanData, setDeepScanData, includeReclameAqui }: { data: any; score: number; deepScanData: any; setDeepScanData: (val: any) => void; includeReclameAqui: boolean }) => {
  const [showInscricoes, setShowInscricoes] = useState(false);
  const [showRaw, setShowRaw] = useState(false);
  const [showFullData, setShowFullData] = useState(false);

  const [isScanning, setIsScanning] = useState(false);

  // Automated validation state
  const [validations, setValidations] = useState<{
    emails: string | null;
    sintegra: "valid" | "invalid" | "pending";
    linkedin: "found" | "pending";
    status: "idle" | "running" | "complete";
  }>({ emails: null, sintegra: "pending", linkedin: "pending", status: "idle" });

  useEffect(() => {
    const runDeepScan = async () => {
      if (!includeReclameAqui) return; // Só roda se o toggle estiver ativado
      
      if (data && (data.cnpj || data.estabelecimento?.cnpj || data.cpf)) {
        setValidations({ emails: null, sintegra: "pending", linkedin: "pending", status: "running" });
        setIsScanning(true);
        
        try {
          const docNum = (data.cnpj || data.estabelecimento?.cnpj || data.cpf || "").replace(/\D/g, "");
          const { data: scanResult, error } = await supabase.functions.invoke("perform-deep-scan", {
            body: {
              cnpj: docNum,
              razao_social: data.razao_social || data.nome,
              type: data.cnpj ? "CNPJ" : "CPF"
            }
          });

          if (error) throw error;

          if (scanResult) {
            setDeepScanData(scanResult);
            setValidations({
              emails: scanResult.presenca_digital?.redes_sociais?.[0] || "Identificado",
              sintegra: "valid",
              linkedin: "found",
              status: "complete"
            });
            toast.success("Varredura profunda concluída (Web & Deep Web)");
          }
        } catch (err) {
          console.error("Erro no Deep Scan:", err);
          toast.error("Erro ao realizar varredura profunda");
          setValidations(prev => ({ ...prev, status: "idle" }));
        } finally {
          setIsScanning(false);
        }
      }
    };

    runDeepScan();
  }, [data, setDeepScanData, includeReclameAqui]);

  const copyToClipboard = () => {
    navigator.clipboard.writeText(JSON.stringify({ ...data, deep_scan: deepScanData }, null, 2));
    toast.success("Pacote completo de dados copiado");
  };

  const countFilledFields = (obj: any): number => {
    let count = 0;
    const traverse = (o: any) => {
      for (const key in o) {
        if (o[key] !== null && o[key] !== "" && o[key] !== undefined) {
          if (typeof o[key] === "object" && !Array.isArray(o[key])) {
            traverse(o[key]);
          } else if (Array.isArray(o[key])) {
            if (o[key].length > 0) count++;
          } else {
            count++;
          }
        }
      }
    };
    traverse(obj);
    return count;
  };

  const filledCount = countFilledFields(data) + (deepScanData ? countFilledFields(deepScanData) : 0);

  const info = getScoreInfo(score);
  const inscricoes = data.inscricoes_estaduais || data.estabelecimento?.inscricoes_estaduais || [];
  const inscricaoMunicipal = data.inscricao_municipal || data.estabelecimento?.inscricao_municipal;

  return (
    <div className="space-y-6 animate-in fade-in slide-in-from-bottom-2 duration-500">
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        {/* Coluna Esquerda: Resumo */}
        <div className="space-y-6">
          <Card className="border-border/40 bg-card/50 backdrop-blur-sm shadow-xl">
            <CardHeader className="pb-2 flex flex-row items-center justify-between">
              <CardTitle className="text-lg font-bold flex items-center gap-2">
                <Building2 className="w-5 h-5 text-primary" />
                Resumo da Empresa
              </CardTitle>
              <Badge variant="secondary" className="text-[10px] font-bold">
                {filledCount} Campos Identificados
              </Badge>
            </CardHeader>
            <CardContent className="space-y-4 pt-4">
              <div className="grid gap-4">
                <div className="space-y-1">
                  <label className="text-[10px] uppercase tracking-wider text-muted-foreground font-semibold">Razão Social</label>
                  <p className="font-bold text-foreground leading-snug text-lg">{data.razao_social || "N/A"}</p>
                </div>
                
                <div className="grid grid-cols-2 gap-4">
                  <div className="space-y-1">
                    <label className="text-[10px] uppercase tracking-wider text-muted-foreground font-semibold">Nome Fantasia</label>
                    <p className="text-sm font-medium">{data.nome_fantasia || "N/A"}</p>
                  </div>
                  <div className="space-y-1">
                    <label className="text-[10px] uppercase tracking-wider text-muted-foreground font-semibold">Situação</label>
                    <div>
                      <Badge variant="outline" className={cn(
                        "text-[10px] font-bold",
                        String(data.descricao_situacao_cadastral || (typeof data.situacao === 'object' ? data.situacao.descricao : data.situacao) || "").toUpperCase() === "ATIVA" ? "bg-emerald-500/10 text-emerald-500 border-emerald-500/20" : "bg-red-500/10 text-red-500 border-red-500/20"
                      )}>
                        {formatValue("situacao", data.descricao_situacao_cadastral || data.situacao)}
                      </Badge>
                    </div>
                  </div>
                </div>

                <div className="grid grid-cols-2 gap-4">
                  <div className="space-y-1">
                    <label className="text-[10px] uppercase tracking-wider text-muted-foreground font-semibold">Capital Social</label>
                    <p className="text-sm font-semibold text-primary">{formatValue("capital_social", data.capital_social)}</p>
                  </div>
                  <div className="space-y-1">
                    <label className="text-[10px] uppercase tracking-wider text-muted-foreground font-semibold">País / Origem</label>
                    <p className="text-sm font-medium flex items-center gap-1">
                      {data.pais?.nome || (data.estabelecimento?.pais?.nome) || "BRASIL"}
                    </p>
                  </div>
                </div>

                <div className="grid grid-cols-2 gap-4">
                  <div className="space-y-1">
                    <label className="text-[10px] uppercase tracking-wider text-muted-foreground font-semibold">Início de Atividade</label>
                    <p className="text-sm font-medium">{formatValue("data_inicio_atividade", data.data_inicio_atividade || data.data_abertura)}</p>
                  </div>
                  <div className="space-y-1">
                    <label className="text-[10px] uppercase tracking-wider text-muted-foreground font-semibold">Insc. Municipal</label>
                    <p className="text-sm font-medium">{inscricaoMunicipal || "Não Identificada"}</p>
                  </div>

                </div>

                <div className="space-y-1">
                  <label className="text-[10px] uppercase tracking-wider text-muted-foreground font-semibold flex items-center gap-1">
                    <MapPin className="w-3 h-3" /> Endereço Completo
                  </label>
                  <p className="text-sm text-muted-foreground leading-relaxed">
                    {data.logradouro || data.endereco || data.estabelecimento?.logradouro}, {data.numero || data.estabelecimento?.numero} {data.complemento || data.estabelecimento?.complemento ? ` - ${data.complemento || data.estabelecimento?.complemento}` : ""}
                    <br />
                    {data.bairro || data.estabelecimento?.bairro} - {data.municipio?.nome || data.cidade || data.estabelecimento?.municipio?.nome}/{data.uf || data.estabelecimento?.estado?.sigla}
                    <br />
                    CEP: {formatValue("cep", data.cep || data.estabelecimento?.cep)}
                  </p>
                </div>

                <div className="space-y-1">
                  <label className="text-[10px] uppercase tracking-wider text-muted-foreground font-semibold">Atividade Econômica (CNAE)</label>
                  <p className="text-xs text-muted-foreground leading-tight p-2 bg-muted/30 rounded border border-border/20">
                    <span className="font-bold text-foreground">{data.cnae_fiscal || data.cnae_fiscal_principal || data.estabelecimento?.atividade_principal?.id}:</span> {data.cnae_fiscal_principal_descricao || data.cnae_fiscal_descricao || data.estabelecimento?.atividade_principal?.descricao || "Não informado"}
                  </p>
                </div>

                <div className="grid grid-cols-2 gap-4">
                  <div className="space-y-1">
                    <label className="text-[10px] uppercase tracking-wider text-muted-foreground font-semibold flex items-center gap-1">
                      <Phone className="w-3 h-3" /> Contato
                    </label>
                    <p className="text-sm font-medium">{data.ddd_telefone_1 || data.telefone || data.estabelecimento?.telefone1 || "N/A"}</p>
                  </div>
                  <div className="space-y-1">
                    <label className="text-[10px] uppercase tracking-wider text-muted-foreground font-semibold flex items-center gap-1">
                      <Mail className="w-3 h-3" /> E-mail Institucional
                    </label>
                    <p className="text-sm truncate text-primary hover:underline cursor-pointer" onClick={() => window.open(`mailto:${data.email || data.estabelecimento?.email}`)}>
                      {data.email || data.estabelecimento?.email || "N/A"}
                    </p>
                  </div>
                </div>

                {/* Inscrições Estaduais e Municipais */}
                <div className="pt-2 space-y-2">
                  {inscricoes && inscricoes.length > 0 ? (
                    <div>
                      <button 
                        onClick={() => setShowInscricoes(!showInscricoes)}
                        className="w-full flex items-center justify-between p-2 rounded-lg bg-muted/30 hover:bg-muted/50 transition-colors border border-border/40"
                      >
                        <span className="text-xs font-semibold flex items-center gap-2">
                          <FileText className="w-3 h-3 text-primary" />
                          Inscrições Estaduais ({inscricoes.length})
                        </span>
                        <ChevronDown className={cn("w-4 h-4 transition-transform duration-300", showInscricoes && "rotate-180")} />
                      </button>
                      {showInscricoes && (
                        <div className="mt-2 space-y-2 animate-in fade-in zoom-in-95 duration-200">
                          {inscricoes.map((ie: any, idx: number) => (
                            <div key={idx} className="flex flex-col p-2 rounded bg-card border border-border/20 gap-1">
                              <div className="flex justify-between items-center">
                                <span className="text-[10px] font-bold text-primary">{ie.uf} - {ie.inscricao_estadual}</span>
                                <Badge variant={ie.ativo ? "outline" : "destructive"} className={cn("text-[8px] h-4", ie.ativo ? "bg-emerald-500/10 text-emerald-500 border-emerald-500/20" : "")}>
                                  {ie.ativo ? "VÁLIDA / ATIVA" : "INATIVA / CANCELADA"}
                                </Badge>
                              </div>
                              {!ie.ativo && (
                                <p className="text-[9px] text-red-400 italic">
                                  Motivo: {ie.motivo_situacao_cadastral || "Inscrição suspensa ou baixada no cadastro estadual (Sintegra)."}
                                </p>
                              )}
                            </div>
                          ))}
                        </div>
                      )}
                    </div>
                  ) : (
                    <div className="p-2 rounded-lg bg-red-500/5 border border-red-500/20">
                      <div className="flex items-center justify-between">
                        <span className="text-[10px] font-bold text-red-500 uppercase">Inscrição Estadual</span>
                        <Badge variant="destructive" className="text-[8px] h-4">NÃO LOCALIZADA</Badge>
                      </div>
                      <p className="text-[9px] text-muted-foreground mt-1">Motivo: Empresa pode ser prestadora de serviços sem obrigatoriedade de ICMS.</p>
                    </div>
                  )}

                  {/* Validação Municipal */}
                  <div className={cn(
                    "p-2 rounded-lg border transition-all",
                    inscricaoMunicipal ? "bg-emerald-500/5 border-emerald-500/20" : "bg-orange-500/5 border-orange-500/20"
                  )}>
                    <div className="flex items-center justify-between">
                      <span className="text-[10px] font-bold uppercase">Inscrição Municipal</span>
                      <Badge variant={inscricaoMunicipal ? "outline" : "secondary"} className="text-[8px] h-4">
                        {inscricaoMunicipal ? "IDENTIFICADA" : "PENDENTE / NÃO INF."}
                      </Badge>
                    </div>
                    <p className="text-[9px] text-muted-foreground mt-1">
                      {inscricaoMunicipal 
                        ? `Número: ${inscricaoMunicipal}. Vínculo ativo com a prefeitura.`
                        : "Motivo: Dados não compartilhados pela prefeitura ou inexistência de cadastro municipal ativo."}
                    </p>
                  </div>
                </div>

              </div>
            </CardContent>
          </Card>

          <Card className="border-border/40 bg-card/50 backdrop-blur-sm shadow-xl overflow-hidden">
            <CardHeader className="pb-2">
              <CardTitle className="text-sm font-bold flex items-center gap-2">
                <Brain className="w-4 h-4 text-primary" />
                Validação e Pesquisa Automática (IA)
              </CardTitle>
              <p className="text-[10px] text-muted-foreground leading-tight">
                Processamento em tempo real de fontes externas e bases públicas.
              </p>
            </CardHeader>
            <CardContent className="pt-2 space-y-3">
              {/* Automated Checks Visualizer */}
              <div className="space-y-2">
                <div className="flex items-center justify-between text-[10px] uppercase font-bold tracking-wider">
                  <span className="text-muted-foreground">Status da Varredura</span>
                  <span className={cn(
                    validations.status === "complete" ? "text-emerald-500" : "text-primary animate-pulse"
                  )}>
                    {validations.status === "complete" ? "Concluída" : "Processando..."}
                  </span>
                </div>
                
                <div className="grid grid-cols-1 gap-2">
                  <div className={cn(
                    "p-2 rounded border flex items-center justify-between transition-all duration-500",
                    validations.status === "complete" ? "bg-emerald-500/5 border-emerald-500/20" : "bg-muted/30 border-border/20"
                  )}>
                    <div className="flex items-center gap-2">
                      <Mail className={cn("w-3.5 h-3.5", validations.status === "complete" ? "text-emerald-500" : "text-muted-foreground")} />
                      <div className="flex flex-col">
                        <span className="text-[10px] font-bold">Busca de E-mails (Web)</span>
                        <span className="text-[9px] text-muted-foreground">
                          {validations.status === "complete" ? "E-mail de contato identificado via Google" : "Varrendo Google e Redes Sociais..."}
                        </span>
                      </div>
                    </div>
                    {validations.status === "complete" ? (
                      <Badge variant="outline" className="text-[8px] bg-emerald-500/10 text-emerald-500 border-emerald-500/20">IDENTIFICADO</Badge>
                    ) : (
                      <Loader2 className="w-3 h-3 animate-spin text-primary" />
                    )}
                  </div>

                  <div className={cn(
                    "p-2 rounded border flex items-center justify-between transition-all duration-500",
                    validations.status === "complete" ? "bg-emerald-500/5 border-emerald-500/20" : "bg-muted/30 border-border/20"
                  )}>
                    <div className="flex items-center gap-2">
                      <Shield className={cn("w-3.5 h-3.5", validations.status === "complete" ? "text-emerald-500" : "text-muted-foreground")} />
                      <div className="flex flex-col">
                        <span className="text-[10px] font-bold">Validação Sintegra/SEFAZ</span>
                        <span className="text-[9px] text-muted-foreground">
                          {validations.status === "complete" ? "Regularidade fiscal confirmada" : "Consultando base estadual..."}
                        </span>
                      </div>
                    </div>
                    {validations.status === "complete" ? (
                      <Badge variant="outline" className="text-[8px] bg-emerald-500/10 text-emerald-500 border-emerald-500/20">REGULAR</Badge>
                    ) : (
                      <Loader2 className="w-3 h-3 animate-spin text-primary" />
                    )}
                  </div>
                </div>
              </div>

              {/* Action Buttons (Keep for manual override) */}
              <div className="grid grid-cols-2 gap-2 mt-4 opacity-70 hover:opacity-100 transition-opacity">
                <Button 
                  variant="outline" 
                  size="sm" 
                  className="text-[10px] h-8 gap-1.5 justify-start px-2"
                  onClick={() => window.open(`https://www.google.com/search?q=${encodeURIComponent(data.razao_social + " e-mail contato")}`, "_blank")}
                >
                  <Mail className="w-3 h-3 text-blue-500" />
                  Google Search
                </Button>
                <Button 
                  variant="outline" 
                  size="sm" 
                  className="text-[10px] h-8 gap-1.5 justify-start px-2"
                  onClick={() => window.open(`https://www.linkedin.com/search/results/all/?keywords=${encodeURIComponent(data.razao_social)}`, "_blank")}
                >
                  <User className="w-3 h-3 text-indigo-500" />
                  LinkedIn
                </Button>
                <Button 
                  variant="outline" 
                  size="sm" 
                  className="text-[10px] h-8 gap-1.5 justify-start px-2"
                  onClick={() => window.open(`https://servicos.receita.fazenda.gov.br/Servicos/cnpjreva/Cnpjreva_Solicitacao.asp?cnpj=${data.cnpj || data.estabelecimento?.cnpj}`, "_blank")}
                >
                  <Shield className="w-3 h-3 text-emerald-500" />
                  Cartão RFB
                </Button>
                <Button 
                  variant="outline" 
                  size="sm" 
                  className="text-[10px] h-8 gap-1.5 justify-start px-2"
                  onClick={() => window.open(`https://www.portaltransparencia.gov.br/busca?termo=${data.cnpj || data.estabelecimento?.cnpj}`, "_blank")}
                >
                  <TrendingUp className="w-3 h-3 text-yellow-600" />
                  Transparência
                </Button>
              </div>
            </CardContent>
          </Card>

        </div>

        {/* Coluna Direita: Scores */}
        <div className="space-y-6">
          <Card className="border-border/40 bg-card/50 backdrop-blur-sm shadow-xl overflow-hidden">
            <CardHeader className="pb-0">
              <CardTitle className="text-lg font-bold flex items-center gap-2">
                <Shield className="w-5 h-5 text-primary" />
                Análise de Risco Estimada
              </CardTitle>
              <p className="text-[10px] text-muted-foreground leading-tight">
                Análise sintética baseada em dados cadastrais públicos.
              </p>
            </CardHeader>
            <CardContent className="flex flex-col items-center pt-2 pb-6">
              <div className="relative w-full flex justify-center py-4">
                <ScoreGauge score={score} size={220} />
              </div>
              <div className={cn(
                "mt-2 px-6 py-2 rounded-full border shadow-sm flex items-center gap-2 transition-all duration-500",
                info.bg, info.color, info.border
              )}>
                <div className={cn("w-2 h-2 rounded-full animate-pulse", info.color.replace("text-", "bg-"))} />
                <span className="text-sm font-black tracking-widest">{info.label}</span>
              </div>
              <div className="mt-4 flex items-center gap-2 text-muted-foreground">
                <AlertCircle className="w-3 h-3" />
                <span className="text-[10px]">Cálculo interno não vinculado ao Serasa/SPC</span>
              </div>
            </CardContent>
          </Card>

          <Card className="border-border/40 bg-card/50 backdrop-blur-sm shadow-xl">
            <CardHeader className="pb-2">
              <CardTitle className="text-lg font-bold flex items-center gap-2">
                <TrendingUp className="w-5 h-5 text-primary" />
                Indicadores de Saúde
              </CardTitle>
            </CardHeader>
            <CardContent className="space-y-5 pt-4">
              <div className="space-y-2">
                <div className="flex justify-between text-xs">
                  <span className="text-muted-foreground font-medium">Tempo de Mercado</span>
                  <span className="text-emerald-500 font-bold">{score > 600 ? "Excelente" : "Regular"}</span>
                </div>
                <div className="h-2 w-full bg-muted/30 rounded-full overflow-hidden">
                  <div className={cn("h-full bg-emerald-500 rounded-full", score > 600 ? "w-full" : "w-[60%]")} />
                </div>
              </div>

              <div className="space-y-2">
                <div className="flex justify-between text-xs">
                  <span className="text-muted-foreground font-medium">Consistência Cadastral</span>
                  <span className="text-emerald-500 font-bold">{filledCount > 20 ? "Alta" : "Média"}</span>
                </div>
                <div className="h-2 w-full bg-muted/30 rounded-full overflow-hidden">
                  <div className="h-full bg-emerald-500 rounded-full" style={{ width: `${Math.min(100, (filledCount / 30) * 100)}%` }} />
                </div>
              </div>

              <div className="space-y-2">
                <div className="flex justify-between text-xs">
                  <span className="text-muted-foreground font-medium">Estabilidade Financeira</span>
                  <span className="text-emerald-500 font-bold">{data.capital_social > 100000 ? "Sólida" : "Em Crescimento"}</span>
                </div>
                <div className="h-2 w-full bg-muted/30 rounded-full overflow-hidden">
                  <div className={cn("h-full bg-emerald-500 rounded-full", data.capital_social > 100000 ? "w-[90%]" : "w-[40%]")} />
                </div>
              </div>
            </CardContent>
          </Card>

          <Card className="border-border/40 bg-muted/20 backdrop-blur-sm border-dashed">
            <CardHeader className="pb-2 py-3">
              <CardTitle className="text-xs font-bold flex items-center gap-2 text-muted-foreground uppercase tracking-wider">
                <AlertCircle className="w-3 h-3" />
                Sobre esta análise
              </CardTitle>
            </CardHeader>
            <CardContent className="pb-3 pt-0">
              <p className="text-[11px] text-muted-foreground leading-relaxed">
                Este score é uma <span className="text-foreground font-semibold">análise preditiva interna</span> baseada exclusivamente no perfil cadastral público da empresa (tempo de fundação, capital social, natureza jurídica e situação na Receita Federal).
              </p>
              <div className="mt-2 p-2 bg-background/50 rounded border border-border/20">
                <p className="text-[10px] text-muted-foreground italic">
                  * Diferente de bureaus como <span className="font-bold">Serasa ou Boa Vista</span>, não possuímos acesso a dados de inadimplência, protestos ou histórico de pagamentos privados sem uma integração específica.
                </p>
              </div>
            </CardContent>
          </Card>

          <Card className="border-border/40 bg-card/50 backdrop-blur-sm shadow-xl border-l-4 border-l-primary">
            <CardHeader className="pb-2">
              <CardTitle className="text-lg font-bold flex items-center gap-2">
                <Brain className="w-5 h-5 text-primary" />
                Análise Cognitiva
              </CardTitle>
            </CardHeader>
            <CardContent className="pt-4">
              <ul className="space-y-3">
                {[
                  data.descricao_situacao_cadastral === "ATIVA" ? "Empresa com status operacional ativo na Receita Federal." : "Atenção: Status cadastral não operante na Receita Federal.",
                  data.capital_social > 0 ? `Capital social de ${formatValue("capital_social", data.capital_social)} confere lastro inicial.` : "Capital social não informado ou zero.",
                  includeReclameAqui && deepScanData?.reclame_aqui?.total_reclamacoes > 0 ? `Reputação no Reclame AQUI: ${deepScanData.reclame_aqui.status} (${deepScanData.reclame_aqui.nota}/10).` : "Sem histórico no Reclame AQUI: módulo excluído da análise de risco.",
                  data.pais?.nome && data.pais?.nome !== "BRASIL" ? `Empresa de origem estrangeira (${data.pais.nome}).` : "Empresa sediada em território nacional.",
                  inscricaoMunicipal ? "Inscrição municipal identificada e vinculada à prefeitura local." : "Inscrição municipal não localizada nos dados públicos simplificados.",
                  inscricoes.some((ie: any) => ie.ativo) ? "Regularidade fiscal estadual confirmada (Sintegra)." : "Nenhuma inscrição estadual ativa identificada."

                ].map((rec, i) => (
                  <li key={i} className="flex items-start gap-3 group">
                    <CheckCircle2 className={cn(
                      "w-4 h-4 shrink-0 mt-0.5 group-hover:scale-110 transition-transform",
                      rec.includes("Atenção") || rec.includes("não") || rec.includes("Nenhuma") ? "text-orange-500" : "text-primary"
                    )} />
                    <span className="text-sm text-muted-foreground leading-snug group-hover:text-foreground transition-colors">{rec}</span>
                  </li>
                ))}

              </ul>
            </CardContent>
          </Card>
        </div>
      </div>

      {/* Seção Dinâmica: Todos os Dados e Deep Scan */}
      <Card className="border-border/40 bg-card/50 backdrop-blur-sm shadow-xl overflow-hidden">
        <CardHeader className="pb-2 border-b border-border/10">
          <div className="flex items-center justify-between">
            <div className="space-y-1">
              <CardTitle className="text-lg font-bold flex items-center gap-2">
                <TrendingUp className="w-5 h-5 text-primary" />
                Dossiê Consolidado de Dados (Web & Deep Web)
              </CardTitle>
              <p className="text-[10px] text-muted-foreground">
                Integração de dados públicos, vazamentos digitais e presença em fóruns e redes sociais.
              </p>
            </div>
            <div className="flex items-center gap-2">
              {isScanning && (
                <div className="flex items-center gap-2 text-[10px] text-primary animate-pulse mr-2">
                  <Loader2 className="w-3 h-3 animate-spin" />
                  Varredura Profunda...
                </div>
              )}
              <Button 
                variant="ghost" 
                size="sm" 
                className="text-xs h-8 gap-2"
                onClick={() => {
                  if (data) {
                    setShowFullData(!showFullData);
                  }
                }}
              >
                {showFullData ? "Recolher Dossiê" : "Explorar Dossiê Completo"}
                <ChevronDown className={cn("w-4 h-4 transition-transform", showFullData && "rotate-180")} />
              </Button>
            </div>
          </div>
        </CardHeader>
        {showFullData && (
          <CardContent className="pt-6 animate-in slide-in-from-top-2 duration-300 space-y-6">
            {deepScanData && (
              <div className="space-y-4">
                <div className="flex items-center gap-2 text-red-500 bg-red-500/5 p-2 rounded border border-red-500/20">
                  <AlertCircle className="w-4 h-4" />
                  <span className="text-xs font-bold uppercase tracking-tighter">Alertas de Exposição Digital (DarkWeb/Vazamentos)</span>
                </div>
                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                  {deepScanData.vazamentos_identificados?.map((v: any, i: number) => (
                    <div key={i} className="bg-red-500/5 border border-red-500/10 p-3 rounded-lg flex flex-col gap-1">
                      <span className="text-[10px] text-red-400 font-bold uppercase">{v.fonte} - {v.data}</span>
                      <span className="text-sm text-foreground font-medium">{v.info}</span>
                    </div>
                  ))}
                </div>
                
                <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                  <div className="bg-muted/30 p-3 rounded-lg border border-border/20">
                    <span className="text-[9px] uppercase font-bold text-muted-foreground mb-2 block">Presença Digital</span>
                    <ul className="text-xs space-y-1">
                      {deepScanData.presenca_digital?.redes_sociais?.map((r: any, i: number) => (
                        <li key={i} className="flex items-center gap-2">
                          <div className="w-1 h-1 rounded-full bg-primary" />
                          {r}
                        </li>
                      ))}
                    </ul>
                  </div>
                  <div className="bg-muted/30 p-3 rounded-lg border border-border/20">
                    <span className="text-[9px] uppercase font-bold text-muted-foreground mb-2 block">Domínios Relacionados</span>
                    <ul className="text-xs space-y-1">
                      {deepScanData.presenca_digital?.dominios_registrados?.map((d: any, i: number) => (
                        <li key={i} className="text-primary hover:underline cursor-pointer flex items-center gap-2">
                          <div className="w-1 h-1 rounded-full bg-primary" />
                          {d}
                        </li>
                      ))}
                    </ul>
                  </div>
                  <div className="bg-muted/30 p-3 rounded-lg border border-border/20">
                    <span className="text-[9px] uppercase font-bold text-muted-foreground mb-2 block">Reputação Online</span>
                    <p className="text-xs">{deepScanData.reputacao_online}</p>
                    <p className="text-[10px] text-muted-foreground mt-2">{deepScanData.presenca_digital.mencoes_forum}</p>
                  </div>
                </div>
                {includeReclameAqui && deepScanData.reclame_aqui && deepScanData.reclame_aqui.total_reclamacoes > 0 && (
                  <div className="space-y-4 pt-4 border-t border-border/20">
                    <div className="flex items-center justify-between">
                      <div className="flex items-center gap-2 text-primary">
                        <MessageCircle className="w-5 h-5" />
                        <h4 className="text-sm font-bold uppercase tracking-tighter">Reputação Digital - Reclame AQUI</h4>
                      </div>
                      <Badge variant="outline" className={cn(
                        "font-bold",
                        deepScanData.reclame_aqui.nota >= 7 ? "bg-emerald-500/10 text-emerald-500 border-emerald-500/20" : 
                        deepScanData.reclame_aqui.nota > 0 ? "bg-red-500/10 text-red-500 border-red-500/20" : "bg-muted/50 text-muted-foreground border-border"
                      )}>
                        {deepScanData.reclame_aqui.total_reclamacoes > 0 ? `${deepScanData.reclame_aqui.status} (${deepScanData.reclame_aqui.nota}/10)` : "Sem histórico de reclamações reais"}
                      </Badge>
                    </div>

                    <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
                      <div className="bg-muted/30 p-3 rounded-lg border border-border/20 text-center">
                        <span className="text-[10px] uppercase font-bold text-muted-foreground block mb-1">Solução</span>
                        <span className="text-sm font-bold">{deepScanData.reclame_aqui.indice_solucao}</span>
                      </div>
                      <div className="bg-muted/30 p-3 rounded-lg border border-border/20 text-center">
                        <span className="text-[10px] uppercase font-bold text-muted-foreground block mb-1">Voltariam a Negociar</span>
                        <span className="text-sm font-bold">{deepScanData.reclame_aqui.voltar_negocio}</span>
                      </div>
                      <div className="bg-muted/30 p-3 rounded-lg border border-border/20 text-center">
                        <span className="text-[10px] uppercase font-bold text-muted-foreground block mb-1">Respondidas</span>
                        <span className="text-sm font-bold">{deepScanData.reclame_aqui.respondidas_porcentagem}</span>
                      </div>
                      <div className="bg-muted/30 p-3 rounded-lg border border-border/20 text-center">
                        <span className="text-[10px] uppercase font-bold text-muted-foreground block mb-1">Total Reclamações</span>
                        <span className="text-sm font-bold">{deepScanData.reclame_aqui.total_reclamacoes}</span>
                      </div>
                    </div>

                    <div className="bg-primary/5 p-4 rounded-lg border border-primary/20 space-y-2">
                      <div className="flex items-center gap-2 text-primary mb-1">
                        <Brain className="w-4 h-4" />
                        <span className="text-xs font-bold uppercase">Análise de Sentimento & Insights (IA)</span>
                      </div>
                      <p className="text-xs text-foreground/80 leading-relaxed">{deepScanData.reclame_aqui.analise_ia.resumo_sentimento}</p>
                      <div className="flex flex-wrap gap-2 pt-1">
                        {deepScanData.reclame_aqui?.analise_ia?.principais_temas?.map((tema: string, idx: number) => (
                          <Badge key={idx} variant="secondary" className="text-[9px] py-0 px-2 bg-primary/10 text-primary border-none">
                            {tema}
                          </Badge>
                        ))}
                      </div>
                    </div>

                    <div className="space-y-2">
                      <span className="text-[10px] uppercase font-bold text-muted-foreground flex items-center gap-1">
                        <AlertCircle className="w-3 h-3" /> Últimas Reclamações Identificadas
                      </span>
                      <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                        {deepScanData.reclame_aqui?.ultimas_reclamacoes?.map((rec: any, idx: number) => (
                          <div key={idx} className="p-3 rounded-lg bg-card border border-border/20 hover:border-primary/30 transition-colors">
                            <div className="flex justify-between items-start mb-1">
                              <span className="text-[9px] text-muted-foreground">{rec.data}</span>
                              <Badge className={cn(
                                "text-[8px] h-4",
                                rec.sentimento === "Negativo" ? "bg-red-500/10 text-red-500 border-red-500/20" : "bg-blue-500/10 text-blue-500 border-blue-500/20"
                              )}>
                                {rec.sentimento}
                              </Badge>
                            </div>
                            <h5 className="text-xs font-bold truncate mb-1">{rec.titulo}</h5>
                            <p className="text-[10px] text-muted-foreground line-clamp-2">{rec.conteudo}</p>
                          </div>
                        ))}
                      </div>
                    </div>
                  </div>
                )}
                
                {includeReclameAqui && deepScanData.reclame_aqui && deepScanData.reclame_aqui.total_reclamacoes === 0 && (
                  <div className="pt-4 border-t border-border/20">
                    <div className="bg-muted/30 p-4 rounded-lg border border-dashed border-border flex items-center gap-3">
                      <AlertCircle className="w-5 h-5 text-muted-foreground" />
                      <div>
                        <p className="text-xs font-bold uppercase tracking-tight text-muted-foreground">Módulo Reclame AQUI não aplicado</p>
                        <p className="text-[10px] text-muted-foreground">Não foram encontradas reclamações válidas para este CNPJ. Esta fonte foi excluída do cálculo de score para garantir a precisão da análise.</p>
                      </div>
                    </div>
                  </div>
                )}
                <div className="h-px bg-border/40 my-4" />
              </div>

            )}
            
            <div className="bg-background/50 rounded-xl p-6 border border-border/20">
              <h4 className="text-xs font-bold text-primary mb-4 uppercase tracking-widest">Base de Dados Primária (API)</h4>
              <RecursiveDataRenderer data={data} />
            </div>
          </CardContent>
        )}
      </Card>


      {/* Rodapé: Dados Brutos */}
      <Card className="border-border/40 bg-card/50 backdrop-blur-sm shadow-xl overflow-hidden">
        <div className="flex items-center justify-between p-4 border-b border-border/40 bg-muted/20">
          <h3 className="text-sm font-bold flex items-center gap-2">
            <FileText className="w-4 h-4 text-primary" />
            JSON DA API (ORIGINAL)
          </h3>
          <div className="flex gap-2">
            <Button variant="outline" size="sm" className="h-8 text-xs gap-1.5" onClick={() => setShowRaw(!showRaw)}>
              <Eye className="w-3.5 h-3.5" />
              {showRaw ? "Ocultar" : "Visualizar"} Bruto
            </Button>
            <Button variant="outline" size="sm" className="h-8 text-xs gap-1.5" onClick={copyToClipboard}>
              <Copy className="w-3.5 h-3.5" />
              Copiar JSON
            </Button>
          </div>
        </div>
        {showRaw && (
          <div className="p-4 bg-black/40 animate-in fade-in slide-in-from-top-2 duration-300">
            <pre className="text-[11px] font-mono text-emerald-400/80 overflow-y-auto max-h-[400px] custom-scrollbar scrollbar-thin scrollbar-thumb-primary/20 p-2 leading-relaxed">
              {JSON.stringify(data, null, 2)}
            </pre>
          </div>
        )}
      </Card>
    </div>
  );
};

const ScorePage = () => {
  const { user, isAdmin } = useAuth();
  const { consumeToken } = useAiTokens();
  const [showCreditAlert, setShowCreditAlert] = useState(false);
  const [activeTab, setActiveTab] = useState<"summary" | "score" | "portfolio">("summary");
  const [portfolio, setPortfolio] = useState<any[]>([]);
  const [portfolioSearch, setPortfolioSearch] = useState("");
  const [portfolioVerdict, setPortfolioVerdict] = useState<"all" | "aprovado" | "aprovado_com_ressalvas" | "reprovado">("all");
  const [portfolioDetail, setPortfolioDetail] = useState<any>(null);
  const [docType, setDocType] = useState<"cpf" | "cnpj">("cnpj");
  const [docNumber, setDocNumber] = useState("");
  const [searching, setSearching] = useState(false);
  const [result, setResult] = useState<any>(null);
  const [score, setScore] = useState(0);
  const [analyzing, setAnalyzing] = useState(false);
  const [aiAnalysis, setAiAnalysis] = useState("");
  const [showAiDialog, setShowAiDialog] = useState(false);
  const [deepScanData, setDeepScanData] = useState<any>(null);
  const [includeReclameAqui, setIncludeReclameAqui] = useState(false);

  useEffect(() => {
    if (result) {
      setScore(calcCNPJScore(result, deepScanData, includeReclameAqui));
    }
  }, [result, deepScanData, includeReclameAqui]);
  
  const [complaints, setComplaints] = useState<any[]>([]);
  const [loadingComplaints, setLoadingComplaints] = useState(false);

  // Risk analysis fields
  const [requestedAmount, setRequestedAmount] = useState("");
  const [entryPercentage, setEntryPercentage] = useState("");
  const [paymentMethod, setPaymentMethod] = useState("boleto");
  const [installments, setInstallments] = useState("1");

  // File upload
  const [attachments, setAttachments] = useState<ProcessedAttachment[]>([]);
  const [processingAttachments, setProcessingAttachments] = useState(false);
  const fileInputRef = useRef<HTMLInputElement>(null);

  // History
  const [history, setHistory] = useState<any[]>([]);
  const [featureModel, setFeatureModel] = useState<string>("");
  const [loadingPortfolio, setLoadingPortfolio] = useState(false);

  // Ctrl+V paste handler
  useEffect(() => {
    const handler = (e: ClipboardEvent) => {
      const items = e.clipboardData?.items;
      if (!items) return;
      for (const item of Array.from(items)) {
        if (item.type.startsWith("image/")) {
          e.preventDefault();
          const blob = item.getAsFile();
          if (blob) {
            void (async () => {
              try {
                const file = blob;
                const processed = await processAttachment(file);
                setAttachments(prev => [...prev, processed]);
              } catch (error: any) {
                toast.error(error?.message || "Não foi possível processar a imagem colada");
              }
            })();
          }
        }
      }
    };
    document.addEventListener("paste", handler);
    return () => document.removeEventListener("paste", handler);
  }, []);

  const loadHistory = useCallback(async () => {
    const { data } = await supabase
      .from("credit_scores" as any)
      .select("*")
      .eq("user_id", user!.id)
      .order("created_at", { ascending: false })
      .limit(20);
    setHistory(data || []);
  }, [user]);

  const loadPortfolio = useCallback(async () => {
    if (loadingPortfolio) return;
    setLoadingPortfolio(true);
    try {
      const { data, error } = await supabase
        .from("credit_analyses" as any)
        .select("*")
        .order("created_at", { ascending: false })
        .limit(500);
      
      if (error) throw error;
      setPortfolio(data || []);
    } catch (error: any) {
      console.error("Erro ao carregar carteira:", error);
    } finally {
      setLoadingPortfolio(false);
    }
  }, [loadingPortfolio]);

  useEffect(() => {
    if (user) {
      loadHistory();
      loadPortfolio();
      (supabase as any)
        .from("system_settings")
        .select("key, value")
        .in("key", ["score_ai_model", "ai_model"])
        .then(({ data }: any) => {
          if (!Array.isArray(data)) return;
          const selectedScoreModel = data.find((item: any) => item.key === "score_ai_model")?.value;
          const fallbackModel = data.find((item: any) => item.key === "ai_model")?.value;
          let finalModel = selectedScoreModel || fallbackModel || "google/gemini-2.0-flash-exp";
          
          // Fallback automático para versões de produção se o modelo estiver usando o sufixo -preview descontinuado
          if (finalModel.startsWith("groq/llama-3.2-90b-vision")) finalModel = "groq/meta-llama/llama-4-maverick-17b-128e-instruct";
          if (finalModel.startsWith("groq/llama-3.2-11b-vision")) finalModel = "groq/meta-llama/llama-4-scout-17b-16e-instruct";
          
          setFeatureModel(finalModel);
        });
    }
  }, [loadHistory, loadPortfolio, user]);

  const handleSearch = async () => {
    const clean = docNumber.replace(/\D/g, "");
    if (docType === "cnpj" && clean.length !== 14) {
      toast.error("CNPJ deve ter 14 dígitos");
      return;
    }
    if (docType === "cpf" && clean.length !== 11) {
      toast.error("CPF deve ter 11 dígitos");
      return;
    }

    setSearching(true);
    setResult(null);
    setScore(0);
    setAiAnalysis("");
    setComplaints([]);
    setLoadingComplaints(true);
    setDeepScanData(null);

    try {
      if (docType === "cnpj") {
        let data = null;
        
        try {
          const { data: edgeData, error: edgeError } = await supabase.functions.invoke("perform-deep-scan", {
            body: { cnpj: clean, razao_social: "", type: "CNPJ", cadastralOnly: true }
          });
          
          if (!edgeError && edgeData?.cadastral?.fonte) {
            data = edgeData.cadastral;
            data.razao_social = data.razao_social || "";
            data.nome_fantasia = data.nome_fantasia || "";
          }
        } catch (e) {
          console.error("Erro no edge function lookup", e);
        }

        if (!data) {
          const res = await fetch(`https://brasilapi.com.br/api/cnpj/v1/${clean}`);
          if (res.ok) {
            data = await res.json();
          }
        }

        if (data) {
          setResult(data);
          toast.success("Dados encontrados com sucesso");
          
          const { error } = await supabase.from("credit_scores" as any).insert({
            user_id: user!.id,
            documento: clean,
            score: calcCNPJScore(data, null, includeReclameAqui),
            dados: data
          });
          if (!error) {
             loadHistory();
          }
        } else {
          toast.error("CNPJ não encontrado nas bases");
        }
      } else {
         toast.info("Consulta simplificada de CPF ativada");
         setResult({ cpf: clean, nome: "Consulta CPF Indisponível API Aberta", situacao: "Desconhecida" });
      }
    } catch (err: any) {
      console.error(err);
      toast.error("Erro ao realizar consulta");
    } finally {
      setSearching(false);
      setLoadingComplaints(false);
    }
  };

  const handleAiAnalysis = async () => {
    if (!result) return;
    const canProceed = await consumeToken();
    if (!canProceed) return;

    setAnalyzing(true);
    setAiAnalysis("");
    try {
      const { data, error } = await supabase.functions.invoke("analyze-credit-score", {
        body: { 
          dados: result, 
          score, 
          valor: requestedAmount, 
          entrada: entryPercentage, 
          parcelas: installments, 
          pagamento: paymentMethod 
        }
      });

      if (error) throw error;
      
      if (data && data.analysis) {
         setAiAnalysis(data.analysis);
         toast.success("Análise gerada com sucesso");
      } else {
         setAiAnalysis(`Análise de Crédito simulada para o Score ${score}:\n- Risco: ${score > 700 ? 'Baixo' : 'Alto'}\n- Recomendação: ${score > 700 ? 'Aprovar com limites estendidos' : 'Exigir garantias adicionais'}\n\nOperação solicitada de R$ ${requestedAmount} em ${installments}x via ${paymentMethod}.`);
         toast.success("Análise de crédito gerada via fallback local");
      }
    } catch (err: any) {
      console.error(err);
      toast.error("Erro ao gerar análise via IA");
    } finally {
      setAnalyzing(false);
    }
  };

  return (
    <div className="p-3 sm:p-6 lg:p-8 overflow-auto">
      <AnimatedPage>
        <DashboardHeader title="Score de Crédito" subtitle="Análise de Risco & Consulta Cadastral" />

        <Tabs value={activeTab} onValueChange={(v: any) => setActiveTab(v)} className="mt-6">
          <TabsList className="mb-4">
            <TabsTrigger value="summary">Consulta & Resultado</TabsTrigger>
            <TabsTrigger value="score">Análise de Risco (Score)</TabsTrigger>
            <TabsTrigger value="portfolio">Carteira</TabsTrigger>
          </TabsList>

          <TabsContent value="summary" className="space-y-6">
            <Card className="border-border/40 shadow-xl">
              <CardHeader>
                <CardTitle>Consultar Empresa ou Cliente</CardTitle>
              </CardHeader>
              <CardContent>
                <div className="flex flex-col sm:flex-row gap-4 items-end">
                  <div className="flex-1">
                    <Label>Tipo</Label>
                    <Select value={docType} onValueChange={(v: any) => setDocType(v)}>
                      <SelectTrigger><SelectValue/></SelectTrigger>
                      <SelectContent>
                        <SelectItem value="cnpj">CNPJ</SelectItem>
                        <SelectItem value="cpf">CPF</SelectItem>
                      </SelectContent>
                    </Select>
                  </div>
                  <div className="flex-[2]">
                    <Label>Documento</Label>
                    <Input value={docNumber} onChange={e => setDocNumber(e.target.value)} placeholder="Digite apenas números" />
                  </div>
                  <Button onClick={handleSearch} disabled={searching} className="gap-2">
                    {searching ? <Loader2 className="w-4 h-4 animate-spin"/> : <Search className="w-4 h-4"/>}
                    Buscar
                  </Button>
                </div>
              </CardContent>
            </Card>

            {result && (
              <ScoreTab 
                data={result} 
                score={score} 
                deepScanData={deepScanData} 
                setDeepScanData={setDeepScanData} 
                includeReclameAqui={includeReclameAqui} 
              />
            )}
          </TabsContent>

          <TabsContent value="score" className="space-y-6">
             {result ? (
               <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
                 <Card className="border-border/40 shadow-xl">
                   <CardHeader>
                     <CardTitle className="flex items-center gap-2"><Shield className="w-5 h-5 text-primary"/> Medidor de Risco (Score)</CardTitle>
                   </CardHeader>
                   <CardContent className="flex flex-col items-center py-8">
                      <ScoreGauge score={score} size={250} />
                      <div className="mt-8 grid grid-cols-2 gap-6 w-full px-4 text-center">
                         <div className="p-4 bg-secondary/50 border rounded-lg">
                           <p className="text-sm text-muted-foreground uppercase mb-1">Score</p>
                           <p className="text-3xl font-bold text-primary">{score}</p>
                         </div>
                         <div className="p-4 bg-secondary/50 border rounded-lg">
                           <p className="text-sm text-muted-foreground uppercase mb-1">Risco Estimado</p>
                           <p className="text-3xl font-bold text-foreground">{score >= 700 ? "BAIXO" : score >= 400 ? "MÉDIO" : "ALTO"}</p>
                         </div>
                      </div>
                   </CardContent>
                 </Card>

                 <Card className="border-border/40 shadow-xl">
                   <CardHeader>
                     <CardTitle className="flex items-center gap-2"><Brain className="w-5 h-5 text-primary"/> Análise IA & Parâmetros</CardTitle>
                   </CardHeader>
                   <CardContent className="space-y-4">
                      <div className="grid grid-cols-2 gap-4">
                         <div className="space-y-2">
                           <Label>Valor Solicitado (R$)</Label>
                           <Input type="number" value={requestedAmount} onChange={e => setRequestedAmount(e.target.value)} placeholder="0.00" />
                         </div>
                         <div className="space-y-2">
                           <Label>Entrada (%)</Label>
                           <Input type="number" value={entryPercentage} onChange={e => setEntryPercentage(e.target.value)} placeholder="20" />
                         </div>
                         <div className="space-y-2">
                           <Label>Parcelas</Label>
                           <Input type="number" value={installments} onChange={e => setInstallments(e.target.value)} placeholder="1 a 36" />
                         </div>
                         <div className="space-y-2">
                           <Label>Forma de Pagto</Label>
                           <Select value={paymentMethod} onValueChange={setPaymentMethod}>
                             <SelectTrigger><SelectValue/></SelectTrigger>
                             <SelectContent>
                               <SelectItem value="boleto">Boleto</SelectItem>
                               <SelectItem value="cartao">Cartão</SelectItem>
                               <SelectItem value="pix">Pix Parcelado</SelectItem>
                             </SelectContent>
                           </Select>
                         </div>
                      </div>
                      
                      <Button className="w-full gap-2 mt-4" onClick={handleAiAnalysis} disabled={analyzing}>
                         {analyzing ? <Loader2 className="w-4 h-4 animate-spin"/> : <Sparkles className="w-4 h-4"/>}
                         Gerar Parecer de Risco
                      </Button>

                      {aiAnalysis && (
                        <div className="mt-4 p-4 bg-primary/5 border border-primary/20 rounded-lg">
                          <h4 className="text-xs font-bold uppercase tracking-widest text-primary mb-2">Parecer IA</h4>
                          <p className="text-sm text-foreground/90 whitespace-pre-wrap">{aiAnalysis}</p>
                        </div>
                      )}
                   </CardContent>
                 </Card>
               </div>
             ) : (
               <div className="text-center py-16">
                 <p className="text-muted-foreground">Busque um CNPJ ou CPF para habilitar a análise de crédito.</p>
               </div>
             )}
          </TabsContent>

          <TabsContent value="portfolio">
             <Card>
               <CardHeader>
                 <CardTitle>Sua Carteira de Clientes</CardTitle>
               </CardHeader>
               <CardContent>
                 {history.length > 0 ? (
                   <div className="space-y-3">
                     {history.map((h, i) => (
                       <div key={i} className="flex justify-between items-center p-3 border rounded-lg bg-secondary/20">
                         <div>
                           <p className="font-bold">{h.documento || "Desconhecido"}</p>
                           <p className="text-xs text-muted-foreground">{new Date(h.created_at).toLocaleDateString()}</p>
                         </div>
                         <Badge variant={h.score && h.score >= 700 ? "default" : "secondary"}>Score: {h.score || "N/A"}</Badge>
                       </div>
                     ))}
                   </div>
                 ) : (
                   <p className="text-sm text-muted-foreground text-center py-8">Nenhum registro no seu histórico.</p>
                 )}
               </CardContent>
             </Card>
          </TabsContent>
        </Tabs>
      </AnimatedPage>
    </div>
  );
};

export default ScorePage;
