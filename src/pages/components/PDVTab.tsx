import { useState, useEffect } from "react";
import { Search, ShoppingCart, Plus, Minus, Trash2, Send, CheckCircle, Calculator, MessageCircle, AlertTriangle, Lock } from "lucide-react";
import { Card } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { supabase } from "@/integrations/supabase/client";
import { createClient } from "@supabase/supabase-js";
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
  discountPct?: number;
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

  // Modal de Autorização de Desconto
  const [authModalOpen, setAuthModalOpen] = useState(false);
  const [authEmail, setAuthEmail] = useState("");
  const [authPassword, setAuthPassword] = useState("");
  const [authLoading, setAuthLoading] = useState(false);
  const [discountApproved, setDiscountApproved] = useState(false);
  const [globalDiscountPct, setGlobalDiscountPct] = useState(0);

  useEffect(() => {
    // Requer nova aprovação se o carrinho mudar de forma substancial ou os descontos mudarem
    setDiscountApproved(false);
  }, [cart, globalDiscountPct, marginThreshold]);

  const getBasePrice = (item: CartItem) => {
    if (item.fiscal) {
      return parseLocalizedNumber(item.fiscal.valor_promo_vista) ?? parseLocalizedNumber(item.product.sale_price) ?? applyVistaDiscount(parseLocalizedNumber(item.fiscal.valor_promo_prazo) ?? parseLocalizedNumber(item.fiscal.valor_prazo) ?? 0);
    }
    return parseLocalizedNumber(item.product.sale_price) ?? 0;
  };

  const getFinalPrice = (item: CartItem) => {
    const base = getBasePrice(item);
    const itemDisc = item.discountPct || 0;
    const globalDisc = globalDiscountPct || 0;
    return base * (1 - itemDisc / 100) * (1 - globalDisc / 100);
  };

  const calcMargin = (sale: number, cost: number, discountPct: number) => {
    const eff = sale * (1 - discountPct / 100);
    if (eff <= 0) return -100;
    return ((eff - cost) / eff) * 100;
  };

  const marginBlocked = cart.some((item) => {
    const cost = costBySku[item.product.product_id] || 0;
    if (!cost) return false;
    const sale = getFinalPrice(item);
    if (!sale) return false;
    return calcMargin(sale, cost, 0) < marginThreshold;
  });

  const totalBaseValue = cart.reduce((sum, item) => sum + (getBasePrice(item) * item.quantity), 0);
  const totalCartValue = cart.reduce((sum, item) => sum + (getFinalPrice(item) * item.quantity), 0);
  const totalDiscountValue = totalBaseValue - totalCartValue;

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
      return [...prev, { product, fiscal: fiscalMap.get(product.product_id.trim().toLowerCase()), quantity: 1, discountPct: 0 }];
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

  const updateItemDiscount = (sku: string, pct: number) => {
    setCart((prev) =>
      prev.map((item) =>
        item.product.product_id === sku ? { ...item, discountPct: pct } : item
      )
    );
  };

  const removeFromCart = (sku: string) => {
    setCart((prev) => prev.filter((item) => item.product.product_id !== sku));
  };

  const handleAuthSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setAuthLoading(true);
    try {
      const tempClient = createClient(
        "https://gonjjnkolsqudazdnqvz.supabase.co",
        "sb_publishable_cWLMdsbysxMg-ObAVvAOeg_yF9ue1GL",
        { auth: { persistSession: false } }
      );
      const { data, error } = await tempClient.auth.signInWithPassword({
        email: authEmail,
        password: authPassword
      });
      if (error) throw new Error("Credenciais inválidas");

      const { data: roles } = await supabase
        .from("user_roles")
        .select("role")
        .eq("user_id", data.user.id);

      const isAdmin = roles?.some(r => r.role === 'admin');
      if (!isAdmin) {
        throw new Error("Usuário não tem privilégios de administrador para liberar descontos.");
      }

      setDiscountApproved(true);
      setAuthModalOpen(false);
      setAuthEmail("");
      setAuthPassword("");
      toast({ title: "Desconto liberado com sucesso!" });
      
      handleSendOrder(true);
    } catch (e: any) {
      toast({ title: "Falha na liberação", description: e.message, variant: "destructive" });
    } finally {
      setAuthLoading(false);
    }
  };

  const handleSendOrder = async (overrideApproved = false) => {
    if (cart.length === 0) { toast({ title: "Carrinho vazio", variant: "destructive" }); return; }
    
    if (marginBlocked && !overrideApproved && !discountApproved) {
      setAuthModalOpen(true);
      return;
    }

    if (!customerName || (!customerEmail && !customerPhone)) { toast({ title: "Dados do cliente incompletos", variant: "destructive" }); return; }

    setCheckoutLoading(true);
    try {
      const { data, error } = await supabase.functions.invoke("magento-pdv", {
        body: {
          action: "create_checkout_link",
          items: cart.map((i) => ({ 
            sku: i.product.product_id, 
            quantity: i.quantity, 
            name: i.product.title,
            custom_price: getFinalPrice(i)
          })),
          customer: { name: customerName, email: customerEmail, phone: customerPhone },
          seller_id: (await supabase.auth.getUser()).data.user?.id,
        },
      });
      if (error || data?.error) throw new Error(data?.error || error?.message);
      setCheckoutResult(data);
      toast({ title: "Pedido criado!", description: "Link gerado e vendedor vinculado." });
    } catch (e: any) {
      toast({ title: "Erro no Checkout", description: e.message, variant: "destructive" });
    } finally {
      setCheckoutLoading(false);
    }
  };

  return (
    <div className="p-3 sm:p-6 lg:p-8">
      <div className="flex items-center justify-between flex-wrap gap-3 mb-6">
        <div>
          <h1 className="text-2xl font-black flex items-center gap-2"><Send className="h-6 w-6 text-primary" /> PDV / Venda Assistida</h1>
          <p className="text-sm text-muted-foreground">Catálogo em tempo real, montagem de carrinho, margem, antifraude e link WhatsApp 1-click.</p>
        </div>
        <div className="flex items-center gap-2 bg-muted/40 px-3 py-1.5 rounded-xl border">
          <span className="text-xs font-bold">Margem mínima: {marginThreshold}%</span>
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
              )}
            )}
          </div>
        </div>

        {/* Carrinho & Checkout */}
        <div className="space-y-4">
          <Card className="p-4 space-y-4 flex flex-col justify-between h-[700px]">
            <div>
              <h2 className="text-base font-bold flex items-center gap-2 border-b pb-2">
                <ShoppingCart size={18} /> Carrinho Atual ({cart.reduce((acc, i) => acc + i.quantity, 0)})
              </h2>

              <div className="space-y-3 mt-3 max-h-[250px] overflow-y-auto pr-1">
                {cart.length === 0 ? (
                  <p className="text-xs text-muted-foreground text-center py-6">O carrinho está vazio.</p>
                ) : (
                  cart.map((item) => {
                    const basePrice = getBasePrice(item);
                    const finalPrice = getFinalPrice(item);
                    const cost = costBySku[item.product.product_id] || 0;
                    const margin = cost ? ((finalPrice - cost) / finalPrice) * 100 : null;
                    const bad = margin !== null && margin < marginThreshold;

                    return (
                      <div key={item.product.product_id} className={`flex items-center justify-between gap-2 border rounded-lg p-2 ${bad ? 'border-red-500/50 bg-red-500/5' : ''}`}>
                        <div className="min-w-0 flex-1">
                          <p className="text-xs font-bold truncate">{item.product.title}</p>
                          <p className="text-[10px] text-muted-foreground">
                            {item.discountPct || globalDiscountPct ? (
                              <span className="line-through mr-1 opacity-70">R$ {basePrice.toFixed(2)}</span>
                            ) : null}
                            R$ {finalPrice.toFixed(2)} un · SKU {item.product.product_id}
                          </p>
                        </div>
                        <div className="flex items-center gap-3 shrink-0">
                          <div className="flex flex-col gap-0.5 items-end">
                            <span className="text-[9px] text-muted-foreground leading-none">Desc.%</span>
                            <Input 
                              type="number" 
                              value={item.discountPct || 0} 
                              onChange={(e) => updateItemDiscount(item.product.product_id, Number(e.target.value))}
                              className="h-6 w-12 text-[10px] px-1 text-center"
                            />
                          </div>
                          <div className="flex items-center gap-1">
                            <button onClick={() => updateQuantity(item.product.product_id, -1)} className="p-1 rounded hover:bg-muted"><Minus size={12} /></button>
                            <span className="text-xs font-bold w-4 text-center">{item.quantity}</span>
                            <button onClick={() => updateQuantity(item.product.product_id, 1)} className="p-1 rounded hover:bg-muted"><Plus size={12} /></button>
                            <button onClick={() => removeFromCart(item.product.product_id)} className="p-1 rounded hover:bg-muted text-destructive ml-1"><Trash2 size={12} /></button>
                          </div>
                        </div>
                        <div className={`flex items-center justify-center rounded text-[10px] font-black px-1.5 py-0.5 ${margin === null ? 'bg-muted text-muted-foreground' : bad ? 'bg-red-500 text-white' : 'bg-emerald-500 text-white'}`}>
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
                <Input placeholder="Nome" value={customerName} onChange={(e) => setCustomerName(e.target.value)} className="h-8 text-xs" />
                <Input placeholder="E-mail" value={customerEmail} onChange={(e) => setCustomerEmail(e.target.value)} className="h-8 text-xs" />
                <Input placeholder="WhatsApp" value={customerPhone} onChange={(e) => setCustomerPhone(e.target.value)} className="h-8 text-xs" />
              </div>

              <div className="rounded-xl border bg-muted/30 p-3 space-y-2">
                <p className="text-[11px] font-black uppercase tracking-widest flex items-center gap-1"><Calculator size={12} /> Trava de margem</p>
                <div className="flex items-center gap-2">
                  <span className="text-xs">Mínima permitida:</span>
                  <Input type="number" value={marginThreshold} onChange={(e) => setMarginThreshold(Number(e.target.value) || 0)} className="h-7 w-16 text-xs" />
                  <span className="text-xs">%</span>
                </div>
                <p className="text-[10px] text-muted-foreground">Checkout exige liberação de Admin se qualquer item ficar abaixo da margem.</p>
              </div>

              <div className="space-y-1.5">
                <div className="flex justify-between items-center text-sm">
                  <span className="text-muted-foreground">Subtotal:</span>
                  <span>R$ {totalBaseValue.toFixed(2)}</span>
                </div>
                <div className="flex justify-between items-center text-sm">
                  <span className="text-muted-foreground">Desconto Global:</span>
                  <div className="flex items-center gap-1">
                    <Input 
                      type="number" 
                      value={globalDiscountPct} 
                      onChange={(e) => setGlobalDiscountPct(Number(e.target.value) || 0)}
                      className="h-7 w-16 text-xs px-1 text-center"
                    />
                    <span className="text-xs">%</span>
                  </div>
                </div>
                {totalDiscountValue > 0 && (
                  <div className="flex justify-between items-center text-sm text-destructive font-bold">
                    <span>Total Descontos:</span>
                    <span>- R$ {totalDiscountValue.toFixed(2)}</span>
                  </div>
                )}
                <div className="flex justify-between items-center pt-2 border-t mt-2">
                  <span className="text-sm font-bold">Total a Pagar:</span>
                  <span className="text-lg font-black text-primary">R$ {totalCartValue.toFixed(2)}</span>
                </div>
              </div>

              {checkoutResult ? (
                <div className="p-3 bg-emerald-500/10 border border-emerald-500/30 rounded-xl space-y-2 text-center">
                  <CheckCircle className="mx-auto text-emerald-600" size={24} />
                  <p className="text-xs font-bold text-emerald-700">Link Gerado!</p>
                  <a href={checkoutResult.checkout_url} target="_blank" rel="noreferrer" className="text-xs text-primary underline block break-all font-mono">{checkoutResult.checkout_url}</a>
                  <div className="grid grid-cols-1 gap-1">
                    <Button size="sm" className="h-8 text-xs gap-1" onClick={() => window.open(`https://api.whatsapp.com/send?phone=${customerPhone.replace(/\D/g, '')}&text=${encodeURIComponent(`Olá ${customerName}, segue o link para pagamento do seu pedido (R$ ${totalCartValue.toFixed(2)}): ${checkoutResult.checkout_url}`)}`)}><MessageCircle size={12} /> Enviar Proposta no WhatsApp (1-click)</Button>
                    <Button size="sm" variant="outline" className="h-8 text-xs" onClick={() => navigator.clipboard.writeText(checkoutResult.checkout_url || '')}>Copiar link</Button>
                  </div>
                </div>
              ) : (
                <Button onClick={() => { if (cart.length) handleSendOrder(); }} disabled={checkoutLoading || cart.length === 0} className={cn("w-full gap-2", discountApproved ? "bg-emerald-600 hover:bg-emerald-700" : "")}>
                  {checkoutLoading ? 'Gerando...' : discountApproved ? <><CheckCircle size={15} /> Liberado - Gerar Checkout</> : <><Send size={15} /> Enviar Proposta no WhatsApp</>}
                </Button>
              )}
            </div>
          </Card>
        </div>
      </div>

      <Dialog open={authModalOpen} onOpenChange={setAuthModalOpen}>
        <DialogContent className="sm:max-w-[425px]">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <Lock className="w-5 h-5 text-destructive" /> Liberação de Desconto
            </DialogTitle>
          </DialogHeader>
          <div className="text-sm text-muted-foreground mb-4">
            A margem de um ou mais itens no carrinho está abaixo do limite permitido de <strong>{marginThreshold}%</strong>. 
            É necessária a senha de um supervisor ou administrador para aprovar e aplicar o desconto no checkout.
          </div>
          <form onSubmit={handleAuthSubmit} className="space-y-4">
            <div className="space-y-2">
              <label className="text-xs font-bold uppercase text-muted-foreground">E-mail do Autorizador</label>
              <Input 
                type="email" 
                required 
                value={authEmail} 
                onChange={e => setAuthEmail(e.target.value)} 
                placeholder="admin@empresa.com"
              />
            </div>
            <div className="space-y-2">
              <label className="text-xs font-bold uppercase text-muted-foreground">Senha</label>
              <Input 
                type="password" 
                required 
                value={authPassword} 
                onChange={e => setAuthPassword(e.target.value)} 
                placeholder="••••••••"
              />
            </div>
            <div className="flex justify-end gap-2 pt-4">
              <Button type="button" variant="outline" onClick={() => setAuthModalOpen(false)}>Cancelar</Button>
              <Button type="submit" disabled={authLoading}>
                {authLoading ? "Validando..." : "Autorizar Desconto"}
              </Button>
            </div>
          </form>
        </DialogContent>
      </Dialog>
    </div>
  );
}
