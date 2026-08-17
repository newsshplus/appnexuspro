import { useState, useCallback } from "react";
import { motion, AnimatePresence } from "framer-motion";
import {
  Mic,
  Sparkles,
  Users,
  Shuffle,
  Edit3,
  Volume2,
  ChevronRight,
  ChevronLeft,
  Star,
  Copy,
  Play,
  Loader2,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Switch } from "@/components/ui/switch";
import { useToast } from "@/hooks/use-toast";
import { useI18n } from "@/contexts/I18nContext";
import type { AppStep, Agent, CopyVariation, CombinedCreative, GeneratedAudio } from "@/types/voxcopy";
import { DEFAULT_AGENTS, NEURAL_VOICES } from "@/types/voxcopy";
import { generateCopyVariations, mixCopyVariations, refineCopy } from "@/services/copyService";
import { ContentLanguageSelector } from "@/components/ContentLanguageSelector";

const STEPS: { key: AppStep; label: string; icon: React.ElementType }[] = [
  { key: "setup", label: "Briefing", icon: Sparkles },
  { key: "agents", label: "Agentes", icon: Users },
  { key: "combination", label: "Mixagem", icon: Shuffle },
  { key: "editor", label: "Editor", icon: Edit3 },
  { key: "audio", label: "Áudio", icon: Volume2 },
];

