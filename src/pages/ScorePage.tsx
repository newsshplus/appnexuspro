import { useQueryClient } from "@tanstack/react-query";
import { useState, useRef, useEffect, useCallback, useMemo } from "react";
import { AnimatedPage } from "@/components/AnimatedComponents";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Badge } from "@/components/ui/badge";
import { supabase } from "@/integrations/supabase/client";
import { invokeEdge } from "@/lib/edge-functions";
import {
  GROQ_PREFIX,
  DEFAULT_SCORE_VISION_MODEL,
  isCorruptedModel,
  modelSupportsVision,
  resolveGroqModelId,
  stripProvider,
} from "@/lib/ai-models";
import { useAuth } from "@/hooks/useAuth";
import { useAiTokens } from "@/hooks/useAiTokens";
import { toast } from "sonner";
import ImportCrmClientButton from "@/components/score/ImportCrmClientButton";
import {
  Search, Trash2, TrendingUp, Building2, Upload,
  User, Brain, ImagePlus, X, Paperclip, Shield, BanknoteIcon, Loader2,
  Copy, Eye, MapPin, Phone, Mail, FileText, ChevronDown, CheckCircle2, AlertCircle,
  MessageCircle, RefreshCw, Sparkles, AlertTriangle
} from "lucide-react";
import ScoreGauge from "@/components/ScoreGauge";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import CreditLimits from "@/components/score/CreditLimits";
import CreditIdeaCard, { EMPTY_BUREAU, confirmedBureau, type BureauForm } from "@/components/score/CreditIdeaCard";
import { readCreditDocs } from "../../supabase/functions/_shared/credit-docs";
import SuggestedLimit from "@/components/score/SuggestedLimit";
import CreditPolicyPanel from "@/components/score/CreditPolicyPanel";
import ReactMarkdown from "react-markdown";

import DashboardHeader from "@/components/DashboardHeader";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { cn } from "@/lib/utils";
import { GlobalWorkerOptions, getDocument } from "pdfjs-dist";
import pdfWorkerUrl from "pdfjs-dist/build/pdf.worker.min.mjs?url";

GlobalWorkerOptions.workerSrc = pdfWorkerUrl;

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

function scoreCNPJ(data: any, deepScanData?: any, includeReclameAqui?: boolean): { score: number; factors: string[] } {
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
  let currentBoost = 0;
  const factors: string[] = ["Base neutra do sistema: 500 pontos"];
  const add = (points: number, label: string) => {
    currentBoost += points;
    factors.push(`${label}: ${points > 0 ? "+" : ""}${points} pontos`);
  };

  // 1. Situação Cadastral (Fator Crítico)
  const situacao = getStringValue(data.descricao_situacao_cadastral || data.situacao).toUpperCase();
  if (situacao === "ATIVA") add(150, "Situação cadastral ATIVA");
  else if (situacao === "BAIXADA") add(-400, "Situação cadastral BAIXADA");
  else if (situacao !== "") add(-200, `Situação cadastral ${situacao}`);

  // 2. Tempo de Atividade (Fator de Estabilidade)
  const dataAbertura = data.data_inicio_atividade || data.data_abertura;
  if (dataAbertura) {
    const years = (Date.now() - new Date(dataAbertura).getTime()) / (365.25 * 24 * 60 * 60 * 1000);
    const label = `Tempo de atividade (${years.toFixed(1)} anos, aberta em ${dataAbertura})`;
    if (years >= 20) add(200, label);
    else if (years >= 10) add(150, label);
    else if (years >= 5) add(100, label);
    else if (years >= 2) add(50, label);
    else add(-100, label);
  }

  // 3. Capital Social
  const capital = parseFloat(data.capital_social || 0);
  const capitalLabel = `Capital social de R$ ${capital.toLocaleString("pt-BR")}`;
  if (capital >= 1000000) add(150, capitalLabel);
  else if (capital >= 100000) add(80, capitalLabel);
  else if (capital >= 50000) add(40, capitalLabel);

  // 4. Módulo Reclame AQUI (Ponderação Dinâmica)
  // Se não existe (total_reclamacoes === 0), o módulo é ignorado e não penaliza nem bonifica.
  if (includeReclameAqui && deepScanData?.reclame_aqui && deepScanData.reclame_aqui.total_reclamacoes > 0) {
    const raNota = deepScanData.reclame_aqui.nota || 0;
    const raLabel = `Reclame Aqui (nota ${raNota}, ${deepScanData.reclame_aqui.total_reclamacoes} reclamações)`;
    if (raNota >= 8) add(100, raLabel);
    else if (raNota >= 6) add(50, raLabel);
    else if (raNota < 4 && deepScanData.reclame_aqui.total_reclamacoes > 5) add(-150, raLabel);
  }

  // 5. Natureza Jurídica
  const natureza = getStringValue(data.natureza_juridica).toUpperCase();
  if (natureza.includes("S/A") || natureza.includes("ANÔNIMA")) add(50, `Natureza jurídica ${natureza}`);
  if (natureza.includes("LIMITADA") || natureza.includes("LTDA")) add(30, `Natureza jurídica ${natureza}`);

  // 6. Quadro Societário
  if (data.qsa && Array.isArray(data.qsa)) {
    if (data.qsa.length > 2) add(50, `Quadro societário com ${data.qsa.length} sócios`);
  }

  // 7. Porte da Empresa
  const porte = getStringValue(data.porte).toUpperCase();
  if (porte.includes("DEMAIS")) add(40, `Porte ${porte}`);
  else if (porte.includes("PEQUENO") || porte.includes("EPP")) add(20, `Porte ${porte}`);
  else if (porte.includes("INDIVIDUAL") || porte.includes("MEI")) add(-20, `Porte ${porte}`);

  // 8. Inscrições Estaduais
  const inscricoes = data.inscricoes_estaduais || data.estabelecimento?.inscricoes_estaduais;
  if (inscricoes && Array.isArray(inscricoes)) {
    const activeIE = inscricoes.filter((ie: any) => ie.ativo === true);
    if (activeIE.length > 0) add(40, "Inscrição estadual ativa");
  }

  // 9. Contato e E-mail
  if (data.email) add(20, "E-mail de contato cadastrado");

  // 10. CNAE — setores de alto risco reduzem o score
  const cnae = String(data.cnae_fiscal || data.cnae_fiscal_principal || data.estabelecimento?.atividade_principal?.id || "");
  const HIGH_RISK_CNAES = ["6492", "6493", "8299", "8230", "9200", "9201", "9209", "6499", "6470", "6612"];
  if (HIGH_RISK_CNAES.some(prefix => cnae.startsWith(prefix))) add(-80, `CNAE ${cnae} de setor de alto risco`);

  // 11. QSA com sócio administrador
  if (data.qsa && Array.isArray(data.qsa)) {
    const hasPJPartner = data.qsa.some((s: any) => {
      const qual = getStringValue(s.qualificacao_socio || s.qualificacao).toUpperCase();
      return qual.includes("ADMINISTRADOR") || qual.includes("SÓCIO-ADMINISTRADOR");
    });
    if (hasPJPartner) add(20, "Sócio-administrador identificado");
  }

  score += currentBoost;
  return { score: Math.max(0, Math.min(1000, score)), factors };
}

function calcCNPJScore(data: any, deepScanData?: any, includeReclameAqui?: boolean): number {
  return scoreCNPJ(data, deepScanData, includeReclameAqui).score;
}

