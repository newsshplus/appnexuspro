import { useCallback, useEffect, useMemo, useState } from "react";
import { supabase } from "@/integrations/supabase/client";
import { DashboardHeader } from "@/components/DashboardHeader";
import MetricCard from "@/components/design-system/MetricCard";
import { AnimatedPage } from "@/components/AnimatedComponents";
import AiSalesReport from "@/components/whatsapp/AiSalesReport";
import {
  Activity, Bot, CalendarDays, Clock3, MessageSquare, RefreshCw,
  ShoppingCart, TrendingUp, Users, UserRound, AlertCircle
} from "lucide-react";
import {
  Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis
} from "recharts";

type MetricEvent = {
  event_type: string;
  provider: string | null;
  occurred_at: string;
  conversation_id: string;
  metadata: Record<string, unknown> | null;
};

type WhatsAppOrder = {
  id: string;
  whatsapp_conversation_id: string | null;
  status: string;
  total_value: number | string | null;
  created_at: string;
};

type Inbox = { id: string; name: string };

const EVENT_LABELS: Record<string, string> = {
  inbound_received: "Mensagens recebidas",
  bot_started: "Atendimentos iniciados pela IA",
  bot_sent: "Respostas automáticas",
  bot_handoff: "Transferências iniciadas pela IA",
  bot_failed: "Falhas da IA",
  human_sent: "Mensagens enviadas pela equipa",
  message_sent: "Mensagens enviadas",
  message_delivered: "Mensagens entregues",
  message_read: "Mensagens lidas",
  message_failed: "Falhas no envio",
  handoff_requested: "Transferências solicitadas",
  handoff_accepted: "Transferências aceites",
  handoff_resumed: "Atendimentos retomados pela IA",
};

const formatNumber = (value: number) => value.toLocaleString("pt-PT");
const formatMoney = (value: number) => value.toLocaleString("pt-PT", {
  style: "currency", currency: "BRL", maximumFractionDigits: 2,
});

