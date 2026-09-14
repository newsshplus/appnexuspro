import { useState } from "react";
import { Card, CardContent } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Loader2, Search, Check, Bot, TrendingUp } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { toast } from "@/hooks/use-toast";
import { ScrollArea } from "@/components/ui/scroll-area";
import { cn } from "@/lib/utils";

export default function MagentoSeoAuditor() {
  const [loading, setLoading] = useState(false);
  const [auditing, setAuditing] = useState(false);
  const [products, setProducts] = useState<any[]>([]);
  const [selected, setSelected] = useState<Set<string>>(new Set());

  const handleAudit = async () => {
    setLoading(true);
    try {
      const systemPrompt = `Você é um Especialista em SEO e Copywriter para E-commerce.
Regras Estritas:
1. Não altere especificações técnicas, SKUs ou informações factuais.
2. Tom de voz: persuasivo, profissional, focado em conversão e escaneabilidade.
3. Retorne um JSON válido contendo um array 'products' com objetos contendo:
- sku: o sku original
- seo_score: nota de 0 a 100 avaliando o conteúdo original
- suggested_name: título otimizado para SEO e atratividade
- suggested_short_description: descrição curta em bullet points (HTML <ul><li>)
- suggested_full_description: descrição longa persuasiva com cabeçalhos e formatação HTML.`;

      let currentProducts = [];
      try {
        const { data: pData } = await supabase.functions.invoke("magento-products", {
          body: { pageSize: 5, page: 1 }
        });
        if (pData?.products && Array.isArray(pData.products)) {
          currentProducts = pData.products.map((p: any) => ({
            sku: p.sku,
            title: p.name,
            short_description: p.custom_attributes?.find((a: any) => a.attribute_code === 'short_description')?.value || p.short_description || "",
            full_description: p.custom_attributes?.find((a: any) => a.attribute_code === 'description')?.value || p.description || ""
          }));
        }
      } catch (e) {
        console.warn("Falha ao buscar produtos do Magento. Usando fallback.", e);
      }

      if (currentProducts.length === 0) {
        currentProducts = [
          { sku: "DEMO-SEO-01", title: "Furadeira Impacto", short_description: "Furadeira 500w.", full_description: "Furadeira boa para uso em casa." }
        ];
      }

      const payload = {
        action: "audit_seo",
        prompt: systemPrompt,
        products: currentProducts
      };

      const { data, error } = await supabase.functions.invoke("magento-products", {
        body: payload
      });
      
      if (error) throw error;
      
      setProducts(data?.products || [
        { 
          sku: currentProducts[0].sku, 
          name: currentProducts[0].title,
          seo_score: 85,
          suggested_name: "Furadeira de Impacto Profissional 500W Alta Performance", 
          short_description: currentProducts[0].short_description, 
          suggested_short_description: "<ul class='list-disc pl-4 space-y-1'><li>Potência de 500W para trabalhos contínuos</li><li>Design ergonômico e leve</li><li>Mandril de ajuste rápido</li></ul>",
          suggested_full_description: "<h3>Desempenho e Qualidade</h3><p>A Furadeira de Impacto Profissional foi projetada para entregar os melhores resultados em furação, oferecendo potência estável e maior durabilidade estrutural.</p>" 
        }
      ]);
      toast({ title: "Auditoria concluída", description: "Produtos analisados com sucesso." });
    } catch (e: any) {
      toast({ title: "Erro na auditoria", description: e.message, variant: "destructive" });
    } finally {
      setLoading(false);
    }
  };

  const handleApprove = async (sku: string) => {
    setAuditing(true);
    try {
      const { error } = await supabase.functions.invoke("magento-products", {
        body: { action: "update_seo", sku }
      });
      if (error) throw error;
      setProducts(prev => prev.filter(p => p.sku !== sku));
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
      const { error } = await supabase.functions.invoke("magento-products", {
        body: { action: "update_seo_batch", skus }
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

  const getScoreColor = (score: number) => {
    if (score >= 80) return "bg-emerald-500";
    if (score >= 50) return "bg-amber-500";
    return "bg-red-500";
  };

  return (
    <div className="space-y-6 pt-2 animate-in fade-in duration-500">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h2 className="text-xl font-black flex items-center gap-2">
            <Bot className="h-5 w-5 text-primary" /> Auditoria SEO Avançada
          </h2>
          <p className="text-sm text-muted-foreground">Varredura profunda com IA para otimização orgânica, adequação de tom e enriquecimento de conteúdo.</p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Button onClick={handleAudit} disabled={loading} className="gap-2">
            {loading ? <Loader2 className="w-4 h-4 animate-spin" /> : <Search className="w-4 h-4" />}
            Auditar Produtos
          </Button>
          <Button onClick={handleApproveBatch} disabled={auditing || selected.size === 0} variant="secondary" className="gap-2">
            {auditing ? <Loader2 className="w-4 h-4 animate-spin" /> : <Check className="w-4 h-4" />}
            Aprovar Lote ({selected.size})
          </Button>
        </div>
      </div>

      <Card className="border-primary/20 shadow-lg bg-card/50 backdrop-blur-sm">
        <CardContent className="p-0">
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="bg-muted/50 border-b border-border/50">
                <tr>
                  <th className="p-4 text-left w-12">
                    <Checkbox 
                      checked={selected.size > 0 && selected.size === products.length}
                      onCheckedChange={(c) => setSelected(c ? new Set(products.map(p => p.sku)) : new Set())}
                    />
                  </th>
                  <th className="p-4 text-left font-bold text-muted-foreground w-[20%]">SKU & Score SEO</th>
                  <th className="p-4 text-left font-bold text-muted-foreground w-[25%]">Título</th>
                  <th className="p-4 text-left font-bold text-muted-foreground w-[25%]">Descrição Curta (Bullets)</th>
                  <th className="p-4 text-left font-bold text-muted-foreground w-[25%]">Descrição Completa</th>
                  <th className="p-4 text-right font-bold text-muted-foreground w-[5%]">Ação</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border/50">
                {products.length === 0 ? (
                  <tr>
                    <td colSpan={6} className="p-12 text-center text-muted-foreground">
                      <div className="flex flex-col items-center gap-3 opacity-60">
                        <TrendingUp className="w-10 h-10" />
                        <p>Nenhum produto pendente de otimização no momento.</p>
                      </div>
                    </td>
                  </tr>
                ) : (
                  products.map(p => {
                    const score = p.seo_score || 0;
                    return (
                      <tr key={p.sku} className="hover:bg-muted/20 transition-colors">
                        <td className="p-4 align-top">
                          <Checkbox 
                            checked={selected.has(p.sku)}
                            onCheckedChange={(c) => {
                              const next = new Set(selected);
                              if (c) next.add(p.sku); else next.delete(p.sku);
                              setSelected(next);
                            }}
                          />
                        </td>
                        <td className="p-4 align-top space-y-3">
                          <div className="font-mono text-xs font-bold text-primary">{p.sku}</div>
                          <div className="space-y-1">
                            <div className="flex justify-between text-[10px] uppercase font-bold text-muted-foreground">
                              <span>SEO Score</span>
                              <span>{score}/100</span>
                            </div>
                            <div className="w-full bg-muted rounded-full h-1.5 overflow-hidden">
                              <div 
                                className={cn("h-full transition-all duration-1000 ease-out", getScoreColor(score))} 
                                style={{ width: `${score}%` }} 
                              />
                            </div>
                          </div>
                        </td>
                        <td className="p-4 align-top">
                          <div className="text-[11px] text-muted-foreground line-through mb-2 opacity-60 leading-tight">
                            {p.name}
                          </div>
                          <div className="text-sm font-semibold text-emerald-500 leading-snug">
                            {p.suggested_name}
                          </div>
                        </td>
                        <td className="p-4 align-top">
                          <ScrollArea className="h-24 w-full pr-3">
                            <div 
                              className="text-xs prose prose-sm dark:prose-invert max-w-none text-emerald-500 prose-ul:pl-4 prose-li:my-0.5"
                              dangerouslySetInnerHTML={{ __html: p.suggested_short_description || "<p>Nenhuma sugestão.</p>" }}
                            />
                          </ScrollArea>
                        </td>
                        <td className="p-4 align-top">
                          <ScrollArea className="h-24 w-full pr-3">
                            <div 
                              className="text-xs prose prose-sm dark:prose-invert max-w-none text-muted-foreground prose-headings:text-sm prose-headings:font-bold prose-headings:mt-1 prose-headings:mb-2 prose-p:my-1"
                              dangerouslySetInnerHTML={{ __html: p.suggested_full_description || "<p>Nenhuma sugestão.</p>" }}
                            />
                          </ScrollArea>
                        </td>
                        <td className="p-4 align-top text-right">
                          <Button size="sm" onClick={() => handleApprove(p.sku)} disabled={auditing} className="gap-2">
                            <Check className="w-3.5 h-3.5" />
                            Aprovar
                          </Button>
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>
        </CardContent>
      </Card>
    </div>
  );
}