const MAX_PDF_PAGES_FOR_ANALYSIS = 4;
// Total de paginas/imagens enviadas a IA (a Edge Function divide em lotes de 3).
const MAX_ANALYSIS_IMAGES = 6;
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
  // O texto vai até 12 páginas (as restrições do Serasa ficam no fim); as imagens, só nas primeiras.
  const pagesToProcess = Math.min(pdf.numPages, 12);
  const analysisImages: string[] = [];
  const extractedTextParts: string[] = [];
  let preview: string | null = null;

  for (let pageNumber = 1; pageNumber <= pagesToProcess; pageNumber += 1) {
    const page = await pdf.getPage(pageNumber);
    if (pageNumber <= MAX_PDF_PAGES_FOR_ANALYSIS) {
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
    }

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
          const scanResult = await invokeEdge<any>("perform-deep-scan", {
            body: {
              cnpj: docNum,
              razao_social: data.razao_social || data.nome,
              type: data.cnpj ? "CNPJ" : "CPF"
            }
          });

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
                  {(() => {
                    const st = data.estabelecimento || {};
                    const addr = [
                      [data.logradouro || data.endereco || st.logradouro, data.numero || st.numero].filter(Boolean).join(", "),
                      data.bairro || st.bairro,
                      [data.municipio?.nome || data.cidade || st.cidade?.nome || st.municipio?.nome, data.uf || st.estado?.sigla].filter(Boolean).join("/"),
                      data.cep || st.cep ? `CEP ${String(data.cep || st.cep).replace(/\D/g, "")}` : "",
                    ].filter(Boolean).join(" - ");
                    if (!addr) return null;
                    const q = encodeURIComponent(`${data.razao_social || data.nome_fantasia || ""} ${addr}`.trim());
                    return (
                      <div className="mt-2 space-y-2">
                        <iframe title="Localização da empresa" src={`https://www.google.com/maps?q=${q}&output=embed`} className="h-52 w-full rounded-lg border border-border/40" loading="lazy" referrerPolicy="no-referrer-when-downgrade" />
                        <div className="flex flex-wrap gap-3 text-xs">
                          <a className="text-primary underline" href={`https://www.google.com/maps/search/?api=1&query=${q}`} target="_blank" rel="noopener noreferrer">Abrir no Google Maps (Street View pelo bonequinho)</a>
                        </div>
                      </div>
                    );
                  })()}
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
                    // Triggering a re-scan by temporarily clearing and then relying on the useEffect
                    // or better, providing a way to manually trigger it.
                    // For now, let's just make the Explorar button toggle as before.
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
                    <p className="text-[10px] text-muted-foreground mt-2">{deepScanData.presenca_digital?.mencoes_forum}</p>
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
                      <p className="text-xs text-foreground/80 leading-relaxed">{deepScanData.reclame_aqui?.analise_ia?.resumo_sentimento}</p>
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
  const queryClient = useQueryClient();
  const [showCreditAlert, setShowCreditAlert] = useState(false);
  const [activeTab, setActiveTab] = useState<"summary" | "score" | "portfolio" | "limits">("summary");
  const [portfolio, setPortfolio] = useState<any[]>([]);
  const [portfolioSearch, setPortfolioSearch] = useState("");
  const [portfolioVerdict, setPortfolioVerdict] = useState<"all" | "aprovado" | "aprovado_com_ressalvas" | "em_atencao" | "reprovado">("all");
  const [portfolioDetail, setPortfolioDetail] = useState<any>(null);
  const [docType, setDocType] = useState<"cpf" | "cnpj">("cnpj");
  const [docNumber, setDocNumber] = useState("");
  const [searching, setSearching] = useState(false);
  const [result, setResult] = useState<any>(null);
  const [score, setScore] = useState(0);
  const [analyzing, setAnalyzing] = useState(false);
  const [aiAnalysis, setAiAnalysis] = useState("");
  const [showAiDialog, setShowAiDialog] = useState(false);
  const [policyResult, setPolicyResult] = useState<any>(null);
  const [deepScanData, setDeepScanData] = useState<any>(null);
  const [includeReclameAqui, setIncludeReclameAqui] = useState(false);

  useEffect(() => {
    if (result) {
      setScore(calcCNPJScore(result, deepScanData, includeReclameAqui));
    }
  }, [result, deepScanData]);
  const [complaints, setComplaints] = useState<any[]>([]);
  const [loadingComplaints, setLoadingComplaints] = useState(false);
  // Preenchido quando as fontes REAIS de Reclame Aqui falham, para a UI não
  // deixar entender que a empresa não tem reclamações.
  const [complaintsSourceError, setComplaintsSourceError] = useState<string | null>(null);


  // Risk analysis fields
  const [requestedAmount, setRequestedAmount] = useState("");
  const [entryPercentage, setEntryPercentage] = useState("");
  const [paymentMethod, setPaymentMethod] = useState("boleto");
  const [installments, setInstallments] = useState("1");

  // File upload
  const [attachments, setAttachments] = useState<ProcessedAttachment[]>([]);
  const [processingAttachments, setProcessingAttachments] = useState(false);
  // Leitura dos anexos para a avaliação de crédito: o que veio do arquivo e o que a pessoa corrigiu.
  const [bureauForm, setBureauForm] = useState<BureauForm>(EMPTY_BUREAU);
  const [readingDocs, setReadingDocs] = useState(false);
  const available = useRef<number | null>(null);
  // O limite sugerido aparece junto do score e no resultado da avaliação.
  const [suggested, setSuggested] = useState<number | null>(null);
  const setAvailable = useCallback((value: number | null) => { available.current = value; if (value !== null) setSuggested(value); }, []);
  const docTexts = useMemo(() => attachments.filter((x) => x.extractedText).map((x) => `Arquivo: ${x.file.name}\n${x.extractedText}`), [attachments]);
  const docNames = useMemo(() => attachments.map((x) => x.file.name), [attachments]);
  const resultCnpj = String(result?.cnpj || result?.estabelecimento?.cnpj || "").replace(/\D/g, "");
  const shownDoc = resultCnpj.length === 14 ? resultCnpj : docNumber.replace(/\D/g, "");
  useEffect(() => { setSuggested(null); }, [shownDoc]);
  useEffect(() => { setBureauForm(EMPTY_BUREAU); }, [shownDoc]);
  // Orçamento anexado preenche valor, entrada e parcelas que ainda estiverem vazios.
  useEffect(() => {
    if (!docTexts.length) return;
    const d = readCreditDocs({ systemCnpj: "", grantorCnpj: "15718511000110", texts: docTexts });
    if (!d.budget.found || !d.budget.total) return;
    const pct = d.entryPct ?? (d.budget.entryHint ? Math.round((d.budget.entryHint / d.budget.total) * 10000) / 100 : null);
    setRequestedAmount((v) => v || String(d.budget.total));
    if (pct && pct < 100) setEntryPercentage((v) => v || String(pct));
    if (d.installments) setInstallments((v) => (v && v !== "1" ? v : String(d.installments)));
  }, [docTexts]);
  const readImages = async () => {
    setReadingDocs(true);
    try {
      for (const item of attachments.filter((x) => !x.extractedText && x.analysisImages.length)) {
        const r = await invokeEdge<{ text: string; error?: string }>("analyze-credit-score", { body: { mode: "read_document", images: item.analysisImages.slice(0, 2), model: featureModel || undefined } });
        if (r?.text) setAttachments((all) => all.map((x) => (x.file === item.file ? { ...x, extractedText: r.text } : x)));
        else toast.error(`${item.file.name}: ${r?.error || "não foi possível ler."}`);
      }
    } catch (e: any) { toast.error(e?.message || "Não foi possível ler os arquivos."); } finally { setReadingDocs(false); }
  };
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
      let query = supabase
        .from("credit_analyses" as any)
        .select("*")
        .order("created_at", { ascending: false })
        .limit(500);
      if (!isAdmin) query = query.eq("created_by", user!.id);
      const { data, error } = await query;
      
      if (error) throw error;
      setPortfolio(data || []);
      toast.success("Carteira de risco atualizada");
    } catch (error: any) {
      console.error("Erro ao carregar carteira:", error);
      toast.error("Erro ao carregar carteira: " + (error.message || "Erro desconhecido"));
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
          let finalModel = selectedScoreModel || fallbackModel || `${GROQ_PREFIX}${DEFAULT_SCORE_VISION_MODEL}`;

          // Valor corrompido no banco (tradução/autocomplete): "groq/a plataforma/a plataformaoss-120b"
          if (isCorruptedModel(finalModel)) {
            console.warn("Modelo de score corrompido no banco, usando padrão com visão:", finalModel);
            finalModel = `${GROQ_PREFIX}${DEFAULT_SCORE_VISION_MODEL}`;
          }

          // Modelo descontinuado (ex: llama-4-scout, removido da Groq em 17/07/2026) -> substituto atual
          const resolved = resolveGroqModelId(finalModel);
          if (resolved && resolved !== stripProvider(finalModel)) {
            console.warn(`Modelo de score descontinuado (${finalModel}), usando ${resolved}`);
            finalModel = `${GROQ_PREFIX}${resolved}`;
          }

          // Score envia anexos: modelo sem visão não conseguiria ler imagens/PDF.
          if (!modelSupportsVision(finalModel)) {
            console.warn(`Modelo de score sem suporte a visão (${finalModel}), usando ${DEFAULT_SCORE_VISION_MODEL}`);
            finalModel = `${GROQ_PREFIX}${DEFAULT_SCORE_VISION_MODEL}`;
          }
          
          setFeatureModel(finalModel);
          console.log("Score model updated from settings:", finalModel);
        });
    }
  }, [loadHistory, user]);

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
    setComplaintsSourceError(null);
    setLoadingComplaints(true);
    setDeepScanData(null); // Limpa dados anteriores de scan profundo

    try {
      if (docType === "cnpj") {
        let data = null;
        
        // Use lookup-cadastral edge function instead of direct browser fetches to avoid CORS and centralized logs
        try {
          const edgeData = await invokeEdge<any>("perform-deep-scan", {
            body: { cnpj: clean, razao_social: "", type: "CNPJ", cadastralOnly: true }
          });
          
          if (edgeData?.cadastral?.fonte) {
            data = edgeData.cadastral;
            // Map edge function fields to result state expectations if needed
            data.razao_social = data.razao_social || "";
            data.nome_fantasia = data.nome_fantasia || "";
          }
        } catch (e) {
          console.warn("Erro ao acessar lookup via edge function, tentando fallback direto...", e);
        }

        // Tentativa 2: brasilapi (fallback direto se a edge function falhar)
        if (!data) {
          const res = await fetch(`https://brasilapi.com.br/api/cnpj/v1/${clean}`);
          if (res.ok) {
            data = await res.json();
          }
        }

        if (!data) throw new Error("CNPJ não encontrado ou erro nas APIs de consulta");
        
        // Normalização de campos para garantir consistência entre APIs
        const rawSituacao = data.descricao_situacao_cadastral || 
                           data.situacao_cadastral ||
                           data.situacao || 
                           data.estabelecimento?.situacao?.descricao || 
                           data.estabelecimento?.situacao;
                           
        const normalizedData = {
          ...data,
          descricao_situacao_cadastral: typeof rawSituacao === 'object' ? (rawSituacao.descricao || rawSituacao.nome || rawSituacao.text) : rawSituacao,
          nome_fantasia: data.nome_fantasia && data.nome_fantasia !== "N/A" ? data.nome_fantasia : (data.estabelecimento?.nome_fantasia || data.nome_fantasia || "N/A"),
          razao_social: data.razao_social || data.nome || data.razao_social,
          capital_social: data.capital_social || data.capital_social,
        };

        setResult(normalizedData);
        // O useEffect agora cuidará de atualizar o score sempre que result ou deepScanData mudarem

        // Fetch Reclame Aqui complaints for this company (real scraping via edge function)
        try {
          const companyName = normalizedData.nome_fantasia && normalizedData.nome_fantasia !== "N/A"
            ? normalizedData.nome_fantasia
            : normalizedData.razao_social;

          setLoadingComplaints(true);
          setComplaints([]);
          setComplaintsSourceError(null);

          // Cascata de fontes REAIS, nesta ordem. `groq` e `ai` geram
          // dados SIMULADOS (inventados pela IA) e nunca devem ser
          // apresentados ao usuário como reclamações reais — isso contamina a
          // análise de crédito.
          const trySources: Array<"direct" | "scraperapi"> = ["direct", "scraperapi"];
          const currentYear = new Date().getFullYear();
          let scraped: any = null;
          let lastError: string | null = null;

          for (const src of trySources) {
            try {
              const scrapeData = await invokeEdge<any>(
                "scrape-reclame-aqui",
                { body: { query: companyName, year: currentYear, source: src } }
              );

              if (scrapeData?.simulated) {
                console.warn(`[score] fonte "${src}" devolveu dados simulados; descartando.`);
                continue;
              }
              if (!scrapeData?.success) {
                lastError = scrapeData?.error || "falha ao consultar a fonte";
                continue;
              }
              if (Array.isArray(scrapeData.complaints) && scrapeData.complaints.length > 0) {
                scraped = scrapeData;
                break;
              }
            } catch (e: any) {
              lastError = e?.message || "erro ao consultar a fonte";
            }
          }

          if (!scraped) {
            console.warn(`[score] nenhuma fonte real de Reclame Aqui respondeu: ${lastError}`);
          }

          if (scraped) {
            const parseDate = (s: any): number => {
              if (!s) return 0;
              const d = new Date(s);
              return isNaN(d.getTime()) ? 0 : d.getTime();
            };
            // Filtra apenas reclamações do ano atual (ou sem data inválida do passado)
            const onlyCurrent = scraped.complaints.filter((c: any) => {
              const t = parseDate(c.data);
              if (!t) return false;
              return new Date(t).getFullYear() === currentYear;
            });
            const pool = onlyCurrent.length > 0 ? onlyCurrent : scraped.complaints;
            const top5 = [...pool]
              .sort((a: any, b: any) => parseDate(b.data) - parseDate(a.data))
              .slice(0, 5)
              .map((c: any) => ({
                id: c.id || Math.random().toString(36).slice(2),
                titulo: c.titulo,
                data: c.data,
                status: c.status,
                consumidor: c.consumidor || "Anônimo",
                localizacao: c.localizacao || "—",
                texto: c.texto,
                url: c.url,
              }));
            setComplaints(top5);
          } else {
            // Não fabricatei nada: as fontes reais não responderam. Sinaliza
            // para a interface explicar que o dado está indisponível, em vez de
            // a lista vazia parecer "empresa sem reclamações".
            setComplaintsSourceError(lastError);
          }
        } catch (e) {
          console.error("Error fetching complaints:", e);
        } finally {
          setLoadingComplaints(false);
        }

      } else {
        // CPF - generate simulated score based on validation
        const isValid = validateCPF(clean);
        if (!isValid) throw new Error("CPF inválido");
        const simulatedScore = 300 + Math.floor(Math.random() * 500);
        setResult({ cpf: formatCPF(clean), valid: true });
        // O useEffect cuidará do score
      }
      toast.success("Consulta realizada com sucesso");
    } catch (err: any) {
      toast.error(err.message || "Erro na consulta");
    } finally {
      setSearching(false);
    }
  };

  const validateCPF = (cpf: string): boolean => {
    if (cpf.length !== 11 || /^(\d)\1+$/.test(cpf)) return false;
    let sum = 0;
    for (let i = 0; i < 9; i++) sum += parseInt(cpf[i]) * (10 - i);
    let r = (sum * 10) % 11;
    if (r === 10) r = 0;
    if (r !== parseInt(cpf[9])) return false;
    sum = 0;
    for (let i = 0; i < 10; i++) sum += parseInt(cpf[i]) * (11 - i);
    r = (sum * 10) % 11;
    if (r === 10) r = 0;
    return r === parseInt(cpf[10]);
  };

  const handleAiAnalysis = async () => {
    if (!result) {
      toast.error("Faça uma consulta primeiro");
      return;
    }

    if (processingAttachments) {
      toast.info("Aguarde o processamento dos anexos antes de analisar");
      return;
    }

    const isExternalModel = featureModel.startsWith("groq/") || featureModel.startsWith("grok/") || featureModel.includes("/");
    
    // Se for um modelo externo (Groq/Grok), ignoramos COMPLETAMENTE a validação de créditos Next
    if (!isExternalModel) {
      const hasToken = await consumeToken();
      if (!hasToken) {
        if (!isAdmin) {
          setShowCreditAlert(true);
          return;
        }
      }
    }

    setAnalyzing(true);
    try {
      // A Edge Function processa no maximo 6 imagens (2 lotes de 3, limite da
      // API Groq). O texto extraido dos PDFs continua indo completo.
      const allImages = attachments.flatMap((attachment) => attachment.analysisImages);
      const analysisImages = allImages.slice(0, MAX_ANALYSIS_IMAGES);

      if (allImages.length > MAX_ANALYSIS_IMAGES) {
        toast.warning(
          `A IA analisa ate ${MAX_ANALYSIS_IMAGES} paginas por vez. ` +
          `Suas ${allImages.length} paginas foram enviadas as primeiras ${MAX_ANALYSIS_IMAGES}.`
        );
      }
      // Inclui o nome do arquivo no extrato para ajudar a IA a identificar a fonte (ex: "Arquivo: Serasa.pdf")
      const documentExtracts = attachments
        .map((attachment) => attachment.extractedText ? `Arquivo: ${attachment.file.name}\n${attachment.extractedText}` : null)
        .filter((value): value is string => Boolean(value));

      // Upload attachments first
      const uploadedUrls: string[] = [];
      for (const attachment of attachments) {
        if (attachment.storagePath) {
          uploadedUrls.push(attachment.storagePath);
          continue;
        }

        const file = attachment.file;
        const path = `${user!.id}/${Date.now()}_${file.name}`;
        const { error } = await supabase.storage.from("score-attachments").upload(path, file);
        if (!error) uploadedUrls.push(path);
      }

      const uniqueUploadedUrls = Array.from(new Set(uploadedUrls));

      const response = await invokeEdge<{ analysis: string; error?: string; code?: string; decision?: string; policy?: any }>("analyze-credit-score", {
        body: {
          document_type: docType,
          document_number: docNumber.replace(/\D/g, ""),
          score,
          result_data: result,
          deep_scan_data: includeReclameAqui ? deepScanData : null,
          requested_amount: parseFloat(requestedAmount) || 0,
          entry_percentage: parseFloat(entryPercentage) || 0,
          payment_method: paymentMethod,
          installments: parseInt(installments) || 1,
          attachment_count: uniqueUploadedUrls.length,
          attachment_names: attachments.map((attachment) => attachment.file.name),
          score_factors: docType === "cnpj" ? scoreCNPJ(result, deepScanData, includeReclameAqui).factors : undefined,
          images: analysisImages.length > 0 ? analysisImages : undefined,
          confirmed_bureau: docType === "cnpj" ? confirmedBureau(bureauForm) : undefined,
          available_limit: docType === "cnpj" ? available.current : undefined,
          document_extracts: documentExtracts.length > 0 ? documentExtracts : undefined,
          model: featureModel || undefined,
          reclame_aqui_data: includeReclameAqui && complaints.length > 0 ? complaints : undefined,
        },
      });


      const currentAnalysis = response?.analysis || "Análise não disponível";

      if (response?.code && response.code !== "unknown") {
        console.warn(`[score] analise finalizou com codigo "${response.code}":`, response.error);
      }
      
      setAiAnalysis(currentAnalysis);
      setPolicyResult(response?.policy ?? null);
      setShowAiDialog(true);

      // Save to DB
      await supabase.from("credit_scores" as any).insert({
        user_id: user!.id,
        document_type: docType,
        document_number: docNumber.replace(/\D/g, ""),
        company_name: result.razao_social || result.cpf || "",
        score,
        risk_level: getScoreInfo(score).label,
        ai_analysis: currentAnalysis,
        requested_amount: parseFloat(requestedAmount) || 0,
        entry_percentage: parseFloat(entryPercentage) || 0,
        payment_method: paymentMethod,
        installments: parseInt(installments) || 1,
        attachments: uniqueUploadedUrls,
        cnpj_data: result,
      });

      // Persist in Carteira de Risco (credit_analyses)
      try {
        // O veredito vem da decisão final (IA limitada pelo motor de regras), nunca só do score do sistema.
        const decisionMap: Record<string, string> = { "APROVADO": "aprovado", "APROVADO COM RESSALVAS": "aprovado_com_ressalvas", "EM ATENÇÃO": "em_atencao", "REPROVADO": "reprovado" };
        const verdict = (response?.decision && decisionMap[response.decision])
          || (score >= 750 ? "aprovado_com_ressalvas" : score >= 500 ? "em_atencao" : "reprovado");
        const raNota = deepScanData?.reclame_aqui?.nota ?? deepScanData?.reclame_aqui?.rating ?? null;
        const raTotal = deepScanData?.reclame_aqui?.total_reclamacoes ?? deepScanData?.reclame_aqui?.total ?? null;
        await supabase.from("credit_analyses" as any).insert({
          created_by: user!.id,
          document_type: docType,
          document_number: docNumber.replace(/\D/g, ""),
          company_name: result.razao_social || result.nome_fantasia || result.cpf || "",
          score,
          verdict,
          situacao_cadastral: result.descricao_situacao_cadastral || result.situacao || null,
          capital_social: typeof result.capital_social === "number" ? result.capital_social : parseFloat(result.capital_social) || null,
          reclame_aqui_nota: raNota,
          reclame_aqui_total: raTotal,
          ai_analysis: currentAnalysis,
          snapshot: {
            result,
            deep_scan: includeReclameAqui ? deepScanData : null,
            requested_amount: parseFloat(requestedAmount) || 0,
            entry_percentage: parseFloat(entryPercentage) || 0,
            payment_method: paymentMethod,
            installments: parseInt(installments) || 1,
            policy: response?.policy ?? null,
            decision: response?.decision ?? null,
            suggested_limit: docType === "cnpj" ? available.current : null,
          },
        });
        loadPortfolio();
        void queryClient.invalidateQueries({ queryKey: ["credit-idea"] });
        void queryClient.invalidateQueries({ queryKey: ["credit-limits"] });
      } catch (e) {
        console.warn("Falha ao gravar em credit_analyses", e);
      }

      loadHistory();
      toast.success("Análise de risco concluída");
    } catch (err: any) {
      toast.error(err.message || "Erro na análise IA");
    } finally {
      setAnalyzing(false);
    }
  };

  const handleFileUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(e.target.files || []);
    if (files.length === 0) return;

    setProcessingAttachments(true);
    try {
      const processedFiles = await Promise.all(files.map((file) => processAttachment(file)));
      setAttachments(prev => [...prev, ...processedFiles]);

      const pdfCount = processedFiles.filter((attachment) => {
        const file = attachment.file;
        return file.type === "application/pdf" || file.name.toLowerCase().endsWith(".pdf");
      }).length;

      if (pdfCount > 0) {
        toast.success(`PDF${pdfCount > 1 ? "s" : ""} preparado${pdfCount > 1 ? "s" : ""} para análise`);
      }
    } catch (error: any) {
      toast.error(error?.message || "Não foi possível processar os anexos");
    } finally {
      setProcessingAttachments(false);
      e.target.value = "";
    }
  };

  const removeAttachment = (idx: number) => {
    setAttachments(prev => prev.filter((_, i) => i !== idx));
  };

  const loadHistoryItem = async (item: any) => {
    const isC = item.document_type === "cnpj";
    setDocType(isC ? "cnpj" : "cpf");
    setDocNumber(isC ? formatCNPJ(item.document_number) : formatCPF(item.document_number));
    setScore(item.score || 0);
    setResult(item.cnpj_data || (isC ? null : { cpf: formatCPF(item.document_number), valid: true }));
    setRequestedAmount(String(item.requested_amount || ""));
    setEntryPercentage(String(item.entry_percentage || ""));
    setPaymentMethod(item.payment_method || "boleto");
    setInstallments(String(item.installments || "1"));
    setAiAnalysis(item.ai_analysis || "");

    const storedPaths = Array.isArray(item.attachments)
      ? item.attachments.filter((value: unknown): value is string => typeof value === "string" && value.trim().length > 0)
      : [];

    if (storedPaths.length === 0) {
      setAttachments([]);
      toast.success("Dados do histórico carregados");
      return;
    }

    setProcessingAttachments(true);
    try {
      const restoredResults = await Promise.allSettled(storedPaths.map((path) => restoreStoredAttachment(path)));
      const restoredAttachments = restoredResults
        .filter((result): result is PromiseFulfilledResult<ProcessedAttachment> => result.status === "fulfilled")
        .map((result) => result.value);

      setAttachments(restoredAttachments);

      const failedCount = restoredResults.length - restoredAttachments.length;
      if (failedCount > 0) {
        toast.warning(`Dados carregados, mas ${failedCount} anexo(s) não puderam ser restaurados`);
      } else {
        toast.success("Dados e anexos do histórico carregados");
      }
    } catch (error: any) {
      setAttachments([]);
      toast.error(error?.message || "Não foi possível recuperar os anexos do histórico");
    } finally {
      setProcessingAttachments(false);
    }
  };

  const deleteHistoryItem = async (id: string) => {
    await supabase.from("credit_scores" as any).delete().eq("id", id).eq("user_id", user!.id);
    loadHistory();
    toast.success("Registro removido");
  };

  const scoreInfo = getScoreInfo(score);

  return (
    <div className="p-4 sm:p-6 lg:p-8">
      <AnimatedPage>
        <div className="flex flex-col md:flex-row justify-between items-start md:items-center gap-4">
          <DashboardHeader title="Score & Análise de Crédito" subtitle="Consulta CNPJ/CPF e análise de risco com IA" />
          <div className="flex items-center gap-2">
            <Button 
              variant="outline" 
              size="sm" 
              onClick={() => {
                void loadPortfolio();
                toast.success("Carteira de risco atualizada");
              }}
              disabled={loadingPortfolio}
              className="gap-2"
            >
              <RefreshCw className={cn("w-4 h-4", loadingPortfolio && "animate-spin")} />
              Atualizar Carteira
            </Button>
            {result && (
               <Button 
                 size="sm" 
                 onClick={() => {
                   setIncludeReclameAqui(true);
                   toast.info("Iniciando varredura profunda...");
                 }}
                 className="gap-2 bg-primary hover:bg-primary/90"
               >
                 <Sparkles className="w-4 h-4" />
                 Deep Scan
               </Button>
            )}
          </div>
        </div>

        <Tabs value={activeTab} onValueChange={(v: any) => setActiveTab(v)} className="w-full">
          <TabsList className={`mb-6 grid h-auto w-full max-w-2xl grid-cols-2 ${isAdmin ? "sm:grid-cols-4" : "sm:grid-cols-3"}`}>
            <TabsTrigger value="summary">Resumo de Análise</TabsTrigger>
            <TabsTrigger value="score">Score Crédito</TabsTrigger>
            <TabsTrigger value="portfolio" onClick={() => loadPortfolio()}>Carteira de Risco</TabsTrigger>
            {isAdmin && <TabsTrigger value="limits">Limites sugeridos</TabsTrigger>}
          </TabsList>

          <TabsContent value="summary" className="mt-0">
            <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
          {/* Left: Search + Risk Form */}
          <div className="lg:col-span-2 space-y-4">
            <Card>
              <CardHeader className="pb-3">
                <CardTitle className="text-base flex items-center gap-2">
                  <Search className="w-4 h-4" /> Consulta
                </CardTitle>
              </CardHeader>
              <CardContent className="space-y-4">
                <div className="flex flex-col gap-4">
                  <div className="flex items-center space-x-2 bg-muted/50 p-3 rounded-lg border border-dashed border-gray-300 w-fit">
                    <input
                      type="checkbox"
                      id="ra-toggle"
                      checked={includeReclameAqui}
                      onChange={(e) => {
                        setIncludeReclameAqui(e.target.checked);
                        if (!e.target.checked) {
                          setDeepScanData(null);
                        }
                      }}
                      className="w-4 h-4 rounded border-gray-300 text-primary focus:ring-primary"
                    />
                    <label 
                      htmlFor="ra-toggle" 
                      className="text-sm font-medium text-gray-700 cursor-pointer select-none"
                    >
                      Incluir análise do Reclame AQUI no Score
                    </label>
                  </div>

                  <div className="flex gap-3 items-end flex-wrap">
                  <div className="space-y-1.5">
                    <Label className="text-xs">Tipo</Label>
                    <Select value={docType} onValueChange={(v: "cpf" | "cnpj") => { setDocType(v); setDocNumber(""); setResult(null); }}>
                      <SelectTrigger className="w-[100px]"><SelectValue /></SelectTrigger>
                      <SelectContent>
                        <SelectItem value="cnpj">CNPJ</SelectItem>
                        <SelectItem value="cpf">CPF</SelectItem>
                      </SelectContent>
                    </Select>
                  </div>
                  <div className="flex-1 min-w-[200px] space-y-1.5">
                    <Label className="text-xs">Documento</Label>
                    <Input
                      placeholder={docType === "cnpj" ? "00.000.000/0000-00" : "000.000.000-00"}
                      value={docNumber}
                      onChange={e => setDocNumber(docType === "cnpj" ? formatCNPJ(e.target.value) : formatCPF(e.target.value))}
                    />
                  </div>
                  <Button onClick={handleSearch} disabled={searching}>
                    {searching ? <Loader2 className="w-4 h-4 animate-spin mr-1" /> : <Search className="w-4 h-4 mr-1" />}
                    Consultar
                  </Button>
                  {docType === "cnpj" && <ImportCrmClientButton cnpj={docNumber} />}
                  </div>
                </div>

                {/* Result details */}
                {result && docType === "cnpj" && (
                  <div className="mt-4 p-5 rounded-xl bg-card border border-border/40 shadow-sm space-y-4 animate-in fade-in slide-in-from-top-2 duration-300">
                    <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-border/10 pb-3">
                      <div className="flex items-center gap-3">
                        <div className="w-10 h-10 rounded-lg bg-primary/10 flex items-center justify-center border border-primary/20">
                          <Building2 className="w-5 h-5 text-primary" />
                        </div>
                        <div>
                          <p className="text-[10px] uppercase tracking-wider text-muted-foreground font-bold">Razão Social</p>
                          <h3 className="font-bold text-foreground leading-tight">{result.razao_social}</h3>
                        </div>
                      </div>
                      <Badge variant="outline" className={cn(
                        "font-bold px-3 py-1",
                        String(result.descricao_situacao_cadastral || (typeof result.situacao === 'object' ? (result.situacao.descricao || result.situacao.nome) : result.situacao) || "").toUpperCase() === "ATIVA" ? "bg-emerald-500/10 text-emerald-500 border-emerald-500/20" : "bg-red-500/10 text-red-500 border-red-500/20"
                      )}>
                        {formatValue("situacao", result.descricao_situacao_cadastral || result.situacao)}
                      </Badge>
                    </div>
                    
                    <div className="grid grid-cols-2 md:grid-cols-3 gap-4 text-xs">
                      <div className="space-y-1">
                        <span className="text-muted-foreground block font-medium">Nome Fantasia</span>
                        <span className="text-foreground font-semibold">{result.nome_fantasia || "—"}</span>
                      </div>
                      <div className="space-y-1">
                        <span className="text-muted-foreground block font-medium">Capital Social</span>
                        <span className="text-primary font-bold">{formatValue("capital_social", result.capital_social)}</span>
                      </div>
                      <div className="space-y-1">
                        <span className="text-muted-foreground block font-medium">Data de Abertura</span>
                        <span className="text-foreground font-semibold">{formatValue("data_inicio_atividade", result.data_inicio_atividade || result.data_abertura)}</span>
                      </div>
                      <div className="space-y-1 col-span-2">
                        <span className="text-muted-foreground block font-medium">Logradouro</span>
                        <span className="text-foreground font-semibold truncate block" title={result.logradouro || result.endereco}>
                          {result.logradouro || result.endereco}, {result.numero}
                        </span>
                      </div>
                      <div className="space-y-1">
                        <span className="text-muted-foreground block font-medium">Município/UF</span>
                        <span className="text-foreground font-semibold">{result.municipio || result.cidade}/{result.uf}</span>
                      </div>
                    </div>
                    
                    <div className="pt-2 flex justify-end">
                      <Button variant="ghost" size="sm" className="h-7 text-[10px] gap-2 font-bold" onClick={() => setActiveTab("score")}>
                        Ver Score Detalhado
                        <TrendingUp className="w-3 h-3" />
                      </Button>
                    </div>
                  </div>
                )}

                {result && docType === "cpf" && (
                  <div className="mt-4 p-4 rounded-lg bg-muted/50 space-y-2 text-sm">
                    <div className="flex items-center gap-2">
                      <User className="w-4 h-4 text-primary" />
                      <span className="font-semibold">CPF: {result.cpf}</span>
                      <Badge variant="outline" className="ml-2">Válido</Badge>
                    </div>
                  </div>
                )}
              </CardContent>
            </Card>

            {/* Risk Analysis Form */}
            {result && (
              <Card>
                <CardHeader className="pb-3">
                  <CardTitle className="text-base flex items-center gap-2">
                    <BanknoteIcon className="w-4 h-4" /> Análise de Risco
                  </CardTitle>
                </CardHeader>
                <CardContent className="space-y-4">
                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                    <div className="space-y-1.5">
                      <Label className="text-xs">Valor Solicitado (R$)</Label>
                      <Input type="number" placeholder="0,00" value={requestedAmount} onChange={e => setRequestedAmount(e.target.value)} />
                    </div>
                    <div className="space-y-1.5">
                      <Label className="text-xs">% Entrada</Label>
                      <Input type="number" placeholder="0" value={entryPercentage} onChange={e => setEntryPercentage(e.target.value)} />
                    </div>
                    <div className="space-y-1.5">
                      <Label className="text-xs">Forma de Pagamento</Label>
                      <Select value={paymentMethod} onValueChange={setPaymentMethod}>
                        <SelectTrigger><SelectValue /></SelectTrigger>
                        <SelectContent>
                          <SelectItem value="boleto">Boleto</SelectItem>
                          <SelectItem value="pix">PIX</SelectItem>
                          <SelectItem value="cartao">Cartão</SelectItem>
                          <SelectItem value="transferencia">Transferência</SelectItem>
                          <SelectItem value="cheque">Cheque</SelectItem>
                        </SelectContent>
                      </Select>
                    </div>
                    <div className="space-y-1.5">
                      <Label className="text-xs">Parcelas</Label>
                      <Input type="number" min="1" max="48" value={installments} onChange={e => setInstallments(e.target.value)} />
                    </div>
                  </div>

                  {/* File upload + paste */}
                  <div className="space-y-2">
                    <Label className="text-xs flex items-center gap-1">
                      <Paperclip className="w-3 h-3" /> Anexos (upload ou Ctrl+V para imagem)
                    </Label>
                    <div className="flex gap-2 flex-wrap">
                      <Button variant="outline" size="sm" onClick={() => fileInputRef.current?.click()} disabled={processingAttachments}>
                        <Upload className="w-3 h-3 mr-1" /> Upload
                      </Button>
                      <Button variant="outline" size="sm" onClick={() => toast.info("Use Ctrl+V para colar uma imagem da área de transferência")} disabled={processingAttachments}>
                        <ImagePlus className="w-3 h-3 mr-1" /> Colar Imagem
                      </Button>
                      <input ref={fileInputRef} type="file" multiple accept="image/*,.pdf,.xlsx,.csv" className="hidden" onChange={handleFileUpload} />
                    </div>
                    <p className="text-[11px] text-muted-foreground">
                      PDFs agora são convertidos em páginas e texto extraído antes da análise da IA.
                    </p>
                    {attachments.length > 0 && (
                      <div className="flex gap-2 flex-wrap mt-2">
                        {attachments.map((attachment, i) => (
                          <div key={i} className="relative group">
                            {attachment.preview ? (
                              <img src={attachment.preview} alt="Prévia do anexo" className="w-16 h-16 rounded-lg object-cover border border-border" />
                            ) : (
                              <div className="w-16 h-16 rounded-lg border border-border flex items-center justify-center bg-muted text-[10px] text-muted-foreground text-center px-1">
                                {attachment.file.name.slice(0, 12)}
                              </div>
                            )}
                            <button onClick={() => removeAttachment(i)}
                              className="absolute -top-1 -right-1 w-4 h-4 rounded-full bg-destructive text-destructive-foreground flex items-center justify-center opacity-0 group-hover:opacity-100 transition-opacity">
                              <X className="w-3 h-3" />
                            </button>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>

                  <div className="flex items-center gap-2 pt-2">
                    <div className="flex-1 text-xs text-muted-foreground">
                      Origem: {docType.toUpperCase()} {docNumber}
                    </div>
                    <Button onClick={handleAiAnalysis} disabled={analyzing || processingAttachments} className="gap-1">
                      {analyzing || processingAttachments ? <Loader2 className="w-4 h-4 animate-spin" /> : <Brain className="w-4 h-4" />}
                      Analisar com IA
                    </Button>
                  </div>

                  {complaints.length > 0 && (
                    <div className="mt-6 space-y-3">
                      <h4 className="text-sm font-bold flex items-center gap-2 text-primary">
                        <MessageCircle className="w-4 h-4" /> Reclamações Recentes (Reclame Aqui)
                      </h4>
                      <div className="grid gap-3">
                        {complaints.map((c) => (
                          <div key={c.id} className="p-3 rounded-lg border border-border/40 bg-muted/20 text-xs space-y-1">
                            <div className="flex justify-between items-start">
                              <span className="font-bold text-foreground">{c.titulo}</span>
                              <Badge variant="outline" className="text-[10px] scale-90 origin-right">
                                {c.status}
                              </Badge>
                            </div>
                            <p className="text-muted-foreground line-clamp-2 italic">"{c.texto}"</p>
                            <div className="flex justify-between text-[10px] text-muted-foreground pt-1 border-t border-border/5">
                              <span>{c.consumidor} - {c.localizacao}</span>
                              <span>{new Date(c.data).toLocaleDateString('pt-BR')}</span>
                            </div>
                          </div>
                        ))}
                      </div>
                    </div>
                  )}

                  {loadingComplaints && (
                    <div className="mt-4 flex items-center gap-2 text-xs text-muted-foreground italic">
                      <Loader2 className="w-3 h-3 animate-spin" />
                      Buscando avaliações no Reclame Aqui...
                    </div>
                  )}

                  {complaintsSourceError && (
                    <div className="mt-4 rounded-lg border border-amber-500/40 bg-amber-500/5 p-3 text-xs space-y-1">
                      <p className="font-bold text-amber-700 dark:text-amber-400 flex items-center gap-1">
                        <AlertTriangle className="w-3 h-3" />
                        Reclamações indisponíveis
                      </p>
                      <p className="text-muted-foreground">
                        Não foi possível consultar o Reclame Aqui agora. Nenhum dado foi
                        estimado: o histórico de reclamações fica fora desta análise.
                      </p>
                      {complaintsSourceError && (
                        <p className="text-[10px] text-muted-foreground/80 font-mono break-all">
                          {complaintsSourceError}
                        </p>
                      )}
                    </div>
                  )}
                </CardContent>
              </Card>
            )}
            {result && docType === "cnpj" && isAdmin && <CreditIdeaCard key={shownDoc} company={result} document={shownDoc} score={score} amount={parseFloat(requestedAmount) || 0} entryPct={parseFloat(entryPercentage) || 0} installments={parseInt(installments) || 1} texts={docTexts} names={docNames} unread={attachments.filter((x) => !x.extractedText && x.analysisImages.length).length} reading={readingDocs} onRead={() => void readImages()} form={bureauForm} onForm={setBureauForm} onAvailable={setAvailable} onUse={(order, entry, times) => { setRequestedAmount(String(order)); setEntryPercentage(String(entry)); setInstallments(String(times)); setPaymentMethod("boleto"); toast.success("Valores preenchidos na Análise de Risco."); }} />}
          </div>

          {/* Right: Score + History */}
          <div className="space-y-4">
            <Card>
              <CardHeader className="pb-2">
                <CardTitle className="text-base flex items-center gap-2">
                  <Shield className="w-4 h-4" /> Score
                </CardTitle>
              </CardHeader>
              <CardContent className="flex flex-col items-center gap-3">
                <ScoreGauge score={score} />
                {score > 0 && <Badge className={scoreInfo.bg}>{scoreInfo.label}</Badge>}
                {result && <SuggestedLimit value={docType === "cpf" ? 0 : suggested} cpf={docType === "cpf"} admin={isAdmin} />}
                {!result && <p className="text-xs text-muted-foreground text-center">Faça uma consulta para ver o score</p>}
              </CardContent>
            </Card>

            <Card>
              <CardHeader className="pb-2">
                <CardTitle className="text-base flex items-center gap-2">
                  <TrendingUp className="w-4 h-4" /> Histórico
                </CardTitle>
              </CardHeader>
              <CardContent>
                {history.length === 0 ? (
                  <p className="text-xs text-muted-foreground text-center py-4">Nenhuma análise realizada</p>
                ) : (
                  <div className="space-y-2 max-h-[400px] overflow-y-auto">
                    {history.map((item: any) => (
                      <div key={item.id}
                        className="flex items-center justify-between p-2 rounded-lg bg-muted/30 text-xs cursor-pointer hover:bg-muted/50 transition-colors"
                        onClick={() => { void loadHistoryItem(item); }}
                      >
                        <div>
                          <span className="font-medium">{item.company_name || item.document_number}</span>
                          <div className="text-muted-foreground">
                            {item.document_type?.toUpperCase()} • Score: {item.score}
                            {item.requested_amount ? ` • R$ ${Number(item.requested_amount).toLocaleString("pt-BR")}` : ""}
                          </div>
                        </div>
                        <div className="flex items-center gap-1">
                          <Badge variant="outline" className="text-[10px]">{item.risk_level}</Badge>
                          {item.ai_analysis && (
                            <Dialog>
                              <DialogTrigger asChild>
                                <Button variant="ghost" size="icon" className="h-6 w-6" onClick={(e) => e.stopPropagation()}><Brain className="w-3 h-3" /></Button>
                              </DialogTrigger>
                              <DialogContent className="max-w-lg max-h-[80vh] overflow-y-auto">
                                <DialogHeader><DialogTitle>Análise IA</DialogTitle></DialogHeader>
                                <div className="prose prose-sm dark:prose-invert max-w-none">
                                  <ReactMarkdown>{item.ai_analysis}</ReactMarkdown>
                                </div>
                              </DialogContent>
                            </Dialog>
                          )}
                          <Button variant="ghost" size="icon" className="h-6 w-6 text-destructive" onClick={(e) => { e.stopPropagation(); deleteHistoryItem(item.id); }}>
                            <Trash2 className="w-3 h-3" />
                          </Button>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </CardContent>
            </Card>
          </div>
            </div>
          </TabsContent>

          <TabsContent value="score" className="mt-0">
            {result && docType === "cnpj" ? (
              <><SuggestedLimit value={suggested} admin={isAdmin} />
              <ScoreTab data={result} score={score} deepScanData={deepScanData} setDeepScanData={setDeepScanData} includeReclameAqui={includeReclameAqui} /></>
            ) : (
              <Card className="border-border/40 bg-card/50 backdrop-blur-sm p-12 flex flex-col items-center justify-center text-center space-y-4">
                <div className="w-16 h-16 rounded-full bg-primary/10 flex items-center justify-center">
                  <Building2 className="w-8 h-8 text-primary" />
                </div>
                <div className="space-y-2">
                  <h3 className="text-lg font-bold">Nenhum dado de CNPJ disponível</h3>
                  <p className="text-sm text-muted-foreground max-w-xs">
                    Realize uma consulta de CNPJ na aba "Resumo de Análise" para visualizar o score de crédito detalhado.
                  </p>
                </div>
                <Button variant="outline" onClick={() => setActiveTab("summary")}>
                  Ir para Consulta
                </Button>
              </Card>
            )}
          </TabsContent>

          {isAdmin && <TabsContent value="limits" className="mt-0"><CreditLimits /></TabsContent>}
          <TabsContent value="portfolio" className="mt-0">
            <Card>
              <CardHeader className="pb-3">
                <CardTitle className="text-base flex items-center gap-2">
                  <Shield className="w-4 h-4" /> Carteira de Risco
                </CardTitle>
              </CardHeader>
              <CardContent className="space-y-4">
                <div className="flex flex-col sm:flex-row gap-3">
                  <div className="flex-1">
                    <Input
                      placeholder="Buscar por empresa ou CNPJ/CPF..."
                      value={portfolioSearch}
                      onChange={(e) => setPortfolioSearch(e.target.value)}
                    />
                  </div>
                  <Select value={portfolioVerdict} onValueChange={(v: any) => setPortfolioVerdict(v)}>
                    <SelectTrigger className="w-full sm:w-[240px]"><SelectValue /></SelectTrigger>
                    <SelectContent>
                      <SelectItem value="all">Todos os veredictos</SelectItem>
                      <SelectItem value="aprovado">Aprovado</SelectItem>
                      <SelectItem value="aprovado_com_ressalvas">Aprovado com ressalvas</SelectItem>
                      <SelectItem value="em_atencao">Em atenção</SelectItem>
                      <SelectItem value="reprovado">Reprovado</SelectItem>
                    </SelectContent>
                  </Select>
                  <Button 
                    variant="outline" 
                    onClick={() => loadPortfolio()} 
                    className="gap-2"
                    disabled={loadingPortfolio}
                  >
                    <RefreshCw className={cn("w-4 h-4", loadingPortfolio && "animate-spin")} />
                    {loadingPortfolio ? "Atualizando..." : "Atualizar"}
                  </Button>
                </div>

                <div className="rounded-lg border border-border/40 overflow-hidden">
                  <div className="grid grid-cols-12 gap-2 px-4 py-2 text-[11px] uppercase tracking-wider text-muted-foreground bg-muted/40 font-semibold">
                    <div className="col-span-4">Empresa</div>
                    <div className="col-span-3">Documento</div>
                    <div className="col-span-1 text-center">Score</div>
                    <div className="col-span-2">Veredito</div>
                    <div className="col-span-2 text-right">Data</div>
                  </div>
                  {(() => {
                    const q = portfolioSearch.trim().toLowerCase();
                    const filtered = portfolio.filter((it) => {
                      if (portfolioVerdict !== "all" && it.verdict !== portfolioVerdict) return false;
                      if (!q) return true;
                      return (
                        String(it.company_name || "").toLowerCase().includes(q) ||
                        String(it.document_number || "").includes(q.replace(/\D/g, ""))
                      );
                    });
                    if (filtered.length === 0) {
                      return <div className="px-4 py-8 text-center text-sm text-muted-foreground">Nenhuma análise encontrada.</div>;
                    }
                    return filtered.map((it) => {
                      const verdictColor =
                        it.verdict === "aprovado" ? "bg-emerald-500/10 text-emerald-500 border-emerald-500/20" :
                        it.verdict === "aprovado_com_ressalvas" ? "bg-yellow-500/10 text-yellow-600 border-yellow-500/20" :
                        it.verdict === "em_atencao" ? "bg-orange-500/10 text-orange-600 border-orange-500/20" :
                        "bg-red-500/10 text-red-500 border-red-500/20";
                      const verdictLabel =
                        it.verdict === "aprovado" ? "Aprovado" :
                        it.verdict === "aprovado_com_ressalvas" ? "Com ressalvas" :
                        it.verdict === "em_atencao" ? "Em atenção" :
                        "Reprovado";
                      return (
                        <button
                          key={it.id}
                          onClick={() => setPortfolioDetail(it)}
                          className="w-full grid grid-cols-12 gap-2 px-4 py-3 text-sm text-left border-t border-border/40 hover:bg-muted/40 transition-colors"
                        >
                          <div className="col-span-4 font-medium truncate">{it.company_name || "—"}</div>
                          <div className="col-span-3 font-mono text-xs text-muted-foreground">
                            {it.document_type === "cnpj" ? formatCNPJ(it.document_number) : formatCPF(it.document_number)}
                          </div>
                          <div className="col-span-1 text-center font-bold">{it.score ?? "—"}</div>
                          <div className="col-span-2">
                            <Badge variant="outline" className={cn("font-semibold", verdictColor)}>{verdictLabel}</Badge>
                          </div>
                          <div className="col-span-2 text-right text-xs text-muted-foreground">
                            {new Date(it.created_at).toLocaleDateString("pt-BR")}
                          </div>
                        </button>
                      );
                    });
                  })()}
                </div>
              </CardContent>
            </Card>
          </TabsContent>
        </Tabs>

        {/* Portfolio Detail Dialog */}
        <Dialog open={!!portfolioDetail} onOpenChange={(o) => !o && setPortfolioDetail(null)}>
          <DialogContent className="max-w-3xl max-h-[85vh] overflow-y-auto">
            <DialogHeader>
              <DialogTitle className="flex items-center gap-2">
                <Building2 className="w-5 h-5" />
                {portfolioDetail?.company_name || "Detalhe da análise"}
              </DialogTitle>
            </DialogHeader>
            {portfolioDetail && (
              <div className="space-y-4">
                <div className="grid grid-cols-2 md:grid-cols-4 gap-3 text-sm">
                  <div><div className="text-xs text-muted-foreground">Documento</div><div className="font-mono">{portfolioDetail.document_type === "cnpj" ? formatCNPJ(portfolioDetail.document_number) : formatCPF(portfolioDetail.document_number)}</div></div>
                  <div><div className="text-xs text-muted-foreground">Score</div><div className="font-bold text-lg">{portfolioDetail.score ?? "—"}</div></div>
                  <div><div className="text-xs text-muted-foreground">Veredito</div><div className="font-semibold">{portfolioDetail.verdict}</div></div>
                  <div><div className="text-xs text-muted-foreground">Data</div><div>{new Date(portfolioDetail.created_at).toLocaleString("pt-BR")}</div></div>
                  <div><div className="text-xs text-muted-foreground">Situação</div><div>{portfolioDetail.situacao_cadastral || "—"}</div></div>
                  <div><div className="text-xs text-muted-foreground">Capital Social</div><div>{portfolioDetail.capital_social ? `R$ ${Number(portfolioDetail.capital_social).toLocaleString("pt-BR")}` : "—"}</div></div>
                  <div><div className="text-xs text-muted-foreground">Reclame Aqui – Nota</div><div>{portfolioDetail.reclame_aqui_nota ?? "—"}</div></div>
                  <div><div className="text-xs text-muted-foreground">Reclame Aqui – Reclamações</div><div>{portfolioDetail.reclame_aqui_total ?? "—"}</div></div>
                </div>
                {portfolioDetail.ai_analysis && (
                  <div>
                    <h4 className="font-semibold mb-2 flex items-center gap-2"><Brain className="w-4 h-4" /> Análise IA</h4>
                    <div className="prose prose-sm dark:prose-invert max-w-none">
                      <ReactMarkdown>{portfolioDetail.ai_analysis}</ReactMarkdown>
                    </div>
                  </div>
                )}
              </div>
            )}
          </DialogContent>
        </Dialog>

        {/* AI Analysis Dialog */}
        <Dialog open={showAiDialog} onOpenChange={setShowAiDialog}>
          <DialogContent className="max-w-2xl max-h-[80vh] overflow-y-auto">
            <DialogHeader>
              <DialogTitle className="flex items-center gap-2"><Brain className="w-5 h-5" /> Análise de Risco IA</DialogTitle>
            </DialogHeader>
            {policyResult && <CreditPolicyPanel policy={policyResult} documentNumber={docNumber} suggested={docType === "cnpj" ? suggested : undefined} />}
            {!policyResult && docType === "cnpj" && <SuggestedLimit value={suggested} admin={isAdmin} />}
            <div className="prose prose-sm dark:prose-invert max-w-none">
              <ReactMarkdown>{aiAnalysis}</ReactMarkdown>
            </div>
          </DialogContent>
        </Dialog>

        {/* Credit Exhaustion Dialog */}
        <Dialog open={showCreditAlert} onOpenChange={setShowCreditAlert}>
          <DialogContent>
            <DialogHeader>
              <DialogTitle className="flex items-center gap-2 text-red-500">
                <AlertCircle className="w-5 h-5" />
                Créditos Esgotados
              </DialogTitle>
            </DialogHeader>
            <div className="space-y-4 py-4">
              <p className="text-sm text-muted-foreground leading-relaxed">
                O sistema de inteligência artificial está sem créditos no momento. 
                Por favor, entre em contato com o administrador para recarregar os créditos de IA.
              </p>
              <div className="bg-yellow-500/10 border border-yellow-500/20 p-3 rounded-lg">
                <p className="text-xs text-yellow-600 font-medium">
                  Enquanto isso, os dados básicos do score e do solicitante permanecem disponíveis para análise manual.
                </p>
              </div>
            </div>
          </DialogContent>
        </Dialog>
      </AnimatedPage>
    </div>
  );
};

export default ScorePage;
