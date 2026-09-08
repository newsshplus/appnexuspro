import { useState, useEffect } from "react";
import { supabase } from "@/integrations/supabase/client";
import { useFeatureFlags } from "@/hooks/useFeatureFlags";
import { AnimatedPage, AnimatedCard } from "@/components/AnimatedComponents";
import { DashboardHeader } from "@/components/DashboardHeader";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Loader2, TrendingUp, TrendingDown, Activity, PieChart, DollarSign, BarChart3 } from "lucide-react";
import { toast } from "sonner";

const AIInsightsPage = () => {
  const { isEnabled, loading: flagsLoading } = useFeatureFlags();
  const [loading, setLoading] = useState(true);
  const [kpiData, setKpiData] = useState<any>(null);
  const [recommendations, setRecommendations] = useState<any[]>([]);
  const [period, setPeriod] = useState<"7d" | "30d" | "60d">("30d");

  useEffect(() => {
    const loadData = async () => {
      if (!isEnabled("enable_ai_insights")) return;
      setLoading(true);
      try {
        // Carregar KPIs simulados (substituir por chamada real quando disponível)
        setKpiData({
          totalSales: 125430,
          growth: 8.5,
          avgTicket: 245,
          conversionRate: 3.2,
          activeCustomers: 892,
        });
        setRecommendations([
          { type: "up", title: "Aumentar promoções em categorias com baixa saída", desc: "NCM 2201 e 2202 com estoque > 45 dias", confidence: 92 },
          { type: "flat", title: "Monitorar estoque de produtos importados", desc: "Câmbio EUR/BRL em 6,30 pode impactar margens", confidence: 78 },
          { type: "down", title: "Revisar comissão vendedores Start", desc: "Baixo atendimento de meta nos últimos 15 dias", confidence: 85 },
        ]);
      } catch (e: any) {
        toast.error("Erro ao carregar insights: " + e.message);
      } finally {
        setLoading(false);
      }
    };
    loadData();
  }, [isEnabled, period]);

  if (flagsLoading) return <div className="p-8"><Loader2 className="animate-spin" /></div>;

  if (!isEnabled("enable_ai_insights")) {
    return (
      <div className="p-8">
        <AnimatedPage>
          <DashboardHeader title="AI Insights" subtitle="Painel avançado de IA bloqueado" />
          <AnimatedCard className="p-8 max-w-lg mx-auto text-center">
            <Activity className="w-16 h-16 mx-auto text-muted-foreground mb-4" />
            <h2 className="text-xl font-bold mb-2">Feature Flag Desativada</h2>
            <p className="text-muted-foreground mb-6">
              O módulo AI Insights precisa ser ativado pelo Admin nas Configurações → Feature Flags.
            </p>
            <Button onClick={() => window.location.href = "/configuracoes?tab=feature-flags"}>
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
          title="AI Insights"
          subtitle="KPIs avançados e recomendações automatizadas pela IA"
        />

        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-4 mb-6">
          <Card>
            <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
              <CardTitle className="text-sm font-medium">Vendas Totais</CardTitle>
              <DollarSign className="h-4 w-4 text-muted-foreground" />
            </CardHeader>
            <CardContent>
              <div className="text-2xl font-bold">R$ {kpiData?.totalSales.toLocaleString("pt-BR")}</div>
              <p className="text-xs text-muted-foreground mt-1">
                {period === "7d" ? "Últimos 7 dias" : period === "30d" ? "Últimos 30 dias" : "Últimos 60 dias"}
              </p>
            </CardContent>
          </Card>

          <Card>
            <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
              <CardTitle className="text-sm font-medium">Crescimento</CardTitle>
              <TrendingUp className="h-4 w-4 text-muted-foreground" />
            </CardHeader>
            <CardContent>
              <div className={`text-2xl font-bold ${kpiData?.growth! >= 0 ? "text-green-600" : "text-red-600"}`}>
                {kpiData?.growth! >= 0 ? "+" : ""}{kpiData?.growth}%
              </div>
              <p className="text-xs text-muted-foreground mt-1">vs período anterior</p>
            </CardContent>
          </Card>

          <Card>
            <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
              <CardTitle className="text-sm font-medium">Ticket Médio</CardTitle>
              <Activity className="h-4 w-4 text-muted-foreground" />
            </CardHeader>
            <CardContent>
              <div className="text-2xl font-bold">R$ {kpiData?.avgTicket}</div>
              <p className="text-xs text-muted-foreground mt-1">por pedido</p>
            </CardContent>
          </Card>

          <Card>
            <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
              <CardTitle className="text-sm font-medium">Conversão</CardTitle>
              <PieChart className="h-4 w-4 text-muted-foreground" />
            </CardHeader>
            <CardContent>
              <div className="text-2xl font-bold">{kpiData?.conversionRate}%</div>
              <p className="text-xs text-muted-foreground mt-1">visitantes → compradores</p>
            </CardContent>
          </Card>
        </div>

        <div className="space-y-6">
          <h3 className="text-lg font-bold">Recomendações IA</h3>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {recommendations.map((rec, idx) => (
              <AnimatedCard key={idx} className={`p-4 border-l-4 ${rec.type === "up" ? "border-l-green-500/30" : rec.type === "down" ? "border-l-red-500/30" : "border-l-gray-500/30"}`}>
                <div className="flex items-center justify-between mb-2">
                  <CardTitle className="text-sm">{rec.title}</CardTitle>
                  <Badge>{rec.confidence}% confiança</Badge>
                </div>
                <p className="text-xs text-muted-foreground">{rec.desc}</p>
                <Button variant="outline" size="sm" className="mt-3 w-full text-xs">
                  Ver Detalhes
                </Button>
              </AnimatedCard>
            ))}
          </div>
        </div>
      </AnimatedPage>
    </div>
  );
};

export default AIInsightsPage;
