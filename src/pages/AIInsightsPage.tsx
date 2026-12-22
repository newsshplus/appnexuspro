import { startLoading, useOnDataChanged } from "@/lib/data-refresh";
import { useCallback, useEffect, useMemo, useState } from "react";
import { useNavigate } from "react-router-dom";
import { supabase } from "@/integrations/supabase/client";
import { useFeatureFlags } from "@/hooks/useFeatureFlags";
import { AnimatedPage, AnimatedCard } from "@/components/AnimatedComponents";
import { DashboardHeader } from "@/components/DashboardHeader";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Activity, AlertCircle, ArrowDownRight, ArrowUpRight, BarChart3,
  BrainCircuit, DollarSign, Loader2, RefreshCw, ShoppingBag, Undo2,
} from "lucide-react";
import {
  Area, AreaChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis,
} from "recharts";
import { toast } from "sonner";

type Period = "7d" | "30d" | "60d" | "month";
type ComparisonMode = "previous" | "year";
type Summary = {
  faturado?: number;
  pedidos?: number;
  itens?: number;
  devolvido?: number;
  liquido?: number;
  ticket_medio?: number;
  sem_valor?: number;
};
type DailyRow = {
  dia: string;
  vendedora: string | null;
  canal: string | null;
  faturado: number | string | null;
  pedidos: number | string | null;
};
type DashboardData = {
  current: Summary;
  comparison: Summary;
  comparisonFrom: string;
  comparisonTo: string;
  daily: Array<{ dia: string; label: string; faturado: number }>;
  sellers: Array<{ name: string; faturado: number; pedidos: number }>;
  channels: Array<{ name: string; faturado: number; pedidos: number }>;
  from: string;
  to: string;
};

const db = supabase as any;

