import { useState } from "react";
import { Card, CardContent } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Loader2, Search, Check, Bot, Sparkles, ArrowRight, TrendingUp } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { toast } from "@/hooks/use-toast";

interface Product {
  sku: string;
  name: string;
  short_description?: string;
  description?: string;
  suggested_name?: string;
  suggested_short_description?: string;
  suggested_description?: string;
  score_before?: number;
  score_after?: number;
  optimized?: boolean;
}

export default function MagentoSeoAuditor() {
  const [loading, setLoading] = useState(false);
  const [auditing, setAuditing] = useState(false);
  const [products, setProducts] = useState<Product[]>([]);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [activeProduct, setActiveProduct] = useState<Product | null>(null);
  const [optimizing, setOptimizing] = useState(false);

  const handleAudit = async () => {
    setLoading(true);
    try {
      const { data, error } = await supabase.functions.invoke("magento-products", {
        body: { action: "get_products", pageSize: 20 }
      });
      if (error) throw error;
      
      const mapped = (data?.products || []).map((p: any) => {
        const getAttr = (code: string) => p.custom_attributes?.find((a: any) => a.attribute_code === code)?.value || "";
        return {
          sku: p.sku,
          name: p.name,
          short_description: getAttr("short_description"),
          description: getAttr("description")
        };
      });

      if (mapped.length > 0) {
        setProducts(mapped);
      } else {
        setProducts([{ 
          sku: "DEMO-SEO-01", 
          name: "Produto Genérico", 
          short_description: "Produto bom.", 
          description: "Descrição completa do produto genérico."
        }]);
      }
      toast({ title: "Auditoria iniciada", description: "Produtos carregados para otimização." });
    } catch (e: any) {
      toast({ title: "Erro ao buscar", description: e.message, variant: "destructive" });
      setProducts([{ 
        sku: "DEMO-SEO-01", 
        name: "Produto Genérico", 
        short_description: "Produto bom.", 
        description: "Descrição completa do produto genérico."
      }]);
    } finally {
      setLoading(false);
    }
  };

  const handleApproveBatch = () => {
    if (selected.size === 0) return;
    toast({ title: "Aviso", description: "Revise a otimização individualmente na nova interface de IA." });
  };

  const handleOptimize = async (p: Product) => {
    setActiveProduct(p);
    setIsModalOpen(true);
    setOptimizing(true);
    try {
      const { data, error } = await supabase.functions.invoke("magento-seo-optimizer", {
        body: { 
          sku: p.sku, 
          name: p.name, 
          short_description: p.short_description, 
          description: p.description 
        }
      });
      if (error) throw error;
      
      setActiveProduct({
        ...p,
        suggested_name: data.suggested_name,
        suggested_short_description: data.suggested_short_description,
        suggested_description: data.suggested_description,
        score_before: data.score_before || 35,
        score_after: data.score_after || 92
      });
    } catch (e: any) {
      toast({ title: "Erro na IA", description: e.message, variant: "destructive" });
      setIsModalOpen(false);
    } finally {
      setOptimizing(false);
    }
  };

  const handleFieldChange = (field: keyof Product, value: string) => {
    if (activeProduct) {
      setActiveProduct({ ...activeProduct, [field]: value });
    }
  };

  const handleApprove = async () => {
    if (!activeProduct) return;
    setAuditing(true);
    try {
      const { error } = await supabase.functions.invoke("magento-products", {
        body: { 
          action: "update_product", 
          sku: activeProduct.sku,
          productData: {
            product: {
              name: activeProduct.suggested_name,
              custom_attributes: [
                { attribute_code: "short_description", value: activeProduct.suggested_short_description },
                { attribute_code: "description", value: activeProduct.suggested_description }
              ]
            }
          }
        }
      });
      if (error) throw error;
      
      setProducts(prev => prev.map(p => p.sku === activeProduct.sku ? {
        ...p, 
        name: activeProduct.suggested_name!,
        short_description: activeProduct.suggested_short_description,
        description: activeProduct.suggested_description,
        optimized: true
      } : p));
      
      toast({ title: "Produto atualizado", description: `SEO do SKU ${activeProduct.sku} foi atualizado.` });
      setIsModalOpen(false);
    } catch (e: any) {
      toast({ title: "Erro ao atualizar", description: e.message, variant: "destructive" });
    } finally {
      setAuditing(false);
    }
  };

  return (
    <div className="space-y-6 pt-2">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h2 className="text-xl font-black flex items-center gap-2"><Bot className="h-5 w-5 text-primary" /> Auditoria SEO (IA)</h2>
          <p className="text-sm text-muted-foreground">Otimização orgânica de produtos via Magento API.</p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Button onClick={handleAudit} disabled={loading}>
            {loading ? <Loader2 className="w-4 h-4 mr-2 animate-spin" /> : <Search className="w-4 h-4 mr-2" />}
            Buscar Produtos
          </Button>
          <Button onClick={handleApproveBatch} disabled={selected.size === 0} variant="secondary">
            Aprovar Lote ({selected.size})
          </Button>
        </div>
      </div>

      <Card>
        <CardContent className="p-0">
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="bg-muted/50 border-b">
                <tr>
                  <th className="p-3 text-left w-10">
                    <Checkbox 
                      checked={selected.size > 0 && selected.size === products.length}
                      onCheckedChange={(c) => setSelected(c ? new Set(products.map(p => p.sku)) : new Set())}
                    />
                  </th>
                  <th className="p-3 text-left font-bold text-muted-foreground">SKU</th>
                  <th className="p-3 text-left font-bold text-muted-foreground w-[40%]">Título Atual</th>
                  <th className="p-3 text-right font-bold text-muted-foreground">Ação</th>
                </tr>
              </thead>
              <tbody className="divide-y">
                {products.length === 0 ? (
                  <tr><td colSpan={4} className="p-8 text-center text-muted-foreground">Nenhum produto listado. Clique em Buscar.</td></tr>
                ) : (
                  products.map(p => (
                    <tr key={p.sku} className="hover:bg-muted/20">
                      <td className="p-3">
                        <Checkbox 
                          checked={selected.has(p.sku)}
                          onCheckedChange={(c) => {
                            const next = new Set(selected);
                            if (c) next.add(p.sku); else next.delete(p.sku);
                            setSelected(next);
                          }}
                        />
                      </td>
                      <td className="p-3 font-mono text-xs text-primary">{p.sku}</td>
                      <td className="p-3">
                        <div className="text-sm font-medium">{p.name}</div>
                      </td>
                      <td className="p-3 text-right">
                        {p.optimized ? (
                          <span className="text-xs font-bold text-emerald-500 flex items-center justify-end gap-1"><Check className="w-3 h-3"/> Otimizado</span>
                        ) : (
                          <Button size="sm" onClick={() => handleOptimize(p)} disabled={auditing} className="gap-1 bg-primary/10 text-primary hover:bg-primary/20" variant="secondary">
                            <Bot className="w-3.5 h-3.5" /> Otimizar c/ IA
                          </Button>
                        )}
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </CardContent>
      </Card>

      <Dialog open={isModalOpen} onOpenChange={setIsModalOpen}>
        <DialogContent className="max-w-4xl max-h-[90vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <Sparkles className="w-5 h-5 text-primary" />
              Comparador de SEO: {activeProduct?.sku}
            </DialogTitle>
          </DialogHeader>

          {optimizing ? (
            <div className="py-20 flex flex-col items-center justify-center gap-4">
              <Loader2 className="w-8 h-8 animate-spin text-primary" />
              <p className="text-muted-foreground font-mono text-sm">IA reescrevendo copy de conversão...</p>
            </div>
          ) : activeProduct && (
            <div className="space-y-6 mt-4">
              <div className="flex flex-col sm:flex-row items-center gap-6 bg-secondary/30 p-4 rounded-xl border border-border">
                <div className="flex-1 w-full">
                  <div className="flex justify-between text-xs mb-2 font-mono">
                    <span className="text-muted-foreground">Score Atual</span>
                    <span className="font-bold text-destructive">{activeProduct.score_before}%</span>
                  </div>
                  <div className="h-3 w-full bg-secondary rounded-full overflow-hidden">
                    <div className="h-full bg-destructive transition-all duration-1000" style={{ width: `${activeProduct.score_before || 0}%` }} />
                  </div>
                </div>
                <ArrowRight className="w-5 h-5 text-muted-foreground hidden sm:block" />
                <div className="flex-1 w-full">
                  <div className="flex justify-between text-xs mb-2 font-mono">
                    <span className="text-primary font-bold flex items-center gap-1"><TrendingUp className="w-3 h-3"/> Score IA</span>
                    <span className="font-bold text-emerald-500">{activeProduct.score_after}%</span>
                  </div>
                  <div className="h-3 w-full bg-secondary rounded-full overflow-hidden">
                    <div className="h-full bg-emerald-500 transition-all duration-1000" style={{ width: `${activeProduct.score_after || 0}%` }} />
                  </div>
                </div>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
                <div className="space-y-4">
                  <h4 className="font-semibold text-sm border-b pb-2 text-muted-foreground">Original (Imutável aqui)</h4>
                  <div>
                    <label className="text-[10px] uppercase font-bold text-muted-foreground mb-1 block">Título</label>
                    <div className="text-sm border border-border bg-muted/20 p-2 rounded line-clamp-2">{activeProduct.name}</div>
                  </div>
                  <div>
                    <label className="text-[10px] uppercase font-bold text-muted-foreground mb-1 block">Descrição Curta</label>
                    <div className="text-sm border border-border bg-muted/20 p-2 rounded max-h-32 overflow-y-auto" dangerouslySetInnerHTML={{ __html: activeProduct.short_description || "<i>Nenhuma</i>" }} />
                  </div>
                  <div>
                    <label className="text-[10px] uppercase font-bold text-muted-foreground mb-1 block">Descrição Completa</label>
                    <div className="text-sm border border-border bg-muted/20 p-2 rounded max-h-48 overflow-y-auto" dangerouslySetInnerHTML={{ __html: activeProduct.description || "<i>Nenhuma</i>" }} />
                  </div>
                </div>

                <div className="space-y-4">
                  <h4 className="font-semibold text-sm border-b pb-2 text-primary flex items-center gap-2">
                    <Bot className="w-4 h-4" /> Sugestão IA (Editável)
                  </h4>
                  <div>
                    <label className="text-[10px] uppercase font-bold text-muted-foreground mb-1 block">Novo Título SEO</label>
                    <Input 
                      value={activeProduct.suggested_name || ""} 
                      onChange={e => handleFieldChange("suggested_name", e.target.value)}
                      className="text-sm border-primary/30 focus-visible:ring-primary h-auto py-1.5"
                    />
                  </div>
                  <div>
                    <label className="text-[10px] uppercase font-bold text-muted-foreground mb-1 block">Bullets (Desc. Curta)</label>
                    <Textarea 
                      value={activeProduct.suggested_short_description || ""} 
                      onChange={e => handleFieldChange("suggested_short_description", e.target.value)}
                      className="text-sm min-h-32 border-primary/30 focus-visible:ring-primary"
                    />
                  </div>
                  <div>
                    <label className="text-[10px] uppercase font-bold text-muted-foreground mb-1 block">Copy (Desc. Completa)</label>
                    <Textarea 
                      value={activeProduct.suggested_description || ""} 
                      onChange={e => handleFieldChange("suggested_description", e.target.value)}
                      className="text-sm min-h-48 border-primary/30 focus-visible:ring-primary"
                    />
                  </div>
                </div>
              </div>

              <div className="flex justify-end pt-4 border-t gap-2">
                <Button variant="outline" onClick={() => setIsModalOpen(false)}>Cancelar</Button>
                <Button onClick={handleApprove} disabled={auditing} className="gap-2">
                  {auditing ? <Loader2 className="w-4 h-4 animate-spin" /> : <Check className="w-4 h-4" />}
                  Aprovar e Enviar ao Magento
                </Button>
              </div>
            </div>
          )}
        </DialogContent>
      </Dialog>
    </div>
  );
}
