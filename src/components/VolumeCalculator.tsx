import React, { useState } from "react";
import { Package, Calculator, Info, AlertCircle, Copy, CheckCircle2, Scale } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from "@/components/ui/card";
import { RadioGroup, RadioGroupItem } from "@/components/ui/radio-group";
import { toast } from "@/hooks/use-toast";
import { cn } from "@/lib/utils";

interface Volume {
  id: number;
  comprimento: string;
  largura: string;
  altura: string;
  peso: string;
}

const VolumeCalculator = () => {
  const [numVolumes, setNumVolumes] = useState<number>(2);
  const [weightMode, setWeightMode] = useState<"unit" | "total">("unit");
  const [totalWeightInput, setTotalWeightInput] = useState<string>("");
  const [volumes, setVolumes] = useState<Volume[]>(
    Array.from({ length: 5 }, (_, i) => ({
      id: i + 1,
      comprimento: "",
      largura: "",
      altura: "",
      peso: "",
    }))
  );
  const [results, setResults] = useState<{
    comprimento: number;
    largura: number;
    altura: number;
    peso: number;
  } | null>(null);

  const handleInputChange = (id: number, field: keyof Volume, value: string) => {
    setVolumes((prev) =>
      prev.map((v) => (v.id === id ? { ...v, [field]: value } : v))
    );
  };

  const calculateConsolidation = () => {
    const activeVolumes = volumes.slice(0, numVolumes);
    
    // Validate inputs
    const hasEmptyDims = activeVolumes.some(
      (v) => !v.comprimento || !v.largura || !v.altura
    );

    const hasEmptyWeight = weightMode === "unit" 
      ? activeVolumes.some(v => !v.peso)
      : !totalWeightInput;

    if (hasEmptyDims || hasEmptyWeight) {
      toast({
        title: "Campos incompletos",
        description: "Por favor, preencha todas as dimensões e o peso conforme o modo selecionado.",
        variant: "destructive",
      });
      return;
    }

    const data = activeVolumes.map((v) => ({
      comprimento: parseFloat(v.comprimento.replace(",", ".")),
      largura: parseFloat(v.largura.replace(",", ".")),
      altura: parseFloat(v.altura.replace(",", ".")),
      peso: weightMode === "unit" ? parseFloat(v.peso.replace(",", ".")) : 0,
    }));

    const finalWeight = weightMode === "unit" 
      ? data.reduce((acc, d) => acc + d.peso, 0)
      : parseFloat(totalWeightInput.replace(",", "."));

    const consolidated = {
      comprimento: Math.max(...data.map((d) => d.comprimento)),
      largura: Math.max(...data.map((d) => d.largura)),
      altura: data.reduce((acc, d) => acc + d.altura, 0),
      peso: finalWeight,
    };

    setResults(consolidated);
    toast({
      title: "Cálculo realizado!",
      description: "Os valores consolidados foram gerados para o Magento 2.",
    });
  };

  const copyToClipboard = (text: string, label: string) => {
    navigator.clipboard.writeText(text);
    toast({
      title: "Copiado!",
      description: `${label} copiado para a área de transferência.`,
    });
  };

  return (
    <div className="space-y-6 max-w-5xl mx-auto">
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div>
          <h2 className="text-2xl font-bold flex items-center gap-2 tracking-tight">
            <Calculator className="w-6 h-6 text-primary" />
            Calculadora de Consolidação de Volumes
          </h2>
          <p className="text-muted-foreground">
            Consolide múltiplos volumes para o cadastro de produtos no Magento 2.
          </p>
        </div>
        
        <div className="flex flex-wrap items-center gap-4 bg-accent/30 p-3 rounded-lg border border-border/50">
          <div className="flex items-center gap-3 pr-4 border-r border-border/50">
            <Label htmlFor="num-volumes" className="text-sm font-medium whitespace-nowrap">
              Volumes:
            </Label>
            <select
              id="num-volumes"
              value={numVolumes}
              onChange={(e) => setNumVolumes(parseInt(e.target.value))}
              className="bg-background border border-input rounded px-2 py-1 text-sm focus:ring-1 focus:ring-primary outline-none"
            >
              {[1, 2, 3, 4, 5].map((n) => (
                <option key={n} value={n}>
                  {n} {n === 1 ? "Volume" : "Volumes"}
                </option>
              ))}
            </select>
          </div>

          <RadioGroup 
            value={weightMode} 
            onValueChange={(v: "unit" | "total") => setWeightMode(v)}
            className="flex items-center gap-4"
          >
            <div className="flex items-center space-x-2">
              <RadioGroupItem value="unit" id="unit" />
              <Label htmlFor="unit" className="text-xs cursor-pointer">Peso por Volume</Label>
            </div>
            <div className="flex items-center space-x-2">
              <RadioGroupItem value="total" id="total" />
              <Label htmlFor="total" className="text-xs cursor-pointer">Peso Total</Label>
            </div>
          </RadioGroup>
        </div>
      </div>

      {weightMode === "total" && (
        <Card className="border-primary/20 bg-primary/5">
          <CardContent className="p-4 flex items-center gap-4">
            <Scale className="w-5 h-5 text-primary" />
            <div className="flex-1 max-w-xs">
              <Label className="text-[10px] font-bold uppercase text-primary mb-1 block">Peso Total Combinado (kg)</Label>
              <Input
                type="text"
                placeholder="0.00"
                value={totalWeightInput}
                onChange={(e) => setTotalWeightInput(e.target.value)}
                className="h-10 font-mono text-lg font-bold border-primary/30"
              />
            </div>
            <p className="text-xs text-muted-foreground italic">
              Insira o peso final da carga aqui. O peso nos volumes individuais será ignorado.
            </p>
          </CardContent>
        </Card>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        {/* Input Section */}
        <div className="lg:col-span-2 space-y-4">
          {volumes.slice(0, numVolumes).map((vol, idx) => (
            <Card key={vol.id} className="border border-border/60 shadow-sm overflow-hidden">
              <div className="bg-accent/30 px-4 py-2 border-b border-border/60 flex items-center gap-2">
                <Package className="w-4 h-4 text-primary" />
                <span className="text-xs font-bold uppercase tracking-wider text-muted-foreground">
                  Volume {vol.id}
                </span>
              </div>
              <CardContent className="p-4">
                <div className={cn(
                  "grid gap-4",
                  weightMode === "unit" ? "grid-cols-2 md:grid-cols-4" : "grid-cols-1 md:grid-cols-3"
                )}>
                  <div className="space-y-1.5">
                    <Label className="text-[11px] font-bold uppercase text-muted-foreground">Comprimento (cm)</Label>
                    <Input
                      type="text"
                      placeholder="0.00"
                      value={vol.comprimento}
                      onChange={(e) => handleInputChange(vol.id, "comprimento", e.target.value)}
                      className="h-9 font-mono text-sm"
                    />
                  </div>
                  <div className="space-y-1.5">
                    <Label className="text-[11px] font-bold uppercase text-muted-foreground">Largura (cm)</Label>
                    <Input
                      type="text"
                      placeholder="0.00"
                      value={vol.largura}
                      onChange={(e) => handleInputChange(vol.id, "largura", e.target.value)}
                      className="h-9 font-mono text-sm"
                    />
                  </div>
                  <div className="space-y-1.5">
                    <Label className="text-[11px] font-bold uppercase text-muted-foreground">Altura (cm)</Label>
                    <Input
                      type="text"
                      placeholder="0.00"
                      value={vol.altura}
                      onChange={(e) => handleInputChange(vol.id, "altura", e.target.value)}
                      className="h-9 font-mono text-sm"
                    />
                  </div>
                  {weightMode === "unit" && (
                    <div className="space-y-1.5">
                      <Label className="text-[11px] font-bold uppercase text-primary">Peso (kg)</Label>
                      <Input
                        type="text"
                        placeholder="0.00"
                        value={vol.peso}
                        onChange={(e) => handleInputChange(vol.id, "peso", e.target.value)}
                        className="h-9 font-mono text-sm border-primary/20"
                      />
                    </div>
                  )}
                </div>
              </CardContent>
            </Card>
          ))}

          <Button 
            onClick={calculateConsolidation} 
            className="w-full h-11 text-base font-semibold gap-2 shadow-sm transition-all active:scale-[0.98]"
          >
            <Calculator className="w-5 h-5" />
            Calcular Consolidação
          </Button>
        </div>

        {/* Results Section */}
        <div className="space-y-6">
          <Card className={cn(
            "border-2 transition-all duration-500",
            results ? "border-primary/30 shadow-lg shadow-primary/5" : "border-dashed border-muted opacity-60"
          )}>
            <CardHeader className="pb-3 border-b border-border/50 bg-accent/10">
              <CardTitle className="text-lg flex items-center gap-2">
                <CheckCircle2 className={cn("w-5 h-5", results ? "text-green-500" : "text-muted-foreground")} />
                Valores para o Magento 2:
              </CardTitle>
            </CardHeader>
            <CardContent className="p-5 space-y-4">
              {!results ? (
                <div className="py-12 text-center space-y-2">
                  <Package className="w-12 h-12 text-muted/30 mx-auto" />
                  <p className="text-sm text-muted-foreground">Insira os dados e clique em calcular para ver os resultados.</p>
                </div>
              ) : (
                <div className="space-y-3">
                  <ResultField 
                    label="Novo Comprimento (cm)" 
                    value={results.comprimento.toFixed(2)} 
                    onCopy={() => copyToClipboard(results.comprimento.toFixed(2), "Comprimento")}
                  />
                  <ResultField 
                    label="Nova Largura (cm)" 
                    value={results.largura.toFixed(2)} 
                    onCopy={() => copyToClipboard(results.largura.toFixed(2), "Largura")}
                  />
                  <ResultField 
                    label="Nova Altura (cm)" 
                    value={results.altura.toFixed(2)} 
                    onCopy={() => copyToClipboard(results.altura.toFixed(2), "Altura")}
                  />
                  <ResultField 
                    label="Peso Total (kg)" 
                    value={results.peso.toFixed(2)} 
                    onCopy={() => copyToClipboard(results.peso.toFixed(2), "Peso")}
                  />
                  
                  <div className="mt-6 p-3 bg-blue-500/5 border border-blue-500/20 rounded-lg flex gap-3">
                    <Info className="w-5 h-5 text-blue-500 shrink-0 mt-0.5" />
                    <p className="text-[11px] leading-relaxed text-blue-700/80 dark:text-blue-400/80">
                      Estes são os valores consolidados que você deve inserir nos campos de dimensões e peso na aba de frete do seu produto no painel administrativo do Magento 2. Esta é uma aproximação de 'cubagem simples' baseada no empilhamento dos volumes e no maior tamanho de base.
                    </p>
                  </div>
                </div>
              )}
            </CardContent>
          </Card>

          {/* Help Section */}
          <Card className="bg-amber-500/[0.03] border-amber-500/20">
            <CardContent className="p-4 space-y-3">
              <div className="flex items-center gap-2 text-amber-600 dark:text-amber-500 font-bold text-xs uppercase tracking-widest">
                <AlertCircle className="w-4 h-4" />
                Nota e Boas Práticas
              </div>
              <p className="text-[11px] leading-relaxed text-amber-700/80 dark:text-amber-400/90 italic">
                Esta calculadora fornece uma estimativa. Dependendo da sua transportadora, do peso cubado e do empilhamento real da carga, os custos de frete podem variar. Recomendamos que você monitore seus custos de frete reais e, se houver discrepâncias significativas, considere ajustar os valores calculados ou investir em um módulo de frete multi-volume para o seu Magento 2.
              </p>
            </CardContent>
          </Card>
        </div>
      </div>
    </div>
  );
};

interface ResultFieldProps {
  label: string;
  value: string;
  onCopy: () => void;
}

const ResultField = ({ label, value, onCopy }: ResultFieldProps) => (
  <div className="space-y-1">
    <Label className="text-[10px] font-bold uppercase text-muted-foreground ml-1">{label}</Label>
    <div className="flex gap-2">
      <div className="flex-1 h-10 bg-background border border-border rounded-md flex items-center px-3 font-mono text-base font-bold text-foreground">
        {value}
      </div>
      <Button 
        variant="outline" 
        size="icon" 
        className="h-10 w-10 shrink-0" 
        onClick={onCopy}
        title="Copiar valor"
      >
        <Copy className="w-4 h-4" />
      </Button>
    </div>
  </div>
);

export default VolumeCalculator;
