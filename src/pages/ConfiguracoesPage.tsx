import { useState, useEffect } from "react";
import { useNavigate } from "react-router-dom";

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
  Check, 
  KeyRound, 
  Loader2, 
  BrainCircuit,
  Sparkles,
  ShoppingCart,
  Users,
  RefreshCw,
  Server
} from "lucide-react";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { edgeErrorMessage } from "@/lib/edgeError";
import { useAuth } from "@/hooks/useAuth";
import Ga4Setup from "@/components/Ga4Setup";
import CnpjaSetup from "@/components/CnpjaKey";
import CreditPolicyEditor from "@/components/score/CreditPolicyEditor";
import { Input } from "@/components/ui/input";
import AiProvidersManager from "@/components/AiProvidersManager";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";

// Mantido igual ao padrão da Edge Function analyze-credit-score.
const DEFAULT_CREDIT_PAYMENT_RULES = `Modalidades de pagamento nas vendas (definidas em reunião com a diretoria):

1. Faturamento para pessoa física não está mais disponível na empresa.
2. Faturamento para CNPJ: somente valores acima de R$ 5.000,00, com prazo de pagamento de 30/60 dias e entrada inicial obrigatória.
3. Faturamento para CNPJ com valores entre R$ 5.001,00 e R$ 20.000,00: prazo de pagamento de 30/60/90 dias, também com entrada.
4. Faturamento para CNPJ com valores acima de R$ 10.001,00: prazo avaliado caso a caso, podendo ser 30/60/90/120 dias, com entrada.
5. As condições de pagamento por cartão permanecem inalteradas, seguindo as mesmas regras previamente estabelecidas.
6. Não há desconto na entrada referente ao valor à vista, pois todo o faturamento é realizado a prazo.
7. As condições à vista permanecem inalteradas, seguindo as mesmas políticas anteriormente estabelecidas.`;

