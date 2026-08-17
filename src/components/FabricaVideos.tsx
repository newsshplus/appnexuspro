import { useState, useCallback } from "react";
import { motion, AnimatePresence } from "framer-motion";
import { Video, Clock, Languages, Sparkles, Copy, Check, Loader2, RefreshCw, Film, Clapperboard, AlertTriangle, Settings2 } from "lucide-react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Progress } from "@/components/ui/progress";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription, DialogFooter } from "@/components/ui/dialog";
import { useToast } from "@/hooks/use-toast";
import { supabase } from "@/integrations/supabase/client";

const CLIP_DURATION = 8;

const DURATIONS = [
  { label: "8s (1 clip)", value: "8", clips: 1 },
  { label: "15s (2 clips)", value: "15", clips: 2 },
  { label: "30s (4 clips)", value: "30", clips: 4 },
  { label: "60s (8 clips)", value: "60", clips: 8 },
  { label: "90s (12 clips)", value: "90", clips: 12 },
];

const LANGUAGES = [
  { value: "pt-PT", label: "Português (PT)" },
  { value: "pt-BR", label: "Português (BR)" },
  { value: "en", label: "English" },
  { value: "es", label: "Español" },
];

const STYLES = [
  "Cinemático", "Documentário", "Comercial", "Storytelling",
  "Tutorial", "Lifestyle", "Produto", "Teaser/Trailer",
];

interface Veo3Script {
  clipNumber: number;
  timeRange: string;
  visualPrompt: string;
  dialogue: string;
  cameraMovement: string;
  mood: string;
  soundDesign: string;
}

