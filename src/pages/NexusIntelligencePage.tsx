import { useState, useCallback } from "react";
import { format, subDays } from "date-fns";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { MessageSquare, Loader2, Sparkles } from "lucide-react";
import { runNexusIntelligence } from "@/lib/nexus-intelligence";
import type { IntentType, QuestionContext } from "@/lib/nexus-intelligence";
import { useAuth } from "@/hooks/useAuth";
import { toast } from "sonner";
import { cn } from "@/lib/utils";

const INITIAL_QUESTIONS = [
  "Quanto vendemos hoje?",
  "Quais os 20 produtos mais vendidos?",
  "Qual foi o melhor dia deste mês?",
  "Qual setor está a crescer?",
  "Quais produtos precisam de reposição?",
  "Quanto temos em carrinhos abandonados?",
  "Qual é o desempenho do PDV?",
  "Quais produtos têm maior margem?",
  "Qual foi a evolução das vendas nos últimos 90 dias?",
  "Quais fornecedores têm melhores preços?",
];

const INTENT_DESCRIPTIONS: Record<IntentType, string> = {
  ["sales_daily"]: "Faturamento do dia atual",
  ["sales_best_day"]: "Melhor dia com maior faturamento",
  ["top_products"]: "Ranking de produtos mais vendidos",
  ["sector_growth"]: "Setor com crescimento de vendas",
  ["sector_decline"]: "Setor com queda de vendas",
  ["products_restock"]: "Produtos que necessitam de reposição",
  ["china_products"]: "Produtos China sem vendas registradas",
  ["supplier_prices"]: "Fornecedores com melhores preços",
  ["abandoned_carts"]: "Carrinhos abandonados totais",
  ["abandoned_recovery"]: "Recuperação de carrinhos abandonados",
  ["pdv_performance"]: "Desempenho do PDV (propostas e conversões)",
  ["high_margin"]: "Produtos com maior margem de lucro",
  ["sales_evolution"]: "Evolução das vendas nos últimos 90 dias",
  ["custom"]: "Consulta personalizada",
};

const NEUX_INTELLIGENCE_WELCOME =
  "Bem-vindo ao Nexus Intelligence! Faça uma pergunta sobre o seu negócio e receba respostas baseadas em dados reais.";

const NEUX_INTELLIGENCE_EMPTY =
  "Digite uma pergunta acima ou selecione uma sugestão para começar.";

const NEUX_INTELLIGENCE_ERROR =
  "Desculpe, ocorreu um erro ao processar sua pergunta. Tente novamente.";

const NEUX_INTELLIGENCE_NO_DATA =
  "Não foram encontrados dados para esta pergunta. Tente reformular ou escolher outro período.";

