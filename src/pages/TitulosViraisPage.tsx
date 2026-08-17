import { useState, useEffect } from "react";
import AppSidebar from "@/components/AppSidebar";
import { DashboardHeader } from "@/components/DashboardHeader";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Loader2, Zap, Copy, RefreshCw, Check, Sparkles } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { toast } from "sonner";
import { motion, AnimatePresence } from "framer-motion";

const TitulosViraisPage = () => {
  const [topic, setTopic] = useState("");
  const [isGenerating, setIsGenerating] = useState(false);
  const [results, setResults] = useState<string[]>([]);
  const [copiedIndex, setCopiedIndex] = useState<number | null>(null);
  const [language, setLanguage] = useState("Português do Brasil");
  const [masterPrompt, setMasterPrompt] = useState("");

  useEffect(() => {
    const load = async () => {
      const { data } = await supabase.from("system_settings").select("key, value");
      if (data) {
        data.forEach(item => {
          if (item.key === "creative_master_prompt") setMasterPrompt(item.value);
        });
      }
    };
    load();
  }, []);

  const handleGenerate = async () => {
    if (!topic.trim()) {
      toast.error("Por favor, digite um tema principal.");
      return;
    }

    setIsGenerating(true);
    try {
      const { data, error } = await supabase.functions.invoke("generate-content", {
        body: {
          mode: "viral_hooks",
          topic: topic,
          language_instruction: language,
          custom_master_prompt: masterPrompt,
        },
      });

      if (error) throw error;

      if (data?.frases) {
        setResults(data.frases);
        toast.success("Ideias geradas com sucesso!");
      } else {
        throw new Error("Formato de resposta inválido");
      }
    } catch (error: any) {
      console.error("Error generating hooks:", error);
      toast.error(error.message || "Erro ao gerar ideias.");
    } finally {
      setIsGenerating(false);
    }
  };

  const copyToClipboard = (text: string, index: number) => {
    navigator.clipboard.writeText(text);
    setCopiedIndex(index);
    toast.success("Copiado para a área de transferência!");
    setTimeout(() => setCopiedIndex(null), 2000);
  };

  return (
    <div className="flex min-h-screen bg-background">
      <AppSidebar />
      <main className="flex-1 p-4 sm:p-6 lg:p-8 overflow-auto">
        <DashboardHeader
          title="Gerador de Títulos Virais"
          subtitle="Crie frases de impacto e títulos magnéticos para suas redes sociais"
        />

        <div className="max-w-3xl mx-auto space-y-8">
          <Card className="border-primary/20 bg-primary/5">
            <CardHeader>
              <CardTitle className="flex items-center gap-2">
                <Zap className="w-5 h-5 text-primary" />
                Configurar Tema
              </CardTitle>
            </CardHeader>
            <CardContent className="space-y-4">
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <div className="space-y-2">
                  <Label>Idioma</Label>
                  <Input 
                    value={language} 
                    onChange={(e) => setLanguage(e.target.value)}
                    placeholder="Português do Brasil..."
                  />
                </div>
                {masterPrompt && (
                  <div className="flex items-center gap-2 p-3 rounded-md bg-primary/10 border border-primary/20 h-[fit-content] mt-auto">
                    <Sparkles className="w-4 h-4 text-primary shrink-0" />
                    <span className="text-xs text-primary font-medium">Filtro Mestre Ativo</span>
                  </div>
                )}
              </div>
              <div className="space-y-2">
                <Label htmlFor="topic">Tema ou Palavra-chave</Label>
                <Input
                  id="topic"
                  placeholder="Digite o tema principal (ex: Felicidade, Sucesso, Liberdade)"
                  value={topic}
                  onChange={(e) => setTopic(e.target.value)}
                  onKeyDown={(e) => e.key === "Enter" && handleGenerate()}
                  className="h-12 bg-background border-primary/20 focus:border-primary transition-all text-base"
                />
              </div>
              <Button 
                onClick={handleGenerate} 
                disabled={isGenerating || !topic.trim()}
                className="w-full h-12 text-lg font-semibold group"
              >
                {isGenerating ? (
                  <>
                    <Loader2 className="mr-2 h-5 w-5 animate-spin" />
                    Processando...
                  </>
                ) : (
                  <>
                    <RefreshCw className="mr-2 h-5 w-5 group-hover:rotate-180 transition-transform duration-500" />
                    Gerar Ideias Virais
                  </>
                )}
              </Button>
            </CardContent>
          </Card>

          <AnimatePresence>
            {results.length > 0 && (
              <motion.div
                initial={{ opacity: 0, y: 20 }}
                animate={{ opacity: 1, y: 0 }}
                className="space-y-4"
              >
                <div className="flex items-center justify-between px-2">
                  <h3 className="text-sm font-bold uppercase tracking-wider text-muted-foreground flex items-center gap-2">
                    <Sparkles className="w-4 h-4 text-primary" />
                    Sugestões Geradas
                  </h3>
                  <span className="text-xs text-muted-foreground">{results.length} resultados</span>
                </div>
                
                <div className="space-y-3">
                  {results.map((frase, index) => (
                    <motion.div
                      key={index}
                      initial={{ opacity: 0, x: -20 }}
                      animate={{ opacity: 1, x: 0 }}
                      transition={{ delay: index * 0.1 }}
                    >
                      <Card className="group border-primary/10 hover:border-primary/40 transition-all bg-card/50 backdrop-blur-sm">
                        <CardContent className="p-4 flex items-center justify-between gap-4">
                          <p className="text-lg font-medium leading-relaxed flex-1">
                            {frase}
                          </p>
                          <Button
                            variant="ghost"
                            size="icon"
                            className="shrink-0 hover:bg-primary/10 hover:text-primary transition-colors"
                            onClick={() => copyToClipboard(frase, index)}
                          >
                            {copiedIndex === index ? (
                              <Check className="h-5 w-5 text-green-500" />
                            ) : (
                              <Copy className="h-5 w-5" />
                            )}
                          </Button>
                        </CardContent>
                      </Card>
                    </motion.div>
                  ))}
                </div>
              </motion.div>
            )}
          </AnimatePresence>
        </div>
      </main>
    </div>
  );
};

export default TitulosViraisPage;