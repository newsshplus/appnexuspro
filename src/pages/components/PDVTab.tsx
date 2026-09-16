import { useState, useEffect } from "react";
import { Search, ShoppingCart, Plus, Minus, Trash2, Send, CheckCircle, ShieldAlert, Calculator, TrendingUp, MessageCircle, Barcode, AlertTriangle, Loader2 } from "lucide-react";
import { Card } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle, DialogFooter } from "@/components/ui/dialog";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { supabase } from "@/integrations/supabase/client";
import { cn } from "@/lib/utils";

interface Product {
  id: string;
  product_id: string;
  title: string;
  brand: string | null;
  price: number | null;
  sale_price: number | null;
  availability: string | null;
  link: string | null;
  image_link: string | null;
  product_type: string | null;
  gtin: string | null;
}

interface FiscalItem {
  sku: string;
  descricao: string;
  ncm: string | null;
  ipi_percent: number | null;
  valor_vista: number | null;
  valor_prazo: number | null;
  valor_promo_vista: number | null;
  valor_promo_prazo: number | null;
}

interface CartItem {
  product: Product;
  fiscal?: FiscalItem;
  quantity: number;
  customPrice?: number;
}

interface PDVTabProps {
  products: Product[];
  fiscalMap: Map<string, FiscalItem>;
  cart: CartItem[];
  setCart: React.Dispatch<React.SetStateAction<CartItem[]>>;
  customerName: string;
  setCustomerName: (v: string) => void;
  customerEmail: string;
  setCustomerEmail: (v: string) => void;
  customerPhone: string;
  setCustomerPhone: (v: string) => void;
  marginThreshold: number;
  setMarginThreshold: (v: number) => void;
  costBySku: Record<string, number>;
  setCostBySku: (v: Record<string, number> | ((prev: Record<string, number>) => Record<string, number>)) => void;
  loadingCost: Record<string, boolean>;
  setLoadingCost: (v: Record<string, boolean> | ((prev: Record<string, boolean>) => Record<string, boolean>)) => void;
  checkoutLoading: boolean;
  setCheckoutLoading: (v: boolean) => void;
  checkoutResult: { checkout_url?: string; total_value?: number } | null;
  setCheckoutResult: (v: { checkout_url?: string; total_value?: number } | null) => void;
  formatCurrency: (val: number | null) => string;
  parseLocalizedNumber: (value: unknown) => number | null;
  applyVistaDiscount: (prazo: number) => number;
  toast: any;
}

