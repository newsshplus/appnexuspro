import { useState, useEffect } from "react";
import { supabase } from "@/integrations/supabase/client";
import { useFeatureFlags } from "@/hooks/useFeatureFlags";
import { AnimatedPage, AnimatedCard } from "@/components/AnimatedComponents";
import { DashboardHeader } from "@/components/DashboardHeader";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Loader2, Activity, Clock, AlertCircle, FileText, ShieldCheck } from "lucide-react";
import { toast } from "sonner";

interface AuditLog {
  id: string;
  event_type: string;
  status: string;
  details: string;
  created_at: string;
  user: string;
}

interface DiscountLog {
  id: string;
  created_at: string;
  requested_by_email: string;
  authorized_by_email: string;
  sku: string;
  original_price: number;
  discounted_price: number;
  status: string;
}

const AuditToolsPage = () => {
  const { isEnabled, loading: flagsLoading } = useFeatureFlags();
  const [loading, setLoading] = useState(true);
  const [logs, setLogs] = useState<AuditLog[]>([]);
  const [discountLogs, setDiscountLogs] = useState<DiscountLog[]>([]);
  const [period, setPeriod] = useState<"1h" | "24h" | "7d">("1h");

  useEffect(() => {
    const loadLogs = async () => {
      if (!isEnabled("enable_audit_tools")) return;
      setLoading(true);
      try {
        const { data } = await (supabase as any)
          .from("activity_logs")
          .select("id, event_type, status, details, created_at, user_email:users(email)")
          .order("created_at", { ascending: false })
          .limit(20);
        setLogs(data || []);
        
        const { data: dLogs } = await (supabase as any)
          .from("pdv_discount_authorizations")
          .select(`
            id, created_at, sku, original_price, discounted_price, status,
            requester:users!pdv_discount_authorizations_requested_by_fkey(email),
            authorizer:users!pdv_discount_authorizations_authorized_by_fkey(email)
          `)
          .order("created_at", { ascending: false })
          .limit(20);
          
        setDiscountLogs((dLogs || []).map((d: any) => ({
          ...d,
          requested_by_email: d.requester?.email || 'Desconhecido',
          authorized_by_email: d.authorizer?.email || 'Desconhecido',
        })));
      } catch (e: any) {
        toast.error("Erro ao carregar logs: " + e.message);
      } finally {
        setLoading(false);
      }
    };
    loadLogs();
  }, [isEnabled, period]);

  if (flagsLoading) return <div className="p-8"><Loader2 className="animate-spin" /></div>;

  if (!isEnabled("enable_audit_tools")) {
    return (
      <div className="p-8">
        <AnimatedPage>
          <DashboardHeader title="Audit Tools" subtitle="Ferramentas de auditoria bloqueadas" />
          <AnimatedCard className="p-8 max-w-lg mx-auto text-center">
            <AlertCircle className="w-16 h-16 mx-auto text-muted-foreground mb-4" />
            <h2 className="text-xl font-bold mb-2">Feature Flag Desativada</h2>
            <p className="text-muted-foreground mb-6">
              As Audit Tools precisam ser ativadas pelo Admin nas Configurações → Feature Flags.
            </p>
            <Button onClick={() => window.location.href = "/configuracoes?tab=feature-flags"}>
              Ativar Agora
            </Button>
          </AnimatedCard>
        </AnimatedPage>
      </div>
    );
  }

  const getStatusColor = (status: string) => {
    switch (status) {
      case "success": return "bg-green-500";
      case "failed": return "bg-red-500";
      case "warning": return "bg-amber-500";
      default: return "bg-gray-500";
    }
  };

  return (
    <div className="p-3 sm:p-6 lg:p-8">
      <AnimatedPage>
        <DashboardHeader
          title="Audit Tools"
          subtitle="Logs de sincronização, erros e liberações sensíveis"
        />

        <Tabs defaultValue="system" className="mt-4">
          <TabsList className="mb-6 bg-secondary/50 border border-border">
            <TabsTrigger value="system" className="gap-2"><Activity className="w-4 h-4"/> Atividade do Sistema</TabsTrigger>
            <TabsTrigger value="pdv" className="gap-2"><ShieldCheck className="w-4 h-4"/> Liberações de Desconto PDV</TabsTrigger>
          </TabsList>

          <TabsContent value="system">
            <div className="grid grid-cols-1 md:grid-cols-3 gap-4 mb-6">
              <Card>
                <CardHeader>
                  <CardTitle className="text-sm">Total de Eventos</CardTitle>
                </CardHeader>
                <CardContent>
                  <div className="text-3xl font-bold">{logs.length}</div>
                  <p className="text-xs text-muted-foreground mt-1">Últimas 20 entradas</p>
                </CardContent>
              </Card>
              <Card>
                <CardHeader>
                  <CardTitle className="text-sm">Eventos de Sucesso</CardTitle>
                </CardHeader>
                <CardContent>
                  <div className="text-3xl font-bold text-green-600">
                    {logs.filter(l => l.status === "success").length}
                  </div>
                  <p className="text-xs text-muted-foreground mt-1">Completados</p>
                </CardContent>
              </Card>
              <Card>
                <CardHeader>
                  <CardTitle className="text-sm">Falhas</CardTitle>
                </CardHeader>
                <CardContent>
                  <div className="text-3xl font-bold text-red-600">
                    {logs.filter(l => l.status === "failed").length}
                  </div>
                  <p className="text-xs text-muted-foreground mt-1">Requerem atenção</p>
                </CardContent>
              </Card>
            </div>

            <div className="space-y-4">
              <h3 className="text-lg font-bold">Logs Recentes</h3>
              <div className="space-y-3">
                {loading ? (
                  <div className="flex justify-center py-8">
                    <Loader2 className="animate-spin w-6 h-6" />
                  </div>
                ) : logs.length === 0 ? (
                  <div className="text-center py-8 text-muted-foreground">
                    <FileText className="w-12 h-12 mx-auto mb-2 opacity-50" />
                    <p>Nenhum registro encontrado</p>
                  </div>
                ) : (
                  logs.map((log) => (
                    <AnimatedCard key={log.id} className="p-4">
                      <div className="flex items-start justify-between">
                        <div className="flex-1">
                          <div className="flex items-center gap-2 mb-2">
                            <Badge className={getStatusColor(log.status)}>
                              {log.status === "success" ? "Sucesso" : log.status === "failed" ? "Falha" : "Aviso"}
                            </Badge>
                            <span className="text-xs font-mono text-muted-foreground">
                              {new Date(log.created_at).toLocaleString("pt-BR")}
                            </span>
                          </div>
                          <p className="font-semibold text-sm mb-1">{log.event_type}</p>
                          <p className="text-xs text-muted-foreground">{log.details}</p>
                          {log.user && (
                            <p className="text-[10px] text-muted-foreground mt-2">
                              Usuario: {log.user}
                            </p>
                          )}
                        </div>
                        <Activity className="w-5 h-5 text-muted-foreground ml-4 flex-shrink-0" />
                      </div>
                    </AnimatedCard>
                  ))
                )}
              </div>
            </div>
          </TabsContent>

          <TabsContent value="pdv">
            <div className="space-y-4">
              <h3 className="text-lg font-bold">Histórico de Liberações no PDV</h3>
              <p className="text-sm text-muted-foreground">
                Registro de todas as vendas que necessitaram de autorização de um administrador por quebra da margem mínima.
              </p>
              
              <div className="space-y-3 mt-4">
                {loading ? (
                  <div className="flex justify-center py-8">
                    <Loader2 className="animate-spin w-6 h-6" />
                  </div>
                ) : discountLogs.length === 0 ? (
                  <div className="text-center py-8 text-muted-foreground border rounded-lg border-dashed">
                    <ShieldCheck className="w-12 h-12 mx-auto mb-2 opacity-20" />
                    <p>Nenhuma liberação de desconto registrada.</p>
                  </div>
                ) : (
                  discountLogs.map((log) => (
                    <AnimatedCard key={log.id} className="p-4">
                      <div className="flex items-start justify-between">
                        <div className="flex-1">
                          <div className="flex items-center gap-2 mb-2">
                            <Badge variant="outline" className="bg-amber-500/10 text-amber-500 border-amber-500/20">
                              {log.status === "approved" ? "AUTORIZADO" : log.status}
                            </Badge>
                            <span className="text-xs font-mono text-muted-foreground">
                              {new Date(log.created_at).toLocaleString("pt-BR")}
                            </span>
                          </div>
                          <div className="grid grid-cols-2 gap-4 mt-3">
                            <div>
                              <p className="text-[10px] text-muted-foreground uppercase tracking-widest">Solicitante</p>
                              <p className="text-xs font-semibold">{log.requested_by_email}</p>
                            </div>
                            <div>
                              <p className="text-[10px] text-muted-foreground uppercase tracking-widest">Autorizador</p>
                              <p className="text-xs font-semibold">{log.authorized_by_email}</p>
                            </div>
                            <div>
                              <p className="text-[10px] text-muted-foreground uppercase tracking-widest">Valor Solicitado</p>
                              <p className="text-sm font-bold text-destructive">
                                R$ {Number(log.discounted_price).toFixed(2)}
                              </p>
                            </div>
                            <div>
                              <p className="text-[10px] text-muted-foreground uppercase tracking-widest">SKU(s) Afetado(s)</p>
                              <p className="text-xs font-mono">{log.sku || "N/A"}</p>
                            </div>
                          </div>
                        </div>
                      </div>
                    </AnimatedCard>
                  ))
                )}
              </div>
            </div>
          </TabsContent>
        </Tabs>
      </AnimatedPage>
    </div>
  );
};

export default AuditToolsPage;
