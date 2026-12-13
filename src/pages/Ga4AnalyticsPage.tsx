import { useCallback, useEffect, useMemo, useState } from "react";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/hooks/useAuth";
import { DashboardHeader } from "@/components/DashboardHeader";
import { AnimatedCard, AnimatedPage } from "@/components/AnimatedComponents";
import { AlertCircle, BarChart3, CheckCircle2, Clock3, Globe2, MonitorSmartphone, RefreshCw, Users, MousePointerClick, TrendingUp } from "lucide-react";
import {
  Bar, BarChart, CartesianGrid, Line, LineChart, Pie, PieChart, Cell,
  ResponsiveContainer, Tooltip, XAxis, YAxis,
} from "recharts";

type Row = Record<string, string | number>;
type DashboardData = {
  configured: boolean;
  missing?: string[];
  propertyId?: string;
  currencyCode?: string | null;
  realtime?: { activeUsers: number; windowMinutes: number };
  overview?: Record<string, number>;
  daily?: Row[];
  channels?: Row[];
  campaigns?: Row[];
  landingPages?: Row[];
  countries?: Row[];
  devices?: Row[];
  dataNotes?: string[];
};

const chartTooltip = {
  backgroundColor: "hsl(var(--card))",
  border: "1px solid hsl(var(--border))",
  borderRadius: 8,
  fontSize: 12,
};

const number = (value: number | undefined) => Number(value || 0).toLocaleString("pt-PT", { maximumFractionDigits: 0 });
const money = (value: number | undefined, currency: string | null | undefined) => {
  if (!currency) return number(value);
  try {
    return new Intl.NumberFormat("pt-PT", { style: "currency", currency, maximumFractionDigits: 0 }).format(value || 0);
  } catch {
    return number(value);
  }
};

const dateString = (date: Date) => {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
};