const ConfiguracoesPage = ({ embedded = false }: { embedded?: boolean }) => {
  const navigate = useNavigate();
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
    promptCreditPaymentRules: DEFAULT_CREDIT_PAYMENT_RULES,
    creditGrantorName: "HF Multiferramentas",
    creditGrantorCnpj: "15718511000110",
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
          if (item.key === "prompt_credit_payment_rules" && item.value?.trim()) s.promptCreditPaymentRules = item.value;
          if (item.key === "credit_grantor_name" && item.value?.trim()) s.creditGrantorName = item.value;
          if (item.key === "credit_grantor_cnpj" && item.value?.trim()) s.creditGrantorCnpj = item.value;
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
        { key: "prompt_credit_payment_rules", value: settings.promptCreditPaymentRules },
        { key: "credit_grantor_name", value: settings.creditGrantorName },
        { key: "credit_grantor_cnpj", value: settings.creditGrantorCnpj },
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
      if (error) throw new Error(await edgeErrorMessage(error));
      if (data?.error) throw new Error(await edgeErrorMessage({ message: data.error }));
      if (data?.skipped) throw new Error(data?.message || "Credenciais Magento incompletas. Verifique URL e Access Token.");
      if (data?.success !== false && (data?.products !== undefined || data?.summary !== undefined)) {
        setMagentoTestResult({ ok: true, message: "Conexão OK — API Magento respondeu com sucesso." });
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
    { key: "ga4", label: "Google Analytics 4", icon: <Globe className="w-4 h-4" /> },
    { key: "cnpja", label: "CNPJá (empresas novas)", icon: <Database className="w-4 h-4" /> },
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
    <div className={embedded ? "" : "p-3 sm:p-6 lg:p-8"}>
      <AnimatedPage>
          {!embedded && <DashboardHeader title="Configurações" subtitle="Configurações do sistema NEXUS-CORE" />}

          <div className="flex flex-col gap-4 md:flex-row md:gap-6">
            {/* Tabs sidebar */}
            <AnimatedCard delay={0.05} hover={false} className="w-full flex-shrink-0 md:w-56 rounded-lg border border-border bg-card p-3">
              <div className="flex flex-wrap gap-1 md:block md:space-y-1">
                {tabs.map(tab => (
                  <button aria-current={activeTab === tab.key ? "page" : undefined} key={tab.key} onClick={() => setActiveTab(tab.key)}
                    className={`md:w-full flex items-center gap-2 px-3 py-2 md:py-2.5 rounded-md text-sm transition-colors ${
                      activeTab === tab.key ? "bg-primary/10 text-primary border border-primary/20" : "text-muted-foreground hover:text-foreground hover:bg-secondary"
                    }`}>
                    {tab.icon}
                    <span className="font-mono text-xs">{tab.label}</span>
                  </button>
                ))}
              </div>
            </AnimatedCard>

            {/* Content */}
            <div className="flex-1 space-y-6">
              {activeTab === "integracoes" && (
                <AnimatedCard delay={0.1} hover={false} className="rounded-lg border border-border bg-card p-6">
                  <h3 className="text-xs font-mono uppercase tracking-widest text-muted-foreground mb-6 flex items-center gap-2">
                    <Database className="w-4 h-4 text-primary" /> Integrações de Dados
                  </h3>
                  <div className="space-y-4">
                    <div className="p-4 rounded-lg bg-secondary/50 border border-border flex items-center justify-between">
                      <div className="flex items-center gap-4">
                        <div className="w-12 h-12 rounded-lg bg-card border border-border flex items-center justify-center">
                          <ShoppingCart className="w-6 h-6 text-primary" />
                        </div>
                        <div>
                          <p className="text-sm font-bold text-foreground">Estoque Inteligente</p>
                          <p className="text-[10px] text-muted-foreground">WooCommerce / Magento 2</p>
                        </div>
                      </div>
                      <Button 
                        size="sm" 
                        variant="outline" 
                        className="font-mono text-[10px]"
                        onClick={() => navigate("/admin?tab=integracao")}
                      >
                        Configurar
                      </Button>
                    </div>

                    <div className="p-4 rounded-lg bg-secondary/20 border border-border border-dashed flex items-center justify-between opacity-60">
                      <div className="flex items-center gap-4">
                        <div className="w-12 h-12 rounded-lg bg-card border border-border flex items-center justify-center">
                          <Users className="w-6 h-6 text-muted-foreground" />
                        </div>
                        <div>
                          <p className="text-sm font-bold text-foreground">CRM Integration</p>
                          <p className="text-[10px] text-muted-foreground">HubSpot / Salesforce (Em breve)</p>
                        </div>
                      </div>
                      <Badge variant="secondary" className="text-[8px]">EM BREVE</Badge>
                    </div>
                  </div>
                </AnimatedCard>
              )}

              {activeTab === "cnpja" && <CnpjaSetup />}

              {activeTab === "ga4" && <Ga4Setup onSaved={() => undefined} />}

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
                      <Input type="password" value={magentoAccessToken} onChange={e => setMagentoAccessToken(e.target.value)} placeholder="Token de Integração" className="bg-secondary" />
                    </div>
                    <div className="grid grid-cols-2 gap-4">
                      <div>
                        <label className="text-xs font-mono text-muted-foreground mb-1.5 block">Consumer Key</label>
                        <Input value={magentoConsumerKey} onChange={e => setMagentoConsumerKey(e.target.value)} className="bg-secondary" />
                      </div>
                      <div>
                        <label className="text-xs font-mono text-muted-foreground mb-1.5 block">Consumer Secret</label>
                        <Input type="password" value={magentoConsumerSecret} onChange={e => setMagentoConsumerSecret(e.target.value)} className="bg-secondary" />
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

              {activeTab === "feature-flags" && (
                <AnimatedCard delay={0.1} hover={false} className="rounded-lg border border-border bg-card p-6">
                  <h3 className="text-xs font-mono uppercase tracking-widest text-muted-foreground mb-6 flex items-center gap-2">
                    <BrainCircuit className="w-4 h-4 text-primary" /> Feature Flags
                  </h3>
                  <div className="space-y-4 max-w-lg">
                    <div className="flex items-center justify-between p-4 rounded-lg bg-secondary/50 border border-border">
                      <div>
                        <p className="text-sm font-bold text-foreground">AI Insights</p>
                        <p className="text-[10px] text-muted-foreground">Habilita o painel avançado de IA, KPIs e recomendações automáticas</p>
                      </div>
                      <Toggle checked={settings.enableAiInsights} onChange={(v) => setSettings({ ...settings, enableAiInsights: v })} />
                    </div>
                    <div className="flex items-center justify-between p-4 rounded-lg bg-secondary/50 border border-border">
                      <div>
                        <p className="text-sm font-bold text-foreground">WhatsApp Integration</p>
                        <p className="text-[10px] text-muted-foreground">Ativa canais de mensagens, notificações e automação via WhatsApp</p>
                      </div>
                      <Toggle checked={settings.enableWhatsappIntegration} onChange={(v) => setSettings({ ...settings, enableWhatsappIntegration: v })} />
                    </div>
                    <div className="flex items-center justify-between p-4 rounded-lg bg-secondary/50 border border-border">
                      <div>
                        <p className="text-sm font-bold text-foreground">Audit Tools</p>
                        <p className="text-[10px] text-muted-foreground">Habilita ferramentas de auditoria e logs de performance</p>
                      </div>
                      <Toggle checked={settings.enableAuditTools} onChange={(v) => setSettings({ ...settings, enableAuditTools: v })} />
                    </div>
                  </div>
                </AnimatedCard>
              )}

              {activeTab === "fiscal" && (
                <AnimatedCard delay={0.1} hover={false} className="rounded-lg border border-border bg-card p-6">
                  <h3 className="text-xs font-mono uppercase tracking-widest text-muted-foreground mb-6 flex items-center gap-2">
                    <Shield className="w-4 h-4 text-primary" /> Configurações Fiscais
                  </h3>
                  <div className="space-y-5 max-w-lg">
                    <div className="flex items-center justify-between p-3 rounded-lg bg-secondary/50 border border-border">
                      <div>
                        <p className="text-sm text-foreground">Auditoria Automática</p>
                        <p className="text-[10px] text-muted-foreground">Executar auditoria NCM periodicamente</p>
                      </div>
                      <Toggle checked={settings.autoAudit} onChange={(v) => setSettings({ ...settings, autoAudit: v })} />
                    </div>
                    <div>
                      <label className="text-xs font-mono text-muted-foreground mb-1.5 block">Frequência de Auditoria</label>
                      <select value={settings.auditFrequency} onChange={(e) => setSettings({ ...settings, auditFrequency: e.target.value })}
                        className="w-full px-3 py-2 bg-secondary border border-border rounded-md text-sm text-foreground focus:outline-none focus:ring-1 focus:ring-primary">
                        <option value="daily">Diária</option>
                        <option value="weekly">Semanal</option>
                        <option value="monthly">Mensal</option>
                      </select>
                    </div>
                    <div>
                      <label className="text-xs font-mono text-muted-foreground mb-1.5 block">Limite de Risco</label>
                      <select value={settings.riskThreshold} onChange={(e) => setSettings({ ...settings, riskThreshold: e.target.value })}
                        className="w-full px-3 py-2 bg-secondary border border-border rounded-md text-sm text-foreground focus:outline-none focus:ring-1 focus:ring-primary">
                        <option value="low">Baixo</option>
                        <option value="medium">Médio</option>
                        <option value="high">Alto</option>
                      </select>
                    </div>
                  </div>
                </AnimatedCard>
              )}

              {activeTab === "aparencia" && (
                <AnimatedCard delay={0.1} hover={false} className="rounded-lg border border-border bg-card p-6">
                  <h3 className="text-xs font-mono uppercase tracking-widest text-muted-foreground mb-6 flex items-center gap-2">
                    <Palette className="w-4 h-4 text-primary" /> Aparência
                  </h3>
                  <div className="space-y-5 max-w-lg">
                    {[
                      { label: "Modo Escuro", desc: "Interface com tema escuro", key: "darkMode" as const },
                      { label: "Vista Compacta", desc: "Reduzir espaçamento entre elementos", key: "compactView" as const },
                      { label: "Animações", desc: "Exibir animações e transições", key: "showAnimations" as const },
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

              {activeTab === "ia" && (
                <div className="space-y-6">
                  <AnimatedCard delay={0.1} hover={false} className="rounded-lg border border-border bg-card p-6">
                    <h3 className="text-xs font-mono uppercase tracking-widest text-muted-foreground mb-6 flex items-center gap-2">
                      <Sparkles className="w-4 h-4 text-primary" /> Configurações de IA Hub
                    </h3>
                    <div className="space-y-5">
                      <div className="grid grid-cols-1 gap-4">
                        <div className="max-w-md">
                          <label className="text-xs font-mono text-muted-foreground mb-1.5 block">Idioma Padrão</label>
                          <input 
                            type="text"
                            value={settings.creativeDefaultLanguage}
                            onChange={(e) => setSettings({ ...settings, creativeDefaultLanguage: e.target.value })}
                            placeholder="Ex: Português do Brasil"
                            className="w-full px-3 py-2 bg-secondary border border-border rounded-md text-sm text-foreground focus:outline-none focus:ring-1 focus:ring-primary"
                          />
                        </div>
                      </div>
                    </div>
                  </AnimatedCard>

                  <AnimatedCard delay={0.12} hover={false} className="rounded-lg border border-border bg-card p-6">
                    <h3 className="text-xs font-mono uppercase tracking-widest text-muted-foreground mb-2 flex items-center gap-2">
                      <Server className="w-4 h-4 text-primary" /> Provedores, Chaves e Roteamento de IA
                    </h3>
                    <p className="text-[10px] text-muted-foreground mb-6">
                      Painel único de configuração de IA. É aqui que as chaves, os modelos e a grade de roteamento por caso de uso são definidos.
                    </p>
                    <AiProvidersManager />
                  </AnimatedCard>

                  <AnimatedCard delay={0.15} hover={false} className="rounded-lg border border-border bg-card p-6">
                    <h3 className="text-xs font-mono uppercase tracking-widest text-muted-foreground mb-6 flex items-center gap-2">
                      <BrainCircuit className="w-4 h-4 text-primary" /> Prompts de Análise & Geração
                    </h3>
                    <div className="space-y-6">
                      <div className="grid grid-cols-1 gap-6">
                        <div>
                          <label className="text-xs font-mono text-muted-foreground mb-1.5 block uppercase">Prompt Mestre de Criação</label>
                          <p className="text-[10px] text-muted-foreground mb-3">Este prompt é injetado em todas as gerações do Estúdio Criativo e Títulos Virais.</p>
                          <textarea 
                            value={settings.creativeMasterPrompt}
                            onChange={(e) => setSettings({ ...settings, creativeMasterPrompt: e.target.value })}
                            className="w-full h-32 px-3 py-2 bg-secondary border border-border rounded-md text-sm text-foreground focus:outline-none focus:ring-1 focus:ring-primary font-mono"
                          />
                        </div>

                        <div className="grid grid-cols-1 md:grid-cols-2 gap-6 pt-4 border-t border-border">
                          <div>
                            <label className="text-xs font-mono text-muted-foreground mb-1.5 block uppercase">Prompt: Consultor Social</label>
                            <textarea 
                              value={settings.promptSocialConsultant}
                              onChange={(e) => setSettings({ ...settings, promptSocialConsultant: e.target.value })}
                              placeholder="Personalize a lógica do Consultor de Redes Sociais..."
                              className="w-full h-40 px-3 py-2 bg-secondary border border-border rounded-md text-sm text-foreground focus:outline-none focus:ring-1 focus:ring-primary font-mono"
                            />
                          </div>
                          <div>
                            <label className="text-xs font-mono text-muted-foreground mb-1.5 block uppercase">Prompt: Ideia → Conteúdo</label>
                            <textarea 
                              value={settings.promptIdeaToContent}
                              onChange={(e) => setSettings({ ...settings, promptIdeaToContent: e.target.value })}
                              placeholder="Personalize a lógica da aba Ideia → Conteúdo..."
                              className="w-full h-40 px-3 py-2 bg-secondary border border-border rounded-md text-sm text-foreground focus:outline-none focus:ring-1 focus:ring-primary font-mono"
                            />
                          </div>
                        </div>

                        <div className="grid grid-cols-1 md:grid-cols-2 gap-6 pt-4 border-t border-border">
                          <div>
                            <label className="text-xs font-mono text-muted-foreground mb-1.5 block uppercase">Prompt: Geração Detalhada</label>
                            <textarea 
                              value={settings.promptDetailedGeneration}
                              onChange={(e) => setSettings({ ...settings, promptDetailedGeneration: e.target.value })}
                              placeholder="Personalize a geração detalhada de conteúdo..."
                              className="w-full h-40 px-3 py-2 bg-secondary border border-border rounded-md text-sm text-foreground focus:outline-none focus:ring-1 focus:ring-primary font-mono"
                            />
                          </div>
                          <div>
                            <label className="text-xs font-mono text-muted-foreground mb-1.5 block uppercase">Prompt: Estúdio Criativo</label>
                            <textarea 
                              value={settings.promptCreativeStudio}
                              onChange={(e) => setSettings({ ...settings, promptCreativeStudio: e.target.value })}
                              placeholder="Personalize o plano de ação disruptivo..."
                              className="w-full h-40 px-3 py-2 bg-secondary border border-border rounded-md text-sm text-foreground focus:outline-none focus:ring-1 focus:ring-primary font-mono"
                            />
                          </div>
                        </div>

                        <div className="grid grid-cols-1 md:grid-cols-2 gap-6 pt-4 border-t border-border">
                          <div>
                            <label className="text-xs font-mono text-muted-foreground mb-1.5 block uppercase">Prompt: Títulos Virais</label>
                            <textarea 
                              value={settings.promptViralHooks}
                              onChange={(e) => setSettings({ ...settings, promptViralHooks: e.target.value })}
                              placeholder="Personalize o gerador de frases de impacto..."
                              className="w-full h-40 px-3 py-2 bg-secondary border border-border rounded-md text-sm text-foreground focus:outline-none focus:ring-1 focus:ring-primary font-mono"
                            />
                          </div>
                          <div>
                            <label className="text-xs font-mono text-muted-foreground mb-1.5 block uppercase">Prompt: Análise de Vendedores</label>
                            <textarea 
                              value={settings.promptSellerAnalysis}
                              onChange={(e) => setSettings({ ...settings, promptSellerAnalysis: e.target.value })}
                              placeholder="Personalize o Coach de Vendas (Dashboard)..."
                              className="w-full h-40 px-3 py-2 bg-secondary border border-border rounded-md text-sm text-foreground focus:outline-none focus:ring-1 focus:ring-primary font-mono"
                            />
                          </div>
                        </div>

                        <div className="grid grid-cols-1 md:grid-cols-2 gap-6 pt-4 border-t border-border">
                          <div>
                            <label className="text-xs font-mono text-muted-foreground mb-1.5 block uppercase">Prompt: Análise de Crédito</label>
                            <textarea 
                              value={settings.promptCreditAnalysis}
                              onChange={(e) => setSettings({ ...settings, promptCreditAnalysis: e.target.value })}
                              placeholder="Vazio = usa o prompt padrão do analista (Pontos Chave, Riscos e Oportunidades, Cenários, Recomendações e Conclusão com decisão). Se preencher, mantenha o título Pontos Chave da Análise; prompts sem ele são ignorados e o padrão é usado."
                              className="w-full h-40 px-3 py-2 bg-secondary border border-border rounded-md text-sm text-foreground focus:outline-none focus:ring-1 focus:ring-primary font-mono"
                            />
                          </div>
                          <div>
                            <label className="text-xs font-mono text-muted-foreground mb-1.5 block uppercase">Prompt: Simulação Fiscal (NCM/IPI)</label>
                            <textarea 
                              value={settings.promptFiscalSim}
                              onChange={(e) => setSettings({ ...settings, promptFiscalSim: e.target.value })}
                              placeholder="Personalize a lógica do Especialista Tributário..."
                              className="w-full h-40 px-3 py-2 bg-secondary border border-border rounded-md text-sm text-foreground focus:outline-none focus:ring-1 focus:ring-primary font-mono"
                            />
                          </div>
                        </div>
                        <div className="grid grid-cols-1 gap-2 pt-4 border-t border-border">
                          <div className="max-w-md mb-3">
                            <label className="text-xs font-mono text-muted-foreground mb-1.5 block uppercase">Score de Crédito: empresa que concede o crédito</label>
                            <input
                              type="text"
                              value={settings.creditGrantorName}
                              onChange={(e) => setSettings({ ...settings, creditGrantorName: e.target.value })}
                              placeholder="Ex: HF Multiferramentas"
                              className="w-full px-3 py-2 bg-secondary border border-border rounded-md text-sm text-foreground focus:outline-none focus:ring-1 focus:ring-primary"
                            />
                            <label className="text-xs font-mono text-muted-foreground mt-3 mb-1.5 block uppercase">CNPJ da empresa que concede o crédito</label>
                            <input
                              type="text"
                              value={settings.creditGrantorCnpj}
                              onChange={(e) => setSettings({ ...settings, creditGrantorCnpj: e.target.value })}
                              placeholder="Somente números"
                              className="w-full px-3 py-2 bg-secondary border border-border rounded-md text-sm text-foreground focus:outline-none focus:ring-1 focus:ring-primary font-mono"
                            />
                            <p className="text-[10px] text-muted-foreground mt-1">A IA nunca avalia esta empresa: ela analisa apenas o cliente que vai receber o prazo (ex.: UNIOESTE). Se este CNPJ for consultado no Score, o sistema avisa em vez de analisar.</p>
                          </div>
                          <div>
                            <div className="flex items-center justify-between mb-1.5">
                              <label className="text-xs font-mono text-muted-foreground block uppercase">Score de Crédito: Regras de Pagamento (política comercial)</label>
                              <button
                                type="button"
                                onClick={() => setSettings({ ...settings, promptCreditPaymentRules: DEFAULT_CREDIT_PAYMENT_RULES })}
                                className="text-[10px] font-mono uppercase text-primary hover:underline"
                              >
                                Restaurar padrão
                              </button>
                            </div>
                            <textarea
                              value={settings.promptCreditPaymentRules}
                              onChange={(e) => setSettings({ ...settings, promptCreditPaymentRules: e.target.value })}
                              placeholder="Regras de prazo, entrada e faturamento que a IA deve aplicar ao avaliar o crédito..."
                              className="w-full h-56 px-3 py-2 bg-secondary border border-border rounded-md text-sm text-foreground focus:outline-none focus:ring-1 focus:ring-primary font-mono"
                            />
                            <p className="text-[10px] text-muted-foreground mt-1">
                              Estas regras são enviadas junto com o prompt de análise de crédito, e o parecer da IA informa em qual regra a operação se enquadra. Edite livremente e clique em Salvar.
                            </p>
                          </div>
                          <CreditPolicyEditor />
                        </div>
                        <div className="grid grid-cols-1 gap-6 pt-4 border-t border-border">
                          <div>
                            <label className="text-xs font-mono text-muted-foreground mb-1.5 block uppercase">Prompt: Análise Técnica NCM</label>
                            <textarea 
                              value={settings.promptNcmAnalysis}
                              onChange={(e) => setSettings({ ...settings, promptNcmAnalysis: e.target.value })}
                              placeholder="Personalize a lógica da Auditoria NCM..."
                              className="w-full h-40 px-3 py-2 bg-secondary border border-border rounded-md text-sm text-foreground focus:outline-none focus:ring-1 focus:ring-primary font-mono"
                            />
                          </div>
                        </div>
                      </div>
                    </div>
                  </AnimatedCard>
                </div>
              )}

              {/* Save button */}
              <div className="flex justify-end">
                <button onClick={handleSave}
                  className="flex items-center gap-2 px-5 py-2.5 rounded-lg bg-primary text-primary-foreground text-sm font-mono font-bold hover:bg-primary/90 transition-colors">
                  <Save className="w-4 h-4" /> Salvar Configurações
                </button>
              </div>

              {/* System Info */}
              <AnimatedCard delay={0.2} hover={false} className="rounded-lg border border-border bg-card p-5">
                <h3 className="text-xs font-mono uppercase tracking-widest text-muted-foreground mb-4 flex items-center gap-2">
                  <Database className="w-4 h-4 text-primary" /> Informações do Sistema
                </h3>
                <div className="grid grid-cols-2 gap-3">
                  {[
                    { label: "Versão", value: "v2.4.1" },
                    { label: "Banco de Dados", value: "Next Cloud" },
                    { label: "Última Atualização", value: new Date().toLocaleDateString("pt-BR") },
                    { label: "Status", value: "Operacional" },
                  ].map(info => (
                    <div key={info.label} className="p-3 rounded-lg bg-secondary/50 border border-border">
                      <p className="text-[10px] font-mono text-muted-foreground">{info.label}</p>
                      <p className="text-sm font-mono text-foreground font-bold">{info.value}</p>
                    </div>
                  ))}
                </div>
              </AnimatedCard>
            </div>
          </div>
        </AnimatedPage>
    </div>
  );
};

export default ConfiguracoesPage;
