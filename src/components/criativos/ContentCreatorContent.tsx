import { useState, useEffect, useCallback } from "react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Badge } from "@/components/ui/badge";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Checkbox } from "@/components/ui/checkbox";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription, DialogFooter } from "@/components/ui/dialog";
import { supabase } from "@/integrations/supabase/client";
import { toast } from "sonner";
import {
  Copy, Sparkles, Loader2, TrendingUp, Flame, Zap, Target,
  Heart, DollarSign, Users, Lightbulb, ShoppingBag, PenTool,
  Brain, Key, RefreshCw, Layers, Wand2, Video, Palette,
  Camera, Music, Clock, MapPin, Type, Eye, ImagePlus, Download, AlertTriangle, Settings2
} from "lucide-react";

const SOCIAL_PLATFORMS = [
  { id: "instagram", label: "Instagram", formats: ["Reels", "Stories", "Feed", "Carrossel"] },
  { id: "facebook", label: "Facebook", formats: ["Reels", "Stories", "Feed"] },
  { id: "tiktok", label: "TikTok", formats: ["Vídeo curto", "Carrossel", "Stories"] },
];

const PLATFORMS = [
  ...SOCIAL_PLATFORMS,
  { id: "linkedin", label: "LinkedIn", formats: ["Post", "Artigo", "Carrossel"] },
];

const TONES = ["Profissional", "Casual", "Inspiracional", "Urgente", "Humorístico", "Educativo"];

const LANGUAGES = [
  { id: "pt-BR", label: "Português (BR)", instruction: "Escreva EXCLUSIVAMENTE em Português do Brasil. Use expressões brasileiras." },
  { id: "pt-PT", label: "Português (PT)", instruction: "Escreva EXCLUSIVAMENTE em Português de Portugal. Use expressões portuguesas." },
  { id: "en", label: "English", instruction: "Write EXCLUSIVELY in English. Use natural, engaging American English." },
  { id: "es", label: "Español", instruction: "Escribe EXCLUSIVAMENTE en Español. Usa un español neutro y natural." },
  { id: "fr", label: "Français", instruction: "Écris EXCLUSIVEMENT en Français." },
  { id: "it", label: "Italiano", instruction: "Scrivi ESCLUSIVAMENTE in Italiano." },
  { id: "de", label: "Deutsch", instruction: "Schreibe AUSSCHLIESSLICH auf Deutsch." },
];

const VIRAL_CATEGORIES = [
  { icon: Flame, label: "Tendências Virais", color: "text-red-500", suggestions: [
    "O erro que 90% dos empreendedores cometem", "O que ninguém te conta sobre [nicho]",
    "Pare de fazer isso agora! (e faça isso)", "Isso mudou minha vida em 30 dias",
  ]},
  { icon: DollarSign, label: "Vendas & Conversão", color: "text-green-500", suggestions: [
    "Como vendi R$10k em 7 dias", "O funil que triplicou minhas vendas",
    "Script de vendas que converte 3x mais", "Por que seus clientes não compram de você",
  ]},
  { icon: Users, label: "Engajamento", color: "text-blue-500", suggestions: [
    'Se concorda, comenta "EU"', "Salva esse post pra não esquecer",
    "Marca aquele amigo que precisa ver", "Qual desses é o seu?",
  ]},
  { icon: Lightbulb, label: "Educativo", color: "text-yellow-500", suggestions: [
    "5 ferramentas grátis que valem ouro", "Checklist completo para [objetivo]",
    "Tutorial passo a passo", "Os 3 pilares que todo profissional precisa",
  ]},
  { icon: Heart, label: "Storytelling", color: "text-pink-500", suggestions: [
    "Eu quase desisti, mas então...", "De R$0 a R$100k: minha jornada",
    "A lição mais difícil que aprendi", "Antes vs Depois: a transformação",
  ]},
  { icon: ShoppingBag, label: "Lançamentos", color: "text-purple-500", suggestions: [
    "Últimas vagas! Oferta encerra em 24h", "Novidade que você esperava",
    "Só para quem está nessa lista", "Desconto exclusivo agora",
  ]},
];

interface ExpandedContent {
  copy: string;
  hook: string;
  cta: string;
  hashtags: string;
  keywords?: string[];
  mental_triggers?: string[];
  content_angle?: string;
  viral_score?: number;
  variations?: { angle: string; hook: string }[];
}

interface ScriptSection {
  timestamp: string;
  text: string;
  tone: string;
  action: string;
  camera: string;
}

interface CoverModel {
  video_number: number;
  cover_text: string;
  visual_style: string;
  colors: string;
}

interface VideoScript {
  video_number: number;
  title: string;
  duration: string;
  setting: string;
  sections: ScriptSection[];
}

interface VisualSuggestions {
  color_palette: string[];
  typography: string;
  graphics: string[];
  music_mood: string;
  lighting: string;
  transitions: string[];
}

interface ContentPlanItem {
  format: string;
  series_title: string;
  covers: CoverModel[];
  scripts: VideoScript[];
  visual_suggestions: VisualSuggestions;
}

interface SocialConsultantResult {
  platform_tips: string;
  content_plan: ContentPlanItem[];
  growth_tips: string[];
  posting_schedule: string;
  engagement_hooks: string[];
}

function ResultBlock({ label, text, onCopy }: { label: string; text: string; onCopy: (t: string) => void }) {
  return (
    <div className="rounded-lg border border-border p-3">
      <div className="flex items-center justify-between mb-1">
        <span className="text-xs font-semibold text-muted-foreground">{label}</span>
        <Button variant="ghost" size="sm" onClick={() => onCopy(text)}>
          <Copy className="h-3 w-3 mr-1" /> Copiar
        </Button>
      </div>
      <p className="text-sm whitespace-pre-wrap">{text}</p>
    </div>
  );
}

type ModelOption = {
  value: string;
  label: string;
  provider: string;
  isFree: boolean;
};

