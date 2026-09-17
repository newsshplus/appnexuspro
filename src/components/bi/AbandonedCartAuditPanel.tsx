import React, { useState, useMemo } from "react";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription, DialogFooter } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Brain, Loader2, Sparkles, BarChart3, ShoppingCart, Truck, Tag } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { toast } from "sonner";
import ReactMarkdown from "react-markdown";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { ScrollArea } from "@/components/ui/scroll-area";

const SUPABASE_URL = import.meta.env.VITE_SUPABASE_URL;
const SUPABASE_PUBLISHABLE_KEY = import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY;

export function AbandonedCartAuditPanel({ carts, open, onOpenChange }: { carts: any[]; open: boolean; onOpenChange: (open: boolean) => void }) {
  const [loading, setLoading] = useState(false);
  const [analysis, setAnalysis] = useState("");

  const stats = useMemo(() => {
    const productCount: Record<string, { name: string; qty: number; value: number }> = {};
    let totalAbandoned = 0;
    let totalShippingEst = 0;
    let cartsWithShipping = 0;

    carts.forEach(c => {
      totalAbandoned += Number(c.total_value || 0);
      let subtotal = 0;
      c.items?.forEach((i: any) => {
        const p = Number(i.price || 0);
        const q = Number(i.qty || 1);
        subtotal += p * q;
        if (!productCount[i.sku]) {
          productCount[i.sku] = { name: i.name, qty: 0, value: 0 };
        }
        productCount[i.sku].qty += q;
        productCount[i.sku].value += p * q;
      });
      const shipping = Math.max(0, Number(c.total_value || 0) - subtotal);
      if (shipping > 0) {
        totalShippingEst += shipping;
        cartsWithShipping++;
      }
    });

    const topProducts = Object.values(productCount).sort((a, b) => b.qty - a.qty).slice(0, 10);
    const avgShipping = cartsWithShipping > 0 ? totalShippingEst / cartsWithShipping : 0;
    
    return { topProducts, totalAbandoned, avgShipping, cartsCount: carts.length };
  }, [carts]);

  const handleRunAudit = async () => {
    if (carts.length === 0) {
      toast.error("Nenhum carrinho para auditar.");
      return;
    }

    setLoading(true);
    setAnalysis("");

    try {
      const currentPeriod = {
        periodo: "Análise de Abandono",
        num_carrinhos_abandonados: stats.cartsCount,
        valor_total_abandonado: stats.totalAbandoned,
        frete_medio: stats.avgShipping,
        top_produtos_abandonados: stats.topProducts
      };

      const session = (await supabase.auth.getSession()).data.session;
      const resp = await fetch(`${SUPABASE_URL}/functions/v1/analyze-sales`, {
        method: "POST",
        headers: { 
          "Content-Type": "application/json", 
          Authorization: `Bearer ${SUPABASE_PUBLISHABLE_KEY}`,
          ...(session?.access_token && { "X-Client-Info": "supabase-js", "Authorization": `Bearer ${session.access_token}` })
        },
        body: JSON.stringify({ 
          currentPeriod, 
          previousPeriod: null, 
          periodLabel: "Auditoria de Conversão e Atrito", 
          nicho: "Analista de BI e Conversão para E-commerce Magento 2. Instruções OBRIGATÓRIAS: 1) Analise se o 'frete médio' informado é alto frente ao valor dos produtos e se gerou atrito. 2) Crie uma estratégia recomendada. 3) Escreva um e-mail pronto (COPY) super conversivo para os clientes que abandonaram, focando nos top produtos, e oferecendo uma condição especial para fechamento (ex: cupom ou frete grátis parametrizado). SEJA DIRETO E OBJETIVO."
        }),
      });

      if (!resp.ok) {
        throw new Error(`Erro na API de IA: ${resp.status}`);
      }

      const reader = resp.body?.getReader();
      if (!reader) throw new Error("Stream indisponível");
      const decoder = new TextDecoder();
      let textBuffer = "";
      let fullText = "";

      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        textBuffer += decoder.decode(value, { stream: true });
        let newlineIndex: number;
        while ((newlineIndex = textBuffer.indexOf("\n")) !== -1) {
          let line = textBuffer.slice(0, newlineIndex);
          textBuffer = textBuffer.slice(newlineIndex + 1);
          if (line.endsWith("\r")) line = line.slice(0, -1);
          if (line.startsWith(":") || line.trim() === "") continue;
          if (!line.startsWith("data: ")) continue;
          const jsonStr = line.slice(6).trim();
          if (jsonStr === "[DONE]") break;
          try {
            const parsed = JSON.parse(jsonStr);
            const content = parsed.choices?.[0]?.delta?.content;
            if (content) { 
              fullText += content; 
              setAnalysis(fullText); 
            }
          } catch { /* erro no chunk ignorado */ }
        }
      }

    } catch (e: any) {
      toast.error("Falha ao gerar auditoria: " + e.message);
    } finally {
      setLoading(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-4xl max-h-[90vh] flex flex-col bg-background border-border">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2 text-xl font-black text-primary">
            <Brain className="w-6 h-6" /> Auditoria de BI & Conversão
          </DialogTitle>
          <DialogDescription>
            Análise comportamental dos carrinhos abandonados com base nos dados atuais.
          </DialogDescription>
        </DialogHeader>

        <div className="grid grid-cols-1 md:grid-cols-3 gap-4 py-4 min-h-0 flex-1">
          {/* Dados Agrupados */}
          <Card className="flex flex-col border-border/50 h-full overflow-hidden">
            <CardHeader className="py-3 px-4 bg-secondary/30">
              <CardTitle className="text-sm flex items-center gap-2">
                <BarChart3 className="w-4 h-4 text-primary" /> Sumário de Abandono
              </CardTitle>
            </CardHeader>
            <CardContent className="p-4 flex-1 overflow-y-auto space-y-4">
              <div className="space-y-3">
                <div className="flex justify-between items-center text-sm">
                  <span className="text-muted-foreground flex items-center gap-1.5"><ShoppingCart className="w-3.5 h-3.5" /> Carrinhos:</span>
                  <span className="font-bold">{stats.cartsCount}</span>
                </div>
                <div className="flex justify-between items-center text-sm">
                  <span className="text-muted-foreground flex items-center gap-1.5"><Tag className="w-3.5 h-3.5" /> Valor Preso:</span>
                  <span className="font-bold text-destructive">
                    R$ {stats.totalAbandoned.toLocaleString('pt-BR', { minimumFractionDigits: 2 })}
                  </span>
                </div>
                <div className="flex justify-between items-center text-sm">
                  <span className="text-muted-foreground flex items-center gap-1.5"><Truck className="w-3.5 h-3.5" /> Frete Médio:</span>
                  <span className="font-bold text-amber-500">
                    R$ {stats.avgShipping.toLocaleString('pt-BR', { minimumFractionDigits: 2 })}
                  </span>
                </div>
              </div>

              <div>
                <h4 className="text-xs font-bold uppercase tracking-widest text-muted-foreground mb-3 mt-2 border-t pt-4">Top Produtos Abandonados</h4>
                <div className="space-y-2">
                  {stats.topProducts.map((p, i) => (
                    <div key={i} className="text-xs flex justify-between items-start gap-2 bg-secondary/20 p-2 rounded border border-border/30">
                      <span className="line-clamp-2 leading-tight" title={p.name}>{p.name}</span>
                      <Badge variant="secondary" className="shrink-0 text-[10px]">{p.qty} un</Badge>
                    </div>
                  ))}
                  {stats.topProducts.length === 0 && <span className="text-xs text-muted-foreground">Sem dados de produtos.</span>}
                </div>
              </div>
            </CardContent>
          </Card>

          {/* Resultado IA */}
          <div className="md:col-span-2 flex flex-col h-full rounded-xl border border-border/50 bg-secondary/10 overflow-hidden">
            {analysis ? (
              <ScrollArea className="flex-1 p-5">
                <div className="prose prose-sm dark:prose-invert max-w-none">
                  <ReactMarkdown>{analysis}</ReactMarkdown>
                </div>
              </ScrollArea>
            ) : loading ? (
              <div className="flex-1 flex flex-col items-center justify-center text-muted-foreground p-8 text-center space-y-4">
                <div className="relative">
                  <div className="absolute inset-0 bg-primary/20 blur-xl rounded-full animate-pulse" />
                  <Brain className="w-12 h-12 text-primary animate-bounce relative z-10" />
                </div>
                <div>
                  <p className="font-bold text-foreground">O Analista de BI está processando os dados...</p>
                  <p className="text-xs">Aguarde, gerando diagnóstico e copy focada em conversão.</p>
                </div>
              </div>
            ) : (
              <div className="flex-1 flex flex-col items-center justify-center text-muted-foreground p-8 text-center">
                <Sparkles className="w-10 h-10 mb-4 opacity-20" />
                <p className="text-sm">Clique no botão abaixo para cruzar os valores com o modelo de IA e gerar uma estratégia de recuperação de carrinho automatizada.</p>
              </div>
            )}
          </div>
        </div>

        <DialogFooter className="mt-4 border-t border-border pt-4">
          <Button variant="outline" onClick={() => onOpenChange(false)} disabled={loading}>
            Fechar
          </Button>
          <Button onClick={handleRunAudit} disabled={loading || stats.cartsCount === 0} className="gap-2 shadow-lg hover:shadow-primary/20 transition-all">
            {loading ? <Loader2 className="w-4 h-4 animate-spin" /> : <Sparkles className="w-4 h-4" />}
            {analysis ? "Regerar Auditoria" : "Gerar Auditoria de Conversão"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