const FabricaVideos = () => {
  const { toast } = useToast();
  const [loading, setLoading] = useState(false);
  const [copiedIndex, setCopiedIndex] = useState<number | null>(null);

  const [topic, setTopic] = useState("");
  const [context, setContext] = useState("");
  const [duration, setDuration] = useState("30");
  const [language, setLanguage] = useState("pt-PT");
  const [style, setStyle] = useState("Cinemático");
  const [scripts, setScripts] = useState<Veo3Script[]>([]);
  const [aiProvider, setAiProvider] = useState("lovable");
  const [aiModel, setAiModel] = useState("");
  const [showFallbackDialog, setShowFallbackDialog] = useState(false);
  const [failedError, setFailedError] = useState("");

  const selectedDuration = DURATIONS.find(d => d.value === duration);
  const clipCount = selectedDuration?.clips || 4;

  const handleAiError = useCallback((msg: string) => {
    if (msg.includes("Créditos") || msg.includes("credits") || msg.includes("402") || msg.includes("429") || msg.includes("Rate limit")) {
      setFailedError(msg);
      setShowFallbackDialog(true);
    } else {
      toast({ title: "Erro", description: msg, variant: "destructive" });
    }
  }, [toast]);

  const handleGenerate = async () => {
    if (!topic.trim()) {
      toast({ title: "Erro", description: "Insira o tema do vídeo.", variant: "destructive" });
      return;
    }
    setLoading(true);
    setScripts([]);
    try {
      const { data, error } = await supabase.functions.invoke("viral-generate", {
        body: {
          action: "generateVeo3Scripts",
          veo3: { topic: topic.trim(), context: context.trim(), totalDuration: parseInt(duration), clipDuration: CLIP_DURATION, clipCount, language, style },
          model: aiModel || undefined,
        },
      });
      if (error) throw new Error(error.message || "Erro ao gerar scripts");
      if (data?.error) throw new Error(data.error);
      setScripts(data.result || []);
      toast({ title: "Scripts gerados! 🎬", description: `${clipCount} scripts Veo 3 prontos.` });
    } catch (e: any) {
      handleAiError(e.message || "Erro desconhecido");
    } finally { setLoading(false); }
  };

  const copyToClipboard = (script: Veo3Script, index: number) => {
    const text = `[Clip ${script.clipNumber} — ${script.timeRange}]\n🎬 Visual: ${script.visualPrompt}\n🗣️ Diálogo: ${script.dialogue}\n📷 Câmara: ${script.cameraMovement}\n🎭 Mood: ${script.mood}\n🔊 Som: ${script.soundDesign}`;
    navigator.clipboard.writeText(text);
    setCopiedIndex(index);
    setTimeout(() => setCopiedIndex(null), 2000);
    toast({ title: "Copiado!" });
  };

  const copyAll = () => {
    const full = scripts.map(s => `[Clip ${s.clipNumber} — ${s.timeRange}]\nVisual: ${s.visualPrompt}\nDialogue: ${s.dialogue}\nCamera: ${s.cameraMovement}\nMood: ${s.mood}\nSound: ${s.soundDesign}`).join("\n\n---\n\n");
    navigator.clipboard.writeText(full);
    toast({ title: "Todos copiados! 🎬" });
  };

  return (
    <div className="space-y-6">
      {/* Fallback Dialog */}
      <Dialog open={showFallbackDialog} onOpenChange={setShowFallbackDialog}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <AlertTriangle className="h-5 w-5 text-destructive" />
              Erro na geração
            </DialogTitle>
            <DialogDescription className="space-y-3 pt-2">
              <p>{failedError}</p>
              <p className="font-medium">Modelo atual: <Badge variant="secondary">{aiModel || "Gemini 2.5 Flash (Padrão)"}</Badge></p>
              <p>Deseja alterar o modelo e tentar novamente?</p>
              <Select value={aiModel} onValueChange={setAiModel}>
                <SelectTrigger className="h-9">
                  <SelectValue placeholder="Selecione outro modelo" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="google/gemini-3-flash-preview">Gemini 3 Flash (Rápido)</SelectItem>
                  <SelectItem value="google/gemini-2.5-flash">Gemini 2.5 Flash</SelectItem>
                  <SelectItem value="google/gemini-2.5-pro">Gemini 2.5 Pro (Melhor)</SelectItem>
                  <SelectItem value="openai/gpt-5-mini">GPT-5 Mini</SelectItem>
                  <SelectItem value="openai/gpt-5">GPT-5 (Premium)</SelectItem>
                </SelectContent>
              </Select>
            </DialogDescription>
          </DialogHeader>
          <DialogFooter className="flex-col sm:flex-row gap-2">
            <Button variant="outline" onClick={() => setShowFallbackDialog(false)}>Cancelar</Button>
            <Button onClick={() => { setShowFallbackDialog(false); handleGenerate(); }}>
              <RefreshCw className="mr-2 h-4 w-4" /> Tentar com novo modelo
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <motion.div initial={{ opacity: 0, y: -20 }} animate={{ opacity: 1, y: 0 }}>
        <div className="flex items-center gap-3 mb-1">
          <div className="h-10 w-10 rounded-lg bg-gradient-to-br from-primary to-accent flex items-center justify-center">
            <Film className="h-5 w-5 text-primary-foreground" />
          </div>
          <div>
            <h1 className="text-2xl sm:text-3xl font-bold tracking-tight">Fábrica de Vídeos</h1>
            <p className="text-muted-foreground text-sm">Scripts profissionais para Veo 3 — {CLIP_DURATION}s por clip</p>
          </div>
        </div>
      </motion.div>

      <motion.div initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: 0.1 }}>
        <Card>
          <CardHeader className="pb-4">
            <CardTitle className="text-lg flex items-center gap-2">
              <Clapperboard className="h-5 w-5 text-primary" /> Configuração do Vídeo
            </CardTitle>
          </CardHeader>
          <CardContent className="space-y-4">
            <div className="space-y-1.5">
              <Label htmlFor="topic">Tema do Vídeo *</Label>
              <Input id="topic" placeholder="Ex: Lançamento de produto de skincare natural" value={topic} onChange={(e) => setTopic(e.target.value)} />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="context">Contexto Adicional (opcional)</Label>
              <Textarea id="context" placeholder="Ex: Marca premium, público feminino 25-45 anos..." value={context} onChange={(e) => setContext(e.target.value)} rows={2} />
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
              <div className="space-y-1.5">
                <Label className="flex items-center gap-1.5"><Clock className="h-3.5 w-3.5" /> Duração Total</Label>
                <Select value={duration} onValueChange={setDuration}>
                  <SelectTrigger><SelectValue /></SelectTrigger>
                  <SelectContent>{DURATIONS.map(d => <SelectItem key={d.value} value={d.value}>{d.label}</SelectItem>)}</SelectContent>
                </Select>
              </div>
              <div className="space-y-1.5">
                <Label className="flex items-center gap-1.5"><Languages className="h-3.5 w-3.5" /> Idioma</Label>
                <Select value={language} onValueChange={setLanguage}>
                  <SelectTrigger><SelectValue /></SelectTrigger>
                  <SelectContent>{LANGUAGES.map(l => <SelectItem key={l.value} value={l.value}>{l.label}</SelectItem>)}</SelectContent>
                </Select>
              </div>
              <div className="space-y-1.5">
                <Label className="flex items-center gap-1.5"><Video className="h-3.5 w-3.5" /> Estilo Visual</Label>
                <Select value={style} onValueChange={setStyle}>
                  <SelectTrigger><SelectValue /></SelectTrigger>
                  <SelectContent>{STYLES.map(s => <SelectItem key={s} value={s}>{s}</SelectItem>)}</SelectContent>
                </Select>
              </div>
            </div>
            {/* Provider & Model selection */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div className="space-y-1.5">
                <Label className="flex items-center gap-1.5"><Sparkles className="h-3.5 w-3.5" /> Provedor IA</Label>
                <Select value={aiProvider} onValueChange={(v) => { setAiProvider(v); setAiModel(""); }}>
                  <SelectTrigger><SelectValue /></SelectTrigger>
                  <SelectContent>
                    <SelectItem value="lovable">🤖 Lovable AI</SelectItem>
                  </SelectContent>
                </Select>
              </div>
              <div className="space-y-1.5">
                <Label className="flex items-center gap-1.5"><Clapperboard className="h-3.5 w-3.5" /> Modelo</Label>
                <Select value={aiModel} onValueChange={setAiModel}>
                  <SelectTrigger><SelectValue placeholder="Padrão (Gemini 2.5 Flash)" /></SelectTrigger>
                  <SelectContent>
                    <SelectItem value="google/gemini-2.5-flash">Gemini 2.5 Flash (Rápido)</SelectItem>
                    <SelectItem value="google/gemini-2.5-pro">Gemini 2.5 Pro (Melhor)</SelectItem>
                    <SelectItem value="google/gemini-3-flash-preview">Gemini 3 Flash Preview</SelectItem>
                    <SelectItem value="openai/gpt-5-mini">GPT-5 Mini</SelectItem>
                    <SelectItem value="openai/gpt-5">GPT-5 (Premium)</SelectItem>
                  </SelectContent>
                </Select>
              </div>
            </div>
            <div className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
              <Badge variant="outline" className="text-[10px]">{clipCount} clip{clipCount > 1 ? "s" : ""} × {CLIP_DURATION}s = {parseInt(duration)}s</Badge>
              <Badge variant="secondary" className="text-[10px]">Formato Veo 3</Badge>
            </div>
            <Button onClick={handleGenerate} disabled={loading || !topic.trim()} className="w-full" size="lg">
              {loading ? <><Loader2 className="mr-2 h-4 w-4 animate-spin" /> Gerando {clipCount} scripts...</> : <><Sparkles className="mr-2 h-4 w-4" /> Gerar Scripts Veo 3</>}
            </Button>
          </CardContent>
        </Card>
      </motion.div>

      {loading && (
        <motion.div initial={{ opacity: 0 }} animate={{ opacity: 1 }} className="space-y-2">
          <Progress value={45} className="h-2" />
          <p className="text-xs text-muted-foreground text-center">A IA está a criar {clipCount} scripts cinematográficos...</p>
        </motion.div>
      )}

      <AnimatePresence>
        {scripts.length > 0 && (
          <motion.div initial={{ opacity: 0, y: 20 }} animate={{ opacity: 1, y: 0 }} className="space-y-4">
            <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-2">
              <h2 className="text-lg font-semibold flex items-center gap-2"><Film className="h-5 w-5 text-primary" /> {scripts.length} Scripts Prontos</h2>
              <div className="flex gap-2">
                <Button variant="outline" size="sm" onClick={copyAll}><Copy className="mr-1.5 h-3.5 w-3.5" /> Copiar Todos</Button>
                <Button variant="outline" size="sm" onClick={() => { setScripts([]); handleGenerate(); }}><RefreshCw className="mr-1.5 h-3.5 w-3.5" /> Regenerar</Button>
              </div>
            </div>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              {scripts.map((s, i) => (
                <motion.div key={i} initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: i * 0.05 }}>
                  <Card className="hover:border-primary/50 transition-colors h-full">
                    <CardContent className="p-4 space-y-3">
                      <div className="flex items-center justify-between">
                        <Badge className="text-xs">Clip {s.clipNumber} — {s.timeRange}</Badge>
                        <Button variant="ghost" size="icon" className="h-7 w-7" onClick={() => copyToClipboard(s, i)}>
                          {copiedIndex === i ? <Check className="h-3.5 w-3.5 text-green-500" /> : <Copy className="h-3.5 w-3.5" />}
                        </Button>
                      </div>
                      <div className="space-y-2 text-sm">
                        <div><span className="font-medium">🎬 Visual:</span><p className="text-muted-foreground text-xs mt-0.5">{s.visualPrompt}</p></div>
                        <div><span className="font-medium">🗣️ Diálogo:</span><p className="text-muted-foreground text-xs mt-0.5">{s.dialogue}</p></div>
                        <div className="grid grid-cols-3 gap-2">
                          <div><span className="font-medium text-xs">📷 Câmara</span><p className="text-muted-foreground text-[11px]">{s.cameraMovement}</p></div>
                          <div><span className="font-medium text-xs">🎭 Mood</span><p className="text-muted-foreground text-[11px]">{s.mood}</p></div>
                          <div><span className="font-medium text-xs">🔊 Som</span><p className="text-muted-foreground text-[11px]">{s.soundDesign}</p></div>
                        </div>
                      </div>
                    </CardContent>
                  </Card>
                </motion.div>
              ))}
            </div>
            <Card className="border-dashed border-muted-foreground/30">
              <CardContent className="p-4">
                <p className="text-xs text-muted-foreground">💡 <strong>Como usar no Veo 3:</strong> Copie cada clip e cole no prompt do Veo 3. Cada clip tem {CLIP_DURATION}s com instruções detalhadas.</p>
              </CardContent>
            </Card>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
};

export default FabricaVideos;
