import { useState, useEffect } from "react";
import { useNavigate } from "react-router-dom";
import { supabase } from "@/integrations/supabase/client";
import { useFeatureFlags } from "@/hooks/useFeatureFlags";
import { AnimatedPage, AnimatedCard } from "@/components/AnimatedComponents";
import { DashboardHeader } from "@/components/DashboardHeader";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Loader2, MessageSquare, Bell, CheckCircle, XCircle, Clock } from "lucide-react";
import { toast } from "sonner";

const WhatsAppPage = () => {
  const navigate = useNavigate();
  const { isEnabled, loading: flagsLoading } = useFeatureFlags();
  const [loading, setLoading] = useState(true);
  const [inbox, setInbox] = useState<any>(null);

  useEffect(() => {
    const loadStatus = async () => {
      if (!isEnabled("enable_whatsapp_integration")) return;
      try {
        const { data } = await (supabase as any)
          .from("whatsapp_inboxes")
          .select("*")
          .limit(1)
          .maybeSingle();
        setInbox(data);
      } catch (e: any) {
        toast.error("Erro ao carregar status: " + e.message);
      } finally {
        setLoading(false);
      }
    };
    loadStatus();
  }, [isEnabled]);

  if (flagsLoading) return <div className="p-8"><Loader2 className="animate-spin" /></div>;

  if (!isEnabled("enable_whatsapp_integration")) {
    return (
      <div className="p-8">
        <AnimatedPage>
          <DashboardHeader title="WhatsApp Integration" subtitle="Canal de mensagens bloqueado" />
          <AnimatedCard className="p-8 max-w-lg mx-auto text-center">
            <MessageSquare className="w-16 h-16 mx-auto text-muted-foreground mb-4" />
            <h2 className="text-xl font-bold mb-2">Feature Flag Desativada</h2>
            <p className="text-muted-foreground mb-6">
              O WhatsApp Integration precisa ser ativado pelo Admin nas Configurações → Feature Flags.
            </p>
            <Button onClick={() => navigate("/admin?tab=configuracoes")}>
              Ativar Agora
            </Button>
          </AnimatedCard>
        </AnimatedPage>
      </div>
    );
  }

  return (
    <div className="p-3 sm:p-6 lg:p-8">
      <AnimatedPage>
        <DashboardHeader
          title="WhatsApp Integration"
          subtitle="Conexão Evolution API e status dos canais"
        />

        <div className="grid grid-cols-1 md:grid-cols-2 gap-4 mb-6">
          <Card>
            <CardHeader>
              <CardTitle>Status da Conexão</CardTitle>
            </CardHeader>
            <CardContent className="space-y-4">
              {inbox ? (
                <>
                  <div className="flex items-center justify-between p-3 rounded-lg bg-secondary/50">
                    <span className="text-sm">Status</span>
                    <Badge className={inbox.status === "connected" ? "bg-green-500" : "bg-red-500"}>
                      {inbox.status === "connected" ? "Conectado" : "Desconectado"}
                    </Badge>
                  </div>
                  <div className="flex items-center justify-between p-3 rounded-lg bg-secondary/50">
                    <span className="text-sm">Instância</span>
                    <span className="font-mono text-xs">{inbox.instance_name || "N/A"}</span>
                  </div>
                  <div className="flex items-center justify-between p-3 rounded-lg bg-secondary/50">
                    <span className="text-sm">URL API</span>
                    <span className="text-xs text-muted-foreground truncate max-w-[200px]">{inbox.evolution_url || "N/A"}</span>
                  </div>
                </>
              ) : (
                <div className="text-center py-4">
                  <XCircle className="w-8 h-8 mx-auto text-muted-foreground mb-2" />
                  <p className="text-sm text-muted-foreground">Nenhuma instância configurada</p>
                  <Button variant="outline" size="sm" className="mt-2 w-full" onClick={() => navigate("/admin?tab=integracao")}>
                    Configurar Evolution API
                  </Button>
                </div>
              )}
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle>Resumo de Mensagens</CardTitle>
            </CardHeader>
            <CardContent className="space-y-3">
              <div className="flex items-center gap-3">
                <MessageSquare className="w-5 h-5 text-primary" />
                <div>
                  <div className="text-2xl font-bold">--</div>
                  <p className="text-xs text-muted-foreground">Mensagens recebidas (hoje)</p>
                </div>
              </div>
              <div className="flex items-center gap-3">
                <Bell className="w-5 h-5 text-blue-500" />
                <div>
                  <div className="text-2xl font-bold">--</div>
                  <p className="text-xs text-muted-foreground">Notificações enviadas</p>
                </div>
              </div>
              <div className="flex items-center gap-3">
                <Clock className="w-5 h-5 text-amber-500" />
                <div>
                  <div className="text-2xl font-bold">--</div>
                  <p className="text-xs text-muted-foreground">Mensagens pendentes</p>
                </div>
              </div>
            </CardContent>
          </Card>
        </div>

        <div className="space-y-4">
          <h3 className="text-lg font-bold">Ações Rápidas</h3>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <Button variant="outline" className="h-20 flex flex-col items-center justify-center gap-2">
              <MessageSquare className="w-6 h-6" />
              <span>Enviar Notificação</span>
            </Button>
            <Button variant="outline" className="h-20 flex flex-col items-center justify-center gap-2" onClick={() => navigate("/whatsapp-inbox")}>
              <CheckCircle className="w-6 h-6" />
              <span>Abrir Caixa de Entrada</span>
            </Button>
          </div>
        </div>
      </AnimatedPage>
    </div>
  );
};

export default WhatsAppPage;
