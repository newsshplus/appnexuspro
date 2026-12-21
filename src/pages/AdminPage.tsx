import { useState, useEffect, useCallback, Suspense } from "react";
import { useSearchParams } from "react-router-dom";
import { lazyWithRetry as lazy } from "@/lib/lazy-with-retry";
import { supabase } from "@/integrations/supabase/client";
import { edgeErrorMessage } from "@/lib/edgeError";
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
import { GROQ_PREFIX, DEFAULT_SCORE_VISION_MODEL, DEFAULT_TEXT_MODEL, modelSupportsVision } from "@/lib/ai-models";
import { Settings, UserPlus, Shield, Users, Loader2, FolderTree, Link2, DollarSign, FileSpreadsheet, Save, Pencil, X, Check, KeyRound, Bell, BellRing, Activity, Truck, Plus, Trash2, Brain, Zap, HardDrive, Globe, RefreshCw, ShoppingBag, Euro, ExternalLink, Image, Layers, MessageSquare } from "lucide-react";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import AdminNotifications from "@/components/AdminNotifications";
import ActivityLogPanel from "@/components/ActivityLogPanel";
import RepositorioFiscal from "@/components/RepositorioFiscal";
import ColumnMappingPanel from "@/components/ColumnMappingPanel";
import AlertRulesManager from "@/components/AlertRulesManager";
import HealthCheck from "@/components/HealthCheck";
import IntegrationHealthPanel from "@/components/IntegrationHealthPanel";
import WhatsAppInboxesManager from "@/components/WhatsAppInboxesManager";
import MercadoLivreIntegration from "@/components/MercadoLivreIntegration";
import AiProvidersManager from "@/components/AiProvidersManager";
import AdminFeatureFlags from "@/components/AdminFeatureFlags";
import { getJsonCache, setJsonCache } from "@/lib/persistent-cache";
import { PermissionMatrix } from "@/components/admin/PermissionMatrix";
import { presetForRole, ROLE_LABELS, type AccessRole } from "@/lib/menu-registry";
import { DEFAULT_CAMBIO_TARGET_RATE, DEFAULT_CAMBIO_VARIATION_THRESHOLD, DEFAULT_CAMBIO_ALERT_MODE, CambioAlertMode } from "@/lib/cambio-alerts";

const ConfiguracoesPageLazy = lazy(() => import("@/pages/ConfiguracoesPage"));
const EcommerceIntegracaoPageLazy = lazy(() => import("@/pages/EcommerceIntegracaoPage"));
const TabFallback = () => <div className="flex items-center justify-center py-16"><Loader2 className="w-8 h-8 animate-spin text-primary" /></div>;



interface UserRow {
  id: string;
  email: string;
  full_name: string;
  role: string;
  permissions: Record<string, boolean>;
  seller_name: string | null;
  category_ids: string[];
  is_super?: boolean;
}

interface Category {
  id: string;
  name: string;
}

