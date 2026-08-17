import { useState } from "react";
import { motion, AnimatePresence } from "framer-motion";
import {
  Zap, TrendingUp, Lightbulb, Video, FileText, Palette, ArrowLeft, ArrowRight, Loader2, Check, Clock, Edit3,
} from "lucide-react";
import { Card, CardContent } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Progress } from "@/components/ui/progress";
import { useToast } from "@/hooks/use-toast";
import type { ViralStep, ViralUserSettings, ViralVideo, TopicIdea, VideoIdea, VideoScript, GeneratedAssets } from "@/types/viral";
import * as viralService from "@/services/viralService";
import Step1Onboarding from "@/components/viral/Step1Onboarding";
import CreationWorkflow from "@/components/viral/CreationWorkflow";

type ExtendedStep = ViralStep | "cta-editor";

const STEPS: { key: ExtendedStep; label: string; icon: React.ElementType }[] = [
  { key: "onboarding", label: "Configuração", icon: Zap },
  { key: "viral-finder", label: "Tendências", icon: TrendingUp },
  { key: "topics", label: "Tópicos", icon: Lightbulb },
  { key: "ideas", label: "Ideias", icon: Video },
  { key: "duration", label: "Duração", icon: Clock },
  { key: "script", label: "Roteiro", icon: FileText },
  { key: "cta-editor", label: "CTA", icon: Edit3 },
  { key: "assets", label: "Assets", icon: Palette },
];

