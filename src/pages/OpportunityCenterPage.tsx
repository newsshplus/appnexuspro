import { useCallback, useEffect, useState } from "react";
import { AlertTriangle, ArrowDownRight, Boxes, Clock3, RefreshCw, ShieldCheck, Sparkles } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { useAuth } from "@/hooks/useAuth";
import { runNexusIntelligence, type IntentType, type QuestionContext } from "@/lib/nexus-intelligence";

type Opportunity = {
  id: "stock" | "sector";
  title: string;
  question: string;
  intent: IntentType;
  icon: typeof Boxes;
  description: string;
};

const OPPORTUNITIES: Opportunity[] = [
  {
    id: "stock",
    title: "Reposição e risco de ruptura",
    question: "Quais produtos precisam de reposição?",
    intent: "products_restock",
    icon: Boxes,
    description: "Cruza vendas faturáveis dos últimos 365 dias com o stock actual disponível.",
  },
  {
    id: "sector",
    title: "Queda de vendas por sector",
    question: "Qual setor está a perder vendas?",
    intent: "sector_decline",
    icon: ArrowDownRight,
    description: "Compara os últimos 45 dias com os 45 dias anteriores, usando vendas faturáveis.",
  },
];

type Result = {
  answer: string;
  explanation: string;
  source: string;
  success: boolean;
  confidence: number;
};

export default function OpportunityCenterPage() {
  const { isAdmin } = useAuth();
  const allowedSources: QuestionContext["allowed_sources"] = isAdmin
    ? ["magento", "google-feed", "compras-china", "fiscal", "sales", "inventory", "pdv", "abandoned"]
    : ["sales", "inventory"];
  const [results, setResults] = useState<Record<string, Result>>({});
  const [loading, setLoading] = useState(false);
  const [checkedAt, setCheckedAt] = useState<string | null>(null);

  const refresh = useCallback(async () => {
    if (loading) return;
    setLoading(true);
    try {
      const entries = await Promise.all(OPPORTUNITIES.map(async (item) => {
        const response = await runNexusIntelligence(item.question, {
          user_role: isAdmin ? "admin" : "viewer",
          allowed_sources: allowedSources,
        });
        return [item.id, {
          answer: response.answer,
          explanation: response.explanation,
          source: response.data_source,
          success: response.success,
          confidence: response.confidence,
        } satisfies Result] as const;
      }));
      setResults(Object.fromEntries(entries));
      setCheckedAt(new Date().toLocaleString("pt-PT"));
    } finally {
      setLoading(false);
    }
  }, [isAdmin, loading]);

  useEffect(() => {
    void refresh();
  }, []);

  return (
    <main className="space-y-6">
      <section className="relative overflow-hidden rounded-2xl border border-border bg-card p-5 shadow-sm sm:p-7">
        <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex items-start gap-4">
            <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-xl bg-primary/10 text-primary">
              <Sparkles className="h-6 w-6" />
            </div>
            <div>
              <Badge variant="outline" className="mb-2">NEXUSPRO</Badge>
              <h1 className="text-2xl font-semibold tracking-tight text-foreground sm:text-3xl">Centro de Oportunidades</h1>
              <p className="mt-1 max-w-2xl text-sm text-muted-foreground">
                Alertas calculados a partir das fontes disponíveis. Cada oportunidade mostra o motivo e a origem dos dados.
              </p>
            </div>
          </div>
          <Button onClick={() => void refresh()} disabled={loading} className="shrink-0">
            <RefreshCw className={`mr-2 h-4 w-4 ${loading ? "animate-spin" : ""}`} />
            Actualizar análise
          </Button>
        </div>
        <div className="mt-5 flex flex-wrap items-center gap-3 text-xs text-muted-foreground">
          <span className="inline-flex items-center gap-1.5"><ShieldCheck className="h-4 w-4" /> Consultas limitadas às fontes autorizadas</span>
          {checkedAt && <span className="inline-flex items-center gap-1.5"><Clock3 className="h-4 w-4" /> Consulta executada: {checkedAt}</span>}
        </div>
      </section>

      <section className="grid gap-4 lg:grid-cols-2">
        {OPPORTUNITIES.map((item) => {
          const Icon = item.icon;
          const result = results[item.id];
          return (
            <Card key={item.id} className="min-w-0 border-border bg-card shadow-sm">
              <CardHeader>
                <div className="flex items-start justify-between gap-3">
                  <div className="flex items-start gap-3">
                    <div className="rounded-lg bg-muted p-2 text-foreground"><Icon className="h-5 w-5" /></div>
                    <div>
                      <CardTitle className="text-base text-foreground">{item.title}</CardTitle>
                      <CardDescription className="mt-1">{item.description}</CardDescription>
                    </div>
                  </div>
                  {result && <Badge variant={result.success ? "secondary" : "outline"}>{result.success ? "Analisado" : "Sem resultado"}</Badge>}
                </div>
              </CardHeader>
              <CardContent>
                {loading && !result ? (
                  <div className="space-y-2"><Skeleton className="h-4 w-full" /><Skeleton className="h-4 w-4/5" /><Skeleton className="h-4 w-2/3" /></div>
                ) : result ? (
                  <div className="space-y-4">
                    <div className="rounded-lg bg-muted/50 p-3 text-sm leading-6 text-foreground whitespace-pre-line">{result.answer}</div>
                    <div className="space-y-2 text-xs text-muted-foreground">
                      <p><span className="font-semibold text-foreground">Porquê este alerta:</span> {result.explanation}</p>
                      <p><span className="font-semibold text-foreground">Fonte:</span> {result.source}</p>
                      <p><span className="font-semibold text-foreground">Confiança da interpretação:</span> {Math.round(result.confidence)}%</p>
                    </div>
                  </div>
                ) : (
                  <div className="flex items-center gap-2 rounded-lg bg-muted/50 p-3 text-sm text-muted-foreground">
                    <AlertTriangle className="h-4 w-4 shrink-0" /> A análise ainda não foi executada.
                  </div>
                )}
              </CardContent>
            </Card>
          );
        })}
      </section>

      <p className="text-xs leading-5 text-muted-foreground">
        Nota: a hora apresentada corresponde ao momento em que a consulta foi executada, não à data de actualização das tabelas de origem. Os limites de 7 e 30 dias na cobertura de stock são alertas operacionais, não regras oficiais de compra. A análise não cria previsões de procura nem recomenda quantidades de compra.
      </p>
    </main>
  );
}
