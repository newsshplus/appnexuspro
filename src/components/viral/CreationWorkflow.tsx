import { useState } from "react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Loader2, Video, Clock, FileText, Edit3, Palette, Check, ArrowLeft, Copy, Sparkles } from "lucide-react";
import { useToast } from "@/hooks/use-toast";
import type { TopicIdea, VideoIdea, VideoScript, GeneratedAssets, ViralUserSettings } from "@/types/viral";
import * as viralService from "@/services/viralService";

interface Props {
  step: "ideas" | "duration" | "script" | "cta-editor" | "assets";
  topic: TopicIdea;
  settings: ViralUserSettings;
  idea?: VideoIdea;
  duration?: string;
  script?: VideoScript;
  onNext: (data: { idea?: VideoIdea; duration?: string; script?: VideoScript; finalCTA?: string; assets?: GeneratedAssets }) => void;
}

const DURATIONS = ["15s", "30s", "60s", "90s"];

const CreationWorkflow = ({ step, topic, settings, idea, duration, script, onNext }: Props) => {
  const { toast } = useToast();
  const [loading, setLoading] = useState(false);
  const [ideas, setIdeas] = useState<VideoIdea[]>([]);
  const [generatedScript, setGeneratedScript] = useState<VideoScript | null>(null);
  const [ctaText, setCtaText] = useState(script?.finalCTA || settings.defaultCTA || "");

  const run = async (fn: () => Promise<void>) => {
    setLoading(true);
    try { await fn(); } catch (e: any) {
      toast({ title: "Erro", description: e.message, variant: "destructive" });
    } finally { setLoading(false); }
  };

  // Ideas step
  if (step === "ideas") {
    return (
      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2"><Video className="h-5 w-5 text-primary" /> Ideias de Vídeo</CardTitle>
        </CardHeader>
        <CardContent className="space-y-4">
          <p className="text-sm text-muted-foreground">Tópico: <strong>{topic.title}</strong></p>
          {ideas.length === 0 ? (
            <Button onClick={() => run(async () => {
              const result = await viralService.generateVideoIdeas(topic, settings);
              setIdeas(result);
            })} disabled={loading} className="w-full">
              {loading ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <Sparkles className="mr-2 h-4 w-4" />}
              Gerar Ideias de Vídeo
            </Button>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
              {ideas.map((i) => (
                <Card key={i.id} className="cursor-pointer hover:border-primary/50 transition-colors" onClick={() => onNext({ idea: i })}>
                  <CardContent className="p-4 space-y-2">
                    <h3 className="font-semibold text-sm">{i.title}</h3>
                    <p className="text-xs text-muted-foreground">{i.hook}</p>
                    <p className="text-xs text-muted-foreground">{i.concept}</p>
                    <Badge variant="outline" className="text-[10px]">{i.format}</Badge>
                  </CardContent>
                </Card>
              ))}
            </div>
          )}
        </CardContent>
      </Card>
    );
  }

  // Duration step
  if (step === "duration") {
    return (
      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2"><Clock className="h-5 w-5 text-primary" /> Duração do Vídeo</CardTitle>
        </CardHeader>
        <CardContent className="space-y-4">
          <p className="text-sm text-muted-foreground">Ideia: <strong>{idea?.title}</strong></p>
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
            {DURATIONS.map((d) => (
              <Button key={d} variant="outline" size="lg" onClick={() => onNext({ duration: d })} className="h-16 text-lg">
                {d}
              </Button>
            ))}
          </div>
        </CardContent>
      </Card>
    );
  }

  // Script step
  if (step === "script") {
    return (
      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2"><FileText className="h-5 w-5 text-primary" /> Roteiro</CardTitle>
        </CardHeader>
        <CardContent className="space-y-4">
          {!generatedScript ? (
            <Button onClick={() => run(async () => {
              if (!idea) return;
              const result = await viralService.generateScript(idea, duration || "30s", settings);
              setGeneratedScript(result);
            })} disabled={loading} className="w-full">
              {loading ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <Sparkles className="mr-2 h-4 w-4" />}
              Gerar Roteiro
            </Button>
          ) : (
            <div className="space-y-3">
              <h3 className="font-bold">{generatedScript.title}</h3>
              <p className="text-sm text-primary font-medium">🎣 {generatedScript.hook}</p>
              {generatedScript.sections?.map((s, i) => (
                <div key={i} className="p-3 rounded-lg border border-border space-y-1">
                  <Badge variant="outline" className="text-[10px]">{s.timestamp}</Badge>
                  <p className="text-sm">{s.text}</p>
                  <p className="text-xs text-muted-foreground">🎬 {s.visual} | 🎭 {s.tone}</p>
                </div>
              ))}
              <p className="text-sm font-medium">📢 CTA: {generatedScript.finalCTA}</p>
              <div className="flex gap-2">
                <Button onClick={() => onNext({ script: generatedScript })} className="flex-1">
                  Continuar <Check className="ml-1 h-4 w-4" />
                </Button>
                <Button variant="outline" onClick={() => {
                  navigator.clipboard.writeText(JSON.stringify(generatedScript, null, 2));
                  toast({ title: "Roteiro copiado!" });
                }}>
                  <Copy className="h-4 w-4" />
                </Button>
              </div>
            </div>
          )}
        </CardContent>
      </Card>
    );
  }

  // CTA Editor step
  if (step === "cta-editor") {
    return (
      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2"><Edit3 className="h-5 w-5 text-primary" /> Editar CTA Final</CardTitle>
        </CardHeader>
        <CardContent className="space-y-4">
          <Input value={ctaText} onChange={(e) => setCtaText(e.target.value)} placeholder="Ex: Link na bio, Comenta SIM..." />
          <Button onClick={() => onNext({ finalCTA: ctaText })} className="w-full">
            Confirmar CTA <Check className="ml-1 h-4 w-4" />
          </Button>
        </CardContent>
      </Card>
    );
  }

  // Assets step
  if (step === "assets") {
    return (
      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2"><Palette className="h-5 w-5 text-primary" /> Gerar Assets</CardTitle>
        </CardHeader>
        <CardContent className="space-y-4">
          <Button onClick={() => run(async () => {
            if (!script) return;
            const result = await viralService.generateAssets(script, settings);
            onNext({ assets: result });
          })} disabled={loading} className="w-full">
            {loading ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <Palette className="mr-2 h-4 w-4" />}
            Gerar Thumbnail, Legenda e Hashtags
          </Button>
        </CardContent>
      </Card>
    );
  }

  return null;
};

export default CreationWorkflow;