export default function WhatsAppMetricsPage() {
  const [range, setRange] = useState(30);
  const [inboxId, setInboxId] = useState("all");
  const [inboxes, setInboxes] = useState<Inbox[]>([]);
  const [events, setEvents] = useState<MetricEvent[]>([]);
  const [orders, setOrders] = useState<WhatsAppOrder[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState("");
  const [ordersWarning, setOrdersWarning] = useState("");

  const loadMetrics = useCallback(async (silent = false) => {
    if (silent) setRefreshing(true);
    else setLoading(true);
    setError("");
    setOrdersWarning("");

    const since = new Date();
    since.setDate(since.getDate() - range);
    const sinceIso = since.toISOString();

    try {
      const inboxQuery = await (supabase as any)
        .from("whatsapp_inboxes")
        .select("id, name")
        .order("name");

      if (inboxQuery.error) throw inboxQuery.error;
      const availableInboxes = (inboxQuery.data || []) as Inbox[];
      setInboxes(availableInboxes);

      let eventsQuery = (supabase as any)
        .from("whatsapp_metric_events")
        .select("event_type, provider, occurred_at, conversation_id, metadata")
        .gte("occurred_at", sinceIso)
        .order("occurred_at", { ascending: true })
        .limit(5000);

      let ordersQuery = (supabase as any)
        .from("pdv_orders")
        .select("id, whatsapp_conversation_id, status, total_value, created_at")
        .eq("source", "whatsapp")
        .gte("created_at", sinceIso)
        .limit(5000);

      if (inboxId !== "all") {
        eventsQuery = eventsQuery.eq("inbox_id", inboxId);
        // Pedidos WhatsApp são associados à conversa. A lista de conversas visíveis
        // é usada para não misturar pedidos de outras caixas.
        const conversationResult = await (supabase as any)
          .from("whatsapp_conversations")
          .select("id")
          .eq("inbox_id", inboxId)
          .limit(5000);
        if (conversationResult.error) throw conversationResult.error;
        const conversationIds = (conversationResult.data || []).map((row: { id: string }) => row.id);
        if (conversationIds.length === 0) {
          setEvents([]);
          setOrders([]);
          return;
        }
        ordersQuery = ordersQuery.in("whatsapp_conversation_id", conversationIds);
      }

      const [eventResult, orderResult] = await Promise.all([eventsQuery, ordersQuery]);
      if (eventResult.error) throw eventResult.error;
      setEvents((eventResult.data || []) as MetricEvent[]);
      if (orderResult.error) {
        setOrders([]);
        setOrdersWarning("Os eventos estão disponíveis, mas não foi possível ler os pedidos do PDV com as permissões actuais.");
      } else {
        setOrders((orderResult.data || []) as WhatsAppOrder[]);
      }
    } catch (cause) {
      console.error("[whatsapp-metrics] Falha ao carregar métricas:", cause);
      setError(((cause as any)?.message ? String((cause as any).message) : "Não foi possível carregar as métricas.") + ((cause as any)?.code ? ` [${(cause as any).code}]` : ""));
      setEvents([]);
      setOrders([]);
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, [range, inboxId]);

  useEffect(() => {
    void loadMetrics();
  }, [loadMetrics]);

  const metrics = useMemo(() => {
    const count = (type: string) => events.filter(event => event.event_type === type).length;
    const inbound = count("inbound_received");
    const botReplies = count("bot_sent");
    const handoffs = count("handoff_requested") || count("bot_handoff");
    const humanMessages = count("human_sent");
    const failures = count("bot_failed") + count("message_failed");

    const assistedConversations = new Set(
      events.filter(event => ["handoff_requested", "handoff_accepted", "bot_handoff", "human_sent"].includes(event.event_type))
        .map(event => event.conversation_id)
    );
    const inboundConversations = new Set(
      events.filter(event => event.event_type === "inbound_received").map(event => event.conversation_id)
    );
    const conversationsWithOrders = new Set(
      orders.map(order => order.whatsapp_conversation_id).filter((id): id is string => Boolean(id && inboundConversations.has(id)))
    );
    const paidOrders = orders.filter(order => order.status === "paid");
    const autonomousPaid = paidOrders.filter(order =>
      order.whatsapp_conversation_id && !assistedConversations.has(order.whatsapp_conversation_id)
    );
    const assistedPaid = paidOrders.filter(order =>
      order.whatsapp_conversation_id && assistedConversations.has(order.whatsapp_conversation_id)
    );
    const paidValue = paidOrders.reduce((sum, order) => sum + Number(order.total_value || 0), 0);
    const conversion = inbound > 0
      ? (conversationsWithOrders.size / new Set(events.filter(e => e.event_type === "inbound_received").map(e => e.conversation_id)).size) * 100
      : 0;

    const dayMap = new Map<string, { day: string; recebidas: number; respostas: number; transferencias: number }>();
    events.forEach(event => {
      const day = new Date(event.occurred_at).toLocaleDateString("pt-PT", { day: "2-digit", month: "2-digit" });
      const row = dayMap.get(day) || { day, recebidas: 0, respostas: 0, transferencias: 0 };
      if (event.event_type === "inbound_received") row.recebidas++;
      if (event.event_type === "bot_sent") row.respostas++;
      if (event.event_type === "handoff_requested" || event.event_type === "bot_handoff") row.transferencias++;
      dayMap.set(day, row);
    });

    const providerMap = new Map<string, { provider: string; recebidas: number; respostas: number; falhas: number }>();
    events.forEach(event => {
      const provider = event.provider || "Não identificado";
      const row = providerMap.get(provider) || { provider, recebidas: 0, respostas: 0, falhas: 0 };
      if (event.event_type === "inbound_received") row.recebidas++;
      if (event.event_type === "bot_sent") row.respostas++;
      if (["bot_failed", "message_failed"].includes(event.event_type)) row.falhas++;
      providerMap.set(provider, row);
    });

    return {
      inbound, botReplies, handoffs, humanMessages, failures, paidOrders: paidOrders.length,
      paidValue, autonomousPaid: autonomousPaid.length, assistedPaid: assistedPaid.length,
      conversion: Number.isFinite(conversion) ? conversion : 0,
      daily: [...dayMap.values()].slice(-31),
      providers: [...providerMap.values()].sort((a, b) => b.recebidas - a.recebidas),
      botStarts: count("bot_started"),
      avgDuration: (() => {
        const durations = events
          .filter(event => event.event_type === "bot_sent" && typeof event.metadata?.duration_ms === "number")
          .map(event => Number(event.metadata?.duration_ms));
        return durations.length ? Math.round(durations.reduce((a, b) => a + b, 0) / durations.length / 1000) : null;
      })(),
    };
  }, [events, orders]);

  return (
    <div className="p-3 sm:p-6 lg:p-8 space-y-6">
      <AnimatedPage>
        <DashboardHeader
          title="Métricas do WhatsApp"
          subtitle="Atendimento automático, equipa, transferências e vendas originadas no WhatsApp."
        />

        <div className="mb-6 flex flex-col gap-3 rounded-xl border border-border bg-card p-4 sm:flex-row sm:items-end sm:justify-between">
          <div className="flex flex-col gap-1.5">
            <label htmlFor="whatsapp-metrics-range" className="text-xs font-medium text-muted-foreground">Período</label>
            <select id="whatsapp-metrics-range" value={range} onChange={event => setRange(Number(event.target.value))}
              className="h-10 min-w-36 rounded-md border border-input bg-background px-3 text-sm text-foreground">
              <option value={7}>Últimos 7 dias</option>
              <option value={30}>Últimos 30 dias</option>
              <option value={90}>Últimos 90 dias</option>
            </select>
          </div>
          <div className="flex flex-1 flex-col gap-1.5 sm:max-w-xs">
            <label htmlFor="whatsapp-metrics-inbox" className="text-xs font-medium text-muted-foreground">Caixa de WhatsApp</label>
            <select id="whatsapp-metrics-inbox" value={inboxId} onChange={event => setInboxId(event.target.value)}
              className="h-10 rounded-md border border-input bg-background px-3 text-sm text-foreground">
              <option value="all">Todas as caixas disponíveis</option>
              {inboxes.map(inbox => <option key={inbox.id} value={inbox.id}>{inbox.name}</option>)}
            </select>
          </div>
          <button type="button" onClick={() => void loadMetrics(true)} disabled={loading || refreshing}
            className="inline-flex h-10 items-center justify-center gap-2 rounded-md border border-border px-4 text-sm font-medium text-foreground transition-colors hover:bg-accent disabled:opacity-50">
            <RefreshCw className={`h-4 w-4 ${refreshing ? "animate-spin" : ""}`} />
            Actualizar
          </button>
        </div>

        {error && (
          <div role="alert" className="mb-6 flex items-start gap-3 rounded-lg border border-destructive/30 bg-destructive/5 p-4 text-sm text-destructive">
            <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
            <div><p className="font-semibold">Não foi possível carregar as métricas</p><p className="mt-1 break-words">{error}</p></div>
          </div>
        )}
        {ordersWarning && (
          <div className="mb-6 rounded-lg border border-amber-500/30 bg-amber-500/5 p-3 text-sm text-muted-foreground">{ordersWarning}</div>
        )}

        {loading ? (
          <div className="flex min-h-56 items-center justify-center">
            <RefreshCw className="h-7 w-7 animate-spin text-primary" />
          </div>
        ) : (
          <>
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
              <MetricCard label="Mensagens recebidas" value={formatNumber(metrics.inbound)} supportingText="Entradas registadas no período" icon={MessageSquare} />
              <MetricCard label="Respostas da IA" value={formatNumber(metrics.botReplies)} supportingText={`${formatNumber(metrics.botStarts)} atendimentos iniciados`} icon={Bot} />
              <MetricCard label="Transferências para equipa" value={formatNumber(metrics.handoffs)} supportingText={`${formatNumber(metrics.humanMessages)} mensagens humanas enviadas`} icon={Users} />
              <MetricCard label="Falhas registadas" value={formatNumber(metrics.failures)} supportingText="Falhas do bot e de envio" icon={Activity} />
              <MetricCard label="Pedidos pagos" value={formatNumber(metrics.paidOrders)} supportingText={formatMoney(metrics.paidValue) + " em vendas pagas"} icon={ShoppingCart} />
              <MetricCard label="Vendas autónomas" value={formatNumber(metrics.autonomousPaid)} supportingText="Pedidos pagos sem intervenção humana registada" icon={Bot} />
              <MetricCard label="Vendas assistidas" value={formatNumber(metrics.assistedPaid)} supportingText="Pedidos pagos com intervenção da equipa" icon={UserRound} />
              <MetricCard label="Conversão em pedido" value={`${metrics.conversion.toLocaleString("pt-PT", { maximumFractionDigits: 1 })}%`} supportingText="Conversas com pedido ÷ conversas recebidas" icon={TrendingUp} />
            </div>

            <div className="mt-6 grid grid-cols-1 gap-6 xl:grid-cols-[minmax(0,2fr)_minmax(280px,1fr)]">
              <section className="min-w-0 rounded-xl border border-border bg-card p-4 sm:p-5">
                <div className="mb-4 flex items-center justify-between gap-3">
                  <div><h2 className="font-semibold text-card-foreground">Actividade diária</h2><p className="text-xs text-muted-foreground">Entradas, respostas automáticas e transferências</p></div>
                  <CalendarDays className="h-5 w-5 text-muted-foreground" />
                </div>
                {metrics.daily.length ? (
                  <div className="h-72 w-full">
                    <ResponsiveContainer width="100%" height="100%">
                      <BarChart data={metrics.daily} margin={{ top: 8, right: 8, left: -18, bottom: 4 }}>
                        <CartesianGrid strokeDasharray="3 3" stroke="hsl(var(--border))" />
                        <XAxis dataKey="day" tick={{ fontSize: 11, fill: "hsl(var(--muted-foreground))" }} />
                        <YAxis allowDecimals={false} tick={{ fontSize: 11, fill: "hsl(var(--muted-foreground))" }} />
                        <Tooltip contentStyle={{ background: "hsl(var(--card))", border: "1px solid hsl(var(--border))", borderRadius: 8, color: "hsl(var(--foreground))" }} />
                        <Bar dataKey="recebidas" name="Recebidas" fill="hsl(var(--primary))" radius={[3, 3, 0, 0]} />
                        <Bar dataKey="respostas" name="Respostas IA" fill="hsl(var(--chart-2, 210 70% 55%))" radius={[3, 3, 0, 0]} />
                        <Bar dataKey="transferencias" name="Transferências" fill="hsl(var(--chart-3, 35 85% 55%))" radius={[3, 3, 0, 0]} />
                      </BarChart>
                    </ResponsiveContainer>
                  </div>
                ) : <p className="py-16 text-center text-sm text-muted-foreground">Ainda não existem eventos neste período.</p>}
              </section>

              <section className="rounded-xl border border-border bg-card p-4 sm:p-5">
                <div className="mb-4 flex items-center justify-between gap-3">
                  <div><h2 className="font-semibold text-card-foreground">Desempenho por provider</h2><p className="text-xs text-muted-foreground">Eventos associados a cada ligação</p></div>
                  <Activity className="h-5 w-5 text-muted-foreground" />
                </div>
                {metrics.providers.length ? (
                  <div className="space-y-4">
                    {metrics.providers.map(provider => (
                      <div key={provider.provider} className="space-y-1.5">
                        <div className="flex items-center justify-between gap-2 text-sm"><span className="truncate font-medium text-card-foreground">{provider.provider}</span><span className="tabular-nums text-muted-foreground">{formatNumber(provider.respostas)} respostas</span></div>
                        <div className="h-2 overflow-hidden rounded-full bg-secondary"><div className="h-full rounded-full bg-primary" style={{ width: `${metrics.inbound ? Math.min(100, provider.recebidas / metrics.inbound * 100) : 0}%` }} /></div>
                        <p className="text-xs text-muted-foreground">{formatNumber(provider.recebidas)} entradas · {formatNumber(provider.falhas)} falhas</p>
                      </div>
                    ))}
                  </div>
                ) : <p className="py-12 text-center text-sm text-muted-foreground">Sem dados de provider neste período.</p>}
              </section>
            </div>

            <section className="mt-6 rounded-xl border border-border bg-card p-4 sm:p-5">
              <div className="mb-4 flex items-center gap-2"><Clock3 className="h-5 w-5 text-muted-foreground" /><div><h2 className="font-semibold text-card-foreground">Eventos registados</h2><p className="text-xs text-muted-foreground">Contagem por tipo, conforme os eventos disponíveis</p></div></div>
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
                {Object.entries(EVENT_LABELS).map(([type, label]) => {
                  const value = events.filter(event => event.event_type === type).length;
                  return <div key={type} className="flex items-center justify-between gap-3 rounded-lg bg-secondary/50 px-3 py-2.5"><span className="text-sm text-muted-foreground">{label}</span><span className="font-semibold tabular-nums text-card-foreground">{formatNumber(value)}</span></div>;
                })}
              </div>
            </section>
            <AiSalesReport days={range} />
            <p className="mt-4 text-xs text-muted-foreground">Os indicadores são calculados a partir dos eventos e pedidos que o utilizador autenticado tem permissão para consultar. Vendas autónomas e assistidas consideram apenas pedidos WhatsApp pagos no período e eventos de intervenção humana registados.</p>
          </>
        )}
      </AnimatedPage>
    </div>
  );
}