export default function EstudioCopy() {
  const { toast } = useToast();
  const { copyLanguage: globalCopyLang } = useI18n();
  const [currentStep, setCurrentStep] = useState<AppStep>("setup");
  const [isLoading, setIsLoading] = useState(false);
  const [contentLang, setContentLang] = useState<string>(globalCopyLang || "pt-PT");

  const [briefing, setBriefing] = useState("");
  const [agents, setAgents] = useState<Agent[]>(DEFAULT_AGENTS);
  const [variations, setVariations] = useState<CopyVariation[]>([]);
  const [combinedCreatives, setCombinedCreatives] = useState<CombinedCreative[]>([]);
  const [selectedVariations, setSelectedVariations] = useState<string[]>([]);
  const [editingText, setEditingText] = useState("");
  const [refineInstruction, setRefineInstruction] = useState("");
  const [selectedVoice, setSelectedVoice] = useState<string>(NEURAL_VOICES[0].id);

  const stepIndex = STEPS.findIndex((s) => s.key === currentStep);

  const goNext = () => {
    if (stepIndex < STEPS.length - 1) setCurrentStep(STEPS[stepIndex + 1].key);
  };
  const goPrev = () => {
    if (stepIndex > 0) setCurrentStep(STEPS[stepIndex - 1].key);
  };

  const handleGenerate = useCallback(async () => {
    if (!briefing.trim()) {
      toast({ title: "Preencha o briefing", variant: "destructive" });
      return;
    }
    setIsLoading(true);
    try {
      const result = await generateCopyVariations(agents, briefing, undefined, contentLang);
      setVariations(result);
      toast({ title: "Variações geradas!", description: `${result.length} versões criadas pelos agentes.` });
      setCurrentStep("agents");
    } catch (e: any) {
      toast({ title: "Erro", description: e.message, variant: "destructive" });
    } finally {
      setIsLoading(false);
    }
  }, [briefing, agents, contentLang, toast]);

  const handleMix = useCallback(async () => {
    const selected = variations.filter((v) => selectedVariations.includes(v.id));
    if (selected.length < 2) {
      toast({ title: "Selecione pelo menos 2 variações para mixar", variant: "destructive" });
      return;
    }
    setIsLoading(true);
    try {
      const result = await mixCopyVariations(selected, undefined, contentLang);
      const combined: CombinedCreative = {
        id: `mix-${Date.now()}`,
        name: `Mix ${combinedCreatives.length + 1}`,
        headline: result.headline,
        body: result.body,
        cta: result.cta,
        sourceAgents: result.sourceAgents || [],
        isFavorite: false,
        createdAt: new Date().toISOString(),
      };
      setCombinedCreatives((prev) => [...prev, combined]);
      setEditingText(`${combined.headline}\n\n${combined.body}\n\n${combined.cta}`);
      toast({ title: "Copy mixada!", description: "Nova versão combinada criada." });
    } catch (e: any) {
      toast({ title: "Erro", description: e.message, variant: "destructive" });
    } finally {
      setIsLoading(false);
    }
  }, [variations, selectedVariations, combinedCreatives, contentLang, toast]);

  const handleRefine = useCallback(async () => {
    if (!editingText.trim() || !refineInstruction.trim()) return;
    setIsLoading(true);
    try {
      const refined = await refineCopy(editingText, refineInstruction, contentLang);
      setEditingText(refined);
      setRefineInstruction("");
      toast({ title: "Texto refinado!" });
    } catch (e: any) {
      toast({ title: "Erro", description: e.message, variant: "destructive" });
    } finally {
      setIsLoading(false);
    }
  }, [editingText, refineInstruction, contentLang, toast]);

  const toggleAgent = (id: string) => {
    setAgents((prev) => prev.map((a) => (a.id === id ? { ...a, isActive: !a.isActive } : a)));
  };

  const toggleVariationSelection = (id: string) => {
    setSelectedVariations((prev) => (prev.includes(id) ? prev.filter((v) => v !== id) : [...prev, id]));
  };

  return (
    <div className="space-y-4 sm:space-y-6">
      <div>
        <h1 className="text-lg sm:text-2xl font-bold flex items-center gap-2">
          <Mic className="h-5 w-5 sm:h-6 sm:w-6 text-primary" />
          Estúdio de Copy & Voz
        </h1>
        <p className="text-muted-foreground text-xs sm:text-sm mt-1">
          Copywriting estratégico com agentes IA + narração neural
        </p>
      </div>

      <div className="flex items-center gap-1.5 sm:gap-2 overflow-x-auto pb-2 -mx-1 px-1">
        {STEPS.map((step, i) => (
          <button
            key={step.key}
            onClick={() => setCurrentStep(step.key)}
            className={`flex items-center gap-1.5 sm:gap-2 px-2.5 sm:px-4 py-1.5 sm:py-2 rounded-lg text-xs sm:text-sm font-medium transition-all whitespace-nowrap ${
              currentStep === step.key
                ? "bg-primary/15 text-primary border border-primary/30"
                : i <= stepIndex
                ? "bg-secondary text-foreground"
                : "bg-muted/30 text-muted-foreground"
            }`}
          >
            <step.icon className="h-4 w-4" />
            {step.label}
          </button>
        ))}
      </div>

      <AnimatePresence mode="wait">
        <motion.div
          key={currentStep}
          initial={{ opacity: 0, x: 20 }}
          animate={{ opacity: 1, x: 0 }}
          exit={{ opacity: 0, x: -20 }}
          transition={{ duration: 0.2 }}
        >
          {currentStep === "setup" && (
            <Card>
              <CardHeader>
                <CardTitle className="flex items-center gap-2">
                  <Sparkles className="h-5 w-5 text-primary" />
                  Briefing do Projeto
                </CardTitle>
              </CardHeader>
              <CardContent className="space-y-4">
                <ContentLanguageSelector value={contentLang} onChange={setContentLang} />
                <div>
                  <label className="text-sm font-medium text-muted-foreground mb-2 block">
                    Descreva o que precisa (produto, público, objetivo, tom)
                  </label>
                  <Textarea
                    value={briefing}
                    onChange={(e) => setBriefing(e.target.value)}
                    placeholder="Ex: Preciso de copy para lançar um curso online de marketing digital para empreendedores portugueses. Tom profissional mas acessível. Objetivo: gerar leads para webinar gratuito."
                    className="min-h-[160px]"
                  />
                </div>
                <div className="flex justify-end">
                  <Button onClick={handleGenerate} disabled={isLoading || !briefing.trim()}>
                    {isLoading ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <Sparkles className="mr-2 h-4 w-4" />}
                    Gerar Variações com Agentes
                  </Button>
                </div>
              </CardContent>
            </Card>
          )}

          {currentStep === "agents" && (
            <div className="space-y-4">
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                {agents.map((agent) => (
                  <Card key={agent.id} className={`transition-all ${agent.isActive ? "border-primary/30" : "opacity-60"}`}>
                    <CardContent className="p-4 space-y-3">
                      <div className="flex items-center justify-between">
                        <h3 className="font-bold text-sm">{agent.name}</h3>
                        <Switch checked={agent.isActive} onCheckedChange={() => toggleAgent(agent.id)} />
                      </div>
                      <p className="text-xs text-muted-foreground">{agent.personality}</p>
                      <div className="flex gap-2">
                        <Badge variant="secondary" className="text-xs">{agent.style}</Badge>
                        <Badge variant="outline" className="text-xs">{agent.tone}</Badge>
                      </div>
                      <p className="text-xs italic text-muted-foreground/70">"{agent.examplePhrase}"</p>

                      {variations.filter((v) => v.agentId === agent.id).map((v) => (
                        <div key={v.id} className="mt-3 p-3 rounded-lg bg-muted/30 space-y-1">
                          <p className="text-sm font-semibold text-primary">{v.headline}</p>
                          <p className="text-xs text-muted-foreground line-clamp-3">{v.body}</p>
                          <p className="text-xs font-medium">{v.cta}</p>
                          <Button
                            size="sm"
                            variant={selectedVariations.includes(v.id) ? "default" : "outline"}
                            onClick={() => toggleVariationSelection(v.id)}
                            className="mt-2"
                          >
                            {selectedVariations.includes(v.id) ? "Selecionada ✓" : "Selecionar para Mix"}
                          </Button>
                        </div>
                      ))}
                    </CardContent>
                  </Card>
                ))}
              </div>
              <div className="flex justify-between">
                <Button variant="outline" onClick={goPrev}>
                  <ChevronLeft className="mr-1 h-4 w-4" /> Voltar
                </Button>
                <Button onClick={() => setCurrentStep("combination")} disabled={selectedVariations.length < 2}>
                  Mixar Selecionadas <ChevronRight className="ml-1 h-4 w-4" />
                </Button>
              </div>
            </div>
          )}

          {currentStep === "combination" && (
            <Card>
              <CardHeader>
                <CardTitle className="flex items-center gap-2">
                  <Shuffle className="h-5 w-5 text-primary" />
                  Motor de Mixagem
                </CardTitle>
              </CardHeader>
              <CardContent className="space-y-4">
                <p className="text-sm text-muted-foreground">
                  {selectedVariations.length} variações selecionadas para combinação.
                </p>
                <Button onClick={handleMix} disabled={isLoading}>
                  {isLoading ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <Shuffle className="mr-2 h-4 w-4" />}
                  Gerar Mix Final
                </Button>

                {combinedCreatives.length > 0 && (
                  <div className="space-y-3 mt-4">
                    <h3 className="text-sm font-semibold">Versões Combinadas:</h3>
                    {combinedCreatives.map((c) => (
                      <div key={c.id} className="p-4 rounded-lg bg-muted/30 border border-primary/20 space-y-2">
                        <div className="flex items-center justify-between">
                          <h4 className="font-bold text-sm text-primary">{c.headline}</h4>
                          <div className="flex gap-1">
                            <Button
                              size="sm"
                              variant="ghost"
                              onClick={() => {
                                setCombinedCreatives((prev) =>
                                  prev.map((cc) => (cc.id === c.id ? { ...cc, isFavorite: !cc.isFavorite } : cc))
                                );
                              }}
                            >
                              <Star className={`h-4 w-4 ${c.isFavorite ? "fill-primary text-primary" : ""}`} />
                            </Button>
                            <Button
                              size="sm"
                              variant="ghost"
                              onClick={() => {
                                navigator.clipboard.writeText(`${c.headline}\n\n${c.body}\n\n${c.cta}`);
                                toast({ title: "Copiado!" });
                              }}
                            >
                              <Copy className="h-4 w-4" />
                            </Button>
                          </div>
                        </div>
                        <p className="text-xs text-muted-foreground">{c.body}</p>
                        <p className="text-sm font-medium">{c.cta}</p>
                        <div className="flex gap-1">
                          {c.sourceAgents.map((a) => (
                            <Badge key={a} variant="secondary" className="text-xs">{a}</Badge>
                          ))}
                        </div>
                        <Button
                          size="sm"
                          variant="outline"
                          onClick={() => {
                            setEditingText(`${c.headline}\n\n${c.body}\n\n${c.cta}`);
                            setCurrentStep("editor");
                          }}
                        >
                          <Edit3 className="mr-1 h-3 w-3" /> Editar
                        </Button>
                      </div>
                    ))}
                  </div>
                )}

                <div className="flex justify-between mt-4">
                  <Button variant="outline" onClick={goPrev}>
                    <ChevronLeft className="mr-1 h-4 w-4" /> Voltar
                  </Button>
                  <Button onClick={() => setCurrentStep("editor")} disabled={combinedCreatives.length === 0}>
                    Editor <ChevronRight className="ml-1 h-4 w-4" />
                  </Button>
                </div>
              </CardContent>
            </Card>
          )}

          {currentStep === "editor" && (
            <Card>
              <CardHeader>
                <CardTitle className="flex items-center gap-2">
                  <Edit3 className="h-5 w-5 text-primary" />
                  Editor de Copy
                </CardTitle>
              </CardHeader>
              <CardContent className="space-y-4">
                <Textarea
                  value={editingText}
                  onChange={(e) => setEditingText(e.target.value)}
                  className="min-h-[200px] font-mono text-sm"
                  placeholder="Cole ou edite o texto aqui..."
                />
                <div className="flex gap-2">
                  <Input
                    value={refineInstruction}
                    onChange={(e) => setRefineInstruction(e.target.value)}
                    placeholder="Instrução de refinamento (ex: torna mais urgente, adiciona números...)"
                    className="flex-1"
                  />
                  <Button onClick={handleRefine} disabled={isLoading || !editingText.trim()}>
                    {isLoading ? <Loader2 className="h-4 w-4 animate-spin" /> : <Sparkles className="h-4 w-4" />}
                  </Button>
                </div>
                <div className="flex gap-2">
                  <Button
                    variant="outline"
                    onClick={() => {
                      navigator.clipboard.writeText(editingText);
                      toast({ title: "Copiado!" });
                    }}
                  >
                    <Copy className="mr-1 h-4 w-4" /> Copiar
                  </Button>
                  <Button variant="outline" onClick={() => setCurrentStep("audio")}>
                    <Volume2 className="mr-1 h-4 w-4" /> Enviar para Áudio
                  </Button>
                </div>
                <div className="flex justify-between mt-4">
                  <Button variant="outline" onClick={goPrev}>
                    <ChevronLeft className="mr-1 h-4 w-4" /> Voltar
                  </Button>
                  <Button onClick={goNext}>
                    Áudio <ChevronRight className="ml-1 h-4 w-4" />
                  </Button>
                </div>
              </CardContent>
            </Card>
          )}

          {currentStep === "audio" && (
            <Card>
              <CardHeader>
                <CardTitle className="flex items-center gap-2">
                  <Volume2 className="h-5 w-5 text-primary" />
                  Estúdio de Áudio Neural
                </CardTitle>
              </CardHeader>
              <CardContent className="space-y-4">
                <ContentLanguageSelector value={contentLang} onChange={setContentLang} label="Idioma da narração" />
                <div>
                  <label className="text-sm font-medium text-muted-foreground mb-2 block">
                    Texto para narrar
                  </label>
                  <Textarea
                    value={editingText}
                    onChange={(e) => setEditingText(e.target.value)}
                    className="min-h-[120px]"
                    placeholder="Cole o texto que deseja transformar em áudio..."
                  />
                </div>

                <div>
                  <label className="text-sm font-medium text-muted-foreground mb-2 block">
                    Voz Neural
                  </label>
                  <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-5 gap-2">
                    {NEURAL_VOICES.map((voice) => (
                      <button
                        key={voice.id}
                        onClick={() => setSelectedVoice(voice.id)}
                        className={`p-3 rounded-lg text-left transition-all text-xs ${
                          selectedVoice === voice.id
                            ? "bg-primary/15 border border-primary/40"
                            : "bg-muted/30 border border-border hover:border-primary/20"
                        }`}
                      >
                        <p className="font-semibold">{voice.name}</p>
                        <p className="text-muted-foreground">{voice.gender}</p>
                        <p className="text-muted-foreground/70 mt-1">{voice.style}</p>
                      </button>
                    ))}
                  </div>
                </div>

                <Button disabled={!editingText.trim()} className="w-full">
                  <Play className="mr-2 h-4 w-4" />
                  Gerar Narração com {NEURAL_VOICES.find((v) => v.id === selectedVoice)?.name}
                </Button>

                <p className="text-xs text-muted-foreground text-center">
                  Integração TTS neural — disponível em breve
                </p>

                <div className="flex justify-start mt-4">
                  <Button variant="outline" onClick={goPrev}>
                    <ChevronLeft className="mr-1 h-4 w-4" /> Voltar
                  </Button>
                </div>
              </CardContent>
            </Card>
          )}
        </motion.div>
      </AnimatePresence>
    </div>
  );
}