const TEXT_AI_MODELS: ModelOption[] = [
  { value: "groq/llama-3.3-70b-versatile", label: "Llama 3.3 70B Versatile ⚡", provider: "Groq (Gratuito)", isFree: true },
  { value: "groq/llama-4-scout-17b-16e", label: "Llama 4 Scout 17B ⚡", provider: "Groq (Gratuito)", isFree: true },
  { value: "groq/qwen-qwen3-32b", label: "Qwen 3 32B ⚡", provider: "Groq (Gratuito)", isFree: true },
  { value: "groq/llama-3.1-8b-instant", label: "Llama 3.1 8B Instant ⚡", provider: "Groq (Gratuito)", isFree: true },
  { value: "groq/gemma2-9b-it", label: "Gemma 2 9B IT ⚡", provider: "Groq (Gratuito)", isFree: true },
  { value: "google/gemini-3-flash-preview", label: "Gemini 3 Flash (Rápido)", provider: "Lovable AI", isFree: false },
  { value: "google/gemini-2.5-flash", label: "Gemini 2.5 Flash", provider: "Lovable AI", isFree: false },
  { value: "google/gemini-2.5-flash-lite", label: "Gemini 2.5 Flash Lite", provider: "Lovable AI", isFree: false },
  { value: "google/gemini-2.5-pro", label: "Gemini 2.5 Pro (Melhor)", provider: "Lovable AI", isFree: false },
  { value: "google/gemini-3.1-pro-preview", label: "Gemini 3.1 Pro Preview", provider: "Lovable AI", isFree: false },
  { value: "openai/gpt-5-nano", label: "GPT-5 Nano", provider: "Lovable AI", isFree: false },
  { value: "openai/gpt-5-mini", label: "GPT-5 Mini", provider: "Lovable AI", isFree: false },
  { value: "openai/gpt-5", label: "GPT-5 (Premium)", provider: "Lovable AI", isFree: false },
  { value: "openai/gpt-5.2", label: "GPT-5.2 (Último)", provider: "Lovable AI", isFree: false },
  { value: "grok/grok-3", label: "Grok 3", provider: "xAI", isFree: false },
  { value: "grok/grok-3-mini", label: "Grok 3 Mini", provider: "xAI", isFree: false },
];

const DEFAULT_FREE_TEXT_MODEL = TEXT_AI_MODELS.find((model) => model.isFree)?.value ?? "google/gemini-3-flash-preview";

const getDefaultImageModel = (provider: string) => {
  switch (provider) {
    case "pollinations":
      return "flux";
    case "stability":
      return "stable-diffusion-xl-1024-v1-0";
    case "lovable":
    default:
      return "google/gemini-2.5-flash-image";
  }
};

const resolvePreferredTextModel = (savedModel?: string | null) => {
  const model = TEXT_AI_MODELS.find((item) => item.value === savedModel);
  return model?.isFree ? model.value : DEFAULT_FREE_TEXT_MODEL;
};

const toText = (value: unknown, fallback = "") => typeof value === "string" ? value : fallback;

const toNumber = (value: unknown, fallback: number) => {
  const parsed = typeof value === "number" ? value : Number(value);
  return Number.isFinite(parsed) ? parsed : fallback;
};

const toStringArray = (value: unknown): string[] => (
  Array.isArray(value)
    ? value.filter((item): item is string => typeof item === "string" && item.trim().length > 0)
    : []
);

const normalizeExpandedContent = (data: any): ExpandedContent => ({
  copy: toText(data?.copy),
  hook: toText(data?.hook),
  cta: toText(data?.cta),
  hashtags: toText(data?.hashtags),
  keywords: toStringArray(data?.keywords),
  mental_triggers: toStringArray(data?.mental_triggers),
  content_angle: toText(data?.content_angle) || undefined,
  viral_score: typeof data?.viral_score === "number" ? data.viral_score : undefined,
  variations: Array.isArray(data?.variations)
    ? data.variations
        .filter((item: any) => item && typeof item === "object")
        .map((item: any) => ({ angle: toText(item.angle), hook: toText(item.hook) }))
        .filter((item: { angle: string; hook: string }) => item.angle || item.hook)
    : [],
});

const normalizeSocialConsultantResult = (data: any): SocialConsultantResult => ({
  platform_tips: toText(data?.platform_tips),
  content_plan: Array.isArray(data?.content_plan)
    ? data.content_plan
        .filter((item: any) => item && typeof item === "object")
        .map((plan: any, planIndex: number) => ({
          format: toText(plan?.format, `Formato ${planIndex + 1}`),
          series_title: toText(plan?.series_title, `Plano ${planIndex + 1}`),
          covers: Array.isArray(plan?.covers)
            ? plan.covers
                .filter((item: any) => item && typeof item === "object")
                .map((cover: any, coverIndex: number) => ({
                  video_number: toNumber(cover?.video_number, coverIndex + 1),
                  cover_text: toText(cover?.cover_text),
                  visual_style: toText(cover?.visual_style),
                  colors: toText(cover?.colors),
                }))
            : [],
          scripts: Array.isArray(plan?.scripts)
            ? plan.scripts
                .filter((item: any) => item && typeof item === "object")
                .map((script: any, scriptIndex: number) => ({
                  video_number: toNumber(script?.video_number, scriptIndex + 1),
                  title: toText(script?.title, `Roteiro ${scriptIndex + 1}`),
                  duration: toText(script?.duration),
                  setting: toText(script?.setting),
                  sections: Array.isArray(script?.sections)
                    ? script.sections
                        .filter((item: any) => item && typeof item === "object")
                        .map((section: any) => ({
                          timestamp: toText(section?.timestamp),
                          text: toText(section?.text),
                          tone: toText(section?.tone),
                          action: toText(section?.action),
                          camera: toText(section?.camera),
                        }))
                        .filter((section: ScriptSection) => section.text.length > 0)
                    : [],
                }))
            : [],
          visual_suggestions: {
            color_palette: toStringArray(plan?.visual_suggestions?.color_palette),
            typography: toText(plan?.visual_suggestions?.typography),
            graphics: toStringArray(plan?.visual_suggestions?.graphics),
            music_mood: toText(plan?.visual_suggestions?.music_mood),
            lighting: toText(plan?.visual_suggestions?.lighting),
            transitions: toStringArray(plan?.visual_suggestions?.transitions),
          },
        }))
    : [],
  growth_tips: toStringArray(data?.growth_tips),
  posting_schedule: toText(data?.posting_schedule),
  engagement_hooks: toStringArray(data?.engagement_hooks),
});

