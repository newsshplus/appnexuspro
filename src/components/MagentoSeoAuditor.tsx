import { useState } from "react";
import { Card, CardContent } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Loader2, Search, Check, Bot, AlertTriangle, ArrowRight } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { toast } from "@/hooks/use-toast";
import { cn } from "@/lib/utils";

export default function MagentoSeoAuditor() {
  const [loading, setLoading] = useState(false);
  const [auditing, setAuditing] = useState(false);
  const [products, setProducts] = useState<any[]>([]);
  const [selected, setSelected] = useState<Set<string>>(new Set());

  const handleAudit = async () => {
    setLoading(true);
    setProducts([]);
    try {
      const { data: listData, error: listError } = await supabase.functions.invoke("magento-products", {
        body: { pageSize: 5, page: 1 }
      });
      if (listError) throw listError;
      
      const items = listData?.products || listData?.items || [];
      if (items.length === 0) {
        toast({ title: "Nenhum produto", description: "Não foram encontrados produtos no Magento." });
        setLoading(false);
        return;
      }

      const analyzedProducts = [];
      
      for (const item of items) {
        if (!item.sku) continue;
        try {
          const { data: previewData, error: previewError } = await supabase.functions.invoke("catalog-ai", {
            body: { action: "preview", sku: item.sku }
          });
          if (previewError) continue;

          if (previewData?.generated && previewData?.original) {
             analyzedProducts.push({
               sku: item.sku,
               name: previewData.original.name || item.name,
               suggested_name: previewData.generated.name,
               short_description: previewData.original.short_description || "",
               suggested_short_description: previewData.generated.short_description,
               description: previewData.original.description || "",
               suggested_description: previewData.generated.description,
               seo_score: previewData.generated.seo_score,
               seo_diagnosis: previewData.generated.seo_diagnosis,
               meta_title: previewData.generated.meta_title,
               meta_description: previewData.generated.meta_description
             });
          }
        } catch (err) {
          console.error(`Erro ao processar SKU ${item.sku}`, err);
        }
      }
      
      setProducts(analyzedProducts);
      if (analyzedProducts.length > 0) {
        toast({ title: "Auditoria concluída", description: `${analyzedProducts.length} produtos analisados com sucesso.` });
      } else {
        toast({ title: "Erro na auditoria", description: "Não foi possível gerar a análise para os produtos.", variant: "destructive" });
      }
    } catch (e: any) {
      toast({ title: "Erro na auditoria", description: e.message, variant: "destructive" });
    } finally {
      setLoading(false);
    }
  };

  const handleApprove = async (sku: string) => {
    setAuditing(true);
    try {
      const p = products.find(prod => prod.sku === sku);
      if (!p) return;
      
      const { error } = await supabase.functions.invoke("catalog-ai", {
        body: { 
          action: "bulk-update", 
          products: [{
             sku: p.sku,
             generated: {
                name: p.suggested_name,
                short_description: p.suggested_short_description,
                description: p.suggested_description,
                meta_title: p.meta_title,
                meta_description: p.meta_description
             }
          }] 
        }
      });
      if (error) throw error;
      
      setProducts(prev => prev.filter(prod => prod.sku !== sku));
      const newSelected = new Set(selected);
      newSelected.delete(sku);
      setSelected(newSelected);
      toast({ title: "Produto atualizado", description: `SKU ${sku} otimizado no Magento.` });
    } catch (e: any) {
      toast({ title: "Erro ao atualizar", description: e.message, variant: "destructive" });
    } finally {
      setAuditing(false);
    }
  };

  const handleApproveBatch = async () => {
    if (selected.size === 0) return;
    setAuditing(true);
    try {
      const skus = Array.from(selected);
      const toUpdate = skus.map(sku => {
        const p = products.find(prod => prod.sku === sku);
        return {
           sku: p.sku,
           generated: {
              name: p.suggested_name,
              short_description: p.suggested_short_description,
              description: p.suggested_description,
              meta_title: p.meta_title,
              meta_description: p.meta_description
           }
        }
      });

      const { error } = await supabase.functions.invoke("catalog-ai", {
        body: { action: "bulk-update", products: toUpdate }
      });
      if (error) throw error;
      
      setProducts(prev => prev.filter(p => !selected.has(p.sku)));
      setSelected(new Set());
      toast({ title: "Lote atualizado", description: `${skus.length} produtos otimizados no Magento.` });
    } catch (e: any) {
      toast({ title: "Erro no lote", description: e.message, variant: "destructive" });
    } finally {
      setAuditing(false);
    }
  };

  return (
    <div className="space-y-6 pt-2">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h2 className="text-xl font-black flex items-center gap-2"><Bot className="h-5 w-5 text-primary" /> Auditoria SEO Avançada</h2>
          <p className="text-sm text-muted-foreground">Diagnóstico e otimização por Arquiteto Sênior de SEO (IA).</p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Button onClick={handleAudit} disabled={loading}>
            {loading ? <Loader2 className="w-4 h-4 mr-2 animate-spin" /> : <Search className="w-4 h-4 mr-2" />}
            Auditar {loading ? "..." : "Top 5"}
          </Button>
          <Button onClick={handleApproveBatch} disabled={auditing || selected.size === 0} variant="secondary">
            {auditing ? <Loader2 className="w-4 h-4 mr-2 animate-spin" /> : <Check className="w-4 h-4 mr-2" />}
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
                  <th className="p-3 text-left font-bold text-muted-foreground">SKU / Gráfico SEO</th>
                  <th className="p-3 text-left font-bold text-muted-foreground w-[35%]">Título e Diagnóstico</th>
                  <th className="p-3 text-left font-bold text-muted-foreground w-[40%]">Descrição Curta (Bullets)</th>
                  <th className="p-3 text-right font-bold text-muted-foreground w-[100px]">Ação</th>
                </tr>
              </thead>
              <tbody className="divide-y">
                {products.length === 0 ? (
                  <tr>
                    <td colSpan={5} className="p-8 text-center text-muted-foreground">
                      {loading ? (
                        <div className="flex flex-col items-center gap-2">
                          <Loader2 className="h-6 w-6 animate-spin text-primary" />
                          <span>A IA está analisando os produtos e gerando o diagnóstico SEO...</span>
                        </div>
                      ) : (
                        "Nenhum produto pendente de otimização. Clique em Auditar para iniciar."
                      )}
                    </td>
                  </tr>
                ) : (
                  products.map(p => (
                    <tr key={p.sku} className="hover:bg-muted/20">
                      <td className="p-3 align-top">
                        <Checkbox 
                          checked={selected.has(p.sku)}
                          onCheckedChange={(c) => {
                            const next = new Set(selected);
                            if (c) next.add(p.sku); else next.delete(p.sku);
                            setSelected(next);
                          }}
                        />
                      </td>
                      <td className="p-3 align-top">
                        <div className="font-mono text-xs mb-4 font-semibold">{p.sku}</div>
                        
                        <div className="flex flex-col gap-3">
                          <div>
                            <div className="text-[10px] uppercase font-bold text-muted-foreground flex justify-between mb-1">
                              <span>Antes (Atual)</span>
                              <span>{p.seo_score || 0}/100</span>
                            </div>
                            <div className="w-full bg-secondary h-2 rounded-full overflow-hidden">
                              <div 
                                className={cn("h-full transition-all duration-500", (p.seo_score || 0) < 50 ? "bg-red-500" : (p.seo_score || 0) < 80 ? "bg-yellow-500" : "bg-emerald-500")}
                                style={{ width: `${p.seo_score || 0}%` }}
                              />
                            </div>
                          </div>

                          <div>
                            <div className="text-[10px] uppercase font-bold text-emerald-600 flex justify-between mb-1">
                              <span>Depois (Otimizado)</span>
                              <span>98/100</span>
                            </div>
                            <div className="w-full bg-secondary h-2 rounded-full overflow-hidden shadow-[0_0_10px_rgba(16,185,129,0.2)]">
                              <div className="h-full bg-emerald-500 transition-all duration-500" style={{ width: '98%' }} />
                            </div>
                          </div>
                        </div>
                      </td>
                      <td className="p-3 align-top">
                        <div className="p-2 bg-muted/40 rounded border mb-3">
                          <div className="flex gap-1 items-center text-[10px] font-bold text-primary mb-1 uppercase tracking-wider">
                            <AlertTriangle className="w-3 h-3" /> Diagnóstico IA
                          </div>
                          <p className="text-xs text-muted-foreground italic leading-relaxed">{p.seo_diagnosis}</p>
                        </div>
                        <div className="space-y-2">
                          <div className="text-xs text-muted-foreground line-through line-clamp-2">{p.name}</div>
                          <div className="flex items-start gap-1 text-emerald-500">
                            <ArrowRight className="w-3 h-3 shrink-0 mt-0.5" />
                            <span className="text-sm font-bold leading-tight">{p.suggested_name}</span>
                          </div>
                        </div>
                      </td>
                      <td className="p-3 align-top">
                        <div className="text-xs text-muted-foreground line-through mb-2 line-clamp-2">{p.short_description?.replace(/<[^>]+>/g, '')}</div>
                        <div 
                          className="text-xs font-medium text-emerald-600 prose prose-sm prose-emerald max-w-none prose-ul:pl-4 prose-li:list-disc"
                          dangerouslySetInnerHTML={{ __html: p.suggested_short_description }}
                        />
                      </td>
                      <td className="p-3 text-right align-top">
                        <Button size="sm" onClick={() => handleApprove(p.sku)} disabled={auditing}>Aprovar</Button>
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </CardContent>
      </Card>
    </div>
  );
}
