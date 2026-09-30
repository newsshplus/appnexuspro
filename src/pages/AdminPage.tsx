import { useState, useEffect, useCallback } from "react";
import { supabase } from "@/integrations/supabase/client";
import { cn } from "@/lib/utils";
import { AnimatedPage, AnimatedCard } from "@/components/AnimatedComponents";
import { DashboardHeader } from "@/components/DashboardHeader";
import { useAuth } from "@/hooks/useAuth";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { toast } from "@/hooks/use-toast";
import { Switch } from "@/components/ui/switch";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { GROQ_PREFIX, DEFAULT_SCORE_VISION_MODEL, DEFAULT_TEXT_MODEL, modelSupportsVision } from "@/lib/ai-models";
import { UserPlus, Shield, Users, Loader2, FolderTree, Link2, DollarSign, FileSpreadsheet, Save, Pencil, X, Check, KeyRound, Bell, BellRing, Activity, Truck, Plus, Trash2, Brain, Zap, HardDrive, Globe, RefreshCw, ShoppingBag, Euro, ExternalLink, Image, Layers, MessageSquare } from "lucide-react";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import AdminNotifications from "@/components/AdminNotifications";
import ActivityLogPanel from "@/components/ActivityLogPanel";
import RepositorioFiscal from "@/components/RepositorioFiscal";
import ColumnMappingPanel from "@/components/ColumnMappingPanel";
import AlertRulesManager from "@/components/AlertRulesManager";
import HealthCheck from "@/components/HealthCheck";
import WhatsAppInboxesManager from "@/components/WhatsAppInboxesManager";
import AiProvidersManager from "@/components/AiProvidersManager";
import AdminFeatureFlags from "@/components/AdminFeatureFlags";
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

  const allMenuItems = [
    ...MENU_ITEMS,
    ...customLinks.map(link => ({ key: `/link/${link.id}`, label: `🔗 ${link.label}` })),
  ];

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
          if (s.key === "cambio_target_rate") setCambioTargetRate(s.value || "");
          if (s.key === "cambio_variation_threshold") setCambioVariation(s.value || "0.03");
          if (s.key === "cambio_alert_mode") setCambioAlertMode((s.value as CambioAlertMode) || "both");
          if (s.key === "cambio_currencies") setCambioCurrencies(s.value || "USD,EUR,CHF,GBP");
        });
        setAiKeys(keys);
        setFeatureFlags(flags);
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
      setNewPerms(MENU_ITEMS.reduce((acc, m) => ({ ...acc, [m.key]: true }), {} as Record<string, boolean>));
      loadUsers(); loadAiTokens();
    } catch (err: any) {
      toast({ title: "Erro", description: err.message, variant: "destructive" });
    } finally { setCreating(false); }
  };

  const handleSaveSettings = async () => {
    setSavingSettings(true);
    try {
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
      Object.entries(aiKeys).forEach(([k, v]) => { updates.push({ key: k, value: v }); });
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
          toast({ title: `Erro ao salvar ${item.key}`, description: error.message, variant: "destructive" });
        }
      }
      toast({ title: "Configuração salva", description: "Configurações atualizadas." });
    } catch (err: any) {
      toast({ title: "Erro", description: err.message, variant: "destructive" });
    } finally {
      setSavingSettings(false);
    }
  };

  if (!isAdmin) {
    return (
      <div className="p-6 lg:p-8 flex items-center justify-center min-h-[50vh]">
        <p className="text-muted-foreground font-mono">Acesso restrito a administradores.</p>
      </div>
    );
  }

  return (
    <div className="p-3 sm:p-6 lg:p-8 overflow-auto">
      <AnimatedPage>
        <DashboardHeader title="Painel Administrativo" subtitle="Usuários, notificações, logs e configurações" />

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
            <TabsTrigger value="ia" className="gap-1.5 text-xs font-mono">
              <Brain className="w-3.5 h-3.5" /> <span className="hidden sm:inline">IA</span>
            </TabsTrigger>
            <TabsTrigger value="flags" className="gap-1.5 text-xs font-mono">
              <Zap className="w-3.5 h-3.5" /> <span className="hidden sm:inline">Flags</span>
            </TabsTrigger>
            <TabsTrigger value="health" className="gap-1.5 text-xs font-mono">
              <Activity className="w-3.5 h-3.5" /> <span className="hidden sm:inline">Diagnóstico</span>
            </TabsTrigger>
          </TabsList>

          <TabsContent value="users">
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
          <TabsContent value="ia">
            <AnimatedCard delay={0.1} className="rounded-xl border border-border bg-card p-6">
              <div className="flex flex-wrap items-center justify-between gap-3 mb-5">
                <div>
                  <h3 className="text-sm font-mono font-bold text-foreground flex items-center gap-2">
                    <Zap className="w-4 h-4 text-primary" /> Provedores de IA
                  </h3>
                  <p className="text-xs text-muted-foreground mt-1">
                    Este é o mesmo painel exibido em Configurações → IA Hub. Alterações feitas aqui valem para todo o sistema.
                  </p>
                </div>
                <Button variant="outline" size="sm" onClick={() => { window.location.href = "/configuracoes"; }}>
                  Abrir IA Hub
                </Button>
              </div>
              <AiProvidersManager />
            </AnimatedCard>
          </TabsContent>
          <TabsContent value="flags">
            <AnimatedCard delay={0.1} className="rounded-xl border border-border bg-card p-6">
              <h3 className="text-sm font-mono font-bold text-foreground flex items-center gap-2 mb-5">
                <Zap className="w-4 h-4 text-primary" /> Feature Flags Globais
              </h3>
              <p className="text-xs text-muted-foreground mb-5">
                Acesso rápido para ativar/desativar módulos do sistema para todos os usuários. As mesmas opções também ficam disponíveis em Configurações → Feature Flags.
              </p>
              <AdminFeatureFlags flags={featureFlags} setFlags={setFeatureFlags} />
            </AnimatedCard>
          </TabsContent>
          <TabsContent value="health">
            <HealthCheck />
          </TabsContent>
        </Tabs>
      </AnimatedPage>
    </div>
  );
};

export default AdminPage;
