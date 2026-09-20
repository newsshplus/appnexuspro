import { AnimatedPage, AnimatedCard } from "@/components/AnimatedComponents";
import { DashboardHeader } from "@/components/DashboardHeader";
import { 
  Settings, 
  Database, 
  Bell, 
  Shield, 
  Palette, 
  Globe, 
  Save, 
  KeyRound, 
  Loader2, 
  BrainCircuit, 
  Sparkles,
  ShoppingCart,
  Users,
  RefreshCw
} from "lucide-react";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/hooks/useAuth";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";

const ConfiguracoesPage = () => {
  const { user } = useAuth();
  const [activeTab, setActiveTab] = useState("geral");
  const [newPassword, setNewPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [changingPassword, setChangingPassword] = useState(false);
  const [settings, setSettings] = useState({
    companyName: "NEXUS-CORE Enterprise",
    timezone: "America/Sao_Paulo",
    currency: "BRL",
    language: "pt-BR",
    autoAudit: true,
    emailNotifications: true,
    slackNotifications: false,
    auditFrequency: "daily",
    riskThreshold: "medium",
    autoExport: false,
    darkMode: true,
    compactView: false,
    showAnimations: true,
    creativeMasterPrompt: "",
    creativeDefaultLanguage: "Português do Brasil",
    contentAiModel: "google/gemini-3-flash-preview",
    enableAiInsights: false,
    enableWhatsappIntegration: false,
    enableAuditTools: false,
    promptSocialConsultant: "",
    promptIdeaToContent: "",
    promptDetailedGeneration: "",
    promptCreativeStudio: "",
    promptViralHooks: "",
    promptSellerAnalysis: "",
    promptCreditAnalysis: "",
    promptFiscalSim: "",
    promptNcmAnalysis: "",
    aiModel: "groq/openai/gpt-oss-120b",
  });

  const [magentoUrl, setMagentoUrl] = useState("");
  const [magentoConsumerKey, setMagentoConsumerKey] = useState("");
  const [magentoConsumerSecret, setMagentoConsumerSecret] = useState("");
  const [magentoAccessToken, setMagentoAccessToken] = useState("");
  const [testingMagento, setTestingMagento] = useState(false);
  const [magentoTestResult, setMagentoTestResult] = useState<{ ok: boolean; message: string } | null>(null);

  const [isLoading, setIsLoading] = useState(true);

  useEffect(() => {
    const load = async () => {
      const { data } = await supabase.from("system_settings").select("key, value");
      if (data) {
        const s = { ...settings };
        data.forEach(item => {
          if (item.key === "creative_master_prompt") s.creativeMasterPrompt = item.value;
          if (item.key === "creative_default_language") s.creativeDefaultLanguage = item.value;
          if (item.key === "content_ai_model") s.contentAiModel = item.value;
          if (item.key === "ai_model") s.aiModel = item.value;
          if (item.key === "prompt_social_consultant") s.promptSocialConsultant = item.value;
          if (item.key === "prompt_idea_to_content") s.promptIdeaToContent = item.value;
          if (item.key === "prompt_detailed_generation") s.promptDetailedGeneration = item.value;
          if (item.key === "prompt_creative_studio") s.promptCreativeStudio = item.value;
          if (item.key === "prompt_viral_hooks") s.promptViralHooks = item.value;
          if (item.key === "prompt_seller_analysis") s.promptSellerAnalysis = item.value;
          if (item.key === "prompt_credit_analysis") s.promptCreditAnalysis = item.value;
          if (item.key === "prompt_fiscal_sim") s.promptFiscalSim = item.value;
          if (item.key === "prompt_ncm_analysis") s.promptNcmAnalysis = item.value;
          if (item.key === "enable_ai_insights") s.enableAiInsights = item.value === "true";
          if (item.key === "enable_whatsapp_integration") s.enableWhatsappIntegration = item.value === "true";
          if (item.key === "enable_audit_tools") s.enableAuditTools = item.value === "true";
          if (item.key === "magento_url") setMagentoUrl(item.value);
          if (item.key === "magento_consumer_key") setMagentoConsumerKey(item.value);
          if (item.key === "magento_consumer_secret") setMagentoConsumerSecret(item.value);
          if (item.key === "magento_access_token") setMagentoAccessToken(item.value);
        });
        setSettings(s);
      }
      setIsLoading(false);
    };
    load();
  }, []);

  const handleSave = async () => {
    try {
      const settingsToSave = [
        { key: "creative_master_prompt", value: settings.creativeMasterPrompt },
        { key: "creative_default_language", value: settings.creativeDefaultLanguage },
        { key: "content_ai_model", value: settings.contentAiModel },
        { key: "ai_model", value: settings.aiModel },
        { key: "prompt_social_consultant", value: settings.promptSocialConsultant },
        { key: "prompt_idea_to_content", value: settings.promptIdeaToContent },
        { key: "prompt_detailed_generation", value: settings.promptDetailedGeneration },
        { key: "prompt_creative_studio", value: settings.promptCreativeStudio },
        { key: "prompt_viral_hooks", value: settings.promptViralHooks },
        { key: "prompt_seller_analysis", value: settings.promptSellerAnalysis },
        { key: "prompt_credit_analysis", value: settings.promptCreditAnalysis },
        { key: "prompt_fiscal_sim", value: settings.promptFiscalSim },
        { key: "prompt_ncm_analysis", value: settings.promptNcmAnalysis },
        { key: "enable_ai_insights", value: settings.enableAiInsights.toString() },
        { key: "enable_whatsapp_integration", value: settings.enableWhatsappIntegration.toString() },
        { key: "enable_audit_tools", value: settings.enableAuditTools.toString() },
        { key: "magento_url", value: magentoUrl },
        { key: "magento_consumer_key", value: magentoConsumerKey },
        { key: "magento_consumer_secret", value: magentoConsumerSecret },
        { key: "magento_access_token", value: magentoAccessToken },
      ];

      for (const s of settingsToSave) {
        await supabase.from("system_settings").upsert({ 
          key: s.key, 
          value: s.value 
        }, { onConflict: "key" });
      }

      toast.success("Configurações salvas com sucesso");
    } catch (err) {
      toast.error("Erro ao salvar configurações");
    }
  };

  const handleChangePassword = async () => {
    if (!newPassword || newPassword.length < 6) {
      toast.error("A senha deve ter pelo menos 6 caracteres");
      return;
    }
    if (newPassword !== confirmPassword) {
      toast.error("As senhas não coincidem");
      return;
    }
    setChangingPassword(true);
    try {
      const { data: result, error } = await supabase.functions.invoke("update-user", {
        method: "POST",
        body: {
          user_id: user?.id,
          password: newPassword,
          self_password_change: true,
        },
      });
      if (error) throw error;
      if (result.error) throw new Error(result.error);
      toast.success("Senha alterada com sucesso");
      setNewPassword("");
      setConfirmPassword("");
    } catch (err: any) {
      toast.error(err.message || "Erro ao alterar senha");
    } finally {
      setChangingPassword(false);
    }
  };

  const handleTestMagento = async () => {
    setTestingMagento(true);
    setMagentoTestResult(null);
    try {
      const { data, error } = await supabase.functions.invoke("magento-products", {
        body: { pageSize: 1, page: 1, source: "admin-test" },
      });
      if (error) throw error;
      if (data?.success !== false) {
        setMagentoTestResult({ ok: true, message: "Conexão OK — API respondeu com sucesso." });
        toast.success("Integração válida com Magento");
      } else {
        throw new Error(data?.message || "Resposta inesperada da API.");
      }
    } catch (err: any) {
      const msg = err?.message || String(err);
      setMagentoTestResult({ ok: false, message: `Falha: ${msg}` });
      toast.error("Falha na integração: " + msg);
    } finally {
      setTestingMagento(false);
    }
  };

  const tabs = [
    { key: "geral", label: "Geral", icon: <Settings className="w-4 h-4" /> },
    { key: "seguranca", label: "Segurança", icon: <KeyRound className="w-4 h-4" /> },
    { key: "integracoes", label: "Integrações", icon: <Database className="w-4 h-4" /> },
    { key: "magento", label: "Magento 2", icon: <ShoppingCart className="w-4 h-4" /> },
    { key: "feature-flags", label: "Feature Flags", icon: <BrainCircuit className="w-4 h-4" /> },
    { key: "notificacoes", label: "Notificações", icon: <Bell className="w-4 h-4" /> },
    { key: "fiscal", label: "Fiscal", icon: <Shield className="w-4 h-4" /> },
    { key: "aparencia", label: "Aparência", icon: <Palette className="w-4 h-4" /> },
    { key: "ia", label: "IA Hub", icon: <BrainCircuit className="w-4 h-4" /> },
  ];

  const Toggle = ({ checked, onChange }: { checked: boolean; onChange: (v: boolean) => void }) => (
    <button onClick={() => onChange(!checked)}
      className={`relative w-10 h-5 rounded-full transition-colors ${checked ? "bg-primary" : "bg-secondary border border-border"}`}>
      <div className={`absolute top-0.5 w-4 h-4 rounded-full bg-foreground transition-transform ${checked ? "translate-x-5" : "translate-x-0.5"}`} />
    </button>
  );

  return (
    <div className="p-3 sm:p-6 lg:p-8">
      <AnimatedPage>
          <DashboardHeader title="Configurações" subtitle="Configurações do sistema NEXUS-CORE" />

          <div className="flex gap-6">
            <AnimatedCard delay={0.05} hover={false} className="w-56 flex-shrink-0 rounded-lg border border-border bg-card p-3">
              <div className="space-y-1">
                {tabs.map(tab => (
                  <button key={tab.key} onClick={() => setActiveTab(tab.key)}
                    className={`w-full flex items-center gap-2 px-3 py-2.5 rounded-md text-sm transition-colors ${
                      activeTab === tab.key ? "bg-primary/10 text-primary border border-primary/20" : "text-muted-foreground hover:text-foreground hover:bg-secondary"
                    }`}>
                    {tab.icon}
                    <span className="font-mono text-xs">{tab.label}</span>
                  </button>
                ))}
              </div>
            </AnimatedCard>

            <div className="flex-1 space-y-6">
              {activeTab === "magento" && (
                <AnimatedCard delay={0.1} hover={false} className="rounded-lg border border-border bg-card p-6">
                  <h3 className="text-xs font-mono uppercase tracking-widest text-muted-foreground mb-6 flex items-center gap-2">
                    <ShoppingCart className="w-4 h-4 text-primary" /> Conexão Magento 2
                  </h3>
                  <div className="space-y-5 max-w-lg">
                    <div>
                      <label className="text-xs font-mono text-muted-foreground mb-1.5 block">Store URL</label>
                      <Input value={magentoUrl} onChange={e => setMagentoUrl(e.target.value)} placeholder="https://sua-loja.com.br" className="bg-secondary" />
                    </div>
                    <div>
                      <label className="text-xs font-mono text-muted-foreground mb-1.5 block">Access Token</label>
                      <Input value={magentoAccessToken} onChange={e => setMagentoAccessToken(e.target.value)} placeholder="Token de Integração" className="bg-secondary" />
                    </div>
                    <div className="grid grid-cols-2 gap-4">
                      <div>
                        <label className="text-xs font-mono text-muted-foreground mb-1.5 block">Consumer Key</label>
                        <Input value={magentoConsumerKey} onChange={e => setMagentoConsumerKey(e.target.value)} className="bg-secondary" />
                      </div>
                      <div>
                        <label className="text-xs font-mono text-muted-foreground mb-1.5 block">Consumer Secret</label>
                        <Input value={magentoConsumerSecret} onChange={e => setMagentoConsumerSecret(e.target.value)} className="bg-secondary" />
                      </div>
                    </div>
                    <div className="pt-4 border-t border-border">
                      <p className="text-xs font-bold mb-3">Sincronização Ativa</p>
                      <div className="space-y-3">
                        <div className="flex items-center justify-between p-3 rounded-lg bg-secondary/50 border border-border">
                          <span className="text-sm">Estoque</span>
                          <Toggle checked={true} onChange={() => {}} />
                        </div>
                        <div className="flex items-center justify-between p-3 rounded-lg bg-secondary/50 border border-border">
                          <span className="text-sm">Pedidos</span>
                          <Toggle checked={true} onChange={() => {}} />
                        </div>
                        <div className="flex items-center justify-between p-3 rounded-lg bg-secondary/50 border border-border">
                          <span className="text-sm">Carrinhos Abandonados</span>
                          <Toggle checked={true} onChange={() => {}} />
                        </div>
                      </div>
                    </div>
                    <Button onClick={handleTestMagento} disabled={testingMagento} className="w-full gap-2">
                      {testingMagento ? <Loader2 className="w-4 h-4 animate-spin" /> : <RefreshCw className="w-4 h-4" />}
                      Testar Conexão
                    </Button>
                    {magentoTestResult && (
                      <div className={`p-3 rounded text-sm ${magentoTestResult.ok ? 'bg-emerald-500/10 text-emerald-500' : 'bg-red-500/10 text-red-500'}`}>
                        {magentoTestResult.message}
                      </div>
                    )}
                  </div>
                </AnimatedCard>
              )}

              {activeTab === "geral" && (
                <AnimatedCard delay={0.1} hover={false} className="rounded-lg border border-border bg-card p-6">
                  <h3 className="text-xs font-mono uppercase tracking-widest text-muted-foreground mb-6 flex items-center gap-2">
                    <Globe className="w-4 h-4 text-primary" /> Configurações Gerais
                  </h3>
                  <div className="space-y-5 max-w-lg">
                    {[
                      { label: "Nome da Empresa", value: settings.companyName, key: "companyName" },
                      { label: "Fuso Horário", value: settings.timezone, key: "timezone" },
                      { label: "Moeda", value: settings.currency, key: "currency" },
                      { label: "Idioma", value: settings.language, key: "language" },
                    ].map(field => (
                      <div key={field.key}>
                        <label className="text-xs font-mono text-muted-foreground mb-1.5 block">{field.label}</label>
                        <input type="text" value={field.value}
                          onChange={(e) => setSettings({ ...settings, [field.key]: e.target.value })}
                          className="w-full px-3 py-2 bg-secondary border border-border rounded-md text-sm text-foreground focus:outline-none focus:ring-1 focus:ring-primary" />
                      </div>
                    ))}
                  </div>
                </AnimatedCard>
              )}

              {activeTab === "seguranca" && (
                <AnimatedCard delay={0.1} hover={false} className="rounded-lg border border-border bg-card p-6">
                  <h3 className="text-xs font-mono uppercase tracking-widest text-muted-foreground mb-6 flex items-center gap-2">
                    <KeyRound className="w-4 h-4 text-primary" /> Alterar Senha
                  </h3>
                  <div className="space-y-4 max-w-md">
                    <p className="text-xs text-muted-foreground">Logado como: <span className="font-mono text-foreground">{user?.email}</span></p>
                    <div>
                      <label className="text-xs font-mono text-muted-foreground mb-1.5 block">Nova Senha</label>
                      <Input type="password" value={newPassword} onChange={e => setNewPassword(e.target.value)} placeholder="Mínimo 6 caracteres" className="bg-secondary" />
                    </div>
                    <div>
                      <label className="text-xs font-mono text-muted-foreground mb-1.5 block">Confirmar Nova Senha</label>
                      <Input type="password" value={confirmPassword} onChange={e => setConfirmPassword(e.target.value)} placeholder="Repita a senha" className="bg-secondary" />
                    </div>
                    <Button onClick={handleChangePassword} disabled={changingPassword || !newPassword} className="gap-2 font-mono">
                      {changingPassword ? <Loader2 className="w-4 h-4 animate-spin" /> : <KeyRound className="w-4 h-4" />}
                      Alterar Senha
                    </Button>
                  </div>
                </AnimatedCard>
              )}

              {activeTab === "notificacoes" && (
                <AnimatedCard delay={0.1} hover={false} className="rounded-lg border border-border bg-card p-6">
                  <h3 className="text-xs font-mono uppercase tracking-widest text-muted-foreground mb-6 flex items-center gap-2">
                    <Bell className="w-4 h-4 text-primary" /> Notificações
                  </h3>
                  <div className="space-y-5 max-w-lg">
                    {[
                      { label: "Notificações por Email", desc: "Receba alertas de auditoria por email", key: "emailNotifications" as const },
                      { label: "Notificações Slack", desc: "Envie alertas para canal Slack", key: "slackNotifications" as const },
                      { label: "Exportação Automática", desc: "Exporte relatórios automaticamente", key: "autoExport" as const },
                    ].map(item => (
                      <div key={item.key} className="flex items-center justify-between p-3 rounded-lg bg-secondary/50 border border-border">
                        <div>
                          <p className="text-sm text-foreground">{item.label}</p>
                          <p className="text-[10px] text-muted-foreground">{item.desc}</p>
                        </div>
                        <Toggle checked={settings[item.key]} onChange={(v) => setSettings({ ...settings, [item.key]: v })} />
                      </div>
                    ))}
                  </div>
                </AnimatedCard>
              )}

              <div className="flex justify-end">
                <button onClick={handleSave}
                  className="flex items-center gap-2 px-5 py-2.5 rounded-lg bg-primary text-primary-foreground text-sm font-mono font-bold hover:bg-primary/90 transition-colors">
                  <Save className="w-4 h-4" /> Salvar Configurações
                </button>
              </div>
            </div>
          </div>
        </AnimatedPage>
    </div>
  );
};

export default ConfiguracoesPage;
