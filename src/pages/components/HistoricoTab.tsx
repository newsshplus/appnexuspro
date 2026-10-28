import { useState, useEffect } from "react";
import { Search, History, TrendingUp, User, Package, DollarSign, Clock, MessageCircle, TrendingDown, RefreshCw } from "lucide-react";
import { Card } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { supabase } from "@/integrations/supabase/client";
import { toast } from "sonner";

interface HistoricoTabProps {
  supabase: any;
  toast: any;
}

export function HistoricoTab({ supabase, toast }: HistoricoTabProps) {
  const [historyEmail, setHistoryEmail] = useState("");
  const [historyData, setHistoryData] = useState<any>(null);
  const [relatedProducts, setRelatedProducts] = useState<any[]>([]);
  const [loadingHistory, setLoadingHistory] = useState(false);
  const [loadingRelated, setLoadingRelated] = useState(false);
  const [activeTab, setActiveTab] = useState("historico");
  const [relatedSku, setRelatedSku] = useState("");

  const fetchHistory = async () => {
    if (!historyEmail.trim()) { toast({ title: "Informe o e-mail do cliente", variant: "destructive" }); return; }
    setLoadingHistory(true);
    try {
      const { data, error } = await supabase.functions.invoke("magento-pdv", {
        body: { action: "customer_history", customer_email: historyEmail.trim() },
      });
      if (error || data?.error) throw new Error(data?.error || error?.message);
      setHistoryData(data);
      setRelatedProducts([]);
    } catch (e: any) {
      toast({ title: "Erro ao buscar histórico", description: e.message, variant: "destructive" });
    } finally {
      setLoadingHistory(false);
    }
  };

  const fetchRelated = async (sku: string) => {
    setLoadingRelated(true);
    try {
      const { data, error } = await supabase.functions.invoke("magento-pdv", {
        body: { action: "related_products", sku },
      });
      if (error || data?.error) throw new Error(data?.error || error?.message);
      setRelatedProducts(data.products || []);
    } catch (e: any) {
      console.error("Erro ao buscar relacionados:", e);
    } finally {
      setLoadingRelated(false);
    }
  };

  return (
    <div className="p-3 sm:p-6 lg:p-8">
      <div className="flex items-center justify-between flex-wrap gap-3 mb-6">
        <div>
          <h1 className="text-2xl font-black flex items-center gap-2"><History className="h-6 w-6 text-primary" /> Histórico do Cliente & Upsell</h1>
          <p className="text-sm text-muted-foreground">Busque por e-mail para ver pedidos, top produtos e relacionados do Magento.</p>
        </div>
      </div>

      <Tabs value={activeTab} onValueChange={setActiveTab}>
        <TabsList>
          <TabsTrigger value="historico"><History className="w-4 h-4 mr-1.5" /> Histórico</TabsTrigger>
          <TabsTrigger value="upsell"><TrendingUp className="w-4 h-4 mr-1.5" /> Upsell / Relacionados</TabsTrigger>
        </TabsList>

        <TabsContent value="historico" className="mt-4">
          <Card className="p-4 space-y-3">
            <div className="flex gap-2">
              <Input placeholder="E-mail do cliente" value={historyEmail} onChange={(e) => setHistoryEmail(e.target.value)} className="flex-1 h-8 text-sm" />
              <Button size="sm" onClick={fetchHistory} disabled={loadingHistory} className="h-8">{loadingHistory ? 'Buscando...' : 'Buscar'}</Button>
            </div>
            {!historyData ? (
              <p className="text-sm text-muted-foreground py-6 text-center">Informe o e-mail do cliente para ver histórico e upsell.</p>
            ) : !historyData.customer ? (
              <p className="text-sm text-muted-foreground py-6 text-center">Cliente não encontrado no Magento.</p>
            ) : (
              <div className="space-y-4">
                <div>
                  <p className="text-sm font-bold">{historyData.customer.firstname} {historyData.customer.lastname} · {historyData.customer.email}</p>
                  <p className="text-xs text-muted-foreground">{historyData.orders?.length || 0} pedidos no histórico</p>
                </div>
                {historyData.top_products?.length > 0 && (
                  <div>
                    <p className="text-xs font-black uppercase tracking-widest text-muted-foreground mb-1">Mais comprados</p>
                    <div className="flex gap-2 overflow-x-auto pb-1">
                      {historyData.top_products.map((p: any) => (
                        <Badge key={p.sku} variant="secondary" className="shrink-0 text-xs">{p.sku} · {p.count}x</Badge>
                      ))}
                    </div>
                  </div>
                )}
                <div className="max-h-[260px] overflow-auto border rounded-lg divide-y">
                  {historyData.orders?.map((o: any) => (
                    <div key={o.id} className="p-2 flex items-center justify-between text-xs">
                      <span>#{o.id} · {o.status} · {new Date(o.created_at).toLocaleDateString('pt-BR')}</span>
                      <span className="font-bold">R$ {Number(o.total).toFixed(2)}</span>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </Card>
        </TabsContent>

        <TabsContent value="upsell" className="mt-4">
          <Card className="p-4 space-y-3">
            <p className="text-xs font-black uppercase tracking-widest text-muted-foreground mb-1"><TrendingUp size={12} className="inline mr-1" /> Produtos Relacionados / Upsell / Cross-sell</p>
            <div className="flex gap-2">
              <Input placeholder="SKU do produto" value={relatedSku} onChange={(e) => setRelatedSku(e.target.value)} onKeyDown={(e) => e.key === "Enter" && relatedSku.trim() && fetchRelated(relatedSku.trim())} className="flex-1 h-8 text-sm" />
              <Button size="sm" disabled={loadingRelated || !relatedSku.trim()} onClick={() => fetchRelated(relatedSku.trim())} className="h-8">{loadingRelated ? 'Buscando...' : 'Buscar Relacionados'}</Button>
            </div>
            {relatedProducts.length > 0 && (
              <div className="flex gap-2 overflow-x-auto pb-1">
                {relatedProducts.map((r: any) => (
                  <div key={r.sku} className="min-w-[140px] border rounded-lg p-2">
                    <p className="text-xs font-bold line-clamp-1">{r.name}</p>
                    <p className="text-[11px] text-muted-foreground">R$ {Number(r.price).toFixed(2)}</p>
                    <Badge variant="outline" className="mt-1 text-[9px]">{r.link_type}</Badge>
                  </div>
                ))}
              </div>
            )}
            {relatedProducts.length === 0 && !loadingRelated && <p className="text-sm text-muted-foreground py-4 text-center">Informe um SKU para ver produtos relacionados.</p>}
          </Card>
        </TabsContent>
      </Tabs>
    </div>
  );
}