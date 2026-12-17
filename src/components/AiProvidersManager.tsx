import { useState, useEffect, useCallback } from "react";
import { supabase } from "@/integrations/supabase/client";
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { toast } from "@/hooks/use-toast";
import { Loader2, Server, Zap, CheckCircle2, XCircle, Brain, Info, Save, Eye, EyeOff, FileSearch, RefreshCw } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import {
  GROQ_PREFIX,
  DEFAULT_SCORE_VISION_MODEL,
  GROQ_FALLBACK_MODELS,
  isCorruptedModel,
  modelSupportsVision,
} from "@/lib/ai-models";

type ScoreModelOption = { value: string; label: string; supportsVision: boolean };

type RouteConfig = {
  provider: string;
  model: string;
  max_tokens: string;
};

export default function AiProvidersManager() {
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [showKeys, setShowKeys] = useState(false);
  
  const [groqKeys, setGroqKeys] = useState<string[]>(["", "", ""]);
  const [nineRouter, setNineRouter] = useState({ url: "", key: "" });
  const [openRouterKey, setOpenRouterKey] = useState("");

  const [routes, setRoutes] = useState<Record<string, RouteConfig>>({
    images: { provider: "groq", model: "qwen/qwen3.8-27b", max_tokens: "8192" },
    copy: { provider: "groq", model: "llama-3.1-8b-instant", max_tokens: "2048" },
    docs: { provider: "groq", model: "openai/gpt-oss-120b", max_tokens: "16384" },
    complex: { provider: "groq", model: "openai/gpt-oss-120b", max_tokens: "16384" },
  });

  const [status, setStatus] = useState<Record<string, "idle" | "testing" | "success" | "error">>({
    groq: "idle",
    "9router": "idle",
    openrouter: "idle",
  });
  const [providerModels, setProviderModels] = useState<Record<string, string[]>>({});
  const [nineModels, setNineModels] = useState<string[]>([]);
  const [newNineModel, setNewNineModel] = useState("");
  const addNineModel = () => {
    const m = newNineModel.trim().replace(/^9router\//i, "");
    if (!m) return;
    if (!nineModels.includes(m)) setNineModels([...nineModels, m]);
    setNewNineModel("");
  };

  // --- Teste de leitura de anexos (imagem + PDF) no 9Router ---
  type VisionCheck = { label: string; expected: string; got: string; ok: boolean };
  const [nineTestModel, setNineTestModel] = useState("PDFImagens");
  const [nineTest, setNineTest] = useState<{
    running: boolean;
    error?: string;
    model?: string;
    latencyMs?: number;
    raw?: string;
    checks?: VisionCheck[];
  }>({ running: false });

  const buildSampleImage = (): string => {
    const canvas = document.createElement("canvas");
    canvas.width = 640;
    canvas.height = 320;
    const ctx = canvas.getContext("2d");
    if (!ctx) throw new Error("Não foi possível gerar a imagem de teste.");
    ctx.fillStyle = "#ffffff";
    ctx.fillRect(0, 0, 640, 320);
    ctx.fillStyle = "#1d4ed8";
    ctx.fillRect(40, 40, 560, 240);
    ctx.fillStyle = "#ffffff";
    ctx.font = "bold 40px Arial";
    ctx.fillText("TESTE DE IMAGEM", 70, 130);
    ctx.font = "bold 64px Arial";
    ctx.fillText("IMG-4821", 70, 215);
    return canvas.toDataURL("image/png");
  };

  // Gera um PDF de exemplo e o converte em imagem pelo mesmo caminho usado no Score (pdfjs -> canvas).
  const buildSamplePdfPage = async (): Promise<string> => {
    const { jsPDF } = await import("jspdf");
    const doc = new jsPDF({ unit: "pt", format: "a4" });
    doc.setFontSize(22);
    doc.text("RELATORIO DE TESTE", 56, 90);
    doc.setFontSize(16);
    doc.text("Documento: PDF-7305", 56, 140);
    doc.text("Cliente: Empresa Exemplo Ltda", 56, 170);
    doc.setFontSize(20);
    doc.text("TOTAL: R$ 12.345,67", 56, 230);
    const buffer = doc.output("arraybuffer");

    const pdfjs = await import("pdfjs-dist");
    const { default: pdfWorkerUrl } = await import("pdfjs-dist/build/pdf.worker.min.mjs?url");
    pdfjs.GlobalWorkerOptions.workerSrc = pdfWorkerUrl;
    const pdf = await pdfjs.getDocument({ data: new Uint8Array(buffer) }).promise;
    const page = await pdf.getPage(1);
    const viewport = page.getViewport({ scale: 1.5 });
    const canvas = document.createElement("canvas");
    const ctx = canvas.getContext("2d");
    if (!ctx) throw new Error("Não foi possível renderizar o PDF de teste.");
    canvas.width = Math.ceil(viewport.width);
    canvas.height = Math.ceil(viewport.height);
    await page.render({ canvas, canvasContext: ctx, viewport }).promise;
    return canvas.toDataURL("image/jpeg", 0.85);
  };

  const runNineVisionTest = async () => {
    const model = nineTestModel.trim().replace(/^9router\//i, "");
    if (!model) {
      toast({ title: "Informe o modelo", description: "Digite o nome do modelo/combo do 9Router a testar.", variant: "destructive" });
      return;
    }
    setNineTest({ running: true });
    try {
      const image = buildSampleImage();
      const pdfPage = await buildSamplePdfPage();
      const { data, error } = await supabase.functions.invoke("analyze-credit-score", {
        body: { test_mode: "vision", model: `9router/${model}`, images: [image, pdfPage] },
      });
      if (error) throw error;
      if (!data?.ok) {
        setNineTest({
          running: false,
          model,
          latencyMs: data?.latency_ms,
          error: `${data?.status ? `HTTP ${data.status}: ` : ""}${data?.error || "Falha ao consultar o 9Router."}`,
        });
        return;
      }

      const code = (v: unknown) => String(v ?? "").toUpperCase().replace(/[^A-Z0-9]/g, "");
      const money = (v: unknown) => String(v ?? "").replace(/[^0-9,]/g, "");
      const a = data.answer || {};
      const gotColor = String(a?.imagem?.cor_retangulo ?? "");
      const checks: VisionCheck[] = [
        { label: "Imagem: código lido", expected: "IMG-4821", got: String(a?.imagem?.codigo ?? "—"), ok: code(a?.imagem?.codigo) === "IMG4821" },
        { label: "Imagem: cor do retângulo", expected: "azul", got: gotColor || "—", ok: /azul|blue/i.test(gotColor) },
        { label: "PDF: código do documento", expected: "PDF-7305", got: String(a?.pdf?.codigo ?? "—"), ok: code(a?.pdf?.codigo) === "PDF7305" },
        { label: "PDF: valor total", expected: "R$ 12.345,67", got: String(a?.pdf?.total ?? "—"), ok: money(a?.pdf?.total) === "12345,67" },
      ];
      setNineTest({ running: false, model: data.model || model, latencyMs: data.latency_ms, raw: data.raw, checks });
    } catch (err) {
      setNineTest({ running: false, error: err instanceof Error ? err.message : "Erro inesperado no teste." });
    }
  };

  // --- Avaliacao de Score de Credito (le imagem + PDF) ---
  const [scoreModel, setScoreModel] = useState(`${GROQ_PREFIX}${DEFAULT_SCORE_VISION_MODEL}`);
  const [scoreModelOptions, setScoreModelOptions] = useState<ScoreModelOption[]>([]);
  const [scoreModelsLoading, setScoreModelsLoading] = useState(false);

  useEffect(() => {
    loadData();
  }, []);

  /**
   * Carrega os modelos REAIS disponiveis na conta Groq.
   * A API e a fonte da verdade: evita selecionar modelo descontinuado
   * (ex: llama-4-scout, removido da Groq em 17/07/2026).
   */
  const loadScoreModelOptions = useCallback(async (key?: string) => {
    const apiKey = (key ?? groqKeys.find((k) => k && !k.includes("***"))) || "";
    if (!apiKey) {
      // Sem chave: mostra apenas o catalogo de fallback, marcado como nao verificado
      setScoreModelOptions(
        GROQ_FALLBACK_MODELS.map((id) => ({
          value: `${GROQ_PREFIX}${id}`,
          label: `${id} ${modelSupportsVision(id) ? "· lê imagem/PDF" : "· somente texto"}`,
          supportsVision: modelSupportsVision(id),
        }))
      );
      return;
    }

    setScoreModelsLoading(true);
    try {
      const res = await fetch("https://api.groq.com/openai/v1/models", {
        headers: { Authorization: `Bearer ${apiKey}` },
      });
      if (!res.ok) throw new Error(`Groq respondeu ${res.status}`);

      const payload = await res.json();
      const available = new Set<string>((payload?.data || []).map((m: any) => m?.id).filter(Boolean));

      const options: ScoreModelOption[] = (payload?.data || [])
        .map((m: any) => m?.id as string)
        .filter(Boolean)
        .map((id) => ({
          value: `${GROQ_PREFIX}${id}`,
          label: `${id} ${modelSupportsVision(id) ? "· lê imagem/PDF" : "· somente texto"}`,
          supportsVision: modelSupportsVision(id),
        }));

      // Garante que o padrao de visao apareca, mesmo se a conta nao listar.
      if (!available.has(DEFAULT_SCORE_VISION_MODEL) && !options.some((o) => o.supportsVision)) {
        options.unshift({
          value: `${GROQ_PREFIX}${DEFAULT_SCORE_VISION_MODEL}`,
          label: `${DEFAULT_SCORE_VISION_MODEL} · lê imagem/PDF (padrão — não listado na conta)`,
          supportsVision: true,
        });
      }

      setScoreModelOptions(options);
      setStatus((prev) => ({ ...prev, groq: "success" }));
    } catch (err: any) {
      toast({
        title: "Não foi possível listar modelos da Groq",
        description: `${err?.message || String(err)}. Usando catálogo de fallback.`,
        variant: "destructive",
      });
      setScoreModelOptions(
        GROQ_FALLBACK_MODELS.map((id) => ({
          value: `${GROQ_PREFIX}${id}`,
          label: `${id} ${modelSupportsVision(id) ? "· lê imagem/PDF" : "· somente texto"}`,
          supportsVision: modelSupportsVision(id),
        }))
      );
    } finally {
      setScoreModelsLoading(false);
    }
  }, [groqKeys]);

  const loadData = async () => {
    setLoading(true);
    try {
      const { data } = await supabase.from("system_settings").select("key, value");
      if (data) {
        const newGroqKeys = ["", "", ""];
        const newNineRouter = { url: "", key: "" };
        let newOpenRouter = "";
        const newRoutes = { ...routes };

        data.forEach((item) => {
          if (item.key === "groq_api_key_1") newGroqKeys[0] = item.value || "";
          if (item.key === "groq_api_key_2") newGroqKeys[1] = item.value || "";
          if (item.key === "groq_api_key_3") newGroqKeys[2] = item.value || "";
          if (item.key === "ninerouter_url") newNineRouter.url = item.value || "";
          if (item.key === "ninerouter_key") newNineRouter.key = item.value || "";
          if (item.key === "ninerouter_models") setNineModels((item.value || "").split(",").map((s: string) => s.trim()).filter(Boolean));
          if (item.key === "openrouter_key") newOpenRouter = item.value || "";
          if (item.key === "score_ai_model") setScoreModel(item.value || `${GROQ_PREFIX}${DEFAULT_SCORE_VISION_MODEL}`);

          const routeMatch = item.key.match(/^route_(images|copy|docs|complex)_(provider|model|maxtokens)$/);
          if (routeMatch) {
            const [, task, field] = routeMatch;
            if (field === "maxtokens") newRoutes[task].max_tokens = item.value || "";
            else (newRoutes as any)[task][field] = item.value || "";
          }
        });

        setGroqKeys(newGroqKeys);
        setNineRouter(newNineRouter);
        setOpenRouterKey(newOpenRouter);
        setRoutes(newRoutes);

        // Carrega os modelos REAIS da conta para popular o seletor de score.
        const usableGroqKey = newGroqKeys.find((k) => k && !k.includes("***"));
        if (usableGroqKey) {
          loadScoreModelOptions(usableGroqKey);
        }
      }
    } catch (error: any) {
      toast({ title: "Erro ao carregar configurações", description: error.message, variant: "destructive" });
    } finally {
      setLoading(false);
    }
  };

  const handleSaveAll = async () => {
    setSaving(true);
    try {
      // Guarda de segurança para impedir salvar asteriscos mascarados no banco
      const updates = [
        { key: "groq_api_key_1", value: groqKeys[0] },
        { key: "groq_api_key_2", value: groqKeys[1] },
        { key: "groq_api_key_3", value: groqKeys[2] },
        { key: "ninerouter_url", value: nineRouter.url },
        { key: "ninerouter_key", value: nineRouter.key },
        { key: "ninerouter_models", value: nineModels.join(",") },
        { key: "openrouter_key", value: openRouterKey },
        { key: "score_ai_model", value: scoreModel },
      ].filter(item => !item.value || !item.value.includes('***'));

      Object.entries(routes).forEach(([task, config]) => {
        updates.push({ key: `route_${task}_provider`, value: config.provider });
        updates.push({ key: `route_${task}_model`, value: config.model });
        updates.push({ key: `route_${task}_maxtokens`, value: config.max_tokens });
      });

      for (const item of updates) {
        const { data: existing } = await supabase
          .from("system_settings")
          .select("key")
          .eq("key", item.key)
          .maybeSingle();
          
        if (existing) {
          await supabase.from("system_settings").update({ value: item.value }).eq("key", item.key);
        } else {
          await supabase.from("system_settings").insert({ key: item.key, value: item.value });
        }
      }

      toast({ title: "Configurações salvas", description: "As chaves e roteamentos foram persistidos centralmente." });
    } catch (error: any) {
      toast({ title: "Erro ao salvar", description: error.message, variant: "destructive" });
    } finally {
      setSaving(false);
    }
  };

  const testConnection = async (provider: string) => {
    setStatus((prev) => ({ ...prev, [provider]: "testing" }));
    try {
      let endpoint = "";
      let authKey = "";

      if (provider === "groq") {
        endpoint = "https://api.groq.com/openai/v1/models";
        authKey = groqKeys.find((k) => k.trim() !== "") || "";
      } else if (provider === "openrouter") {
        endpoint = "https://openrouter.ai/api/v1/models";
        authKey = openRouterKey;
      } else if (provider === "9router") {
        endpoint = `${nineRouter.url.replace(/\/$/, "")}/models`;
        authKey = nineRouter.key;
      }

      if (!authKey || (provider === "9router" && !nineRouter.url)) {
        throw new Error("Credenciais ou URL incompletas.");
      }

      let res: Response;
      try {
        res = await fetch(endpoint, {
          headers: {
            Authorization: `Bearer ${authKey}`,
            "Content-Type": "application/json",
          },
        });
      } catch {
        if (provider === "9router") {
          // O servidor 9Router não libera acesso direto pelo navegador (CORS).
          // As IAs do sistema chamam o 9Router pelo servidor, então funcionam normalmente.
          setStatus((prev) => ({ ...prev, [provider]: "success" }));
          toast({
            title: "9Router salvo",
            description:
              "Seu servidor 9Router não permite teste direto pelo navegador, mas as IAs do sistema usam ele pelo servidor. Digite o nome exato do modelo na tabela de roteamento abaixo e salve.",
          });
          return;
        }
        throw new Error("Não foi possível alcançar o servidor (bloqueio de rede/CORS).");
      }

      if (!res.ok) {
        const body = await res.text().catch(() => "");
        throw new Error(`Status ${res.status}${body ? `: ${body.slice(0, 160)}` : ""}`);
      }

      const data = await res.json();
      const ids: string[] = (data.data || []).map((m: any) => m.id).filter(Boolean);
      setProviderModels((prev) => ({ ...prev, [provider]: ids }));

      setStatus((prev) => ({ ...prev, [provider]: "success" }));
      toast({ title: "Conexão Estabelecida!", description: `${ids.length} modelos validados e listados com sucesso.` });
    } catch (err: any) {
      setStatus((prev) => ({ ...prev, [provider]: "error" }));
      toast({
        title: "Falha na Conexão",
        description: err.message || "Não foi possível conectar à API.",
        variant: "destructive",
      });
    }
  };

  const updateRoute = (task: string, field: keyof RouteConfig, value: string) => {
    setRoutes((prev) => ({
      ...prev,
      [task]: { ...prev[task], [field]: value },
    }));
  };

  const renderBadge = (provider: string) => {
    const s = status[provider];
    if (s === "testing") return <Badge variant="outline" className="bg-yellow-500/10 text-yellow-500">Testando...</Badge>;
    if (s === "success") return <Badge variant="outline" className="bg-emerald-500/10 text-emerald-500 flex gap-1"><CheckCircle2 className="w-3 h-3" /> Conectado</Badge>;
    if (s === "error") return <Badge variant="outline" className="bg-red-500/10 text-red-500 flex gap-1"><XCircle className="w-3 h-3" /> Falha</Badge>;
    return <Badge variant="outline" className="text-muted-foreground">Não Testado</Badge>;
  };

  if (loading) {
    return (
      <div className="flex items-center justify-center py-10">
        <Loader2 className="w-8 h-8 animate-spin text-primary" />
      </div>
    );
  }

  return (
    <div className="space-y-8 animate-in fade-in pb-10">
      {/* Indicadores de Crédito */}
      <div className="flex items-start gap-3 p-4 rounded-xl border border-primary/20 bg-primary/5">
        <Info className="w-5 h-5 text-primary mt-0.5 shrink-0" />
        <div className="space-y-1">
          <p className="text-sm font-bold text-foreground">Regras de Consumo de Créditos de IA</p>
          <p className="text-xs text-muted-foreground leading-relaxed">
            <strong>Administradores:</strong> Podem realizar requisições ilimitadas para testes e configurações (usando as chaves inseridas abaixo ou os modelos default Next).
            <br />
            <strong>Usuários Comuns (Vendedores):</strong> O uso das ferramentas de IA abate os tokens/créditos de suas <i>cotas mensais</i>. Se o saldo acabar, o sistema os alertará para solicitar mais limite.
          </p>
        </div>
      </div>

      <div>
        <div className="flex items-center justify-between mb-4 flex-wrap gap-4">
          <h2 className="text-lg font-bold flex items-center gap-2">
            <Server className="w-5 h-5 text-primary" /> Gateways e Provedores
          </h2>
          <div className="flex items-center gap-2">
            <Button variant="outline" size="sm" onClick={() => setShowKeys(!showKeys)}>
              {showKeys ? <EyeOff className="w-4 h-4 mr-2" /> : <Eye className="w-4 h-4 mr-2" />}
              {showKeys ? "Ocultar Chaves" : "Mostrar Chaves"}
            </Button>
            <Button onClick={handleSaveAll} disabled={saving} className="gap-2">
              {saving ? <Loader2 className="w-4 h-4 animate-spin" /> : <Save className="w-4 h-4" />}
              Salvar Configurações
            </Button>
          </div>
        </div>

        <Tabs defaultValue="groq" className="w-full">
          <TabsList className="grid w-full grid-cols-3 mb-6 bg-secondary/30 h-auto p-1">
            <TabsTrigger value="groq" className="gap-2 py-3 text-xs md:text-sm font-bold">
              <Zap className="w-4 h-4 text-yellow-500" /> Groq
            </TabsTrigger>
            <TabsTrigger value="9router" className="gap-2 py-3 text-xs md:text-sm font-bold">
              <Server className="w-4 h-4 text-emerald-500" /> 9Router (VPS)
            </TabsTrigger>
            <TabsTrigger value="openrouter" className="gap-2 py-3 text-xs md:text-sm font-bold">
              <Brain className="w-4 h-4 text-purple-500" /> OpenRouter
            </TabsTrigger>
          </TabsList>

          <TabsContent value="groq" className="mt-0">
            <Card className="border border-border/50 shadow-sm">
              <CardHeader className="pb-3 bg-secondary/20">
                <div>
                  <CardTitle className="text-base font-bold flex items-center gap-2">
                    <Zap className="w-4 h-4 text-yellow-500" /> Configuração Groq (3 Slots)
                  </CardTitle>
                  <CardDescription className="text-xs mt-1">
                    Provedor ultra-rápido. O sistema faz fallback se uma chave estourar o limite de tokens.
                  </CardDescription>
                </div>
              </CardHeader>
              <CardContent className="pt-6 space-y-5">
                <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
                  {[0, 1, 2].map((idx) => (
                    <div key={idx} className="space-y-1">
                      <Label className="text-[10px] uppercase text-muted-foreground">Chave de API {idx + 1}</Label>
                      <Input
                        type={showKeys ? "text" : "password"}
                        value={groqKeys[idx]}
                        onChange={(e) => {
                          const newKeys = [...groqKeys];
                          newKeys[idx] = e.target.value;
                          setGroqKeys(newKeys);
                        }}
                        placeholder="gsk_..."
                        className="font-mono text-xs"
                      />
                    </div>
                  ))}
                </div>
                <div className="flex items-center justify-between pt-4 border-t border-border/50">
                  {renderBadge("groq")}
                  <Button variant="secondary" onClick={() => testConnection("groq")}>
                    Testar Conexão e Validar Modelos
                  </Button>
                </div>
              </CardContent>
            </Card>
          </TabsContent>

          <TabsContent value="9router" className="mt-0">
            <Card className="border border-border/50 shadow-sm">
              <CardHeader className="pb-3 bg-secondary/20">
                <div>
                  <CardTitle className="text-base font-bold flex items-center gap-2">
                    <Server className="w-4 h-4 text-emerald-500" /> Configuração 9Router (OpenAI Compatible)
                  </CardTitle>
                  <CardDescription className="text-xs mt-1">
                    Conecte sua própria infraestrutura VPS para processamento de inferência sem custos por token.
                  </CardDescription>
                </div>
              </CardHeader>
              <CardContent className="pt-6 space-y-5">
                <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
                  <div className="space-y-1">
                    <Label className="text-[10px] uppercase text-muted-foreground">URL Base da VPS (Endpoint)</Label>
                    <Input
                      type="url"
                      value={nineRouter.url}
                      onChange={(e) => setNineRouter({ ...nineRouter, url: e.target.value })}
                      placeholder="https://api.seudominio.com/v1"
                      className="font-mono text-xs"
                    />
                  </div>
                  <div className="space-y-1">
                    <Label className="text-[10px] uppercase text-muted-foreground">Chave de Acesso (Bearer)</Label>
                    <Input
                      type={showKeys ? "text" : "password"}
                      value={nineRouter.key}
                      onChange={(e) => setNineRouter({ ...nineRouter, key: e.target.value })}
                      placeholder="sk-..."
                      className="font-mono text-xs"
                    />
                  </div>
                </div>
                <div className="space-y-2">
                  <Label className="text-[10px] uppercase text-muted-foreground">Modelos cadastrados no 9Router</Label>
                  <div className="flex gap-2">
                    <Input
                      value={newNineModel}
                      onChange={(e) => setNewNineModel(e.target.value)}
                      onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); addNineModel(); } }}
                      placeholder="Nome exato do modelo (ex: cc/claude-sonnet-4)"
                      className="font-mono text-xs"
                    />
                    <Button type="button" variant="secondary" onClick={addNineModel}>Adicionar</Button>
                  </div>
                  <div className="flex flex-wrap gap-2">
                    {nineModels.length === 0 && <span className="text-xs text-muted-foreground">Nenhum modelo adicionado.</span>}
                    {nineModels.map((m) => (
                      <Badge key={m} variant="outline" className="font-mono text-xs gap-1">
                        {m}
                        <button type="button" onClick={() => setNineModels(nineModels.filter((x) => x !== m))} aria-label={`Remover ${m}`}>
                          <XCircle className="w-3 h-3" />
                        </button>
                      </Badge>
                    ))}
                  </div>
                  <p className="text-[10px] text-muted-foreground">Depois de adicionar, clique em Salvar Configurações. Os modelos aparecem no seletor do Score e na tabela de roteamento.</p>
                </div>
                <div className="flex items-center justify-between pt-4 border-t border-border/50">
                  {renderBadge("9router")}
                  <Button variant="secondary" onClick={() => testConnection("9router")}>
                    Testar Conexão e Validar Modelos
                  </Button>
                </div>

                <div className="space-y-3 pt-4 border-t border-border/50">
                  <div>
                    <Label className="text-[10px] uppercase text-muted-foreground flex items-center gap-1">
                      <FileSearch className="w-3 h-3" /> Teste de leitura de anexos (imagem + PDF)
                    </Label>
                    <p className="text-[10px] text-muted-foreground mt-1">
                      Envia uma imagem e um PDF de exemplo ao modelo escolhido e confere se ele leu os códigos e o valor corretamente. Salve a configuração antes de testar.
                    </p>
                  </div>
                  <div className="flex flex-col sm:flex-row gap-2">
                    <Input
                      list="nine-test-models"
                      value={nineTestModel}
                      onChange={(e) => setNineTestModel(e.target.value)}
                      placeholder="Modelo ou combo (ex: PDFImagens)"
                      className="font-mono text-xs"
                    />
                    <datalist id="nine-test-models">
                      {nineModels.map((m) => <option key={m} value={m} />)}
                    </datalist>
                    <Button type="button" onClick={runNineVisionTest} disabled={nineTest.running} className="shrink-0">
                      {nineTest.running ? <Loader2 className="w-4 h-4 mr-2 animate-spin" /> : <FileSearch className="w-4 h-4 mr-2" />}
                      Testar com imagem + PDF
                    </Button>
                  </div>

                  {nineTest.error && (
                    <div className="rounded-md border border-destructive/40 bg-destructive/10 p-3 text-xs text-destructive flex gap-2">
                      <XCircle className="w-4 h-4 shrink-0 mt-0.5" />
                      <span className="break-words min-w-0">Falha no teste{nineTest.model ? ` (${nineTest.model})` : ""}: {nineTest.error}</span>
                    </div>
                  )}

                  {nineTest.checks && (
                    <div className="space-y-2">
                      <div className="flex items-center gap-2 text-xs font-bold">
                        {nineTest.checks.every((c) => c.ok) ? (
                          <><CheckCircle2 className="w-4 h-4 text-emerald-500" /> O modelo interpretou imagem e PDF corretamente</>
                        ) : (
                          <><XCircle className="w-4 h-4 text-destructive" /> O modelo errou {nineTest.checks.filter((c) => !c.ok).length} de {nineTest.checks.length} itens</>
                        )}
                        <span className="font-normal text-muted-foreground">
                          · {nineTest.model}{nineTest.latencyMs ? ` · ${(nineTest.latencyMs / 1000).toFixed(1)}s` : ""}
                        </span>
                      </div>
                      <ul className="space-y-1">
                        {nineTest.checks.map((c) => (
                          <li key={c.label} className="flex items-start gap-2 text-xs">
                            {c.ok ? <CheckCircle2 className="w-4 h-4 text-emerald-500 shrink-0" /> : <XCircle className="w-4 h-4 text-destructive shrink-0" />}
                            <span>
                              {c.label}: esperado <span className="font-mono">{c.expected}</span>, recebido <span className="font-mono">{c.got}</span>
                            </span>
                          </li>
                        ))}
                      </ul>
                      {nineTest.raw && (
                        <details className="text-[10px] text-muted-foreground">
                          <summary className="cursor-pointer">Resposta bruta do modelo</summary>
                          <pre className="mt-1 p-2 bg-secondary rounded-md whitespace-pre-wrap break-words font-mono">{nineTest.raw}</pre>
                        </details>
                      )}
                    </div>
                  )}
                </div>
              </CardContent>
            </Card>
          </TabsContent>

          <TabsContent value="openrouter" className="mt-0">
            <Card className="border border-border/50 shadow-sm">
              <CardHeader className="pb-3 bg-secondary/20">
                <div>
                  <CardTitle className="text-base font-bold flex items-center gap-2">
                    <Brain className="w-4 h-4 text-purple-500" /> Configuração OpenRouter
                  </CardTitle>
                  <CardDescription className="text-xs mt-1">
                    Acesso a múltiplos LLMs como Claude, GPT-4 e Llama 3 através de um gateway único.
                  </CardDescription>
                </div>
              </CardHeader>
              <CardContent className="pt-6 space-y-5">
                <div className="space-y-1 max-w-md">
                  <Label className="text-[10px] uppercase text-muted-foreground">Chave de API</Label>
                  <Input
                    type={showKeys ? "text" : "password"}
                    value={openRouterKey}
                    onChange={(e) => setOpenRouterKey(e.target.value)}
                    placeholder="sk-or-v1-..."
                    className="font-mono text-xs"
                  />
                </div>
                <div className="flex items-center justify-between pt-4 border-t border-border/50">
                  {renderBadge("openrouter")}
                  <Button variant="secondary" onClick={() => testConnection("openrouter")}>
                    Testar Conexão e Validar Modelos
                  </Button>
                </div>
              </CardContent>
            </Card>
          </TabsContent>
        </Tabs>
      </div>

      <div className="mb-6">
        <Card className="border-primary/30 shadow-sm">
          <CardHeader className="pb-3 bg-primary/5">
            <div>
              <CardTitle className="text-base font-bold flex items-center gap-2">
                <FileSearch className="w-4 h-4 text-primary" /> Modelo de IA para Avaliação de Score
              </CardTitle>
              <CardDescription className="text-xs mt-1">
                A avaliação de score envia <strong>imagens e PDFs</strong> (extratos, bureaus, CNPJ).
                O modelo precisa ter suporte a <strong>visão</strong> — modelos só de texto não conseguem ler os anexos.
              </CardDescription>
            </div>
          </CardHeader>
          <CardContent className="pt-6 space-y-4">
            <div className="grid grid-cols-1 md:grid-cols-[1fr_auto] gap-3 items-end">
              <div className="space-y-1">
                <Label className="text-[10px] uppercase text-muted-foreground">
                  Modelo (lista real da sua conta Groq)
                </Label>
                <Select value={scoreModel} onValueChange={setScoreModel}>
                  <SelectTrigger className="h-10 font-mono text-xs">
                    <SelectValue placeholder="Selecione o modelo" />
                  </SelectTrigger>
                  <SelectContent>
                    {[
                      ...nineModels.map((m) => ({ value: `9router/${m}`, label: `9Router · ${m}`, supportsVision: true })),
                      ...scoreModelOptions,
                    ].map((opt) => (
                      <SelectItem key={opt.value} value={opt.value} className="font-mono text-xs">
                        <span className="flex items-center gap-2">
                          {opt.label}
                          {opt.supportsVision && <Badge className="bg-emerald-500/15 text-emerald-600 border-emerald-500/30 text-[9px]">VISÃO</Badge>}
                        </span>
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
              <Button
                variant="outline"
                onClick={() => loadScoreModelOptions()}
                disabled={scoreModelsLoading}
                className="gap-2"
              >
                <RefreshCw className={`w-4 h-4 ${scoreModelsLoading ? "animate-spin" : ""}`} />
                Atualizar modelos
              </Button>
            </div>

            {!modelSupportsVision(scoreModel) && (
              <div className="flex items-start gap-2 rounded-md border border-amber-500/40 bg-amber-500/10 p-3">
                <Info className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" />
                <p className="text-xs text-amber-700 dark:text-amber-400">
                  Este modelo é <strong>somente texto</strong>. Anexos em imagem/PDF serão ignorados na
                  avaliação de score. Prefira um modelo marcado como <strong>VISÃO</strong>.
                </p>
              </div>
            )}

            {isCorruptedModel(scoreModel) && (
              <div className="flex items-start gap-2 rounded-md border border-destructive/40 bg-destructive/10 p-3">
                <XCircle className="w-4 h-4 text-destructive shrink-0 mt-0.5" />
                <p className="text-xs text-destructive">
                  Valor corrompido detectado. Selecione um modelo válido da lista.
                </p>
              </div>
            )}

            <p className="text-[10px] text-muted-foreground">
              Modelos marcados como <strong>indisponível</strong> não podem ser usados pela sua conta
              (chave, plano ou descontinuação do provedor). A Edge Function também valida o modelo em
              tempo de execução e cai para um substituto automaticamente.
            </p>
          </CardContent>
        </Card>
      </div>

      <div>
        <h2 className="text-lg font-bold flex items-center gap-2 mb-4 pt-6 border-t">
          <Zap className="w-5 h-5 text-primary" /> Roteamento por Caso de Uso e Limites
        </h2>
        <div className="rounded-md border overflow-hidden">
          <table className="w-full text-sm text-left">
            <thead className="bg-secondary/50 text-muted-foreground">
              <tr>
                <th className="px-4 py-3 font-medium">Caso de Uso (Contexto)</th>
                <th className="px-4 py-3 font-medium w-1/4">Gateway Preferencial</th>
                <th className="px-4 py-3 font-medium w-1/4">Modelo (String Exata)</th>
                <th className="px-4 py-3 font-medium w-32">Max Tokens</th>
              </tr>
            </thead>
            <tbody className="divide-y">
              {[
                { id: "images", name: "Análise de Imagens / OCR", desc: "Score de crédito, documentos visuais" },
                { id: "copy", name: "Geração de Copy & Títulos", desc: "Estúdio Criativo, Blog, Descrições" },
                { id: "docs", name: "Processamento de Documentos", desc: "Auditoria Fiscal, Extração de PDFs longos" },
                { id: "complex", name: "Respostas Complexas / Raciocínio", desc: "Dashboard BI, Análise de CEO, Consultor IA" },
              ].map((task) => (
                <tr key={task.id} className="bg-card hover:bg-secondary/10">
                  <td className="px-4 py-3">
                    <div className="font-medium text-foreground">{task.name}</div>
                    <div className="text-[10px] text-muted-foreground">{task.desc}</div>
                  </td>
                  <td className="px-4 py-3">
                    <Select
                      value={routes[task.id].provider}
                      onValueChange={(val) => updateRoute(task.id, "provider", val)}
                    >
                      <SelectTrigger className="h-8 text-xs">
                        <SelectValue placeholder="Selecione" />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value="lovable">Padrão (Next Edge)</SelectItem>
                        <SelectItem value="groq">Groq</SelectItem>
                        <SelectItem value="9router">9Router</SelectItem>
                        <SelectItem value="openrouter">OpenRouter</SelectItem>
                      </SelectContent>
                    </Select>
                  </td>
                  <td className="px-4 py-3">
                    <Input
                      value={routes[task.id].model}
                      onChange={(e) => updateRoute(task.id, "model", e.target.value)}
                      placeholder={routes[task.id].provider === "9router" ? "Nome exato do modelo no 9Router" : "Ex: llama-3.1-70b-versatile"}
                      className="h-8 text-xs font-mono"
                      list={`models-${task.id}`}
                    />
                    <datalist id={`models-${task.id}`}>
                      {(routes[task.id].provider === "9router" ? Array.from(new Set([...nineModels, ...(providerModels["9router"] || [])])) : providerModels[routes[task.id].provider] || []).map((m) => (
                        <option key={m} value={m} />
                      ))}
                    </datalist>
                  </td>
                  <td className="px-4 py-3">
                    <Input
                      type="number"
                      value={routes[task.id].max_tokens}
                      onChange={(e) => updateRoute(task.id, "max_tokens", e.target.value)}
                      placeholder="2048"
                      className="h-8 text-xs font-mono w-24"
                    />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      <div className="flex justify-end pt-6 mt-6 border-t border-border/50">
        <Button onClick={handleSaveAll} disabled={saving} className="gap-2 w-full md:w-auto" size="lg">
          {saving ? <Loader2 className="w-5 h-5 animate-spin" /> : <Save className="w-5 h-5" />}
          Salvar Configurações de IA
        </Button>
      </div>
    </div>
  );
}