export function PDVTab({
  products,
  fiscalMap,
  cart,
  setCart,
  customerName,
  setCustomerName,
  customerEmail,
  setCustomerEmail,
  customerPhone,
  setCustomerPhone,
  marginThreshold,
  setMarginThreshold,
  costBySku,
  setCostBySku,
  loadingCost,
  setLoadingCost,
  checkoutLoading,
  setCheckoutLoading,
  checkoutResult,
  setCheckoutResult,
  formatCurrency,
  parseLocalizedNumber,
  applyVistaDiscount,
  toast,
}: PDVTabProps) {
  const [searchTerm, setSearchTerm] = useState("");
  const [productSearchResults, setProductSearchResults] = useState<Product[]>([]);
  const [loadingSearch, setLoadingSearch] = useState(false);
  const [riskResult, setRiskResult] = useState<any>(null);
  const [loadingRisk, setLoadingRisk] = useState(false);

  // Modal states para autorização de Desconto
  const [adminAuthOpen, setAdminAuthOpen] = useState(false);
  const [adminEmail, setAdminEmail] = useState("");
  const [adminPassword, setAdminPassword] = useState("");
  const [loadingAuth, setLoadingAuth] = useState(false);
  const [isAuthorized, setIsAuthorized] = useState(false);

  // Modal states para disparo Whatsapp
  const [inboxes, setInboxes] = useState<any[]>([]);
  const [selectedInboxId, setSelectedInboxId] = useState("");
  const [waModalOpen, setWaModalOpen] = useState(false);
  const [waMessage, setWaMessage] = useState("");
  const [sendingWa, setSendingWa] = useState(false);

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

  const calcMargin = (sale: number, cost: number, discountPct: number) => {
    const eff = sale * (1 - discountPct / 100);
    if (eff <= 0) return -100;
    return ((eff - cost) / eff) * 100;
  };

  const getItemPrice = (item: CartItem) => {
    if (item.customPrice !== undefined) return item.customPrice;
    const sale = item.fiscal ? (parseLocalizedNumber(item.fiscal.valor_promo_vista) ?? parseLocalizedNumber(item.product.sale_price) ?? (item.fiscal ? applyVistaDiscount(parseLocalizedNumber(item.fiscal.valor_promo_prazo) ?? parseLocalizedNumber(item.fiscal.valor_prazo) ?? 0) : 0)) : 0;
    return sale || 0;
  };

  const handlePriceChange = (sku: string, newPriceStr: string) => {
    setIsAuthorized(false);
    const newPrice = parseFloat(newPriceStr);
    setCart((prev) =>
      prev.map((item) =>
        item.product.product_id === sku ? { ...item, customPrice: isNaN(newPrice) ? undefined : newPrice } : item
      )
    );
  };

  const marginBlocked = cart.some((item) => {
    const cost = costBySku[item.product.product_id] || 0;
    if (!cost) return false;
    const sale = getItemPrice(item);
    if (!sale) return false;
    return calcMargin(sale, cost, 0) < marginThreshold;
  });

  const totalCartValue = cart.reduce((sum, item) => {
    return sum + getItemPrice(item) * item.quantity;
  }, 0);

  const fetchCost = async (sku: string) => {
    if (!sku) return;
    setLoadingCost((prev) => ({ ...prev, [sku]: true }));
    try {
      const { data, error } = await supabase.functions.invoke("magento-pdv", {
        body: { action: "get_product_cost", sku },
      });
      if (error || data?.error) throw new Error(data?.error || error?.message);
      setCostBySku((prev) => ({ ...prev, [sku]: data.cost || 0 }));
    } catch (e: any) {
      console.error("Erro ao buscar custo:", e);
    } finally {
      setLoadingCost((prev) => ({ ...prev, [sku]: false }));
    }
  };

  const searchProducts = async (term: string) => {
    if (!term.trim()) { setProductSearchResults([]); return; }
    setLoadingSearch(true);
    try {
      const { data, error } = await supabase.functions.invoke("magento-products", {
        body: { search_term: term, pageSize: 20, fetchAll: false },
      });
      if (error || data?.error) throw new Error(data?.error || error?.message);
      setProductSearchResults(data.products || []);
    } catch (e: any) {
      toast({ title: "Erro na busca", description: e.message, variant: "destructive" });
    } finally {
      setLoadingSearch(false);
    }
  };

  const addToCart = (product: Product) => {
    const fiscal = fiscalMap.get(product.product_id.trim().toLowerCase());
    setCart((prev) => {
      const existing = prev.find((item) => item.product.product_id === product.product_id);
      if (existing) {
        return prev.map((item) =>
          item.product.product_id === product.product_id
            ? { ...item, quantity: item.quantity + 1 }
            : item
        );
      }
      return [...prev, { product, fiscal: fiscalMap.get(product.product_id.trim().toLowerCase()), quantity: 1 }];
    });
  };

  const updateQuantity = (sku: string, delta: number) => {
    setCart((prev) =>
      prev
        .map((item) => {
          if (item.product.product_id === sku) {
            const newQty = item.quantity + delta;
            return newQty > 0 ? { ...item, quantity: newQty } : null;
          }
          return item;
        })
        .filter(Boolean) as CartItem[]
    );
  };

  const removeFromCart = (sku: string) => {
    setCart((prev) => prev.filter((item) => item.product.product_id !== sku));
  };

  const handleAuthorize = async () => {
    if (!adminEmail || !adminPassword) {
      toast({ title: "Aviso", description: "Informe e-mail e senha.", variant: "destructive" });
      return;
    }
    setLoadingAuth(true);
    try {
      const currentSession = (await supabase.auth.getSession()).data.session;
      
      const { data, error } = await supabase.auth.signInWithPassword({ email: adminEmail, password: adminPassword });
      if (error) throw error;
      
      const { data: roles, error: rolesError } = await supabase.from("user_roles").select("role").eq("user_id", data.user.id);
      
      // Volta imediatamente para a sessão do vendedor para não deslogar a operação
      if (currentSession) {
        await supabase.auth.setSession({ access_token: currentSession.access_token, refresh_token: currentSession.refresh_token });
      } else {
        await supabase.auth.signOut();
      }

      if (rolesError) throw rolesError;
      const isAdm = roles?.some(r => r.role === "admin");

      if (!isAdm) {
        throw new Error("Usuário não possui privilégios de administrador para conceder desconto.");
      }
      
      setIsAuthorized(true);
      setAdminAuthOpen(false);
      toast({ title: "Desconto Autorizado com Sucesso!", description: "Você já pode prosseguir com o pedido." });
      
      handleSendOrder(true);
    } catch (err: any) {
      toast({ title: "Erro na Autorização", description: err.message, variant: "destructive" });
    } finally {
      setLoadingAuth(false);
    }
  };

  const handleSendOrder = async (overrideAuth = false) => {
    if (cart.length === 0) { toast({ title: "Carrinho vazio", variant: "destructive" }); return; }
    if (marginBlocked && !isAuthorized && !overrideAuth) { 
      setAdminAuthOpen(true);
      return; 
    }
    if (!customerName || (!customerEmail && !customerPhone)) { toast({ title: "Dados do cliente incompletos", variant: "destructive" }); return; }

    setCheckoutLoading(true);
    try {
      const itemsPayload = cart.map((i) => ({ 
        sku: i.product.product_id, 
        quantity: i.quantity, 
        name: i.product.title,
        price: getItemPrice(i)
      }));

      const { data, error } = await supabase.functions.invoke("magento-pdv", {
        body: {
          action: "create_checkout_link",
          items: itemsPayload,
          customer: { name: customerName, email: customerEmail, phone: customerPhone },
          seller_id: (await supabase.auth.getUser()).data.user?.id,
        },
      });
      if (error || data?.error) throw new Error(data?.error || error?.message);
      setCheckoutResult(data);
      toast({ title: "Pedido criado!", description: "Link gerado com o novo desconto validado." });
    } catch (e: any) {
      toast({ title: "Erro no Checkout", description: e.message, variant: "destructive" });
    } finally {
      setCheckoutLoading(false);
    }
  };

  const handleOpenWaModal = () => {
    setWaMessage(`Olá ${customerName}, segue o link para pagamento do seu pedido aprovado (R$ ${totalCartValue.toFixed(2)}): ${checkoutResult?.checkout_url}`);
    setWaModalOpen(true);
  };

  const handleSendWaMessage = async () => {
    if (!selectedInboxId) {
      toast({ title: "Erro", description: "Selecione uma caixa de mensagens interna.", variant: "destructive" });
      return;
    }
    setSendingWa(true);
    try {
      const phone = customerPhone.replace(/\D/g, "");
      const { data, error } = await supabase.functions.invoke("whatsapp-send", {
        body: {
          inbox_id: selectedInboxId,
          contact_phone: phone,
          content: waMessage,
        },
      });
      if (error) throw error;
      toast({ title: "Sucesso", description: "Proposta disparada diretamente pelo CRM interno!" });
      setWaModalOpen(false);
    } catch(e: any) {
      toast({ title: "Erro ao enviar", description: e.message, variant: "destructive" });
    } finally {
      setSendingWa(false);
    }
  };

  return (
    <div className="p-3 sm:p-6 lg:p-8">
      <div className="flex items-center justify-between flex-wrap gap-3 mb-6">
        <div>
          <h1 className="text-2xl font-black flex items-center gap-2"><Send className="h-6 w-6 text-primary" /> PDV / Venda Assistida</h1>
          <p className="text-sm text-muted-foreground">Catálogo em tempo real, montagem de carrinho, margem, antifraude e envio por CRM.</p>
        </div>
        <div className="flex items-center gap-2 bg-muted/40 px-3 py-1.5 rounded-xl border">
          <span className="text-xs font-bold">Margem mínima padrão: {marginThreshold}%</span>
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        {/* Catálogo & Busca */}
        <div className="lg:col-span-2 space-y-4">
          <Card className="p-4">
            <div className="flex gap-2 mb-3">
              <div className="relative flex-1">
                <Search className="absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground" size={16} />
                <Input
                  placeholder="Buscar por Nome ou SKU..."
                  onChange={(e) => setSearchTerm((e.target as HTMLInputElement).value)}
                  onKeyDown={(e) => e.key === 'Enter' && searchProducts((e.target as HTMLInputElement).value)}
                  disabled={loadingSearch}
                  className="pl-9"
                />
              </div>
              <Button onClick={() => searchProducts(searchTerm)} disabled={loadingSearch}>
                {loadingSearch ? 'Buscando...' : 'Buscar'}
              </Button>
            </div>

            {productSearchResults.length > 0 && (
              <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 gap-4 max-h-[500px] overflow-y-auto pr-1">
                {productSearchResults.map((p) => (
                  <Card key={p.product_id} className="p-3 flex flex-col justify-between hover:border-primary/50 transition-colors">
                    <div>
                      {p.image_link ? (
                        <img src={p.image_link} alt={p.title} className="w-full h-32 object-cover rounded-md mb-2 bg-muted" />
                      ) : (
                        <div className="w-full h-32 bg-muted rounded-md mb-2 flex items-center justify-center text-muted-foreground text-xs">Sem Imagem</div>
                      )}
                      <h3 className="font-bold text-sm line-clamp-2">{p.title}</h3>
                      <p className="text-[11px] text-muted-foreground font-mono mt-0.5">SKU: {p.product_id}</p>
                    </div>
                    <div className="mt-3 pt-2 border-t flex items-center justify-between gap-2">
                      <div>
                        <p className="text-sm font-black text-destructive">{p.sale_price ? `R$ ${Number(p.sale_price).toFixed(2)}` : '—'}</p>
                      </div>
                      <Button size="sm" onClick={() => addToCart(p)} className="h-8 gap-1 shrink-0"><Plus size={14} /> Adicionar</Button>
                    </div>
                  </Card>
                ))}
              </div>
            )}
          </Card>

          <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 gap-4 max-h-[500px] overflow-y-auto pr-1">
            {products.slice(0, 20).map((p) => {
              const fiscal = fiscalMap.get(p.product_id.trim().toLowerCase());
              const inStock = p.availability === "in_stock" || p.availability === "in stock";
              const salePrice = parseLocalizedNumber(p.sale_price) ?? 0;
              return (
                <Card key={p.product_id} className="p-3 flex flex-col justify-between hover:border-primary/50 transition-colors">
                  <div>
                    {p.image_link ? (
                      <img src={p.image_link} alt={p.title} className="w-full h-32 object-cover rounded-md mb-2 bg-muted" />
                    ) : (
                      <div className="w-full h-32 bg-muted rounded-md mb-2 flex items-center justify-center text-muted-foreground text-xs">Sem Imagem</div>
                    )}
                    <h3 className="font-bold text-sm line-clamp-2">{p.title}</h3>
                    <p className="text-[11px] text-muted-foreground font-mono mt-0.5">SKU: {p.product_id}</p>
                  </div>
                  <div className="mt-3 pt-2 border-t flex items-center justify-between gap-2">
                    <div>
                      <p className="text-sm font-black text-destructive">R$ {salePrice.toFixed(2)}</p>
                    </div>
                    <Button size="sm" onClick={() => addToCart(p)} className="h-8 gap-1 shrink-0"><Plus size={14} /> Adicionar</Button>
                  </div>
                </Card>
              )
            })}
          </div>
        </div>

        {/* Carrinho & Checkout */}
        <div className="space-y-4">
          <Card className="p-4 space-y-4 flex flex-col justify-between h-[700px]">
            <div>
              <h2 className="text-base font-bold flex items-center gap-2 border-b pb-2">
                <ShoppingCart size={18} /> Carrinho Atual ({cart.reduce((acc, i) => acc + i.quantity, 0)})
              </h2>

              <div className="space-y-3 mt-3 max-h-[300px] overflow-y-auto pr-1">
                {cart.length === 0 ? (
                  <p className="text-xs text-muted-foreground text-center py-6">O carrinho está vazio.</p>
                ) : (
                  cart.map((item) => {
                    const salePrice = getItemPrice(item);
                    const cost = costBySku[item.product.product_id] || 0;
                    const margin = cost ? ((salePrice * (1 - 0) - cost) / salePrice) * 100 : null;
                    const bad = margin !== null && margin < marginThreshold;

                    return (
                      <div key={item.product.product_id} className={`flex items-center justify-between gap-2 border rounded-lg p-2 ${bad ? 'border-red-500/50 bg-red-500/5' : ''}`}>
                        <div className="min-w-0 flex-1">
                          <p className="text-xs font-bold truncate">{item.product.title}</p>
                          <div className="flex items-center gap-1 mt-1">
                            <span className="text-[10px] font-bold text-muted-foreground">R$</span>
                            <Input 
                              type="number" 
                              step="0.01"
                              className="h-6 w-20 text-[10px] py-0 px-1 font-bold" 
                              value={item.customPrice !== undefined ? item.customPrice : salePrice} 
                              onChange={(e) => handlePriceChange(item.product.product_id, e.target.value)} 
                            />
                            <span className="text-[10px] text-muted-foreground">un · {item.product.product_id}</span>
                          </div>
                        </div>
                        <div className="flex items-center gap-1 shrink-0">
                          <button onClick={() => updateQuantity(item.product.product_id, -1)} className="p-1 rounded hover:bg-muted"><Minus size={12} /></button>
                          <span className="text-xs font-bold w-5 text-center">{item.quantity}</span>
                          <button onClick={() => updateQuantity(item.product.product_id, 1)} className="p-1 rounded hover:bg-muted"><Plus size={12} /></button>
                          <button onClick={() => removeFromCart(item.product.product_id)} className="p-1 rounded hover:bg-muted text-destructive"><Trash2 size={12} /></button>
                        </div>
                        <div className={`flex items-center justify-center rounded text-[10px] font-black ${margin === null ? 'bg-muted text-muted-foreground' : bad ? 'bg-red-500 text-white' : 'bg-emerald-500 text-white'}`}>
                          {margin === null ? '—' : `${margin.toFixed(1)}%`}
                        </div>
                      </div>
                    );
                  })
                )}
              </div>
            </div>

            <div className="space-y-3 border-t pt-3">
              <div className="space-y-2">
                <p className="text-xs font-bold text-muted-foreground uppercase tracking-widest">Cliente</p>
                <Input placeholder="Nome Completo" value={customerName} onChange={(e) => setCustomerName(e.target.value)} className="h-8 text-xs" />
                <Input placeholder="E-mail" value={customerEmail} onChange={(e) => setCustomerEmail(e.target.value)} className="h-8 text-xs" />
                <Input placeholder="Telefone / WhatsApp" value={customerPhone} onChange={(e) => setCustomerPhone(e.target.value)} className="h-8 text-xs" />
              </div>

              <div className="rounded-xl border bg-muted/30 p-3 space-y-2">
                <p className="text-[11px] font-black uppercase tracking-widest flex items-center gap-1"><Calculator size={12} /> Descontos e Rentabilidade</p>
                <div className="flex items-center gap-2">
                  <span className="text-xs">Margem Alvo</span>
                  <Input type="number" value={marginThreshold} onChange={(e) => setMarginThreshold(Number(e.target.value) || 0)} className="h-7 w-20 text-xs" />
                  <span className="text-xs">%</span>
                </div>
                {marginBlocked && !isAuthorized && (
                  <p className="text-[10px] text-destructive font-bold">⚠️ Desconto excede limite. Requer autorização do Gerente.</p>
                )}
                {marginBlocked && isAuthorized && (
                  <p className="text-[10px] text-emerald-500 font-bold">✅ Desconto extra autorizado pelo Gerente.</p>
                )}
              </div>

              <div className="flex justify-between items-center pt-2 border-t">
                <span className="text-sm font-bold">Total Geral:</span>
                <span className="text-lg font-black text-primary">R$ {totalCartValue.toFixed(2)}</span>
              </div>

              {checkoutResult ? (
                <div className="p-3 bg-emerald-500/10 border border-emerald-500/30 rounded-xl space-y-2 text-center">
                  <CheckCircle className="mx-auto text-emerald-600" size={24} />
                  <p className="text-xs font-bold text-emerald-700">Pedido Criado e Validado!</p>
                  <a href={checkoutResult.checkout_url} target="_blank" rel="noreferrer" className="text-[10px] text-primary underline block break-all font-mono">{checkoutResult.checkout_url}</a>
                  <div className="grid grid-cols-1 gap-1">
                    <Button size="sm" className="h-8 text-xs gap-1" onClick={handleOpenWaModal}><MessageCircle size={12} /> Disparar Proposta via CRM (Inbox)</Button>
                    <Button size="sm" variant="outline" className="h-8 text-xs" onClick={() => navigator.clipboard.writeText(checkoutResult.checkout_url || '')}>Copiar link do checkout</Button>
                  </div>
                </div>
              ) : (
                <Button onClick={() => { if (cart.length) handleSendOrder(); }} disabled={checkoutLoading || cart.length === 0} className="w-full gap-2">
                  {checkoutLoading ? <><Loader2 className="w-4 h-4 animate-spin" /> Gerando Pedido PDV...</> : <><ShoppingCart size={15} /> Criar Pedido PDV</>}
                </Button>
              )}
            </div>
          </Card>
        </div>
      </div>

      {/* Modal Admin Auth */}
      <Dialog open={adminAuthOpen} onOpenChange={setAdminAuthOpen}>
        <DialogContent className="max-w-sm bg-card border-border">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2 text-destructive">
              <ShieldAlert className="w-5 h-5" /> Autorização de Desconto
            </DialogTitle>
            <DialogDescription className="text-xs">
              O preço editado no carrinho reduz a margem abaixo do limite da empresa ({marginThreshold}%). Um Administrador precisa fornecer as credenciais para autorizar a conclusão do pedido.
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-3 py-3">
            <div className="space-y-1">
              <label className="text-[10px] uppercase font-bold text-muted-foreground">E-mail do Gestor</label>
              <Input type="email" value={adminEmail} onChange={e => setAdminEmail(e.target.value)} />
            </div>
            <div className="space-y-1">
              <label className="text-[10px] uppercase font-bold text-muted-foreground">Senha</label>
              <Input type="password" value={adminPassword} onChange={e => setAdminPassword(e.target.value)} />
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setAdminAuthOpen(false)}>Cancelar</Button>
            <Button variant="destructive" onClick={handleAuthorize} disabled={loadingAuth}>
              {loadingAuth ? <Loader2 className="w-4 h-4 animate-spin" /> : "Aprovar e Liberar Pedido"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Modal WhatsApp CRM */}
      <Dialog open={waModalOpen} onOpenChange={setWaModalOpen}>
        <DialogContent className="max-w-md bg-card border-border">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2 text-emerald-500">
              <MessageCircle className="w-5 h-5" /> Disparo de WhatsApp via CRM
            </DialogTitle>
            <DialogDescription className="text-xs">
              Escolha sua caixa de atendimento interno para mandar a proposta. Todo o histórico será registrado.
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-3 py-3">
            <div className="space-y-1">
              <label className="text-[10px] uppercase font-bold text-muted-foreground">Inbox (Remetente)</label>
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
              <label className="text-[10px] uppercase font-bold text-muted-foreground">Mensagem Dinâmica</label>
              <textarea 
                className="w-full h-24 p-2 text-sm bg-secondary border border-border rounded-md"
                value={waMessage}
                onChange={e => setWaMessage(e.target.value)}
              />
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setWaModalOpen(false)}>Cancelar Disparo</Button>
            <Button onClick={handleSendWaMessage} disabled={sendingWa} className="bg-emerald-600 hover:bg-emerald-700">
              {sendingWa ? <Loader2 className="w-4 h-4 animate-spin mr-2" /> : null}
              {sendingWa ? "Enviando..." : "Disparar Mensagem CRM"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
