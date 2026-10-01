import React, { useMemo, useState } from "react";
import {
  Search,
  Calendar,
  User,
  Hash,
  CheckCircle2,
  MessageSquare,
  AlertCircle,
  HelpCircle,
  XCircle,
  Loader2,
  Info,
  Star,
  ExternalLink,
  Building2,
  TrendingUp,
} from "lucide-react";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Skeleton } from "@/components/ui/skeleton";
import { Tabs, TabsList, TabsTrigger, TabsContent } from "@/components/ui/tabs";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { toast } from "sonner";

import { DashboardHeader } from "@/components/DashboardHeader";
import { supabase } from "@/integrations/supabase/client";

type Complaint = {
  id?: string;
  titulo: string;
  data: string;
  consumidor: string;
  texto: string;
  status: string;
  nota?: number;
  url?: string;
};

type ScrapeResult = {
  success: boolean;
  source: string;
  company_name: string;
  year: number | null;
  ra_score: number | null;
  stats: {
    total: number;
    respondidas: number;
    nao_respondidas: number;
    percentual_respondidas: number;
    nota_media: number | null;
  };
  complaints: Complaint[];
};

const STATUS_TABS = [
  { value: "todas", label: "Todas" },
  { value: "Respondida", label: "Respondidas" },
  { value: "Não Respondida", label: "Não Respondidas" },
  { value: "Em Atendimento", label: "Em Atendimento" },
  { value: "Avaliações Concluídas", label: "Avaliadas" },
  { value: "Outros", label: "Outros" },
];

const statusStyle = (s: string) => {
  switch (s) {
    case "Respondida":
      return { color: "bg-green-500", icon: CheckCircle2 };
    case "Não Respondida":
      return { color: "bg-red-500", icon: AlertCircle };
    case "Em Atendimento":
      return { color: "bg-amber-500", icon: MessageSquare };
    case "Avaliações Concluídas":
      return { color: "bg-blue-500", icon: Star };
    default:
      return { color: "bg-gray-400", icon: HelpCircle };
  }
};

const currentYear = new Date().getFullYear();
const YEARS = ["all", ...Array.from({ length: 5 }, (_, i) => String(currentYear - i))];

