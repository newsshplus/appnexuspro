import { useState, useEffect } from "react";
import { useNavigate } from "react-router-dom";
import { supabase } from "@/integrations/supabase/client";
import { useFeatureFlags } from "@/hooks/useFeatureFlags";
import { AnimatedPage, AnimatedCard } from "@/components/AnimatedComponents";
import { DashboardHeader } from "@/components/DashboardHeader";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Loader2, Activity, Clock, AlertCircle, FileText, ShieldCheck, DollarSign, User, Tag } from "lucide-react";
import { toast } from "sonner";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";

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
  authorized_at: string | null;
  requested_by_email: string;
  authorized_by_email: string;
  sku: string | null;
  original_price: number;
  discounted_price: number;
  discount_percentage: number | null;
  status: string;
}

const AuditToolsPage = () => {
  const navigate = useNavigate();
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
          .select("id, action, details, created_at, page")
          .order("created_at", { ascending: false })
          .limit(20);

        const mappedLogs: AuditLog[] = (data || []).map((d: any) => ({
          id: d.id,
          event_type: d.action || "unknown",
          status: "success",
          details: d.details || "",
          created_at: d.created_at,
          user: d.page || "",
        }));
        setLogs(mappedLogs);

        // Load discount authorizations with profile join for emails
        const { data: dLogs } = await supabase
          .from("pdv_discount_authorizations")
          .select(`
            id, created_at, authorized_at, sku, original_price, discounted_price, discount_percentage, status,
            requested_by, authorized_by
          `)
          .order("created_at", { ascending: false })
          .limit(50);

        if (dLogs && dLogs.length > 0) {
          // Collect unique user IDs to fetch emails
          const userIds = new Set<string>();
          dLogs.forEach((d: any) => {
            if (d.requested_by) userIds.add(d.requested_by);
            if (d.authorized_by) userIds.add(d.authorized_by);
          });

          const { data: profiles } = await supabase
            .from("profiles")
            .select("id, email, display_name")
            .in("id", Array.from(userIds));

          const profileMap = new Map<string, { email: string; display_name: string | null }>();
          (profiles || []).forEach((p: any) => {
            profileMap.set(p.id, { email: p.email || "Desconhecido", display_name: p.display_name });
          });

          setDiscountLogs(dLogs.map((d: any) => {
            const requester = profileMap.get(d.requested_by);
            const authorizer = profileMap.get(d.authorized_by);
            return {
              id: d.id,
              created_at: d.created_at,
              authorized_at: d.authorized_at,
              sku: d.sku || null,
              original_price: Number(d.original_price || 0),
              discounted_price: Number(d.discounted_price || 0),
              discount_percentage: d.discount_percentage != null ? Number(d.discount_percentage) : null,
              status: d.status || "pending",
              requested_by_email: requester?.display_name || requester?.email || "Desconhecido",
              authorized_by_email: authorizer?.display_name || authorizer?.email || "Desconhecido",
            };
          }));
        } else {
          setDiscountLogs([]);
        }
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
            <Button onClick={() => navigate("/conta?tab=configuracoes")}>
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

  const discountStats = {
    total: discountLogs.length,
    approved: discountLogs.filter(l => l.status === "approved").length,
    pending: discountLogs.filter(l => l.status === "pending").length,
    totalDiscountValue: discountLogs
      .filter(l => l.status === "approved")
      .reduce((acc, l) => acc + (l.original_price - l.discounted_price), 0),
  };

  return (
    <div className="p-3 sm:p-6 lg:p-8">
      <AnimatedPage>
        <DashboardHeader
          title="Audit Tools"
          subtitle="Logs de sincronização, erros e liberações sensíveis"
        />

        <Tabs defaultValue="pdv" className="mt-4">
          <TabsList className="mb-6 bg-secondary/50 border border-border">
            <TabsTrigger value="pdv" className="gap-2"><ShieldCheck className="w-4 h-4"/> Liberações de Desconto PDV</TabsTrigger>
            <TabsTrigger value="system" className="gap-2"><Activity className="w-4 h-4"/> Atividade do Sistema</TabsTrigger>
          </TabsList>

          <TabsContent value="pdv">
            {/* Discount Stats Cards */}
            <div className="grid grid-cols-1 md:grid-cols-4 gap-4 mb-6">
              <Card>
                <CardHeader className="pb-2">
                  <CardTitle className="text-sm flex items-center gap-2"><ShieldCheck className="w-4 h-4 text-primary" /> Total de Liberações</CardTitle>
                </CardHeader>
                <CardContent>
                  <div className="text-3xl font-bold">{discountStats.total}</div>
                  <p className="text-xs text-muted-foreground mt-1">Últimas 50 entradas</p>
                </CardContent>
              </Card>
              <Card>
                <CardHeader className="pb-2">
                  <CardTitle className="text-sm flex items-center gap-2"><Activity className="w-4 h-4 text-emerald-500" /> Autorizados</CardTitle>
                </CardHeader>
                <CardContent>
                  <div className="text-3xl font-bold text-emerald-600">{discountStats.approved}</div>
                  <p className="text-xs text-muted-foreground mt-1">Descontos aprovados</p>
                </CardContent>
              </Card>
              <Card>
                <CardHeader className="pb-2">
                  <CardTitle className="text-sm flex items-center gap-2"><Clock className="w-4 h-4 text-amber-500" /> Pendentes</CardTitle>
                </CardHeader>
                <CardContent>
                  <div className="text-3xl font-bold text-amber-600">{discountStats.pending}</div>
                  <p className="text-xs text-muted-foreground mt-1">Aguardando aprovação</p>
                </CardContent>
              </Card>
              <Card>
                <CardHeader className="pb-2">
                  <CardTitle className="text-sm flex items-center gap-2"><DollarSign className="w-4 h-4 text-red-500" /> Total Descontado</CardTitle>
                </CardHeader>
                <CardContent>
                  <div className="text-3xl font-bold text-red-600">
                    {discountStats.totalDiscountValue.toLocaleString("pt-BR", { style: "currency", currency: "BRL" })}
                  </div>
                  <p className="text-xs text-muted-foreground mt-1">Valor total de descontos aprovados</p>
                </CardContent>
              </Card>
            </div>

            <div className="space-y-4">
              <h3 className="text-lg font-bold">Histórico de Liberações no PDV</h3>
              <p className="text-sm text-muted-foreground">
                Registro de todas as vendas que necessitaram de autorização de um administrador por quebra da margem mínima.
              </p>
              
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
                <div className="border rounded-lg overflow-hidden">
                  <Table>
                    <TableHeader>
                      <TableRow className="bg-secondary/30">
                        <TableHead className="text-[10px] font-mono uppercase">Data/Hora</TableHead>
                        <TableHead className="text-[10px] font-mono uppercase">Status</TableHead>
                        <TableHead className="text-[10px] font-mono uppercase">
                          <span className="flex items-center gap-1"><User className="w-3 h-3" /> Solicitante</span>
                        </TableHead>
                        <TableHead className="text-[10px] font-mono uppercase">
                          <span className="flex items-center gap-1"><ShieldCheck className="w-3 h-3" /> Autorizador</span>
                        </TableHead>
                        <TableHead className="text-[10px] font-mono uppercase">
                          <span className="flex items-center gap-1"><Tag className="w-3 h-3" /> SKU</span>
                        </TableHead>
                        <TableHead className="text-[10px] font-mono uppercase text-right">Preço Original</TableHead>
                        <TableHead className="text-[10px] font-mono uppercase text-right">Preço c/ Desconto</TableHead>
                        <TableHead className="text-[10px] font-mono uppercase text-right">Desconto</TableHead>
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {discountLogs.map((log) => {
                        const discountVal = log.original_price - log.discounted_price;
                        const discountPct = log.discount_percentage != null
                          ? log.discount_percentage
                          : (log.original_price > 0 ? ((discountVal / log.original_price) * 100) : 0);
                        
                        return (
                          <TableRow key={log.id} className="hover:bg-secondary/20">
                            <TableCell className="text-xs font-mono text-muted-foreground">
                              <div>{new Date(log.created_at).toLocaleDateString("pt-BR")}</div>
                              <div className="text-[10px]">{new Date(log.created_at).toLocaleTimeString("pt-BR")}</div>
                            </TableCell>
                            <TableCell>
                              <Badge 
                                variant="outline" 
                                className={`text-[9px] ${
                                  log.status === "approved" 
                                    ? "bg-emerald-500/10 text-emerald-500 border-emerald-500/20" 
                                    : log.status === "pending"
                                      ? "bg-amber-500/10 text-amber-500 border-amber-500/20"
                                      : "bg-red-500/10 text-red-500 border-red-500/20"
                                }`}
                              >
                                {log.status === "approved" ? "AUTORIZADO" : log.status === "pending" ? "PENDENTE" : log.status.toUpperCase()}
                              </Badge>
                            </TableCell>
                            <TableCell className="text-xs font-semibold">{log.requested_by_email}</TableCell>
                            <TableCell className="text-xs font-semibold">
                              {log.status === "approved" ? log.authorized_by_email : <span className="text-muted-foreground italic">—</span>}
                            </TableCell>
                            <TableCell className="text-xs font-mono text-primary">{log.sku || "N/A"}</TableCell>
                            <TableCell className="text-xs font-mono text-right">
                              {log.original_price.toLocaleString("pt-BR", { style: "currency", currency: "BRL" })}
                            </TableCell>
                            <TableCell className="text-xs font-mono text-right font-bold text-destructive">
                              {log.discounted_price.toLocaleString("pt-BR", { style: "currency", currency: "BRL" })}
                            </TableCell>
                            <TableCell className="text-xs font-mono text-right">
                              <div className="text-destructive font-bold">
                                -{discountVal.toLocaleString("pt-BR", { style: "currency", currency: "BRL" })}
                              </div>
                              <div className="text-[10px] text-muted-foreground">
                                ({discountPct.toFixed(1)}%)
                              </div>
                            </TableCell>
                          </TableRow>
                        );
                      })}
                    </TableBody>
                  </Table>
                </div>
              )}
            </div>
          </TabsContent>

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
                              Página: {log.user}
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
        </Tabs>
      </AnimatedPage>
    </div>
  );
};

export default AuditToolsPage;
