import { useState, useEffect, useMemo } from "react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Lightbulb, TrendingUp, TrendingDown, AlertTriangle, CheckCircle2, Target, Sparkles, Loader2 } from "lucide-react";
import { cn } from "@/lib/utils";

interface Insight {
  id: string;
  type: "opportunity" | "warning" | "success" | "info";
  icon: typeof Lightbulb;
  title: string;
  message: string;
  action?: string;
  value?: number;
}

interface SmartInsightsProps {
  salesData?: any[];
  goals?: Array<{ vendedor: string; meta_valor: number; realizado: number }>;
  className?: string;
}

export function SmartInsights({ salesData = [], goals = [], className }: SmartInsightsProps) {
  const [loading, setLoading] = useState(false);

  const insights = useMemo<Insight[]>(() => {
    const result: Insight[] = [];

    // Insight 1: Análise de performance geral
    if (salesData.length > 0) {
      const total = salesData.reduce((acc, s) => acc + (s.valor_total || 0), 0);
      const byStatus = salesData.reduce((acc: Record<string, number>, s) => {
        acc[s.status] = (acc[s.status] || 0) + 1;
        return acc;
      }, {});

      const cancelados = byStatus["Cancelada"] || 0;
      const faturados = byStatus["Faturada"] || 0;
      const taxaCancelamento = salesData.length > 0 ? (cancelados / salesData.length) * 100 : 0;

      if (taxaCancelamento > 15) {
        result.push({
          id: "cancel-alert",
          type: "warning",
          icon: AlertTriangle,
          title: "Taxa de cancelamento alta",
          message: `${taxaCancelamento.toFixed(1)}% das vendas foram canceladas. Ideal manter abaixo de 10%.`,
          value: taxaCancelamento,
        });
      } else if (taxaCancelamento < 5 && salesData.length > 50) {
        result.push({
          id: "cancel-good",
          type: "success",
          icon: CheckCircle2,
          title: "Excelente taxa de cancelamento",
          message: `Apenas ${taxaCancelamento.toFixed(1)}% de cancelamento. Performance acima da média.`,
          value: taxaCancelamento,
        });
      }

      // Insight 2: Canal com mais vendas
      const byCanal = salesData.reduce((acc: Record<string, number>, s) => {
        const canal = s.canal || "Outros";
        acc[canal] = (acc[canal] || 0) + (s.valor_total || 0);
        return acc;
      }, {});

      const channelEntries = Object.entries(byCanal) as Array<[string, number]>;
      const topCanal = channelEntries.sort((a, b) => b[1] - a[1])[0];
      if (topCanal) {
        const pct = (topCanal[1] / total) * 100;
        if (pct > 40) {
          result.push({
            id: "canal-dominance",
            type: "info",
            icon: TrendingUp,
            title: `${topCanal[0]} domina as vendas`,
            message: `Representa ${pct.toFixed(0)}% do faturamento total. Considere diversificar canais.`,
            value: pct,
          });
        }
      }
    }

    // Insight 3: Vendedores próximos da meta
    if (goals.length > 0) {
      const closeToGoal = goals.filter(g => {
        const pct = g.meta_valor > 0 ? (g.realizado / g.meta_valor) * 100 : 0;
        return pct >= 80 && pct < 100;
      });

      if (closeToGoal.length > 0) {
        result.push({
          id: "near-goal",
          type: "opportunity",
          icon: Target,
          title: `${closeToGoal.length} vendedor(es) perto da meta`,
          message: `${closeToGoal.map(g => g.vendedor).slice(0, 3).join(", ")} estão acima de 80% da meta. Empurrão final pode render resultados!`,
          value: closeToGoal.length,
        });
      }

      // Vendedores que superaram
      const beatGoal = goals.filter(g => g.meta_valor > 0 && g.realizado >= g.meta_valor);
      if (beatGoal.length > 0) {
        result.push({
          id: "beat-goal",
          type: "success",
          icon: CheckCircle2,
          title: `${beatGoal.length} vendedor(es) bateram a meta!`,
          message: `${beatGoal.map(g => g.vendedor).slice(0, 3).join(", ")} já garantiram a meta. Parabéns!`,
          value: beatGoal.length,
        });
      }

      // Vendedores abaixo do esperado
      const belowGoal = goals.filter(g => {
        const pct = g.meta_valor > 0 ? (g.realizado / g.meta_valor) * 100 : 0;
        return pct < 50 && pct > 0;
      });

      if (belowGoal.length > 0) {
        result.push({
          id: "below-goal",
          type: "warning",
          icon: TrendingDown,
          title: "Atenção: vendedores abaixo de 50%",
          message: `${belowGoal.map(g => g.vendedor).slice(0, 3).join(", ")} precisam de suporte urgente.`,
          value: belowGoal.length,
        });
      }
    }

    return result.slice(0, 5);
  }, [salesData, goals]);

  const typeConfig = {
    opportunity: { color: "text-primary", bg: "bg-primary/10", border: "border-primary/20" },
    warning: { color: "text-destructive", bg: "bg-destructive/10", border: "border-destructive/20" },
    success: { color: "text-chart-up", bg: "bg-chart-up/10", border: "border-chart-up/20" },
    info: { color: "text-muted-foreground", bg: "bg-muted/30", border: "border-border" },
  };

  return (
    <Card className={cn("border-border/60 shadow-soft animate-fade-in", className)}>
      <CardHeader className="pb-3">
        <CardTitle className="text-base flex items-center gap-2">
          <Sparkles className="w-4 h-4 text-primary" />
          Insights Inteligentes
          <span className="text-xs font-normal text-muted-foreground ml-2">
            {insights.length} descoberta{insights.length !== 1 ? "s" : ""}
          </span>
        </CardTitle>
      </CardHeader>
      <CardContent className="space-y-2">
        {loading ? (
          <div className="flex items-center justify-center py-6 text-muted-foreground">
            <Loader2 className="w-5 h-5 animate-spin mr-2" />
            Analisando dados...
          </div>
        ) : insights.length === 0 ? (
          <div className="text-center py-6 text-sm text-muted-foreground">
            <Lightbulb className="w-8 h-8 mx-auto mb-2 opacity-50" />
            Nenhum insight disponível ainda. Importe mais dados para receber análises.
          </div>
        ) : (
          insights.map((insight, idx) => {
            const config = typeConfig[insight.type];
            const Icon = insight.icon;
            return (
              <div
                key={insight.id}
                className={cn(
                  "flex items-start gap-3 p-3 rounded-lg border transition-all duration-200 hover:shadow-sm animate-fade-in-up",
                  config.bg,
                  config.border
                )}
                style={{ animationDelay: `${idx * 0.05}s` }}
              >
                <Icon className={cn("w-5 h-5 mt-0.5 shrink-0", config.color)} />
                <div className="flex-1 min-w-0">
                  <p className="text-sm font-semibold">{insight.title}</p>
                  <p className="text-xs text-muted-foreground mt-0.5">{insight.message}</p>
                </div>
                {insight.value !== undefined && (
                  <span className={cn("text-sm font-mono font-bold shrink-0", config.color)}>
                    {insight.type === "warning" || insight.type === "info" ? `${insight.value.toFixed(0)}%` : insight.value}
                  </span>
                )}
              </div>
            );
          })
        )}
      </CardContent>
    </Card>
  );
}

export default SmartInsights;
