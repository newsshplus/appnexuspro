import { notifyDataChanged } from "@/lib/data-refresh";
import { useState, useEffect } from "react";

import { AnimatedPage, AnimatedCard } from "@/components/AnimatedComponents";
import { DashboardHeader } from "@/components/DashboardHeader";
import { 
  Database, 
  Settings, 
  Save, 
  RefreshCw, 
  CheckCircle2, 
  XCircle, 
  Loader2, 
  Store,
  Link as LinkIcon,
  ShieldCheck,
  Terminal,
  History,
  KeyRound,
  Users,
  Activity
} from "lucide-react";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { edgeErrorMessage } from "@/lib/edgeError";
import { magentoResultFailure } from "@/lib/magento-result";
import { useAuth } from "@/hooks/useAuth";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import { 
  Select, 
  SelectContent, 
  SelectItem, 
  SelectTrigger, 
  SelectValue 
} from "@/components/ui/select";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { ScrollArea } from "@/components/ui/scroll-area";
import { Badge } from "@/components/ui/badge";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { MagentoHealthMonitor } from "@/components/MagentoHealthMonitor";

type Platform = 'woocommerce' | 'magento';

interface Integration {
  id: string;
  platform: Platform;
  store_url: string;
  consumer_key: string;
  consumer_secret: string;
  access_token?: string;
  magento_username?: string;
  magento_password?: string;
  next_store_id: string;
  is_active: boolean;
  last_sync_at: string | null;
}

interface SyncLog {
  id: string;
  status: 'success' | 'error' | 'in_progress';
  message: string;
  products_synced: number;
  products_updated: number;
  created_at: string;
}

