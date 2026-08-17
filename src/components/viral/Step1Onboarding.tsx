import { useState } from "react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Sparkles } from "lucide-react";
import type { ViralUserSettings } from "@/types/viral";

const VIDEO_STYLES = [
  "Dinâmico e Rápido", "Storytelling Emocional", "Educativo e Claro",
  "Humorístico", "Provocativo", "Minimalista",
];

const OBJECTIVES = [
  { value: "vender", label: "Vender produto/serviço" },
  { value: "leads", label: "Gerar leads" },
  { value: "engajamento", label: "Engajamento e seguidores" },
  { value: "autoridade", label: "Construir autoridade" },
];

interface Props {
  initialSettings: ViralUserSettings;
  onSave: (settings: ViralUserSettings) => void;
}

const Step1Onboarding = ({ initialSettings, onSave }: Props) => {
  const [settings, setSettings] = useState<ViralUserSettings>(initialSettings);

  const update = (key: keyof ViralUserSettings, value: string) =>
    setSettings((prev) => ({ ...prev, [key]: value }));

  const canProceed = settings.niche.length > 2 && settings.avatar.length > 2;

  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex items-center gap-2">
          <Sparkles className="h-5 w-5 text-primary" />
          Configuração do Projeto Viral
        </CardTitle>
      </CardHeader>
      <CardContent className="space-y-4">
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          <div className="space-y-1.5">
            <Label>Nicho *</Label>
            <Input placeholder="Ex: Fitness feminino" value={settings.niche} onChange={(e) => update("niche", e.target.value)} />
          </div>
          <div className="space-y-1.5">
            <Label>Avatar / Público-alvo *</Label>
            <Input placeholder="Ex: Mulheres 25-40 que querem emagrecer" value={settings.avatar} onChange={(e) => update("avatar", e.target.value)} />
          </div>
          <div className="space-y-1.5">
            <Label>Objetivo</Label>
            <Select value={settings.objective} onValueChange={(v) => update("objective", v)}>
              <SelectTrigger><SelectValue /></SelectTrigger>
              <SelectContent>
                {OBJECTIVES.map((o) => <SelectItem key={o.value} value={o.value}>{o.label}</SelectItem>)}
              </SelectContent>
            </Select>
          </div>
          <div className="space-y-1.5">
            <Label>Tipo de Produto</Label>
            <Input placeholder="Ex: Curso online, e-book, consultoria" value={settings.productType} onChange={(e) => update("productType", e.target.value)} />
          </div>
          <div className="space-y-1.5">
            <Label>Estilo de Vídeo</Label>
            <Select value={settings.videoStyle} onValueChange={(v) => update("videoStyle", v)}>
              <SelectTrigger><SelectValue /></SelectTrigger>
              <SelectContent>
                {VIDEO_STYLES.map((s) => <SelectItem key={s} value={s}>{s}</SelectItem>)}
              </SelectContent>
            </Select>
          </div>
          <div className="space-y-1.5">
            <Label>CTA Padrão</Label>
            <Input placeholder="Ex: Link na bio, Comenta SIM" value={settings.defaultCTA} onChange={(e) => update("defaultCTA", e.target.value)} />
          </div>
        </div>

        <Button onClick={() => onSave(settings)} disabled={!canProceed} className="w-full">
          <Sparkles className="mr-2 h-4 w-4" /> Analisar Tendências Virais
        </Button>
      </CardContent>
    </Card>
  );
};

export default Step1Onboarding;
