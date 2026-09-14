import { useState, useEffect } from "react";
import { supabase } from "@/integrations/supabase/client";
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { toast } from "@/hooks/use-toast";
import { Loader2, Plus, Trash2, KeyRound, Server, Zap, CheckCircle2, XCircle } from "lucide-react";

interface AiGateway {
  id: string;
  provider: string;
  name: string;
  base_url: string;
  api_keys: string[];
  is_active: boolean;
}

interface AiUseCase {
  id: string;
  task_name: string;
  description: string;
  preferred_model: string;
  gateway_id: string | null;
}

export default function AiProvidersManager() {
  const [gateways, setGateways] = useState<AiGateway[]>([]);
  const [useCases, setUseCases] = useState<AiUseCase[]>([]);
  const [loading, setLoading] = useState(true);
  const [testingId, setTestingId] = useState<string | null>(null);
  const [savingId, setSavingId] = useState<string | null>(null);

  useEffect(() => {
    loadData();
  }, []);

  const loadData = async () => {
    setLoading(true);
    try {
      const [gatewaysRes, useCasesRes] = await Promise.all([
        supabase.from("ai_gateways").select("*").order("name"),
        supabase.from("ai_use_cases").select("*").order("task_name"),
      ]);

      if (gatewaysRes.error) throw gatewaysRes.error;
      if (useCasesRes.error) throw useCasesRes.error;

      setGateways(gatewaysRes.data || []);
      setUseCases(useCasesRes.data || []);
    } catch (error: any) {
      toast({ title: "Erro ao carregar configurações de IA", description: error.message, variant: "destructive" });
    } finally {
      setLoading(false);
    }
  };

  const handleGatewayChange = (id: string, field: keyof AiGateway, value: any) => {
    setGateways((prev) => prev.map((g) => (g.id === id ? { ...g, [field]: value } : g)));
  };

  const handleAddKey = (id: string) => {
    setGateways((prev) =>
      prev.map((g) => (g.id === id ? { ...g, api_keys: [...(g.api_keys || []), ""] } : g))
    );
  };

  const handleKeyChange = (gatewayId: string, index: number, value: string) => {
    setGateways((prev) =>
      prev.map((g) => {
        if (g.id === gatewayId) {
          const newKeys = [...(g.api_keys || [])];
          newKeys[index] = value;
          return { ...g, api_keys: newKeys };
        }
        return g;
      })
    );
  };

  const handleRemoveKey = (gatewayId: string, index: number) => {
    setGateways((prev) =>
      prev.map((g) => {
        if (g.id === gatewayId) {
          const newKeys = [...(g.api_keys || [])];
          newKeys.splice(index, 1);
          return { ...g, api_keys: newKeys };
        }
        return g;
      })
    );
  };

  const saveGateway = async (gateway: AiGateway) => {
    setSavingId(gateway.id);
    try {
      const { error } = await supabase
        .from("ai_gateways")
        .update({
          base_url: gateway.base_url,
          api_keys: gateway.api_keys.filter((k) => k.trim() !== ""),
          is_active: gateway.is_active,
        })
        .eq("id", gateway.id);

      if (error) throw error;
      toast({ title: "Gateway salvo com sucesso" });
    } catch (error: any) {
      toast({ title: "Erro ao salvar", description: error.message, variant: "destructive" });
    } finally {
      setSavingId(null);
    }
  };

  const testConnection = async (gateway: AiGateway) => {
    const activeKey = gateway.api_keys.find((k) => k.trim() !== "");
    if (!activeKey) {
      toast({ title: "Nenhuma chave API configurada", variant: "destructive" });
      return;
    }
    if (!gateway.base_url) {
      toast({ title: "URL Base não configurada", variant: "destructive" });
      return;
    }

    setTestingId(gateway.id);
    try {
      const cleanUrl = gateway.base_url.replace(/\/$/, "");
      const res = await fetch(`${cleanUrl}/models`, {
        headers: {
          Authorization: `Bearer ${activeKey}`,
          "Content-Type": "application/json",
        },
      });

      if (res.ok) {
        const data = await res.json();
        toast({
          title: "Conexão Estabelecida!",
          description: `${data.data?.length || 0} modelos disponíveis no provedor.`,
        });
      } else {
        throw new Error(`Status ${res.status}: ${res.statusText}`);
      }
    } catch (error: any) {
      toast({
        title: "Falha na Conexão",
        description: error.message || "Não foi possível conectar à API.",
        variant: "destructive",
      });
    } finally {
      setTestingId(null);
    }
  };

  const handleUseCaseChange = (id: string, field: keyof AiUseCase, value: any) => {
    setUseCases((prev) => prev.map((u) => (u.id === id ? { ...u, [field]: value } : u)));
  };

  const saveUseCase = async (useCase: AiUseCase) => {
    try {
      const { error } = await supabase
        .from("ai_use_cases")
        .update({
          preferred_model: useCase.preferred_model,
          gateway_id: useCase.gateway_id,
        })
        .eq("id", useCase.id);

      if (error) throw error;
      toast({ title: "Caso de uso atualizado" });
    } catch (error: any) {
      toast({ title: "Erro ao salvar caso de uso", description: error.message, variant: "destructive" });
    }
  };

  if (loading) {
    return (
      <div className="flex items-center justify-center py-10">
        <Loader2 className="w-8 h-8 animate-spin text-primary" />
      </div>
    );
  }

  return (
    <div className="space-y-8">
      <div>
        <h2 className="text-lg font-bold flex items-center gap-2 mb-4">
          <Server className="w-5 h-5 text-primary" /> Gateways de IA (Multi-Provider)
        </h2>
        <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-6">
          {gateways.map((gateway) => (
            <Card key={gateway.id} className="border border-border/50 shadow-sm">
              <CardHeader className="pb-3 bg-secondary/20">
                <div className="flex justify-between items-start">
                  <div>
                    <CardTitle className="text-base font-bold flex items-center gap-2">
                      {gateway.provider === "groq" ? <Zap className="w-4 h-4 text-yellow-500" /> : <Server className="w-4 h-4" />}
                      {gateway.name}
                    </CardTitle>
                    <CardDescription className="text-xs mt-1">
                      {gateway.provider === "9router" ? "Conecte sua própria infraestrutura VPS." : "Provedor de nuvem pública."}
                    </CardDescription>
                  </div>
                  <Switch
                    checked={gateway.is_active}
                    onCheckedChange={(checked) => handleGatewayChange(gateway.id, "is_active", checked)}
                  />
                </div>
              </CardHeader>
              <CardContent className="pt-4 space-y-4">
                <div className="space-y-2">
                  <Label className="text-xs text-muted-foreground">URL Base da API</Label>
                  <Input
                    value={gateway.base_url || ""}
                    onChange={(e) => handleGatewayChange(gateway.id, "base_url", e.target.value)}
                    placeholder="https://api.exemplo.com/v1"
                    className="h-8 text-xs font-mono"
                    readOnly={gateway.provider === "groq"}
                  />
                </div>

                <div className="space-y-2">
                  <div className="flex items-center justify-between">
                    <Label className="text-xs text-muted-foreground">Chaves API</Label>
                    <Button variant="ghost" size="sm" onClick={() => handleAddKey(gateway.id)} className="h-6 text-[10px] gap-1 px-2">
                      <Plus className="w-3 h-3" /> Adicionar Chave
                    </Button>
                  </div>
                  <div className="space-y-2 max-h-32 overflow-y-auto pr-1">
                    {(gateway.api_keys || []).map((key, idx) => (
                      <div key={idx} className="flex items-center gap-2">
                        <div className="relative flex-1">
                          <KeyRound className="absolute left-2 top-1/2 -translate-y-1/2 w-3 h-3 text-muted-foreground" />
                          <Input
                            type="password"
                            value={key}
                            onChange={(e) => handleKeyChange(gateway.id, idx, e.target.value)}
                            placeholder="sk-..."
                            className="h-8 pl-7 text-xs font-mono"
                          />
                        </div>
                        <Button variant="ghost" size="icon" className="h-8 w-8 text-destructive" onClick={() => handleRemoveKey(gateway.id, idx)}>
                          <Trash2 className="w-4 h-4" />
                        </Button>
                      </div>
                    ))}
                    {(!gateway.api_keys || gateway.api_keys.length === 0) && (
                      <p className="text-[10px] text-muted-foreground text-center py-2">Nenhuma chave configurada.</p>
                    )}
                  </div>
                </div>

                <div className="flex items-center gap-2 pt-2 border-t border-border/50">
                  <Button size="sm" className="flex-1 h-8 text-xs" onClick={() => saveGateway(gateway)} disabled={savingId === gateway.id}>
                    {savingId === gateway.id ? <Loader2 className="w-3 h-3 animate-spin mr-2" /> : "Salvar"}
                  </Button>
                  <Button size="sm" variant="secondary" className="flex-1 h-8 text-xs" onClick={() => testConnection(gateway)} disabled={testingId === gateway.id}>
                    {testingId === gateway.id ? <Loader2 className="w-3 h-3 animate-spin mr-2" /> : "Testar Conexão"}
                  </Button>
                </div>
              </CardContent>
            </Card>
          ))}
        </div>
      </div>

      <div>
        <h2 className="text-lg font-bold flex items-center gap-2 mb-4 pt-6 border-t">
          <Zap className="w-5 h-5 text-primary" /> Roteamento por Caso de Uso
        </h2>
        <div className="rounded-md border overflow-hidden">
          <table className="w-full text-sm text-left">
            <thead className="bg-secondary/50 text-muted-foreground">
              <tr>
                <th className="px-4 py-3 font-medium">Tarefa / Contexto</th>
                <th className="px-4 py-3 font-medium w-1/4">Gateway (Provedor)</th>
                <th className="px-4 py-3 font-medium w-1/4">Modelo Específico</th>
                <th className="px-4 py-3 font-medium w-16">Ação</th>
              </tr>
            </thead>
            <tbody className="divide-y">
              {useCases.map((uc) => (
                <tr key={uc.id} className="bg-card hover:bg-secondary/10">
                  <td className="px-4 py-3">
                    <div className="font-medium text-foreground">{uc.task_name}</div>
                    <div className="text-xs text-muted-foreground">{uc.description}</div>
                  </td>
                  <td className="px-4 py-3">
                    <Select
                      value={uc.gateway_id || "none"}
                      onValueChange={(val) => handleUseCaseChange(uc.id, "gateway_id", val === "none" ? null : val)}
                    >
                      <SelectTrigger className="h-8 text-xs">
                        <SelectValue placeholder="Selecione o Gateway" />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value="none">Padrão (Lovable/Supabase)</SelectItem>
                        {gateways.filter(g => g.is_active).map((g) => (
                          <SelectItem key={g.id} value={g.id}>{g.name}</SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </td>
                  <td className="px-4 py-3">
                    <Input
                      value={uc.preferred_model || ""}
                      onChange={(e) => handleUseCaseChange(uc.id, "preferred_model", e.target.value)}
                      placeholder="Ex: llama-3.1-70b"
                      className="h-8 text-xs font-mono"
                    />
                  </td>
                  <td className="px-4 py-3">
                    <Button size="sm" variant="outline" className="h-8 text-xs" onClick={() => saveUseCase(uc)}>
                      Salvar
                    </Button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