const ContentCreatorContent = () => {
  const [topic, setTopic] = useState("");
  const [platform, setPlatform] = useState("");
  const [format, setFormat] = useState("");
  const [tone, setTone] = useState("");
  const [languageId, setLanguageId] = useState("pt-BR");
  const [audience, setAudience] = useState("");
  const [objective, setObjective] = useState("");
  const [loading, setLoading] = useState(false);
  const [result, setResult] = useState<ExpandedContent | null>(null);
  const [socialResult, setSocialResult] = useState<SocialConsultantResult | null>(null);
  const [expandedCategory, setExpandedCategory] = useState<number | null>(null);
  const [featureModel, setFeatureModel] = useState<string>(DEFAULT_FREE_TEXT_MODEL);
  const [activeTab, setActiveTab] = useState("social");
  const [selectedFormats, setSelectedFormats] = useState<string[]>([]);
  const [coverImageUrl, setCoverImageUrl] = useState<string | null>(null);
  const [coverImageLoading, setCoverImageLoading] = useState(false);
  const [coverImageError, setCoverImageError] = useState<string | null>(null);
  const [imageProvider, setImageProvider] = useState("pollinations");
  const [imageModel, setImageModel] = useState(getDefaultImageModel("pollinations"));

  const [showFallbackDialog, setShowFallbackDialog] = useState(false);
  const [failedError, setFailedError] = useState("");
  const [pendingAction, setPendingAction] = useState<(() => Promise<void>) | null>(null);

  useEffect(() => {
    let isMounted = true;

    (supabase as any)
      .from("system_settings")
      .select("value")
      .eq("key", "content_ai_model")
      .single()
      .then(({ data }: any) => {
        if (!isMounted) return;
        setFeatureModel(resolvePreferredTextModel(data?.value));
      })
      .catch(() => {
        if (isMounted) setFeatureModel(DEFAULT_FREE_TEXT_MODEL);
      });

    return () => {
      isMounted = false;
    };
  }, []);

  useEffect(() => {
    const importedData = sessionStorage.getItem("imported_creative_draft");
    if (importedData) {
      try {
        const parsed = JSON.parse(importedData);
        setTopic(parsed.title || "");
        if (parsed.content) {
          setObjective(parsed.content);
        }
        if (parsed.platform) setPlatform(parsed.platform);
        if (parsed.format) setFormat(parsed.format);
        if (parsed.tone) setTone(parsed.tone);
        if (parsed.audience) setAudience(parsed.audience);
        
        sessionStorage.removeItem("imported_creative_draft");
        toast.success("Informações importadas com sucesso!");
      } catch (e) {
        console.error("Error parsing imported creative draft", e);
      }
    }
  }, []);

  const selectedPlatform = PLATFORMS.find(p => p.id === platform);
  const selectedSocialPlatform = SOCIAL_PLATFORMS.find(p => p.id === platform);
  const selectedLanguage = LANGUAGES.find(l => l.id === languageId)!;
  const canExpand = topic.length > 5;
  const canGenerate = topic.length > 5 && !!platform && !!format && !!tone && audience.length > 3 && objective.length > 3;
  const canSocialGenerate = topic.length > 5 && !!platform && selectedFormats.length > 0;

  const handleSelectSuggestion = (s: string) => { setTopic(s); toast.success("Tema selecionado!"); };
  const toggleFormat = (f: string) => {
    setSelectedFormats(prev => prev.includes(f) ? prev.filter(x => x !== f) : [...prev, f]);
  };

  const handleAiError = useCallback((err: any, retryFn: () => Promise<void>) => {
    const msg = err?.message || err?.toString() || "Erro desconhecido";
    if (msg.includes("Créditos") || msg.includes("credits") || msg.includes("402") || msg.includes("429") || msg.includes("Rate limit")) {
      setFailedError(msg);
      setPendingAction(() => retryFn);
      setShowFallbackDialog(true);
    } else {
      toast.error(msg);
    }
  }, []);

  const handleSocialConsultant = async () => {
    setLoading(true); setSocialResult(null); setResult(null);
    try {
      const { data, error } = await supabase.functions.invoke("generate-content", {
        body: { topic, platform: selectedSocialPlatform?.label || platform, formats: selectedFormats, tone: tone || "Casual e acessível", language_instruction: selectedLanguage.instruction, audience: audience || "Público geral", objective: objective || "Crescimento de perfil e engajamento", model: featureModel || undefined, mode: "social_consultant" },
      });
      if (error) throw error;
      if (data?.error) throw new Error(data.error);
      setSocialResult(normalizeSocialConsultantResult(data));
      toast.success("Plano de conteúdo gerado! 🎬");
    } catch (err: any) { handleAiError(err, handleSocialConsultant); }
    finally { setLoading(false); }
  };

  const handleExpand = async () => {
    setLoading(true); setResult(null); setSocialResult(null);
    try {
      const { data, error } = await supabase.functions.invoke("generate-content", {
        body: { topic, platform: selectedPlatform?.label || platform || "Instagram", format: format || "Feed", tone: tone || "Profissional", language_instruction: selectedLanguage.instruction, audience: audience || "Público geral", objective: objective || "Engajamento e viralização", model: featureModel || undefined, mode: "expand" },
      });
      if (error) throw error;
      if (data?.error) throw new Error(data.error);
      setResult(normalizeExpandedContent(data));
      toast.success("Conteúdo criativo gerado! 🚀");
    } catch (err: any) { handleAiError(err, handleExpand); }
    finally { setLoading(false); }
  };

  const handleGenerate = async () => {
    setLoading(true); setResult(null); setSocialResult(null);
    try {
      const { data, error } = await supabase.functions.invoke("generate-content", {
        body: { topic, platform: selectedPlatform?.label || platform, format, tone, language_instruction: selectedLanguage.instruction, audience, objective, model: featureModel || undefined },
      });
      if (error) throw error;
      if (data?.error) throw new Error(data.error);
      setResult(normalizeExpandedContent(data));
      toast.success("Conteúdo gerado! 🚀");
    } catch (err: any) { handleAiError(err, handleGenerate); }
    finally { setLoading(false); }
  };

  const copyToClipboard = (text: string) => { navigator.clipboard.writeText(text); toast.success("Copiado!"); };
  const copyAll = () => {
    if (!result) return;
    const full = `${result.hook}\n\n${result.copy}\n\n${result.cta}\n\n${result.hashtags}`;
    navigator.clipboard.writeText(full);
    toast.success("Conteúdo completo copiado!");
  };

  const handleGenerateCoverImage = async (promptText?: string) => {
    const imgPrompt = promptText || result?.hook || result?.copy || topic;
    const effectiveImageModel = imageModel || getDefaultImageModel(imageProvider);
    if (!imgPrompt) { toast.error("Nenhum conteúdo para gerar imagem"); return; }
    setCoverImageLoading(true); setCoverImageUrl(null); setCoverImageError(null);
    try {
      const { data, error } = await supabase.functions.invoke("generate-cover-image", {
        body: { prompt: imgPrompt, style: "promotional", platform: platform || "instagram", language: languageId, provider: imageProvider, model: effectiveImageModel },
      });
      if (error) throw error;
      if (data?.error) throw new Error(data.error);
      if (!data?.imageUrl || typeof data.imageUrl !== "string") throw new Error("A imagem foi gerada, mas não retornou um arquivo válido.");
      setCoverImageUrl(data.imageUrl);
      toast.success("Imagem de capa gerada! 🎨");
    } catch (err: any) {
      const message = err.message || "Erro ao gerar imagem";
      setCoverImageError(message);
      toast.error(message);
    }
    finally { setCoverImageLoading(false); }
  };

  const handleDownloadCoverImage = () => {
    if (!coverImageUrl) return;
    const link = document.createElement("a");
    link.href = coverImageUrl;
    link.download = `cover-${Date.now()}.png`;
    link.click();
    toast.success("Download iniciado!");
  };

  const currentModelInfo = TEXT_AI_MODELS.find(m => m.value === featureModel) ?? TEXT_AI_MODELS.find(m => m.value === DEFAULT_FREE_TEXT_MODEL);

  return (
    <div className="space-y-6 max-w-4xl">
      {/* AI Provider & Model Selector */}
      <Card className="border-primary/20 bg-primary/5">
        <CardContent className="p-4">
          <div className="flex flex-col sm:flex-row items-start sm:items-center gap-3">
            <div className="flex items-center gap-2 shrink-0">
              <Settings2 className="h-4 w-4 text-primary" />
              <span className="text-sm font-medium">Modelo IA:</span>
            </div>
            <Select value={featureModel} onValueChange={setFeatureModel}>
              <SelectTrigger className="h-9 bg-background">
                <SelectValue placeholder="Selecione o modelo" />
              </SelectTrigger>
              <SelectContent>
                {TEXT_AI_MODELS.map(m => (
                  <SelectItem key={m.value} value={m.value}>
                    <span className="flex items-center gap-2">
                      <span>{m.label}</span>
                      <span className="text-[10px] text-muted-foreground">({m.provider})</span>
                    </span>
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
            {currentModelInfo && (
              <Badge variant="outline" className="text-[10px] shrink-0">
                {currentModelInfo.provider} — {currentModelInfo.label}
              </Badge>
            )}
          </div>
        </CardContent>
      </Card>

      {/* Fallback Dialog */}
      <Dialog open={showFallbackDialog} onOpenChange={setShowFallbackDialog}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <AlertTriangle className="h-5 w-5 text-destructive" />
              Erro na geração de conteúdo
            </DialogTitle>
            <DialogDescription className="space-y-3 pt-2">
              <p>{failedError}</p>
              <p className="font-medium">
                Modelo atual: <Badge variant="secondary">{currentModelInfo?.label || featureModel}</Badge>
              </p>
              <p>Deseja alterar o modelo/provedor de IA e tentar novamente?</p>
              <Select value={featureModel} onValueChange={setFeatureModel}>
                <SelectTrigger className="h-9">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {TEXT_AI_MODELS.map(m => (
                    <SelectItem key={m.value} value={m.value}>{m.label} ({m.provider})</SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </DialogDescription>
          </DialogHeader>
          <DialogFooter className="flex-col sm:flex-row gap-2">
            <Button variant="outline" onClick={() => setShowFallbackDialog(false)}>
              Cancelar
            </Button>
            <Button onClick={() => {
              setShowFallbackDialog(false);
              if (pendingAction) pendingAction();
            }}>
              <RefreshCw className="mr-2 h-4 w-4" /> Tentar com novo modelo
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Tabs value={activeTab} onValueChange={setActiveTab} className="w-full">
        <TabsList className="grid w-full grid-cols-3">
          <TabsTrigger value="social" className="flex items-center gap-1.5">
            <Video className="h-3.5 w-3.5" /> Consultor Social
          </TabsTrigger>
          <TabsTrigger value="expand" className="flex items-center gap-1.5">
            <Wand2 className="h-3.5 w-3.5" /> Ideia → Conteúdo
          </TabsTrigger>
          <TabsTrigger value="standard" className="flex items-center gap-1.5">
            <PenTool className="h-3.5 w-3.5" /> Geração Detalhada
          </TabsTrigger>
        </TabsList>

        {/* ===== TAB: SOCIAL CONSULTANT ===== */}
        <TabsContent value="social" className="mt-4 space-y-5">
          <Card>
            <CardHeader className="pb-3">
              <CardTitle className="text-base flex items-center gap-2">
                <Video className="h-4 w-4 text-primary" /> Consultor de Redes Sociais
              </CardTitle>
              <p className="text-xs text-muted-foreground">
                Selecione a rede, os formatos desejados e descreva sua ideia. A IA vai gerar capas, roteiros detalhados e sugestões visuais.
              </p>
            </CardHeader>
            <CardContent className="space-y-4">
              <div>
                <label className="text-xs font-medium text-muted-foreground mb-2 block">Rede Social</label>
                <div className="flex gap-2">
                  {SOCIAL_PLATFORMS.map(p => (
                    <button key={p.id} onClick={() => { setPlatform(p.id); setSelectedFormats([]); }}
                      className={`px-4 py-2 rounded-lg text-sm font-medium border transition-all ${platform === p.id ? "bg-primary text-primary-foreground border-primary shadow-sm" : "bg-muted/50 text-muted-foreground border-border hover:bg-muted hover:text-foreground"}`}>
                      {p.label}
                    </button>
                  ))}
                </div>
              </div>
              {selectedSocialPlatform && (
                <div>
                  <label className="text-xs font-medium text-muted-foreground mb-2 block">Formatos (selecione um ou mais)</label>
                  <div className="flex flex-wrap gap-3">
                    {selectedSocialPlatform.formats.map(f => (
                      <label key={f} className={`inline-flex items-center gap-2 rounded-lg border px-3 py-2 text-sm cursor-pointer transition-all ${selectedFormats.includes(f) ? "border-primary bg-primary/10 text-primary" : "border-border hover:border-primary/30"}`}>
                        <Checkbox checked={selectedFormats.includes(f)} onCheckedChange={() => toggleFormat(f)} />
                        {f}
                      </label>
                    ))}
                  </div>
                </div>
              )}
              <Textarea placeholder="Descreva sua ideia de conteúdo..." value={topic} onChange={e => setTopic(e.target.value)} rows={3} />
              <div className="grid gap-3 sm:grid-cols-2">
                <Input placeholder="Público-alvo (opcional)" value={audience} onChange={e => setAudience(e.target.value)} />
                <Select value={tone} onValueChange={setTone}>
                  <SelectTrigger><SelectValue placeholder="Tom (opcional)" /></SelectTrigger>
                  <SelectContent>{TONES.map(t => <SelectItem key={t} value={t}>{t}</SelectItem>)}</SelectContent>
                </Select>
              </div>
            </CardContent>
          </Card>
          <Button size="lg" className="w-full h-12 text-base" onClick={handleSocialConsultant} disabled={loading || !canSocialGenerate}>
            {loading ? <Loader2 className="h-5 w-5 animate-spin mr-2" /> : <Sparkles className="h-5 w-5 mr-2" />}
            Gerar Plano de Conteúdo Completo
          </Button>
        </TabsContent>

        {/* ===== TAB: EXPAND ===== */}
        <TabsContent value="expand" className="mt-4 space-y-6">
          <Card>
            <CardHeader className="pb-3">
              <CardTitle className="text-base flex items-center gap-2"><Brain className="h-4 w-4 text-primary" /> Sua ideia inicial</CardTitle>
            </CardHeader>
            <CardContent className="space-y-4">
              <div className="flex flex-wrap gap-2">
                {VIRAL_CATEGORIES.map((cat, i) => {
                  const Icon = cat.icon;
                  const isExp = expandedCategory === i;
                  return (
                    <button key={i} onClick={() => setExpandedCategory(isExp ? null : i)}
                      className={`inline-flex items-center gap-1.5 rounded-full px-3 py-1.5 text-xs font-medium border transition-all ${isExp ? "bg-primary/10 text-primary border-primary/30 shadow-sm" : "bg-muted/50 text-muted-foreground border-border hover:bg-muted hover:text-foreground"}`}>
                      <Icon className={`h-3.5 w-3.5 ${isExp ? "text-primary" : cat.color}`} />
                      {cat.label}
                    </button>
                  );
                })}
              </div>
              {expandedCategory !== null && (
                <div className="grid gap-2 sm:grid-cols-2 animate-in fade-in-0 slide-in-from-top-2 duration-200">
                  {VIRAL_CATEGORIES[expandedCategory].suggestions.map((s, j) => (
                    <button key={j} onClick={() => handleSelectSuggestion(s)}
                      className={`text-left rounded-lg border p-3 text-sm transition-all hover:border-primary hover:bg-primary/5 ${topic === s ? "border-primary bg-primary/10" : "border-border"}`}>
                      <span className="flex items-start gap-2"><Zap className="h-3.5 w-3.5 mt-0.5 text-primary shrink-0" />{s}</span>
                    </button>
                  ))}
                </div>
              )}
              <Textarea placeholder="Escreva sua ideia inicial aqui..." value={topic} onChange={e => setTopic(e.target.value)} rows={3} />
              <div className="grid gap-3 sm:grid-cols-2">
                <Input placeholder="Público-alvo (opcional)" value={audience} onChange={e => setAudience(e.target.value)} />
                <Input placeholder="Objetivo (opcional)" value={objective} onChange={e => setObjective(e.target.value)} />
                <Select value={platform} onValueChange={v => { setPlatform(v); setFormat(""); }}>
                  <SelectTrigger><SelectValue placeholder="Plataforma (opcional)" /></SelectTrigger>
                  <SelectContent>{PLATFORMS.map(p => <SelectItem key={p.id} value={p.id}>{p.label}</SelectItem>)}</SelectContent>
                </Select>
                <Select value={tone} onValueChange={setTone}>
                  <SelectTrigger><SelectValue placeholder="Tom (opcional)" /></SelectTrigger>
                  <SelectContent>{TONES.map(t => <SelectItem key={t} value={t}>{t}</SelectItem>)}</SelectContent>
                </Select>
              </div>
            </CardContent>
          </Card>
          <Button size="lg" className="w-full h-12 text-base" onClick={handleExpand} disabled={loading || !canExpand}>
            {loading ? <Loader2 className="h-5 w-5 animate-spin mr-2" /> : <Wand2 className="h-5 w-5 mr-2" />}
            Desenvolver Conteúdo Completo
          </Button>
        </TabsContent>

        {/* ===== TAB: STANDARD ===== */}
        <TabsContent value="standard" className="mt-4 space-y-6">
          <Card>
            <CardHeader className="pb-3"><CardTitle className="text-base flex items-center gap-2"><TrendingUp className="h-4 w-4 text-primary" /> 1. Tema</CardTitle></CardHeader>
            <CardContent><Textarea placeholder="Escreva seu tema detalhado..." value={topic} onChange={e => setTopic(e.target.value)} rows={2} /></CardContent>
          </Card>
          <Card>
            <CardHeader className="pb-3"><CardTitle className="text-base flex items-center gap-2"><Target className="h-4 w-4 text-primary" /> 2. Plataforma e formato</CardTitle></CardHeader>
            <CardContent>
              <div className="grid gap-3 sm:grid-cols-2">
                <Select value={platform} onValueChange={v => { setPlatform(v); setFormat(""); }}>
                  <SelectTrigger><SelectValue placeholder="Plataforma" /></SelectTrigger>
                  <SelectContent>{PLATFORMS.map(p => <SelectItem key={p.id} value={p.id}>{p.label}</SelectItem>)}</SelectContent>
                </Select>
                {selectedPlatform && (
                  <Select value={format} onValueChange={setFormat}>
                    <SelectTrigger><SelectValue placeholder="Formato" /></SelectTrigger>
                    <SelectContent>{selectedPlatform.formats.map(f => <SelectItem key={f} value={f}>{f}</SelectItem>)}</SelectContent>
                  </Select>
                )}
              </div>
            </CardContent>
          </Card>
          <Card>
            <CardHeader className="pb-3"><CardTitle className="text-base flex items-center gap-2"><Sparkles className="h-4 w-4 text-primary" /> 3. Tom e idioma</CardTitle></CardHeader>
            <CardContent>
              <div className="grid gap-3 sm:grid-cols-2">
                <Select value={tone} onValueChange={setTone}>
                  <SelectTrigger><SelectValue placeholder="Tom de voz" /></SelectTrigger>
                  <SelectContent>{TONES.map(t => <SelectItem key={t} value={t}>{t}</SelectItem>)}</SelectContent>
                </Select>
                <Select value={languageId} onValueChange={setLanguageId}>
                  <SelectTrigger><SelectValue placeholder="Idioma" /></SelectTrigger>
                  <SelectContent>{LANGUAGES.map(l => <SelectItem key={l.id} value={l.id}>{l.label}</SelectItem>)}</SelectContent>
                </Select>
              </div>
            </CardContent>
          </Card>
          <Card>
            <CardHeader className="pb-3"><CardTitle className="text-base flex items-center gap-2"><Users className="h-4 w-4 text-primary" /> 4. Público e objetivo</CardTitle></CardHeader>
            <CardContent className="space-y-3">
              <Input placeholder="Público-alvo" value={audience} onChange={e => setAudience(e.target.value)} />
              <Input placeholder="Objetivo" value={objective} onChange={e => setObjective(e.target.value)} />
            </CardContent>
          </Card>
          <div className="flex flex-col items-center gap-3">
            {!canGenerate && <p className="text-xs text-muted-foreground">Preencha todos os campos</p>}
            <Button size="lg" className="w-full h-12 text-base" onClick={handleGenerate} disabled={loading || !canGenerate}>
              {loading ? <Loader2 className="h-5 w-5 animate-spin mr-2" /> : <Sparkles className="h-5 w-5 mr-2" />}
              Gerar Conteúdo
            </Button>
          </div>
        </TabsContent>
      </Tabs>

      {/* ===== SOCIAL CONSULTANT RESULTS ===== */}
      {socialResult && (
        <div className="space-y-4">
          {socialResult.platform_tips && (
            <Card className="border-primary/30">
              <CardHeader className="pb-2">
                <CardTitle className="text-sm flex items-center gap-2"><Lightbulb className="h-4 w-4 text-primary" /> Dicas da Plataforma</CardTitle>
              </CardHeader>
              <CardContent><p className="text-sm whitespace-pre-wrap">{socialResult.platform_tips}</p></CardContent>
            </Card>
          )}
          {socialResult.content_plan?.map((plan, planIdx) => (
            <div key={planIdx} className="space-y-3">
              <h3 className="text-lg font-semibold flex items-center gap-2 text-primary">
                <Video className="h-5 w-5" /> {plan.format} — {plan.series_title}
              </h3>
              {plan.covers && plan.covers.length > 0 && (
                <Card>
                  <CardHeader className="pb-2"><CardTitle className="text-sm flex items-center gap-2"><Eye className="h-4 w-4 text-primary" /> Modelos de Capas</CardTitle></CardHeader>
                  <CardContent>
                    <div className="grid gap-3 sm:grid-cols-3">
                      {plan.covers.map((cover, ci) => (
                        <div key={ci} className="rounded-lg border border-border p-3 text-center space-y-2 hover:border-primary/30 transition-colors">
                          <Badge variant="outline" className="text-xs">Vídeo {cover.video_number}</Badge>
                          <p className="text-sm font-semibold">"{cover.cover_text}"</p>
                          <p className="text-xs text-muted-foreground">{cover.visual_style}</p>
                          <p className="text-xs text-muted-foreground">🎨 {cover.colors}</p>
                          <Button size="sm" variant="ghost" className="text-xs w-full" onClick={() => copyToClipboard(cover.cover_text)}>
                            <Copy className="h-3 w-3 mr-1" /> Copiar
                          </Button>
                        </div>
                      ))}
                    </div>
                  </CardContent>
                </Card>
              )}
              {plan.scripts && plan.scripts.map((script, si) => (
                <Card key={si}>
                  <CardHeader className="pb-2">
                    <div className="flex items-center justify-between flex-wrap gap-2">
                      <CardTitle className="text-sm flex items-center gap-2">
                        <Camera className="h-4 w-4 text-primary" /> Roteiro — Vídeo {script.video_number}: {script.title}
                      </CardTitle>
                      <div className="flex items-center gap-2">
                        <Badge variant="secondary" className="text-[10px]"><Clock className="h-3 w-3 mr-1" /> {script.duration}</Badge>
                        <Badge variant="outline" className="text-[10px]"><MapPin className="h-3 w-3 mr-1" /> {script.setting}</Badge>
                      </div>
                    </div>
                  </CardHeader>
                  <CardContent>
                    <div className="space-y-3">
                      {script.sections?.map((sec, secIdx) => (
                        <div key={secIdx} className="rounded-lg border border-border p-3 space-y-1.5">
                          <div className="flex items-center gap-2 flex-wrap">
                            <Badge variant="outline" className="text-[10px]">{sec.timestamp}</Badge>
                            <Badge variant="secondary" className="text-[10px]">🎤 {sec.tone}</Badge>
                          </div>
                          <p className="text-sm font-medium">{sec.text}</p>
                          <div className="flex gap-4 text-xs text-muted-foreground">
                            <span>👋 {sec.action}</span>
                            <span>📷 {sec.camera}</span>
                          </div>
                        </div>
                      ))}
                    </div>
                    <Button size="sm" variant="outline" className="mt-3 w-full text-xs" onClick={() => {
                      const full = script.sections?.map(s => `[${s.timestamp}] (${s.tone}) ${s.text} | Ação: ${s.action} | Câmera: ${s.camera}`).join("\n") || "";
                      copyToClipboard(full);
                    }}>
                      <Copy className="h-3 w-3 mr-1" /> Copiar Roteiro Completo
                    </Button>
                  </CardContent>
                </Card>
              ))}
              {plan.visual_suggestions && (
                <Card>
                  <CardHeader className="pb-2"><CardTitle className="text-sm flex items-center gap-2"><Palette className="h-4 w-4 text-primary" /> Sugestões Visuais e Estéticas</CardTitle></CardHeader>
                  <CardContent>
                    <div className="grid gap-3 sm:grid-cols-2">
                      <div className="space-y-2">
                        <div className="flex items-center gap-2"><Palette className="h-3.5 w-3.5 text-muted-foreground" /><span className="text-xs font-medium">Paleta de Cores</span></div>
                        <div className="flex flex-wrap gap-1.5">
                          {plan.visual_suggestions.color_palette?.map((c, i) => (<Badge key={i} variant="secondary" className="text-[10px]">{c}</Badge>))}
                        </div>
                      </div>
                      <div className="space-y-2">
                        <div className="flex items-center gap-2"><Type className="h-3.5 w-3.5 text-muted-foreground" /><span className="text-xs font-medium">Tipografia</span></div>
                        <p className="text-xs text-muted-foreground">{plan.visual_suggestions.typography}</p>
                      </div>
                      <div className="space-y-2">
                        <div className="flex items-center gap-2"><Music className="h-3.5 w-3.5 text-muted-foreground" /><span className="text-xs font-medium">Música / Mood</span></div>
                        <p className="text-xs text-muted-foreground">{plan.visual_suggestions.music_mood}</p>
                      </div>
                      <div className="space-y-2">
                        <div className="flex items-center gap-2"><Camera className="h-3.5 w-3.5 text-muted-foreground" /><span className="text-xs font-medium">Iluminação</span></div>
                        <p className="text-xs text-muted-foreground">{plan.visual_suggestions.lighting}</p>
                      </div>
                    </div>
                    {plan.visual_suggestions.graphics?.length > 0 && (
                      <div className="mt-3">
                        <span className="text-xs font-medium">Elementos Gráficos:</span>
                        <div className="flex flex-wrap gap-1.5 mt-1">
                          {plan.visual_suggestions.graphics.map((g, i) => (<Badge key={i} variant="outline" className="text-[10px]">{g}</Badge>))}
                        </div>
                      </div>
                    )}
                    {plan.visual_suggestions.transitions?.length > 0 && (
                      <div className="mt-2">
                        <span className="text-xs font-medium">Transições:</span>
                        <div className="flex flex-wrap gap-1.5 mt-1">
                          {plan.visual_suggestions.transitions.map((t, i) => (<Badge key={i} variant="outline" className="text-[10px]">{t}</Badge>))}
                        </div>
                      </div>
                    )}
                  </CardContent>
                </Card>
              )}
            </div>
          ))}
          <div className="grid gap-4 sm:grid-cols-2">
            {socialResult.growth_tips?.length > 0 && (
              <Card>
                <CardHeader className="pb-2"><CardTitle className="text-sm flex items-center gap-2"><TrendingUp className="h-4 w-4 text-primary" /> Dicas de Crescimento</CardTitle></CardHeader>
                <CardContent>
                  <ul className="space-y-1.5">
                    {socialResult.growth_tips.map((tip, i) => (
                      <li key={i} className="text-sm flex items-start gap-2"><Zap className="h-3.5 w-3.5 mt-0.5 text-primary shrink-0" /> {tip}</li>
                    ))}
                  </ul>
                </CardContent>
              </Card>
            )}
            <Card>
              <CardHeader className="pb-2"><CardTitle className="text-sm flex items-center gap-2"><Clock className="h-4 w-4 text-primary" /> Agenda de Postagem</CardTitle></CardHeader>
              <CardContent>
                <p className="text-sm">{socialResult.posting_schedule}</p>
                {socialResult.engagement_hooks?.length > 0 && (
                  <div className="mt-3">
                    <span className="text-xs font-medium text-muted-foreground">Ganchos de Engajamento:</span>
                    <div className="flex flex-wrap gap-1.5 mt-1">
                      {socialResult.engagement_hooks.map((h, i) => (
                        <Badge key={i} variant="secondary" className="text-[10px] cursor-pointer hover:bg-primary/10" onClick={() => copyToClipboard(h)}>{h}</Badge>
                      ))}
                    </div>
                  </div>
                )}
              </CardContent>
            </Card>
          </div>
        </div>
      )}

      {/* ===== EXPAND / STANDARD RESULTS ===== */}
      {result && (
        <div className="space-y-4">
          <Card className="border-primary/30">
            <CardHeader className="pb-3">
              <div className="flex items-center justify-between flex-wrap gap-2">
                <CardTitle className="text-lg flex items-center gap-2"><PenTool className="h-5 w-5 text-primary" /> Conteúdo Gerado</CardTitle>
                <div className="flex items-center gap-2">
                  {result.viral_score && (<Badge variant="outline" className="text-xs">🔥 Score Viral: {result.viral_score}/100</Badge>)}
                  <Badge variant="secondary" className="text-[10px]">{selectedLanguage.label}</Badge>
                  <Button size="sm" variant="outline" onClick={copyAll}><Copy className="h-3 w-3 mr-1" /> Copiar Tudo</Button>
                </div>
              </div>
            </CardHeader>
            <CardContent className="space-y-4">
              {result.content_angle && (
                <div className="rounded-lg bg-primary/5 border border-primary/20 p-3">
                  <span className="text-xs font-semibold text-primary">🎯 Ângulo Criativo</span>
                  <p className="text-sm mt-1">{result.content_angle}</p>
                </div>
              )}
              <ResultBlock label="🎣 Hook" text={result.hook} onCopy={copyToClipboard} />
              <ResultBlock label="📝 Copy" text={result.copy} onCopy={copyToClipboard} />
              <ResultBlock label="📢 CTA" text={result.cta} onCopy={copyToClipboard} />
              <ResultBlock label="# Hashtags" text={result.hashtags} onCopy={copyToClipboard} />
            </CardContent>
          </Card>
          <div className="grid gap-4 sm:grid-cols-2">
            {result.keywords && result.keywords.length > 0 && (
              <Card>
                <CardHeader className="pb-2"><CardTitle className="text-sm flex items-center gap-2"><Key className="h-4 w-4 text-primary" /> Palavras-chave</CardTitle></CardHeader>
                <CardContent>
                  <div className="flex flex-wrap gap-2">
                    {result.keywords.map((kw, i) => (<Badge key={i} variant="secondary" className="cursor-pointer hover:bg-primary/10" onClick={() => copyToClipboard(kw)}>{kw}</Badge>))}
                  </div>
                </CardContent>
              </Card>
            )}
            {result.mental_triggers && result.mental_triggers.length > 0 && (
              <Card>
                <CardHeader className="pb-2"><CardTitle className="text-sm flex items-center gap-2"><Brain className="h-4 w-4 text-primary" /> Gatilhos Mentais</CardTitle></CardHeader>
                <CardContent>
                  <ul className="space-y-1.5">
                    {result.mental_triggers.map((t, i) => (<li key={i} className="text-sm flex items-start gap-2"><Zap className="h-3.5 w-3.5 mt-0.5 text-primary shrink-0" />{t}</li>))}
                  </ul>
                </CardContent>
              </Card>
            )}
          </div>
          {result.variations && result.variations.length > 0 && (
            <Card>
              <CardHeader className="pb-2"><CardTitle className="text-sm flex items-center gap-2"><Layers className="h-4 w-4 text-primary" /> Variações Alternativas</CardTitle></CardHeader>
              <CardContent>
                <div className="grid gap-3 sm:grid-cols-3">
                  {result.variations.map((v, i) => (
                    <div key={i} className="rounded-lg border border-border p-3 hover:border-primary/30 transition-colors">
                      <span className="text-[10px] font-semibold text-muted-foreground uppercase">Ângulo {i + 1}</span>
                      <p className="text-xs text-muted-foreground mt-1">{v.angle}</p>
                      <p className="text-sm font-medium mt-2">"{v.hook}"</p>
                      <Button size="sm" variant="ghost" className="mt-2 w-full text-xs" onClick={() => { setTopic(v.hook); toast.success("Hook selecionado como novo tema!"); }}>
                        <RefreshCw className="h-3 w-3 mr-1" /> Usar este hook
                      </Button>
                    </div>
                  ))}
                </div>
              </CardContent>
            </Card>
          )}
        </div>
      )}

      {/* ===== COVER IMAGE GENERATOR ===== */}
      {(result || socialResult) && (
        <Card className="border-primary/30">
          <CardHeader className="pb-3">
            <CardTitle className="text-base flex items-center gap-2"><ImagePlus className="h-5 w-5 text-primary" /> Gerar Imagem de Capa / Post</CardTitle>
            <p className="text-xs text-muted-foreground">Crie uma imagem profissional para usar como capa ou postar diretamente nas redes sociais.</p>
          </CardHeader>
          <CardContent className="space-y-4">
            {/* Provider & Model selection */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div className="space-y-1.5">
                <label className="text-xs font-medium text-muted-foreground">Provedor de Imagem</label>
                <Select value={imageProvider} onValueChange={(v) => { setImageProvider(v); setImageModel(""); }}>
                  <SelectTrigger className="h-9"><SelectValue /></SelectTrigger>
                  <SelectContent>
                    <SelectItem value="lovable">🤖 Lovable AI (Gemini)</SelectItem>
                    <SelectItem value="pollinations">🌻 Pollinations.ai (Grátis)</SelectItem>
                    <SelectItem value="stability">🎨 Stability AI</SelectItem>
                  </SelectContent>
                </Select>
              </div>
              <div className="space-y-1.5">
                <label className="text-xs font-medium text-muted-foreground">Modelo</label>
                <Select value={imageModel} onValueChange={setImageModel}>
                  <SelectTrigger className="h-9"><SelectValue placeholder="Padrão" /></SelectTrigger>
                  <SelectContent>
                    {imageProvider === "lovable" && (
                      <>
                        <SelectItem value="google/gemini-2.5-flash-image">Gemini 2.5 Flash Image</SelectItem>
                        <SelectItem value="google/gemini-3-pro-image-preview">Gemini 3 Pro Image (Alta qualidade)</SelectItem>
                        <SelectItem value="google/gemini-3.1-flash-image-preview">Gemini 3.1 Flash Image (Rápido)</SelectItem>
                      </>
                    )}
                    {imageProvider === "pollinations" && (
                      <>
                        <SelectItem value="flux">Flux (Padrão)</SelectItem>
                        <SelectItem value="flux-realism">Flux Realism</SelectItem>
                        <SelectItem value="flux-anime">Flux Anime</SelectItem>
                        <SelectItem value="flux-3d">Flux 3D</SelectItem>
                        <SelectItem value="turbo">Turbo (Rápido)</SelectItem>
                      </>
                    )}
                    {imageProvider === "stability" && (
                      <>
                        <SelectItem value="stable-diffusion-xl-1024-v1-0">SDXL 1.0</SelectItem>
                        <SelectItem value="stable-diffusion-v1-6">SD 1.6</SelectItem>
                      </>
                    )}
                  </SelectContent>
                </Select>
              </div>
            </div>
            {coverImageUrl ? (
              <div className="space-y-3">
                <div className="aspect-video rounded-lg overflow-hidden border border-border">
                  <img
                    src={coverImageUrl}
                    alt="Cover gerada"
                    className="w-full h-full object-cover"
                    onError={() => {
                      setCoverImageError("A imagem foi gerada, mas o preview falhou ao carregar.");
                      toast.error("A imagem foi gerada, mas o preview falhou ao carregar.");
                    }}
                  />
                </div>
                {coverImageError && <p className="text-sm text-destructive">{coverImageError}</p>}
                <div className="flex flex-wrap gap-2">
                  <Button size="sm" onClick={handleDownloadCoverImage} className="flex-1"><Download className="mr-1 h-4 w-4" /> Baixar Imagem</Button>
                  <Button size="sm" variant="outline" onClick={() => handleGenerateCoverImage()} className="flex-1"><RefreshCw className="mr-1 h-4 w-4" /> Regenerar</Button>
                  <Button size="sm" variant="outline" onClick={() => { navigator.clipboard.writeText(coverImageUrl); toast.success("URL da imagem copiada!"); }}>
                    <Copy className="mr-1 h-4 w-4" /> Copiar URL
                  </Button>
                </div>
              </div>
            ) : (
              <div className="space-y-3">
                {coverImageLoading ? (
                  <div className="aspect-video rounded-lg bg-muted/30 border border-dashed border-border flex items-center justify-center">
                    <div className="text-center space-y-3">
                      <Loader2 className="h-10 w-10 animate-spin text-primary mx-auto" />
                      <p className="text-sm text-muted-foreground">Gerando imagem com IA...</p>
                    </div>
                  </div>
                ) : (
                  <div className="flex flex-wrap gap-2">
                    <Button onClick={() => handleGenerateCoverImage(result?.hook)} className="flex-1"><ImagePlus className="mr-1 h-4 w-4" /> Criar Imagem de Capa</Button>
                    <Button variant="outline" onClick={() => handleGenerateCoverImage(result?.copy || topic)} className="flex-1"><Palette className="mr-1 h-4 w-4" /> Criar Imagem para Post</Button>
                  </div>
                )}
              </div>
            )}
          </CardContent>
        </Card>
      )}
    </div>
  );
};

export default ContentCreatorContent;
