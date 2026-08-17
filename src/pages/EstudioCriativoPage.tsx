import { useState, useEffect } from "react";
import { useNavigate } from "react-router-dom";
import AppSidebar from "@/components/AppSidebar";
import { DashboardHeader } from "@/components/DashboardHeader";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { Label } from "@/components/ui/label";
import { Loader2, Sparkles, Send, CheckCircle2, Copy, BrainCircuit, TrendingDown, Lightbulb } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { toast } from "sonner";
import { motion, AnimatePresence } from "framer-motion";
import { Badge } from "@/components/ui/badge";

interface DataSuggestion {
  sku: string;
  name: string;
  marginPct: number;
  soldLast30: number;
  price: number;
  cost: number;
}

interface Suggestion {
  id: string;
  formato: string;
  titulo_sugerido: string;
  descricao_formato: string;
  gatilhos_mentais: string[];
  exemplo_cta: string;
  plataforma?: string;
  formato_especifico?: string;
  tom_voz?: string;
  publico_alvo?: string;
}

interface Draft {
  title: string;
  content: string;
  platform?: string;
  format?: string;
  tone?: string;
  audience?: string;
}

const EstudioCriativoPage = () => {
  const navigate = useNavigate();
  const [rawIdea, setRawIdea] = useState("");
  const [isGenerating, setIsGenerating] = useState(false);
  const [suggestions, setSuggestions] = useState<Suggestion[]>([]);
  const [draft, setDraft] = useState<Draft | null>(null);
  const [language, setLanguage] = useState("Português do Brasil");
  const [masterPrompt, setMasterPrompt] = useState("");
  const [dataSuggestions, setDataSuggestions] = useState<DataSuggestion[]>([]);
  const [loadingDataSug, setLoadingDataSug] = useState(true);

  useEffect(() => {
    // Sugestões baseadas em dados: alta margem + baixa saída nos últimos 30 dias.
    // Sem IA — apenas cruzamento direto de tabelas.
    const loadDataSuggestions = async () => {
      try {
        const since = new Date();
        since.setDate(since.getDate() - 30);
        const sinceStr = since.toISOString().slice(0, 10);

        const [{ data: reports }, { data: products }] = await Promise.all([
          supabase
            .from("magento_product_reports")
            .select("sku, sold_count, report_date")
            .gte("report_date", sinceStr),
          supabase
            .from("products")
            .select("sku, name, average_cost_brl, last_sale_price_brl")
            .not("average_cost_brl", "is", null)
            .not("last_sale_price_brl", "is", null),
        ]);

        const soldBySku = new Map<string, number>();
        (reports || []).forEach((r: any) => {
          const cur = soldBySku.get(r.sku) || 0;
          soldBySku.set(r.sku, cur + (Number(r.sold_count) || 0));
        });

        const enriched: DataSuggestion[] = (products || [])
          .map((p: any) => {
            const cost = Number(p.average_cost_brl) || 0;
            const price = Number(p.last_sale_price_brl) || 0;
            if (cost <= 0 || price <= 0 || price <= cost) return null;
            const marginPct = ((price - cost) / price) * 100;
            const soldLast30 = soldBySku.get(p.sku) || 0;
            return {
              sku: p.sku,
              name: p.name || p.sku,
              marginPct,
              soldLast30,
              price,
              cost,
            } as DataSuggestion;
          })
          .filter((x): x is DataSuggestion => x !== null)
          .filter((x) => x.marginPct >= 20)
          // Score: prioriza margem alta e baixa saída
          .sort((a, b) => (b.marginPct / (1 + b.soldLast30)) - (a.marginPct / (1 + a.soldLast30)))
          .slice(0, 3);

        setDataSuggestions(enriched);
      } catch (e) {
        console.error("Erro carregando sugestões baseadas em dados", e);
      } finally {
        setLoadingDataSug(false);
      }
    };
    loadDataSuggestions();
  }, []);

  const applyDataSuggestion = (s: DataSuggestion) => {
    const prompt = `Quero criar um conteúdo destacando o produto "${s.name}" (SKU ${s.sku}).\n\n` +
      `Contexto de negócio (dados internos):\n` +
      `- Margem estimada: ${s.marginPct.toFixed(1)}%\n` +
      `- Preço médio de venda: R$ ${s.price.toFixed(2)}\n` +
      `- Vendas nos últimos 30 dias: ${s.soldLast30} unidade(s) — produto com baixa saída\n\n` +
      `Objetivo: aumentar a visibilidade e giro deste item, aproveitando a boa margem. ` +
      `Público-alvo, tom e formato ficam a seu critério com base no melhor apelo comercial.`;
    setRawIdea(prompt);
    toast.success("Ideia preenchida — ajuste como preferir e gere o plano.");
    setTimeout(() => {
      document.querySelector("textarea")?.scrollIntoView({ behavior: "smooth", block: "center" });
    }, 100);
  };

  useEffect(() => {
    const load = async () => {
      // Load imported data from blog/ebook if exists
      const importedData = sessionStorage.getItem("imported_creative_idea");
      if (importedData) {
        try {
          const parsed = JSON.parse(importedData);
          setRawIdea(`${parsed.title}\n\nContexto: ${parsed.context}`);
          sessionStorage.removeItem("imported_creative_idea");
          toast.success("Conteúdo importado do eBook com sucesso!");
        } catch (e) {
          console.error("Error parsing imported data", e);
        }
      }

      const { data } = await supabase.from("system_settings").select("key, value");
      if (data) {
        data.forEach(item => {
          if (item.key === "creative_master_prompt") setMasterPrompt(item.value);
          if (item.key === "creative_default_language") setLanguage(item.value);
        });
      }
    };
    load();
  }, []);

  const handleGenerate = async () => {
    if (!rawIdea.trim()) {
      toast.error("Por favor, descreva sua ideia primeiro.");
      return;
    }

    setIsGenerating(true);
    try {
      const { data, error } = await supabase.functions.invoke("generate-content", {
        body: {
          mode: "creative_studio",
          topic: rawIdea,
          language_instruction: `Escreva tudo em ${language}`,
          custom_master_prompt: masterPrompt,
        },
      });

      if (error) throw error;

      if (data?.opcoes_sugeridas) {
        setSuggestions(data.opcoes_sugeridas);
        toast.success("Sugestões geradas com sucesso!");
      } else {
        throw new Error("Formato de resposta inválido");
      }
    } catch (error: any) {
      console.error("Error generating suggestions:", error);
      toast.error(error.message || "Erro ao gerar sugestões.");
    } finally {
      setIsGenerating(false);
    }
  };

  const handleUseSuggestion = (suggestion: Suggestion) => {
    const draftContent = `Gatilhos Mentais:\n${suggestion.gatilhos_mentais.map(g => `- ${g}`).join("\n")}\n\nFormato Sugerido: ${suggestion.formato}\nDescrição: ${suggestion.descricao_formato}\n\nCTA Sugerido: ${suggestion.exemplo_cta}`;
    
    setDraft({
      title: suggestion.titulo_sugerido,
      content: draftContent,
      platform: suggestion.plataforma,
      format: suggestion.formato_especifico,
      tone: suggestion.tom_voz,
      audience: suggestion.publico_alvo
    });
    
    toast.success("Sugestão aplicada ao rascunho com configurações de público e tom!");
    
    // Smooth scroll to draft
    setTimeout(() => {
      document.getElementById("draft-section")?.scrollIntoView({ behavior: "smooth" });
    }, 100);
  };

  return (
    <div className="p-4 sm:p-6 lg:p-8">
      <DashboardHeader
        title="Estúdio Criativo"
        subtitle="Transforme suas ideias brutas em estratégias de conteúdo"
      />


        <div className="max-w-5xl mx-auto space-y-8">
          {/* Sugestões baseadas em dados (sem IA) */}
          {(loadingDataSug || dataSuggestions.length > 0) && (
            <Card className="border-amber-500/30 bg-amber-500/5">
              <CardHeader>
                <CardTitle className="flex items-center gap-2 text-base">
                  <Lightbulb className="w-5 h-5 text-amber-500" />
                  Sugestões baseadas em dados
                  <Badge variant="secondary" className="ml-2 text-xs">Alta margem · Baixa saída (30 dias)</Badge>
                </CardTitle>
              </CardHeader>
              <CardContent>
                {loadingDataSug ? (
                  <div className="flex items-center gap-2 text-sm text-muted-foreground">
                    <Loader2 className="w-4 h-4 animate-spin" /> Analisando catálogo…
                  </div>
                ) : (
                  <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
                    {dataSuggestions.map((s) => (
                      <div
                        key={s.sku}
                        className="rounded-lg border border-amber-500/20 bg-background p-3 flex flex-col gap-2"
                      >
                        <div className="flex items-start justify-between gap-2">
                          <p className="text-sm font-semibold leading-snug line-clamp-2">{s.name}</p>
                          <TrendingDown className="w-4 h-4 text-red-500 shrink-0 mt-0.5" />
                        </div>
                        <div className="text-xs text-muted-foreground space-y-0.5">
                          <div>SKU: <span className="font-mono">{s.sku}</span></div>
                          <div>Margem: <span className="font-bold text-green-600">{s.marginPct.toFixed(1)}%</span></div>
                          <div>Vendas 30d: <span className="font-bold">{s.soldLast30}</span></div>
                        </div>
                        <Button
                          size="sm"
                          variant="outline"
                          className="mt-auto border-amber-500/30 hover:bg-amber-500/10"
                          onClick={() => applyDataSuggestion(s)}
                        >
                          <Sparkles className="w-3.5 h-3.5 mr-1.5" />
                          Usar como ponto de partida
                        </Button>
                      </div>
                    ))}
                  </div>
                )}
                <p className="text-[11px] text-muted-foreground mt-3">
                  Cruzamento direto entre <span className="font-mono">products</span> (custo/preço) e{" "}
                  <span className="font-mono">magento_product_reports</span> (últimos 30 dias). Você decide se usa.
                </p>
              </CardContent>
            </Card>
          )}

          {/* Input Section */}
          <Card className="border-primary/20 bg-primary/5">
            <CardHeader>
              <CardTitle className="flex items-center gap-2">
                <BrainCircuit className="w-5 h-5 text-primary" />
                Minha Ideia Bruta
              </CardTitle>
            </CardHeader>
            <CardContent className="space-y-4">
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <div className="space-y-2">
                  <Label>Idioma de Saída</Label>
                  <Input 
                    value={language} 
                    onChange={(e) => setLanguage(e.target.value)}
                    placeholder="Ex: Português do Brasil, Inglês, Espanhol..."
                  />
                </div>
                {masterPrompt && (
                  <div className="flex items-center gap-2 p-3 rounded-md bg-primary/10 border border-primary/20 h-[fit-content] mt-auto">
                    <Sparkles className="w-4 h-4 text-primary shrink-0" />
                    <span className="text-xs text-primary font-medium">Prompt Mestre Ativo (Configurado no Admin)</span>
                  </div>
                )}
              </div>
              <div className="space-y-2">
                <Textarea
                  placeholder="Descreva sua ideia, incluindo o tema principal, público-alvo, objetivos e eventuais palavras-chave."
                  value={rawIdea}
                  onChange={(e) => setRawIdea(e.target.value)}
                  className="min-h-[150px] bg-background border-primary/20 focus:border-primary transition-all text-base"
                />
              </div>
              <div className="flex flex-col sm:flex-row gap-3">
                <Button 
                  onClick={handleGenerate} 
                  disabled={isGenerating || !rawIdea.trim()}
                  className="flex-1 h-12 text-lg font-semibold shadow-lg shadow-primary/20"
                >
                  {isGenerating ? (
                    <>
                      <Loader2 className="mr-2 h-5 w-5 animate-spin" />
                      Gerando Plano de Ação Viral...
                    </>
                  ) : (
                    <>
                      <Sparkles className="mr-2 h-5 w-5" />
                      Gerar Plano de Ação Ideal
                    </>
                  )}
                </Button>
                {rawIdea && (
                  <Button variant="outline" className="h-12" onClick={() => setRawIdea("")}>
                    Limpar
                  </Button>
                )}
              </div>
            </CardContent>
          </Card>

          {/* Suggestions List */}
          <AnimatePresence>
            {suggestions.length > 0 && (
              <motion.div
                initial={{ opacity: 0, y: 20 }}
                animate={{ opacity: 1, y: 0 }}
                className="grid grid-cols-1 md:grid-cols-3 gap-6"
              >
                {suggestions.map((suggestion, index) => (
                  <motion.div
                    key={suggestion.id}
                    initial={{ opacity: 0, scale: 0.95 }}
                    animate={{ opacity: 1, scale: 1 }}
                    transition={{ delay: index * 0.1 }}
                  >
                    <Card className="h-full flex flex-col border-primary/10 hover:border-primary/30 transition-all hover:shadow-lg bg-card">
                      <CardHeader className="pb-3">
                        <Badge variant="secondary" className="w-fit mb-2">
                          {suggestion.formato}
                        </Badge>
                        <CardTitle className="text-xl font-bold leading-tight">
                          {suggestion.titulo_sugerido}
                        </CardTitle>
                      </CardHeader>
                      <CardContent className="flex-1 space-y-4">
                        <p className="text-sm text-muted-foreground italic">
                          {suggestion.descricao_formato}
                        </p>
                        
                        <div className="space-y-2">
                          <Label className="text-xs font-bold uppercase tracking-wider text-primary">Gatilhos Mentais</Label>
                          <ul className="space-y-1.5">
                            {suggestion.gatilhos_mentais.map((gatilho, i) => (
                              <li key={i} className="flex items-start gap-2 text-sm">
                                <CheckCircle2 className="w-4 h-4 text-green-500 shrink-0 mt-0.5" />
                                <span>{gatilho}</span>
                              </li>
                            ))}
                          </ul>
                        </div>

                        <div className="pt-2 border-t border-border">
                          <Label className="text-xs font-bold uppercase tracking-wider text-primary">CTA Sugerido</Label>
                          <p className="text-sm font-medium mt-1">{suggestion.exemplo_cta}</p>
                        </div>

                        <Button 
                          variant="outline" 
                          className="w-full mt-auto border-primary/20 hover:bg-primary/10 hover:text-primary transition-colors"
                          onClick={() => handleUseSuggestion(suggestion)}
                        >
                          <Send className="mr-2 h-4 w-4" />
                          Usar esta Sugestão
                        </Button>
                      </CardContent>
                    </Card>
                  </motion.div>
                ))}
              </motion.div>
            )}
          </AnimatePresence>

          {/* Draft Section */}
          <AnimatePresence>
            {draft && (
              <motion.div
                id="draft-section"
                initial={{ opacity: 0, y: 20 }}
                animate={{ opacity: 1, y: 0 }}
                className="pt-8"
              >
                <Card className="border-green-500/20 bg-green-500/5">
                  <CardHeader>
                    <CardTitle className="flex items-center gap-2">
                      <Copy className="w-5 h-5 text-green-500" />
                      Rascunho de Postagem
                    </CardTitle>
                  </CardHeader>
                  <CardContent className="space-y-4">
                    <div className="space-y-2">
                      <Label>Título do Post</Label>
                      <Textarea 
                        value={draft.title}
                        onChange={(e) => setDraft({ ...draft, title: e.target.value })}
                        className="font-bold text-lg"
                      />
                    </div>
                    <div className="space-y-2">
                      <Label>Conteúdo e Referências</Label>
                      <Textarea 
                        value={draft.content}
                        onChange={(e) => setDraft({ ...draft, content: e.target.value })}
                        className="min-h-[200px] text-base leading-relaxed"
                      />
                    </div>
                    <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-4 pb-4">
                      <div className="space-y-1">
                        <Label className="text-xs text-muted-foreground uppercase font-bold">Público Alvo Sugerido</Label>
                        <Input 
                          value={draft.audience || ""} 
                          onChange={(e) => setDraft({ ...draft, audience: e.target.value })}
                          className="h-8 text-sm"
                        />
                      </div>
                      <div className="space-y-1">
                        <Label className="text-xs text-muted-foreground uppercase font-bold">Tom de Voz</Label>
                        <Input 
                          value={draft.tone || ""} 
                          onChange={(e) => setDraft({ ...draft, tone: e.target.value })}
                          className="h-8 text-sm"
                        />
                      </div>
                      <div className="space-y-1">
                        <Label className="text-xs text-muted-foreground uppercase font-bold">Plataforma</Label>
                        <Input 
                          value={draft.platform || ""} 
                          onChange={(e) => setDraft({ ...draft, platform: e.target.value })}
                          className="h-8 text-sm"
                        />
                      </div>
                      <div className="space-y-1">
                        <Label className="text-xs text-muted-foreground uppercase font-bold">Formato Ideal</Label>
                        <Input 
                          value={draft.format || ""} 
                          onChange={(e) => setDraft({ ...draft, format: e.target.value })}
                          className="h-8 text-sm"
                        />
                      </div>
                    </div>
                    <div className="flex justify-end gap-3">
                      <Button variant="outline" onClick={() => setDraft(null)}>Descartar</Button>
                      <Button 
                        className="bg-primary hover:bg-primary/90 text-white"
                        onClick={() => {
                          sessionStorage.setItem("imported_creative_draft", JSON.stringify(draft));
                          toast.success("Importando para o Hub de Conteúdo...");
                          navigate("/criativos");
                        }}
                      >
                        <Sparkles className="mr-2 h-4 w-4" />
                        Importar Criativo
                      </Button>
                    </div>
                  </CardContent>
                </Card>
              </motion.div>
            )}
        </AnimatePresence>
      </div>
    </div>
  );
};

export default EstudioCriativoPage;