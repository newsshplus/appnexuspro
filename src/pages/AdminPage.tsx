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
  const [aiModel, setAiModel] = useState("groq/openai/gpt-oss-120b");
  const [aiImageModel, setAiImageModel] = useState("google/gemini-2.0-flash-exp");
  const [scoreAiModel, setScoreAiModel] = useState("groq/meta-llama/llama-4-maverick-17b-128e-instruct");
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
    { id: "grok", name: "Grok (xAI)", keyField: "grok_api_key", icon: "🤖", desc: "Modelos da xAI — raciocínio avançado", url: "https://console.x.ai/" },
    { id: "openai", name: "OpenAI (direto)", keyField: "openai_api_key", icon: "🧠", desc: "Acesso direto à API da OpenAI", url: "https://platform.openai.com/api-keys" },
    { id: "gemini", name: "Google Gemini (direto)", keyField: "gemini_api_key", icon: "💎", desc: "Acesso direto à API Google AI Studio", url: "https://aistudio.google.com/apikey" },
  ];

  type AiModelDef = { value: string; label: string; desc: string; provider: string; providerId: string; free: boolean; cost: string; useCases: string; supportsVision: boolean; recommendedForScore: boolean };
  type AiFeatureDef = { key: string; label: string; desc: string; icon: string; value: string; setter: (v: string) => void; requiresVision?: boolean; hint?: string };

  const AI_MODELS: AiModelDef[] = [
    { value: "groq/openai/gpt-oss-120b", label: "GPT-OSS 120B (Groq) ⚡", provider: "Groq", providerId: "groq", free: true, cost: "Gratuito (texto)", desc: "Excelente para texto e lógica", useCases: "Análises textuais e raciocínio", supportsVision: false, recommendedForScore: false },
    { value: "google/gemini-2.0-flash-exp", label: "Gemini 2.0 Flash ⭐", provider: "Google via Lovable", providerId: "lovable", free: true, cost: "Gratuito", desc: "Padrão recomendado — ultra-rápido e com visão", useCases: "Score com PDFs/imagens, análises gerais", supportsVision: true, recommendedForScore: true },
    { value: "google/gemini-2.0-pro-exp-02-05", label: "Gemini 2.0 Pro", provider: "Google via Lovable", providerId: "lovable", free: true, cost: "Gratuito", desc: "Mais forte para casos complexos com documentos", useCases: "Análises profundas e score detalhado", supportsVision: true, recommendedForScore: true },
    { value: "google/gemini-1.5-flash", label: "Gemini 1.5 Flash", provider: "Google via Lovable", providerId: "lovable", free: true, cost: "Gratuito", desc: "Ótimo equilíbrio entre velocidade e precisão", useCases: "Score com anexos, análise de vendas", supportsVision: true, recommendedForScore: true },
    { value: "google/gemini-1.5-pro", label: "Gemini 1.5 Pro", provider: "Google via Lovable", providerId: "lovable", free: true, cost: "Gratuito", desc: "Raciocínio avançado com suporte multimodal", useCases: "Investigação documental e casos difíceis", supportsVision: true, recommendedForScore: true },
    { value: "openai/gpt-4o-mini", label: "GPT-4o Mini", provider: "OpenAI via Lovable", providerId: "lovable", free: true, cost: "Gratuito", desc: "Resposta rápida com suporte multimodal", useCases: "Triagem e análises rápidas", supportsVision: true, recommendedForScore: true },
    { value: "openai/gpt-4o", label: "GPT-4o", provider: "OpenAI via Lovable", providerId: "lovable", free: true, cost: "Gratuito", desc: "Modelo avançado multimodal", useCases: "Raciocínio complexo e estratégia", supportsVision: true, recommendedForScore: true },
    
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
    { value: "google/gemini-2.0-flash-exp", label: "Gemini 2.0 Flash Image ⚡", provider: "Lovable Cloud", free: true, cost: "Gratuito", desc: "Rápido com qualidade pro — ideal para conteúdo" },
    { value: "google/gemini-1.5-pro", label: "Gemini 1.5 Pro Image", provider: "Lovable Cloud", free: true, cost: "Gratuito", desc: "Qualidade máxima — mais lento" },
    { value: "google/gemini-1.5-flash", label: "Gemini 1.5 Flash Image", provider: "Lovable Cloud", free: true, cost: "Gratuito", desc: "Geração básica de imagens" },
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
        const role = userRoles.find(r => r.role === "admin") ? "admin"
          : userRoles.find(r => (r.role as string) === "financeiro") ? "financeiro" : "user";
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
      const { data } = await (supabase as any).from("system_settings").select("key, value").in("key", ["sheets_url", "sheets_gid", "ai_model", "ai_image_model", "score_ai_model", "content_ai_model", "monitor_ai_model", "groq_api_key", "grok_api_key", "openai_api_key", "gemini_api_key", "pexels_api_key", "unsplash_api_key", "pixabay_api_key", "stability_api_key", "scraper_api_key", "google_feed_url", "magento_url", "magento_consumer_key", "magento_consumer_secret", "magento_access_token", "magento_username", "magento_password"]);
      if (data) {
        const keys: Record<string, string> = { groq_api_key: "", grok_api_key: "", openai_api_key: "", gemini_api_key: "", pexels_api_key: "", unsplash_api_key: "", pixabay_api_key: "", stability_api_key: "", scraper_api_key: "" };
        data.forEach((s: any) => {
          if (s.key === "sheets_url") setSheetsUrl(s.value || "");
          if (s.key === "sheets_gid") setSheetsGid(s.value || "0");
          if (s.key === "ai_model") setAiModel(s.value || "groq/openai/gpt-oss-120b");
          if (s.key === "ai_image_model") setAiImageModel(s.value || "google/gemini-2.0-flash-exp");
          if (s.key === "score_ai_model") setScoreAiModel(s.value || "groq/meta-llama/llama-4-maverick-17b-128e-instruct");
          if (s.key === "content_ai_model") setContentAiModel(s.value || "");
          if (s.key === "monitor_ai_model") setMonitorAiModel(s.value || "groq/openai/gpt-oss-120b");
          if (["groq_api_key", "grok_api_key", "openai_api_key", "gemini_api_key", "pexels_api_key", "unsplash_api_key", "pixabay_api_key", "stability_api_key", "scraper_api_key"].includes(s.key)) keys[s.key] = s.value || "";
          if (s.key === "google_feed_url") setGoogleFeedUrl(s.value || "");
          if (s.key === "magento_url") setMagentoUrl(s.value || "");
          if (s.key === "magento_consumer_key") setMagentoConsumerKey(s.value || "");
          if (s.key === "magento_consumer_secret") setMagentoConsumerSecret(s.value || "");
          if (s.key === "magento_access_token") setMagentoAccessToken(s.value || "");
          if (s.key === "magento_username") setMagentoUsername(s.value || "");
          if (s.key === "magento_password") setMagentoPassword(s.value || "");
        });
        setAiKeys(keys);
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

      // If seller assignment provided, create entries for each category
      if (newSellerName && result.user_id) {
        // Delete existing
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

      // Create AI tokens record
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
                Se a IA (Groq/Gemini) ficar sem créditos, o sistema alertará o usuário para entrar em contato com você.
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
                <select value={newRole} onChange={e => setNewRole(e.target.value as "user" | "admin" | "financeiro")}
                  className="w-full h-10 px-3 bg-secondary/50 border border-border rounded-lg text-sm font-mono text-foreground">
                  <option value="user">Vendedor</option>
                  <option value="financeiro">Financeiro</option>
                  <option value="admin">Administrador</option>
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
              <label className="text-[10px] font-mono uppercase text-muted-foreground block mb-3">Permissões de Menu</label>
              <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-3">
                {allMenuItems.map(m => (
                  <label key={m.key} className="flex items-center gap-2 text-xs text-foreground cursor-pointer hover:text-primary transition-colors">
                    <Switch checked={newPerms[m.key] ?? true} onCheckedChange={v => setNewPerms(p => ({ ...p, [m.key]: v }))} />
                    {m.label}
                  </label>
                ))}
              </div>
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
                                  <Shield className="w-3 h-3" /> Admin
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

                    <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-2">
                      {allMenuItems.map(m => (
                        <label key={m.key} className="flex items-center gap-2 text-[11px] text-foreground/80 cursor-pointer">
                          <Switch
                            checked={u.role === "admin" ? true : (u.permissions[m.key] ?? true)}
                            disabled={u.role === "admin"}
                            onCheckedChange={() => togglePermission(u.id, m.key, u.permissions[m.key] ?? true)}
                          />
                          {m.label}
                        </label>
                      ))}
                    </div>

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

            <TabsContent value="notifications">
              <AdminNotifications />
            </TabsContent>

            <TabsContent value="logs">
              <ActivityLogPanel adminView />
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

            <TabsContent value="ia">
              {/* Sub-tabs: LLM Texto, LLM Imagem, Funções */}
              <div className="flex gap-2 mb-4 border-b border-border pb-2">
                {([
                  { key: "texto" as const, label: "LLM Texto", icon: <Brain className="w-3.5 h-3.5" /> },
                  { key: "imagem" as const, label: "LLM Imagem", icon: <Image className="w-3.5 h-3.5" /> },
                  { key: "funcoes" as const, label: "IA por Função", icon: <Layers className="w-3.5 h-3.5" /> },
                  { key: "apis" as const, label: "APIs Externas", icon: <Globe className="w-3.5 h-3.5" /> },
                ]).map(t => (
                  <button key={t.key} onClick={() => setIaSubTab(t.key)}
                    className={`flex items-center gap-1.5 px-3 py-2 rounded-t-lg text-xs font-mono transition-colors ${
                      iaSubTab === t.key ? "bg-primary/10 text-primary border-b-2 border-primary font-bold" : "text-muted-foreground hover:text-foreground"
                    }`}>
                    {t.icon} {t.label}
                  </button>
                ))}
              </div>

              {iaSubTab === "texto" && (
                <>
              {/* ── Status Ativo ── */}
              <AnimatedCard delay={0.02} className="rounded-xl border border-border bg-card p-6 mb-4">
                <h3 className="text-sm font-mono font-bold text-foreground flex items-center gap-2 mb-4">
                  <Brain className="w-4 h-4 text-primary" /> Modelo Ativo
                </h3>
                <div className="p-4 rounded-lg border border-primary/30 bg-primary/5">
                  <div className="flex items-center gap-3 mb-2">
                    <span className="text-lg">{activeProvider?.icon || "🤖"}</span>
                    <div>
                      <p className="text-sm font-mono font-bold text-foreground">{activeModel?.label || aiModel}</p>
                      <p className="text-[10px] text-muted-foreground">{activeProvider?.name || "Desconhecido"} · {activeModel?.cost || ""}</p>
                    </div>
                    <span className="ml-auto text-[10px] font-mono px-2 py-0.5 rounded-full bg-accent/20 text-accent">
                      {activeModel?.free ? "Gratuito" : "Pago"}
                    </span>
                  </div>
                  <p className="text-[10px] text-muted-foreground">{activeModel?.desc}</p>
                </div>
              </AnimatedCard>

              {/* ── Chaves de API ── */}
              <AnimatedCard delay={0.04} className="rounded-xl border border-border bg-card p-6 mb-4">
                <h3 className="text-sm font-mono font-bold text-foreground flex items-center gap-2 mb-2">
                  <KeyRound className="w-4 h-4 text-accent" /> Chaves de API dos Provedores
                </h3>
                <p className="text-[10px] text-muted-foreground mb-4">
                  Modelos Lovable Cloud são gratuitos e não requerem chave. Para outros provedores, insira sua API key abaixo.
                </p>
                <div className="space-y-3">
                  {AI_PROVIDERS.map(p => (
                    <div key={p.id} className={`p-3 rounded-lg border ${p.keyField ? (aiKeys[p.keyField] ? "border-accent/30 bg-accent/5" : "border-border bg-secondary/20") : "border-accent/30 bg-accent/5"}`}>
                      <div className="flex items-center gap-2 mb-1">
                        <span>{p.icon}</span>
                        <span className="text-xs font-mono font-bold text-foreground">{p.name}</span>
                        {(!p.keyField || aiKeys[p.keyField!]) && (
                          <span className="text-[10px] font-mono px-1.5 py-0.5 rounded bg-accent/20 text-accent">✅ Conectado</span>
                        )}
                        {p.keyField && !aiKeys[p.keyField] && (
                          <span className="text-[10px] font-mono px-1.5 py-0.5 rounded bg-muted text-muted-foreground">Não configurado</span>
                        )}
                      </div>
                      <p className="text-[10px] text-muted-foreground mb-2">{p.desc}</p>
                      {p.keyField && (
                        <div className="flex gap-2">
                          <Input
                            type="password"
                            value={aiKeys[p.keyField] || ""}
                            onChange={e => setAiKeys(prev => ({ ...prev, [p.keyField!]: e.target.value }))}
                            placeholder={`Cole sua API key de ${p.name}`}
                            className="h-8 bg-background font-mono text-[10px] flex-1"
                          />
                          {p.url && (
                            <a href={p.url} target="_blank" rel="noopener" className="text-[10px] text-primary underline self-center whitespace-nowrap">
                              Obter chave
                            </a>
                          )}
                        </div>
                      )}
                    </div>
                  ))}
                </div>
                <Button onClick={handleSaveSettings} disabled={savingSettings} size="sm" className="gap-2 mt-4 font-mono text-xs">
                  {savingSettings ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Save className="w-3.5 h-3.5" />}
                  Salvar Chaves
                </Button>
              </AnimatedCard>

              {/* ── Selecionar Modelo ── */}
              <AnimatedCard delay={0.06} className="rounded-xl border border-border bg-card p-6">
                <h3 className="text-sm font-mono font-bold text-foreground flex items-center gap-2 mb-4">
                  <HardDrive className="w-4 h-4 text-primary" /> Selecionar Modelo Padrão
                </h3>
                <div className="max-w-lg mb-4 space-y-3">
                  {(() => {
                    const availableModels = AI_MODELS.filter(m => isProviderConfigured(m.providerId));
                    const freeModels = availableModels.filter(m => m.free);
                    const paidModels = availableModels.filter(m => !m.free);
                    return (
                      <Select value={aiModel} onValueChange={v => setAiModel(v)}>
                        <SelectTrigger className="bg-secondary border-border font-mono text-sm">
                          <SelectValue placeholder="Selecione o modelo" />
                        </SelectTrigger>
                        <SelectContent>
                          {freeModels.length > 0 && (
                            <div className="px-2 py-1 text-[10px] font-mono text-accent font-bold uppercase">🟢 Gratuitos / Prioridade</div>
                          )}
                          {freeModels.map(m => (
                            <SelectItem key={m.value} value={m.value} className="font-mono">
                              <span className="text-sm">{m.label} {m.supportsVision ? "🖼️" : "📝"}</span>
                              <span className="text-[10px] text-muted-foreground ml-2">({m.provider})</span>
                            </SelectItem>
                          ))}
                          {paidModels.length > 0 && (
                            <div className="px-2 py-1 mt-2 text-[10px] font-mono text-destructive font-bold uppercase">💰 Pagos / Seleção manual</div>
                          )}
                          {paidModels.map(m => (
                            <SelectItem key={m.value} value={m.value} className="font-mono">
                              <span className="text-sm">{m.label} {m.supportsVision ? "🖼️" : "📝"}</span>
                              <span className="text-[10px] text-muted-foreground ml-2">({m.cost})</span>
                            </SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                    );
                  })()}
                  <div>
                    <label className="text-[10px] font-mono text-muted-foreground uppercase mb-1 block">Ou digite o modelo manualmente</label>
                    <Input value={aiModel} onChange={e => setAiModel(e.target.value)} placeholder="provider/model-name" className="font-mono text-sm bg-secondary border-border" />
                    <p className="text-[10px] text-muted-foreground mt-2">Padrão atual recomendado: Groq Llama 3.3 (Texto) ou Llama 3.2 Vision (Documentos). Modelos com 🖼️ conseguem analisar imagens e páginas de PDF renderizadas.</p>
                  </div>
                  <Button onClick={handleSaveSettings} disabled={savingSettings} className="gap-2">
                    {savingSettings ? <Loader2 className="w-4 h-4 animate-spin" /> : <Save className="w-4 h-4" />}
                    Salvar Modelo
                  </Button>
                </div>

                {/* Catálogo visual */}
                <div className="border-t border-border pt-4">
                  <p className="text-[10px] font-mono uppercase text-muted-foreground font-bold mb-3">Catálogo de modelos disponíveis</p>
                  <div className="space-y-2 max-h-[400px] overflow-y-auto pr-1">
                    {AI_MODELS
                      .filter(m => isProviderConfigured(m.providerId))
                      .filter(m => m.providerId === "groq" || m.providerId === "lovable") // Focar em Groq e Lovable
                      .map(m => {
                        const isActive = m.value === aiModel;
                        return (
                          <div key={m.value} className={`p-3 rounded-lg border transition-all cursor-pointer ${isActive ? "border-primary bg-primary/10 ring-1 ring-primary/30" : "border-border bg-secondary/20 hover:bg-secondary/40"}`}
                            onClick={() => setAiModel(m.value)}>
                            <div className="flex items-center justify-between mb-1 gap-2">
                              <span className="text-xs font-mono font-bold text-foreground">{isActive ? "▶ " : ""}{m.label}</span>
                              <div className="flex items-center gap-1">
                                <span className={`text-[10px] font-mono px-2 py-0.5 rounded-full ${m.free ? "bg-accent/20 text-accent" : "bg-destructive/20 text-destructive"}`}>{m.cost}</span>
                                <span className={`text-[10px] font-mono px-2 py-0.5 rounded-full ${m.supportsVision ? "bg-primary/15 text-primary" : "bg-muted text-muted-foreground"}`}>{m.supportsVision ? "🖼️ Imagem/PDF" : "📝 Só texto"}</span>
                              </div>
                            </div>
                            <p className="text-[10px] text-muted-foreground">{m.desc} · {m.useCases}</p>
                          </div>
                        );
                      })}
                  </div>
                </div>
              </AnimatedCard>
                </>
              )}

              {iaSubTab === "imagem" && (
                <AnimatedCard delay={0.02} className="rounded-xl border border-border bg-card p-6">
                  <h3 className="text-sm font-mono font-bold text-foreground flex items-center gap-2 mb-2">
                    <Image className="w-4 h-4 text-primary" /> Modelo de Geração de Imagem
                  </h3>
                  <p className="text-[10px] text-muted-foreground mb-4">
                    Selecione o modelo de IA utilizado para gerar imagens nos posts e conteúdos. Todos os modelos são gratuitos via Lovable Cloud.
                  </p>

                  <div className="max-w-lg space-y-3 mb-6">
                    <Select value={aiImageModel} onValueChange={setAiImageModel}>
                      <SelectTrigger className="bg-secondary border-border font-mono text-sm">
                        <SelectValue placeholder="Selecione o modelo de imagem" />
                      </SelectTrigger>
                      <SelectContent>
                        {AI_IMAGE_MODELS.map(m => (
                          <SelectItem key={m.value} value={m.value} className="font-mono">
                            <span className="text-sm">{m.label}</span>
                            <span className="text-[10px] text-muted-foreground ml-2">({m.cost})</span>
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                    <Button onClick={handleSaveSettings} disabled={savingSettings} className="gap-2">
                      {savingSettings ? <Loader2 className="w-4 h-4 animate-spin" /> : <Save className="w-4 h-4" />}
                      Salvar Modelo de Imagem
                    </Button>
                  </div>

                  <div className="space-y-2">
                    {AI_IMAGE_MODELS.map(m => {
                      const isActive = m.value === aiImageModel;
                      return (
                        <div key={m.value} className={`p-4 rounded-lg border transition-all cursor-pointer ${isActive ? "border-primary bg-primary/10 ring-1 ring-primary/30" : "border-border bg-secondary/20 hover:bg-secondary/40"}`}
                          onClick={() => setAiImageModel(m.value)}>
                          <div className="flex items-center justify-between mb-1">
                            <span className="text-xs font-mono font-bold text-foreground">{isActive ? "▶ " : ""}🖼️ {m.label}</span>
                            <span className="text-[10px] font-mono px-2 py-0.5 rounded-full bg-accent/20 text-accent">{m.cost}</span>
                          </div>
                          <p className="text-[10px] text-muted-foreground">{m.desc}</p>
                        </div>
                      );
                    })}
                  </div>
                </AnimatedCard>
              )}

              {iaSubTab === "funcoes" && (
                <AnimatedCard delay={0.02} className="rounded-xl border border-border bg-card p-6">
                  <h3 className="text-sm font-mono font-bold text-foreground flex items-center gap-2 mb-2">
                    <Layers className="w-4 h-4 text-primary" /> IA por Função
                  </h3>
                  <p className="text-[10px] text-muted-foreground mb-4">
                    Atribua um modelo específico por funcionalidade. Na análise de score, o sistema prioriza modelos gratuitos com visão para PDFs e imagens.
                  </p>

                  <div className="space-y-4 max-w-lg">
                    {AI_FEATURES.map(feat => {
                      const availableModels = AI_MODELS
                        .filter(m => isProviderConfigured(m.providerId))
                        .filter(m => !feat.requiresVision || m.supportsVision || m.recommendedForScore);
                      return (
                        <div key={feat.key} className="p-4 rounded-lg border border-border bg-secondary/20">
                          <div className="flex items-center gap-2 mb-2">
                            <span className="text-lg">{feat.icon}</span>
                            <div>
                              <p className="text-xs font-mono font-bold text-foreground">{feat.label}</p>
                              <p className="text-[10px] text-muted-foreground">{feat.desc}</p>
                            </div>
                          </div>
                          {feat.hint && <p className="text-[10px] text-muted-foreground mb-2">{feat.hint}</p>}
                          <Select value={feat.value || "__default__"} onValueChange={v => feat.setter(v === "__default__" ? "" : v)}>
                            <SelectTrigger className="bg-background border-border font-mono text-xs">
                              <SelectValue placeholder="Modelo padrão" />
                            </SelectTrigger>
                            <SelectContent>
                              <SelectItem value="__default__" className="font-mono text-xs">
                                🔄 Usar modelo padrão ({activeModel?.label || aiModel})
                              </SelectItem>
                              {availableModels.map(m => (
                                <SelectItem key={m.value} value={m.value} className="font-mono text-xs">
                                  {m.label} {m.supportsVision ? "🖼️" : "📝"} ({m.provider})
                                </SelectItem>
                              ))}
                            </SelectContent>
                          </Select>
                          {feat.value && (
                            <p className="text-[10px] text-accent mt-1 font-mono">
                              ✅ Usando: {AI_MODELS.find(m => m.value === feat.value)?.label || feat.value}
                            </p>
                          )}
                        </div>
                      );
                    })}

                    <div className="flex flex-wrap gap-2 mt-2">
                      <Button onClick={handleSaveSettings} disabled={savingSettings} className="gap-2">
                        {savingSettings ? <Loader2 className="w-4 h-4 animate-spin" /> : <Save className="w-4 h-4" />}
                        Salvar Configurações de IA
                      </Button>
                      <Button 
                        variant="outline" 
                        size="sm" 
                        onClick={async () => {
                          try {
                            const { data, error } = await supabase.functions.invoke('sync-ai-models');
                            if (error) {
                              let errorMsg = error.message;
                              try {
                                const parsed = typeof error.message === 'string' ? JSON.parse(error.message) : error.message;
                                if (parsed.error) errorMsg = parsed.error;
                              } catch (e) {}
                              
                              toast({
                                variant: "destructive",
                                title: "Erro ao sincronizar modelos",
                                description: errorMsg
                              });
                            } else {
                              toast({
                                title: "Sucesso!",
                                description: "Modelos sincronizados com sucesso!"
                              });
                              window.location.reload();
                            }
                          } catch (err: any) {
                            console.error("Sync error:", err);
                            toast({
                              variant: "destructive",
                              title: "Erro de Conexão",
                              description: "Não foi possível enviar a requisição para a função."
                            });
                          }
                        }} 


                        className="gap-2 font-mono text-xs border-primary/30 text-primary hover:bg-primary/5"
                      >
                        <RefreshCw className="w-3.5 h-3.5" />
                        Sincronizar Modelos (Groq)
                      </Button>
                    </div>

                  </div>
                </AnimatedCard>
              )}

              {iaSubTab === "apis" && (
                <>
                <AnimatedCard delay={0.02} className="rounded-xl border border-border bg-card p-6 mb-4">
                  <h3 className="text-sm font-mono font-bold text-foreground flex items-center gap-2 mb-2">
                    <Globe className="w-4 h-4 text-primary" /> APIs Gratuitas de Imagem & Vídeo
                  </h3>
                  <p className="text-[10px] text-muted-foreground mb-4">
                    Configure APIs gratuitas para expandir as capacidades de criação. Insira sua chave para ativar cada serviço.
                  </p>

                  <div className="space-y-3">
                    {[
                      { key: "pexels_api_key", name: "Pexels", icon: "📸", desc: "Banco de imagens e vídeos gratuitos em alta resolução. 200 req/hora.", url: "https://www.pexels.com/api/new/", features: ["Imagens HD", "Vídeos gratuitos", "Busca inteligente"] },
                      { key: "unsplash_api_key", name: "Unsplash", icon: "🖼️", desc: "Maior acervo de fotos profissionais gratuitas do mundo. 50 req/hora.", url: "https://unsplash.com/developers", features: ["Fotos profissionais", "Alta resolução", "Busca por tema"] },
                      { key: "pixabay_api_key", name: "Pixabay", icon: "🎬", desc: "Imagens, vídeos, ilustrações e vetores gratuitos. 100 req/min.", url: "https://pixabay.com/api/docs/", features: ["Imagens", "Vídeos", "Vetores", "Ilustrações"] },
                      { key: "stability_api_key", name: "Stability AI", icon: "🎨", desc: "Geração de imagens com IA (Stable Diffusion). Free tier: 25 créditos/dia.", url: "https://platform.stability.ai/account/keys", features: ["Geração IA", "Edição de imagem", "Upscale"] },
                      { key: "scraper_api_key", name: "ScraperAPI", icon: "🕷️", desc: "Web scraping via proxy (usado no Reclame Aqui). Free tier: 1.000 req/mês.", url: "https://www.scraperapi.com/signup", features: ["Bypass Cloudflare", "Proxy BR", "Renderiza JS"] },
                    ].map(api => (
                      <div key={api.key} className={`p-4 rounded-lg border transition-all ${aiKeys[api.key] ? "border-accent/30 bg-accent/5" : "border-border bg-secondary/20"}`}>
                        <div className="flex items-center gap-2 mb-1">
                          <span className="text-lg">{api.icon}</span>
                          <span className="text-xs font-mono font-bold text-foreground">{api.name}</span>
                          {aiKeys[api.key] ? (
                            <span className="text-[10px] font-mono px-1.5 py-0.5 rounded bg-accent/20 text-accent">✅ Configurado</span>
                          ) : (
                            <span className="text-[10px] font-mono px-1.5 py-0.5 rounded bg-muted text-muted-foreground">Não configurado</span>
                          )}
                        </div>
                        <p className="text-[10px] text-muted-foreground mb-2">{api.desc}</p>
                        <div className="flex flex-wrap gap-1 mb-2">
                          {api.features.map((f, i) => (
                            <span key={i} className="text-[9px] font-mono px-1.5 py-0.5 rounded bg-secondary border border-border text-muted-foreground">{f}</span>
                          ))}
                        </div>
                        <div className="flex gap-2">
                          <Input
                            type="password"
                            value={aiKeys[api.key] || ""}
                            onChange={e => setAiKeys(prev => ({ ...prev, [api.key]: e.target.value }))}
                            placeholder={`Cole sua API key do ${api.name}`}
                            className="h-8 bg-background font-mono text-[10px] flex-1"
                          />
                          <a href={api.url} target="_blank" rel="noopener" className="text-[10px] text-primary underline self-center whitespace-nowrap">
                            Obter chave
                          </a>
                        </div>
                      </div>
                    ))}
                  </div>

                  <Button onClick={handleSaveSettings} disabled={savingSettings} size="sm" className="gap-2 mt-4 font-mono text-xs">
                    {savingSettings ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Save className="w-3.5 h-3.5" />}
                    Salvar Chaves
                  </Button>
                </AnimatedCard>

                <AnimatedCard delay={0.04} className="rounded-xl border border-border bg-card p-6">
                  <h3 className="text-sm font-mono font-bold text-foreground flex items-center gap-2 mb-2">
                    🆓 Pollinations.ai — Sem chave necessária
                  </h3>
                  <p className="text-[10px] text-muted-foreground mb-3">
                    API 100% gratuita, sem limites e sem necessidade de cadastro. Já integrada ao sistema automaticamente.
                  </p>
                  <div className="p-3 rounded-lg border border-accent/30 bg-accent/5">
                    <div className="flex items-center gap-2 mb-1">
                      <span className="text-lg">🌻</span>
                      <span className="text-xs font-mono font-bold text-foreground">Pollinations.ai</span>
                      <span className="text-[10px] font-mono px-1.5 py-0.5 rounded bg-accent/20 text-accent">✅ Ativo</span>
                    </div>
                    <p className="text-[10px] text-muted-foreground">Geração ilimitada de imagens com IA via URL direta. Sem autenticação necessária.</p>
                    <div className="flex flex-wrap gap-1 mt-2">
                      {["Geração ilimitada", "Sem cadastro", "API REST simples", "Modelos diversos"].map((f, i) => (
                        <span key={i} className="text-[9px] font-mono px-1.5 py-0.5 rounded bg-secondary border border-border text-muted-foreground">{f}</span>
                      ))}
                    </div>
                  </div>
                </AnimatedCard>
                </>
              )}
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
            <TabsContent value="colunas">
              <ColumnMappingPanel />
            </TabsContent>

            <TabsContent value="links">
              <CustomLinksAdmin />
            </TabsContent>
          </Tabs>
        </AnimatedPage>
      </main>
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
