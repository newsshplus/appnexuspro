import { useState, useEffect } from "react";
import { supabase } from "@/integrations/supabase/client";
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { toast } from "@/hooks/use-toast";
import { Loader2, Server, Zap, CheckCircle2, XCircle, Brain, Info, Save, Globe } from "lucide-react";
import { Badge } from "@/components/ui/badge";

type RouteConfig = {
  provider: string;
  model: string;
  max_tokens: string;
};

export default function AiProvidersManager() {
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  
  const [groqKeys, setGroqKeys] = useState<string[]>(["", "", ""]);
  const [nineRouter, setNineRouter] = useState({ url: "https://9router.nextsulutions.pt", key: "" });
  const [openRouterKey, setOpenRouterKey] = useState("");
  const [genericRouter, setGenericRouter] = useState({ name: "", url: "", key: "" });

  const [availableModels, setAvailableModels] = useState<Record<string, string[]>>({
    groq: [],
    openrouter: [],
    "9router": [],
    generic: []
  });

  const [routes, setRoutes] = useState<Record<string, RouteConfig>>({
    images: { provider: "lovable", model: "", max_tokens: "1024" },
    copy: { provider: "lovable", model: "", max_tokens: "2048" },
    docs: { provider: "lovable", model: "", max_tokens: "4096" },
    complex: { provider: "lovable", model: "", max_tokens: "8192" },
  });

  const [status, setStatus] = useState<Record<string, "idle" | "testing" | "success" | "error">>({
    groq: "idle",
    "9router": "idle",
    openrouter: "idle",
    generic: "idle",
  });

  useEffect(() => {
    loadData();
  }, []);

  const loadData = async () => {
    setLoading(true);
    try {
      const { data } = await supabase.from("system_settings").select("key, value");
      if (data) {
        const newGroqKeys = ["", "", ""];
        const newNineRouter = { url: "https://9router.nextsulutions.pt", key: "" };
        let newOpenRouter = "";
        const newGeneric = { name: "", url: "", key: "" };
        const newRoutes = { ...routes };

        data.forEach((item) => {
          if (item.key === "groq_api_key_1") newGroqKeys[0] = item.value || "";
          if (item.key === "groq_api_key_2") newGroqKeys[1] = item.value || "";
          if (item.key === "groq_api_key_3") newGroqKeys[2] = item.value || "";
          if (item.key === "ninerouter_url" && item.value) newNineRouter.url = item.value;
          if (item.key === "ninerouter_key") newNineRouter.key = item.value || "";
          if (item.key === "openrouter_key") newOpenRouter = item.value || "";
          if (item.key === "generic_ai_name") newGeneric.name = item.value || "";
          if (item.key === "generic_ai_url") newGeneric.url = item.value || "";
          if (item.key === "generic_ai_key") newGeneric.key = item.value || "";

          const routeMatch = item.key.match(/^route_(images|copy|docs|complex)_(provider|model|maxtokens)$/);
          if (routeMatch) {
            const [, task, field] = routeMatch;
            if (field === "maxtokens") newRoutes[task].max_tokens = item.value || "";
            else (newRoutes as any)[task][field] = item.value || "";
          }
        });

        setGroqKeys(newGroqKeys);
        setNineRouter(newNineRouter);
        setOpenRouterKey(newOpenRouter);
        setGenericRouter(newGeneric);
        setRoutes(newRoutes);
      }
    } catch (error: any) {
      toast({ title: "Erro ao carregar configurações", description: error.message, variant: "destructive" });
    } finally {
      setLoading(false);
    }
  };

  const handleSaveAll = async () => {
    setSaving(true);
    try {
      const updates = [
        { key: "groq_api_key_1", value: groqKeys[0] },
        { key: "groq_api_key_2", value: groqKeys[1] },
        { key: "groq_api_key_3", value: groqKeys[2] },
        { key: "ninerouter_url", value: nineRouter.url },
        { key: "ninerouter_key", value: nineRouter.key },
        { key: "openrouter_key", value: openRouterKey },
        { key: "generic_ai_name", value: genericRouter.name },
        { key: "generic_ai_url", value: genericRouter.url },
        { key: "generic_ai_key", value: genericRouter.key },
      ];

      Object.entries(routes).forEach(([task, config]) => {
        updates.push({ key: `route_${task}_provider`, value: config.provider });
        updates.push({ key: `route_${task}_model`, value: config.model });
        updates.push({ key: `route_${task}_maxtokens`, value: config.max_tokens });
      });

      for (const item of updates) {
        const { data: existing } = await supabase
          .from("system_settings")
          .select("key")
          .eq("key", item.key)
          .maybeSingle();
          
        if (existing) {
          await supabase.from("system_settings").update({ value: item.value }).eq("key", item.key);
        } else {
          await supabase.from("system_settings").insert({ key: item.key, value: item.value });
        }
      }

      toast({ title: "Configurações salvas", description: "As chaves e roteamentos foram persistidos centralmente." });
    } catch (error: any) {
      toast({ title: "Erro ao salvar", description: error.message, variant: "destructive" });
    } finally {
      setSaving(false);
    }
  };

  const testConnection = async (provider: string) => {
    setStatus((prev) => ({ ...prev, [provider]: "testing" }));
    try {
      let endpoint = "";
      let authKey = "";

      if (provider === "groq") {
        endpoint = "https://api.groq.com/openai/v1/models";
        authKey = groqKeys.find((k) => k.trim() !== "") || "";
      } else if (provider === "openrouter") {
        endpoint = "https://openrouter.ai/api/v1/models";
        authKey = openRouterKey;
      } else if (provider === "9router") {
        endpoint = `${nineRouter.url.replace(/\/$/, "")}/models`;
        authKey = nineRouter.key;
      } else if (provider === "generic") {
        endpoint = `${genericRouter.url.replace(/\/$/, "")}/models`;
        authKey = genericRouter.key;
      }

      if (!authKey || ((provider === "9router" || provider === "generic") && !endpoint)) {
        throw new Error("Credenciais ou URL incompletas.");
      }

      const res = await fetch(endpoint, {
        headers: {
          Authorization: `Bearer ${authKey}`,
          "Content-Type": "application/json",
        },
      });

      if (!res.ok) {
        throw new Error(`Status ${res.status}: ${res.statusText}`);
      }

      const data = await res.json();
      let fetchedModels: string[] = [];
      
      if (data.data && Array.isArray(data.data)) {
        fetchedModels = data.data.map((m: any) => m.id);
      }

      setAvailableModels(prev => ({ ...prev, [provider]: fetchedModels }));
      setStatus((prev) => ({ ...prev, [provider]: "success" }));
      toast({ title: "Conexão Estabelecida!", description: `${fetchedModels.length} modelos validados e listados com sucesso.` });
    } catch (err: any) {
      setStatus((prev) => ({ ...prev, [provider]: "error" }));
      toast({
        title: "Falha na Conexão",
        description: err.message || "Não foi possível conectar à API.",
        variant: "destructive",
      });
    }
  };

  const updateRoute = (task: string, field: keyof RouteConfig, value: string) => {
    setRoutes((prev) => ({
      ...prev,
      [task]: { ...prev[task], [field]: value },
    }));
  };

  const renderBadge = (provider: string) => {
    const s = status[provider];
    if (s === "testing") return <Badge variant="outline" className="bg-yellow-500/10 text-yellow-500">Testando...</Badge>;
    if (s === "success") return <Badge variant="outline" className="bg-emerald-500/10 text-emerald-500 flex gap-1"><CheckCircle2 className="w-3 h-3" /> Conectado</Badge>;
    if (s === "error") return <Badge variant="outline" className="bg-red-500/10 text-red-500 flex gap-1"><XCircle className="w-3 h-3" /> Falha</Badge>;
    return <Badge variant="outline" className="text-muted-foreground">Não Testado</Badge>;
  };

  if (loading) {
    return (
      <div className="flex items-center justify-center py-10">
        <Loader2 className="w-8 h-8 animate-spin text-primary" />
      </div>
    );
  }

  return (
    <div className="space-y-8 animate-in fade-in">
      {/* Indicadores de Crédito */}
      <div className="flex items-start gap-3 p-4 rounded-xl border border-primary/20 bg-primary/5">
        <Info className="w-5 h-5 text-primary mt-0.5 shrink-0" />
        <div className="space-y-1">
          <p className="text-sm font-bold text-foreground">Regras de Consumo de Créditos de IA</p>
          <p className="text-xs text-muted-foreground leading-relaxed">
            <strong>Administradores:</strong> Podem realizar requisições ilimitadas para testes e configurações (usando as chaves inseridas abaixo ou os modelos default Lovable).
            <br />
            <strong>Usuários Comuns (Vendedores):</strong> O uso das ferramentas de IA abate os tokens/créditos de suas <i>cotas mensais</i>. Se o saldo acabar, o sistema os alertará para solicitar mais limite.
          </p>
        </div>
      </div>

      <div>
        <div className="flex items-center justify-between mb-4">
          <h2 className="text-lg font-bold flex items-center gap-2">
            <Server className="w-5 h-5 text-primary" /> Gateways e Provedores (API Keys)
          </h2>
          <Button onClick={handleSaveAll} disabled={saving} className="gap-2">
            {saving ? <Loader2 className="w-4 h-4 animate-spin" /> : <Save className="w-4 h-4" />}
            Salvar Configurações de IA
          </Button>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-4 gap-6">
          {/* Groq Card */}
          <Card className="border border-border/50 shadow-sm flex flex-col">
            <CardHeader className="pb-3 bg-secondary/20">
              <div className="flex justify-between items-start">
                <div>
                  <CardTitle className="text-base font-bold flex items-center gap-2">
                    <Zap className="w-4 h-4 text-yellow-500" /> Groq (3 Slots)
                  </CardTitle>
                  <CardDescription className="text-xs mt-1">
                    Provedor ultra-rápido. O sistema faz fallback automático.
                  </CardDescription>
                </div>
              </div>
            </CardHeader>
            <CardContent className="pt-4 flex flex-col flex-1 space-y-4">
              {[0, 1, 2].map((idx) => (
                <div key={idx} className="space-y-1">
                  <Label className="text-[10px] uppercase text-muted-foreground">Chave de API {idx + 1}</Label>
                  <Input
                    type="password"
                    value={groqKeys[idx]}
                    onChange={(e) => {
                      const newKeys = [...groqKeys];
                      newKeys[idx] = e.target.value;
                      setGroqKeys(newKeys);
                    }}
                    placeholder="gsk_..."
                    className="h-8 text-xs font-mono"
                  />
                </div>
              ))}
              <div className="flex items-center justify-between pt-2 border-t border-border/50 mt-auto">
                {renderBadge("groq")}
                <Button size="sm" variant="secondary" className="h-7 text-[10px]" onClick={() => testConnection("groq")}>
                  Testar / Validar
                </Button>
              </div>
            </CardContent>
          </Card>

          {/* 9Router Card */}
          <Card className="border border-border/50 shadow-sm flex flex-col">
            <CardHeader className="pb-3 bg-secondary/20">
              <div className="flex justify-between items-start">
                <div>
                  <CardTitle className="text-base font-bold flex items-center gap-2">
                    <Server className="w-4 h-4 text-emerald-500" /> 9Router (VPS)
                  </CardTitle>
                  <CardDescription className="text-xs mt-1">
                    Conecte sua própria infraestrutura VPS Dedicada.
                  </CardDescription>
                </div>
              </div>
            </CardHeader>
            <CardContent className="pt-4 flex flex-col flex-1 space-y-4">
              <div className="space-y-1">
                <Label className="text-[10px] uppercase text-muted-foreground">URL Base (Endpoint)</Label>
                <Input
                  type="url"
                  value={nineRouter.url}
                  onChange={(e) => setNineRouter({ ...nineRouter, url: e.target.value })}
                  placeholder="https://9router.nextsulutions.pt"
                  className="h-8 text-xs font-mono"
                />
              </div>
              <div className="space-y-1">
                <Label className="text-[10px] uppercase text-muted-foreground">Chave de Acesso (Bearer)</Label>
                <Input
                  type="password"
                  value={nineRouter.key}
                  onChange={(e) => setNineRouter({ ...nineRouter, key: e.target.value })}
                  placeholder="sk-..."
                  className="h-8 text-xs font-mono"
                />
              </div>
              <div className="flex items-center justify-between pt-2 border-t border-border/50 mt-auto">
                {renderBadge("9router")}
                <Button size="sm" variant="secondary" className="h-7 text-[10px]" onClick={() => testConnection("9router")}>
                  Testar / Validar
                </Button>
              </div>
            </CardContent>
          </Card>

          {/* OpenRouter Card */}
          <Card className="border border-border/50 shadow-sm flex flex-col">
            <CardHeader className="pb-3 bg-secondary/20">
              <div className="flex justify-between items-start">
                <div>
                  <CardTitle className="text-base font-bold flex items-center gap-2">
                    <Brain className="w-4 h-4 text-purple-500" /> OpenRouter
                  </CardTitle>
                  <CardDescription className="text-xs mt-1">
                    Acesso a múltiplos LLMs como Claude, GPT-4, Llama 3.
                  </CardDescription>
                </div>
              </div>
            </CardHeader>
            <CardContent className="pt-4 flex flex-col flex-1 space-y-4">
              <div className="space-y-1">
                <Label className="text-[10px] uppercase text-muted-foreground">Chave de API</Label>
                <Input
                  type="password"
                  value={openRouterKey}
                  onChange={(e) => setOpenRouterKey(e.target.value)}
                  placeholder="sk-or-v1-..."
                  className="h-8 text-xs font-mono"
                />
              </div>
              <div className="flex items-center justify-between pt-2 border-t border-border/50 mt-auto">
                {renderBadge("openrouter")}
                <Button size="sm" variant="secondary" className="h-7 text-[10px]" onClick={() => testConnection("openrouter")}>
                  Testar / Validar
                </Button>
              </div>
            </CardContent>
          </Card>

          {/* Generic Provider Card */}
          <Card className="border border-border/50 shadow-sm flex flex-col">
            <CardHeader className="pb-3 bg-secondary/20">
              <div className="flex justify-between items-start">
                <div>
                  <CardTitle className="text-base font-bold flex items-center gap-2">
                    <Globe className="w-4 h-4 text-blue-500" /> Genérico / Custom
                  </CardTitle>
                  <CardDescription className="text-xs mt-1">
                    Endpoints alternativos (OpenAI compatible).
                  </CardDescription>
                </div>
              </div>
            </CardHeader>
            <CardContent className="pt-4 flex flex-col flex-1 space-y-3">
              <div className="space-y-1">
                <Label className="text-[10px] uppercase text-muted-foreground">Nome Interno</Label>
                <Input
                  type="text"
                  value={genericRouter.name}
                  onChange={(e) => setGenericRouter({ ...genericRouter, name: e.target.value })}
                  placeholder="Ex: Ollama Local"
                  className="h-8 text-xs"
                />
              </div>
              <div className="space-y-1">
                <Label className="text-[10px] uppercase text-muted-foreground">URL Base</Label>
                <Input
                  type="url"
                  value={genericRouter.url}
                  onChange={(e) => setGenericRouter({ ...genericRouter, url: e.target.value })}
                  placeholder="https://api.openai.com/v1"
                  className="h-8 text-xs font-mono"
                />
              </div>
              <div className="space-y-1">
                <Label className="text-[10px] uppercase text-muted-foreground">Chave de Acesso</Label>
                <Input
                  type="password"
                  value={genericRouter.key}
                  onChange={(e) => setGenericRouter({ ...genericRouter, key: e.target.value })}
                  placeholder="sk-..."
                  className="h-8 text-xs font-mono"
                />
              </div>
              <div className="flex items-center justify-between pt-2 border-t border-border/50 mt-auto">
                {renderBadge("generic")}
                <Button size="sm" variant="secondary" className="h-7 text-[10px]" onClick={() => testConnection("generic")}>
                  Testar / Validar
                </Button>
              </div>
            </CardContent>
          </Card>
        </div>
      </div>

      <div>
        <h2 className="text-lg font-bold flex items-center gap-2 mb-4 pt-6 border-t">
          <Zap className="w-5 h-5 text-primary" /> Roteamento de Modelos por Caso de Uso
        </h2>
        <div className="rounded-md border overflow-hidden">
          <table className="w-full text-sm text-left">
            <thead className="bg-secondary/50 text-muted-foreground">
              <tr>
                <th className="px-4 py-3 font-medium">Caso de Uso (Contexto)</th>
                <th className="px-4 py-3 font-medium w-1/4">Gateway Preferencial</th>
                <th className="px-4 py-3 font-medium w-1/4">Modelo Selecionado</th>
                <th className="px-4 py-3 font-medium w-32">Max Tokens</th>
              </tr>
            </thead>
            <tbody className="divide-y">
              {[
                { id: "images", name: "Geração / Visão", desc: "Modelos visuais (ex: dall-e, vision)" },
                { id: "copy", name: "Copywriting / Textos", desc: "Velocidade e criatividade" },
                { id: "docs", name: "Análise de Documentos", desc: "Janelas de contexto longo para PDFs" },
                { id: "complex", name: "Respostas Complexas", desc: "Raciocínio profundo e relatórios longos" },
              ].map((task) => (
                <tr key={task.id} className="bg-card hover:bg-secondary/10">
                  <td className="px-4 py-3">
                    <div className="font-medium text-foreground">{task.name}</div>
                    <div className="text-[10px] text-muted-foreground">{task.desc}</div>
                  </td>
                  <td className="px-4 py-3">
                    <Select
                      value={routes[task.id].provider}
                      onValueChange={(val) => updateRoute(task.id, "provider", val)}
                    >
                      <SelectTrigger className="h-8 text-xs">
                        <SelectValue placeholder="Selecione" />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value="lovable">Padrão (Lovable Edge)</SelectItem>
                        <SelectItem value="groq">Groq</SelectItem>
                        <SelectItem value="9router">9Router</SelectItem>
                        <SelectItem value="openrouter">OpenRouter</SelectItem>
                        <SelectItem value="generic">{genericRouter.name || "Genérico"}</SelectItem>
                      </SelectContent>
                    </Select>
                  </td>
                  <td className="px-4 py-3">
                    <Input
                      list={`models-${task.id}`}
                      value={routes[task.id].model}
                      onChange={(e) => updateRoute(task.id, "model", e.target.value)}
                      placeholder="Ex: llama-3.1-70b"
                      className="h-8 text-xs font-mono"
                    />
                    <datalist id={`models-${task.id}`}>
                      {availableModels[routes[task.id].provider]?.map(m => (
                        <option key={m} value={m} />
                      ))}
                    </datalist>
                  </td>
                  <td className="px-4 py-3">
                    <Input
                      type="number"
                      value={routes[task.id].max_tokens}
                      onChange={(e) => updateRoute(task.id, "max_tokens", e.target.value)}
                      placeholder="2048"
                      className="h-8 text-xs font-mono w-24"
                    />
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
