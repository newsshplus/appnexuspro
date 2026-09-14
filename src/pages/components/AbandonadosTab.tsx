import { useState, useEffect } from "react";
import { PackageSearch, RefreshCw, Search, MessageCircle, Calendar, Filter, ChevronDown, ChevronUp, Clock, Brain } from "lucide-react";
import { Card } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { supabase } from "@/integrations/supabase/client";
import { toast } from "sonner";
import { cn } from "@/lib/utils";
import { format } from "date-fns";
import { ptBR } from "date-fns/locale";
import { AbandonedCartAuditPanel } from "@/components/bi/AbandonedCartAuditPanel";

interface AbandonedCart {
  quote_id: string;
  customer_email: string;
  customer_name: string;
  customer_phone: string;
  items_count: number;
  total_value: number;
  updated_at: string;
  items: Array<{ sku: string; name: string; qty: number; price: number }>;
}

export function AbandonadosTab({ supabase, toast }: { supabase: any; toast: any }) {
  const [carts, setCarts] = useState<any[]>([]);
  const [loading, setLoading] = useState(false);
  const [searchTerm, setSearchTerm] = useState("");
  const [dateRange, setDateRange] = useState("all");
  const [startDate, setStartDate] = useState("");
  const [endDate, setEndDate] = useState("");
  const [sortOrder, setSortOrder] = useState<"desc" | "asc">("desc");
  const [minValue, setMinValue] = useState("");
  const [activeTab, setActiveTab] = useState("abandoned");
  const [auditOpen, setAuditOpen] = useState(false);

  const fetchAbandoned = async () => {
    setLoading(true);
    try {
      const { data, error } = await supabase.functions.invoke("magento-pdv", {
        body: { action: "get_abandoned_carts", hours: 48 },
      });
      if (error || data?.error) throw new Error(data?.error || error?.message);
      setCarts(data.carts || []);
    } catch (e: any) {
      toast({ title: "Erro ao buscar abandonados", description: e.message, variant: "destructive" });
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => { fetchAbandoned(); }, []);

  const filteredCarts = carts.filter(cart => {
    const matchesSearch = !searchTerm || cart.customer_name?.toLowerCase().includes(searchTerm.toLowerCase()) || cart.customer_email?.toLowerCase().includes(searchTerm.toLowerCase()) || cart.customer_phone?.includes(searchTerm);
    const subtotal = cart.items?.reduce((acc: number, item: any) => acc + (Number(item.price) * (item.qty || 1)), 0) || 0;
    const matchesMin = minValue ? subtotal >= Number(minValue) : true;
    const matchesDate = true; // simplified
    return matchesSearch && matchesMin && matchesDate;
  }).sort((a, b) => {
    const dateA = new Date(a.updated_at).getTime();
    const dateB = new Date(b.updated_at).getTime();
    return sortOrder === "desc" ? dateB - dateA : dateA - dateB;
  });

  const waLink = (phone: string, msg: string) => `https://api.whatsapp.com/send?phone=${phone.replace(/\D/g, '')}&text=${encodeURIComponent(msg)}`;

  const openWhatsApp = (cart: any) => {
    if (!cart.customer_phone) { toast.error("Telefone não disponível"); return; }
    const firstName = cart.customer_name?.split(" ")[0] || "Cliente";
    const firstProduct = cart.items?.[0]?.name || "item";
    const cleanPhone = cart.customer_phone.replace(/\D/g, "");
    const message = encodeURIComponent(`Olá ${firstName}, tudo bem? Vi que você deixou o ${firstProduct} no seu carrinho (R$ ${Number(cart.total_value).toFixed(2)}). Posso te ajudar a finalizar?`);
    window.open(`https://api.whatsapp.com/send?phone=55${cleanPhone}&text=${message}`, "_blank");
  };

  const getTimeAgo = (dateStr: string) => {
    if (!dateStr) return "N/A";
    const date = new Date(dateStr);
    const now = new Date();
    const diffMs = now.getTime() - date.getTime();
    const diffMins = Math.floor(diffMs / 60000);
    const diffHours = Math.floor(diffMins / 60);
    if (diffMins < 1) return "agora mesmo";
    if (diffMins < 60) return `há ${diffMins} min`;
    return `há ${diffHours}h`;
  };

  return (
    <div className="p-3 sm:p-6 lg:p-8">
      <div className="flex items-center justify-between flex-wrap gap-3 mb-6">
        <div>
          <h1 className="text-2xl font-black flex items-center gap-2"><PackageSearch className="h-6 w-6 text-primary" /> Carrinhos Abandonados (Magento)</h1>
          <p className="text-sm text-muted-foreground">Recupere vendas perdidas — contato direto via WhatsApp.</p>
        </div>
        <div className="flex items-center gap-2">
          <Button onClick={() => setAuditOpen(true)} variant="outline" className="gap-2 border-primary/30 text-primary hover:bg-primary/5">
            <Brain size={16} /> Auditoria de Conversão IA
          </Button>
          <Button onClick={fetchAbandoned} disabled={loading} className="gap-2">
            <RefreshCw className={loading ? "animate-spin" : ""} size={16} /> Buscar
          </Button>
        </div>
      </div>

      <Card className="p-4 space-y-3">
        <div className="flex items-center justify-between flex-wrap gap-2">
          <div className="flex items-center gap-2">
            <span className="text-xs font-bold text-muted-foreground">Período</span>
            <select value={dateRange} onChange={(e) => setDateRange(e.target.value)} className="h-8 rounded-md border bg-background px-2 text-xs">
              <option value="all">Todos</option>
              <option value="24">Últimas 24h</option>
              <option value="48">Últimas 48h</option>
              <option value="168">Últimos 7 dias</option>
            </select>
          </div>
          <div className="flex items-center gap-2">
            <Input placeholder="Buscar..." value={searchTerm} onChange={(e) => setSearchTerm(e.target.value)} className="w-64 h-8 text-xs" />
            <select value={sortOrder} onChange={(e) => setSortOrder(e.target.value as "asc" | "desc")} className="h-8 rounded-md border bg-background px-2 text-xs">
              <option value="desc">Mais Recentes</option>
              <option value="asc">Mais Antigos</option>
            </select>
            <div className="relative w-32">
              <Input placeholder="Valor mín." type="number" className="pl-8 h-8 text-xs" value={minValue} onChange={(e) => setMinValue(e.target.value)} />
            </div>
          </div>
        </div>

        {loading ? (
          <div className="flex justify-center py-12"><div className="w-6 h-6 border-2 border-primary border-t-transparent rounded-full animate-spin" /></div>
        ) : carts.length === 0 ? (
          <div className="py-12 text-center text-muted-foreground">Nenhum carrinho abandonado encontrado. Clique em Buscar.</div>
        ) : (
          <div className="space-y-2">
            {carts.map((c) => (
              <div key={c.quote_id} className="border rounded-xl p-3 flex items-center justify-between gap-3">
                <div className="min-w-0">
                  <p className="text-sm font-bold truncate">{c.customer_name || c.customer_email}</p>
                  <p className="text-xs text-muted-foreground">{c.items_count} itens · R$ {Number(c.total_value).toFixed(2)} · {new Date(c.updated_at).toLocaleString('pt-BR')}</p>
                  <p className="text-[11px] text-muted-foreground truncate">{c.items?.map((i: any) => `${i.qty}x ${i.name}`).join(', ')}</p>
                </div>
                <Button size="sm" variant="outline" className="shrink-0 h-8 text-xs gap-1" onClick={() => openWhatsApp(c)}><MessageCircle size={12} /> Recuperar</Button>
              </div>
            ))}
          </div>
        )}
      </Card>

      <AbandonedCartAuditPanel carts={filteredCarts} open={auditOpen} onOpenChange={setAuditOpen} />
    </div>
  );
}
