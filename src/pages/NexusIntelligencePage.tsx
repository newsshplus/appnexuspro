import { useCallback, useEffect, useRef, useState } from "react";
import type { KeyboardEvent } from "react";
import { format, subDays } from "date-fns";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { MessageSquare, Loader2, Sparkles, RotateCcw, Trash2, Database, AlertCircle, XCircle } from "lucide-react";
import { runNexusIntelligence } from "@/lib/nexus-intelligence";
import type { IntentType, QuestionContext } from "@/lib/nexus-intelligence";
import { useAuth } from "@/hooks/useAuth";
import { toast } from "sonner";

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
  sales_daily: "Faturamento do dia atual",
  sales_best_day: "Melhor dia com maior faturamento",
  top_products: "Ranking de produtos mais vendidos",
  sector_growth: "Setor com crescimento de vendas",
  sector_decline: "Setor com queda de vendas",
  products_restock: "Produtos que necessitam de reposição",
  china_products: "Produtos China sem vendas registadas",
  supplier_prices: "Fornecedores com melhores preços",
  abandoned_carts: "Carrinhos abandonados totais",
  abandoned_recovery: "Recuperação de carrinhos abandonados",
  pdv_performance: "Desempenho do PDV (propostas e conversões)",
  high_margin: "Produtos com maior margem",
  sales_evolution: "Evolução das vendas nos últimos 90 dias",
  custom: "Consulta personalizada",
};

const QUICK_QUESTIONS: Array<{ intent: IntentType; question: string }> = [
  { intent: "sales_daily", question: "Quanto vendemos hoje?" },
  { intent: "top_products", question: "Quais os 20 produtos mais vendidos?" },
  { intent: "abandoned_carts", question: "Quanto temos em carrinhos abandonados?" },
  { intent: "pdv_performance", question: "Qual é o desempenho do PDV?" },
];

type ChatMessage = {
  id: number;
  role: "user" | "assistant";
  content: string;
  intent?: IntentType;
  explanation?: string;
  dataSource?: string;
  confidence?: number;
  success?: boolean;
  retryQuestion?: string;
  suggestions?: string[];
};

const WELCOME =
  "Bem-vindo ao Nexus Intelligence! Faça uma pergunta sobre o seu negócio e receba respostas baseadas nos dados disponíveis e nas suas permissões.";

