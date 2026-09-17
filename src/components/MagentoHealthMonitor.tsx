import { useEffect, useState } from "react";
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from "@/components/ui/card";
import { supabase } from "@/integrations/supabase/client";
import { Activity, ServerCrash, Clock, ListOrdered, Loader2, CheckCircle2, AlertTriangle } from "lucide-react";
import { ScrollArea } from "@/components/ui/scroll-area";
import { Badge } from "@/components/ui/badge";

export function MagentoHealthMonitor() {
  const [loading, setLoading] = useState(true);
  const [healthLogs, setHealthLogs] = useState<any[]>([]);
  const [queue, setQueue] = useState<any[]>([]);
  const [stats, setStats] = useState({ avgLatency: 0, errorRate: 0, queueLength: 0 });

  useEffect(() => {
    const fetchHealth = async () => {
      try {
        // Busca logs de saúde da API
        const { data: logs } = await supabase
          .from("magento_api_health_logs" as any)
          .select("*")
          .order("created_at", { ascending: false })
          .limit(50);
        
        const healthData = logs || [];
        setHealthLogs(healthData);
        
        // Busca fila de pedidos Magento do PDV
        const { data: qData } = await supabase
          .from("pdv_orders_magento_queue")
          .select("*")
          .eq("status", "pending");
          
        const queueData = qData || [];
        setQueue(queueData);
        
        // Calcula stats
        const avgLat = healthData.length > 0 
          ? healthData.reduce((acc, l) => acc + (l.response_time_ms || 0), 0) / healthData.length 
          : 0;
          
        const errors = healthData.filter(l => l.status_code >= 400).length;
        const errRate = healthData.length > 0 ? (errors / healthData.length) * 100 : 0;
        
        setStats({
          avgLatency: Math.round(avgLat),
          errorRate: Math.round(errRate),
          queueLength: queueData.length
        });
        
      } catch (err) {
        console.error("Error fetching health:", err);
      } finally {
        setLoading(false);
      }
    };
    
    fetchHealth();
    const interval = setInterval(fetchHealth, 30000);
    return () => clearInterval(interval);
  }, []);

  if (loading) {
    return <div className="flex justify-center p-10"><Loader2 className="w-6 h-6 animate-spin" /></div>;
  }

  return (
    <div className="space-y-6 animate-in fade-in">
      <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
        <Card>
          <CardContent className="pt-6 flex items-center justify-between">
            <div>
              <p className="text-[10px] font-mono uppercase text-muted-foreground mb-1">Latência Média</p>
              <p className="text-2xl font-bold flex items-end gap-1">
                {stats.avgLatency} <span className="text-sm font-normal text-muted-foreground mb-1">ms</span>
              </p>
            </div>
            <Clock className={`w-8 h-8 ${stats.avgLatency > 1000 ? 'text-amber-500' : 'text-emerald-500'}`} />
          </CardContent>
        </Card>
        <Card>
          <CardContent className="pt-6 flex items-center justify-between">
            <div>
              <p className="text-[10px] font-mono uppercase text-muted-foreground mb-1">Taxa de Erro (API)</p>
              <p className="text-2xl font-bold flex items-end gap-1">
                {stats.errorRate}% 
              </p>
            </div>
            <ServerCrash className={`w-8 h-8 ${stats.errorRate > 5 ? 'text-destructive' : 'text-emerald-500'}`} />
          </CardContent>
        </Card>
        <Card>
          <CardContent className="pt-6 flex items-center justify-between">
            <div>
              <p className="text-[10px] font-mono uppercase text-muted-foreground mb-1">Fila Sincronização</p>
              <p className="text-2xl font-bold flex items-end gap-1">
                {stats.queueLength} <span className="text-sm font-normal text-muted-foreground mb-1">pedidos</span>
              </p>
            </div>
            <ListOrdered className="w-8 h-8 text-primary" />
          </CardContent>
        </Card>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <Card>
          <CardHeader>
            <CardTitle className="text-sm flex items-center gap-2">
              <Activity className="w-4 h-4" /> Health Logs (REST API)
            </CardTitle>
            <CardDescription>Últimas chamadas de integração</CardDescription>
          </CardHeader>
          <CardContent>
            <ScrollArea className="h-[300px]">
              <div className="space-y-2">
                {healthLogs.length === 0 ? (
                  <p className="text-xs text-muted-foreground text-center py-4">Sem logs de API registrados ainda.</p>
                ) : (
                  healthLogs.map((log) => (
                    <div key={log.id} className="flex items-center justify-between p-2 border-b border-border/50 hover:bg-secondary/20">
                      <div className="flex flex-col">
                        <span className="text-xs font-mono font-bold truncate max-w-[200px]">{log.endpoint}</span>
                        <span className="text-[9px] text-muted-foreground">{new Date(log.created_at).toLocaleString('pt-BR')}</span>
                      </div>
                      <div className="flex items-center gap-3">
                        <span className="text-xs font-mono">{log.response_time_ms}ms</span>
                        <Badge variant={log.status_code >= 400 ? "destructive" : "outline"} className="text-[10px]">
                          {log.status_code}
                        </Badge>
                      </div>
                    </div>
                  ))
                )}
              </div>
            </ScrollArea>
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle className="text-sm flex items-center gap-2">
              <ListOrdered className="w-4 h-4" /> Fila PDV → Magento
            </CardTitle>
            <CardDescription>Pedidos aguardando envio ao e-commerce</CardDescription>
          </CardHeader>
          <CardContent>
            <ScrollArea className="h-[300px]">
              <div className="space-y-2">
                {queue.length === 0 ? (
                  <div className="flex flex-col items-center justify-center py-10 text-muted-foreground">
                    <CheckCircle2 className="w-8 h-8 mb-2 opacity-50 text-emerald-500" />
                    <p className="text-xs">Nenhum pedido na fila.</p>
                  </div>
                ) : (
                  queue.map((q) => (
                    <div key={q.id} className="flex items-center justify-between p-2 border rounded-lg bg-secondary/10">
                      <div className="flex flex-col">
                        <span className="text-xs font-bold">Pedido #{q.pdv_pedido_id}</span>
                        <span className="text-[9px] text-muted-foreground">Criado em {new Date(q.created_at).toLocaleString('pt-BR')}</span>
                      </div>
                      <Badge variant="secondary" className="text-[10px] animate-pulse">
                        Aguardando Sync
                      </Badge>
                    </div>
                  ))
                )}
              </div>
            </ScrollArea>
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