export default function NexusIntelligencePage() {
  const { isAdmin: authIsAdmin } = useAuth();
  const [input, setInput] = useState<string>("");
  const [messages, setMessages] = useState<
    Array<{
      role: "user" | "assistant";
      content: string;
      intent?: IntentType;
      explanation?: string;
      dataSource?: string;
      confidence?: number;
    }>()
  >([]);
  const [loading, setLoading] = useState(false);
  const [dateRange, setDateRange] = useState<{ from: string; to: string }>(
    { from: format(subDays(new Date(), 30), "yyyy-MM-dd"), to: format(new Date(), "yyyy-MM-dd") }
  );

  // Obter contexto de usuário
  const userRole = authIsAdmin ? "admin" : "viewer";
  const allowedSources = authIsAdmin
    ? ["magento", "google-feed", "compras-china", "fiscal", "sales", "inventory", "pdv", "abandoned"]
    : ["sales", "inventory"];

  // Processar pergunta
  const handleSend = useCallback(async (question: string) => {
    const prompt = question.trim();
    if (!prompt || loading) return;

    setLoading(true);
    setMessages((prev) => [
      ...prev,
      { role: "user", content: prompt, intent: undefined },
    ]);

    // Contexto do usuário
    const context: QuestionContext = {
      user_role: userRole,
      allowed_sources: allowedSources,
      date_range: dateRange,
    };

    // Executar consulta de inteligência
    try {
    const result = await runNexusIntelligence(prompt, context);

    setMessages((prev) => [
      ...prev,
      {
        role: "assistant",
        content: result.answer,
        intent: result.intent,
        explanation: result.explanation,
        dataSource: result.data_source,
        confidence: result.confidence,
      },
    ]);

    } catch (error) {
      console.error("[Nexus Intelligence]", error);
      toast.error(NEUX_INTELLIGENCE_ERROR);
      setMessages((prev) => [...prev, { role: "assistant", content: NEUX_INTELLIGENCE_ERROR }]);
    } finally {
      setLoading(false);
    }
  }, [loading, userRole, dateRange]);

  // Processar quando Enter for pressionado
  const onKeyDown = useCallback(
    (e: React.KeyboardEvent) => {
      if (e.key === "Enter" && !e.shiftKey) {
        e.preventDefault();
        handleSend(input);
        setInput("");
      }
    },
    [input, handleSend],
  );

  // Limpar input após envio
  const onInputChange = useCallback((value: string) => {
    setInput(value);
  }, []);

  // Sugerir perguntas ao carregar


  return (
    <div className="space-y-6">
      {/* Header */}
      <section className="relative overflow-hidden rounded-2xl border border-primary/20 bg-gradient-to-br from-primary/10 via-card to-accent/10 p-5 sm:p-7 shadow-sm">
        <div className="flex items-start gap-4">
          <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl bg-primary text-primary-foreground shadow-md">
            <Sparkles className="h-6 w-6" />
          </div>
          <div className="min-w-0">
            <Badge variant="outline" className="mb-2">NEXUSPRO INTELLIGENCE</Badge>
            <h1 className="text-2xl sm:text-3xl font-semibold tracking-tight text-foreground">Inteligência do negócio</h1>
            <p className="mt-1 max-w-2xl text-sm text-muted-foreground">Faça perguntas sobre vendas, produtos, compras, estoque, PDV e recuperação. As respostas dependem dos dados e das fontes autorizadas.</p>
          </div>
        </div>
      </section>

      {/* Consultas rápidas: atalhos para perguntas, não indicadores numéricos */}
      <section aria-labelledby="nexus-quick-questions">
        <h2 id="nexus-quick-questions" className="mb-3 text-sm font-semibold text-foreground">Consultas rápidas</h2>
        <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-3 mb-4">
        {["sales_daily", "top_products", "abandoned_carts", "pdv_performance"].map(
          (intent) => {
            const desc = INTENT_DESCRIPTIONS[intent];
            return (
              <button
                key={intent}
                type="button"
                className="group rounded-xl border border-border bg-card p-4 text-left shadow-sm hover:border-primary/40 hover:shadow-md focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary transition-all"
                onClick={() => setInput(INITIAL_QUESTIONS.find((q) => {
                  const intentQuestions: Partial<Record<IntentType, string>> = {
                    ["sales_daily"]: "Quanto vendemos hoje?",
                    ["top_products"]: "Quais os 20 produtos mais vendidos?",
                    ["abandoned_carts"]: "Quanto temos em carrinhos abandonados?",
                    ["pdv_performance"]: "Qual é o desempenho do PDV?",
                  };
                  return q === intentQuestions[intent];
                }) || INITIAL_QUESTIONS[0])}
              >
                <span className="block text-xs font-mono uppercase tracking-widest text-muted-foreground mb-1">
                  {intent}
                </span>
                <span className="block text-sm text-foreground">{desc}</span>
                <span className="mt-2 block text-xs text-primary">Usar esta pergunta</span>
              </button>
            );
          }
        )}
        </div>
      </section>

      {/* Área de mensagens */}
      <div className="min-h-[320px] max-h-[560px] overflow-y-auto space-y-4 rounded-2xl border border-border bg-card p-4 sm:p-6 shadow-sm">
        {/* Mensagens anteriores */}
        {messages.length === 0 && (
          <div className="flex min-h-[220px] flex-col items-center justify-center text-center">
            <div className="mb-3 flex h-12 w-12 items-center justify-center rounded-2xl bg-primary/10 text-primary"><MessageSquare className="h-6 w-6" /></div>
            <p className="font-medium text-foreground">{NEUX_INTELLIGENCE_WELCOME}</p>
            <p className="mt-1 text-sm text-muted-foreground">{NEUX_INTELLIGENCE_EMPTY}</p>
          </div>
        )}

        {messages.map((msg, idx) => (
          <div
            key={idx}
            className={`p-3 rounded-lg ${
              msg.role === "user"
                ? "bg-primary/10 text-primary"
                : "bg-secondary/10 text-secondary"
            }`}
          >
            <div className="flex items-start">
              <div className="w-8 h-8 rounded-md flex items-center justify-center flex-shrink-0">
                {msg.role === "user"
                  ? <MessageSquare className="text-primary" />
                  : <Sparkles className="text-primary" />}
              </div>
              <div className="ml-3 flex-1 min-w-0">
                <p className={`font-medium ${msg.role === "user" ? "text-primary" : "text-foreground"}`}>
                  {msg.role === "user" ? "Você" : "Nexus"}
                </p>
                <p className={`text-sm mt-1 break-words whitespace-pre-wrap ${msg.role === "user" ? "text-muted-foreground" : "text-foreground"}`}>
                  {msg.content}
                </p>
                {msg.role === "assistant" && (msg.dataSource || msg.explanation) && (
                  <div className="mt-3 space-y-1 border-t border-border/60 pt-2">
                    {msg.dataSource && (
                      <p className="text-xs text-muted-foreground">
                        <span className="font-medium text-foreground">Fonte:</span> {msg.dataSource}
                      </p>
                    )}
                    {msg.explanation && (
                      <p className="text-xs text-muted-foreground">{msg.explanation}</p>
                    )}
                    {typeof msg.confidence === "number" && (
                      <p className="text-xs text-muted-foreground">
                        Confiança da interpretação: {Math.round(msg.confidence)}%
                      </p>
                    )}
                  </div>
                )}
              </div>
            </div>
          </div>
        ))}

        {/* Loading state */}
        {loading && (
          <div className="p-3 rounded-lg bg-card text-center">
            <Loader2 className="mr-2 h-4 w-4 animate-spin" />
            <span className="text-sm text-muted-foreground">Pensando...</span>
          </div>
        )}

      </div>

      {/* Área de entrada */}
      <div className="rounded-2xl border border-border bg-card p-3 sm:p-4 shadow-sm">
        <div className="flex flex-col sm:flex-row gap-2">
          <Input
            placeholder="Faça uma pergunta sobre o seu negócio..."
            value={input}
            onChange={onInputChange}
            onKeyDown={onKeyDown}
            disabled={loading}
            className="flex-1 rounded-lg border border-border p-3"
          />
          <Button
            onClick={() => { handleSend(input); setInput(""); }}
            disabled={loading || !input.trim()}
            className="rounded-lg border border-primary px-4 py-2 text-sm font-medium text-primary hover:bg-primary/5"
          >
            {loading ? "Analisando..." : "Enviar"}
          </Button>
        </div>
      </div>

      {/* Sugestões rápidas abaixo */}
      {/** Sugestões rápidas */}
      <div className="rounded-2xl border border-border bg-card p-4 mt-4 shadow-sm">
        <h4 className="text-xs font-mono uppercase tracking-widest text-muted-foreground mb-2">
          Perguntas sugeridas
        </h4>
        <div className="grid grid-cols-2 gap-2">
          {INITIAL_QUESTIONS.map((q) => (
            <Button
              key={q}
              className="text-xs text-primary hover:text-primary-600 rounded-sm py-1.5 px-3 transition-colors"
              onClick={() => setInput(q)}
            >
              {q}
            </Button>
          ))}
        </div>
      </div>
    </div>
  );
}