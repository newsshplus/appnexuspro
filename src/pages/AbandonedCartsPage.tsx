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
  Send,
  Settings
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
  const [triggerModalOpen, setTriggerModalOpen] = useState(false);
  const [triggerConfig, setTriggerConfig] = useState({ delay: 30, template: "", active: true });
  const [savingTrigger, setSavingTrigger] = useState(false);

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
    loadTriggerConfig();
  }, [activeTab]);

  const loadTriggerConfig = async () => {
    const { data } = await supabase.from('abandoned_cart_triggers').select('*').limit(1).maybeSingle();
    if (data) {
      setTriggerConfig({
        delay: data.delay_minutes,
        template: data.message_template,
        active: data.is_active
      });
    }
  };

  const handleSaveTrigger = async () => {
    setSavingTrigger(true);
    try {
      const { data: existing } = await supabase.from('abandoned_cart_triggers').select('id').limit(1).maybeSingle();
      const payload = {
        delay_minutes: triggerConfig.delay,
        message_template: triggerConfig.template,
        is_active: triggerConfig.active,
        updated_at: new Date().toISOString()
      };

      if (existing) {
        await supabase.from('abandoned_cart_triggers').update(payload).eq('id', existing.id);
      } else {
        await supabase.from('abandoned_cart_triggers').insert(payload);
      }
      toast.success("Gatilho configurado com sucesso!");
      setTriggerModalOpen(false);
    } catch (e: any) {
      toast.error("Erro ao salvar gatilho: " + e.message);
    } finally {
      setSavingTrigger(false);
    }
  };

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
      toast.error("Selecione uma caixa de entrada.");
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
      toast.success("Mensagem enviada com sucesso!");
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
    // Garante exibição rica de DDI (+55)
    if (clean.startsWith("55") && clean.length >= 12) {
      return `+55 (${clean.slice(2,4)}) ${clean.slice(4,9)}-${clean.slice(9)}`;
    }
    if (clean.length === 11) return `+55 (${clean.slice(0,2)}) ${clean.slice(2,7)}-${clean.slice(7)}`;
    if (clean.length === 10) return `+55 (${clean.slice(0,2)}) ${clean.slice(2,6)}-${clean.slice(6)}`;
    return `+55 ${phone}`; // Fallback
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
              subtitle="Gerencie e recupere vendas perdidas do Magento 2" 
            />
            <div className="flex items-center gap-2">
              <Button 
                size="sm" 
                onClick={() => setTriggerModalOpen(true)}
                className="gap-2 font-mono text-[10px] uppercase tracking-wider border-primary/30 text-primary bg-primary/5 hover:bg-primary/10"
                variant="outline"
              >
                <Settings className="w-3.5 h-3.5" />
                Gatilho Automático
              </Button>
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
                  </AnimatedCard>
                ) : (
                  filteredCarts.map((cart, index) => {
                    const latestFollowUp = cart.follow_ups?.[0];
                    const isExpanded = expandedCarts[cart.id];
                    const subtotal = cart.items?.reduce((acc: number, item: any) => acc + (Number(item.price) * (item.qty || 1)), 0) || 0;
                    const shipping = Number(cart.total_value) - subtotal;
                    const calculatedTotal = subtotal + (shipping > 0 ? shipping : 0);
                    const shippingAlert = shipping > (subtotal * 0.2) && shipping > 0;
                    const highTicket = calculatedTotal > 2000;

                    const hasCoupon = cart.items?.some((i: any) => i.applied_rule_ids) || false; // Mocking coupon detection

                    return (
                      <AnimatedCard key={cart.id} delay={index * 0.05} hover={false} className="border border-border bg-card overflow-hidden">
                        <div className="p-4 sm:p-5">
                          <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
                            <div className="flex items-start gap-4">
                              <div className="w-12 h-12 rounded-xl bg-primary/10 flex items-center justify-center border border-primary/20 shrink-0">
                                {cart.source_type === 'order' ? <Package className="w-6 h-6 text-primary" /> : (activeTab === "registered" ? <UserCheck className="w-6 h-6 text-primary" /> : <UserPlus className="w-6 h-6 text-primary" />)}
                              </div>
                              <div className="space-y-1">
                                <div className="flex flex-wrap items-center gap-2">
                                  <h3 className="text-base font-bold text-foreground leading-tight">
                                    {cart.customer_name || "Visitante Anônimo"}
                                  </h3>
                                  <Badge variant="outline" className="text-[9px] font-mono border-primary/20 text-primary bg-primary/5 uppercase">
                                    {cart.source_type === 'order' ? `Pedido: #${cart.magento_order_id}` : `Ref: #${cart.magento_quote_id}`}
                                  </Badge>

                                  <Badge variant="outline" className={`text-[9px] font-mono gap-1 ${cart.is_returning ? 'text-green-500 border-green-500/20 bg-green-500/5' : 'text-blue-500 border-blue-500/20 bg-blue-500/5'}`}>
                                    {cart.is_returning ? <UserCheck className="w-2.5 h-2.5" /> : <UserPlus className="w-2.5 h-2.5" />}
                                    {cart.is_returning ? 'Recorrente' : 'Primeira Compra'}
                                  </Badge>
                                  <Badge variant="outline" className="text-[9px] font-mono gap-1 text-muted-foreground">
                                    <Clock className="w-2.5 h-2.5" /> {getTimeAgo(cart.updated_at)}
                                  </Badge>
                                </div>

                                <div className="flex flex-wrap gap-x-4 gap-y-1 text-xs text-muted-foreground font-mono">
                                  <span className="flex items-center gap-1.5"><Mail className="w-3 h-3" /> {cart.customer_email || "Não informado"}</span>
                                  <span className="flex items-center gap-1.5 font-bold text-foreground/80"><Phone className="w-3 h-3" /> {formatPhone(cart.phone)}</span>
                                </div>
                                <div className="flex flex-wrap gap-2 pt-1">
                                  {highTicket && <Badge className="bg-amber-500 text-white text-[9px] border-none px-1.5 py-0">Ticket Alto</Badge>}
                                  {shippingAlert && <Badge className="bg-rose-500 text-white text-[9px] border-none px-1.5 py-0 flex gap-1"><AlertCircle className="w-2.5 h-2.5" /> Frete Alto</Badge>}
                                  {hasCoupon && <Badge className="bg-indigo-500 text-white text-[9px] border-none px-1.5 py-0 flex gap-1"><Tag className="w-2.5 h-2.5" /> Tentou Cupom</Badge>}
                                  {cart.order_status && <Badge className="bg-slate-700 text-white text-[9px] border-none px-1.5 py-0 uppercase">{cart.order_status}</Badge>}
                                  {latestFollowUp && (
                                    <Badge 
                                      className={`text-[9px] border-none px-1.5 py-0 ${
                                        latestFollowUp.status === 'Venda fechada' ? 'bg-green-600 text-white' : 
                                        latestFollowUp.status === 'Em negociação' ? 'bg-amber-500 text-white' :
                                        'bg-slate-500 text-white'
                                      }`}
                                    >
                                      {latestFollowUp.status}
                                    </Badge>
                                  )}
                                </div>
                              </div>
                            </div>

                            <div className="flex flex-col sm:flex-row items-end sm:items-center gap-4 border-t lg:border-t-0 pt-4 lg:pt-0 border-border/50">
                              <div className="text-right space-y-0.5">
                                <p className="text-[10px] font-mono uppercase tracking-wider text-muted-foreground">Valor Total</p>
                                <p className="text-xl font-bold font-mono text-foreground">
                                  {calculatedTotal.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' })}
                                </p>
                              </div>
                              <div className="flex gap-2">
                                <Button 
                                  onClick={() => openWaModal(cart)}
                                  className="bg-emerald-600 hover:bg-emerald-700 text-white gap-2 font-mono text-[10px] h-9"
                                >
                                  <MessageCircle className="w-3.5 h-3.5" />
                                  WhatsApp CRM
                                </Button>
                                <Button 
                                  onClick={() => handleConvertToPDV(cart)}
                                  disabled={convertingPDV === cart.id}
                                  className="bg-primary hover:bg-primary/90 text-primary-foreground gap-2 font-mono text-[10px] h-9 px-3"
                                >
                                  {convertingPDV === cart.id ? <RefreshCw className="w-3.5 h-3.5 animate-spin" /> : <Store className="w-3.5 h-3.5" />}
                                  PDV
                                </Button>
                                <div className="flex flex-col gap-1">
                                  <Button 
                                    variant="outline" 
                                    size="sm" 
                                    onClick={() => toggleExpand(cart.id)}
                                    className="h-9 px-3 gap-2 text-[10px] font-mono border-border hover:bg-secondary"
                                  >
                                    {isExpanded ? <ChevronUp className="w-3.5 h-3.5" /> : <ChevronDown className="w-3.5 h-3.5" />}
                                    Itens ({cart.items_count})
                                  </Button>
                                </div>
                              </div>
                            </div>
                          </div>

                          {isExpanded && (
                            <div className="mt-5 pt-5 border-t border-border/50 animate-in slide-in-from-top-2 duration-300">
                              <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
                                <div className="lg:col-span-2 space-y-3">
                                  <h4 className="text-[10px] font-mono uppercase tracking-widest text-muted-foreground flex items-center gap-2 mb-2">
                                    <Package className="w-3 h-3 text-primary" /> Produtos no Carrinho
                                  </h4>
                                  <div className="space-y-2">
                                    {cart.items?.map((item: any, idx: number) => (
                                      <div key={idx} className="flex items-center justify-between p-3 rounded-lg bg-secondary/30 border border-border/30 group hover:border-primary/30 transition-colors">
                                        <div className="flex items-center gap-3">
                                          {item.image_url || item.image_link ? (
                                            <img src={item.image_url || item.image_link} alt={item.name} className="w-10 h-10 object-cover rounded border border-border/50 shrink-0" />
                                          ) : (
                                            <div className="w-10 h-10 rounded bg-secondary flex items-center justify-center border border-border/50 text-[10px] font-mono text-muted-foreground italic shrink-0">
                                              IMG
                                            </div>
                                          )}
                                          <div>
                                            <p className="text-xs font-bold text-foreground line-clamp-1">{item.name}</p>
                                            <p className="text-[10px] font-mono text-muted-foreground">
                                              SKU: <span className="text-primary/80">{item.sku}</span> • 
                                              Preço Unit: <span className="text-foreground/80">{Number(item.price).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' })}</span> • 
                                              Qtd: <span className="text-foreground/80 font-bold">{Math.round(item.qty)}</span>
                                            </p>
                                          </div>
                                        </div>
                                        <div className="text-right">
                                          <p className="text-[9px] font-mono text-muted-foreground uppercase">Subtotal</p>
                                          <p className="text-xs font-bold font-mono text-foreground">
                                            {(Number(item.price) * Number(item.qty)).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' })}
                                          </p>
                                        </div>
                                      </div>
                                    ))}
                                  </div>
                                </div>

                                <div className="space-y-4">
                                  <div className="p-4 rounded-xl bg-secondary/50 border border-border space-y-2">
                                    <div className="flex justify-between text-xs font-mono">
                                      <span className="text-muted-foreground">Subtotal Itens:</span>
                                      <span className="text-foreground">{subtotal.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' })}</span>
                                    </div>
                                    <div className="flex justify-between text-xs font-mono">
                                      <span className="text-muted-foreground flex items-center gap-1.5"><Truck className="w-3 h-3" /> Frete:</span>
                                      <span className={shippingAlert ? "text-rose-500 font-bold" : "text-foreground"}>
                                        {shipping > 0 ? shipping.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' }) : "Não calculado"}
                                      </span>
                                    </div>
                                    <div className="pt-2 border-t border-border/30 flex justify-between text-sm font-bold font-mono">
                                      <span className="text-foreground">Total Geral:</span>
                                      <span className="text-primary">{calculatedTotal.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' })}</span>
                                    </div>
                                  </div>

                                  <div className="flex flex-col gap-2">
                                    <Button 
                                      variant="outline" 
                                      className="w-full gap-2 text-[10px] font-mono h-10 border-indigo-500/30 text-indigo-400 hover:bg-indigo-500/10"
                                      onClick={() => copyRecoveryLink(cart.magento_quote_id)}
                                    >
                                      <Copy className="w-3.5 h-3.5" />
                                      Copiar Link de Recuperação
                                    </Button>
                                    <Button 
                                      variant="default"
                                      className="w-full gap-2 text-[10px] font-mono h-10"
                                      onClick={() => handleOpenFollowUp(cart)}
                                    >
                                      <MessageSquare className="w-3.5 h-3.5" />
                                      Registrar Histórico CRM
                                    </Button>
                                  </div>
                                </div>
                              </div>
                            </div>
                          )}
                        </div>
                      </AnimatedCard>
                    );
                  })
                )}
              </div>
            </TabsContent>
          </Tabs>

        {/* Trigger Config Modal */}
        <Dialog open={triggerModalOpen} onOpenChange={setTriggerModalOpen}>
          <DialogContent className="max-w-md">
            <DialogHeader>
              <DialogTitle className="flex items-center gap-2">
                <Settings className="w-5 h-5 text-primary" />
                Gatilho Automático WhatsApp
              </DialogTitle>
              <DialogDescription>
                Configure o envio automático de mensagens para carrinhos abandonados.
              </DialogDescription>
            </DialogHeader>
            <div className="space-y-4 py-4">
              <div className="flex items-center justify-between">
                <Label>Ativar Gatilho Automático</Label>
                <Switch 
                  checked={triggerConfig.active} 
                  onCheckedChange={(v) => setTriggerConfig({ ...triggerConfig, active: v })}
                />
              </div>
              <div className="space-y-2">
                <Label>Tempo para disparo (minutos)</Label>
                <Input 
                  type="number"
                  value={triggerConfig.delay}
                  onChange={(e) => setTriggerConfig({ ...triggerConfig, delay: Number(e.target.value) })}
                />
                <p className="text-[10px] text-muted-foreground">Tempo após o carrinho ser considerado abandonado (sem atualizações).</p>
              </div>
              <div className="space-y-2">
                <Label>Template da Mensagem</Label>
                <Textarea 
                  className="min-h-[100px]"
                  value={triggerConfig.template}
                  onChange={(e) => setTriggerConfig({ ...triggerConfig, template: e.target.value })}
                />
                <p className="text-[10px] text-muted-foreground">Tags suportadas: <code className="bg-secondary px-1">{`{{name}}`}</code>, <code className="bg-secondary px-1">{`{{checkout_url}}`}</code>, <code className="bg-secondary px-1">{`{{products}}`}</code></p>
              </div>
            </div>
            <DialogFooter>
              <Button variant="outline" onClick={() => setTriggerModalOpen(false)}>Cancelar</Button>
              <Button onClick={handleSaveTrigger} disabled={savingTrigger}>
                {savingTrigger ? <RefreshCw className="w-4 h-4 animate-spin" /> : <Send className="w-4 h-4 mr-2" />} Salvar
              </Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>

        {/* Follow-up Modal */}
        <Dialog open={isFollowUpModalOpen} onOpenChange={setIsFollowUpModalOpen}>
          <DialogContent className="max-w-2xl bg-card border-border">
            <DialogHeader>
              <DialogTitle className="flex items-center gap-2">
                <MessageSquare className="w-5 h-5 text-primary" />
                Registrar Follow-up
              </DialogTitle>
              <DialogDescription className="font-mono text-[11px]">
                Acompanhamento para {selectedCart?.customer_name} • Valor: {Number(selectedCart?.total_value).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' })}
              </DialogDescription>
            </DialogHeader>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-6 py-4">
              <div className="space-y-4">
                <div className="p-4 rounded-lg bg-secondary/30 border border-border">
                  <h4 className="text-[10px] font-mono uppercase tracking-widest text-muted-foreground mb-3 flex items-center gap-2">
                    <Package className="w-3 h-3 text-primary" /> Produtos no Carrinho
                  </h4>
                  <div className="space-y-2 max-h-48 overflow-y-auto pr-2">
                    {selectedCart?.items?.map((item: any, idx: number) => (
                      <div key={idx} className="flex justify-between items-start gap-2 py-1.5 border-b border-border/50 last:border-0">
                        <div>
                          <p className="text-[11px] font-bold text-foreground line-clamp-1">{item.name}</p>
                          <p className="text-[9px] font-mono text-muted-foreground">SKU: {item.sku} • Qtd: {Math.round(item.qty || item.qty_ordered)}</p>
                        </div>
                        <span className="text-[10px] font-mono font-bold text-foreground">
                          {Number(item.price).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' })}
                        </span>
                      </div>
                    ))}
                  </div>
                </div>

                <div className="flex items-center justify-between p-3 rounded-lg bg-secondary/50 border border-border">
                  <div className="space-y-0.5">
                    <Label className="text-sm font-bold">Entrou em contato?</Label>
                    <p className="text-[10px] text-muted-foreground">Ative se houve interação com o cliente</p>
                  </div>
                  <Switch 
                    checked={followUp.contacted} 
                    onCheckedChange={(v) => setFollowUp({ ...followUp, contacted: v })} 
                  />
                </div>
              </div>

              <div className="space-y-4">
                <div className="space-y-1.5">
                  <Label className="text-xs font-mono text-muted-foreground">Avaliação / Status</Label>
                  <Select 
                    value={followUp.status} 
                    onValueChange={(v) => setFollowUp({ ...followUp, status: v })}
                  >
                    <SelectTrigger className="bg-secondary/50 border-border">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="Venda fechada">Venda fechada</SelectItem>
                      <SelectItem value="Em negociação">Em negociação</SelectItem>
                      <SelectItem value="Não fechada">Não fechada</SelectItem>
                    </SelectContent>
                  </Select>
                </div>

                {followUp.status === "Não fechada" && (
                  <div className="space-y-1.5 animate-in fade-in slide-in-from-top-2 duration-200">
                    <Label className="text-xs font-mono text-muted-foreground">Motivo (Obrigatório)</Label>
                    <Input 
                      placeholder="Ex: Preço alto, Frete demorado..." 
                      className="bg-secondary/50 border-border"
                      value={followUp.reason}
                      onChange={(e) => setFollowUp({ ...followUp, reason: e.target.value })}
                    />
                  </div>
                )}

                <div className="space-y-1.5">
                  <Label className="text-xs font-mono text-muted-foreground">Resumo da Conversa</Label>
                  <Textarea 
                    placeholder="Detalhes sobre a negociação..." 
                    className="bg-secondary/50 border-border min-h-[100px] resize-none"
                    value={followUp.summary}
                    onChange={(e) => setFollowUp({ ...followUp, summary: e.target.value })}
                  />
                </div>
              </div>
            </div>

            <DialogFooter>
              <Button variant="outline" onClick={() => setIsFollowUpModalOpen(false)}>Cancelar</Button>
              <Button onClick={handleSaveFollowUp} className="gap-2">
                <CheckCircle2 className="w-4 h-4" />
                Salvar Follow-up
              </Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>
        
        {/* Magento Config Alert Modal */}
        <Dialog open={isSyncModalOpen} onOpenChange={setIsSyncModalOpen}>
          <DialogContent className="max-w-md bg-card border-border">
            <DialogHeader>
              <DialogTitle className="flex items-center gap-2 text-amber-500">
                <AlertCircle className="w-5 h-5" />
                Configuração Necessária
              </DialogTitle>
              <DialogDescription className="font-mono text-[11px] pt-2">
                Para sincronizar dados reais do Magento, você precisa configurar as credenciais de API.
              </DialogDescription>
            </DialogHeader>
            
            <div className="py-4 space-y-4">
              <div className="bg-secondary/30 border border-border rounded-lg p-4 space-y-3">
                <p className="text-[11px] font-mono text-muted-foreground uppercase tracking-wider">Status das Configurações:</p>
                <div className="space-y-2">
                  <div className="flex justify-between items-center text-xs">
                    <span className="text-muted-foreground">Magento URL:</span>
                    {syncConfig?.url ? <Badge variant="outline" className="bg-emerald-500/10 text-emerald-500 border-emerald-500/20 text-[9px]">CONFIGURADO</Badge> : <Badge variant="outline" className="bg-red-500/10 text-red-500 border-red-500/20 text-[9px]">AUSENTE</Badge>}
                  </div>
                  <div className="flex justify-between items-center text-xs">
                    <span className="text-muted-foreground">Usuário API:</span>
                    {syncConfig?.user ? <Badge variant="outline" className="bg-emerald-500/10 text-emerald-500 border-emerald-500/20 text-[9px]">CONFIGURADO</Badge> : <Badge variant="outline" className="bg-red-500/10 text-red-500 border-red-500/20 text-[9px]">AUSENTE</Badge>}
                  </div>
                  <div className="flex justify-between items-center text-xs">
                    <span className="text-muted-foreground">Senha API:</span>
                    {syncConfig?.pass ? <Badge variant="outline" className="bg-emerald-500/10 text-emerald-500 border-emerald-500/20 text-[9px]">CONFIGURADO</Badge> : <Badge variant="outline" className="bg-red-500/10 text-red-500 border-red-500/20 text-[9px]">AUSENTE</Badge>}
                  </div>
                </div>
              </div>
              
              <p className="text-[10px] text-muted-foreground leading-relaxed">
                Acesse o painel <strong>Admin &gt; E-commerce</strong> para preencher os dados de integração do Magento 2. Sem essas informações, o sistema exibe apenas dados locais ou simulados.
              </p>
            </div>
            
            <DialogFooter>
              <Button variant="outline" onClick={() => setIsSyncModalOpen(false)} className="font-mono text-[10px]">Fechar</Button>
              <Button 
                onClick={() => {
                  setIsSyncModalOpen(false);
                  window.location.href = "/admin?tab=ecommerce";
                }} 
                className="gap-2 font-mono text-[10px]"
              >
                Ir para Configurações
                <ChevronRight className="w-3 h-3" />
              </Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>

        {/* WhatsApp CRM Modal */}
        <Dialog open={waModalOpen} onOpenChange={setWaModalOpen}>
          <DialogContent className="max-w-md bg-card border-border">
            <DialogHeader>
              <DialogTitle className="flex items-center gap-2">
                <MessageSquare className="w-5 h-5 text-emerald-500" />
                WhatsApp CRM - Recuperação
              </DialogTitle>
              <DialogDescription className="font-mono text-[11px]">
                Enviar mensagem para {cartForWa?.customer_name} ({formatPhone(cartForWa?.phone || "")})
              </DialogDescription>
            </DialogHeader>

            <div className="space-y-4 py-4">
              <div className="space-y-1.5">
                <Label className="text-xs font-mono text-muted-foreground">Caixa de Entrada Remetente</Label>
                <Select value={selectedInboxId} onValueChange={setSelectedInboxId}>
                  <SelectTrigger className="bg-secondary/50 border-border">
                    <SelectValue placeholder="Selecione um número" />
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

              <div className="space-y-1.5">
                <Label className="text-xs font-mono text-muted-foreground">Mensagem</Label>
                <Textarea 
                  className="bg-secondary/50 border-border min-h-[120px] resize-none text-sm"
                  value={waMessage}
                  onChange={e => setWaMessage(e.target.value)}
                />
              </div>
            </div>

            <DialogFooter>
              <Button variant="outline" onClick={() => setWaModalOpen(false)}>Cancelar</Button>
              <Button onClick={handleSendWaMessage} disabled={sendingWa} className="gap-2 bg-emerald-600 hover:bg-emerald-700 text-white">
                {sendingWa ? <RefreshCw className="w-4 h-4 animate-spin" /> : <Send className="w-4 h-4" />}
                Enviar Mensagem
              </Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>

        <AbandonedCartAuditPanel carts={filteredCarts} open={auditOpen} onOpenChange={setAuditOpen} />
      </AnimatedPage>
    </div>
  );
};

export default AbandonedCartsPage;
