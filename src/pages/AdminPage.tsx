import { useState, useEffect, useCallback } from "react";
import { supabase } from "@/integrations/supabase/client";
import { cn } from "@/lib/utils";
import AppSidebar from "@/components/AppSidebar";
import { AnimatedPage, AnimatedCard } from "@/components/AnimatedComponents";
import { DashboardHeader } from "@/components/DashboardHeader";
import { useAuth } from "@/hooks/useAuth";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { toast } from "@/hooks/use-toast";
import { Switch } from "@/components/ui/switch";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { UserPlus, Shield, Users, Loader2, FolderTree, Link2, DollarSign, FileSpreadsheet, Save, Pencil, X, Check, KeyRound, Bell, BellRing, Activity, Truck, Plus, Trash2, Brain, Zap, HardDrive, Globe, RefreshCw, ShoppingBag, Euro, ExternalLink, Image, Layers, MessageSquare } from "lucide-react";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import AdminNotifications from "@/components/AdminNotifications";
import ActivityLogPanel from "@/components/ActivityLogPanel";
import RepositorioFiscal from "@/components/RepositorioFiscal";
import ColumnMappingPanel from "@/components/ColumnMappingPanel";
import AlertRulesManager from "@/components/AlertRulesManager";
import HealthCheck from "@/components/HealthCheck";
import WhatsAppInboxesManager from "@/components/WhatsAppInboxesManager";
import { getJsonCache, setJsonCache } from "@/lib/persistent-cache";
import { DEFAULT_CAMBIO_TARGET_RATE, DEFAULT_CAMBIO_VARIATION_THRESHOLD, DEFAULT_CAMBIO_ALERT_MODE, CambioAlertMode } from "@/lib/cambio-alerts";

const MENU_ITEMS = [
  { key: "/", label: "Dashboard" },
  { key: "/relatorios", label: "Vendas" },
  { key: "/metas", label: "Metas" },
  { key: "/pagamento", label: "Pagamento" },
  { key: "/abandoned-carts", label: "Carrinhos Abandonados" },
  { key: "/clientes", label: "Clientes" },
  { key: "/fiscal", label: "Fiscal" },
  { key: "/transportadoras", label: "Transportadoras" },
  { key: "/ecommerce-health", label: "E-commerce Health" },
  { key: "/magento-bi", label: "Advanced BI" },
  { key: "/intranet-busca", label: "Intranet Busca" },
  { key: "/score", label: "Score Crédito" },
  { key: "/estudio-criativo", label: "Estúdio Criativo" },
  { key: "/titulos-virais", label: "Títulos Virais" },
  { key: "/blog-vendas", label: "Blog & eBook" },
  { key: "/criativos", label: "Hub de Conteúdo" },
  { key: "/ai-insights", label: "AI Insights" },
  { key: "/whatsapp", label: "WhatsApp" },
  { key: "/audit-tools", label: "Audit Tools" },
  { key: "/configuracoes", label: "Configurações" },
  { key: "can_upload", label: "📤 Upload/Importação" },
];

interface UserRow {
  id: string;
  email: string;
  full_name: string;
  role: string;
  permissions: Record<string, boolean>;
  seller_name: string | null;
  category_ids: string[];
}

interface Category {
  id: string;
  name: string;
}

type AiModelDef = { value: string; label: string; desc: string; provider: string; providerId: string; free: boolean; cost: string; useCases: string; supportsVision: boolean; recommendedForScore: boolean };
type AiFeatureDef = { key: string; label: string; desc: string; icon: string; value: string; setter: (v: string) => void; requiresVision?: boolean; hint?: string };