const EcommerceIntegracaoPage = () => {
  const { user } = useAuth();
  const [isLoading, setIsLoading] = useState(true);
  const [isTesting, setIsTesting] = useState(false);
  const [isSaving, setIsSaving] = useState(false);
  const [isSyncing, setIsSyncing] = useState(false);
  const [integration, setIntegration] = useState<Partial<Integration>>({
    platform: 'woocommerce',
    store_url: '',
    consumer_key: '',
    consumer_secret: '',
    access_token: '',
    magento_username: '',
    magento_password: '',
    next_store_id: '',
  });
  const [logs, setLogs] = useState<SyncLog[]>([]);

  const nextStores = [
    { id: '00000000-0000-0000-0000-000000000001', name: 'Loja Principal - NEXUS' },
    { id: '00000000-0000-0000-0000-000000000002', name: 'Filial São Paulo' },
    { id: '00000000-0000-0000-0000-000000000003', name: 'Outlet Online' },
  ];

  useEffect(() => {
    loadIntegration();
    loadLogs();
  }, [user]);

  const loadIntegration = async () => {
    if (!user) return;
    try {
      const { data, error } = await supabase
        .from('ecommerce_integrations')
        .select('*')
        .eq('user_id', user.id)
        .maybeSingle();

      if (data) {
        setIntegration(data as unknown as Integration);
      }
    } catch (err) {
      console.error("Erro ao carregar integração:", err);
    } finally {
      setIsLoading(false);
    }
  };

  const loadLogs = async () => {
    if (!user) return;
    try {
      const { data } = await supabase
        .from('ecommerce_sync_logs')
        .select(`
          *,
          integration:ecommerce_integrations!inner(user_id)
        `)
        .eq('ecommerce_integrations.user_id', user.id)
        .order('created_at', { ascending: false })
        .limit(20);

      if (data) {
        setLogs(data as any);
      }
    } catch (err) {
      console.error("Erro ao carregar logs:", err);
    }
  };

  const handleSave = async () => {
    if (!user) return;
    if (!integration.store_url || !integration.consumer_key || !integration.consumer_secret) {
      toast.error("Por favor, preencha todos os campos obrigatórios");
      return;
    }

    setIsSaving(true);
    try {
      // 1. Save to ecommerce_integrations table
      const { data, error } = await supabase
        .from('ecommerce_integrations')
        .upsert({
          ...integration,
          user_id: user.id,
          next_store_id: integration.next_store_id || null,
          updated_at: new Date().toISOString(),
        } as any)
        .select()
        .single();

      if (error) throw error;
      setIntegration(data as unknown as Integration);

      // 2. Also save to system_settings for Edge Function access
      const settingsToSave = [
        { key: 'magento_url', value: integration.store_url },
        { key: 'magento_consumer_key', value: integration.consumer_key },
        { key: 'magento_consumer_secret', value: integration.consumer_secret },
        { key: 'magento_access_token', value: integration.access_token || '' },
        { key: 'magento_username', value: integration.magento_username || '' },
        { key: 'magento_password', value: integration.magento_password || '' },
      ];

      for (const s of settingsToSave) {
        await supabase.from('system_settings').upsert({
          key: s.key,
          value: s.value,
          updated_at: new Date().toISOString()
        }, { onConflict: 'key' });
      }

      toast.success("Configurações salvas com sucesso");
    } catch (err: any) {
      toast.error("Erro ao salvar: " + err.message);
    } finally {
      setIsSaving(false);
    }
  };

  const handleTestConnection = async () => {
    setIsTesting(true);
    try {
      const { data, error } = await supabase.functions.invoke('ecommerce-sync', {
        body: { 
          action: 'test',
          integration: {
            platform: integration.platform,
            store_url: integration.store_url,
            consumer_key: integration.consumer_key,
            consumer_secret: integration.consumer_secret
          }
        }
      });

      if (error) throw new Error(await edgeErrorMessage(error));
      const failure = magentoResultFailure(data);
      if (failure) throw new Error(await edgeErrorMessage({ message: failure }));

      if (data?.success) {
        toast.success("Conexão estabelecida com sucesso!");
      } else {
        toast.error("Falha na conexão: " + (data?.message || "Erro desconhecido"));
      }
    } catch (err: any) {
      toast.error("Erro ao testar conexão: " + err.message);
    } finally {
      setIsTesting(false);
    }
  };

  const handleSyncNow = async () => {
    if (!integration.id) {
      toast.error("Salve as configurações antes de sincronizar");
      return;
    }

    setIsSyncing(true);
    toast.info("Iniciando sincronização...");
    
    try {
      const { data, error } = await supabase.functions.invoke('ecommerce-sync', {
        body: { 
          action: 'sync',
          integration_id: integration.id
        }
      });

      if (error) throw new Error(await edgeErrorMessage(error));
      
      await loadLogs();
      await loadIntegration();
      const failure = magentoResultFailure(data);
      if (failure) throw new Error(await edgeErrorMessage({ message: failure }));
      
      if (data?.success) {
        notifyDataChanged("sync");
        toast.success(`Sincronização concluída! ${data.products_synced} produtos processados.`);
      } else {
        toast.error("Erro na sincronização: " + (data?.message || "Verifique os logs"));
      }
    } catch (err: any) {
      toast.error("Erro na sincronização: " + err.message);
      await loadLogs();
    } finally {
      setIsSyncing(false);
    }
  };

  if (isLoading) {
    return (
      <div className="flex min-h-screen bg-background items-center justify-center">
        <Loader2 className="w-8 h-8 animate-spin text-primary" />
      </div>
    );
  }

  return (
    <div className="p-3 sm:p-6 lg:p-8">
        <AnimatedPage>
          <DashboardHeader 
            title="Integração E-commerce" 
            subtitle="Conexão e monitoramento Magento/WooCommerce" 
          />

          <Tabs defaultValue="config" className="mt-4">
            <TabsList className="bg-secondary/50 border border-border mb-6">
              <TabsTrigger value="config" className="gap-2"><Settings className="w-4 h-4" /> Configurações</TabsTrigger>
              <TabsTrigger value="monitor" className="gap-2"><Activity className="w-4 h-4" /> Monitoramento da API</TabsTrigger>
            </TabsList>

            <TabsContent value="config">
              <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
                <div className="lg:col-span-2 space-y-6">
                  <AnimatedCard delay={0.1} hover={false} className="border-border bg-card p-6">
                    <div className="flex items-center gap-2 mb-6 text-primary">
                      <Settings className="w-5 h-5" />
                      <h3 className="text-sm font-mono uppercase tracking-widest font-bold">Credenciais da API</h3>
                    </div>

                    <div className="space-y-4">
                      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                        <div className="space-y-2">
                          <label className="text-xs font-mono text-muted-foreground uppercase">Plataforma</label>
                          <Select 
                            value={integration.platform} 
                            onValueChange={(v: Platform) => setIntegration({...integration, platform: v})}
                          >
                            <SelectTrigger className="bg-secondary/50 border-border">
                              <SelectValue placeholder="Selecione a plataforma" />
                            </SelectTrigger>
                            <SelectContent>
                              <SelectItem value="woocommerce">WooCommerce</SelectItem>
                              <SelectItem value="magento">Magento 2.x</SelectItem>
                            </SelectContent>
                          </Select>
                        </div>

                        <div className="space-y-2">
                          <label className="text-xs font-mono text-muted-foreground uppercase">Loja do Next (Mapeamento)</label>
                          <Select 
                            value={integration.next_store_id || undefined} 
                            onValueChange={(v) => setIntegration({...integration, next_store_id: v})}
                          >
                            <SelectTrigger className="bg-secondary/50 border-border">
                              <SelectValue placeholder="Selecione a loja interna" />
                            </SelectTrigger>
                            <SelectContent>
                              {nextStores.map(store => (
                                <SelectItem key={store.id} value={store.id}>{store.name}</SelectItem>
                              ))}
                            </SelectContent>
                          </Select>
                        </div>
                      </div>

                      <div className="space-y-2">
                        <label className="text-xs font-mono text-muted-foreground uppercase">URL da Loja</label>
                        <div className="relative">
                          <Store className="absolute left-3 top-2.5 h-4 w-4 text-muted-foreground" />
                          <Input 
                            placeholder="https://sualoja.com.br" 
                            className="pl-10 bg-secondary/50 border-border" 
                            value={integration.store_url || ''}
                            onChange={(e) => setIntegration({...integration, store_url: e.target.value})}
                          />
                        </div>
                      </div>

                      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                        <div className="space-y-2">
                          <label className="text-xs font-mono text-muted-foreground uppercase">Consumer Key / User</label>
                          <div className="relative">
                            <KeyRound className="absolute left-3 top-2.5 h-4 w-4 text-muted-foreground" />
                            <Input 
                              placeholder="ck_XXXXXXXXXXXXXXXXXXXX" 
                              className="pl-10 bg-secondary/50 border-border" 
                              value={integration.consumer_key || ''}
                              onChange={(e) => setIntegration({...integration, consumer_key: e.target.value})}
                            />
                          </div>
                        </div>
                        <div className="space-y-2">
                          <label className="text-xs font-mono text-muted-foreground uppercase">Consumer Secret / Password</label>
                          <div className="relative">
                            <ShieldCheck className="absolute left-3 top-2.5 h-4 w-4 text-muted-foreground" />
                            <Input 
                              type="password"
                              placeholder="cs_XXXXXXXXXXXXXXXXXXXX" 
                              className="pl-10 bg-secondary/50 border-border" 
                              value={integration.consumer_secret || ''}
                              onChange={(e) => setIntegration({...integration, consumer_secret: e.target.value})}
                            />
                          </div>
                        </div>
                      </div>
                      
                      {integration.platform === 'magento' && (
                        <div className="space-y-4 pt-2 border-t border-border/30">
                          <div className="space-y-2">
                            <label className="text-xs font-mono text-muted-foreground uppercase">Usuário Admin (Magento 2)</label>
                            <div className="relative">
                              <Users className="absolute left-3 top-2.5 h-4 w-4 text-muted-foreground" />
                              <Input 
                                placeholder="Usuario Admin" 
                                className="pl-10 bg-secondary/50 border-border" 
                                value={integration.magento_username || ''}
                                onChange={(e) => setIntegration({...integration, magento_username: e.target.value})}
                              />
                            </div>
                          </div>

                          <div className="space-y-2">
                            <label className="text-xs font-mono text-muted-foreground uppercase">Senha Admin (Magento 2)</label>
                            <div className="relative">
                              <KeyRound className="absolute left-3 top-2.5 h-4 w-4 text-muted-foreground" />
                              <Input 
                                type="password"
                                placeholder="Senha Admin" 
                                className="pl-10 bg-secondary/50 border-border" 
                                value={integration.magento_password || ''}
                                onChange={(e) => setIntegration({...integration, magento_password: e.target.value})}
                              />
                            </div>
                          </div>

                          <div className="space-y-2">
                            <label className="text-xs font-mono text-muted-foreground uppercase">Access Token (Opcional - Integração)</label>
                            <div className="relative">
                              <Terminal className="absolute left-3 top-2.5 h-4 w-4 text-muted-foreground" />
                              <Input 
                                type="password"
                                placeholder="Token de integração" 
                                className="pl-10 bg-secondary/50 border-border" 
                                value={integration.access_token || ''}
                                onChange={(e) => setIntegration({...integration, access_token: e.target.value})}
                              />
                            </div>
                          </div>
                        </div>
                      )}

                      <div className="flex flex-wrap gap-3 pt-4 border-t border-border/50">
                        <Button 
                          variant="outline" 
                          onClick={handleTestConnection} 
                          disabled={isTesting}
                          className="gap-2 font-mono text-xs border-primary/20 hover:bg-primary/5"
                        >
                          {isTesting ? <Loader2 className="w-4 h-4 animate-spin" /> : <LinkIcon className="w-4 h-4" />}
                          Testar Conexão
                        </Button>
                        <Button 
                          onClick={handleSave} 
                          disabled={isSaving}
                          className="gap-2 font-mono text-xs ml-auto"
                        >
                          {isSaving ? <Loader2 className="w-4 h-4 animate-spin" /> : <Save className="w-4 h-4" />}
                          Salvar Configuração
                        </Button>
                      </div>
                    </div>
                  </AnimatedCard>

                  <AnimatedCard delay={0.2} hover={false} className="border-border bg-card p-6 overflow-hidden">
                    <div className="flex items-center justify-between mb-6">
                      <div className="flex items-center gap-2 text-primary">
                        <History className="w-5 h-5" />
                        <h3 className="text-sm font-mono uppercase tracking-widest font-bold">Logs de Sincronização</h3>
                      </div>
                      <Button 
                        size="sm" 
                        onClick={handleSyncNow} 
                        disabled={isSyncing || !integration.id}
                        className="gap-2 font-mono text-xs bg-emerald-600 hover:bg-emerald-700"
                      >
                        {isSyncing ? <Loader2 className="w-4 h-4 animate-spin" /> : <RefreshCw className="w-4 h-4" />}
                        Sincronizar Agora
                      </Button>
                    </div>

                    <div className="rounded-md border border-border bg-secondary/20 overflow-hidden">
                      <div className="grid grid-cols-4 gap-4 p-3 border-b border-border bg-secondary/50 text-[10px] font-mono text-muted-foreground uppercase">
                        <div>Data/Hora</div>
                        <div>Status</div>
                        <div className="col-span-2">Mensagem / Detalhes</div>
                      </div>
                      <ScrollArea className="h-[300px]">
                        {logs.length === 0 ? (
                          <div className="flex flex-col items-center justify-center p-12 text-muted-foreground space-y-2">
                            <Terminal className="w-8 h-8 opacity-20" />
                            <p className="text-xs font-mono">Nenhum log disponível</p>
                          </div>
                        ) : (
                          logs.map((log) => (
                            <div key={log.id} className="grid grid-cols-4 gap-4 p-3 border-b border-border/50 items-center hover:bg-secondary/10 transition-colors">
                              <div className="text-[10px] font-mono text-muted-foreground">
                                {new Date(log.created_at).toLocaleString('pt-BR')}
                              </div>
                              <div>
                                {log.status === 'success' ? (
                                  <Badge className="bg-emerald-500/10 text-emerald-500 border-emerald-500/20 text-[9px] gap-1 px-1.5 py-0">
                                    <CheckCircle2 className="w-3 h-3" /> SUCESSO
                                  </Badge>
                                ) : log.status === 'error' ? (
                                  <Badge variant="destructive" className="text-[9px] gap-1 px-1.5 py-0">
                                    <XCircle className="w-3 h-3" /> ERRO
                                  </Badge>
                                ) : (
                                  <Badge variant="secondary" className="text-[9px] gap-1 px-1.5 py-0">
                                    <Loader2 className="w-3 h-3 animate-spin" /> PROCESSANDO
                                  </Badge>
                                )}
                              </div>
                              <div className="col-span-2">
                                <p className="text-[11px] font-mono leading-tight">{log.message}</p>
                                {log.status === 'success' && (
                                  <p className="text-[9px] text-muted-foreground font-mono mt-1">
                                    {log.products_synced} produtos lidos | {log.products_updated} atualizados
                                  </p>
                                )}
                              </div>
                            </div>
                          ))
                        )}
                      </ScrollArea>
                    </div>
                  </AnimatedCard>
                </div>

                <div className="space-y-6">
                  <Card className="border-border bg-card shadow-lg">
                    <CardHeader>
                      <CardTitle className="text-sm font-mono flex items-center gap-2">
                        <Database className="w-4 h-4 text-primary" />
                        STATUS DO ESTOQUE
                      </CardTitle>
                      <CardDescription className="text-xs">
                        Resumo do último ciclo de sincronização
                      </CardDescription>
                    </CardHeader>
                    <CardContent className="space-y-4">
                      <div className="space-y-1">
                        <p className="text-[10px] text-muted-foreground uppercase font-mono">Última Atualização</p>
                        <p className="text-sm font-mono font-bold">
                          {integration.last_sync_at 
                            ? new Date(integration.last_sync_at).toLocaleString('pt-BR') 
                            : 'Nunca sincronizado'}
                        </p>
                      </div>
                      
                      <div className="grid grid-cols-2 gap-4 pt-4 border-t border-border/50">
                        <div className="space-y-1">
                          <p className="text-[10px] text-muted-foreground uppercase font-mono">Produtos</p>
                          <p className="text-xl font-mono font-bold text-primary">
                            {logs.find(l => l.status === 'success')?.products_synced || 0}
                          </p>
                        </div>
                        <div className="space-y-1">
                          <p className="text-[10px] text-muted-foreground uppercase font-mono">Alterações</p>
                          <p className="text-xl font-mono font-bold text-emerald-500">
                            {logs.find(l => l.status === 'success')?.products_updated || 0}
                          </p>
                        </div>
                      </div>
                    </CardContent>
                  </Card>

                  <Card className="border-border bg-card/50">
                    <CardHeader className="p-4">
                      <CardTitle className="text-xs font-mono">INFORMAÇÕES ÚTEIS</CardTitle>
                    </CardHeader>
                    <CardContent className="p-4 pt-0 space-y-3">
                      <div className="p-3 rounded bg-secondary/30 text-[10px] space-y-2">
                        <p className="font-bold text-primary">WooCommerce OAuth 1.0:</p>
                        <p className="text-muted-foreground leading-relaxed">
                          Sua loja deve ter HTTPS ativado. Gere as chaves em: Configurações &gt; Avançado &gt; REST API.
                        </p>
                      </div>
                      <div className="p-3 rounded bg-secondary/30 text-[10px] space-y-2">
                        <p className="font-bold text-primary">Magento 2 Token:</p>
                        <p className="text-muted-foreground leading-relaxed">
                          Use uma Integração (System &gt; Extensions &gt; Integrations) com permissões de Catálogo e Inventário.
                        </p>
                      </div>
                    </CardContent>
                  </Card>
                </div>
              </div>
            </TabsContent>

            <TabsContent value="monitor">
              <MagentoHealthMonitor />
            </TabsContent>
          </Tabs>
        </AnimatedPage>
    </div>
  );
};

export default EcommerceIntegracaoPage;