const dateKey = (date: Date) =>
  `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;

const money = (value: number) =>
  new Intl.NumberFormat("pt-BR", { style: "currency", currency: "BRL", maximumFractionDigits: 0 }).format(value || 0);

const integer = (value: number) => new Intl.NumberFormat("pt-BR").format(value || 0);

const asNumber = (value: unknown) => {
  const parsed = Number(value ?? 0);
  return Number.isFinite(parsed) ? parsed : 0;
};

function getRanges(period: Period) {
  const end = new Date();
  end.setHours(0, 0, 0, 0);
  const start = period === "month" ? new Date(end.getFullYear(), end.getMonth(), 1) : new Date(end);
  if (period !== "month") {
    const days = Number(period.replace("d", ""));
    start.setDate(start.getDate() - days + 1);
  }
  const previousEnd = new Date(start);
  previousEnd.setDate(previousEnd.getDate() - 1);
  const durationDays = Math.round((end.getTime() - start.getTime()) / 86400000) + 1;
  const previousStart = new Date(previousEnd);
  previousStart.setDate(previousStart.getDate() - durationDays + 1);
  const yearAgoStart = new Date(start);
  yearAgoStart.setFullYear(start.getFullYear() - 1);
  const yearAgoEnd = new Date(end);
  yearAgoEnd.setFullYear(end.getFullYear() - 1);
  return {
    from: dateKey(start), to: dateKey(end),
    previousFrom: dateKey(previousStart), previousTo: dateKey(previousEnd),
    yearAgoFrom: dateKey(yearAgoStart), yearAgoTo: dateKey(yearAgoEnd),
  };
}

async function fetchSummary(from: string, to: string): Promise<Summary> {
  const { data, error } = await db.rpc("fn_faturamento_resumo", {
    p_from: from,
    p_to: to,
    p_vendedor: null,
  });
  if (error) throw error;
  return (Array.isArray(data) ? data[0] : data) || {};
}

const AIInsightsPage = () => {
  const navigate = useNavigate();
  const { isEnabled, loading: flagsLoading } = useFeatureFlags();
  const [period, setPeriod] = useState<Period>("month");
  const [comparisonMode, setComparisonMode] = useState<ComparisonMode>("previous");
  const [data, setData] = useState<DashboardData | null>(null);
  const [loading, setLoading] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  const loadData = useCallback(async () => {
    if (!isEnabled("enable_ai_insights")) return;
    setLoading(startLoading());
    setErrorMessage(null);
    const ranges = getRanges(period);
    try {
      const comparisonFrom = comparisonMode === "year" ? ranges.yearAgoFrom : ranges.previousFrom;
      const comparisonTo = comparisonMode === "year" ? ranges.yearAgoTo : ranges.previousTo;
      const [current, comparison, dailyResult] = await Promise.all([
        fetchSummary(ranges.from, ranges.to),
        fetchSummary(comparisonFrom, comparisonTo),
        db.from("vw_faturamento_diario")
          .select("dia,vendedora,canal,faturado,pedidos")
          .gte("dia", ranges.from)
          .lte("dia", ranges.to)
          .order("dia", { ascending: true }),
      ]);

      if (dailyResult.error) throw dailyResult.error;
      const rows = (dailyResult.data || []) as DailyRow[];
      const byDay = new Map<string, number>();
      const bySeller = new Map<string, { faturado: number; pedidos: number }>();
      const byChannel = new Map<string, { faturado: number; pedidos: number }>();

      rows.forEach((row) => {
        const value = asNumber(row.faturado);
        const orders = asNumber(row.pedidos);
        byDay.set(row.dia, (byDay.get(row.dia) || 0) + value);

        const seller = row.vendedora?.trim() || "Sem vendedor identificado";
        const sellerTotal = bySeller.get(seller) || { faturado: 0, pedidos: 0 };
        sellerTotal.faturado += value;
        sellerTotal.pedidos += orders;
        bySeller.set(seller, sellerTotal);

        const channel = row.canal?.trim() || "Sem canal identificado";
        const channelTotal = byChannel.get(channel) || { faturado: 0, pedidos: 0 };
        channelTotal.faturado += value;
        channelTotal.pedidos += orders;
        byChannel.set(channel, channelTotal);
      });

      setData({
        current,
        comparison,
        comparisonFrom,
        comparisonTo,
        from: ranges.from,
        to: ranges.to,
        daily: Array.from(byDay.entries()).sort(([a], [b]) => a.localeCompare(b)).map(([dia, faturado]) => ({
          dia,
          label: new Date(`${dia}T12:00:00`).toLocaleDateString("pt-BR", { day: "2-digit", month: "2-digit" }),
          faturado,
        })),
        sellers: Array.from(bySeller.entries()).map(([name, values]) => ({ name, ...values })).sort((a, b) => b.faturado - a.faturado),
        channels: Array.from(byChannel.entries()).map(([name, values]) => ({ name, ...values })).sort((a, b) => b.faturado - a.faturado),
      });
    } catch (error) {
      const message = error instanceof Error ? error.message : "Não foi possível carregar os indicadores.";
      console.error("[AI Insights] Falha ao consultar dados reais:", error);
      setErrorMessage(message);
      toast.error("Não foi possível actualizar o painel de inteligência.");
    } finally {
      setLoading(false);
    }
  }, [isEnabled, period, comparisonMode]);

  useEffect(() => {
    void loadData();
  }, [loadData]);
  useOnDataChanged(loadData);

  const metrics = useMemo(() => {
    if (!data) return null;
    const currentNet = asNumber(data.current.liquido);
    const previousNet = asNumber(data.comparison.liquido);
    const change = previousNet > 0 ? ((currentNet - previousNet) / previousNet) * 100 : null;
    const refunds = asNumber(data.current.devolvido);
    const gross = asNumber(data.current.faturado);
    const insights: Array<{ title: string; description: string; kind: "positive" | "warning" | "neutral" }> = [];

    if (change !== null && change <= -5) {
      insights.push({
        title: "Faturamento líquido em queda",
        description: `O resultado está ${Math.abs(change).toFixed(1)}% abaixo de ${comparisonMode === "year" ? "o mesmo período do ano passado" : "o período anterior"}. Compare os vendedores e canais para localizar a maior diferença.`,
        kind: "warning",
      });
    } else if (change !== null && change >= 5) {
      insights.push({
        title: "Faturamento líquido em crescimento",
        description: `O resultado está ${change.toFixed(1)}% acima de ${comparisonMode === "year" ? "o mesmo período do ano passado" : "o período anterior"}. Identifique os canais e vendedores que mais contribuíram.`,
        kind: "positive",
      });
    } else {
      insights.push({
        title: "Variação sem mudança expressiva",
        description: change === null
          ? "Ainda não existe uma base de comparação com faturamento para calcular a variação."
          : "O faturamento líquido manteve-se próximo da base de comparação seleccionada.",
        kind: "neutral",
      });
    }

    if (refunds > 0 && gross > 0) {
      insights.push({
        title: "Devoluções no período",
        description: `${((refunds / gross) * 100).toFixed(1)}% do faturamento bruto está associado a devoluções. Reveja os motivos e os produtos envolvidos.`,
        kind: "warning",
      });
    }
    if (data.sellers.length > 0) {
      const leader = data.sellers[0];
      insights.push({
        title: "Maior contribuição por vendedor",
        description: `${leader.name} representa o maior faturamento entre os vendedores visíveis neste perfil: ${money(leader.faturado)}.`,
        kind: "neutral",
      });
    }
    return { change, insights };
  }, [data, comparisonMode]);

  if (flagsLoading) {
    return <div className="flex min-h-[40vh] items-center justify-center"><Loader2 className="h-7 w-7 animate-spin" /></div>;
  }

  if (!isEnabled("enable_ai_insights")) {
    return (
      <div className="p-8">
        <AnimatedPage>
          <DashboardHeader title="Inteligência comercial" subtitle="Painel de indicadores e recomendações" />
          <AnimatedCard className="mx-auto max-w-lg p-8 text-center">
            <Activity className="mx-auto mb-4 h-16 w-16 text-muted-foreground" />
            <h2 className="mb-2 text-xl font-bold">Módulo desactivado</h2>
            <p className="mb-6 text-muted-foreground">
              Active o módulo nas Configurações → Feature Flags para disponibilizar este painel.
            </p>
            <Button onClick={() => navigate("/admin?tab=configuracoes")}>Abrir configurações</Button>
          </AnimatedCard>
        </AnimatedPage>
      </div>
    );
  }

  const current = data?.current || {};
  const cards = [
    { title: "Faturamento líquido", value: money(asNumber(current.liquido)), detail: "Faturado menos devoluções", icon: DollarSign },
    { title: "Pedidos faturados", value: integer(asNumber(current.pedidos)), detail: "Pedidos distintos no período", icon: ShoppingBag },
    { title: "Ticket médio", value: money(asNumber(current.ticket_medio)), detail: "Valor médio por pedido", icon: BarChart3 },
    { title: "Devoluções", value: money(asNumber(current.devolvido)), detail: `${integer(asNumber(current.itens))} itens faturados`, icon: Undo2 },
  ];

  return (
    <div className="p-3 sm:p-6 lg:p-8">
      <AnimatedPage>
        <DashboardHeader
          title="Inteligência comercial"
          subtitle="Indicadores reais de faturamento, evolução e desempenho por vendedor e canal"
        />

        <div className="mb-5 flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap gap-2">
            {(["7d", "30d", "60d", "month"] as Period[]).map((value) => (
              <Button key={value} size="sm" variant={period === value ? "default" : "outline"} onClick={() => setPeriod(value)}>
                {value === "7d" ? "7 dias" : value === "30d" ? "30 dias" : value === "60d" ? "60 dias" : "Mês actual"}
              </Button>
            ))}
          </div>
          <div className="flex flex-wrap gap-2">
            <Button size="sm" variant={comparisonMode === "previous" ? "default" : "outline"} onClick={() => setComparisonMode("previous")}>Período anterior</Button>
            <Button size="sm" variant={comparisonMode === "year" ? "default" : "outline"} onClick={() => setComparisonMode("year")}>Mesmo período ano passado</Button>
          </div>
          <div className="flex flex-wrap gap-2">
            <Button variant="outline" size="sm" onClick={() => void loadData()} disabled={loading}>
              <RefreshCw className={`mr-2 h-4 w-4 ${loading ? "animate-spin" : ""}`} /> Actualizar
            </Button>
            <Button variant="outline" size="sm" onClick={() => navigate("/nexus-intelligence")}>
              <BrainCircuit className="mr-2 h-4 w-4" /> Perguntar ao Nexus
            </Button>
            <Button variant="outline" size="sm" onClick={() => navigate("/ga4")}>
              <BarChart3 className="mr-2 h-4 w-4" /> Abrir GA4
            </Button>
          </div>
        </div>

        {errorMessage && data && (
          <div className="mb-5 flex items-start gap-3 rounded-lg border border-destructive/30 bg-destructive/5 p-4 text-sm">
            <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-destructive" />
            <div className="min-w-0 flex-1">
              <p className="font-medium">Não foi possível carregar os dados.</p>
              <p className="mt-1 break-words text-muted-foreground">{errorMessage}</p>
            </div>
            <Button size="sm" variant="outline" onClick={() => void loadData()}>Tentar novamente</Button>
          </div>
        )}

        {errorMessage && !data ? (
          <Card className="mb-5 border-destructive/30">
            <CardContent className="flex flex-col items-center gap-2 p-8 text-center">
              <AlertCircle className="h-8 w-8 text-destructive" />
              <p className="font-medium">Os indicadores não estão disponíveis.</p>
              <p className="max-w-xl text-sm text-muted-foreground">{errorMessage}</p>
              <Button size="sm" variant="outline" onClick={() => void loadData()}>Tentar novamente</Button>
            </CardContent>
          </Card>
        ) : loading && !data ? (
          <div className="flex min-h-[30vh] items-center justify-center gap-3 text-muted-foreground">
            <Loader2 className="h-6 w-6 animate-spin" /> A consultar o faturamento autorizado...
          </div>
        ) : (
          <>
            <div className="mb-5 grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
              {cards.map((card) => {
                const Icon = card.icon;
                return (
                  <Card key={card.title}>
                    <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
                      <CardTitle className="text-sm font-medium">{card.title}</CardTitle>
                      <Icon className="h-4 w-4 text-muted-foreground" />
                    </CardHeader>
                    <CardContent>
                      <div className="text-2xl font-bold tabular-nums">{card.value}</div>
                      <p className="mt-1 text-xs text-muted-foreground">{card.detail}</p>
                    </CardContent>
                  </Card>
                );
              })}
            </div>

            <div className="mb-5 grid grid-cols-1 gap-5 xl:grid-cols-[minmax(0,1.6fr)_minmax(280px,1fr)]">
              <Card>
                <CardHeader>
                  <CardTitle className="flex items-center gap-2 text-base"><BarChart3 className="h-4 w-4" /> Evolução diária do faturamento</CardTitle>
                  <p className="text-xs text-muted-foreground">Actual: {data?.from} a {data?.to} · Comparação: {data?.comparisonFrom} a {data?.comparisonTo}</p>
                </CardHeader>
                <CardContent>
                  {data?.daily.length ? (
                    <div className="h-[280px] w-full">
                      <ResponsiveContainer width="100%" height="100%">
                        <AreaChart data={data.daily}>
                          <defs>
                            <linearGradient id="salesFill" x1="0" y1="0" x2="0" y2="1">
                              <stop offset="0%" stopColor="hsl(var(--primary))" stopOpacity={0.28} />
                              <stop offset="95%" stopColor="hsl(var(--primary))" stopOpacity={0.02} />
                            </linearGradient>
                          </defs>
                          <CartesianGrid strokeDasharray="3 3" stroke="hsl(var(--border))" />
                          <XAxis dataKey="label" tick={{ fontSize: 11 }} />
                          <YAxis tick={{ fontSize: 11 }} tickFormatter={(value) => money(Number(value))} width={90} />
                          <Tooltip formatter={(value) => money(Number(value))} />
                          <Area type="monotone" dataKey="faturado" name="Faturamento" stroke="hsl(var(--primary))" fill="url(#salesFill)" strokeWidth={2} />
                        </AreaChart>
                      </ResponsiveContainer>
                    </div>
                  ) : (
                    <div className="flex h-[280px] items-center justify-center text-sm text-muted-foreground">
                      Não existem vendas faturadas neste período para apresentar.
                    </div>
                  )}
                </CardContent>
              </Card>

              <Card>
                <CardHeader>
                  <CardTitle className="flex items-center gap-2 text-base"><BrainCircuit className="h-4 w-4" /> Leituras automáticas</CardTitle>
                  <p className="text-xs text-muted-foreground">Regras transparentes aplicadas aos dados disponíveis, sem números simulados.</p>
                </CardHeader>
                <CardContent className="space-y-3">
                  {metrics?.insights.map((insight) => (
                    <div key={insight.title} className="rounded-lg border border-border p-3">
                      <div className="mb-1 flex items-center gap-2">
                        {insight.kind === "positive" ? <ArrowUpRight className="h-4 w-4 text-emerald-600" /> : insight.kind === "warning" ? <ArrowDownRight className="h-4 w-4 text-amber-600" /> : <Activity className="h-4 w-4 text-muted-foreground" />}
                        <p className="text-sm font-medium">{insight.title}</p>
                      </div>
                      <p className="text-xs leading-5 text-muted-foreground">{insight.description}</p>
                    </div>
                  ))}
                </CardContent>
              </Card>
            </div>

            <div className="grid grid-cols-1 gap-5 lg:grid-cols-2">
              <Card>
                <CardHeader><CardTitle className="text-base">Desempenho por vendedor</CardTitle></CardHeader>
                <CardContent>
                  {data?.sellers.length ? (
                    <div className="space-y-3">
                      {data.sellers.slice(0, 8).map((seller, index) => (
                        <div key={seller.name} className="flex items-center justify-between gap-3 text-sm">
                          <div className="flex min-w-0 items-center gap-3">
                            <Badge variant="outline">{index + 1}</Badge>
                            <span className="truncate">{seller.name}</span>
                          </div>
                          <div className="shrink-0 text-right">
                            <p className="font-semibold tabular-nums">{money(seller.faturado)}</p>
                            <p className="text-xs text-muted-foreground">{integer(seller.pedidos)} pedidos</p>
                          </div>
                        </div>
                      ))}
                    </div>
                  ) : <p className="text-sm text-muted-foreground">Sem dados de vendedores no período.</p>}
                </CardContent>
              </Card>

              <Card>
                <CardHeader><CardTitle className="text-base">Desempenho por canal</CardTitle></CardHeader>
                <CardContent>
                  {data?.channels.length ? (
                    <div className="space-y-3">
                      {data.channels.slice(0, 8).map((channel) => (
                        <div key={channel.name} className="flex items-center justify-between gap-3 text-sm">
                          <span className="min-w-0 truncate">{channel.name}</span>
                          <div className="shrink-0 text-right">
                            <p className="font-semibold tabular-nums">{money(channel.faturado)}</p>
                            <p className="text-xs text-muted-foreground">{integer(channel.pedidos)} pedidos</p>
                          </div>
                        </div>
                      ))}
                    </div>
                  ) : <p className="text-sm text-muted-foreground">Sem dados de canais no período.</p>}
                </CardContent>
              </Card>
            </div>

            <p className="mt-5 text-xs text-muted-foreground">
              Os indicadores usam a função oficial de faturamento do NexusPro e a vista diária com as permissões RLS activas. O resultado pode variar conforme o acesso do perfil. A comparação segue a opção seleccionada: período imediatamente anterior ou mesmas datas do ano anterior. O modo “Mês actual” compara desde o primeiro dia do mês até hoje, incluindo o mesmo intervalo de datas no ano anterior.
            </p>
          </>
        )}
      </AnimatedPage>
    </div>
  );
};

export default AIInsightsPage;