const ReclameAquiPage = () => {
  const [query, setQuery] = useState("");
  const [year, setYear] = useState<string>("all");
  const [source, setSource] = useState<"ai" | "direct" | "scraperapi" | "groq">("direct");
  const [loading, setLoading] = useState(false);
  const [result, setResult] = useState<ScrapeResult | null>(null);
  const [tab, setTab] = useState("todas");

  const runSearch = async () => {
    if (!query.trim()) {
      toast.error("Digite o nome da empresa.");
      return;
    }
    setLoading(true);
    setResult(null);
    try {
      const { data, error } = await supabase.functions.invoke("scrape-reclame-aqui", {
        body: {
          query: query.trim(),
          year: year === "all" ? null : Number(year),
          source,
        },
      });
      if (error) throw error;
      if (!data?.success) throw new Error(data?.error || "Falha ao consultar.");
      setResult(data as ScrapeResult);
      setTab("todas");
      toast.success(`Encontradas ${data.stats.total} reclamações via ${labelSource(data.source)}.`);
    } catch (e: any) {
      console.error(e);
      toast.error(e?.message || "Erro ao buscar reclamações.");
    } finally {
      setLoading(false);
    }
  };

  const labelSource = (s: string) =>
    s === "direct"
      ? "Scraping Direto (dados reais)"
      : s === "scraperapi"
        ? "ScraperAPI (dados reais)"
        : s === "groq"
          ? "Groq + RA Real (análise com IA)"
          : "Simulação IA lvb (fictícia)";

  const filtered = useMemo(() => {
    if (!result) return [];
    if (tab === "todas") return result.complaints;
    if (tab === "Outros")
      return result.complaints.filter(
        (c) => !["Respondida", "Não Respondida", "Em Atendimento", "Avaliações Concluídas"].includes(c.status),
      );
    return result.complaints.filter((c) => c.status === tab);
  }, [result, tab]);

  return (
    <div className="p-6 md:p-8 space-y-8">
        <DashboardHeader
          title="Monitoramento Reclame Aqui"
          subtitle="Análise em tempo real de reputação e reclamações"
        />

        <Card className="max-w-6xl mx-auto">
          <CardHeader>
            <CardTitle className="text-lg flex items-center gap-2">
              <Search className="w-5 h-5" /> Buscar Reputação
            </CardTitle>
          </CardHeader>
          <CardContent className="space-y-4">
            <div className="grid grid-cols-1 md:grid-cols-12 gap-3">
              <div className="md:col-span-5">
                <label className="text-xs font-medium text-muted-foreground mb-1 block">Empresa</label>
                <Input
                  placeholder="Nome da empresa (ex: Nubank)"
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                  onKeyDown={(e) => e.key === "Enter" && runSearch()}
                />
              </div>
              <div className="md:col-span-2">
                <label className="text-xs font-medium text-muted-foreground mb-1 block">Ano</label>
                <Select value={year} onValueChange={setYear}>
                  <SelectTrigger><SelectValue /></SelectTrigger>
                  <SelectContent>
                    {YEARS.map((y) => (
                      <SelectItem key={y} value={y}>{y === "all" ? "Todos" : y}</SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
              <div className="md:col-span-3">
                <label className="text-xs font-medium text-muted-foreground mb-1 block">Fonte de dados</label>
                <Select value={source} onValueChange={(v) => setSource(v as any)}>
                  <SelectTrigger><SelectValue /></SelectTrigger>
                  <SelectContent>
                    <SelectItem value="direct">Scraping Direto (dados reais — padrão)</SelectItem>
                    <SelectItem value="scraperapi">ScraperAPI (dados reais, free tier)</SelectItem>
                    <SelectItem value="groq">Groq + RA Real (IA analisa dados reais)</SelectItem>
                    <SelectItem value="ai">Simulação IA lvb (dados fictícios para teste)</SelectItem>
                  </SelectContent>
                </Select>
              </div>
              <div className="md:col-span-2 flex items-end">
                <Button onClick={runSearch} disabled={loading} className="w-full h-10">
                  {loading ? <Loader2 className="w-4 h-4 animate-spin mr-2" /> : <Search className="w-4 h-4 mr-2" />}
                  Buscar
                </Button>
              </div>
            </div>
            <p className="text-xs text-muted-foreground">
              {source === "direct" &&
                "✅ Usa a API interna do Reclame Aqui + scraping HTML. Se o site bloquear (Cloudflare), a busca falha com aviso. Recomendado para dados reais imediatos."}
              {source === "scraperapi" &&
                "🔑 Dados reais via ScraperAPI contornando Cloudflare. Requer SCRAPER_API_KEY (cadastre-se grátis em scraperapi.com — 1000 req/mês)."}
              {source === "groq" &&
                "🤖 Busca dados reais da API do Reclame Aqui e usa Groq (Llama) para extrair e analisar. Melhor opção quando o scraping direto é bloqueado."}
              {source === "ai" &&
                "⚠️ SIMULAÇÃO — reclamações fictícias geradas por IA lvb. Use apenas para testes de UI, nunca para decisão real."}
            </p>

          </CardContent>
        </Card>

        {loading && (
          <div className="max-w-6xl mx-auto space-y-3">
            {[1, 2, 3].map((i) => (
              <Skeleton key={i} className="h-32 w-full" />
            ))}
          </div>
        )}

        {!loading && !result && (
          <div className="max-w-6xl mx-auto bg-card p-12 rounded-xl border border-dashed flex flex-col items-center text-center space-y-3">
            <Search className="w-12 h-12 text-muted-foreground/40" />
            <h3 className="font-semibold">Nenhuma busca realizada</h3>
            <p className="text-sm text-muted-foreground max-w-md">
              Selecione a fonte, empresa e ano, e clique em Buscar para analisar a reputação digital.
            </p>
          </div>
        )}

        {!loading && result && (
          <div className="max-w-6xl mx-auto space-y-6">
            {/* Stats */}
            <div className={`grid gap-3 ${result.ra_score != null ? "grid-cols-2 md:grid-cols-5" : "grid-cols-2 md:grid-cols-4"}`}>
              {result.ra_score != null && (
                <StatCard
                  icon={<Star className="w-4 h-4 text-primary" />}
                  label="Score RA"
                  value={`${result.ra_score}/10`}
                  highlight
                />
              )}
              <StatCard icon={<TrendingUp className="w-4 h-4" />} label="Total" value={String(result.stats.total)} />
              <StatCard
                icon={<CheckCircle2 className="w-4 h-4 text-green-500" />}
                label="% Respondidas"
                value={`${result.stats.percentual_respondidas}%`}
              />
              <StatCard
                icon={<AlertCircle className="w-4 h-4 text-red-500" />}
                label="Não Respondidas"
                value={String(result.stats.nao_respondidas)}
              />
              <StatCard
                icon={<Star className="w-4 h-4 text-amber-500" />}
                label="Nota Média"
                value={result.stats.nota_media != null ? `${result.stats.nota_media}/5` : "—"}
              />
            </div>

            <div className="flex items-center justify-between gap-3 flex-wrap">
              <div className="flex items-center gap-3">
                <div className="bg-primary/10 p-2 rounded-lg">
                  <Building2 className="w-5 h-5 text-primary" />
                </div>
                <div>
                  <p className="font-bold">{result.company_name}</p>
                  <p className="text-xs text-muted-foreground">
                    Fonte: {labelSource(result.source)} • {result.year ?? "Todos os anos"}
                  </p>
                </div>
              </div>
              <Badge variant="outline">{result.complaints.length} reclamações</Badge>
            </div>

            <Tabs value={tab} onValueChange={setTab}>
              <TabsList className="flex-wrap h-auto">
                {STATUS_TABS.map((t) => {
                  const count =
                    t.value === "todas"
                      ? result.complaints.length
                      : t.value === "Outros"
                      ? result.complaints.filter(
                          (c) =>
                            !["Respondida", "Não Respondida", "Em Atendimento", "Avaliações Concluídas"].includes(
                              c.status,
                            ),
                        ).length
                      : result.complaints.filter((c) => c.status === t.value).length;
                  return (
                    <TabsTrigger key={t.value} value={t.value} className="px-3 py-1.5 text-xs">
                      {t.label} <span className="ml-1.5 opacity-60">({count})</span>
                    </TabsTrigger>
                  );
                })}
              </TabsList>

              <TabsContent value={tab} className="space-y-3 mt-4">
                {filtered.length === 0 ? (
                  <div className="bg-card p-10 rounded-xl border border-dashed text-center">
                    <Info className="w-10 h-10 text-muted-foreground/40 mx-auto mb-2" />
                    <p className="text-sm text-muted-foreground">Nenhuma reclamação nesta categoria.</p>
                  </div>
                ) : (
                  filtered.map((c, idx) => {
                    const { color, icon: Icon } = statusStyle(c.status);
                    return (
                      <Card key={c.id || idx} className="hover:shadow-md transition-shadow">
                        <CardHeader className="pb-2">
                          <div className="flex justify-between items-start gap-2">
                            <Badge className={`${color} text-white flex gap-1 items-center`}>
                              <Icon className="w-3 h-3" />
                              {c.status}
                            </Badge>
                            <div className="flex items-center gap-2 text-xs text-muted-foreground">
                              {c.id && (
                                <span className="flex items-center gap-1">
                                  <Hash className="w-3 h-3" />
                                  {c.id}
                                </span>
                              )}
                              {c.url && (
                                <a
                                  href={c.url}
                                  target="_blank"
                                  rel="noreferrer"
                                  className="hover:text-primary flex items-center gap-1"
                                >
                                  <ExternalLink className="w-3 h-3" />
                                  Ver
                                </a>
                              )}
                            </div>
                          </div>
                          <CardTitle className="text-base mt-2">{c.titulo}</CardTitle>
                        </CardHeader>
                        <CardContent className="space-y-2">
                          <div className="flex flex-wrap gap-x-4 gap-y-1 text-xs text-muted-foreground">
                            <span className="flex items-center gap-1">
                              <User className="w-3 h-3" />
                              {c.consumidor}
                            </span>
                            <span className="flex items-center gap-1">
                              <Calendar className="w-3 h-3" />
                              {c.data
                                ? new Date(c.data).toLocaleDateString("pt-BR", {
                                    day: "2-digit",
                                    month: "2-digit",
                                    year: "numeric",
                                  })
                                : "—"}
                            </span>
                            {c.nota != null && (
                              <span className="flex items-center gap-1">
                                <Star className="w-3 h-3 text-amber-500" />
                                {c.nota}/5
                              </span>
                            )}
                          </div>
                          <p className="text-sm text-muted-foreground line-clamp-3">{c.texto}</p>
                        </CardContent>
                      </Card>
                    );
                  })
                )}
              </TabsContent>
            </Tabs>
          </div>
        )}
    </div>
  );
};

const StatCard = ({ icon, label, value, highlight }: { icon: React.ReactNode; label: string; value: string; highlight?: boolean }) => (
  <Card className={highlight ? "border-primary/40 bg-primary/5" : ""}>
    <CardContent className="pt-5 pb-4">
      <div className={`flex items-center gap-2 text-xs mb-1 ${highlight ? "text-primary font-semibold" : "text-muted-foreground"}`}>
        {icon}
        {label}
      </div>
      <p className={`text-2xl font-bold ${highlight ? "text-primary" : ""}`}>{value}</p>
    </CardContent>
  </Card>
);

export default ReclameAquiPage;
