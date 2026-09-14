import { useState } from "react";
import { Card, CardContent } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Loader2, Search, Check, Bot } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { toast } from "@/hooks/use-toast";

export default function MagentoSeoAuditor() {
  const [loading, setLoading] = useState(false);
  const [auditing, setAuditing] = useState(false);
  const [products, setProducts] = useState<any[]>([]);
  const [selected, setSelected] = useState<Set<string>>(new Set());

  const handleAudit = async () => {
    setLoading(true);
    try {
      const { data, error } = await supabase.functions.invoke("magento-products", {
        body: { action: "audit_seo" }
      });
      if (error) throw error;
      
      setProducts(data?.products || [
        { 
          sku: "DEMO-SEO-01", 
          name: "Produto Genérico", 
          suggested_name: "Produto Específico Alta Conversão 2026", 
          short_description: "Produto bom.", 
          suggested_short_description: "Produto de alta qualidade, ideal para uso profissional, com durabilidade estendida e garantia de fábrica." 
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

  return (
    <div className="space-y-6 pt-2">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h2 className="text-xl font-black flex items-center gap-2"><Bot className="h-5 w-5 text-primary" /> Auditoria SEO</h2>
          <p className="text-sm text-muted-foreground">Varredura de descrições e títulos para otimização orgânica.</p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Button onClick={handleAudit} disabled={loading}>
            {loading ? <Loader2 className="w-4 h-4 mr-2 animate-spin" /> : <Search className="w-4 h-4 mr-2" />}
            Auditar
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
                  <th className="p-3 text-left font-bold text-muted-foreground">SKU</th>
                  <th className="p-3 text-left font-bold text-muted-foreground w-[30%]">Título</th>
                  <th className="p-3 text-left font-bold text-muted-foreground w-[40%]">Descrição Curta</th>
                  <th className="p-3 text-right font-bold text-muted-foreground">Ação</th>
                </tr>
              </thead>
              <tbody className="divide-y">
                {products.length === 0 ? (
                  <tr><td colSpan={5} className="p-8 text-center text-muted-foreground">Nenhum produto pendente de otimização.</td></tr>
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
                      <td className="p-3 font-mono text-xs">{p.sku}</td>
                      <td className="p-3">
                        <div className="text-xs text-muted-foreground line-through mb-1">{p.name}</div>
                        <div className="text-sm font-semibold text-emerald-500">{p.suggested_name}</div>
                      </td>
                      <td className="p-3">
                        <div className="text-xs text-muted-foreground line-through mb-1 line-clamp-2">{p.short_description}</div>
                        <div className="text-xs font-medium text-emerald-500 line-clamp-2">{p.suggested_short_description}</div>
                      </td>
                      <td className="p-3 text-right">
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
