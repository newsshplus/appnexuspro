import { useState, useEffect } from "react";

import { AnimatedPage, AnimatedCard } from "@/components/AnimatedComponents";
import { motion, AnimatePresence } from "framer-motion";
import { DashboardHeader } from "@/components/DashboardHeader";

import { 
  ShoppingCart, 
  RefreshCw, 
  Search, 
  User, 
  Mail, 
  Phone, 
  DollarSign, 
  Package, 
  CheckCircle2,
  MessageSquare,
  ChevronRight,
  TrendingUp,
  UserCheck,
  UserPlus,
  Copy,
  Calendar,
  Filter,
  MessageCircle,
  Clock,
  AlertCircle,
  ChevronDown,
  ChevronUp,
  Tag,
  Truck,
  Brain,
  Store,
  Send
} from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { useAbandonedCartsPeriod } from "@/hooks/useAbandonedCartsPeriod";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import { cn } from "@/lib/utils";

import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  DialogFooter,
} from "@/components/ui/dialog";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { Switch } from "@/components/ui/switch";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { format } from "date-fns";
import { ptBR } from "date-fns/locale";
import { AbandonedCartAuditPanel } from "@/components/bi/AbandonedCartAuditPanel";

const AbandonedCartsPage = () => {
  const [carts, setCarts] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [syncing, setSyncing] = useState(false);
  const [searchTerm, setSearchTerm] = useState("");
  const [dateRange, setDateRange] = useState("all");
  const [startDate, setStartDate] = useState("");
  const [endDate, setEndDate] = useState("");
  const [sortOrder, setSortOrder] = useState<"desc" | "asc">("desc");
  const [minValue, setMinValue] = useState("");
  const [selectedCart, setSelectedCart] = useState<any>(null);
  const [isFollowUpModalOpen, setIsFollowUpModalOpen] = useState(false);
  const [activeTab, setActiveTab] = useState("registered");
  const [subTab, setSubTab] = useState("all_data"); // "all_data", "only_email", "only_phone", "ghost"
  const [expandedCarts, setExpandedCarts] = useState<Record<string, boolean>>({});
  const [isSyncModalOpen, setIsSyncModalOpen] = useState(false);
  const [syncConfig, setSyncConfig] = useState<any>(null);
  const [isDiagnosticVisible, setIsDiagnosticVisible] = useState(false);

  const [auditOpen, setAuditOpen] = useState(false);
  const [inboxes, setInboxes] = useState<any[]>([]);
  const [selectedInboxId, setSelectedInboxId] = useState<string>("");
  const [waModalOpen, setWaModalOpen] = useState(false);
  const [cartForWa, setCartForWa] = useState<any>(null);
  const [waMessage, setWaMessage] = useState("");
  const [sendingWa, setSendingWa] = useState(false);
  const [convertingPDV, setConvertingPDV] = useState<string | null>(null);

  // Follow-up form state
  const [followUp, setFollowUp] = useState({
    contacted: false,
    summary: "",
    salesperson: "",
    status: "Em negociação",
    reason: "",
  });

  useEffect(() => {
    loadCarts();
  }, [activeTab]);

  useEffect(() => {
    const loadInboxes = async () => {
      const { data } = await supabase.from("whatsapp_inboxes").select("id, name, instance_name").eq("status", "connected");
      if (data) {
        setInboxes(data);
        if (data.length > 0) setSelectedInboxId(data[0].id);
      }
    };
    loadInboxes();
  }, []);


  // Fonte única: useAbandonedCartsPeriod (source 'crm' + follow_ups).
  const {
    raw: hookCarts,
    loading: cartsLoading,
    refetch: refetchCarts,
  } = useAbandonedCartsPeriod({ source: "crm", includeFollowUps: true });

  useEffect(() => {
    setCarts(hookCarts || []);
    setLoading(cartsLoading);
  }, [hookCarts, cartsLoading]);

  const loadCarts = async () => {
    await refetchCarts();
  };


  const handleSync = async () => {
    setSyncing(true);
    const toastId = toast.loading("Sincronizando dados avançados do Magento...");
    try {
      const start = startDate || (dateRange !== 'all' ? format(new Date(Date.now() - 30 * 24 * 60 * 60 * 1000), "yyyy-MM-dd") : null);
      const end = endDate || format(new Date(), "yyyy-MM-dd");

      console.log("Iniciando sincronização via Edge Function 'magento-sync'...", { start, end });
      const { data, error } = await supabase.functions.invoke("magento-sync", {
        body: { startDate: start, endDate: end, syncOrders: true, syncQuotes: true }
      });
      if (error) throw error;
      
      console.log("Resposta da sincronização:", data);
      if (data.skipped) {
        setSyncConfig(data.config_present || null);
        setIsSyncModalOpen(true);
        toast.warning(data.message || "Sincronização ignorada", { id: toastId });
      } else {
        toast.success(`Sincronização concluída: ${data.ordersCount || 0} pedidos e ${data.quotesCount || 0} carrinhos.`, { id: toastId });
      }

      await loadCarts();
    } catch (err: any) {
      toast.error("Erro na sincronização: " + err.message, { id: toastId });
    } finally {
      setSyncing(false);
    }
  };


  const handleOpenFollowUp = (cart: any) => {
    setSelectedCart(cart);
    const lastFollowUp = cart.follow_ups?.[0];
    if (lastFollowUp) {
      setFollowUp({
        contacted: lastFollowUp.contacted,
        summary: lastFollowUp.summary || "",
        salesperson: lastFollowUp.salesperson || "",
        status: lastFollowUp.status || "Em negociação",
        reason: lastFollowUp.reason || "",
      });
    } else {
      setFollowUp({
        contacted: false,
        summary: "",
        salesperson: "",
        status: "Em negociação",
        reason: "",
      });
    }
    setIsFollowUpModalOpen(true);
  };

  const handleSaveFollowUp = async () => {
    try {
      const { data: { user } } = await supabase.auth.getUser();
      if (!user) throw new Error("Usuário não autenticado");

      const { error } = await supabase
        .from("follow_ups")
        .upsert({
          cart_id: selectedCart.id,
          contacted: followUp.contacted,
          summary: followUp.summary,
          salesperson: user.email, // Use the logged in user's email as the salesperson
          status: followUp.status,
          reason: followUp.status === "Não fechada" ? followUp.reason : null,
          updated_at: new Date().toISOString()
        });

      if (error) throw error;
      
      toast.success("Follow-up registrado com sucesso.");
      setIsFollowUpModalOpen(false);
      loadCarts();
    } catch (err: any) {
      toast.error("Erro ao salvar follow-up: " + err.message);
    }
  };

  const filteredCarts = carts.filter(cart => {
    const hasEmail = !!(cart.customer_email && cart.customer_email !== "" && cart.customer_email !== "Não informado");
    const hasPhone = !!(cart.phone && cart.phone !== "" && cart.phone !== "Não informado");
    const hasName = !!(cart.customer_name && cart.customer_name !== "Visitante Anônimo");
    
    const subtotal = cart.items?.reduce((acc: number, item: any) => acc + (Number(item.price) * (item.qty || 1)), 0) || 0;
    const hasValue = subtotal > 0;

    const isAllData = hasName && hasEmail && hasPhone && hasValue;
    const isOnlyEmail = hasEmail && !hasPhone && hasValue;
    const isOnlyPhone = hasPhone && !hasEmail && hasValue;
    const isGhost = (!hasEmail && !hasPhone) || !hasValue;

    const matchesSearch = 
      cart.customer_name?.toLowerCase().includes(searchTerm.toLowerCase()) ||
      cart.customer_email?.toLowerCase().includes(searchTerm.toLowerCase()) ||
      cart.phone?.includes(searchTerm);
    
    let matchesTab = false;
    const now = new Date();
    const cartDate = new Date(cart.updated_at);

    if (activeTab === "registered") {
      matchesTab = cart.magento_customer_id !== null && cart.source_type === 'quote';
    } else if (activeTab === "guest") {
      matchesTab = cart.magento_customer_id === null && cart.source_type === 'quote';
    } else if (activeTab === "orders") {
      const isPending = cart.order_status === 'pending' || cart.order_status === 'pending_payment';
      const isCanceled = cart.order_status === 'canceled';
      const diffMs = now.getTime() - cartDate.getTime();
      const diffHours = diffMs / (1000 * 60 * 60);
      const diffDays = diffHours / 24;

      const dateOk = isPending 
        ? (diffHours >= 48 && diffDays <= 30)
        : (isCanceled && diffDays <= 30);

      matchesTab = cart.source_type === 'order' && dateOk;
    }

    let matchesSubTab = false;
    if (subTab === "all_data") matchesSubTab = isAllData;
    else if (subTab === "only_email") matchesSubTab = isOnlyEmail;
    else if (subTab === "only_phone") matchesSubTab = isOnlyPhone;
    else if (subTab === "ghost") matchesSubTab = isGhost;

    const matchesMin = minValue ? Number(cart.total_value) >= Number(minValue) : true;
    let matchesDate = true;

    if (dateRange === "today") {
      matchesDate = cartDate.toDateString() === now.toDateString();
    } else if (dateRange === "week") {
      const weekAgo = new Date();
      weekAgo.setDate(now.getDate() - 7);
      matchesDate = cartDate >= weekAgo;
    } else if (dateRange === "month") {
      const monthAgo = new Date();
      monthAgo.setMonth(now.getMonth() - 1);
      matchesDate = cartDate >= monthAgo;
    } else if (dateRange === "custom" && startDate && endDate) {
      const start = new Date(startDate);
      const end = new Date(endDate);
      end.setHours(23, 59, 59, 999);
      matchesDate = cartDate >= start && cartDate <= end;
    }

    return matchesSearch && matchesTab && matchesMin && matchesDate && matchesSubTab;


  }).sort((a, b) => {
    const dateA = new Date(a.updated_at).getTime();
    const dateB = new Date(b.updated_at).getTime();
    return sortOrder === "desc" ? dateB - dateA : dateA - dateB;
  });


  const getCount = (tab: string, currentSubTab?: string) => {
    return carts.filter(c => {
      const hasEmail = !!(c.customer_email && c.customer_email !== "" && c.customer_email !== "Não informado");
      const hasPhone = !!(c.phone && c.phone !== "" && c.phone !== "Não informado");
      const hasName = !!(c.customer_name && c.customer_name !== "Visitante Anônimo");
      const subtotal = c.items?.reduce((acc: number, item: any) => acc + (Number(item.price) * (item.qty || 1)), 0) || 0;
      const hasValue = subtotal > 0;

      const isAllData = hasName && hasEmail && hasPhone && hasValue;
      const isOnlyEmail = hasEmail && !hasPhone && hasValue;
      const isOnlyPhone = hasPhone && !hasEmail && hasValue;
      const isGhost = (!hasEmail && !hasPhone) || !hasValue;

      if (currentSubTab) {
        if (currentSubTab === "all_data" && !isAllData) return false;
        if (currentSubTab === "only_email" && !isOnlyEmail) return false;
        if (currentSubTab === "only_phone" && !isOnlyPhone) return false;
        if (currentSubTab === "ghost" && !isGhost) return false;
      }

      const now = new Date();
      const cartDate = new Date(c.updated_at);

      if (tab === "registered") return c.magento_customer_id !== null && c.source_type === 'quote';
      if (tab === "guest") return c.magento_customer_id === null && c.source_type === 'quote';
      if (tab === "orders") {
        const isPending = c.order_status === 'pending' || c.order_status === 'pending_payment';
        const isCanceled = c.order_status === 'canceled';
        const diffMs = now.getTime() - cartDate.getTime();
        const diffHours = diffMs / (1000 * 60 * 60);
        const diffDays = diffHours / 24;

        const dateOk = isPending 
          ? (diffHours >= 48 && diffDays <= 30)
          : (isCanceled && diffDays <= 30);

        return c.source_type === 'order' && dateOk;
      }
      return false;
    }).length;
  };




  const toggleExpand = (id: string) => {
    setExpandedCarts(prev => ({ ...prev, [id]: !prev[id] }));
  };

  const copyRecoveryLink = (cartId: string) => {
    const baseUrl = "https://www.hfmultiferramentas.com.br";
    const link = `${baseUrl}/checkout/cart/resume/id/${cartId}`;
    navigator.clipboard.writeText(link);
    toast.success("Link de recuperação copiado!");
  };

  const openWaModal = (cart: any) => {
    if (!cart.phone) {
      toast.error("Cliente não possui telefone cadastrado");
      return;
    }
    setCartForWa(cart);
    const firstName = cart.customer_name?.split(" ")[0] || "Cliente";
    const firstProduct = cart.items?.[0]?.name || "item";
    setWaMessage(`Olá ${firstName}, tudo bem? Sou da HF Multiferramentas. Vi que você deixou o ${firstProduct} no seu carrinho e gostaria de saber se ficou com alguma dúvida ou se posso te ajudar a finalizar a compra?`);
    setWaModalOpen(true);
  };

  const handleSendWaMessage = async () => {
    if (!selectedInboxId) {
      toast.error("Selecione uma caixa de mensagens interna.");
      return;
    }
    setSendingWa(true);
    try {
      const phone = cartForWa.phone.replace(/\D/g, "");
      const { data, error } = await supabase.functions.invoke("whatsapp-send", {
        body: {
          inbox_id: selectedInboxId,
          contact_phone: phone,
          content: waMessage,
        },
      });
      if (error) throw error;
      toast.success("Mensagem disparada via CRM com sucesso!");
      setWaModalOpen(false);
    } catch(e: any) {
      toast.error("Erro ao enviar: " + e.message);
    } finally {
      setSendingWa(false);
    }
  };

  const handleConvertToPDV = async (cart: any) => {
    setConvertingPDV(cart.id);
    try {
      const { data: { user } } = await supabase.auth.getUser();
      const { data, error } = await supabase.functions.invoke("magento-pdv", {
        body: {
          action: "create_checkout_link",
          items: cart.items?.map((i: any) => ({ sku: i.sku, quantity: i.qty || 1, name: i.name })) || [],
          customer: { name: cart.customer_name || "Visitante", email: cart.customer_email || "sem@email.com", phone: cart.phone || "00000000000" },
          seller_id: user?.id,
        },
      });
      if (error || data?.error) throw new Error(data?.error || error?.message);
      
      if (data?.checkout_url) {
        navigator.clipboard.writeText(data.checkout_url);
        toast.success("Pedido PDV criado! Link copiado para a área de transferência.");
      } else {
        toast.success("Convertido para PDV com sucesso!");
      }
    } catch(e: any) {
      toast.error("Erro ao converter para PDV: " + e.message);
    } finally {
      setConvertingPDV(null);
    }
  };

  const formatPhone = (phone: string) => {
    if (!phone || phone === "Não informado") return "Não informado";
    const clean = phone.replace(/\D/g, "");
    if (clean.length === 11) return `+55 (${clean.slice(0,2)}) ${clean.slice(2,7)}-${clean.slice(7)}`;
    if (clean.length === 10) return `+55 (${clean.slice(0,2)}) ${clean.slice(2,6)}-${clean.slice(6)}`;
    return phone;
  };

  const getTimeAgo = (dateStr: string) => {
    if (!dateStr) return "N/A";
    const date = new Date(dateStr);
    const now = new Date();
    
    const isToday = date.toDateString() === now.toDateString();

    if (!isToday) {
      return format(date, "dd 'de' MMM. 'de' yyyy 'às' HH:mm", { locale: ptBR });
    }

    const diffMs = now.getTime() - date.getTime();
    if (diffMs < 0) return format(date, "HH:mm", { locale: ptBR });

    const diffMins = Math.floor(diffMs / 60000);
    const diffHours = Math.floor(diffMins / 60);

    if (diffMins < 1) return "agora mesmo";
    if (diffMins < 60) return `há ${diffMins} min atrás`;
    return `há ${diffHours}h atrás`;
  };



  const stats = {
    total: carts.length,
    withContact: carts.filter(c => c.customer_email || c.phone).length,
    noContact: carts.filter(c => !c.customer_email && !c.phone).length,
    registered: carts.filter(c => c.magento_customer_id !== null && c.source_type === 'quote').length,
    guests: carts.filter(c => c.magento_customer_id === null && c.source_type === 'quote').length,
    contacted: carts.filter(c => c.follow_ups?.some((f: any) => f.contacted)).length,
    converted: carts.filter(c => c.follow_ups?.some((f: any) => f.status === "Venda fechada")).length,
  };

  const getPercent = (value: number, total: number) => {
    return total > 0 ? ((value / total) * 100).toFixed(1) : "0";
  };

  const conversionRate = stats.total > 0 ? ((stats.converted / stats.total) * 100).toFixed(1) : "0";


  return (
    <div className="p-3 sm:p-6 lg:p-8">
      <AnimatedPage>
          <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-4 mb-8">
            <DashboardHeader 
              title="Carrinhos Abandonados" 
              subtitle="Gerencie e recupere vendas perdidas do Magento 2 de forma unificada" 
            />
            <div className="flex items-center gap-2">
              <Button 
                size="sm" 
                onClick={() => setAuditOpen(true)}
                className="gap-2 font-mono text-[10px] uppercase tracking-wider border-primary/30 text-primary bg-primary/5 hover:bg-primary/10"
                variant="outline"
              >
                <Brain className="w-3.5 h-3.5" />
                Auditoria IA
              </Button>
              <Button 
                size="sm" 
                onClick={handleSync} 
                disabled={syncing || loading}
                className="gap-2 font-mono text-[10px] uppercase tracking-wider bg-primary hover:bg-primary/90"
              >
                <RefreshCw className={`w-3.5 h-3.5 ${syncing ? 'animate-spin' : ''}`} />
                Sincronizar Agora
              </Button>
            </div>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-4 gap-4 mb-8">
            {[
              { label: "Leads p/ Contato", value: stats.withContact, icon: MessageCircle, color: "text-blue-500" },
              { label: "Sem Contato", value: `${getPercent(stats.noContact, stats.total)}%`, icon: AlertCircle, color: "text-amber-500" },
              { label: "Logados vs Visitantes", value: `${getPercent(stats.registered, stats.total)}% / ${getPercent(stats.guests, stats.total)}%`, icon: User, color: "text-green-500" },
              { label: "Taxa de Conversão", value: `${conversionRate}%`, icon: TrendingUp, color: "text-primary" },
            ].map((stat, i) => (


              <AnimatedCard key={i} delay={i * 0.05} className="p-4 flex items-center gap-4">
                <div className={`p-2.5 rounded-lg bg-secondary/50 border border-border ${stat.color}`}>
                  <stat.icon className="w-5 h-5" />
                </div>
                <div>
                  <p className="text-[10px] font-mono uppercase tracking-wider text-muted-foreground">{stat.label}</p>
                  <p className="text-xl font-bold font-mono">{stat.value}</p>
                </div>
              </AnimatedCard>
            ))}
          </div>

          <Tabs value={activeTab} onValueChange={setActiveTab} className="space-y-6">
            <div className="flex flex-col md:flex-row gap-4 items-center justify-between">
              <TabsList className="bg-secondary/50 border border-border">
                <TabsTrigger value="registered" className="gap-2 font-mono text-[10px] uppercase">
                  <UserCheck className="w-3.5 h-3.5" />
                  Clientes Cadastrados
                  <Badge variant="secondary" className="ml-1 text-[8px] bg-primary/20 text-primary border-none">
                    {getCount("registered")}
                  </Badge>
                </TabsTrigger>
                <TabsTrigger value="guest" className="gap-2 font-mono text-[10px] uppercase">
                  <UserPlus className="w-3.5 h-3.5" />
                  Visitantes
                  <Badge variant="secondary" className="ml-1 text-[8px] bg-primary/20 text-primary border-none">
                    {getCount("guest")}
                  </Badge>
                </TabsTrigger>
                <TabsTrigger value="orders" className="gap-2 font-mono text-[10px] uppercase">
                  <Package className="w-3.5 h-3.5" />
                  Pedidos Cancelados/Pendentes
                  <Badge variant="secondary" className="ml-1 text-[8px] bg-primary/20 text-primary border-none">
                    {getCount("orders")}
                  </Badge>
                </TabsTrigger>

              </TabsList>

              <div className="flex flex-wrap items-center gap-2 w-full md:w-auto">
                <div className="relative flex-1 md:w-64">
                  <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-3.5 h-3.5 text-muted-foreground" />
                  <Input 
                    placeholder="Buscar..." 
                    className="pl-9 h-9 bg-secondary/50 border-border font-mono text-xs"
                    value={searchTerm}
                    onChange={(e) => setSearchTerm(e.target.value)}
                  />
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  <Select value={dateRange} onValueChange={setDateRange}>
                    <SelectTrigger className="h-9 w-[130px] bg-secondary/50 border-border text-[10px] font-mono uppercase">
                      <Calendar className="w-3 h-3 mr-2" />
                      <SelectValue placeholder="Período" />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="all">Todo período</SelectItem>
                      <SelectItem value="today">Hoje</SelectItem>
                      <SelectItem value="week">Últimos 7 dias</SelectItem>
                      <SelectItem value="month">Últimos 30 dias</SelectItem>
                      <SelectItem value="custom">Personalizado</SelectItem>
                    </SelectContent>
                  </Select>

                  {dateRange === "custom" && (
                    <div className="flex items-center gap-2 animate-in fade-in slide-in-from-left-2 duration-200">
                      <Input 
                        type="date" 
                        className="h-9 w-[130px] bg-secondary/50 border-border text-[10px] font-mono"
                        value={startDate}
                        onChange={(e) => setStartDate(e.target.value)}
                      />
                      <span className="text-muted-foreground text-[10px]">até</span>
                      <Input 
                        type="date" 
                        className="h-9 w-[130px] bg-secondary/50 border-border text-[10px] font-mono"
                        value={endDate}
                        onChange={(e) => setEndDate(e.target.value)}
                      />
                    </div>
                  )}

                  <Select value={sortOrder} onValueChange={(v: "asc" | "desc") => setSortOrder(v)}>
                    <SelectTrigger className="h-9 w-[140px] bg-secondary/50 border-border text-[10px] font-mono uppercase">
                      {sortOrder === "desc" ? <ChevronDown className="w-3 h-3 mr-2" /> : <ChevronUp className="w-3 h-3 mr-2" />}
                      <SelectValue placeholder="Ordenação" />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="desc">Mais Recentes</SelectItem>
                      <SelectItem value="asc">Mais Antigos</SelectItem>
                    </SelectContent>
                  </Select>

                  <div className="relative w-[110px]">
                    <Filter className="absolute left-2.5 top-1/2 -translate-y-1/2 w-3 h-3 text-muted-foreground" />
                    <Input 
                      placeholder="Valor mín." 
                      type="number"
                      className="pl-8 h-9 bg-secondary/50 border-border font-mono text-[10px]"
                      value={minValue}
                      onChange={(e) => setMinValue(e.target.value)}
                    />
                  </div>

                  <Button 
                    variant="outline"
                    size="sm"
                    onClick={loadCarts}
                    className="h-9 gap-2 font-mono text-[10px] uppercase border-primary/30 text-primary hover:bg-primary/5"
                  >
                    <RefreshCw className={cn("w-3 h-3", (loading || syncing) && "animate-spin")} />
                    Atualizar Lista

                  </Button>
                </div>


              </div>
            </div>

            <TabsContent value={activeTab} className="mt-0">
              <div className="flex flex-wrap gap-2 mb-4 border-b border-border pb-1 overflow-x-auto">
                <button 
                  onClick={() => setSubTab("all_data")}
                  className={cn(
                    "px-4 py-2 text-[10px] font-mono uppercase tracking-widest transition-all relative whitespace-nowrap",
                    subTab === "all_data" ? "text-primary font-bold" : "text-muted-foreground hover:text-foreground"
                  )}
                >
                  Dados Completos
                  <Badge variant="secondary" className="ml-2 text-[8px] bg-primary/20 text-primary border-none">
                    {getCount(activeTab, "all_data")}
                  </Badge>
                  {subTab === "all_data" && <motion.div layoutId="subtab" className="absolute bottom-0 left-0 right-0 h-0.5 bg-primary" />}
                </button>
                <button 
                  onClick={() => setSubTab("only_email")}
                  className={cn(
                    "px-4 py-2 text-[10px] font-mono uppercase tracking-widest transition-all relative whitespace-nowrap",
                    subTab === "only_email" ? "text-primary font-bold" : "text-muted-foreground hover:text-foreground"
                  )}
                >
                  Apenas E-mail
                  <Badge variant="secondary" className="ml-2 text-[8px] bg-muted text-muted-foreground border-none">
                    {getCount(activeTab, "only_email")}
                  </Badge>
                  {subTab === "only_email" && <motion.div layoutId="subtab" className="absolute bottom-0 left-0 right-0 h-0.5 bg-primary" />}
                </button>
                <button 
                  onClick={() => setSubTab("only_phone")}
                  className={cn(
                    "px-4 py-2 text-[10px] font-mono uppercase tracking-widest transition-all relative whitespace-nowrap",
                    subTab === "only_phone" ? "text-primary font-bold" : "text-muted-foreground hover:text-foreground"
                  )}
                >
                  Apenas Telefone
                  <Badge variant="secondary" className="ml-2 text-[8px] bg-muted text-muted-foreground border-none">
                    {getCount(activeTab, "only_phone")}
                  </Badge>
                  {subTab === "only_phone" && <motion.div layoutId="subtab" className="absolute bottom-0 left-0 right-0 h-0.5 bg-primary" />}
                </button>
                <button 
                  onClick={() => setSubTab("ghost")}
                  className={cn(
                    "px-4 py-2 text-[10px] font-mono uppercase tracking-widest transition-all relative whitespace-nowrap",
                    subTab === "ghost" ? "text-primary font-bold" : "text-muted-foreground hover:text-foreground"
                  )}
                >
                  Fantasmas / Incompletos
                  <Badge variant="secondary" className="ml-2 text-[8px] bg-muted text-muted-foreground border-none">
                    {getCount(activeTab, "ghost")}
                  </Badge>
                  {subTab === "ghost" && <motion.div layoutId="subtab" className="absolute bottom-0 left-0 right-0 h-0.5 bg-primary" />}
                </button>
              </div>

              <div className="space-y-4">

                {loading ? (
                  <AnimatedCard delay={0.2} className="p-12 flex flex-col items-center justify-center border border-border bg-card">
                    <RefreshCw className="w-8 h-8 animate-spin text-primary mb-4" />
                    <p className="font-mono text-sm text-muted-foreground">Sincronizando dados avançados do Magento...</p>
                  </AnimatedCard>
                ) : filteredCarts.length === 0 ? (
                  <AnimatedCard delay={0.2} className="p-12 flex flex-col items-center justify-center border border-border bg-card">
                    <ShoppingCart className="w-8 h-8 text-muted-foreground mb-4 opacity-20" />
                    <p className="font-mono text-sm text-muted-foreground mb-4">Nenhum registro encontrado para este filtro.</p>
                    
                    {activeTab === "orders" && (
                      <div className="flex flex-col gap-3 items-center">
                        <div className="flex items-center gap-2 mb-2">
                          <AlertCircle className="w-3.5 h-3.5 text-amber-500" />
                          <div className="text-[10px] font-mono text-muted-foreground uppercase">Dica de Diagnóstico:</div>
                        </div>
                        <p className="text-[11px] text-muted-foreground max-w-md italic text-center">
                          A sincronização de pedidos pendentes/cancelados no Magento 2 filtra por registros criados entre 48h e 90 dias atrás. 
                          Isso evita importação de ordens muito recentes ou muito antigas.

                        </p>
                        <Button 
                          variant="ghost" 
                          size="sm"
                          onClick={() => setIsDiagnosticVisible(!isDiagnosticVisible)}
                          className="text-[10px] font-mono h-8 underline underline-offset-4"
                        >
                          {isDiagnosticVisible ? "Ocultar detalhes" : "Por que está vazio?"}
                        </Button>
                        
                        {isDiagnosticVisible && (
                          <div className="mt-4 p-4 rounded-lg bg-secondary/50 border border-border max-w-lg text-[11px] space-y-2 animate-in fade-in slide-in-from-top-2">
                            <p className="font-bold uppercase tracking-widest text-[9px] mb-2 text-primary">Regras de Sincronização:</p>
                            <ul className="list-disc list-inside space-y-1 text-muted-foreground">
                              <li>Status: apenas <code className="bg-muted px-1 rounded">pending</code>, <code className="bg-muted px-1 rounded">pending_payment</code> ou <code className="bg-muted px-1 rounded">canceled</code>.</li>
                              <li>Janela temporal: entre 48 horas e 90 dias de antiguidade.</li>
                              <li>Magento URL: <code className="bg-muted px-1 rounded">{syncConfig?.magento_url || 'https://www.hfmultiferramentas.com.br'}</code>.</li>
                            </ul>
                            <p className="pt-2 text-[10px]">Se você tem pedidos nestas condições e eles não aparecem, verifique se a extensão <code className="text-primary">Mageplaza_BetterCheckout</code> está instalada ou se a API REST do Magento está acessível.</p>
                          </div>
                        )}
                      </div>
                    )}

                    {(activeTab === "registered" || activeTab === "guest") && (
                      <div className="flex flex-col gap-3 items-center">
                         <p className="text-[11px] text-muted-foreground max-w-md italic text-center">
                          Carrinhos abandonados são sincronizados a partir das "Quotes" ativas do Magento.
                          Verifique se há carrinhos ativos na administração do seu e-commerce.
                        </p>
                      </div>
                    )}
                  </AnimatedCard>
                ) : (
                  filteredCarts.map((cart, index) => {
                    const isExpanded = expandedCarts[cart.id];
                    const subtotal = cart.items?.reduce((acc: number, item: any) => acc + (Number(item.price) * (item.qty || 1)), 0) || 0;
                    const lastFollowUp = cart.follow_ups?.[0];
                    
                    return (
                      <AnimatedCard key={cart.id} delay={index * 0.05} className={cn("p-4 transition-all duration-300", isExpanded ? "border-primary/50 shadow-md" : "hover:border-primary/30")}>
                        <div className="flex flex-col md:flex-row justify-between gap-4">
                          <div className="flex-1 space-y-2">
                            <div className="flex items-center gap-2">
                              <h3 className="font-bold text-base flex items-center gap-2">
                                {cart.customer_name || "Visitante"}
                                {cart.magento_customer_id ? (
                                  <Badge variant="outline" className="text-[9px] bg-primary/10 text-primary border-none uppercase">Cadastrado</Badge>
                                ) : (
                                  <Badge variant="outline" className="text-[9px] bg-muted text-muted-foreground border-none uppercase">Visitante</Badge>
                                )}
                              </h3>
                            </div>
                            <div className="flex flex-wrap items-center gap-4 text-xs text-muted-foreground font-mono">
                              <span className="flex items-center gap-1"><Mail className="w-3 h-3" /> {cart.customer_email || "Sem e-mail"}</span>
                              <span className="flex items-center gap-1"><Phone className="w-3 h-3" /> {formatPhone(cart.phone)}</span>
                              <span className="flex items-center gap-1"><Clock className="w-3 h-3" /> {getTimeAgo(cart.updated_at)}</span>
                            </div>
                          </div>
                          
                          <div className="flex flex-col items-end justify-between gap-2">
                            <div className="text-right">
                              <p className="text-[10px] uppercase tracking-widest text-muted-foreground font-bold">Valor Total</p>
                              <p className="text-lg font-black text-primary">R$ {subtotal.toFixed(2)}</p>
                            </div>
                            <Button variant="ghost" size="sm" onClick={() => toggleExpand(cart.id)} className="h-7 text-[10px] uppercase tracking-wider font-mono">
                              {isExpanded ? "Menos Detalhes" : "Ver Itens e Ações"}
                            </Button>
                          </div>
                        </div>

                        <AnimatePresence>
                          {isExpanded && (
                            <motion.div 
                              initial={{ height: 0, opacity: 0 }}
                              animate={{ height: "auto", opacity: 1 }}
                              exit={{ height: 0, opacity: 0 }}
                              className="overflow-hidden"
                            >
                              <div className="pt-4 mt-4 border-t border-border space-y-4">
                                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                                  {/* Itens */}
                                  <div className="bg-secondary/30 rounded-lg p-3 border border-border">
                                    <h4 className="text-[10px] font-mono uppercase tracking-widest text-muted-foreground mb-3 flex items-center gap-2">
                                      <Package className="w-3 h-3" /> Itens no Carrinho ({cart.items?.length || 0})
                                    </h4>
                                    <div className="space-y-2 max-h-[150px] overflow-y-auto pr-2">
                                      {cart.items?.map((item: any, i: number) => (
                                        <div key={i} className="flex justify-between items-start text-xs pb-2 border-b border-border/50 last:border-0 last:pb-0">
                                          <div className="flex-1 pr-2">
                                            <p className="font-bold line-clamp-1">{item.name || "Produto"}</p>
                                            <p className="text-[10px] text-muted-foreground font-mono mt-0.5">SKU: {item.sku} | Qtd: {item.qty || 1}</p>
                                          </div>
                                          <div className="text-right shrink-0">
                                            <p className="font-bold">R$ {(Number(item.price) * (item.qty || 1)).toFixed(2)}</p>
                                            {item.discount_amount > 0 && (
                                              <p className="text-[10px] text-emerald-500 font-mono mt-0.5">-R$ {Number(item.discount_amount).toFixed(2)}</p>
                                            )}
                                          </div>
                                        </div>
                                      ))}
                                    </div>
                                  </div>

                                  {/* Follow up & Actions */}
                                  <div className="space-y-3">
                                    <div className="bg-secondary/30 rounded-lg p-3 border border-border h-full flex flex-col">
                                      <h4 className="text-[10px] font-mono uppercase tracking-widest text-muted-foreground mb-3 flex items-center gap-2">
                                        <CheckCircle2 className="w-3 h-3" /> Status e Ações
                                      </h4>
                                      
                                      <div className="mb-3">
                                        <p className="text-[11px] font-bold mb-1">Último Contato:</p>
                                        {lastFollowUp ? (
                                          <div className="text-xs space-y-1">
                                            <p><span className="text-muted-foreground">Status:</span> <Badge variant="outline" className="text-[9px]">{lastFollowUp.status}</Badge></p>
                                            <p><span className="text-muted-foreground">Resumo:</span> {lastFollowUp.summary || "Sem detalhes"}</p>
                                          </div>
                                        ) : (
                                          <p className="text-xs text-muted-foreground italic">Nenhum contato registrado.</p>
                                        )}
                                      </div>

                                      <div className="mt-auto grid grid-cols-2 gap-2">
                                        <Button size="sm" variant="outline" className="w-full text-[10px] uppercase font-mono gap-1 h-8" onClick={() => handleOpenFollowUp(cart)}>
                                          <UserCheck className="w-3 h-3" /> {lastFollowUp ? "Atualizar" : "Registrar CRM"}
                                        </Button>
                                        <Button 
                                          size="sm" 
                                          variant="default" 
                                          className="w-full text-[10px] uppercase font-mono gap-1 h-8 bg-[#25D366] hover:bg-[#128C7E] text-white" 
                                          onClick={() => openWaModal(cart)}
                                          disabled={!cart.phone}
                                        >
                                          <MessageCircle className="w-3 h-3" /> WhatsApp
                                        </Button>
                                        <Button 
                                          size="sm" 
                                          variant="secondary" 
                                          className="w-full text-[10px] uppercase font-mono gap-1 h-8 col-span-2" 
                                          onClick={() => handleConvertToPDV(cart)}
                                          disabled={convertingPDV === cart.id}
                                        >
                                          {convertingPDV === cart.id ? <RefreshCw className="w-3 h-3 animate-spin" /> : <Store className="w-3 h-3" />}
                                          Converter para Pedido PDV
                                        </Button>
                                      </div>
                                    </div>
                                  </div>
                                </div>
                              </div>
                            </motion.div>
                          )}
                        </AnimatePresence>
                      </AnimatedCard>
                    );
                  })
                )}
              </div>
            </TabsContent>
          </Tabs>

          {/* Modal Follow Up */}
          <Dialog open={isFollowUpModalOpen} onOpenChange={setIsFollowUpModalOpen}>
            <DialogContent className="sm:max-w-[425px]">
              <DialogHeader>
                <DialogTitle>Registrar Follow-up</DialogTitle>
                <DialogDescription>
                  Adicione detalhes sobre o contato feito com o cliente para recuperar este carrinho.
                </DialogDescription>
              </DialogHeader>
              <div className="grid gap-4 py-4">
                <div className="flex items-center space-x-2">
                  <Switch 
                    id="contacted" 
                    checked={followUp.contacted} 
                    onCheckedChange={(checked) => setFollowUp({...followUp, contacted: checked})}
                  />
                  <Label htmlFor="contacted">Cliente contatado?</Label>
                </div>

                <div className="grid gap-2">
                  <Label htmlFor="status">Status da Negociação</Label>
                  <Select 
                    value={followUp.status} 
                    onValueChange={(val) => setFollowUp({...followUp, status: val})}
                  >
                    <SelectTrigger>
                      <SelectValue placeholder="Selecione um status" />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="Em negociação">Em negociação</SelectItem>
                      <SelectItem value="Venda fechada">Venda fechada (Recuperado)</SelectItem>
                      <SelectItem value="Não fechada">Não fechada (Perdido)</SelectItem>
                    </SelectContent>
                  </Select>
                </div>

                {followUp.status === "Não fechada" && (
                  <div className="grid gap-2 animate-in fade-in slide-in-from-top-2">
                    <Label htmlFor="reason">Motivo da Não Conversão</Label>
                    <Select 
                      value={followUp.reason} 
                      onValueChange={(val) => setFollowUp({...followUp, reason: val})}
                    >
                      <SelectTrigger>
                        <SelectValue placeholder="Selecione um motivo" />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value="Preço alto">Preço alto / Concorrente mais barato</SelectItem>
                        <SelectItem value="Frete caro">Frete caro</SelectItem>
                        <SelectItem value="Prazo longo">Prazo de entrega muito longo</SelectItem>
                        <SelectItem value="Não precisa mais">Não precisa mais do produto</SelectItem>
                        <SelectItem value="Falta de confiança">Falta de confiança na loja</SelectItem>
                        <SelectItem value="Problemas técnicos">Problemas técnicos no site</SelectItem>
                        <SelectItem value="Sem resposta">Cliente não responde</SelectItem>
                        <SelectItem value="Outro">Outro</SelectItem>
                      </SelectContent>
                    </Select>
                  </div>
                )}

                <div className="grid gap-2">
                  <Label htmlFor="summary">Resumo / Observações</Label>
                  <Textarea 
                    id="summary"
                    value={followUp.summary}
                    onChange={(e) => setFollowUp({...followUp, summary: e.target.value})}
                    placeholder="Detalhes da conversa, objeções, próximo passo..."
                  />
                </div>
              </div>
              <DialogFooter>
                <Button variant="outline" onClick={() => setIsFollowUpModalOpen(false)}>Cancelar</Button>
                <Button onClick={handleSaveFollowUp}>Salvar Registro</Button>
              </DialogFooter>
            </DialogContent>
          </Dialog>

          {/* WA CRM Modal */}
          <Dialog open={waModalOpen} onOpenChange={setWaModalOpen}>
            <DialogContent className="max-w-md bg-card border-border">
              <DialogHeader>
                <DialogTitle className="flex items-center gap-2 text-emerald-500">
                  <MessageCircle className="w-5 h-5" /> Recuperação via WhatsApp (CRM)
                </DialogTitle>
                <DialogDescription className="text-xs">
                  Envie uma mensagem direta pelo sistema para recuperar este carrinho. O histórico ficará salvo.
                </DialogDescription>
              </DialogHeader>
              <div className="space-y-3 py-3">
                <div className="space-y-1">
                  <Label className="text-[10px] uppercase font-bold text-muted-foreground">Inbox (Remetente)</Label>
                  <Select value={selectedInboxId} onValueChange={setSelectedInboxId}>
                    <SelectTrigger>
                      <SelectValue placeholder="Selecionar canal de atendimento..." />
                    </SelectTrigger>
                    <SelectContent>
                      {inboxes.map(inbox => (
                        <SelectItem key={inbox.id} value={inbox.id}>
                          {inbox.name} ({inbox.instance_name})
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>
                <div className="space-y-1">
                  <Label className="text-[10px] uppercase font-bold text-muted-foreground">Mensagem Dinâmica</Label>
                  <Textarea 
                    className="w-full h-32 p-3 text-sm bg-secondary border border-border rounded-md font-sans"
                    value={waMessage}
                    onChange={e => setWaMessage(e.target.value)}
                  />
                </div>
              </div>
              <DialogFooter>
                <Button variant="outline" onClick={() => setWaModalOpen(false)}>Cancelar</Button>
                <Button onClick={handleSendWaMessage} disabled={sendingWa} className="bg-[#25D366] hover:bg-[#128C7E] text-white">
                  {sendingWa ? <RefreshCw className="w-4 h-4 animate-spin mr-2" /> : <Send className="w-4 h-4 mr-2" />}
                  {sendingWa ? "Enviando..." : "Disparar Mensagem CRM"}
                </Button>
              </DialogFooter>
            </DialogContent>
          </Dialog>

          {/* Sync config / Diagnostics modal */}
          <Dialog open={isSyncModalOpen} onOpenChange={setIsSyncModalOpen}>
            <DialogContent>
              <DialogHeader>
                <DialogTitle>Aviso de Sincronização</DialogTitle>
                <DialogDescription>
                  A sincronização não pôde prosseguir automaticamente.
                </DialogDescription>
              </DialogHeader>
              <div className="space-y-4 text-sm">
                <p className="font-bold">Possíveis Causas:</p>
                <ul className="list-disc list-inside space-y-1">
                  <li>Credenciais do Magento (Token/URL) podem estar incorretas na página de Integrações.</li>
                  <li>A API do Magento demorou para responder ou retornou erro de permissão.</li>
                  <li>Não houve dados novos para sincronizar no período solicitado.</li>
                </ul>
              </div>
              <DialogFooter>
                <Button onClick={() => setIsSyncModalOpen(false)}>Entendi</Button>
              </DialogFooter>
            </DialogContent>
          </Dialog>

          {/* Audit Modal */}
          <Dialog open={auditOpen} onOpenChange={setAuditOpen}>
            <DialogContent className="max-w-4xl max-h-[85vh] overflow-y-auto bg-card border-border">
              <DialogHeader>
                <DialogTitle className="flex items-center gap-2">
                  <Brain className="w-5 h-5 text-primary" />
                  Auditoria de Conversão (IA)
                </DialogTitle>
                <DialogDescription>
                  A IA analisa o comportamento dos usuários, fretes rejeitados e preços dos produtos abandonados para sugerir melhorias estratégicas na loja.
                </DialogDescription>
              </DialogHeader>
              
              <div className="mt-4">
                <AbandonedCartAuditPanel />
              </div>
              
              <DialogFooter>
                <Button onClick={() => setAuditOpen(false)} variant="outline">
                  Fechar Auditoria
                </Button>
              </DialogFooter>
            </DialogContent>
          </Dialog>

      </AnimatedPage>
    </div>
  );
};

export default AbandonedCartsPage;