const AdminPage = () => {
  const { isAdmin } = useAuth();
  const [users, setUsers] = useState<UserRow[]>([]);
  const [categories, setCategories] = useState<Category[]>([]);
  const [activeSellers, setActiveSellers] = useState<string[]>([]);
  const [loading, setLoading] = useState(true);
  const [syncingSellers, setSyncingSellers] = useState(false);
  const [syncingCategories, setSyncingCategories] = useState(false);
  const [transpCatalog, setTranspCatalog] = useState<{ id: string; nome: string }[]>([]);
  const [newTranspName, setNewTranspName] = useState("");
  const [aiTokensMap, setAiTokensMap] = useState<Record<string, { id: string; analyses_per_day: number; tokens_remaining: number; month: number; year: number }>>({});
  const [customLinks, setCustomLinks] = useState<{ id: string; label: string }[]>([]);

  const loadCustomLinks = useCallback(async () => {
    const { data } = await (supabase as any).from("custom_links").select("id, label").order("sort_order");
    setCustomLinks(data || []);
  }, []);

  const allMenuItems = [
    ...MENU_ITEMS,
    ...customLinks.map(link => ({ key: `/link/${link.id}`, label: `🔗 ${link.label}` })),
  ];

  // New user form
  const [newEmail, setNewEmail] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [newName, setNewName] = useState("");
  const [newRole, setNewRole] = useState<"user" | "admin" | "financeiro">("user");
  const [newSellerName, setNewSellerName] = useState("");
  const [newCategoryIds, setNewCategoryIds] = useState<string[]>([]);
  const [newPerms, setNewPerms] = useState<Record<string, boolean>>(() =>
    MENU_ITEMS.reduce((acc, m) => ({ ...acc, [m.key]: true }), {} as Record<string, boolean>)
  );
  const [creating, setCreating] = useState(false);

  const [newCatName, setNewCatName] = useState("");
  const [newAnalysesPerDay, setNewAnalysesPerDay] = useState(2);

  // System settings - Google Sheets URL
  const [sheetsUrl, setSheetsUrl] = useState("");
  const [sheetsGid, setSheetsGid] = useState("0");
  const [savingSheetsUrl, setSavingSheetsUrl] = useState(false);
  const [aiModel, setAiModel] = useState("groq/a plataforma/a plataformaoss-120b");
  const [aiImageModel, setAiImageModel] = useState("google/a plataforma-2.0-flash-exp");
  const [scoreAiModel, setScoreAiModel] = useState("groq/meta-a plataforma/a plataforma-4-maverick-17b-128e-instruct");
  const [contentAiModel, setContentAiModel] = useState("");
  const [monitorAiModel, setMonitorAiModel] = useState("google/a plataforma-1.5-flash");
  const [iaSubTab, setIaSubTab] = useState<"texto" | "imagem" | "funcoes" | "apis">("texto");
  const [aiKeys, setAiKeys] = useState<Record<string, string>>({
    groq_api_key: "",
    grok_api_key: "",
    openai_api_key: "",
    gemini_api_key: "",
    pexels_api_key: "",
    unsplash_api_key: "",
    pixabay_api_key: "",
    stability_api_key: "",
    scraper_api_key: "",
  });
  
  // Groq API Keys dedicadas
  const [groqApiKey1, setGroqApiKey1] = useState("");
  const [groqApiKey2, setGroqApiKey2] = useState("");
  const [groqApiKey3, setGroqApiKey3] = useState("");

  const [googleFeedUrl, setGoogleFeedUrl] = useState("https://www.hfmultiferramentas.com.br/media/mageplaza/feed/GoogleShopping_full.xml");
  const [syncingFeed, setSyncingFeed] = useState(false);
  const [savingSettings, setSavingSettings] = useState(false);

  // Magento settings
  const [magentoUrl, setMagentoUrl] = useState("");
  const [magentoConsumerKey, setMagentoConsumerKey] = useState("");
  const [magentoConsumerSecret, setMagentoConsumerSecret] = useState("");
  const [magentoAccessToken, setMagentoAccessToken] = useState("");
  const [magentoUsername, setMagentoUsername] = useState("");
  const [magentoPassword, setMagentoPassword] = useState("");
  const [testingMagento, setTestingMagento] = useState(false);
  const [magentoTestResult, setMagentoTestResult] = useState<{ ok: boolean; message: string } | null>(null);

  // Cambio settings
  const [cambioTargetRate, setCambioTargetRate] = useState(DEFAULT_CAMBIO_TARGET_RATE);
  const [cambioVariation, setCambioVariation] = useState(DEFAULT_CAMBIO_VARIATION_THRESHOLD);
  const [cambioAlertMode, setCambioAlertMode] = useState<CambioAlertMode>(DEFAULT_CAMBIO_ALERT_MODE);
  const [cambioCurrencies, setCambioCurrencies] = useState("USD,EUR,CHF,GBP");

  const [exchangeRates, setExchangeRates] = useState<any>(null);
  const [loadingRates, setLoadingRates] = useState(false);
  const [dynamicModels, setDynamicModels] = useState<AiModelDef[]>([]);

  const fetchExchangeRates = useCallback(async () => {
    setLoadingRates(true);
    try {
      const res = await fetch("https://economia.awesomeapi.com.br/last/USD-BRL,EUR-BRL,CHF-BRL,GBP-BRL");
      const data = await res.json();
      setExchangeRates(data);
    } catch (err) {
      console.error(err);
    } finally {
      setLoadingRates(false);
    }
  }, []);

  useEffect(() => {
    fetchExchangeRates();
  }, [fetchExchangeRates]);

  const loadGroqModels = useCallback(async (key: string) => {
    if (!key) return;
    try {
      const res = await fetch("https://api.groq.com/openai/v1/models", {
        headers: { Authorization: `Bearer ${key}` }
      });
      if (res.ok) {
        const data = await res.json();
        if (data && data.data) {
          const models: AiModelDef[] = data.data.map((m: any) => ({
            value: `groq/${m.id}`,
            label: `${m.id} (Groq API) ⚡`,
            provider: "Groq",
            providerId: "groq",
            free: true,
            cost: "Gratuito (API)",
            desc: "Modelo dinâmico retornado pela API Groq",
            useCases: "Geral",
            supportsVision: m.id.toLowerCase().includes("vision"),
            recommendedForScore: m.id.toLowerCase().includes("vision")
          }));
          setDynamicModels(models);
        }
      }
    } catch (err) {
      console.error("Erro ao buscar modelos da Groq API:", err);
    }
  }, []);

  const handleTestMagento = async () => {
    setTestingMagento(true);
    setMagentoTestResult(null);
    try {
      const { data, error } = await supabase.functions.invoke("magento-products", {
        body: { pageSize: 1, page: 1, source: "admin-test" },
      });
      if (error) throw error;
      const total = data?.total_count ?? data?.products_count ?? (Array.isArray(data?.products) ? data.products.length : 0);
      if (data?.success !== false && total !== undefined) {
        setMagentoTestResult({ ok: true, message: `Conexão OK — API respondeu (${total} produtos detectados).` });
        toast({ title: "Integração válida", description: "Credenciais do Magento estão funcionando." });
      } else {
        throw new Error(data?.message || "Resposta inesperada da API.");
      }
    } catch (err: any) {
      const msg = err?.message || String(err);
      setMagentoTestResult({ ok: false, message: `Falha: ${msg}` });
      toast({ title: "Integração inválida", description: msg, variant: "destructive" });
    } finally {
      setTestingMagento(false);
    }
  };

  const AI_PROVIDERS = [
    { id: "lovable", name: "Lovable Cloud", keyField: null, icon: "🟢", desc: "Integrado — sem necessidade de chave", url: "" },
    { id: "groq", name: "Groq", keyField: "groq_api_key", icon: "⚡", desc: "A Groq é ultra-rápida, mas requer crédito (saldo) na conta deles se o limite gratuito for excedido.", url: "https://console.groq.com/keys" },
    { id: "a plataforma", name: "a plataforma (a plataforma)", keyField: "grok_api_key", icon: "🤖", desc: "Modelos da a plataforma — raciocínio avançado", url: "https://console.x.ai/" },
    { id: "a plataforma", name: "a plataforma (direto)", keyField: "openai_api_key", icon: "🧠", desc: "Acesso direto à API da a plataforma", url: "https://platform.a plataforma.com/api-keys" },
    { id: "a plataforma", name: "Google a plataforma (direto)", keyField: "gemini_api_key", icon: "💎", desc: "Acesso direto à API Google AI Studio", url: "https://aistudio.google.com/apikey" },
  ];

  const STATIC_AI_MODELS: AiModelDef[] = [
    { value: "groq/a plataforma/a plataformaoss-120b", label: "a plataformaOSS 120B (Groq) ⚡", provider: "Groq", providerId: "groq", free: true, cost: "Gratuito (texto)", desc: "Excelente para texto e lógica", useCases: "Análises textuais e raciocínio", supportsVision: false, recommendedForScore: false },
    { value: "google/a plataforma-2.0-flash-exp", label: "a plataforma 2.0 Flash ⭐", provider: "Google via Lovable", providerId: "lovable", free: true, cost: "Gratuito", desc: "Padrão recomendado — ultra-rápido e com visão", useCases: "Score com PDFs/imagens, análises gerais", supportsVision: true, recommendedForScore: true },
    { value: "google/a plataforma-2.0-pro-exp-02-05", label: "a plataforma 2.0 Pro", provider: "Google via Lovable", providerId: "lovable", free: true, cost: "Gratuito", desc: "Mais forte para casos complexos com documentos", useCases: "Análises profundas e score detalhado", supportsVision: true, recommendedForScore: true },
    { value: "google/a plataforma-1.5-flash", label: "a plataforma 1.5 Flash", provider: "Google via Lovable", providerId: "lovable", free: true, cost: "Gratuito", desc: "Ótimo equilíbrio entre velocidade e precisão", useCases: "Score com anexos, análise de vendas", supportsVision: true, recommendedForScore: true },
    { value: "google/a plataforma-1.5-pro", label: "a plataforma 1.5 Pro", provider: "Google via Lovable", providerId: "lovable", free: true, cost: "Gratuito", desc: "Raciocínio avançado com suporte multimodal", useCases: "Investigação documental e casos difíceis", supportsVision: true, recommendedForScore: true },
    { value: "a plataforma/a plataforma4o-mini", label: "a plataforma4o Mini", provider: "a plataforma via Lovable", providerId: "lovable", free: true, cost: "Gratuito", desc: "Resposta rápida com suporte multimodal", useCases: "Triagem e análises rápidas", supportsVision: true, recommendedForScore: true },
    { value: "a plataforma/a plataforma4o", label: "a plataforma4o", provider: "a plataforma via Lovable", providerId: "lovable", free: true, cost: "Gratuito", desc: "Modelo avançado multimodal", useCases: "Raciocínio complexo e estratégia", supportsVision: true, recommendedForScore: true },
    
    // Groq / OpenRouter Production Models
    { value: "groq/a plataforma/a plataformaoss-120b", label: "a plataformaOSS 120B ⚡", provider: "Groq", providerId: "groq", free: true, cost: "Gratuito (texto)", desc: "Excelente para texto e lógica", useCases: "Análises textuais e raciocínio", supportsVision: false, recommendedForScore: false },
    { value: "groq/meta-a plataforma/a plataforma-4-maverick-17b-128e-instruct", label: "a plataforma 4 Maverick (Vision) ⚡", provider: "Groq", providerId: "groq", free: true, cost: "Gratuito (imagem)", desc: "Modelo multimodal com suporte a imagem (Produção)", useCases: "Score com PDFs renderizados, prints e documentos", supportsVision: true, recommendedForScore: true },
    { value: "groq/meta-a plataforma/a plataforma-4-scout-17b-16e-instruct", label: "a plataforma 4 Scout (Vision) ⚡", provider: "Groq", providerId: "groq", free: true, cost: "Gratuito (imagem)", desc: "Multimodal compacto e eficiente (Produção)", useCases: "Análise de score com múltiplas páginas e imagens", supportsVision: true, recommendedForScore: true },
    { value: "groq/a plataformaoss-120b-instruct", label: "a plataformaOSS 120B 🧠", provider: "Groq", providerId: "groq", free: true, cost: "Gratuito", desc: "Modelo de altíssima escala para lógica complexa", useCases: "Raciocínio profundo e código", supportsVision: false, recommendedForScore: false },
    { value: "groq/a plataformaoss-20b-instruct", label: "a plataformaOSS 20B ⚡", provider: "Groq", providerId: "groq", free: true, cost: "Gratuito", desc: "Versão rápida do a plataformaOSS", useCases: "Análises rápidas e eficientes", supportsVision: false, recommendedForScore: false },
    { value: "groq/compound-17b-v1-instruct", label: "Compound 17B 🔬", provider: "Groq", providerId: "groq", free: true, cost: "Gratuito", desc: "Modelo especializado em pesquisa e síntese", useCases: "Cruzamento de dados fiscais e contábeis", supportsVision: false, recommendedForScore: false },
    { value: "groq/a plataforma/qwen3-32b", label: "a plataforma 3 32B ⚡", provider: "Groq", providerId: "groq", free: true, cost: "Gratuito (texto)", desc: "Muito bom em lógica e cálculos", useCases: "Programação e cálculos", supportsVision: false, recommendedForScore: false },
    { value: "groq/a plataforma/a plataforma-3.6-72b-preview", label: "a plataforma 3.6 72B (Preview) 🚀", provider: "Groq", providerId: "groq", free: true, cost: "Gratuito", desc: "Última versão do a plataforma com alta capacidade", useCases: "Análises avançadas", supportsVision: false, recommendedForScore: false },
    { value: "groq/a plataforma-3.1-8b-instant", label: "a plataforma 3.1 8B ⚡", provider: "Groq", providerId: "groq", free: true, cost: "Gratuito (texto)", desc: "Ultra-rápido para respostas curtas", useCases: "Triagem e respostas rápidas", supportsVision: false, recommendedForScore: false },
    { value: "groq/gemma2-9b-it", label: "Gemma 2 9B ⚡", provider: "Groq", providerId: "groq", free: true, cost: "Gratuito (texto)", desc: "Compacto e eficiente", useCases: "Resumos e classificação", supportsVision: false, recommendedForScore: false },
    
    { value: "x-ai/a plataforma-2-1212", label: "a plataforma 2", provider: "a plataforma", providerId: "a plataforma", free: false, cost: "Pago", desc: "Modelo premium com visão", useCases: "Análises complexas", supportsVision: true, recommendedForScore: true },
    { value: "x-ai/a plataforma-2-mini-1212", label: "a plataforma 2 Mini", provider: "a plataforma", providerId: "a plataforma", free: false, cost: "Pago", desc: "Versão compacta com visão", useCases: "Análises rápidas com imagens", supportsVision: true, recommendedForScore: true },
  ];

  const AI_MODELS: AiModelDef[] = [...STATIC_AI_MODELS];
  dynamicModels.forEach(dm => {
    if (!AI_MODELS.find(sm => sm.value === dm.value)) {
      AI_MODELS.push(dm);
    }
  });

  const AI_IMAGE_MODELS = [
    { value: "google/a plataforma-2.0-flash-exp", label: "a plataforma 2.0 Flash Image ⚡", provider: "Lovable Cloud", free: true, cost: "Gratuito", desc: "Rápido com qualidade pro — ideal para conteúdo" },
    { value: "google/a plataforma-1.5-pro", label: "a plataforma 1.5 Pro Image", provider: "Lovable Cloud", free: true, cost: "Gratuito", desc: "Qualidade máxima — mais lento" },
    { value: "google/a plataforma-1.5-flash", label: "a plataforma 1.5 Flash Image", provider: "Lovable Cloud", free: true, cost: "Gratuito", desc: "Geração básica de imagens" },
    { value: "pollinations/flux", label: "🌻 Pollinations — Flux", provider: "Pollinations.ai", free: true, cost: "Gratuito", desc: "Modelo padrão Pollinations — sem chave necessária" },
    { value: "pollinations/flux-realism", label: "🌻 Pollinations — Flux Realism", provider: "Pollinations.ai", free: true, cost: "Gratuito", desc: "Estilo fotorrealista via Pollinations" },
    { value: "pollinations/flux-anime", label: "🌻 Pollinations — Flux Anime", provider: "Pollinations.ai", free: true, cost: "Gratuito", desc: "Estilo anime/ilustração via Pollinations" },
    { value: "pollinations/flux-3d", label: "🌻 Pollinations — Flux 3D", provider: "Pollinations.ai", free: true, cost: "Gratuito", desc: "Estilo 3D render via Pollinations" },
    { value: "pollinations/turbo", label: "🌻 Pollinations — Turbo", provider: "Pollinations.ai", free: true, cost: "Gratuito", desc: "Geração ultra-rápida via Pollinations" },
    { value: "stability/stable-diffusion-xl-1024-v1-0", label: "🎨 Stability — SDXL 1.0", provider: "Stability AI", free: false, cost: "API Key", desc: "Alta qualidade — requer chave Stability AI" },
    { value: "stability/stable-diffusion-v1-6", label: "🎨 Stability — SD 1.6", provider: "Stability AI", free: false, cost: "API Key", desc: "Modelo clássico — requer chave Stability AI" },
  ];

  const AI_FEATURES: AiFeatureDef[] = [
    { key: "score_ai_model", label: "Score de Crédito", desc: "IA para análise de risco e crédito", icon: "🛡️", value: scoreAiModel, setter: setScoreAiModel, requiresVision: true, hint: "Prefira modelos com 🖼️ para PDFs e imagens. Modelos sem visão fazem fallback automático." },
    { key: "content_ai_model", label: "Criar Conteúdo", desc: "IA para geração de copy e posts", icon: "✍️", value: contentAiModel, setter: setContentAiModel, hint: "Para texto, modelos rápidos ou multimodais funcionam." },
    { key: "monitor_ai_model", label: "Monitor Google Shopping", desc: "IA que extrai specs antes do scraping (recomendado: Groq a plataformaOSS 120B ⚡)", icon: "🛒", value: monitorAiModel, setter: setMonitorAiModel, hint: "Para Groq, salve sua chave e verifique o saldo em 'groq_api_key' abaixo. Modelos com prefixo 'groq/' usarão a API da Groq." },
  ];

  const activeModel = AI_MODELS.find(m => m.value === aiModel);
  const activeProvider = AI_PROVIDERS.find(p => p.id === activeModel?.providerId);

  const isProviderConfigured = (providerId: string) => {
    if (providerId === "lovable") return true;
    const provider = AI_PROVIDERS.find(p => p.id === providerId);
    return provider?.keyField ? !!aiKeys[provider.keyField] : false;
  };

  const loadCategories = useCallback(async () => {
    const { data } = await supabase.from("seller_categories").select("id, name").order("name");
    setCategories(data || []);
  }, []);

  const loadUsers = useCallback(async (force = false) => {
    const cacheKey = "admin_users_list_v2";
    if (!force) {
      const cached = await getJsonCache<UserRow[]>(cacheKey);
      if (cached?.length) {
        setUsers(cached);
        setLoading(false);
        return;
      }
    }
    setLoading(true);
    try {
      const [{ data: profiles }, { data: roles }, { data: perms }, { data: assignments }] = await Promise.all([
        supabase.from("profiles").select("*"),
        supabase.from("user_roles").select("*"),
        supabase.from("user_menu_permissions").select("*"),
        supabase.from("seller_assignments").select("*"),
      ]);

      const userList: UserRow[] = (profiles || []).map(p => {
        const userRoles = roles?.filter(r => r.user_id === p.id) || [];
        const userPerms = perms?.filter(pr => pr.user_id === p.id) || [];
        const userAssignments = assignments?.filter(a => a.user_id === p.id) || [];
        const permMap: Record<string, boolean> = {};
        userPerms.forEach(up => { permMap[up.menu_key] = up.allowed; });
        const role = userRoles.find(r => r.role === "admin") ? "admin"
          : userRoles.find(r => r.role === "financeiro") ? "financeiro" : "user";
        return {
          id: p.id,
          email: p.email || "",
          full_name: p.full_name || "",
          role,
          permissions: permMap,
          seller_name: userAssignments[0]?.seller_name || null,
          category_ids: userAssignments.map(a => a.category_id).filter(Boolean) as string[],
        };
      });
      setUsers(userList);
    } catch (err) { console.error(err); }
    finally { setLoading(false); }
  }, []);

  const loadAiTokens = useCallback(async () => {
    const { data } = await (supabase as any).from("ai_tokens").select("*");
    if (data) {
      const map: typeof aiTokensMap = {};
      data.forEach((t: any) => { map[t.user_id] = t; });
      setAiTokensMap(map);
    }
  }, []);

  useEffect(() => {
    loadUsers(); loadCategories(); loadTranspCatalog(); loadAiTokens(); loadCustomLinks();
    const loadSellers = async () => {
      setSyncingSellers(true);
      try {
        const all: string[] = [];
        let from = 0;
        while (true) {
          const { data } = await supabase.from("sales_orders").select("vendedora").range(from, from + 999);
          if (!data || data.length === 0) break;
          data.forEach(d => { if (d.vendedora) all.push(d.vendedora); });
          from += 1000;
          if (data.length < 1000) break;
        }
        setActiveSellers([...new Set(all)].sort());
      } catch (err) {
        console.error(err);
      } finally {
        setSyncingSellers(false);
      }
    };
    loadSellers();
    const loadSettings = async () => {
      const { data } = await (supabase as any).from("system_settings").select("key, value").in("key", [
        "sheets_url", "sheets_gid", "ai_model", "ai_image_model", "score_ai_model", "content_ai_model", "monitor_ai_model", 
        "groq_api_key", "grok_api_key", "openai_api_key", "gemini_api_key", "pexels_api_key", "unsplash_api_key", "pixabay_api_key", "stability_api_key", "scraper_api_key", 
        "google_feed_url", "magento_url", "magento_consumer_key", "magento_consumer_secret", "magento_access_token", "magento_username", "magento_password",
        "cambio_target_rate", "cambio_variation_threshold", "cambio_alert_mode", "cambio_currencies",
        "groq_api_key_1", "groq_api_key_2", "groq_api_key_3"
      ]);
      if (data) {
        const keys: Record<string, string> = { groq_api_key: "", grok_api_key: "", openai_api_key: "", gemini_api_key: "", pexels_api_key: "", unsplash_api_key: "", pixabay_api_key: "", stability_api_key: "", scraper_api_key: "" };
        let loadedGroqKey = "";
        data.forEach((s: any) => {
          if (s.key === "sheets_url") setSheetsUrl(s.value || "");
          if (s.key === "sheets_gid") setSheetsGid(s.value || "0");
          if (s.key === "ai_model") setAiModel(s.value || "groq/a plataforma/a plataformaoss-120b");
          if (s.key === "ai_image_model") setAiImageModel(s.value || "google/a plataforma-2.0-flash-exp");
          if (s.key === "score_ai_model") setScoreAiModel(s.value || "groq/meta-a plataforma/a plataforma-4-maverick-17b-128e-instruct");
          if (s.key === "content_ai_model") setContentAiModel(s.value || "");
          if (s.key === "monitor_ai_model") setMonitorAiModel(s.value || "groq/a plataforma/a plataformaoss-120b");
          if (["groq_api_key", "grok_api_key", "openai_api_key", "gemini_api_key", "pexels_api_key", "unsplash_api_key", "pixabay_api_key", "stability_api_key", "scraper_api_key"].includes(s.key)) {
            keys[s.key] = s.value || "";
            if (s.key === "groq_api_key" && s.value) loadedGroqKey = s.value;
          }
          if (s.key === "groq_api_key_1") {
            setGroqApiKey1(s.value || "");
            if (!loadedGroqKey && s.value) loadedGroqKey = s.value;
          }
          if (s.key === "groq_api_key_2") setGroqApiKey2(s.value || "");
          if (s.key === "groq_api_key_3") setGroqApiKey3(s.value || "");
          if (s.key === "google_feed_url") setGoogleFeedUrl(s.value || "");
          if (s.key === "magento_url") setMagentoUrl(s.value || "");
          if (s.key === "magento_consumer_key") setMagentoConsumerKey(s.value || "");
          if (s.key === "magento_consumer_secret") setMagentoConsumerSecret(s.value || "");
          if (s.key === "magento_access_token") setMagentoAccessToken(s.value || "");
          if (s.key === "magento_username") setMagentoUsername(s.value || "");
          if (s.key === "magento_password") setMagentoPassword(s.value || "");
          if (s.key === "cambio_target_rate") setCambioTargetRate(s.value || "");
          if (s.key === "cambio_variation_threshold") setCambioVariation(s.value || "0.03");
          if (s.key === "cambio_alert_mode") setCambioAlertMode((s.value as CambioAlertMode) || "both");
          if (s.key === "cambio_currencies") setCambioCurrencies(s.value || "USD,EUR,CHF,GBP");
        });
        setAiKeys(keys);
        if (loadedGroqKey) {
          loadGroqModels(loadedGroqKey);
        }
      }
    };
    loadSettings();
  }, [loadUsers, loadCategories, loadAiTokens, loadCustomLinks, loadGroqModels]);

  const loadTranspCatalog = async () => {
    const { data } = await (supabase as any).from("transportadoras_catalog").select("id, nome").order("nome");
    setTranspCatalog(data || []);
  };

  const handleCreateTransp = async () => {
    if (!newTranspName.trim()) return;
    const { error } = await (supabase as any).from("transportadoras_catalog").insert({ nome: newTranspName.trim() });
    if (error) {
      toast({ title: "Erro", description: error.message, variant: "destructive" });
      return;
    }
    toast({ title: "Transportadora cadastrada" });
    setNewTranspName("");
    loadTranspCatalog();
  };

  const handleDeleteTransp = async (id: string) => {
    await (supabase as any).from("transportadoras_catalog").delete().eq("id", id);
    toast({ title: "Transportadora removida" });
    loadTranspCatalog();
  };

  const [syncingTransp, setSyncingTransp] = useState(false);
  const handleSyncTranspFromNFs = async () => {
    setSyncingTransp(true);
    try {
      const seen = new Set<string>();
      const pageSize = 1000;
      let from = 0;
      while (true) {
        const { data, error } = await (supabase as any)
          .from("freight_records")
          .select("transportadora")
          .not("transportadora", "is", null)
          .range(from, from + pageSize - 1);
        if (error) throw error;
        if (!data || data.length === 0) break;
        data.forEach((r: any) => {
          const nome = (r.transportadora || "").trim();
          if (nome) seen.add(nome);
        });
        if (data.length < pageSize) break;
        from += pageSize;
      }

      const existentes = new Set(transpCatalog.map(t => t.nome.trim().toLowerCase()));
      const novas = [...seen].filter(n => !existentes.has(n.toLowerCase()));

      if (novas.length === 0) {
        toast({ title: "Tudo em dia", description: `Nenhuma transportadora nova encontrada (${seen.size} distintas nas NFs).` });
        return;
      }

      const { error: insErr } = await (supabase as any)
        .from("transportadoras_catalog")
        .insert(novas.map(nome => ({ nome })));
      if (insErr) throw insErr;

      toast({ title: "Sincronizado", description: `${novas.length} nova(s) transportadora(s) cadastrada(s) a partir das NFs.` });
      loadTranspCatalog();
    } catch (err: any) {
      toast({ title: "Erro ao sincronizar", description: err.message, variant: "destructive" });
    } finally {
      setSyncingTransp(false);
    }
  };

  // Save ONLY the Google Sheets URL + GID
  const handleSaveSheetsUrl = async () => {
    setSavingSheetsUrl(true);
    try {
      // Also persist to localStorage for immediate local use
      localStorage.setItem("relatorios_sheets_url", sheetsUrl);
      localStorage.setItem("relatorios_sheets_gid", sheetsGid);

      const updates = [
        { key: "sheets_url", value: sheetsUrl },
        { key: "sheets_gid", value: sheetsGid },
      ];

      for (const item of updates) {
        const { data: existing } = await (supabase as any).from("system_settings").select("key").eq("key", item.key).maybeSingle();
        let error;
        if (existing) {
          const res = await (supabase as any).from("system_settings").update({ value: item.value }).eq("key", item.key);
          error = res.error;
        } else {
          const res = await (supabase as any).from("system_settings").insert({ key: item.key, value: item.value });
          error = res.error;
        }
        if (error) {
          console.error(`Erro ao salvar ${item.key}:`, error);
          throw new Error(`Falha ao salvar ${item.key}: ${error.message}`);
        }
      }

      toast({ title: "Link salvo ✅", description: "URL do Google Sheets persistida com sucesso." });
    } catch (err: any) {
      toast({ title: "Erro ao salvar link", description: err.message, variant: "destructive" });
    } finally {
      setSavingSheetsUrl(false);
    }
  };

  const handleSaveSettings = async () => {
    setSavingSettings(true);
    try {
      localStorage.setItem("relatorios_sheets_url", sheetsUrl);
      localStorage.setItem("relatorios_sheets_gid", sheetsGid);

      const updates = [
        { key: "sheets_url", value: sheetsUrl },
        { key: "sheets_gid", value: sheetsGid },
        { key: "ai_model", value: aiModel },
        { key: "ai_image_model", value: aiImageModel },
        { key: "score_ai_model", value: scoreAiModel },
        { key: "content_ai_model", value: contentAiModel },
        { key: "monitor_ai_model", value: monitorAiModel },
        { key: "google_feed_url", value: googleFeedUrl },
        { key: "magento_url", value: magentoUrl },
        { key: "magento_consumer_key", value: magentoConsumerKey },
        { key: "magento_consumer_secret", value: magentoConsumerSecret },
        { key: "magento_access_token", value: magentoAccessToken },
        { key: "magento_username", value: magentoUsername },
        { key: "magento_password", value: magentoPassword },
        { key: "cambio_target_rate", value: cambioTargetRate },
        { key: "cambio_variation_threshold", value: cambioVariation },
        { key: "cambio_alert_mode", value: cambioAlertMode },
        { key: "cambio_currencies", value: cambioCurrencies },
        { key: "groq_api_key_1", value: groqApiKey1 },
        { key: "groq_api_key_2", value: groqApiKey2 },
        { key: "groq_api_key_3", value: groqApiKey3 },
      ];
      
      Object.entries(aiKeys).forEach(([k, v]) => {
        updates.push({ key: k, value: v });
      });

      // Save each setting individually to avoid partial failures
      for (const item of updates) {
        const { data: existing } = await (supabase as any).from("system_settings").select("key").eq("key", item.key).maybeSingle();
        let error;
        if (existing) {
          const res = await (supabase as any).from("system_settings").update({ value: item.value }).eq("key", item.key);
          error = res.error;
        } else {
          const res = await (supabase as any).from("system_settings").insert({ key: item.key, value: item.value });
          error = res.error;
        }

        if (error) {
          console.error(`Erro ao salvar ${item.key}:`, error);
          // Continue saving others, but report the error
          toast({ title: `Erro ao salvar ${item.key}`, description: error.message, variant: "destructive" });
        }
      }
      
      toast({ title: "Configuração salva", description: "Configurações atualizadas." });

      const activeGroqKey = groqApiKey1 || aiKeys.groq_api_key;
      if (activeGroqKey) {
        await loadGroqModels(activeGroqKey);
      }
    } catch (err: any) {
      toast({ title: "Erro", description: err.message, variant: "destructive" });
    } finally {
      setSavingSettings(false);
    }
  };

  const parseGoogleFeedXml = (xmlText: string) => {
    const parser = new DOMParser();
    const doc = parser.parseFromString(xmlText, "text/xml");
    const items = doc.querySelectorAll("item");
    const results: any[] = [];
    const parseNumeric = (val: any): number => {
      if (!val) return 0;
      let s = String(val).replace(/[^0-9.,]/g, "");
      const lastDot = s.lastIndexOf(".");
      const lastComma = s.lastIndexOf(",");
      if (lastComma > lastDot) s = s.replace(/\./g, "").replace(",", ".");
      else s = s.replace(/,/g, "");
      return parseFloat(s) || 0;
    };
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

  const handleSyncGoogleFeed = async () => {
    if (!googleFeedUrl) {
      toast({ title: "Erro", description: "Configure o link do Google Feed primeiro.", variant: "destructive" });
      return;
    }
    setSyncingFeed(true);
    try {
      const { data, error } = await supabase.functions.invoke("fetch-google-feed", {
        body: { url: googleFeedUrl },
      });

      if (error) throw new Error(error.message || "Falha ao chamar função de sincronização");
      if (data?.error) throw new Error(data.error);

      toast({
        title: "Feed sincronizado!",
        description: data?.message || `${data?.count || 0} produtos importados.`,
      });
    } catch (err: any) {
      console.error(err);
      toast({ title: "Erro ao sincronizar", description: err.message, variant: "destructive" });
    } finally {
      setSyncingFeed(false);
    }
  };

  const handleCreateCategory = async () => {
    if (!newCatName.trim()) return;
    const { error } = await supabase.from("seller_categories").insert({ name: newCatName.trim() });
    if (error) {
      toast({ title: "Erro", description: error.message, variant: "destructive" });
    } else {
      toast({ title: "Setor criado", description: newCatName });
      setNewCatName("");
      loadCategories();
    }
  };

  const handleDeleteCategory = async (id: string) => {
    await supabase.from("seller_categories").delete().eq("id", id);
    loadCategories();
  };

  const handleSyncCategoriesFromOrders = async () => {
    setSyncingCategories(true);
    try {
      const seen = new Set<string>();
      let from = 0;
      while (true) {
        const { data, error } = await supabase.from("sales_orders").select("canal").range(from, from + 999);
        if (error) throw error;
        if (!data || data.length === 0) break;
        data.forEach(d => { if (d.canal) seen.add(d.canal.trim()); });
        if (data.length < 1000) break;
        from += 1000;
      }

      const existentes = new Set(categories.map(c => c.name.trim().toLowerCase()));
      const novas = [...seen].filter(n => !existentes.has(n.toLowerCase()));

      if (novas.length === 0) {
        toast({ title: "Tudo em dia", description: "Nenhum setor novo encontrado nos pedidos." });
        return;
      }

      const { error: insErr } = await supabase.from("seller_categories").insert(novas.map(name => ({ name })));
      if (insErr) throw insErr;

      toast({ title: "Sincronizado", description: `${novas.length} novo(s) setor(es) importado(s).` });
      loadCategories();
    } catch (err: any) {
      toast({ title: "Erro", description: err.message, variant: "destructive" });
    } finally {
      setSyncingCategories(false);
    }
  };

  const handleCreateUser = async () => {
    if (!newEmail || !newPassword) return;
    setCreating(true);
    try {
      const { data, error } = await supabase.functions.invoke("create-user", {
        method: "POST",
        body: {
          email: newEmail,
          password: newPassword,
          full_name: newName,
          role: newRole,
          menu_permissions: Object.entries(newPerms).map(([menu_key, allowed]) => ({ menu_key, allowed })),
          seller_name: newSellerName || null,
          category_ids: newCategoryIds,
        },
      });
      if (error) throw error;
      const result = data;
      if (result.error) throw new Error(result.error);

      if (newSellerName && result.user_id) {
        await supabase.from("seller_assignments").delete().eq("user_id", result.user_id);
        if (newCategoryIds.length > 0) {
          await supabase.from("seller_assignments").insert(
            newCategoryIds.map(catId => ({
              user_id: result.user_id,
              seller_name: newSellerName,
              category_id: catId,
            }))
          );
        } else {
          await supabase.from("seller_assignments").insert({
            user_id: result.user_id,
            seller_name: newSellerName,
            category_id: null,
          });
        }
      }

      if (result.user_id) {
        const daysInMonth = new Date(new Date().getFullYear(), new Date().getMonth() + 1, 0).getDate();
        await (supabase as any).from("ai_tokens").upsert({
          user_id: result.user_id,
          analyses_per_day: newAnalysesPerDay,
          tokens_remaining: newAnalysesPerDay * daysInMonth,
          month: new Date().getMonth() + 1,
          year: new Date().getFullYear(),
        }, { onConflict: "user_id" });
      }

      toast({ title: "Usuário criado", description: `${newEmail} adicionado com sucesso.` });
      setNewEmail(""); setNewPassword(""); setNewName("");
      setNewRole("user"); setNewSellerName(""); setNewCategoryIds([]);
      setNewAnalysesPerDay(2);
      setNewPerms(MENU_ITEMS.reduce((acc, m) => ({ ...acc, [m.key]: true }), {} as Record<string, boolean>));
      loadUsers(); loadAiTokens();
    } catch (err: any) {
      toast({ title: "Erro", description: err.message, variant: "destructive" });
    } finally { setCreating(false); }
  };

  const togglePermission = async (userId: string, menuKey: string, currentVal: boolean) => {
    const newVal = !currentVal;
    const { error } = await supabase.from("user_menu_permissions").upsert(
      { user_id: userId, menu_key: menuKey, allowed: newVal },
      { onConflict: "user_id,menu_key" }
    );
    if (error) {
      toast({ title: "Erro", description: error.message, variant: "destructive" });
      return;
    }
    setUsers(prev => prev.map(u => u.id === userId ? { ...u, permissions: { ...u.permissions, [menuKey]: newVal } } : u));
  };

  // Edit user state
  const [editingUserId, setEditingUserId] = useState<string | null>(null);
  const [editName, setEditName] = useState("");
  const [editEmail, setEditEmail] = useState("");
  const [editPassword, setEditPassword] = useState("");
  const [savingUser, setSavingUser] = useState(false);

  const startEditing = (u: UserRow) => {
    setEditingUserId(u.id);
    setEditName(u.full_name);
    setEditEmail(u.email);
    setEditPassword("");
  };

  const cancelEditing = () => {
    setEditingUserId(null);
    setEditName("");
    setEditEmail("");
    setEditPassword("");
  };

  const handleSaveUser = async (userId: string) => {
    setSavingUser(true);
    try {
      const body: any = { user_id: userId };
      if (editName) body.full_name = editName;
      if (editEmail) body.email = editEmail;
      if (editPassword) body.password = editPassword;

      const { data, error } = await supabase.functions.invoke("update-user", {
        method: "POST",
        body: body,
      });
      const result = data;
      if (result.error) throw new Error(result.error);

      toast({ title: "Usuário atualizado", description: "Dados salvos com sucesso." });
      cancelEditing();
      loadUsers();
    } catch (err: any) {
      toast({ title: "Erro", description: err.message, variant: "destructive" });
    } finally {
      setSavingUser(false);
    }
  };

  const updateSellerAssignment = async (userId: string, sellerName: string, categoryIds: string[]) => {
    if (!sellerName.trim()) {
      await supabase.from("seller_assignments").delete().eq("user_id", userId);
      setUsers(prev => prev.map(u => u.id === userId ? { ...u, seller_name: null, category_ids: [] } : u));
      return;
    }
    await supabase.from("seller_assignments").delete().eq("user_id", userId);
    if (categoryIds.length > 0) {
      const { error } = await supabase.from("seller_assignments").insert(
        categoryIds.map(catId => ({ user_id: userId, seller_name: sellerName.trim(), category_id: catId }))
      );
      if (error) {
        toast({ title: "Erro", description: error.message, variant: "destructive" });
        return;
      }
    } else {
      const { error } = await supabase.from("seller_assignments").insert({
        user_id: userId, seller_name: sellerName.trim(), category_id: null,
      });
      if (error) {
        toast({ title: "Erro", description: error.message, variant: "destructive" });
        return;
      }
    }
    setUsers(prev => prev.map(u => u.id === userId ? { ...u, seller_name: sellerName.trim(), category_ids: categoryIds } : u));
    toast({ title: "Atualizado", description: `Vendedor vinculado: ${sellerName}` });
  };

  if (!isAdmin) {
    return (
      <div className="flex min-h-screen bg-background">
        <AppSidebar />
        <main className="flex-1 p-6 lg:p-8 flex items-center justify-center">
          <p className="text-muted-foreground font-mono">Acesso restrito a administradores.</p>
        </main>
      </div>
    );
  }

  return (
    <div className="flex min-h-screen bg-background">
      <AppSidebar />
      <main className="flex-1 p-3 sm:p-6 lg:p-8 overflow-auto">
        <AnimatedPage>
          <DashboardHeader title="Painel Administrativo" subtitle="Usuários, notificações, logs e configurações" />

          <div className="mt-3 mb-2 rounded-lg border border-primary/30 bg-primary/5 p-3 text-xs text-foreground/90 flex gap-2">
            <span className="text-base leading-none">🛡️</span>
            <div className="space-y-1">
              <p className="font-semibold">Score de Crédito & Créditos de IA</p>
              <p className="text-muted-foreground">
                <strong>Administradores</strong> podem realizar análises ilimitadas para testes e auditoria.
                <strong>Usuários do sistema</strong> consomem créditos mensais configurados abaixo.
                A análise usa fontes reais: <strong>BrasilAPI</strong>, <strong>ReceitaWS</strong> e <strong>Reclame Aqui</strong>.
                Se a IA (Groq/a plataforma) ficar sem créditos, o sistema alertará o usuário para entrar em contato com você.
              </p>
            </div>
          </div>

          <Tabs defaultValue="users" className="mt-2">
            <TabsList className="bg-secondary/50 border border-border mb-4 flex flex-wrap h-auto gap-1 p-1">
              <TabsTrigger value="users" className="gap-1.5 text-xs font-mono">
                <Users className="w-3.5 h-3.5" /> <span className="hidden sm:inline">Usuários</span>
              </TabsTrigger>
              <TabsTrigger value="notifications" className="gap-1.5 text-xs font-mono">
                <Bell className="w-3.5 h-3.5" /> <span className="hidden sm:inline">Notificações</span>
              </TabsTrigger>
              <TabsTrigger value="logs" className="gap-1.5 text-xs font-mono">
                <Activity className="w-3.5 h-3.5" /> <span className="hidden sm:inline">Logs</span>
              </TabsTrigger>
              <TabsTrigger value="transportadoras" className="gap-1.5 text-xs font-mono">
                <Truck className="w-3.5 h-3.5" /> <span className="hidden sm:inline">Transp.</span>
              </TabsTrigger>
              <TabsTrigger value="ia" className="gap-1.5 text-xs font-mono">
                <Brain className="w-3.5 h-3.5" /> <span className="hidden sm:inline">IA</span>
              </TabsTrigger>
              <TabsTrigger value="repositorio" className="gap-1.5 text-xs font-mono">
                <HardDrive className="w-3.5 h-3.5" /> <span className="hidden sm:inline">Repositório</span>
              </TabsTrigger>
              <TabsTrigger value="ecommerce" className="gap-1.5 text-xs font-mono">
                <ShoppingBag className="w-3.5 h-3.5" /> <span className="hidden sm:inline">E-commerce</span>
              </TabsTrigger>
              <TabsTrigger value="cambio" className="gap-1.5 text-xs font-mono">
                <Euro className="w-3.5 h-3.5" /> <span className="hidden sm:inline">Câmbio</span>
              </TabsTrigger>
              <TabsTrigger value="whatsapp" className="gap-1.5 text-xs font-mono">
                <MessageSquare className="w-3.5 h-3.5" /> <span className="hidden sm:inline">WhatsApp</span>
              </TabsTrigger>
              <TabsTrigger value="colunas" className="gap-1.5 text-xs font-mono">
                <FileSpreadsheet className="w-3.5 h-3.5" /> <span className="hidden sm:inline">Colunas</span>
              </TabsTrigger>
              <TabsTrigger value="links" className="gap-1.5 text-xs font-mono">
                <ExternalLink className="w-3.5 h-3.5" /> <span className="hidden sm:inline">Links</span>
              </TabsTrigger>
              <TabsTrigger value="alertas" className="gap-1.5 text-xs font-mono">
                <BellRing className="w-3.5 h-3.5" /> <span className="hidden sm:inline">Alertas</span>
              </TabsTrigger>
              <TabsTrigger value="health" className="gap-1.5 text-xs font-mono">
                <Activity className="w-3.5 h-3.5" /> <span className="hidden sm:inline">Diagnóstico</span>
              </TabsTrigger>
            </TabsList>

            <TabsContent value="alertas">
              <AnimatedCard delay={0.02} className="rounded-xl border border-border bg-card p-6">
                <AlertRulesManager />
              </AnimatedCard>
            </TabsContent>

            <TabsContent value="health">
              <HealthCheck />
            </TabsContent>

            <TabsContent value="users">
          {/* Google Sheets Settings */}
          <AnimatedCard delay={0.02} className="rounded-xl border border-border bg-card p-6 mb-6">
            <h3 className="text-sm font-mono font-bold text-foreground flex items-center gap-2 mb-4">
              <FileSpreadsheet className="w-4 h-4 text-primary" /> Google Sheets — Link da Planilha
            </h3>
            <div className="flex flex-col sm:flex-row gap-3">
              <div className="flex-1 relative">
                <Link2 className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-muted-foreground" />
                <Input value={sheetsUrl} onChange={e => setSheetsUrl(e.target.value)}
                  placeholder="https://docs.google.com/spreadsheets/d/..."
                  className="pl-10 h-10 bg-secondary/50" />
              </div>
              <Input value={sheetsGid} onChange={e => setSheetsGid(e.target.value)} placeholder="gid"
                className="w-20 h-10 bg-secondary/50 text-center font-mono" />
              <Button onClick={handleSaveSheetsUrl} disabled={savingSheetsUrl} className="gap-2 font-mono">
                {savingSheetsUrl ? <Loader2 className="w-4 h-4 animate-spin" /> : <Save className="w-4 h-4" />}
                Salvar
              </Button>
            </div>
            <p className="text-[10px] text-muted-foreground mt-2 font-mono">Este link será usado para sincronizar os dados de vendas automaticamente.</p>
          </AnimatedCard>

          <div className="grid grid-cols-1 lg:grid-cols-3 gap-6 mb-6">
            {/* Categories / Sectors */}
            <AnimatedCard delay={0.05} className="rounded-xl border border-border bg-card p-6">
              <h3 className="text-sm font-mono font-bold text-foreground flex items-center gap-2 mb-4">
                <FolderTree className="w-4 h-4 text-primary" /> Setores / Categorias
              </h3>
              <div className="flex gap-2 mb-4">
                <Input value={newCatName} onChange={e => setNewCatName(e.target.value)} placeholder="Nome do setor" className="h-9 bg-secondary/50 text-sm" />
                <Button size="sm" onClick={handleCreateCategory} disabled={!newCatName.trim()} className="font-mono text-xs">Criar</Button>
                <Button size="sm" variant="outline" onClick={handleSyncCategoriesFromOrders} disabled={syncingCategories} className="font-mono text-xs gap-1">
                  {syncingCategories ? <Loader2 className="w-3 h-3 animate-spin" /> : <RefreshCw className="w-3 h-3" />}
                  Importar
                </Button>
              </div>
              <div className="space-y-2 max-h-48 overflow-y-auto">
                {categories.map(c => (
                  <div key={c.id} className="flex items-center justify-between px-3 py-2 rounded-lg bg-secondary/40 border border-border">
                    <span className="text-xs font-mono text-foreground">{c.name}</span>
                    <button onClick={() => handleDeleteCategory(c.id)} className="text-destructive/60 hover:text-destructive text-xs">✕</button>
                  </div>
                ))}
                {categories.length === 0 && <p className="text-xs text-muted-foreground text-center py-4">Nenhum setor cadastrado</p>}
              </div>
            </AnimatedCard>

            {/* Role legend */}
            <AnimatedCard delay={0.08} className="rounded-xl border border-border bg-card p-6 lg:col-span-2">
              <h3 className="text-sm font-mono font-bold text-foreground flex items-center gap-2 mb-4">
                <Shield className="w-4 h-4 text-primary" /> Perfis de Acesso
              </h3>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                <div className="p-4 rounded-lg bg-primary/5 border border-primary/20">
                  <div className="flex items-center gap-2 mb-2">
                    <Shield className="w-4 h-4 text-primary" />
                    <span className="text-xs font-mono font-bold text-primary">Administrador</span>
                  </div>
                  <p className="text-[10px] text-muted-foreground">Acesso total. Gerencia usuários, setores e todas as vendas.</p>
                </div>
                <div className="p-4 rounded-lg bg-accent/5 border border-accent/20">
                  <div className="flex items-center gap-2 mb-2">
                    <DollarSign className="w-4 h-4 text-accent" />
                    <span className="text-xs font-mono font-bold text-accent">Financeiro</span>
                  </div>
                  <p className="text-[10px] text-muted-foreground">Visualiza vendas de todos os vendedores. Sem gestão de usuários.</p>
                </div>
                <div className="p-4 rounded-lg bg-secondary border border-border">
                  <div className="flex items-center gap-2 mb-2">
                    <Users className="w-4 h-4 text-foreground" />
                    <span className="text-xs font-mono font-bold text-foreground">Vendedor</span>
                  </div>
                  <p className="text-[10px] text-muted-foreground">Vê apenas suas vendas e as vendas do seu setor (Canais de venda como Mercado Livre HF, Site, Tele Vendas, etc.).</p>
                </div>
              </div>
            </AnimatedCard>
          </div>

          {/* Create User */}
          <AnimatedCard delay={0.1} className="rounded-xl border border-border bg-card p-6 mb-6">
            <h3 className="text-sm font-mono font-bold text-foreground flex items-center gap-2 mb-5">
              <UserPlus className="w-4 h-4 text-primary" /> Criar Novo Usuário
            </h3>
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4 mb-4">
              <div>
                <label className="text-[10px] font-mono uppercase text-muted-foreground block mb-1.5">Nome</label>
                <Input value={newName} onChange={e => setNewName(e.target.value)} placeholder="Nome completo" className="h-10 bg-secondary/50" />
              </div>
              <div>
                <label className="text-[10px] font-mono uppercase text-muted-foreground block mb-1.5">E-mail</label>
                <Input type="email" value={newEmail} onChange={e => setNewEmail(e.target.value)} placeholder="email@exemplo.com" className="h-10 bg-secondary/50" />
              </div>
              <div>
                <label className="text-[10px] font-mono uppercase text-muted-foreground block mb-1.5">Senha</label>
                <Input type="password" value={newPassword} onChange={e => setNewPassword(e.target.value)} placeholder="Senha segura" className="h-10 bg-secondary/50" />
              </div>
              <div>
                <label className="text-[10px] font-mono uppercase text-muted-foreground block mb-1.5">Perfil</label>
                <Select value={newRole} onValueChange={(v: any) => setNewRole(v)}>
                  <SelectTrigger className="h-10 bg-secondary/50"><SelectValue /></SelectTrigger>
                  <SelectContent>
                    <SelectItem value="user">Vendedor</SelectItem>
                    <SelectItem value="financeiro">Financeiro</SelectItem>
                    <SelectItem value="admin">Administrador</SelectItem>
                  </SelectContent>
                </Select>
              </div>
              <div className="lg:col-span-4 flex justify-end mt-2">
                <Button onClick={handleCreateUser} disabled={creating || !newEmail || !newPassword}>
                  {creating ? <Loader2 className="w-4 h-4 animate-spin mr-2" /> : <UserPlus className="w-4 h-4 mr-2" />}
                  Criar Usuário
                </Button>
              </div>
            </div>
          </AnimatedCard>

          <AnimatedCard delay={0.15} className="rounded-xl border border-border bg-card p-6">
            <h3 className="text-sm font-mono font-bold text-foreground flex items-center gap-2 mb-5">Lista de Usuários</h3>
            {loading ? (
               <div className="flex items-center justify-center py-10"><Loader2 className="w-8 h-8 animate-spin text-primary" /></div>
            ) : (
               <div className="space-y-4">
                 {users.map(u => (
                   <div key={u.id} className="p-4 rounded-xl border border-border bg-secondary/20 flex flex-col gap-4">
                     <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-4">
                       <div>
                         <p className="font-bold text-sm text-foreground">{u.full_name || "Sem nome"}</p>
                         <p className="text-xs text-muted-foreground font-mono">{u.email}</p>
                       </div>
                       <div className="flex gap-2">
                         <span className={cn("px-2 py-1 rounded text-[10px] font-bold uppercase", u.role === "admin" ? "bg-primary/20 text-primary" : "bg-secondary text-foreground")}>
                           {u.role}
                         </span>
                       </div>
                     </div>
                   </div>
                 ))}
               </div>
            )}
          </AnimatedCard>
          </TabsContent>
          
          <TabsContent value="notifications">
             <AnimatedCard delay={0.1} className="rounded-xl border border-border bg-card p-6"><AdminNotifications /></AnimatedCard>
          </TabsContent>
          <TabsContent value="logs">
             <AnimatedCard delay={0.1} className="rounded-xl border border-border bg-card p-6"><ActivityLogPanel /></AnimatedCard>
          </TabsContent>
          <TabsContent value="transportadoras">
             <AnimatedCard delay={0.1} className="rounded-xl border border-border bg-card p-6">
               <h3 className="text-sm font-mono font-bold mb-4">Transportadoras</h3>
               <div className="flex gap-2 mb-4">
                  <Input value={newTranspName} onChange={e => setNewTranspName(e.target.value)} placeholder="Nova transportadora" />
                  <Button onClick={handleCreateTransp}>Adicionar</Button>
                  <Button variant="outline" onClick={handleSyncTranspFromNFs} disabled={syncingTransp}>
                    {syncingTransp ? <Loader2 className="w-4 h-4 animate-spin mr-2" /> : <RefreshCw className="w-4 h-4 mr-2" />} Sincronizar
                  </Button>
               </div>
               <div className="space-y-2 max-h-64 overflow-y-auto">
                 {transpCatalog.map(t => (
                    <div key={t.id} className="flex justify-between items-center p-2 bg-secondary/50 rounded">
                      <span className="text-sm font-mono">{t.nome}</span>
                      <Button variant="ghost" size="sm" onClick={() => handleDeleteTransp(t.id)}><Trash2 className="w-4 h-4 text-destructive" /></Button>
                    </div>
                 ))}
               </div>
             </AnimatedCard>
          </TabsContent>
          
          <TabsContent value="ia">
             <AnimatedCard delay={0.1} className="rounded-xl border border-border bg-card p-6">
                <h3 className="text-sm font-mono font-bold mb-4 flex items-center gap-2"><Brain className="w-4 h-4 text-primary" /> Modelos e Funcionalidades (IA)</h3>
                <div className="grid grid-cols-1 md:grid-cols-2 gap-6 mb-6">
                  <div className="space-y-4">
                    <h4 className="font-bold text-sm">Modelos Principais</h4>
                    <div>
                      <label className="text-xs font-mono text-muted-foreground block mb-1">Modelo Padrão (Texto)</label>
                      <Select value={aiModel} onValueChange={setAiModel}>
                        <SelectTrigger><SelectValue/></SelectTrigger>
                        <SelectContent>
                          {AI_MODELS.map(m => <SelectItem key={m.value} value={m.value}>{m.label}</SelectItem>)}
                        </SelectContent>
                      </Select>
                    </div>
                    <div>
                      <label className="text-xs font-mono text-muted-foreground block mb-1">Modelo de Imagem</label>
                      <Select value={aiImageModel} onValueChange={setAiImageModel}>
                        <SelectTrigger><SelectValue/></SelectTrigger>
                        <SelectContent>
                          {AI_IMAGE_MODELS.map(m => <SelectItem key={m.value} value={m.value}>{m.label}</SelectItem>)}
                        </SelectContent>
                      </Select>
                    </div>
                  </div>
                  <div className="space-y-4">
                    <h4 className="font-bold text-sm">Modelos Específicos</h4>
                    {AI_FEATURES.map(f => (
                      <div key={f.key}>
                        <label className="text-xs font-mono text-muted-foreground block mb-1">{f.label}</label>
                        <Select value={f.value} onValueChange={f.setter}>
                          <SelectTrigger><SelectValue/></SelectTrigger>
                          <SelectContent>
                            {AI_MODELS.map(m => <SelectItem key={m.value} value={m.value}>{m.label}</SelectItem>)}
                          </SelectContent>
                        </Select>
                        <p className="text-[10px] text-muted-foreground mt-0.5">{f.hint}</p>
                      </div>
                    ))}
                  </div>
                </div>

                <h3 className="text-sm font-mono font-bold mb-4 flex items-center gap-2"><KeyRound className="w-4 h-4 text-primary" /> Chaves de API (Providers)</h3>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 mb-6">
                  {AI_PROVIDERS.filter(p => p.keyField).map(p => (
                    <div key={p.id}>
                      <label className="text-xs font-mono text-muted-foreground block mb-1 flex justify-between">
                        <span>{p.icon} {p.name}</span>
                        {p.url && <a href={p.url} target="_blank" rel="noopener noreferrer" className="text-primary hover:underline">Obter chave</a>}
                      </label>
                      <Input type="password" value={aiKeys[p.keyField!]} onChange={e => setAiKeys({...aiKeys, [p.keyField!]: e.target.value})} placeholder="sk-..." className="h-9 bg-secondary/50 font-mono text-xs" />
                      <p className="text-[10px] text-muted-foreground mt-0.5">{p.desc}</p>
                    </div>
                  ))}
                  {/* Groq Keys Extras */}
                  <div>
                     <label className="text-xs font-mono text-muted-foreground block mb-1">Groq API Key 1</label>
                     <Input type="password" value={groqApiKey1} onChange={e => setGroqApiKey1(e.target.value)} className="h-9 bg-secondary/50 font-mono text-xs" />
                  </div>
                  <div>
                     <label className="text-xs font-mono text-muted-foreground block mb-1">Groq API Key 2</label>
                     <Input type="password" value={groqApiKey2} onChange={e => setGroqApiKey2(e.target.value)} className="h-9 bg-secondary/50 font-mono text-xs" />
                  </div>
                  <div>
                     <label className="text-xs font-mono text-muted-foreground block mb-1">Groq API Key 3</label>
                     <Input type="password" value={groqApiKey3} onChange={e => setGroqApiKey3(e.target.value)} className="h-9 bg-secondary/50 font-mono text-xs" />
                  </div>
                </div>

                <div className="flex justify-end">
                   <Button onClick={handleSaveSettings} disabled={savingSettings}>
                      {savingSettings ? <Loader2 className="w-4 h-4 animate-spin mr-2" /> : <Save className="w-4 h-4 mr-2" />}
                      Salvar Configurações
                   </Button>
                </div>
             </AnimatedCard>
          </TabsContent>

          <TabsContent value="repositorio">
             <AnimatedCard delay={0.1} className="rounded-xl border border-border bg-card p-6">
                <RepositorioFiscal />
             </AnimatedCard>
          </TabsContent>
          <TabsContent value="ecommerce">
            <AnimatedCard delay={0.1} className="rounded-xl border border-border bg-card p-6">
              <h3 className="text-sm font-mono font-bold mb-4 flex items-center gap-2"><ShoppingBag className="w-4 h-4 text-primary" /> E-commerce Sync</h3>
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4 mb-4">
                 <div>
                   <label className="text-xs font-mono text-muted-foreground block mb-1">Magento URL</label>
                   <Input value={magentoUrl} onChange={e => setMagentoUrl(e.target.value)} className="bg-secondary/50" />
                 </div>
                 <div>
                   <label className="text-xs font-mono text-muted-foreground block mb-1">Access Token</label>
                   <Input value={magentoAccessToken} onChange={e => setMagentoAccessToken(e.target.value)} type="password" className="bg-secondary/50" />
                 </div>
                 <div>
                   <label className="text-xs font-mono text-muted-foreground block mb-1">Consumer Key</label>
                   <Input value={magentoConsumerKey} onChange={e => setMagentoConsumerKey(e.target.value)} className="bg-secondary/50" />
                 </div>
                 <div>
                   <label className="text-xs font-mono text-muted-foreground block mb-1">Consumer Secret</label>
                   <Input value={magentoConsumerSecret} onChange={e => setMagentoConsumerSecret(e.target.value)} type="password" className="bg-secondary/50" />
                 </div>
                 <div>
                   <label className="text-xs font-mono text-muted-foreground block mb-1">Username (Admin)</label>
                   <Input value={magentoUsername} onChange={e => setMagentoUsername(e.target.value)} className="bg-secondary/50" />
                 </div>
                 <div>
                   <label className="text-xs font-mono text-muted-foreground block mb-1">Password (Admin)</label>
                   <Input value={magentoPassword} onChange={e => setMagentoPassword(e.target.value)} type="password" className="bg-secondary/50" />
                 </div>
                 <div className="md:col-span-2">
                   <label className="text-xs font-mono text-muted-foreground block mb-1">Google Shopping Feed (XML)</label>
                   <div className="flex gap-2">
                     <Input value={googleFeedUrl} onChange={e => setGoogleFeedUrl(e.target.value)} className="bg-secondary/50" />
                     <Button variant="outline" onClick={handleSyncGoogleFeed} disabled={syncingFeed}>
                       {syncingFeed ? <Loader2 className="w-4 h-4 animate-spin" /> : <RefreshCw className="w-4 h-4" />}
                     </Button>
                   </div>
                 </div>
              </div>
              <div className="flex justify-between items-center">
                 {magentoTestResult && (
                   <span className={cn("text-xs font-bold", magentoTestResult.ok ? "text-emerald-500" : "text-destructive")}>
                     {magentoTestResult.message}
                   </span>
                 )}
                 <div className="flex gap-2 ml-auto">
                   <Button variant="outline" onClick={handleTestMagento} disabled={testingMagento}>
                      {testingMagento ? <Loader2 className="w-4 h-4 animate-spin mr-2" /> : <Zap className="w-4 h-4 mr-2" />} Testar Conexão
                   </Button>
                   <Button onClick={handleSaveSettings} disabled={savingSettings}>
                      {savingSettings ? <Loader2 className="w-4 h-4 animate-spin mr-2" /> : <Save className="w-4 h-4 mr-2" />} Salvar
                   </Button>
                 </div>
              </div>
            </AnimatedCard>
          </TabsContent>
          <TabsContent value="cambio">
            <AnimatedCard delay={0.1} className="rounded-xl border border-border bg-card p-6">
              <h3 className="text-sm font-mono font-bold mb-4 flex items-center gap-2"><Euro className="w-4 h-4 text-primary" /> Alertas de Câmbio</h3>
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4 mb-4">
                <div>
                  <label className="text-xs font-mono text-muted-foreground block mb-1">Moedas (Vírgula)</label>
                  <Input value={cambioCurrencies} onChange={e => setCambioCurrencies(e.target.value)} className="bg-secondary/50" />
                </div>
                <div>
                  <label className="text-xs font-mono text-muted-foreground block mb-1">Taxa Alvo (Opcional)</label>
                  <Input value={cambioTargetRate} onChange={e => setCambioTargetRate(e.target.value)} placeholder="Ex: 5.00" className="bg-secondary/50" />
                </div>
                <div>
                  <label className="text-xs font-mono text-muted-foreground block mb-1">Variação (%)</label>
                  <Input value={cambioVariation} onChange={e => setCambioVariation(e.target.value)} placeholder="Ex: 0.03 (3%)" className="bg-secondary/50" />
                </div>
                <div>
                   <label className="text-xs font-mono text-muted-foreground block mb-1">Modo de Alerta</label>
                   <Select value={cambioAlertMode} onValueChange={(v: any) => setCambioAlertMode(v)}>
                      <SelectTrigger className="bg-secondary/50"><SelectValue/></SelectTrigger>
                      <SelectContent>
                        <SelectItem value="both">Ambos (Subida/Descida)</SelectItem>
                        <SelectItem value="up">Apenas Subida</SelectItem>
                        <SelectItem value="down">Apenas Descida</SelectItem>
                      </SelectContent>
                   </Select>
                </div>
              </div>
              <div className="flex justify-end">
                 <Button onClick={handleSaveSettings} disabled={savingSettings}>
                    {savingSettings ? <Loader2 className="w-4 h-4 animate-spin mr-2" /> : <Save className="w-4 h-4 mr-2" />} Salvar
                 </Button>
              </div>
            </AnimatedCard>
          </TabsContent>
          <TabsContent value="whatsapp">
             <AnimatedCard delay={0.1} className="rounded-xl border border-border bg-card p-6">
                <WhatsAppInboxesManager />
             </AnimatedCard>
          </TabsContent>
          <TabsContent value="colunas">
             <ColumnMappingPanel />
          </TabsContent>
          <TabsContent value="links">
            <AnimatedCard delay={0.1} className="rounded-xl border border-border bg-card p-6">
               <h3 className="text-sm font-mono font-bold mb-4">Links Personalizados</h3>
               <p className="text-xs text-muted-foreground">Em breve: gerenciamento dinâmico de iframes de PowerBI/DataStudio e dashboards customizados.</p>
            </AnimatedCard>
          </TabsContent>

          </Tabs>
        </AnimatedPage>
      </main>

      {/* Edit User Dialog */}
      <Dialog open={editingUserId !== null} onOpenChange={(o) => { if(!o) cancelEditing(); }}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Editar Usuário</DialogTitle>
          </DialogHeader>
          <div className="space-y-4">
            <div>
               <label className="text-xs font-mono text-muted-foreground block mb-1">Nome</label>
               <Input value={editName} onChange={e => setEditName(e.target.value)} />
            </div>
            <div>
               <label className="text-xs font-mono text-muted-foreground block mb-1">Email</label>
               <Input value={editEmail} onChange={e => setEditEmail(e.target.value)} />
            </div>
            <div>
               <label className="text-xs font-mono text-muted-foreground block mb-1">Nova Senha (opcional)</label>
               <Input type="password" value={editPassword} onChange={e => setEditPassword(e.target.value)} />
            </div>
            <div className="flex justify-end gap-2">
               <Button variant="outline" onClick={cancelEditing}>Cancelar</Button>
               <Button onClick={() => handleSaveUser(editingUserId!)} disabled={savingUser}>
                 {savingUser ? <Loader2 className="w-4 h-4 animate-spin mr-2" /> : <Save className="w-4 h-4 mr-2" />} Salvar
               </Button>
            </div>
          </div>
        </DialogContent>
      </Dialog>
    </div>
  );
};

export default AdminPage;