export default function Ga4AnalyticsPage() {
  const { isAdmin } = useAuth();
  const [range, setRange] = useState(30);
  const [data, setData] = useState<DashboardData | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [lastUpdated, setLastUpdated] = useState<Date | null>(null);

  const period = useMemo(() => {
    const end = new Date();
    end.setDate(end.getDate() - 1);
    const start = new Date(end);
    start.setDate(start.getDate() - range + 1);
    return { startDate: dateString(start), endDate: dateString(end) };
  }, [range]);

  const load = useCallback(async () => {
    if (!isAdmin) return;
    setLoading(true);
    setError("");
    try {
      const { data: result, error: invokeError } = await supabase.functions.invoke("ga4-analytics", {
        body: { action: "dashboard", ...period },
      });
      if (invokeError) {
        setError(invokeError.message || "Não foi possível consultar a Google Analytics.");
        setData(null);
      } else if (result?.error) {
        setError(result.error);
        setData(null);
      } else {
        setData(result as DashboardData);
        setLastUpdated(new Date());
      }
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Não foi possível consultar a Google Analytics.");
      setData(null);
    } finally {
      setLoading(false);
    }
  }, [isAdmin, period]);

  useEffect(() => {
    void load();
  }, [load]);

  if (!isAdmin) {
    return (
      <div className="p-6">
        <div className="rounded-xl border border-border bg-card p-6 text-sm text-muted-foreground">
          Esta área está disponível apenas para administradores.
        </div>
      </div>
    );
  }

  const overview = data?.overview || {};
  const kpis = [
    { label: "Utilizadores activos", value: number(overview.activeUsers), icon: Users },
    { label: "Novos utilizadores", value: number(overview.newUsers), icon: TrendingUp },
    { label: "Sessões", value: number(overview.sessions), icon: Clock3 },
    { label: "Visualizações", value: number(overview.screenPageViews), icon: MousePointerClick },
    { label: "Eventos", value: number(overview.eventCount), icon: BarChart3 },
    { label: "Receita total", value: money(overview.totalRevenue, data?.currencyCode), icon: CheckCircle2 },
  ];

  const deviceData = (data?.devices || []).map((row) => ({
    name: String(row.deviceCategory || "Outro"),
    value: Number(row.activeUsers || 0),
  }));

  return (
    <div className="space-y-6 p-3 sm:p-6 lg:p-8">
      <AnimatedPage>
        <DashboardHeader title="Google Analytics 4" subtitle="Tráfego, aquisição, campanhas, páginas de entrada e conversões." />

        <div className="flex flex-col gap-3 rounded-xl border border-border bg-card p-4 sm:flex-row sm:items-end sm:justify-between">
          <div className="space-y-1.5">
            <label htmlFor="ga4-range" className="text-xs font-medium text-muted-foreground">Período do relatório</label>
            <select id="ga4-range" value={range} onChange={(event) => setRange(Number(event.target.value))}
              className="h-10 min-w-40 rounded-md border border-input bg-background px-3 text-sm text-foreground">
              <option value={7}>Últimos 7 dias</option>
              <option value={30}>Últimos 30 dias</option>
              <option value={90}>Últimos 90 dias</option>
              <option value={180}>Últimos 180 dias</option>
              <option value={365}>Últimos 365 dias</option>
            </select>
          </div>
          <div className="flex items-center gap-3">
            {lastUpdated && <span className="text-xs text-muted-foreground">Actualizado {lastUpdated.toLocaleTimeString("pt-PT")}</span>}
            <button type="button" onClick={() => void load()} disabled={loading}
              className="inline-flex h-10 items-center gap-2 rounded-md border border-border px-3 text-sm hover:bg-accent disabled:opacity-50">
              <RefreshCw className={`h-4 w-4 ${loading ? "animate-spin" : ""}`} /> Actualizar
            </button>
          </div>
        </div>

        {loading && !data && (
          <div className="flex justify-center py-16"><RefreshCw className="h-7 w-7 animate-spin text-primary" /></div>
        )}

        {error && (
          <div className="flex items-start gap-3 rounded-xl border border-destructive/30 bg-destructive/5 p-4 text-sm text-destructive">
            <AlertCircle className="mt-0.5 h-5 w-5 shrink-0" />
            <div><p className="font-semibold">Falha ao carregar o GA4</p><p>{error}</p></div>
          </div>
        )}

        {data?.configured === false && (
          <div className="rounded-xl border border-amber-500/30 bg-amber-500/5 p-5">
            <div className="flex items-center gap-2 font-semibold"><AlertCircle className="h-5 w-5 text-amber-500" /> Integração ainda não configurada</div>
            <p className="mt-2 text-sm text-muted-foreground">Configure os seguintes secrets nas Edge Functions do projecto Supabase. Os valores nunca devem ser colocados no frontend ou no GitHub.</p>
            <ul className="mt-3 list-disc space-y-1 pl-5 text-sm">
              {(data.missing || ["GA4_SERVICE_ACCOUNT_JSON", "GA4_PROPERTY_ID"]).map((name) => <li key={name}><code>{name}</code></li>)}
            </ul>
            <p className="mt-3 text-xs text-muted-foreground">A conta de serviço também precisa de acesso de leitura à propriedade GA4 e a Google Analytics Data API deve estar activada no projecto Google Cloud.</p>
          </div>
        )}

        {data?.configured && (
          <>
            <div className="grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-6">
              {kpis.map((item, index) => {
                const Icon = item.icon;
                return (
                  <AnimatedCard key={item.label} delay={index * 0.04} className="rounded-xl border border-border bg-card p-4">
                    <div className="mb-2 flex items-center justify-between gap-2">
                      <span className="text-[10px] font-mono uppercase tracking-wider text-muted-foreground">{item.label}</span>
                      <Icon className="h-4 w-4 text-primary" />
                    </div>
                    <div className="text-xl font-semibold text-foreground">{item.value}</div>
                  </AnimatedCard>
                );
              })}
            </div>

            <div className="flex items-center justify-between rounded-xl border border-border bg-card p-4">
              <div>
                <p className="text-xs font-medium uppercase tracking-wider text-muted-foreground">Utilizadores em tempo real</p>
                <p className="mt-1 text-2xl font-semibold text-foreground">{number(data.realtime?.activeUsers)}</p>
                <p className="text-xs text-muted-foreground">Actividade nos últimos {data.realtime?.windowMinutes || 30} minutos</p>
              </div>
              <span className="flex items-center gap-2 text-xs text-emerald-600"><span className="h-2 w-2 animate-pulse rounded-full bg-emerald-500" /> Ao vivo</span>
            </div>

            <div className="grid grid-cols-1 gap-5 xl:grid-cols-2">
              <AnimatedCard hover={false} className="rounded-xl border border-border bg-card p-5">
                <h3 className="mb-4 text-sm font-semibold">Evolução diária</h3>
                <ResponsiveContainer width="100%" height={280}>
                  <LineChart data={data.daily || []}>
                    <CartesianGrid strokeDasharray="3 3" stroke="hsl(var(--border))" />
                    <XAxis dataKey="date" tick={{ fontSize: 10 }} tickFormatter={(value) => String(value).length === 8 ? `${String(value).slice(6, 8)}/${String(value).slice(4, 6)}` : value} />
                    <YAxis tick={{ fontSize: 10 }} />
                    <Tooltip contentStyle={chartTooltip} />
                    <Line type="monotone" dataKey="sessions" name="Sessões" stroke="hsl(var(--primary))" strokeWidth={2} dot={false} />
                    <Line type="monotone" dataKey="activeUsers" name="Utilizadores activos" stroke="hsl(var(--accent))" strokeWidth={2} dot={false} />
                  </LineChart>
                </ResponsiveContainer>
              </AnimatedCard>

              <AnimatedCard hover={false} className="rounded-xl border border-border bg-card p-5">
                <h3 className="mb-4 text-sm font-semibold">Canais de aquisição</h3>
                <ResponsiveContainer width="100%" height={280}>
                  <BarChart data={data.channels || []}>
                    <CartesianGrid strokeDasharray="3 3" stroke="hsl(var(--border))" />
                    <XAxis dataKey="sessionDefaultChannelGroup" tick={{ fontSize: 9 }} interval={0} angle={-15} textAnchor="end" height={55} />
                    <YAxis tick={{ fontSize: 10 }} />
                    <Tooltip contentStyle={chartTooltip} />
                    <Bar dataKey="sessions" name="Sessões" fill="hsl(var(--primary))" radius={[4, 4, 0, 0]} />
                  </BarChart>
                </ResponsiveContainer>
              </AnimatedCard>

              <AnimatedCard hover={false} className="rounded-xl border border-border bg-card p-5">
                <h3 className="mb-4 text-sm font-semibold">Campanhas</h3>
                <div className="max-h-72 overflow-auto">
                  <table className="w-full text-left text-sm">
                    <thead className="sticky top-0 bg-card text-xs text-muted-foreground"><tr><th className="p-2">Campanha</th><th className="p-2 text-right">Sessões</th><th className="p-2 text-right">Conversões</th></tr></thead>
                    <tbody>{(data.campaigns || []).map((row, index) => <tr key={index} className="border-t border-border"><td className="max-w-56 truncate p-2">{String(row.sessionCampaignName || "(não definida)")}</td><td className="p-2 text-right tabular-nums">{number(Number(row.sessions))}</td><td className="p-2 text-right tabular-nums">{number(Number(row.conversions))}</td></tr>)}</tbody>
                  </table>
                </div>
              </AnimatedCard>

              <AnimatedCard hover={false} className="rounded-xl border border-border bg-card p-5">
                <h3 className="mb-4 text-sm font-semibold">Páginas de entrada</h3>
                <div className="max-h-72 overflow-auto">
                  <table className="w-full text-left text-sm">
                    <thead className="sticky top-0 bg-card text-xs text-muted-foreground"><tr><th className="p-2">Página</th><th className="p-2 text-right">Sessões</th><th className="p-2 text-right">Utilizadores</th></tr></thead>
                    <tbody>{(data.landingPages || []).map((row, index) => <tr key={index} className="border-t border-border"><td className="max-w-56 truncate p-2">{String(row.landingPagePlusQueryString || "(não definida)")}</td><td className="p-2 text-right tabular-nums">{number(Number(row.sessions))}</td><td className="p-2 text-right tabular-nums">{number(Number(row.activeUsers))}</td></tr>)}</tbody>
                  </table>
                </div>
              </AnimatedCard>

              <AnimatedCard hover={false} className="rounded-xl border border-border bg-card p-5">
                <h3 className="mb-4 flex items-center gap-2 text-sm font-semibold"><Globe2 className="h-4 w-4" /> Países com mais actividade</h3>
                {(data.countries || []).slice(0, 8).map((row, index) => <div key={index} className="flex items-center justify-between border-b border-border py-2 text-sm"><span>{String(row.country || "Desconhecido")}</span><span className="font-mono tabular-nums">{number(Number(row.activeUsers))}</span></div>)}
              </AnimatedCard>

              <AnimatedCard hover={false} className="rounded-xl border border-border bg-card p-5">
                <h3 className="mb-4 flex items-center gap-2 text-sm font-semibold"><MonitorSmartphone className="h-4 w-4" /> Dispositivos</h3>
                <ResponsiveContainer width="100%" height={240}>
                  <PieChart><Pie data={deviceData} dataKey="value" nameKey="name" outerRadius={85} label>{deviceData.map((entry, index) => <Cell key={entry.name} fill={[`hsl(var(--primary))`, `hsl(var(--accent))`, `hsl(var(--muted-foreground))`][index % 3]} />)}</Pie><Tooltip contentStyle={chartTooltip} /></PieChart>
                </ResponsiveContainer>
              </AnimatedCard>
            </div>
            <div className="rounded-xl border border-border bg-card p-4 text-xs text-muted-foreground">
              <p className="mb-2 font-semibold text-foreground">Notas sobre os dados</p>
              <ul className="list-disc space-y-1 pl-5">{(data.dataNotes || []).map((note) => <li key={note}>{note}</li>)}</ul>
            </div>
          </>
        )}
      </AnimatedPage>
    </div>
  );
}
