import { useState, useMemo, useCallback } from "react";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Table, TableBody, TableCell, TableHead, TableRow } from "@/components/ui/table";
import { Tabs as LucideTabs, TrendingUp, TrendingDown, FileText, AlertCircle, Loader2, Search, Mic } from "lucide-react";
import { runNexusIntelligence, IntentType, QuestionContext } from "@/lib/nexus-intelligence";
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
  [IntentType.sales_daily]: "Faturamento do dia atual",
  [IntentType.sales_best_day]: "Melhor dia com maior faturamento",
  [IntentType.top_products]: "Ranking de produtos mais vendidos",
  [IntentType.sector_growth]: "Setor com crescimento de vendas",
  [IntentType.sector_decline]: "Setor com queda de vendas",
  [IntentType.products_restock]: "Produtos que necessitam de reposição",
  [IntentType.china_products]: "Produtos China sem vendas registradas",
  [IntentType.supplier_prices]: "Fornecedores com melhores preços",
  [IntentType.abandoned_carts]: "Carrinhos abandonados totais",
  [IntentType.abandoned_recovery]: "Recuperação de carrinhos abandonados",
  [IntentType.pdv_performance]: "Desempenho do PDV (propostas e conversões)",
  [IntentType.high_margin]: "Produtos com maior margem de lucro",
  [IntentType.sales_evolution]: "Evolução das vendas nos últimos 90 dias",
  [IntentType.custom]: "Consulta personalizada",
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
  const { user: authUser, isAdmin: authIsAdmin } = useAuth();
  const [input, setInput] = useState<string>("");
  const [messages, setMessages] = useState<
    Array<{ role: "user" | "assistant"; content: string; intent?: IntentType }>()
  >([]);
  const [loading, setLoading] = useState(false);
  const [selectedSource, setSelectedSource] = useState<string[]>(["all"]);
  const [dateRange, setDateRange] = useState<{ from: string; to: string }>(
    { from: new Date(Date.now() - 30 * 86400000).toISOString().slice(0, 10), to: new Date().toISOString().slice(0, 10) }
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
      },
    ]);

    } catch (error) {
      console.error("[Nexus Intelligence]", error);
      toast.error(NEUX_INTELLIGENCE_ERROR);
      setMessages((prev) => [...prev, { role: "assistant", content: NEUX_INTELLIGENCE_ERROR }]);
    } finally {
      setLoading(false);
    }
  }, [loading, userRole, allowedSources, dateRange]);

  // Processar quando Enter for pressionado
  const onKeyDown = useCallback(
    (e: React.KeyboardEvent) => {
      if (e.key === "Enter" && !e.shiftKey) {
        e.preventDefault();
        handleSend(input);
        setInput("");
      }
    },
    [input],
  );

  // Limpar input após envio
  const onInputChange = useCallback((value: string) => {
    setInput(value);
  }, []);

  // Sugerir perguntas ao carregar


  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="p-4 bg-primary/10 border-b border-primary/20">
        <h1 className="text-xl font-bold text-primary">
          <FileText className="mr-2 w-4 h-4" /> Nexus Intelligence
        </h1>
        <p className="text-sm text-muted-foreground">
          Assistente de IA do NexusPro - Pergunte sobre o seu negócio
        </p>
      </div>

      {/* Estatísticas rápidas (linha superior) */}
      <div className="grid grid-cols-2 md:grid-cols-4 gap-2 mb-4">
        {[IntentType.sales_daily, IntentType.top_products, IntentType.abandoned_carts, IntentType.pdv_performance].map(
          (intent) => {
            const desc = INTENT_DESCRIPTIONS[intent];
            return (
              <div
                key={intent}
                className="p-3 rounded-lg bg-card hover:bg-primary/5 transition-colors cursor-pointer"
                onClick={() => setInput(BASE_QUESTIONS.find((q) => INTENT_DESCRIPTIONS[q as IntentType] === desc) || "")}
              >
                <div className="text-xs font-mono uppercase tracking-widest text-muted-foreground mb-1">
                  {intent}
                </div>
                <p className="text-sm">{desc}</p>
              </div>
            );
          }
        )}
      </div>

      {/* Área de mensagens */}
      <div className="h-[400px] overflow-y-auto space-y-4 p-4 bg-card rounded-lg">
        {/* Mensagens anteriores */}
        {messages.length === 0 && (
          <p className="text-sm text-muted-foreground text-center">
            {NEUX_INTELLIGENCE_EMPTY}
          </p>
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
                  ? <LucideTabs className="text-primary" />
                  : <Loader2 className="text-secondary" />}
              </div>
              <div className="ml-3 flex-1 min-w-0">
                <p className={`font-medium ${msg.role === "user" ? "text-primary" : "text-foreground"}`}>
                  {msg.role === "user" ? "Você" : "Nexus"}
                </p>
                <p className={`text-sm mt-1 break-words whitespace-pre-wrap ${msg.role === "user" ? "text-muted-foreground" : "text-foreground"}`}>
                  {msg.content}
                </p>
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

        {/* Fallback quando não há mensagens */}
        {messages.length === 0 && !loading && (
          <p className="text-sm text-muted-foreground text-center">{NEUX_INTELLIGENCE_EMPTY}</p>
        )}
      </div>

      {/* Área de entrada */}
      <div className="p-4 bg-border border-t border-border">
        <div className="grid grid-cols-6 gap-2">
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
      <div className="p-4 bg-card rounded-lg mt-4">
        <h4 className="text-xs font-mono uppercase tracking-widest text-muted-foreground mb-2">
          Perguntas sugeridas
        </h4>
        <div className="grid grid-cols-2 gap-2">
          {baseQuestions.map((q) => (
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

// Base questions array - needs to be defined
const baseQuestions: string[] = [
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