const AdminPage = () => {
  const { isAdmin, isSuperAdmin, user: currentUser } = useAuth();
  const [searchParams, setSearchParams] = useSearchParams();
  // Chaves, integrações e mapeamentos são exclusivos do super admin.
  const SUPER_ONLY_TABS = ["configuracoes", "ia", "ecommerce", "integracao", "mercadolivre", "whatsapp", "colunas"];
  const requestedTab = searchParams.get("tab") || "users";
  const activeTab = SUPER_ONLY_TABS.includes(requestedTab) && !isSuperAdmin ? "users" : requestedTab;
  const changeTab = (value: string) => setSearchParams({ tab: value }, { replace: true });
  const [featureFlags, setFeatureFlags] = useState<Record<string, boolean>>({});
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


  // New user form
  const [newEmail, setNewEmail] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [newName, setNewName] = useState("");
  const [newRole, setNewRole] = useState<AccessRole>("user");
  const [newSellerName, setNewSellerName] = useState("");
  const [newCategoryIds, setNewCategoryIds] = useState<string[]>([]);
  const [newPerms, setNewPerms] = useState<Record<string, boolean>>(() => presetForRole("user"));
  const [creating, setCreating] = useState(false);

  const [newCatName, setNewCatName] = useState("");
  const [newAnalysesPerDay, setNewAnalysesPerDay] = useState(2);

  // System settings - Google Sheets URL
  const [sheetsUrl, setSheetsUrl] = useState("");
  const [sheetsGid, setSheetsGid] = useState("0");
  const [savingSheetsUrl, setSavingSheetsUrl] = useState(false);
  const [aiModel, setAiModel] = useState(`${GROQ_PREFIX}${DEFAULT_TEXT_MODEL}`);
  const [aiImageModel, setAiImageModel] = useState("google/gemini-2.0-flash-exp");
  const [scoreAiModel, setScoreAiModel] = useState(`${GROQ_PREFIX}${DEFAULT_SCORE_VISION_MODEL}`);
  const [contentAiModel, setContentAiModel] = useState("");
  const [monitorAiModel, setMonitorAiModel] = useState("google/gemini-1.5-flash");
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

  const [cambioTargetRate, setCambioTargetRate] = useState(DEFAULT_CAMBIO_TARGET_RATE);
  const [cambioVariation, setCambioVariation] = useState(DEFAULT_CAMBIO_VARIATION_THRESHOLD);
  const [cambioAlertMode, setCambioAlertMode] = useState<CambioAlertMode>(DEFAULT_CAMBIO_ALERT_MODE);
  const [cambioCurrencies, setCambioCurrencies] = useState("USD,EUR,CHF,GBP");

  const [exchangeRates, setExchangeRates] = useState<any>(null);
  const [loadingRates, setLoadingRates] = useState(false);
  const [dynamicModels, setDynamicModels] = useState<AiModelDef[]>([]);

  // All the same logic continues... (truncated for brevity in the plan description)
  // The key change is removing AppSidebar import and usage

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
          const models: AiModelDef[] = data.data.map((m: any) => {
            const supportsVision = modelSupportsVision(m.id);
            return {
              value: `${GROQ_PREFIX}${m.id}`,
              label: `${m.id} (Groq API) ⚡`,
              provider: "Groq",
              providerId: "groq",
              free: true,
              cost: "Gratuito (API)",
              desc: supportsVision ? "Multimodal: lê imagens e PDF" : "Somente texto",
              useCases: "Geral",
              supportsVision,
              recommendedForScore: supportsVision,
            };
          });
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
      if (error) throw new Error(await edgeErrorMessage(error));
      if (data?.error) throw new Error(await edgeErrorMessage({ message: data.error }));
      if (data?.skipped) throw new Error(data.message || "Integração Magento não configurada. Salve as credenciais antes de testar.");
      const total = data?.total_count ?? data?.products_count ?? (Array.isArray(data?.products) ? data.products.length : 0);
      if (data?.success !== false && (Array.isArray(data?.products) || data?.summary != null)) {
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
    { id: "lovable", name: "Next Cloud", keyField: null, icon: "🟢", desc: "Integrado — sem necessidade de chave", url: "" },
    { id: "groq", name: "Groq", keyField: "groq_api_key", icon: "⚡", desc: "A Groq é ultra-rápida, mas requer crédito (saldo) na conta deles se o limite gratuito for excedido.", url: "https://console.groq.com/keys" },
    { id: "grok", name: "Grok (xAI)", keyField: "grok_api_key", icon: "🤖", desc: "Modelos da xAI — raciocínio avançado", url: "https://console.x.ai/" },
    { id: "openai", name: "OpenAI (direto)", keyField: "openai_api_key", icon: "🧠", desc: "Acesso direto à API da OpenAI", url: "https://platform.openai.com/api-keys" },
    { id: "gemini", name: "Google Gemini (direto)", keyField: "gemini_api_key", icon: "💎", desc: "Acesso direto à API Google AI Studio", url: "https://aistudio.google.com/apikey" },
  ];

  type AiModelDef = { value: string; label: string; desc: string; provider: string; providerId: string; free: boolean; cost: string; useCases: string; supportsVision: boolean; recommendedForScore: boolean };
  type AiFeatureDef = { key: string; label: string; desc: string; icon: string; value: string; setter: (v: string) => void; requiresVision?: boolean; hint?: string };

  const AI_MODELS: AiModelDef[] = [
    { value: "groq/openai/gpt-oss-120b", label: "GPT-OSS 120B (Groq) ⚡", provider: "Groq", providerId: "groq", free: true, cost: "Gratuito (texto)", desc: "Excelente para texto e lógica", useCases: "Análises textuais e raciocínio", supportsVision: false, recommendedForScore: false },
    { value: "google/gemini-2.0-flash-exp", label: "Gemini 2.0 Flash ⭐", provider: "Google via Next", providerId: "lovable", free: true, cost: "Gratuito", desc: "Padrão recomendado — ultra-rápido e com visão", useCases: "Score com PDFs/imagens, análises gerais", supportsVision: true, recommendedForScore: true },
    { value: "google/gemini-2.0-pro-exp-02-05", label: "Gemini 2.0 Pro", provider: "Google via Next", providerId: "lovable", free: true, cost: "Gratuito", desc: "Mais forte para casos complexos com documentos", useCases: "Análises profundas e score detalhado", supportsVision: true, recommendedForScore: true },
    { value: "google/gemini-1.5-flash", label: "Gemini 1.5 Flash", provider: "Google via Next", providerId: "lovable", free: true, cost: "Gratuito", desc: "Ótimo equilíbrio entre velocidade e precisão", useCases: "Score com anexos, análise de vendas", supportsVision: true, recommendedForScore: true },
    { value: "google/gemini-1.5-pro", label: "Gemini 1.5 Pro", provider: "Google via Next", providerId: "lovable", free: true, cost: "Gratuito", desc: "Raciocínio avançado com suporte multimodal", useCases: "Investigação documental e casos difíceis", supportsVision: true, recommendedForScore: true },
    { value: "openai/gpt-4o-mini", label: "GPT-4o Mini", provider: "OpenAI via Next", providerId: "lovable", free: true, cost: "Gratuito", desc: "Resposta rápida com suporte multimodal", useCases: "Triagem e análises rápidas", supportsVision: true, recommendedForScore: true },
    { value: "openai/gpt-4o", label: "GPT-4o", provider: "OpenAI via Next", providerId: "lovable", free: true, cost: "Gratuito", desc: "Modelo avançado multimodal", useCases: "Raciocínio complexo e estratégia", supportsVision: true, recommendedForScore: true },
    
    // Groq / OpenRouter Production Models
    { value: "groq/openai/gpt-oss-120b", label: "GPT-OSS 120B ⚡", provider: "Groq", providerId: "groq", free: true, cost: "Gratuito (texto)", desc: "Excelente para texto e lógica", useCases: "Análises textuais e raciocínio", supportsVision: false, recommendedForScore: false },
    { value: "groq/meta-llama/llama-4-maverick-17b-128e-instruct", label: "Llama 4 Maverick (Vision) ⚡", provider: "Groq", providerId: "groq", free: true, cost: "Gratuito (imagem)", desc: "Modelo multimodal com suporte a imagem (Produção)", useCases: "Score com PDFs renderizados, prints e documentos", supportsVision: true, recommendedForScore: true },
    { value: "groq/meta-llama/llama-4-scout-17b-16e-instruct", label: "Llama 4 Scout (Vision) ⚡", provider: "Groq", providerId: "groq", free: true, cost: "Gratuito (imagem)", desc: "Multimodal compacto e eficiente (Produção)", useCases: "Análise de score com múltiplas páginas e imagens", supportsVision: true, recommendedForScore: true },
    { value: "groq/gpt-oss-120b-instruct", label: "GPT-OSS 120B 🧠", provider: "Groq", providerId: "groq", free: true, cost: "Gratuito", desc: "Modelo de altíssima escala para lógica complexa", useCases: "Raciocínio profundo e código", supportsVision: false, recommendedForScore: false },
    { value: "groq/gpt-oss-20b-instruct", label: "GPT-OSS 20B ⚡", provider: "Groq", providerId: "groq", free: true, cost: "Gratuito", desc: "Versão rápida do GPT-OSS", useCases: "Análises rápidas e eficientes", supportsVision: false, recommendedForScore: false },
    { value: "groq/compound-17b-v1-instruct", label: "Compound 17B 🔬", provider: "Groq", providerId: "groq", free: true, cost: "Gratuito", desc: "Modelo especializado em pesquisa e síntese", useCases: "Cruzamento de dados fiscais e contábeis", supportsVision: false, recommendedForScore: false },
    { value: "groq/qwen/qwen3-32b", label: "Qwen 3 32B ⚡", provider: "Groq", providerId: "groq", free: true, cost: "Gratuito (texto)", desc: "Muito bom em lógica e cálculos", useCases: "Programação e cálculos", supportsVision: false, recommendedForScore: false },
    { value: "groq/qwen/qwen-3.6-72b-preview", label: "Qwen 3.6 72B (Preview) 🚀", provider: "Groq", providerId: "groq", free: true, cost: "Gratuito", desc: "Última versão do Qwen com alta capacidade", useCases: "Análises avançadas", supportsVision: false, recommendedForScore: false },
    { value: "groq/llama-3.1-8b-instant", label: "Llama 3.1 8B ⚡", provider: "Groq", providerId: "groq", free: true, cost: "Gratuito (texto)", desc: "Ultra-rápido para respostas curtas", useCases: "Triagem e respostas rápidas", supportsVision: false, recommendedForScore: false },
    { value: "groq/gemma2-9b-it", label: "Gemma 2 9B ⚡", provider: "Groq", providerId: "groq", free: true, cost: "Gratuito (texto)", desc: "Compacto e eficiente", useCases: "Resumos e classificação", supportsVision: false, recommendedForScore: false },
    
    { value: "x-ai/grok-2-1212", label: "Grok 2", provider: "xAI", providerId: "grok", free: false, cost: "Pago", desc: "Modelo premium com visão", useCases: "Análises complexas", supportsVision: true, recommendedForScore: true },
    { value: "x-ai/grok-2-mini-1212", label: "Grok 2 Mini", provider: "xAI", providerId: "grok", free: false, cost: "Pago", desc: "Versão compacta com visão", useCases: "Análises rápidas com imagens", supportsVision: true, recommendedForScore: true },
  ];

  const AI_IMAGE_MODELS = [
    { value: "google/gemini-2.0-flash-exp", label: "Gemini 2.0 Flash Image ⚡", provider: "Next Cloud", free: true, cost: "Gratuito", desc: "Rápido com qualidade pro — ideal para conteúdo" },
    { value: "google/gemini-1.5-pro", label: "Gemini 1.5 Pro Image", provider: "Next Cloud", free: true, cost: "Gratuito", desc: "Qualidade máxima — mais lento" },
    { value: "google/gemini-1.5-flash", label: "Gemini 1.5 Flash Image", provider: "Next Cloud", free: true, cost: "Gratuito", desc: "Geração básica de imagens" },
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
    { key: "monitor_ai_model", label: "Monitor Google Shopping", desc: "IA que extrai specs antes do scraping (recomendado: Groq GPT-OSS 120B ⚡)", icon: "🛒", value: monitorAiModel, setter: setMonitorAiModel, hint: "Para Groq, salve sua chave e verifique o saldo em 'groq_api_key' abaixo. Modelos com prefixo 'groq/' usarão a API da Groq." },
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
        const hasRole = (name: string) => userRoles.some(r => (r.role as string) === name);
        const role = hasRole("admin") || hasRole("superadmin") ? "admin" : hasRole("gerente") ? "gerente" : hasRole("marketing") ? "marketing" : hasRole("financeiro") ? "financeiro" : "user";
        return {
          id: p.id,
          email: p.email || "",
          full_name: p.full_name || "",
          role,
          is_super: hasRole("superadmin"),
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
        "groq_api_key_1", "groq_api_key_2", "groq_api_key_3",
        "enable_ai_insights", "enable_whatsapp_integration", "enable_audit_tools"
      ]);
      if (data) {
        const keys: Record<string, string> = { groq_api_key: "", grok_api_key: "", openai_api_key: "", gemini_api_key: "", pexels_api_key: "", unsplash_api_key: "", pixabay_api_key: "", stability_api_key: "", scraper_api_key: "" };
        let loadedGroqKey = "";
        const flags: Record<string, boolean> = {};
        data.forEach((s: any) => {
          if (["enable_ai_insights", "enable_whatsapp_integration", "enable_audit_tools"].includes(s.key)) {
            flags[s.key] = s.value === "true";
          }
          if (s.key === "sheets_url") setSheetsUrl(s.value || "");
          if (s.key === "sheets_gid") setSheetsGid(s.value || "0");
          if (s.key === "ai_model") setAiModel(s.value || `${GROQ_PREFIX}${DEFAULT_TEXT_MODEL}`);
          if (s.key === "ai_image_model") setAiImageModel(s.value || "google/gemini-2.0-flash-exp");
          if (s.key === "score_ai_model") setScoreAiModel(s.value || `${GROQ_PREFIX}${DEFAULT_SCORE_VISION_MODEL}`);
          if (s.key === "content_ai_model") setContentAiModel(s.value || "");
          if (s.key === "monitor_ai_model") setMonitorAiModel(s.value || "google/gemini-1.5-flash");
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
        });
        setAiKeys(keys);
        setFeatureFlags(flags);
        if (loadedGroqKey) {
          loadGroqModels(loadedGroqKey);
        }
      }
    };
    loadSettings();
  }, [loadUsers, loadCategories, loadAiTokens, loadCustomLinks]);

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
      // Busca todas as transportadoras distintas emitidas nas NFs (freight_records)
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

  const handleSaveSettings = async () => {
    setSavingSettings(true);
    try {
      await Promise.all([
        (supabase as any).from("system_settings").upsert({ key: "sheets_url", value: sheetsUrl, updated_at: new Date().toISOString() }, { onConflict: "key" }),
        (supabase as any).from("system_settings").upsert({ key: "sheets_gid", value: sheetsGid, updated_at: new Date().toISOString() }, { onConflict: "key" }),
        (supabase as any).from("system_settings").upsert({ key: "ai_model", value: aiModel, updated_at: new Date().toISOString() }, { onConflict: "key" }),
        (supabase as any).from("system_settings").upsert({ key: "ai_image_model", value: aiImageModel, updated_at: new Date().toISOString() }, { onConflict: "key" }),
        (supabase as any).from("system_settings").upsert({ key: "score_ai_model", value: scoreAiModel, updated_at: new Date().toISOString() }, { onConflict: "key" }),
        (supabase as any).from("system_settings").upsert({ key: "content_ai_model", value: contentAiModel, updated_at: new Date().toISOString() }, { onConflict: "key" }),
        (supabase as any).from("system_settings").upsert({ key: "monitor_ai_model", value: monitorAiModel, updated_at: new Date().toISOString() }, { onConflict: "key" }),
        ...Object.entries(aiKeys).map(([k, v]) =>
          (supabase as any).from("system_settings").upsert({ key: k, value: v, updated_at: new Date().toISOString() }, { onConflict: "key" })
        ),
        (supabase as any).from("system_settings").upsert({ key: "google_feed_url", value: googleFeedUrl, updated_at: new Date().toISOString() }, { onConflict: "key" }),
        (supabase as any).from("system_settings").upsert({ key: "magento_url", value: magentoUrl, updated_at: new Date().toISOString() }, { onConflict: "key" }),
        (supabase as any).from("system_settings").upsert({ key: "magento_consumer_key", value: magentoConsumerKey, updated_at: new Date().toISOString() }, { onConflict: "key" }),
        (supabase as any).from("system_settings").upsert({ key: "magento_consumer_secret", value: magentoConsumerSecret, updated_at: new Date().toISOString() }, { onConflict: "key" }),
        (supabase as any).from("system_settings").upsert({ key: "magento_access_token", value: magentoAccessToken, updated_at: new Date().toISOString() }, { onConflict: "key" }),
        (supabase as any).from("system_settings").upsert({ key: "magento_username", value: magentoUsername, updated_at: new Date().toISOString() }, { onConflict: "key" }),
        (supabase as any).from("system_settings").upsert({ key: "magento_password", value: magentoPassword, updated_at: new Date().toISOString() }, { onConflict: "key" }),
      ]);
      toast({ title: "Configuração salva", description: "Configurações atualizadas." });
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

      const ignored = Array.isArray(result.ignored_category_ids) ? result.ignored_category_ids.length : 0;
      if (ignored > 0) {
        toast({
          title: "Usuário criado com aviso",
          description: `${newEmail} criado, mas ${ignored} categoria(s) não foram salvas: o vínculo de vendedor aceita apenas uma categoria.`,
          variant: "destructive",
        });
      } else {
        toast({ title: "Usuário criado", description: `${newEmail} adicionado com sucesso.` });
      }
      setNewEmail(""); setNewPassword(""); setNewName("");
      setNewRole("user"); setNewSellerName(""); setNewCategoryIds([]);
      setNewAnalysesPerDay(2);
      setNewPerms(presetForRole("user"));
      loadUsers(); loadAiTokens();
    } catch (err: any) {
      toast({ title: "Erro", description: err.message, variant: "destructive" });
    } finally { setCreating(false); }
  };

  const setPermissions = async (userId: string, values: Record<string, boolean>) => {
    const rows = Object.entries(values).map(([menu_key, allowed]) => ({ user_id: userId, menu_key, allowed }));
    if (rows.length === 0) return;
    const { error } = await supabase.from("user_menu_permissions").upsert(rows, { onConflict: "user_id,menu_key" });
    if (error) {
      toast({ title: "Erro", description: error.message, variant: "destructive" });
      return;
    }
    setUsers(prev => prev.map(u => u.id === userId ? { ...u, permissions: { ...u.permissions, ...values } } : u));
  };

  const changeRole = async (userId: string, role: AccessRole) => {
    const target = users.find(u => u.id === userId);
    if (!target || target.role === role) return;
    if (!isSuperAdmin && (role === "admin" || target.role === "admin")) {
      toast({ title: "Somente o super admin", description: "Só o super admin cria ou altera administradores.", variant: "destructive" });
      return;
    }
    if (target.is_super) {
      toast({ title: "Não permitido", description: "O perfil de super admin só é alterado direto no banco.", variant: "destructive" });
      return;
    }
    if (userId === currentUser?.id && role !== "admin") {
      toast({ title: "Não permitido", description: "Você não pode remover o seu próprio acesso de administrador.", variant: "destructive" });
      return;
    }
    const { error: delErr } = await supabase.from("user_roles").delete().eq("user_id", userId);
    if (delErr) { toast({ title: "Erro", description: delErr.message, variant: "destructive" }); return; }
    const { error } = await supabase.from("user_roles").insert({ user_id: userId, role: role as any });
    if (error) { toast({ title: "Erro ao mudar perfil", description: error.message + " — rode o SQL docs/ACESSOS_GERENTE_MARKETING.sql no banco.", variant: "destructive" }); loadUsers(); return; }
    // Marketing parte de tudo bloqueado; os demais mantêm o que já estava configurado.
    if (role === "marketing") await setPermissions(userId, presetForRole("marketing"));
    toast({ title: "Perfil atualizado", description: `${target.full_name || target.email}: ${ROLE_LABELS[role]}` });
    loadUsers();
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
      const { data: { session } } = await supabase.auth.getSession();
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
    <div className="p-3 sm:p-6 lg:p-8 overflow-auto">
      <AnimatedPage>
        <DashboardHeader title="Painel Administrativo" subtitle="Tudo do sistema em um só lugar: usuários, IA, integrações, prompts, módulos e diagnóstico" />

        <Tabs value={activeTab} onValueChange={changeTab} className="mt-2">
          <TabsList className="bg-secondary/50 border border-border mb-4 flex flex-wrap h-auto gap-1 p-1">
            <TabsTrigger value="users" className="gap-1.5 text-xs font-mono"><Users className="w-3.5 h-3.5" /> Usuários</TabsTrigger>
            {isSuperAdmin && (<TabsTrigger value="configuracoes" className="gap-1.5 text-xs font-mono"><Settings className="w-3.5 h-3.5" /> Configurações</TabsTrigger>)}
            {isSuperAdmin && (<TabsTrigger value="ia" className="gap-1.5 text-xs font-mono"><Brain className="w-3.5 h-3.5" /> IA e 9Router</TabsTrigger>)}
            {isSuperAdmin && (<TabsTrigger value="ecommerce" className="gap-1.5 text-xs font-mono"><ShoppingBag className="w-3.5 h-3.5" /> E-commerce</TabsTrigger>)}
            {isSuperAdmin && (<TabsTrigger value="integracao" className="gap-1.5 text-xs font-mono"><Link2 className="w-3.5 h-3.5" /> Integração</TabsTrigger>)}
            {isSuperAdmin && (<TabsTrigger value="mercadolivre" className="gap-1.5 text-xs font-mono"><ShoppingBag className="w-3.5 h-3.5" /> Mercado Livre</TabsTrigger>)}
            <TabsTrigger value="cambio" className="gap-1.5 text-xs font-mono"><Euro className="w-3.5 h-3.5" /> Câmbio</TabsTrigger>
            {isSuperAdmin && (<TabsTrigger value="whatsapp" className="gap-1.5 text-xs font-mono"><MessageSquare className="w-3.5 h-3.5" /> WhatsApp</TabsTrigger>)}
            <TabsTrigger value="transportadoras" className="gap-1.5 text-xs font-mono"><Truck className="w-3.5 h-3.5" /> Transportadoras</TabsTrigger>
            <TabsTrigger value="repositorio" className="gap-1.5 text-xs font-mono"><HardDrive className="w-3.5 h-3.5" /> Repositório</TabsTrigger>
            {isSuperAdmin && (<TabsTrigger value="colunas" className="gap-1.5 text-xs font-mono"><FileSpreadsheet className="w-3.5 h-3.5" /> Colunas</TabsTrigger>)}
            <TabsTrigger value="links" className="gap-1.5 text-xs font-mono"><ExternalLink className="w-3.5 h-3.5" /> Links</TabsTrigger>
            <TabsTrigger value="notifications" className="gap-1.5 text-xs font-mono"><Bell className="w-3.5 h-3.5" /> Notificações</TabsTrigger>
            <TabsTrigger value="alertas" className="gap-1.5 text-xs font-mono"><BellRing className="w-3.5 h-3.5" /> Alertas</TabsTrigger>
            <TabsTrigger value="flags" className="gap-1.5 text-xs font-mono"><Zap className="w-3.5 h-3.5" /> Módulos</TabsTrigger>
            <TabsTrigger value="logs" className="gap-1.5 text-xs font-mono"><Activity className="w-3.5 h-3.5" /> Logs</TabsTrigger>
            <TabsTrigger value="health" className="gap-1.5 text-xs font-mono"><Shield className="w-3.5 h-3.5" /> Diagnóstico</TabsTrigger>
          </TabsList>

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
              <Button onClick={handleSaveSettings} disabled={savingSettings} className="gap-2 font-mono">
                {savingSettings ? <Loader2 className="w-4 h-4 animate-spin" /> : <Save className="w-4 h-4" />}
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
                <Input type="email" value={newEmail} onChange={e => setNewEmail(e.target.value)} placeholder="email@example.com" className="h-10 bg-secondary/50" />
              </div>
              <div>
                <label className="text-[10px] font-mono uppercase text-muted-foreground block mb-1.5">Senha</label>
                <Input type="password" value={newPassword} onChange={e => setNewPassword(e.target.value)} placeholder="Senha forte" className="h-10 bg-secondary/50" />
              </div>
              <div>
                <label className="text-[10px] font-mono uppercase text-muted-foreground block mb-1.5">Perfil</label>
                <select value={newRole} onChange={e => { const r = e.target.value as AccessRole; setNewRole(r); setNewPerms({ ...presetForRole(r), ...Object.fromEntries(customLinks.map(l => [`/link/${l.id}`, r !== "marketing"])) }); }}
                  className="w-full h-10 px-3 bg-secondary/50 border border-border rounded-lg text-sm font-mono text-foreground">
                  <option value="user">Vendedor (vê só as próprias vendas)</option>
                  <option value="gerente">Gerente (vê todo o sistema)</option>
                  <option value="marketing">Marketing (acessos escolhidos)</option>
                  <option value="financeiro">Financeiro</option>
                  {isSuperAdmin && <option value="admin">Administrador</option>}
                </select>
              </div>
            </div>

            <div className="flex items-center gap-4 mb-4 p-4 rounded-lg bg-accent/5 border border-accent/20">
              <Zap className="w-4 h-4 text-accent flex-shrink-0" />
              <div className="flex-1">
                <label className="text-[10px] font-mono uppercase text-muted-foreground block mb-1.5">Análises de IA por dia</label>
                <div className="flex items-center gap-3">
                  <Input type="number" min={0} max={50} value={newAnalysesPerDay} onChange={e => setNewAnalysesPerDay(Math.max(0, parseInt(e.target.value) || 0))}
                    className="h-10 bg-secondary/50 w-24 text-center font-mono font-bold" />
                  <span className="text-xs text-muted-foreground font-mono">
                    = <strong className="text-accent">{newAnalysesPerDay * new Date(new Date().getFullYear(), new Date().getMonth() + 1, 0).getDate()}</strong> tokens/mês
                  </span>
                </div>
              </div>
            </div>

            {newRole === "user" && (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 mb-4 p-4 rounded-lg bg-secondary/30 border border-border">
                <div>
                  <label className="text-[10px] font-mono uppercase text-muted-foreground block mb-1.5 flex items-center justify-between">
                    <span className="flex items-center gap-1"><Link2 className="w-3 h-3" /> Nome do Vendedor</span>
                    <button onClick={async () => {
                      const all: string[] = [];
                      let from = 0;
                      setSyncingSellers(true);
                      while (true) {
                        const { data } = await supabase.from("sales_orders").select("vendedora").range(from, from + 999);
                        if (!data || data.length === 0) break;
                        data.forEach(d => { if (d.vendedora) all.push(d.vendedora); });
                        from += 1000;
                        if (data.length < 1000) break;
                      }
                      setActiveSellers([...new Set(all)].sort());
                      setSyncingSellers(false);
                      toast({ title: "Lista de vendedores atualizada" });
                    }} disabled={syncingSellers} className="text-[9px] text-primary hover:underline flex items-center gap-0.5">
                      {syncingSellers ? <Loader2 className="w-2 h-2 animate-spin" /> : <RefreshCw className="w-2 h-2" />} Atualizar
                    </button>
                  </label>
                  <select value={newSellerName} onChange={e => setNewSellerName(e.target.value)}
                    className="w-full h-10 px-3 bg-background border border-border rounded-lg text-sm font-mono text-foreground">
                    <option value="">Selecione o vendedor</option>
                    {activeSellers.map(s => <option key={s} value={s}>{s}</option>)}
                  </select>
                </div>
                <div>
                  <label className="text-[10px] font-mono uppercase text-muted-foreground block mb-1.5">Setores</label>
                  <div className="flex flex-wrap gap-2 p-2 bg-background border border-border rounded-lg min-h-[40px]">
                    {categories.map(c => {
                      const selected = newCategoryIds.includes(c.id);
                      return (
                        <button key={c.id} type="button"
                          onClick={() => setNewCategoryIds(prev => selected ? prev.filter(id => id !== c.id) : [...prev, c.id])}
                          className={`px-2.5 py-1 rounded-md text-xs font-mono transition-colors ${selected ? "bg-primary text-primary-foreground" : "bg-secondary text-muted-foreground hover:bg-secondary/80"}`}>
                          {c.name}
                        </button>
                      );
                    })}
                    {categories.length === 0 && <span className="text-xs text-muted-foreground">Nenhum setor cadastrado</span>}
                  </div>
                </div>
              </div>
            )}

            <div className="mb-5">
              <label className="text-[10px] font-mono uppercase text-muted-foreground block mb-3">Permissões de Menu e Submenus</label>
              <PermissionMatrix
                role={newRole}
                value={newPerms}
                customLinks={customLinks.map(l => ({ key: `/link/${l.id}`, label: `🔗 ${l.label}` }))}
                onChange={(key, allowed) => setNewPerms(p => ({ ...p, [key]: allowed }))}
                onBulk={(vals) => setNewPerms(p => ({ ...p, ...vals }))}
              />
            </div>

            <Button onClick={handleCreateUser} disabled={creating || !newEmail || !newPassword} className="gap-2 font-mono bg-gradient-to-r from-primary to-accent">
              {creating ? <Loader2 className="w-4 h-4 animate-spin" /> : <UserPlus className="w-4 h-4" />}
              Criar Usuário
            </Button>
          </AnimatedCard>

          {/* Users List */}
          <AnimatedCard delay={0.15} className="rounded-xl border border-border bg-card p-6">
            <h3 className="text-sm font-mono font-bold text-foreground flex items-center gap-2 mb-5">
              <Users className="w-4 h-4 text-primary" /> Usuários Cadastrados ({users.length})
            </h3>

            {loading ? (
              <div className="flex justify-center py-8">
                <Loader2 className="w-6 h-6 animate-spin text-primary" />
              </div>
            ) : users.length === 0 ? (
              <p className="text-sm text-muted-foreground font-mono text-center py-8">Nenhum usuário encontrado.</p>
            ) : (
              <div className="space-y-6">
                {users.map(u => (
                  <div key={u.id} className="rounded-lg border border-border bg-secondary/30 p-5">
                    <div className="flex items-center justify-between mb-4 flex-wrap gap-2">
                      <div className="flex-1">
                        {editingUserId === u.id ? (
                          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                            <div>
                              <label className="text-[10px] font-mono uppercase text-muted-foreground block mb-1">Nome</label>
                              <Input value={editName} onChange={e => setEditName(e.target.value)} placeholder="Nome completo" className="h-9 bg-background text-sm" />
                            </div>
                            <div>
                              <label className="text-[10px] font-mono uppercase text-muted-foreground block mb-1">E-mail</label>
                              <Input type="email" value={editEmail} onChange={e => setEditEmail(e.target.value)} placeholder="email@example.com" className="h-9 bg-background text-sm" />
                            </div>
                            <div>
                              <label className="text-[10px] font-mono uppercase text-muted-foreground block mb-1 flex items-center gap-1">
                                <KeyRound className="w-3 h-3" /> Nova Senha (opcional)
                              </label>
                              <Input type="password" value={editPassword} onChange={e => setEditPassword(e.target.value)} placeholder="Deixe vazio para manter" className="h-9 bg-background text-sm" />
                            </div>
                          </div>
                        ) : (
                          <>
                            <div className="flex items-center gap-2">
                              <span className="text-sm font-bold text-foreground">{u.full_name || u.email}</span>
                              {u.role === "admin" && (
                                <span className="px-2 py-0.5 rounded-full bg-primary/15 text-primary text-[10px] font-mono flex items-center gap-1">
                                  <Shield className="w-3 h-3" /> {u.is_super ? "Super Admin" : "Admin"}
                                </span>
                              )}
                              {u.role === "gerente" && (
                                <span className="px-2 py-0.5 rounded-full bg-primary/15 text-primary text-[10px] font-mono flex items-center gap-1">
                                  <Shield className="w-3 h-3" /> Gerente
                                </span>
                              )}
                              {u.role === "marketing" && (
                                <span className="px-2 py-0.5 rounded-full bg-accent/15 text-accent text-[10px] font-mono flex items-center gap-1">
                                  <Zap className="w-3 h-3" /> Marketing
                                </span>
                              )}
                              {u.role === "financeiro" && (
                                <span className="px-2 py-0.5 rounded-full bg-accent/15 text-accent text-[10px] font-mono flex items-center gap-1">
                                  <DollarSign className="w-3 h-3" /> Financeiro
                                </span>
                              )}
                            </div>
                            <p className="text-xs text-muted-foreground font-mono mt-0.5">{u.email}</p>
                          </>
                        )}
                      </div>
                      <div className="flex items-center gap-1.5">
                        {editingUserId === u.id ? (
                          <>
                            <Button size="sm" variant="ghost" onClick={cancelEditing} className="h-8 w-8 p-0">
                              <X className="w-4 h-4" />
                            </Button>
                            <Button size="sm" onClick={() => handleSaveUser(u.id)} disabled={savingUser} className="h-8 gap-1.5 font-mono text-xs">
                              {savingUser ? <Loader2 className="w-3 h-3 animate-spin" /> : <Check className="w-3 h-3" />}
                              Salvar
                            </Button>
                          </>
                        ) : (
                          <Button size="sm" variant="ghost" onClick={() => startEditing(u)} className="h-8 gap-1.5 text-muted-foreground hover:text-foreground">
                            <Pencil className="w-3.5 h-3.5" />
                            <span className="text-xs font-mono">Editar</span>
                          </Button>
                        )}
                      </div>
                    </div>

                    <div className="flex items-center gap-3 mb-4 flex-wrap">
                      <span className="text-[10px] font-mono uppercase text-muted-foreground whitespace-nowrap">Perfil:</span>
                      <select value={u.role} onChange={(e) => changeRole(u.id, e.target.value as AccessRole)}
                        className="h-8 px-2 bg-secondary/50 border border-border rounded-lg text-xs font-mono text-foreground">
                        {(Object.keys(ROLE_LABELS) as AccessRole[]).filter(r => isSuperAdmin || r !== "admin" || u.role === "admin").map(r => <option key={r} value={r}>{ROLE_LABELS[r]}</option>)}
                      </select>
                    </div>

                    {/* Seller Assignment */}
                    {u.role === "user" && (
                      <div className="flex items-center gap-3 mb-4 p-3 rounded-lg bg-background/50 border border-border flex-wrap">
                        <span className="text-[10px] font-mono uppercase text-muted-foreground whitespace-nowrap">Vendedor:</span>
                        <select
                          value={u.seller_name || ""}
                          onChange={(e) => updateSellerAssignment(u.id, e.target.value, u.category_ids)}
                          className="h-8 px-2 bg-secondary/50 border border-border rounded-lg text-xs font-mono text-foreground min-w-[160px]"
                        >
                          <option value="">Selecione</option>
                          {activeSellers.map(s => <option key={s} value={s}>{s}</option>)}
                        </select>
                        <span className="text-[10px] font-mono uppercase text-muted-foreground whitespace-nowrap">Setores:</span>
                        <div className="flex flex-wrap gap-1.5">
                          {categories.map(c => {
                            const selected = u.category_ids.includes(c.id);
                            return (
                              <button key={c.id} type="button"
                                onClick={() => {
                                  const newIds = selected ? u.category_ids.filter(id => id !== c.id) : [...u.category_ids, c.id];
                                  updateSellerAssignment(u.id, u.seller_name || "", newIds);
                                }}
                                className={`px-2 py-0.5 rounded-md text-[10px] font-mono transition-colors ${selected ? "bg-primary text-primary-foreground" : "bg-secondary text-muted-foreground hover:bg-secondary/80"}`}>
                                {c.name}
                              </button>
                            );
                          })}
                        </div>
                      </div>
                    )}

                    <PermissionMatrix
                      role={u.role as AccessRole}
                      value={u.permissions}
                      customLinks={customLinks.map(l => ({ key: `/link/${l.id}`, label: `🔗 ${l.label}` }))}
                      onChange={(key, allowed) => setPermissions(u.id, { [key]: allowed })}
                      onBulk={(vals) => setPermissions(u.id, vals)}
                    />

                    {/* AI Tokens Management */}
                    <div className="mt-4 p-3 rounded-lg bg-accent/5 border border-accent/20">
                      <div className="flex items-center gap-2 mb-2">
                        <Zap className="w-3.5 h-3.5 text-accent" />
                        <span className="text-[10px] font-mono uppercase text-muted-foreground">Tokens de IA</span>
                      </div>
                      {aiTokensMap[u.id] ? (
                        <div className="flex items-center gap-4 flex-wrap">
                          <div className="flex items-center gap-2">
                            <span className="text-[10px] font-mono text-muted-foreground">Por dia:</span>
                            <Input type="number" min={0} max={50}
                              value={aiTokensMap[u.id].analyses_per_day}
                              onChange={async (e) => {
                                const val = Math.max(0, parseInt(e.target.value) || 0);
                                const daysInMonth = new Date(new Date().getFullYear(), new Date().getMonth() + 1, 0).getDate();
                                await (supabase as any).from("ai_tokens").update({
                                  analyses_per_day: val,
                                  tokens_remaining: val * daysInMonth,
                                  updated_at: new Date().toISOString(),
                                }).eq("user_id", u.id);
                                loadAiTokens();
                                toast({ title: "Tokens atualizados", description: `${val} análises/dia = ${val * daysInMonth} tokens/mês` });
                              }}
                              className="h-7 w-16 text-center font-mono text-xs bg-background"
                            />
                          </div>
                          <div className="flex items-center gap-2">
                            <span className="text-[10px] font-mono text-muted-foreground">Restantes:</span>
                            <span className={`font-mono text-sm font-bold ${aiTokensMap[u.id].tokens_remaining > 0 ? "text-accent" : "text-destructive"}`}>
                              {aiTokensMap[u.id].tokens_remaining}
                            </span>
                          </div>
                          <Button size="sm" variant="outline" className="h-7 text-[10px] font-mono gap-1" onClick={async () => {
                            const t = aiTokensMap[u.id];
                            const daysInMonth = new Date(new Date().getFullYear(), new Date().getMonth() + 1, 0).getDate();
                            await (supabase as any).from("ai_tokens").update({
                              tokens_remaining: t.analyses_per_day * daysInMonth,
                              updated_at: new Date().toISOString(),
                            }).eq("user_id", u.id);
                            loadAiTokens();
                            toast({ title: "Tokens resetados", description: `${t.analyses_per_day * daysInMonth} tokens restaurados` });
                          }}>
                            Resetar Tokens
                          </Button>
                          <Button size="sm" variant="outline" className="h-7 text-[10px] font-mono gap-1" onClick={async () => {
                            const extra = parseInt(prompt("Quantos tokens extras adicionar?") || "0");
                            if (extra > 0) {
                              await (supabase as any).from("ai_tokens").update({
                                tokens_remaining: aiTokensMap[u.id].tokens_remaining + extra,
                                updated_at: new Date().toISOString(),
                              }).eq("user_id", u.id);
                              loadAiTokens();
                              toast({ title: "Tokens adicionados", description: `+${extra} tokens` });
                            }
                          }}>
                            <Plus className="w-3 h-3" /> Adicionar
                          </Button>
                        </div>
                      ) : (
                        <Button size="sm" variant="outline" className="h-7 text-[10px] font-mono gap-1" onClick={async () => {
                          const daysInMonth = new Date(new Date().getFullYear(), new Date().getMonth() + 1, 0).getDate();
                          await (supabase as any).from("ai_tokens").insert({
                            user_id: u.id,
                            analyses_per_day: 2,
                            tokens_remaining: 2 * daysInMonth,
                            month: new Date().getMonth() + 1,
                            year: new Date().getFullYear(),
                          });
                          loadAiTokens();
                          toast({ title: "Tokens criados", description: `${2 * daysInMonth} tokens/mês para ${u.full_name || u.email}` });
                        }}>
                          <Zap className="w-3 h-3" /> Configurar Tokens
                        </Button>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </AnimatedCard>
            </TabsContent>

          <TabsContent value="configuracoes">
            <Suspense fallback={<TabFallback />}><ConfiguracoesPageLazy embedded /></Suspense>
          </TabsContent>

          <TabsContent value="ia">
            <AnimatedCard delay={0.1} className="rounded-xl border border-border bg-card p-6">
              <h3 className="text-sm font-mono font-bold text-foreground flex items-center gap-2 mb-2">
                <Zap className="w-4 h-4 text-primary" /> Provedores de IA, 9Router e roteamento
              </h3>
              <p className="text-xs text-muted-foreground mb-5">
                Chaves, modelos e o teste de leitura de imagem + PDF. Os prompts (incluindo o de análise de crédito e as regras de pagamento) ficam em Configurações, na seção de IA.
              </p>
              <AiProvidersManager />
            </AnimatedCard>
          </TabsContent>

            <TabsContent value="ecommerce">
              <AnimatedCard delay={0.02} className="rounded-xl border border-border bg-card p-6">
                <h3 className="text-sm font-mono font-bold text-foreground flex items-center gap-2 mb-2">
                  <ShoppingBag className="w-4 h-4 text-primary" /> Configuração Magento — E-commerce Health
                </h3>
                <p className="text-xs text-muted-foreground mb-6">
                  Configure as credenciais da API REST do Magento para o módulo E-commerce Health analisar o catálogo de produtos.
                </p>

                <div className="space-y-4 max-w-lg">
                  <div>
                    <label className="text-[10px] font-mono uppercase text-muted-foreground block mb-1.5">URL Base da API REST</label>
                    <Input value={magentoUrl} onChange={e => setMagentoUrl(e.target.value)}
                      placeholder="https://seusite.com.br/rest"
                      className="h-10 bg-secondary/50 font-mono text-xs" />
                  </div>
                  <div className="grid grid-cols-2 gap-4">
                    <div>
                      <label className="text-[10px] font-mono uppercase text-muted-foreground block mb-1.5">Consumer Key</label>
                      <Input value={magentoConsumerKey} onChange={e => setMagentoConsumerKey(e.target.value)}
                        placeholder="Consumer Key" className="h-10 bg-secondary/50 font-mono text-xs" />
                    </div>
                    <div>
                      <label className="text-[10px] font-mono uppercase text-muted-foreground block mb-1.5">Consumer Secret</label>
                      <Input type="password" value={magentoConsumerSecret} onChange={e => setMagentoConsumerSecret(e.target.value)}
                        placeholder="Consumer Secret" className="h-10 bg-secondary/50 font-mono text-xs" />
                    </div>
                    <div>
                      <label className="text-[10px] font-mono uppercase text-muted-foreground block mb-1.5">Access Token (Opcional)</label>
                      <Input type="password" value={magentoAccessToken} onChange={e => setMagentoAccessToken(e.target.value)}
                        placeholder="Integration Token" className="h-10 bg-secondary/50 font-mono text-xs" />
                    </div>
                  </div>
                  <div className="grid grid-cols-2 gap-4">
                    <div>
                      <label className="text-[10px] font-mono uppercase text-muted-foreground block mb-1.5">Usuário Admin</label>
                      <Input value={magentoUsername} onChange={e => setMagentoUsername(e.target.value)}
                        placeholder="admin_user" className="h-10 bg-secondary/50 font-mono text-xs" />
                    </div>
                    <div>
                      <label className="text-[10px] font-mono uppercase text-muted-foreground block mb-1.5">Senha Admin</label>
                      <Input type="password" value={magentoPassword} onChange={e => setMagentoPassword(e.target.value)}
                        placeholder="••••••" className="h-10 bg-secondary/50 font-mono text-xs" />
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center gap-3">
                    <Button onClick={handleSaveSettings} disabled={savingSettings} className="gap-2 font-mono">
                      {savingSettings ? <Loader2 className="w-4 h-4 animate-spin" /> : <Save className="w-4 h-4" />}
                      Salvar Credenciais
                    </Button>
                    <Button onClick={handleTestMagento} disabled={testingMagento} variant="outline" className="gap-2 font-mono">
                      {testingMagento ? <Loader2 className="w-4 h-4 animate-spin" /> : <Zap className="w-4 h-4" />}
                      Testar Integração
                    </Button>
                    {magentoTestResult && (
                      <span className={cn(
                        "text-xs font-mono px-3 py-1.5 rounded-md border",
                        magentoTestResult.ok
                          ? "bg-accent/10 text-accent border-accent/30"
                          : "bg-destructive/10 text-destructive border-destructive/30"
                      )}>
                        {magentoTestResult.ok ? "✓ " : "✗ "}{magentoTestResult.message}
                      </span>
                    )}
                  </div>
                </div>

                <div className="mt-6 p-3 rounded-md bg-primary/5 border border-primary/20">
                  <p className="text-[10px] text-muted-foreground font-mono">
                    ⚠️ As credenciais são armazenadas de forma segura e utilizadas apenas pela função de análise do catálogo.
                    Apenas administradores podem visualizar e alterar estas configurações.
                  </p>
                </div>
              </AnimatedCard>
            </TabsContent>

          <TabsContent value="integracao">
            <Suspense fallback={<TabFallback />}><EcommerceIntegracaoPageLazy /></Suspense>
          </TabsContent>

          <TabsContent value="mercadolivre">
            <MercadoLivreIntegration />
          </TabsContent>

            <TabsContent value="cambio">
              <AnimatedCard delay={0.02} className="rounded-xl border border-border bg-card p-6">
                <h3 className="text-sm font-mono font-bold text-foreground flex items-center gap-2 mb-4">
                  <Euro className="w-4 h-4 text-primary" /> Configurações do Monitor de Câmbio
                </h3>
                <p className="text-xs text-muted-foreground mb-4">
                  Controle global dos alertas de variação do câmbio EUR/BRL para todos os usuários.
                </p>
                <CambioAdminSettings />
              </AnimatedCard>
            </TabsContent>

            <TabsContent value="whatsapp">
              <WhatsAppInboxesManager />
            </TabsContent>

            <TabsContent value="transportadoras">
              <AnimatedCard delay={0.05} className="rounded-xl border border-border bg-card p-6">
                <h3 className="text-sm font-mono font-bold text-foreground flex items-center gap-2 mb-4">
                  <Truck className="w-4 h-4 text-primary" /> Cadastro de Transportadoras
                </h3>
                <p className="text-xs text-muted-foreground mb-4">Cadastre as transportadoras que aparecerão como opção no módulo de fretes. Use o botão abaixo para importar automaticamente qualquer transportadora nova emitida nas NFs.</p>
                <div className="flex gap-2 mb-3">
                  <Input value={newTranspName} onChange={e => setNewTranspName(e.target.value)} placeholder="Nome da transportadora" className="h-9 bg-secondary/50 text-sm" />
                  <Button size="sm" onClick={handleCreateTransp} disabled={!newTranspName.trim()} className="font-mono text-xs gap-1">
                    <Plus className="w-3.5 h-3.5" /> Cadastrar
                  </Button>
                </div>
                <Button size="sm" variant="outline" onClick={handleSyncTranspFromNFs} disabled={syncingTransp} className="font-mono text-xs gap-1 mb-4 w-full">
                  {syncingTransp ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <RefreshCw className="w-3.5 h-3.5" />}
                  Sincronizar das NFs
                </Button>
                <div className="space-y-2 max-h-72 overflow-y-auto">
                  {transpCatalog.map(t => (
                    <div key={t.id} className="flex items-center justify-between px-3 py-2 rounded-lg bg-secondary/40 border border-border">
                      <div className="flex items-center gap-2">
                        <Truck className="w-3.5 h-3.5 text-primary" />
                        <span className="text-xs font-mono text-foreground">{t.nome}</span>
                      </div>
                      <button onClick={() => handleDeleteTransp(t.id)} className="text-destructive/60 hover:text-destructive">
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  ))}
                  {transpCatalog.length === 0 && <p className="text-xs text-muted-foreground text-center py-4">Nenhuma transportadora cadastrada</p>}
                </div>
              </AnimatedCard>
            </TabsContent>

            <TabsContent value="repositorio">
              {/* Google Feed URL auto-sync */}
              <AnimatedCard delay={0.02} className="rounded-xl border border-border bg-card p-6 mb-6">
                <h3 className="text-sm font-mono font-bold text-foreground flex items-center gap-2 mb-4">
                  <Globe className="w-4 h-4 text-primary" /> Google Feed — Sincronização Automática por Link
                </h3>
                <p className="text-xs text-muted-foreground mb-4">
                  Configure o link do XML do Google Shopping Feed. Os preços serão atualizados automaticamente ao clicar em "Sincronizar".
                </p>
                <div className="flex flex-col sm:flex-row gap-3 mb-3">
                  <div className="flex-1 relative">
                    <Globe className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-muted-foreground" />
                    <Input value={googleFeedUrl} onChange={e => setGoogleFeedUrl(e.target.value)}
                      placeholder="https://www.hfmultiferramentas.com.br/media/mageplaza/feed/GoogleShopping_full.xml"
                      className="pl-10 h-10 bg-secondary/50 font-mono text-xs" />
                  </div>
                  <Button onClick={handleSaveSettings} disabled={savingSettings} variant="outline" className="gap-2 font-mono text-xs">
                    {savingSettings ? <Loader2 className="w-4 h-4 animate-spin" /> : <Save className="w-4 h-4" />}
                    Salvar Link
                  </Button>
                  <Button onClick={handleSyncGoogleFeed} disabled={syncingFeed} className="gap-2 font-mono text-xs bg-gradient-to-r from-primary to-accent">
                    {syncingFeed ? <Loader2 className="w-4 h-4 animate-spin" /> : <RefreshCw className="w-4 h-4" />}
                    Sincronizar Feed
                  </Button>
                </div>
                <p className="text-[10px] text-muted-foreground font-mono">
                  Ao sincronizar, os dados existentes do Google Feed serão substituídos pelos dados mais recentes do XML.
                </p>
              </AnimatedCard>

              {/* Repositório Fiscal component */}
              <RepositorioFiscal />
            </TabsContent>

            <TabsContent value="colunas">
              <ColumnMappingPanel />
            </TabsContent>

            <TabsContent value="links">
              <CustomLinksAdmin />
            </TabsContent>

          <TabsContent value="notifications">
            <AnimatedCard delay={0.1} className="rounded-xl border border-border bg-card p-6"><AdminNotifications /></AnimatedCard>
          </TabsContent>

            <TabsContent value="alertas">
              <AnimatedCard delay={0.02} className="rounded-xl border border-border bg-card p-6">
                <AlertRulesManager />
              </AnimatedCard>
            </TabsContent>

          <TabsContent value="flags">
            <AnimatedCard delay={0.1} className="rounded-xl border border-border bg-card p-6">
              <h3 className="text-sm font-mono font-bold text-foreground flex items-center gap-2 mb-5">
                <Zap className="w-4 h-4 text-primary" /> Módulos e Feature Flags
              </h3>
              <p className="text-xs text-muted-foreground mb-5">
                Ative ou desative módulos do sistema para todos os usuários.
              </p>
              <AdminFeatureFlags flags={featureFlags} setFlags={setFeatureFlags} />
            </AnimatedCard>
          </TabsContent>

          <TabsContent value="logs">
            <AnimatedCard delay={0.1} className="rounded-xl border border-border bg-card p-6"><ActivityLogPanel /></AnimatedCard>
          </TabsContent>

          <TabsContent value="health">
            <div className="space-y-4"><IntegrationHealthPanel /><HealthCheck /></div>
          </TabsContent>
        </Tabs>
      </AnimatedPage>
    </div>
  );
};

/* Custom Links Admin sub-component */
const CustomLinksAdmin = () => {
  const [links, setLinks] = useState<{ id: string; label: string; url: string; icon: string; sort_order: number }[]>([]);
  const [newLabel, setNewLabel] = useState("");
  const [newUrl, setNewUrl] = useState("");
  const [newIcon, setNewIcon] = useState("link");
  const [loading, setLoading] = useState(true);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editLabel, setEditLabel] = useState("");
  const [editUrl, setEditUrl] = useState("");
  const [editIcon, setEditIcon] = useState("");

  const ICON_OPTIONS = [
    { value: "link", label: "Link" },
    { value: "external-link", label: "External" },
    { value: "globe", label: "Globe" },
    { value: "file-text", label: "Documento" },
    { value: "bar-chart", label: "Gráfico" },
    { value: "shopping-bag", label: "Loja" },
    { value: "database", label: "Database" },
    { value: "layout-dashboard", label: "Dashboard" },
    { value: "settings", label: "Config" },
    { value: "users", label: "Usuários" },
    { value: "mail", label: "Email" },
    { value: "phone", label: "Telefone" },
    { value: "calendar", label: "Calendário" },
    { value: "clipboard", label: "Clipboard" },
    { value: "truck", label: "Transporte" },
    { value: "package", label: "Pacote" },
  ];

  const loadLinks = useCallback(async () => {
    const { data } = await (supabase as any).from("custom_links").select("*").order("sort_order");
    setLinks(data || []);
    setLoading(false);
    window.dispatchEvent(new Event("custom-links-changed"));
  }, []);

  useEffect(() => { loadLinks(); }, [loadLinks]);

  const handleAdd = async () => {
    if (!newLabel.trim() || !newUrl.trim()) return;
    const { error } = await (supabase as any).from("custom_links").insert({
      label: newLabel.trim(),
      url: newUrl.trim(),
      icon: newIcon,
      sort_order: links.length,
    });
    if (error) {
      toast({ title: "Erro", description: error.message, variant: "destructive" });
      return;
    }
    toast({ title: "Link criado", description: `"${newLabel}" adicionado ao menu` });
    setNewLabel("");
    setNewUrl("");
    setNewIcon("link");
    loadLinks();
  };

  const handleDelete = async (id: string) => {
    await (supabase as any).from("custom_links").delete().eq("id", id);
    toast({ title: "Link removido" });
    loadLinks();
  };

  const startEdit = (link: typeof links[0]) => {
    setEditingId(link.id);
    setEditLabel(link.label);
    setEditUrl(link.url);
    setEditIcon(link.icon || "link");
  };

  const handleSaveEdit = async () => {
    if (!editingId || !editLabel.trim() || !editUrl.trim()) return;
    const { error } = await (supabase as any).from("custom_links").update({
      label: editLabel.trim(),
      url: editUrl.trim(),
      icon: editIcon,
    }).eq("id", editingId);
    if (error) {
      toast({ title: "Erro", description: error.message, variant: "destructive" });
      return;
    }
    toast({ title: "Link atualizado" });
    setEditingId(null);
    loadLinks();
  };

  return (
    <AnimatedCard delay={0.05} className="rounded-xl border border-border bg-card p-6">
      <h3 className="text-sm font-mono font-bold text-foreground flex items-center gap-2 mb-2">
        <ExternalLink className="w-4 h-4 text-primary" /> Links Personalizados
      </h3>
      <p className="text-xs text-muted-foreground mb-5">
        Adicione links que aparecerão como botões no menu lateral. Ao clicar, o conteúdo será exibido integrado na tela do sistema.
      </p>

      <div className="flex flex-col sm:flex-row gap-2 mb-5">
        <select value={newIcon} onChange={e => setNewIcon(e.target.value)}
          className="h-9 px-2 bg-secondary/50 border border-border rounded-lg text-xs font-mono text-foreground w-[120px]">
          {ICON_OPTIONS.map(i => <option key={i.value} value={i.value}>{i.label}</option>)}
        </select>
        <Input value={newLabel} onChange={e => setNewLabel(e.target.value)} placeholder="Nome do botão" className="h-9 bg-secondary/50 text-sm flex-1" />
        <Input value={newUrl} onChange={e => setNewUrl(e.target.value)} placeholder="https://exemplo.com" className="h-9 bg-secondary/50 text-sm flex-[2]" />
        <Button size="sm" onClick={handleAdd} disabled={!newLabel.trim() || !newUrl.trim()} className="font-mono text-xs gap-1">
          <Plus className="w-3.5 h-3.5" /> Adicionar
        </Button>
      </div>

      {loading ? (
        <div className="flex justify-center py-6"><Loader2 className="w-5 h-5 animate-spin text-primary" /></div>
      ) : links.length === 0 ? (
        <p className="text-xs text-muted-foreground text-center py-6 font-mono">Nenhum link personalizado cadastrado</p>
      ) : (
        <div className="space-y-2">
          {links.map(link => (
            <div key={link.id} className="rounded-lg bg-secondary/40 border border-border p-3">
              {editingId === link.id ? (
                <div className="space-y-2">
                  <div className="flex flex-col sm:flex-row gap-2">
                    <select value={editIcon} onChange={e => setEditIcon(e.target.value)}
                      className="h-9 px-2 bg-background border border-border rounded-lg text-xs font-mono text-foreground w-[120px]">
                      {ICON_OPTIONS.map(i => <option key={i.value} value={i.value}>{i.label}</option>)}
                    </select>
                    <Input value={editLabel} onChange={e => setEditLabel(e.target.value)} placeholder="Nome" className="h-9 bg-background text-sm flex-1" />
                    <Input value={editUrl} onChange={e => setEditUrl(e.target.value)} placeholder="URL" className="h-9 bg-background text-sm flex-[2]" />
                  </div>
                  <div className="flex gap-1.5 justify-end">
                    <Button size="sm" variant="ghost" onClick={() => setEditingId(null)} className="h-8 text-xs font-mono gap-1">
                      <X className="w-3 h-3" /> Cancelar
                    </Button>
                    <Button size="sm" onClick={handleSaveEdit} className="h-8 text-xs font-mono gap-1">
                      <Check className="w-3 h-3" /> Salvar
                    </Button>
                  </div>
                </div>
              ) : (
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-3 min-w-0 flex-1">
                    <ExternalLink className="w-3.5 h-3.5 text-primary flex-shrink-0" />
                    <div className="min-w-0">
                      <span className="text-xs font-mono font-bold text-foreground block">{link.label}</span>
                      <span className="text-[10px] text-muted-foreground truncate block">{link.url}</span>
                    </div>
                  </div>
                  <div className="flex items-center gap-1 ml-2">
                    <button onClick={() => startEdit(link)} className="text-muted-foreground hover:text-foreground p-1">
                      <Pencil className="w-3.5 h-3.5" />
                    </button>
                    <button onClick={() => handleDelete(link.id)} className="text-destructive/60 hover:text-destructive p-1">
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>
              )}
            </div>
          ))}
        </div>
      )}
    </AnimatedCard>
  );
};

/* Câmbio Admin Settings sub-component */
const CambioAdminSettings = () => {
  const [popupEnabled, setPopupEnabled] = useState(false);
  const [threshold, setThreshold] = useState("0.03");
  const [saving, setSaving] = useState(false);
  const [loaded, setLoaded] = useState(false);

  // Evolution API
  const [evoEnabled, setEvoEnabled] = useState(false);
  const [evoUrl, setEvoUrl] = useState("");
  const [evoKey, setEvoKey] = useState("");
  const [evoInstance, setEvoInstance] = useState("");
  const [evoNumbers, setEvoNumbers] = useState("");
  const [testingSend, setTestingSend] = useState(false);

  useEffect(() => {
    const load = async () => {
      const { data } = await (supabase as any).from("system_settings").select("key, value").in("key", [
        "cambio_popup_enabled", "cambio_variation_threshold",
        "evolution_api_url", "evolution_api_key", "evolution_instance",
        "evolution_whatsapp_numbers", "evolution_whatsapp_enabled",
      ]);
      if (data) {
        data.forEach((s: any) => {
          if (s.key === "cambio_popup_enabled") setPopupEnabled(s.value === "true");
          if (s.key === "cambio_variation_threshold") setThreshold(s.value || "0.03");
          if (s.key === "evolution_api_url") setEvoUrl(s.value || "");
          if (s.key === "evolution_api_key") setEvoKey(s.value || "");
          if (s.key === "evolution_instance") setEvoInstance(s.value || "");
          if (s.key === "evolution_whatsapp_numbers") setEvoNumbers(s.value || "");
          if (s.key === "evolution_whatsapp_enabled") setEvoEnabled(s.value === "true");
        });
      }
      setLoaded(true);
    };
    load();
  }, []);

  const handleSave = async () => {
    setSaving(true);
    try {
      const ts = new Date().toISOString();
      const normalizedThreshold = threshold.trim().replace(",", ".") || "0.01";

      await Promise.all([
        (supabase as any).from("system_settings").upsert({ key: "cambio_popup_enabled", value: popupEnabled ? "true" : "false", updated_at: ts }, { onConflict: "key" }),
        (supabase as any).from("system_settings").upsert({ key: "cambio_variation_threshold", value: normalizedThreshold, updated_at: ts }, { onConflict: "key" }),
        (supabase as any).from("system_settings").upsert({ key: "evolution_api_url", value: evoUrl, updated_at: ts }, { onConflict: "key" }),
        (supabase as any).from("system_settings").upsert({ key: "evolution_api_key", value: evoKey, updated_at: ts }, { onConflict: "key" }),
        (supabase as any).from("system_settings").upsert({ key: "evolution_instance", value: evoInstance, updated_at: ts }, { onConflict: "key" }),
        (supabase as any).from("system_settings").upsert({ key: "evolution_whatsapp_numbers", value: evoNumbers, updated_at: ts }, { onConflict: "key" }),
        (supabase as any).from("system_settings").upsert({ key: "evolution_whatsapp_enabled", value: evoEnabled ? "true" : "false", updated_at: ts }, { onConflict: "key" }),
      ]);
      toast({ title: "Salvo", description: "Configurações de câmbio e WhatsApp atualizadas." });
    } catch (err: any) {
      toast({ title: "Erro", description: err.message, variant: "destructive" });
    } finally {
      setSaving(false);
    }
  };

  const handleTestSend = async () => {
    setTestingSend(true);
    try {
      const { data, error } = await supabase.functions.invoke("send-whatsapp-cambio", {
        body: { previousRate: 6.1234, currentRate: 6.1534, variation: 0.03 },
      });
      if (error) throw error;
      toast({ title: "✅ Mensagem de teste enviada!", description: "Verifique o WhatsApp dos números configurados." });
    } catch (err: any) {
      toast({ title: "Erro no teste", description: err.message || "Falha ao enviar", variant: "destructive" });
    } finally {
      setTestingSend(false);
    }
  };

  if (!loaded) return <div className="text-xs text-muted-foreground font-mono">Carregando...</div>;

  return (
    <div className="space-y-6">
      {/* Alertas */}
      <div>
        <h4 className="text-xs font-mono font-bold text-foreground mb-3 flex items-center gap-2">
          <BellRing className="w-3.5 h-3.5 text-primary" /> Alertas de Variação
        </h4>
        <div className="space-y-3">
          <div className="flex items-center justify-between p-3 rounded-lg bg-secondary/50 border border-border">
            <div>
              <p className="text-xs font-mono font-bold text-foreground">Popup na tela</p>
              <p className="text-[10px] text-muted-foreground">Exibir alerta popup quando o câmbio variar além do limite</p>
            </div>
            <Switch checked={popupEnabled} onCheckedChange={setPopupEnabled} />
          </div>
          <div className="flex items-center justify-between p-3 rounded-lg bg-secondary/50 border border-border">
            <div>
              <p className="text-xs font-mono font-bold text-foreground">Limite de variação (R$)</p>
              <p className="text-[10px] text-muted-foreground">Alerta quando variar ± este valor desde o último alerta</p>
            </div>
            <Input value={threshold} onChange={e => setThreshold(e.target.value)}
              className="w-24 h-8 text-xs font-mono" placeholder="0.03" />
          </div>
        </div>
      </div>

      {/* Evolution API / WhatsApp */}
      <div className="border-t border-border pt-6">
        <h4 className="text-xs font-mono font-bold text-foreground mb-3 flex items-center gap-2">
          <Zap className="w-3.5 h-3.5 text-accent" /> Notificação WhatsApp (Evolution API)
        </h4>
        <p className="text-[10px] text-muted-foreground mb-4">
          Envie alertas de câmbio via WhatsApp usando a Evolution API. Configure a URL, chave e instância abaixo.
        </p>
        <div className="space-y-3">
          <div className="flex items-center justify-between p-3 rounded-lg bg-secondary/50 border border-border">
            <div>
              <p className="text-xs font-mono font-bold text-foreground">Ativar WhatsApp</p>
              <p className="text-[10px] text-muted-foreground">Enviar alertas de câmbio via WhatsApp</p>
            </div>
            <Switch checked={evoEnabled} onCheckedChange={setEvoEnabled} />
          </div>

          {evoEnabled && (
            <div className="space-y-3 p-4 rounded-lg border border-border bg-card">
              <div>
                <label className="text-[10px] font-mono text-muted-foreground block mb-1">URL da Evolution API</label>
                <Input value={evoUrl} onChange={e => setEvoUrl(e.target.value)}
                  className="h-8 text-xs font-mono" placeholder="https://sua-evolution-api.com" />
              </div>
              <div>
                <label className="text-[10px] font-mono text-muted-foreground block mb-1">API Key</label>
                <Input value={evoKey} onChange={e => setEvoKey(e.target.value)}
                  className="h-8 text-xs font-mono" placeholder="Chave da API" type="password" />
              </div>
              <div>
                <label className="text-[10px] font-mono text-muted-foreground block mb-1">Nome da Instância</label>
                <Input value={evoInstance} onChange={e => setEvoInstance(e.target.value)}
                  className="h-8 text-xs font-mono" placeholder="nome-da-instancia" />
              </div>
              <div>
                <label className="text-[10px] font-mono text-muted-foreground block mb-1">
                  Números WhatsApp (separados por vírgula)
                </label>
                <Input value={evoNumbers} onChange={e => setEvoNumbers(e.target.value)}
                  className="h-8 text-xs font-mono" placeholder="5511999999999, 5511888888888" />
                <p className="text-[9px] text-muted-foreground mt-1">
                  Use formato: código do país + DDD + número (ex: 5511999999999)
                </p>
              </div>
              <Button variant="outline" size="sm" className="gap-2 font-mono text-xs" onClick={handleTestSend} disabled={testingSend || !evoUrl || !evoKey || !evoInstance || !evoNumbers}>
                {testingSend ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Zap className="w-3.5 h-3.5" />}
                Enviar Teste
              </Button>
            </div>
          )}
        </div>
      </div>

      <Button onClick={handleSave} disabled={saving} className="gap-2 font-mono">
        {saving ? <Loader2 className="w-4 h-4 animate-spin" /> : <Save className="w-4 h-4" />}
        Salvar Configurações
      </Button>
    </div>
  );
};


export default AdminPage;