const EstudioViral = () => {
  const { toast } = useToast();
  const [currentStep, setCurrentStep] = useState<ExtendedStep>("onboarding");
  const [loading, setLoading] = useState(false);

  const [settings, setSettings] = useState<ViralUserSettings>({
    niche: "", avatar: "", objective: "vender", productType: "", videoStyle: "Dinâmico e Rápido", defaultCTA: "Link na bio",
  });
  const [trendingVideos, setTrendingVideos] = useState<ViralVideo[]>([]);
  const [selectedVideo, setSelectedVideo] = useState<ViralVideo | null>(null);
  const [topics, setTopics] = useState<TopicIdea[]>([]);
  const [selectedTopic, setSelectedTopic] = useState<TopicIdea | null>(null);
  const [selectedIdea, setSelectedIdea] = useState<VideoIdea | null>(null);
  const [duration, setDuration] = useState("30s");
  const [script, setScript] = useState<VideoScript | null>(null);
  const [assets, setAssets] = useState<GeneratedAssets | null>(null);

  const stepIndex = STEPS.findIndex((s) => s.key === currentStep);
  const progress = ((stepIndex + 1) / STEPS.length) * 100;

  const runWithLoading = async (fn: () => Promise<void>) => {
    setLoading(true);
    try { await fn(); } catch (e: any) {
      toast({ title: "Erro", description: e.message || "Erro inesperado", variant: "destructive" });
    } finally { setLoading(false); }
  };

  const handleGenerateTopics = () => runWithLoading(async () => {
    if (!selectedVideo) return;
    const results = await viralService.generateTopicIdeas(selectedVideo, settings);
    setTopics(results);
    setCurrentStep("topics");
  });

  const isWorkflowStep = ["ideas", "duration", "script", "cta-editor", "assets"].includes(currentStep);

  return (
    <div className="space-y-6">
      <motion.div initial={{ opacity: 0, y: -20 }} animate={{ opacity: 1, y: 0 }}>
        <div className="flex items-center gap-3 mb-1">
          <div className="h-10 w-10 rounded-lg bg-gradient-to-br from-primary to-accent flex items-center justify-center">
            <Zap className="h-5 w-5 text-primary-foreground" />
          </div>
          <div>
            <h1 className="text-2xl sm:text-3xl font-bold tracking-tight">Estúdio Viral</h1>
            <p className="text-muted-foreground text-sm">Motor de inteligência ViralMaker IA</p>
          </div>
        </div>
      </motion.div>

      <div className="space-y-2">
        <div className="flex items-center justify-between text-xs text-muted-foreground">
          <span>Etapa {stepIndex + 1} de {STEPS.length}: {STEPS[stepIndex]?.label}</span>
          <span>{Math.round(progress)}%</span>
        </div>
        <Progress value={progress} className="h-2" />
      </div>

      <AnimatePresence mode="wait">
        <motion.div key={currentStep} initial={{ opacity: 0, x: 30 }} animate={{ opacity: 1, x: 0 }} exit={{ opacity: 0, x: -30 }} transition={{ duration: 0.3 }}>

          {currentStep === "onboarding" && (
            <Step1Onboarding
              initialSettings={settings}
              onSave={(s) => {
                setSettings(s);
                runWithLoading(async () => {
                  const results = await viralService.analyzeTrendingVideos(s);
                  setTrendingVideos(results);
                  setCurrentStep("viral-finder");
                });
              }}
            />
          )}

          {currentStep === "viral-finder" && (
            <div className="space-y-4">
              <div className="flex items-center justify-between">
                <h2 className="text-xl font-semibold flex items-center gap-2"><TrendingUp className="h-5 w-5 text-primary" /> Vídeos Virais Detetados</h2>
                <Button variant="outline" size="sm" onClick={() => setCurrentStep("onboarding")}><ArrowLeft className="mr-1 h-4 w-4" /> Voltar</Button>
              </div>
              <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
                {trendingVideos.map((v) => (
                  <Card key={v.id} className={`cursor-pointer transition-all hover:scale-[1.02] ${selectedVideo?.id === v.id ? "ring-2 ring-primary border-primary" : "border-border"}`}
                    onClick={() => setSelectedVideo(v)}>
                    <CardContent className="p-4 space-y-3">
                      <div className="flex items-start justify-between">
                        <h3 className="font-semibold text-sm leading-tight">{v.title}</h3>
                        {selectedVideo?.id === v.id && <Check className="h-5 w-5 text-primary shrink-0" />}
                      </div>
                      <p className="text-xs text-muted-foreground">{v.analysis}</p>
                      <div className="flex flex-wrap gap-1">
                        {v.emotions?.map((e) => <Badge key={e} variant="secondary" className="text-[10px]">{e}</Badge>)}
                      </div>
                      <div className="flex flex-wrap gap-1">
                        {v.triggers?.map((t) => <Badge key={t} variant="outline" className="text-[10px]">{t}</Badge>)}
                      </div>
                      <p className="text-[10px] text-muted-foreground">⏱ {v.avgDuration}</p>
                    </CardContent>
                  </Card>
                ))}
              </div>
              <Button onClick={handleGenerateTopics} disabled={loading || !selectedVideo} className="w-full">
                {loading ? <><Loader2 className="mr-2 h-4 w-4 animate-spin" /> Gerando tópicos...</> : <><ArrowRight className="mr-2 h-4 w-4" /> Gerar Tópicos</>}
              </Button>
            </div>
          )}

          {currentStep === "topics" && (
            <div className="space-y-4">
              <div className="flex items-center justify-between">
                <h2 className="text-xl font-semibold flex items-center gap-2"><Lightbulb className="h-5 w-5 text-primary" /> Tópicos Derivados</h2>
                <Button variant="outline" size="sm" onClick={() => setCurrentStep("viral-finder")}><ArrowLeft className="mr-1 h-4 w-4" /> Voltar</Button>
              </div>
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                {topics.map((t) => (
                  <Card key={t.id} className={`cursor-pointer transition-all hover:scale-[1.02] ${selectedTopic?.id === t.id ? "ring-2 ring-primary" : "border-border"}`}
                    onClick={() => { setSelectedTopic(t); setCurrentStep("ideas"); }}>
                    <CardContent className="p-4 space-y-2">
                      <h3 className="font-semibold text-sm">{t.title}</h3>
                      <p className="text-xs text-muted-foreground">{t.promise}</p>
                      <div className="flex gap-2">
                        <Badge variant={t.viralPotential === "Alta" ? "default" : "secondary"} className="text-[10px]">Viral: {t.viralPotential}</Badge>
                        <Badge variant="outline" className="text-[10px]">{t.difficulty}</Badge>
                      </div>
                    </CardContent>
                  </Card>
                ))}
              </div>
            </div>
          )}

          {isWorkflowStep && selectedTopic && (
            <CreationWorkflow
              step={currentStep as "ideas" | "duration" | "script" | "cta-editor" | "assets"}
              topic={selectedTopic}
              settings={settings}
              idea={selectedIdea || undefined}
              duration={duration}
              script={script || undefined}
              onNext={(data) => {
                if (data.idea) { setSelectedIdea(data.idea); setCurrentStep("duration"); }
                else if (data.duration) { setDuration(data.duration); setCurrentStep("script"); }
                else if (data.script) { setScript(data.script); setCurrentStep("cta-editor"); }
                else if (data.finalCTA) {
                  if (script) setScript({ ...script, finalCTA: data.finalCTA });
                  setCurrentStep("assets");
                }
                else if (data.assets) {
                  setAssets(data.assets);
                  toast({ title: "Concluído! 🎉", description: "Conteúdo viral gerado." });
                  setCurrentStep("onboarding");
                }
              }}
            />
          )}
        </motion.div>
      </AnimatePresence>
    </div>
  );
};

export default EstudioViral;
