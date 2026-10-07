import { useState, useEffect } from "react";
import { Card, CardContent, CardHeader, CardTitle, CardFooter } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Label } from "@/components/ui/label";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter, DialogDescription } from "@/components/ui/dialog";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Loader2, Search, Check, Bot, AlertTriangle, Dices, List } from "lucide-react";
import { invokeEdge } from "@/lib/edge-functions";
import { toast } from "@/hooks/use-toast";
import { cn } from "@/lib/utils";

const MAX_AUDIT_SKUS = 25;

interface AuditedProduct {
  sku: string;
  original: any;
  suggested: any;
  current_name: string;
  current_short_description: string;
  current_description: string;
  current_meta_description: string;
  current_dimensions: string;
  current_weight: string;
}

export default function MagentoSeoAuditor() {
  const [loading, setLoading] = useState(false);
  const [isUpdating, setIsUpdating] = useState(false);
  const [products, setProducts] = useState<AuditedProduct[]>([]);
  const [customSkus, setCustomSkus] = useState("");
  
  const [storeViews, setStoreViews] = useState<any[]>([]);
  const [selectedStoreView, setSelectedStoreView] = useState("");
  const [updatingSku, setUpdatingSku] = useState<string | null>(null);

  useEffect(() => {
    // Load store views on mount
    invokeEdge<any[]>("magento-seo-optimizer", { body: { action: "list-store-views" } })
      .then(res => {
        const views = Array.isArray(res) ? res : [];
        setStoreViews(views);
        setSelectedStoreView(views[0]?.code || "all");
      })
      .catch(err => {
        console.error("Erro ao buscar store views", err);
        setStoreViews([]);
        setSelectedStoreView("all");
      });
  }, []);

  const handleAudit = async (mode: "random" | "sku") => {
    setLoading(true);
    setProducts([]);
    try {
      let skusToAudit: string[] = [];
      if (mode === "sku") {
        skusToAudit = customSkus.split(/[\n,]+/).map(s => s.trim()).filter(Boolean);
        if (skusToAudit.length === 0) {
          toast({ title: "Nenhum SKU informado", description: "Digite ao menos um SKU para auditar.", variant: "destructive" });
          setLoading(false);
          return;
        }
        if (skusToAudit.length > MAX_AUDIT_SKUS) {
           skusToAudit = skusToAudit.slice(0, MAX_AUDIT_SKUS);
           toast({ title: "Aviso", description: `Apenas os primeiros ${MAX_AUDIT_SKUS} SKUs serão processados.`, variant: "default" });
        }
      }

      const data = await invokeEdge<any>("magento-seo-optimizer", {
        body: {
          action: mode === "random" ? "random-audit" : "sku-audit",
          skus: skusToAudit
        }
      });

      if (data?.error) throw new Error(data.error);
      if (!data?.products || data.products.length === 0) {
        const f = Array.isArray(data?.failures) && data.failures.length ? ` Detalhes: ${data.failures.join("; ")}` : " Verifique se os SKUs existem no Magento.";
        toast({ title: "Nenhum produto", description: `Não foram retornados produtos da auditoria.${f}`, variant: "destructive" });
        return;
      }

      const formatted = data.products.map((p: any) => ({
        ...p,
        current_name: p.suggested?.suggested_name || p.original?.name || "",
        current_short_description: p.suggested?.suggested_short_description || p.original?.short_description || "",
        current_description: p.suggested?.suggested_description || p.original?.description || "",
        current_meta_description: p.suggested?.suggested_meta_description || p.original?.meta_description || "",
        current_dimensions: p.original?.dimensions || "",
        current_weight: p.original?.weight || "",
      }));
      
      setProducts(formatted);
      toast({ title: "Auditoria concluída", description: `${formatted.length} produtos analisados com sucesso.` });
    } catch (e: any) {
      toast({ title: "Erro na auditoria", description: e.message, variant: "destructive" });
    } finally {
      setLoading(false);
    }
  };

  const handleUpdateChange = (sku: string, field: keyof AuditedProduct, value: string) => {
    setProducts(prev => prev.map(p => p.sku === sku ? { ...p, [field]: value } : p));
  };

  const confirmUpdate = async () => {
    const p = products.find(prod => prod.sku === updatingSku);
    if (!p || !selectedStoreView) return;

    setIsUpdating(true);
    try {
      const result = await invokeEdge<any>("magento-seo-optimizer", {
        body: {
          action: "update-product-seo",
          productId: p.sku,
          storeViewCode: selectedStoreView,
          name: p.current_name,
          short_description: p.current_short_description,
          description: p.current_description,
          meta_description: p.current_meta_description,
          weight: p.current_weight,
          dimensions: p.current_dimensions
        }
      });
      if (result?.error) throw new Error(result.error);
      
      setProducts(prev => prev.filter(prod => prod.sku !== updatingSku));
      setUpdatingSku(null);
      toast({ title: "Produto atualizado", description: `SKU ${p.sku} otimizado na visão ${selectedStoreView}.` });
    } catch (e: any) {
      toast({ title: "Erro ao atualizar", description: e.message, variant: "destructive" });
    } finally {
      setIsUpdating(false);
    }
  };

  return (
    <div className="space-y-6 pt-2">
      <div>
        <h2 className="text-xl font-black flex items-center gap-2"><Bot className="h-5 w-5 text-primary" /> Auditoria SEO Avançada</h2>
        <p className="text-sm text-muted-foreground">Diagnóstico e otimização por Arquiteto Sênior de SEO (IA) integrado ao Magento.</p>
      </div>

      <Card>
        <CardContent className="p-4">
          <Tabs defaultValue="random" className="w-full">
            <TabsList className="mb-4">
              <TabsTrigger value="random" className="gap-2">
                <Dices className="w-4 h-4" /> Aleatório (25 SKUs)
              </TabsTrigger>
              <TabsTrigger value="sku" className="gap-2">
                <List className="w-4 h-4" /> Por SKU (Até 10)
              </TabsTrigger>
            </TabsList>
            
            <TabsContent value="random" className="space-y-4">
              <p className="text-sm text-muted-foreground">Busca 25 produtos aleatórios no seu catálogo Magento para propor otimizações contínuas de SEO sem precisar escolher manualmente.</p>
              <Button onClick={() => handleAudit("random")} disabled={loading}>
                {loading ? <Loader2 className="w-4 h-4 mr-2 animate-spin" /> : <Search className="w-4 h-4 mr-2" />}
                Auditar 25 Produtos Aleatórios
              </Button>
            </TabsContent>
            
            <TabsContent value="sku" className="space-y-4 max-w-xl">
              <div className="space-y-2">
                <Label>Digite os SKUs (separados por vírgula ou linha)</Label>
                <Textarea 
                  placeholder="Ex: SKU-123, SKU-456&#10;SKU-789"
                  value={customSkus}
                  onChange={e => setCustomSkus(e.target.value)}
                  rows={4}
                />
              </div>
              <Button onClick={() => handleAudit("sku")} disabled={loading}>
                {loading ? <Loader2 className="w-4 h-4 mr-2 animate-spin" /> : <Search className="w-4 h-4 mr-2" />}
                Auditar SKUs Específicos
              </Button>
            </TabsContent>
          </Tabs>
        </CardContent>
      </Card>

      <div className="space-y-6">
        {products.length > 0 && <h3 className="text-lg font-bold border-b pb-2">Produtos Auditados ({products.length})</h3>}
        
        {products.map(p => (
          <Card key={p.sku} className="border-primary/20">
            <CardHeader className="bg-secondary/30 pb-4">
              <div className="flex flex-col sm:flex-row justify-between items-start gap-4">
                <div>
                  <CardTitle className="text-lg font-bold text-primary flex items-center gap-2">
                    {p.sku}
                  </CardTitle>
                  <p className="text-xs text-muted-foreground mt-1.5 flex items-center gap-1">
                    <AlertTriangle className="w-3 h-3 text-amber-500" />
                    <strong>Score IA: {p.suggested?.seo_score || 0}/100</strong> — {p.suggested?.seo_diagnosis || "Sem diagnóstico"}
                  </p>
                </div>
                <Button onClick={() => setUpdatingSku(p.sku)} className="gap-2 shrink-0">
                  <Check className="w-4 h-4" /> Aprovar e Atualizar
                </Button>
              </div>
            </CardHeader>
            <CardContent className="pt-6">
              <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
                <div className="space-y-2">
                  <Label className="text-xs uppercase text-muted-foreground">Título</Label>
                  <Input 
                    value={p.current_name} 
                    onChange={e => handleUpdateChange(p.sku, "current_name", e.target.value)} 
                  />
                  <p className="text-[10px] text-muted-foreground line-through truncate" title={p.original?.name}>
                    Original: {p.original?.name}
                  </p>
                </div>
                
                <div className="space-y-2">
                  <Label className="text-xs uppercase text-muted-foreground">Meta Descrição</Label>
                  <Input 
                    value={p.current_meta_description} 
                    onChange={e => handleUpdateChange(p.sku, "current_meta_description", e.target.value)} 
                  />
                  <p className="text-[10px] text-muted-foreground line-through truncate" title={p.original?.meta_description}>
                    Original: {p.original?.meta_description || "Vazio"}
                  </p>
                </div>

                <div className="space-y-2 md:col-span-2">
                  <Label className="text-xs uppercase text-muted-foreground">Descrição Curta (Bullets)</Label>
                  <Textarea 
                    rows={3} 
                    value={p.current_short_description} 
                    onChange={e => handleUpdateChange(p.sku, "current_short_description", e.target.value)} 
                    className="font-mono text-xs"
                  />
                </div>

                <div className="space-y-2 md:col-span-2">
                  <Label className="text-xs uppercase text-muted-foreground">Descrição Completa (HTML)</Label>
                  <Textarea 
                    rows={6} 
                    value={p.current_description} 
                    onChange={e => handleUpdateChange(p.sku, "current_description", e.target.value)} 
                    className="font-mono text-xs"
                  />
                </div>
                
                <div className="space-y-2">
                  <Label className="text-xs uppercase text-muted-foreground flex justify-between">
                    <span>Medidas (Comp/Larg/Alt)</span>
                  </Label>
                  <Input 
                    value={p.current_dimensions} 
                    onChange={e => handleUpdateChange(p.sku, "current_dimensions", e.target.value)}
                    className="text-xs"
                  />
                  <p className="text-[10px] text-muted-foreground">
                    Se ausentes, a IA tentou adicionar esses dados na Descrição Completa acima.
                  </p>
                </div>
                <div className="space-y-2">
                  <Label className="text-xs uppercase text-muted-foreground flex justify-between">
                    <span>Peso (kg)</span>
                  </Label>
                  <Input 
                    value={p.current_weight} 
                    onChange={e => handleUpdateChange(p.sku, "current_weight", e.target.value)}
                    className="text-xs"
                  />
                </div>
              </div>
            </CardContent>
          </Card>
        ))}
      </div>

      <Dialog open={!!updatingSku} onOpenChange={(o) => !o && setUpdatingSku(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Confirmar Atualização de SEO</DialogTitle>
            <DialogDescription>
              Escolha em qual Visão de Loja (Store View) deseja aplicar as otimizações para o SKU <strong>{updatingSku}</strong>.
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-4 py-4">
            <div className="space-y-2">
              <Label>Visão de Loja</Label>
              <Select value={selectedStoreView} onValueChange={setSelectedStoreView}>
                <SelectTrigger>
                  <SelectValue placeholder="Selecione a loja..." />
                </SelectTrigger>
                <SelectContent>
                  {storeViews.length === 0 && <SelectItem value="all">Todas as lojas (all)</SelectItem>}
                  {storeViews.map((sv: any) => (
                    <SelectItem key={sv.code} value={sv.code}>{sv.name} ({sv.code})</SelectItem>
                  ))}
                </SelectContent>
              </Select>
              <p className="text-xs text-muted-foreground">
                Isso previne que a atualização modifique inadvertidamente textos de outras linguagens ou lojas ativas.
              </p>
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setUpdatingSku(null)} disabled={isUpdating}>Cancelar</Button>
            <Button onClick={confirmUpdate} disabled={isUpdating || !selectedStoreView}>
              {isUpdating ? <Loader2 className="w-4 h-4 mr-2 animate-spin" /> : null}
              {isUpdating ? "Atualizando..." : "Confirmar e Atualizar Magento"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