export default function NexusIntelligencePage() {
  const { isAdmin: authIsAdmin, sellerAssignment } = useAuth();
  const [input, setInput] = useState("");
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [loading, setLoading] = useState(false);
  const sendingRef = useRef(false);
  const abortControllerRef = useRef<AbortController | null>(null);
  const messageIdRef = useRef(0);

  const userRole: QuestionContext["user_role"] = authIsAdmin
    ? "admin"
    : sellerAssignment
      ? "seller"
      : "viewer";
  // Este filtro melhora a experiência; a autorização efectiva é sempre aplicada pela RLS.
  const allowedSources: QuestionContext["allowed_sources"] = authIsAdmin
    ? ["magento", "google-feed", "compras-china", "fiscal", "sales", "inventory", "pdv", "abandoned"]
    : ["sales", "inventory"];

  useEffect(() => () => {
    abortControllerRef.current?.abort();
  }, []);

  const cancelCurrentQuery = () => {
    abortControllerRef.current?.abort();
  };

  const handleSend = useCallback(async (question: string, useConversationContext = true) => {
    const prompt = question.trim();
    if (!prompt || sendingRef.current) return;

    sendingRef.current = true;
    setLoading(true);
    const controller = new AbortController();
    abortControllerRef.current = controller;
    const userMessageId = ++messageIdRef.current;
    setMessages((prev) => [...prev, { id: userMessageId, role: "user", content: prompt }]);

    const previousMessage = useConversationContext
      ? [...messages].reverse().find((message) => message.role === "assistant" && message.success)
      : undefined;
    const context: QuestionContext = {
      user_role: userRole,
      previous_intent: previousMessage?.intent,
      previous_answer: previousMessage?.content,
      previous_explanation: previousMessage?.explanation,
      previous_data_source: previousMessage?.dataSource,
      allowed_sources: allowedSources,
      signal: controller.signal,
      date_range: {
        from: format(subDays(new Date(), 30), "yyyy-MM-dd"),
        to: format(new Date(), "yyyy-MM-dd"),
      },
    };

    try {
      const result = await runNexusIntelligence(prompt, context);
      setMessages((prev) => [
        ...prev,
        {
          id: ++messageIdRef.current,
          role: "assistant",
          content: result.answer || "A consulta terminou sem devolver uma resposta.",
          intent: result.intent,
          explanation: result.explanation,
          dataSource: result.data_source,
          confidence: result.confidence,
          success: result.success,
          retryQuestion: result.success ? undefined : prompt,
          suggestions: result.suggestions || [],
        },
      ]);

      if (!result.success) {
        if (result.answer.toLowerCase().includes("cancelada")) {
          toast.info("Consulta cancelada.");
        } else {
          toast.error("A consulta não foi concluída. Consulte o detalhe apresentado na conversa.");
        }
      }
    } catch (error) {
      console.error("[Nexus Intelligence]", error);
      const detail = error instanceof Error ? error.message : "Erro inesperado ao consultar os dados.";
      setMessages((prev) => [
        ...prev,
        {
          id: ++messageIdRef.current,
          role: "assistant",
          content: `Não foi possível concluir a consulta. ${detail}`,
          success: false,
          retryQuestion: prompt,
        },
      ]);
      toast.error("O Nexus Intelligence não conseguiu concluir a consulta.");
    } finally {
      if (abortControllerRef.current === controller) abortControllerRef.current = null;
      sendingRef.current = false;
      setLoading(false);
    }
  }, [userRole, allowedSources, messages]);

  const submitInput = () => {
    if (!input.trim() || loading) return;
    const question = input;
    setInput("");
    void handleSend(question);
  };

  const onKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
    if (event.key === "Enter" && !event.shiftKey) {
      event.preventDefault();
      submitInput();
    }
  };

  const clearConversation = () => {
    if (sendingRef.current) return;
    setMessages([]);
  };

  return (
    <div className="mx-auto w-full max-w-6xl space-y-6">
      <section className="relative overflow-hidden rounded-2xl border border-primary/20 bg-gradient-to-br from-primary/10 via-card to-accent/10 p-5 shadow-sm sm:p-7">
        <div className="flex flex-col gap-4 sm:flex-row sm:items-start">
          <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl bg-primary text-primary-foreground shadow-md">
            <Sparkles className="h-6 w-6" />
          </div>
          <div className="min-w-0 flex-1">
            <Badge variant="outline" className="mb-2">NEXUSPRO INTELLIGENCE</Badge>
            <h1 className="text-2xl font-semibold tracking-tight text-foreground sm:text-3xl">
              Assistente de inteligência
            </h1>
            <p className="mt-1 max-w-2xl text-sm text-muted-foreground">
              Consulte vendas, produtos, compras, stock, PDV e recuperação de carrinhos. Cada resposta identifica a fonte e informa quando os dados não estão disponíveis.
            </p>
          </div>
          <Badge variant={loading ? "outline" : "secondary"} className="w-fit shrink-0">
            <span className={loading ? "mr-1.5 h-2 w-2 animate-pulse rounded-full bg-amber-500" : "mr-1.5 h-2 w-2 rounded-full bg-emerald-500"} />
            {loading ? "A consultar" : "Disponível para consulta"}
          </Badge>
        </div>
      </section>

      <section aria-labelledby="nexus-quick-questions">
        <div className="mb-3 flex items-center justify-between gap-3">
          <h2 id="nexus-quick-questions" className="text-sm font-semibold text-foreground">
            Consultas rápidas
          </h2>
          {messages.length > 0 && (
            <Button type="button" variant="ghost" size="sm" onClick={clearConversation} disabled={loading}>
              <Trash2 className="mr-2 h-4 w-4" />
              Limpar conversa
            </Button>
          )}
        </div>
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-4">
          {QUICK_QUESTIONS.map(({ intent, question }) => (
            <button
              key={intent}
              type="button"
              disabled={loading}
              className="group rounded-xl border border-border bg-card p-4 text-left shadow-sm transition-all hover:border-primary/40 hover:shadow-md focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary disabled:cursor-not-allowed disabled:opacity-60"
              onClick={() => setInput(question)}
            >
              <span className="mb-1 block text-xs font-mono uppercase tracking-widest text-muted-foreground">
                {intent.replaceAll("_", " ")}
              </span>
              <span className="block text-sm font-medium text-foreground">
                {INTENT_DESCRIPTIONS[intent]}
              </span>
              <span className="mt-2 block text-xs text-primary">Preparar pergunta</span>
            </button>
          ))}
        </div>
      </section>

      <section className="overflow-hidden rounded-2xl border border-border bg-card shadow-sm" aria-label="Conversa com Nexus Intelligence">
        <div className="flex items-center justify-between border-b border-border px-4 py-3 sm:px-6">
          <div className="flex items-center gap-2">
            <MessageSquare className="h-4 w-4 text-primary" />
            <h2 className="text-sm font-semibold text-foreground">Conversa</h2>
            <Badge variant="outline">{messages.length} mensagens</Badge>
          </div>
          {loading && (
            <div className="flex items-center gap-2">
              <span className="flex items-center gap-2 text-xs text-muted-foreground" role="status">
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
                A consultar fontes...
              </span>
              <Button type="button" variant="outline" size="sm" onClick={cancelCurrentQuery}>
                <XCircle className="mr-1.5 h-3.5 w-3.5" />
                Cancelar
              </Button>
            </div>
          )}
        </div>

        <div className="max-h-[560px] min-h-[300px] space-y-4 overflow-y-auto p-4 sm:p-6" aria-live="polite">
          {messages.length === 0 && (
            <div className="flex min-h-[240px] flex-col items-center justify-center text-center">
              <div className="mb-3 flex h-12 w-12 items-center justify-center rounded-2xl bg-primary/10 text-primary">
                <Sparkles className="h-6 w-6" />
              </div>
              <p className="max-w-xl font-medium text-foreground">{WELCOME}</p>
              <p className="mt-2 text-sm text-muted-foreground">
                Escreva uma pergunta ou escolha uma consulta rápida para começar.
              </p>
            </div>
          )}

          {messages.map((message) => (
            <article
              key={message.id}
              className={`rounded-xl border p-3 sm:p-4 ${
                message.role === "user"
                  ? "ml-4 border-primary/20 bg-primary/5 sm:ml-16"
                  : message.success === false
                    ? "mr-2 border-destructive/30 bg-destructive/5 sm:mr-8"
                    : "mr-2 border-border bg-muted/40 sm:mr-8"
              }`}
            >
              <div className="mb-2 flex items-center gap-2">
                {message.role === "user" ? (
                  <MessageSquare className="h-4 w-4 text-primary" />
                ) : message.success === false ? (
                  <AlertCircle className="h-4 w-4 text-destructive" />
                ) : (
                  <Sparkles className="h-4 w-4 text-primary" />
                )}
                <span className="text-sm font-semibold text-foreground">
                  {message.role === "user" ? "Você" : "Nexus"}
                </span>
                {message.intent && <Badge variant="outline">{INTENT_DESCRIPTIONS[message.intent]}</Badge>}
                {message.success === false && <Badge variant="destructive">Consulta não concluída</Badge>}
              </div>
              <p className="whitespace-pre-wrap break-words text-sm leading-6 text-foreground">
                {message.content}
              </p>

              {message.role === "assistant" && (message.dataSource || message.explanation) && (
                <div className="mt-3 space-y-1.5 border-t border-border/70 pt-3">
                  {message.dataSource && (
                    <p className="flex items-center gap-1.5 text-xs text-muted-foreground">
                      <Database className="h-3.5 w-3.5" />
                      <span className="font-medium text-foreground">Fonte:</span> {message.dataSource}
                    </p>
                  )}
                  {message.explanation && (
                    <p className="text-xs text-muted-foreground">{message.explanation}</p>
                  )}
                  {typeof message.confidence === "number" && (
                    <p className="text-xs text-muted-foreground">
                      Confiança na interpretação: {Math.round(message.confidence)}%
                    </p>
                  )}
                </div>
              )}

              {message.role === "assistant" && message.suggestions && message.suggestions.length > 0 && (
                <div className="mt-3 flex flex-wrap gap-2">
                  {message.suggestions.map((suggestion) => (
                    <Button
                      key={suggestion}
                      type="button"
                      variant="outline"
                      size="sm"
                      disabled={loading}
                      onClick={() => setInput(suggestion)}
                    >
                      {suggestion}
                    </Button>
                  ))}
                </div>
              )}
              {message.role === "assistant" && message.success === false && message.retryQuestion && (
                <div className="mt-3 flex justify-end">
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    disabled={loading}
                    onClick={() => void handleSend(message.retryQuestion!, false)}
                  >
                    <RotateCcw className="mr-2 h-3.5 w-3.5" />
                    Repetir esta pergunta
                  </Button>
                </div>
              )}
            </article>
          ))}

          {loading && (
            <div className="mr-2 flex items-center gap-3 rounded-xl border border-border bg-muted/40 p-4 sm:mr-8">
              <Loader2 className="h-4 w-4 animate-spin text-primary" />
              <div>
                <p className="text-sm font-medium text-foreground">A analisar a pergunta</p>
                <p className="text-xs text-muted-foreground">A consultar as fontes autorizadas do NexusPro.</p>
              </div>
            </div>
          )}
        </div>

        <div className="border-t border-border bg-background/70 p-3 sm:p-4">
          <div className="flex flex-col gap-2 sm:flex-row">
            <Input
              placeholder="Faça uma pergunta sobre o seu negócio..."
              value={input}
              onChange={(value) => setInput(value)}
              onKeyDown={onKeyDown}
              disabled={loading}
              aria-label="Pergunta para o Nexus Intelligence"
              className="min-w-0 flex-1"
            />
            <Button type="button" onClick={submitInput} disabled={loading || !input.trim()} className="sm:min-w-28">
              {loading ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <MessageSquare className="mr-2 h-4 w-4" />}
              {loading ? "A analisar..." : "Enviar"}
            </Button>
          </div>
        </div>
      </section>

      <section className="rounded-2xl border border-border bg-card p-4 shadow-sm">
        <h3 className="mb-3 text-xs font-semibold uppercase tracking-widest text-muted-foreground">
          Perguntas sugeridas
        </h3>
        <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
          {INITIAL_QUESTIONS.map((question) => (
            <Button
              key={question}
              type="button"
              variant="ghost"
              disabled={loading}
              className="h-auto justify-start whitespace-normal py-2 text-left text-xs"
              onClick={() => setInput(question)}
            >
              {question}
            </Button>
          ))}
        </div>
      </section>
    </div>
  );
}
