import { useState, useEffect, useRef } from "react";
import { Search, ShoppingCart, Plus, Minus, Trash2, Send, CheckCircle, ShieldAlert, Calculator, TrendingUp, MessageCircle, Barcode, AlertTriangle, Truck, DollarSign, Tag, UserCheck, Loader2, ExternalLink } from "lucide-react";
import { Card } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { supabase } from "@/integrations/supabase/client";
import { cn } from "@/lib/utils";
import { PDVDiscountAuthDialog } from "@/components/PDVDiscountAuthDialog";
import { WhatsAppSendModal } from "@/components/WhatsAppSendModal";
import { PDVDiscountApprovalDialog, BlockedItem } from "@/components/PDVDiscountApprovalDialog";
import { useAuth } from "@/hooks/useAuth";
import PdvCartSuggestions from "@/components/PdvCartSuggestions";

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
  inactive?: boolean;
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

/** Converte para número aceitando string pt-BR e null. */
function toNumber(value: unknown): number | null {
  if (value === null || value === undefined || value === "") return null;
  if (typeof value === "number") return Number.isFinite(value) ? value : null;
  if (typeof value === "string") {
    const normalized = value.replace(/\./g, "").replace(",", ".").replace(/[^\d.-]/g, "");
    const n = parseFloat(normalized);
    return Number.isFinite(n) ? n : null;
  }
  return null;
}

/**
 * A Edge Function `magento-products` usa o contrato do Magento
 * (`sku`, `name`, `price`, `effective_price`, `url`) e o PDV usa o contrato
 * interno do app (`product_id`, `title`, `sale_price`, `image_link`).
 * Esta funcao traduz um no outro — sem ela os cards renderizam todos os
 * campos como vazio.
 */
const adaptMagentoProduct = (raw: any, storeBaseUrl: string, feedImage?: string | null): Product => {
  const sku = String(raw?.sku ?? raw?.product_id ?? "").trim();
  const title = String(raw?.name ?? raw?.title ?? "").trim() || "Sem nome";
  const price = toNumber(raw?.price);
  const effective = toNumber(raw?.effective_price);
  const special = toNumber(raw?.special_price);
  const isPromo = raw?.special_active === true || (special != null && special > 0);
  const salePrice = toNumber(
    isPromo && special != null ? special : effective != null ? effective : price
  );

  // O `url` devolvido pela edge já traz o host da loja
  // (`https://loja/rest/...`), então ele serve de base para a imagem.
  const link = raw?.url ? String(raw.url) : null;

  // Constrói base robusta: usa storeBaseUrl da edge, ou deriva do link do produto,
  // ou usa o host padrão do Magento configurado no env.
  const magentoBaseFromEnv = import.meta.env.VITE_MAGENTO_URL || "";
  const base = storeBaseUrl
    || (link ? link.replace(/\/rest\/?$/, "") : "")
    || magentoBaseFromEnv
    || "";

  // Imagem: prioriza atributos reais do Magento; se não houver, usa fallback SKU.
  const imageUrl = feedImage
    || raw?.image_url
    || raw?.small_image
    || raw?.thumbnail
    || (sku && base ? `${base}/media/catalog/product/cache/300x300/${encodeURIComponent(sku)}.jpg` : null);

  return {
    id: String(raw?.id ?? sku),
    product_id: sku,
    title,
    brand: null,
    price,
    sale_price: salePrice,
    availability: raw?.is_in_stock === true ? "in_stock" : "out_of_stock",
    link,
    image_link: imageUrl,
    product_type: null,
    gtin: null,
    // Magento: status 1 = ativo, 2 = desativado.
    inactive: raw?.is_disabled === true || (raw?.status != null && Number(raw.status) === 2),
  };
};

/** Telefone BR com DDI (a API do WhatsApp exige 55 + DDD + número). */
function toBrPhone(raw: string): string {
  const d = (raw || "").replace(/\D/g, "").replace(/^0+/, "");
  return d.length === 10 || d.length === 11 ? `55${d}` : d;
}

/** URL da imagem do catálogo a partir do SKU (padrão do Magento). */
function buildProductImageUrl(sku: string, storeBaseUrl: string): string | null {
  if (!sku) return null;
  const base = (storeBaseUrl || "").replace(/\/rest\/?$/, "").replace(/\/$/, "");
  if (!base) return null;
  return `${base}/media/catalog/product/cache/300x300/${encodeURIComponent(sku)}.jpg`;
}

interface CartItem {
  product: Product;
  fiscal?: FiscalItem;
  quantity: number;
  discountPct: number;
  shippingValue: number;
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
  // Estado persistido na sessão: se a tela remontar (ex.: sincronização em segundo plano), nada é perdido.
  const usePersist = <T,>(key: string, initial: T) => {
    const [v, setV] = useState<T>(() => { try { const r = sessionStorage.getItem(`pdvtab_${key}`); return r ? JSON.parse(r) : initial; } catch { return initial; } });
    useEffect(() => { try { sessionStorage.setItem(`pdvtab_${key}`, JSON.stringify(v)); } catch { /* cota */ } }, [key, v]);
    return [v, setV] as const;
  };
  const [searchTerm, setSearchTerm] = usePersist("search", "");
  const [productSearchResults, setProductSearchResults] = usePersist<Product[]>("results", []);
  const [loadingSearch, setLoadingSearch] = useState(false);
  const [riskResult, setRiskResult] = useState<any>(null);
  const [loadingRisk, setLoadingRisk] = useState(false);
  const [authDialogOpen, setAuthDialogOpen] = useState(false);
  const { isAdmin, user: authUser } = useAuth();
  const sellerName = (authUser?.user_metadata as any)?.full_name || authUser?.email || "Vendedor";
  // Liberação concedida (por solicitação ao admin ou PIN): % máximo liberado por SKU, válida p/ a forma de pagamento aprovada.
  const [approval, setApproval] = usePersist<{ requestId?: string; pinAuthId?: string; map: Record<string, number>; paymentMode: string } | null>("approval", null);
  const [approvalDialogOpen, setApprovalDialogOpen] = useState(false);
  const [globalShipping, setGlobalShipping] = useState<string>("");
  const [shippingMethod, setShippingMethod] = useState<string>("correios");
  // Customer search state
  const [loadingCustomerSearch, setLoadingCustomerSearch] = useState(false);
  // Forma de pagamento: à vista = preço Magento (ou especial) -10%; a prazo = preço cheio.
  const [paymentMode, setPaymentMode] = useState<"vista" | "prazo">(
    () => (sessionStorage.getItem("pdv_payment_mode") as "vista" | "prazo") || "vista"
  );
  const [sellerCoupon, setSellerCoupon] = useState<string>(() => localStorage.getItem("pdv_seller_coupon") || "");
  const [orderNotes, setOrderNotes] = useState<string>("");
  const [waModalOpen, setWaModalOpen] = useState(false);
  const [bulkDiscount, setBulkDiscount] = useState<string>("");
  // Desconto máximo por item sem autorização de admin (configurável em system_settings.pdv_max_discount_percent).
  const [maxDiscount, setMaxDiscount] = useState<number>(2);
  useEffect(() => {
    (supabase as any).rpc("get_pdv_max_discount")
      .then(({ data }: any) => { const n = Number(data); if (data != null && Number.isFinite(n) && n >= 0) setMaxDiscount(n); });
  }, []);
  // A lista inicial vem do feed (sem status): consulta no Magento quais SKUs exibidos estão desativados.
  const [inactiveSkus, setInactiveSkus] = useState<Set<string>>(new Set());
  const checkedSkusRef = useRef<Set<string>>(new Set());
  const skuKey = products.slice(0, 20).map((x) => x.product_id ?? "").join("|");
  useEffect(() => {
    const skus = products.slice(0, 20).map((x) => String(x.product_id ?? "").trim()).filter((x) => x && !checkedSkusRef.current.has(x));
    if (!skus.length) return;
    skus.forEach((x) => checkedSkusRef.current.add(x));
    supabase.functions.invoke("magento-products", { body: { sku_list: skus, pageSize: 50, fetchAll: false } })
      .then(({ data }) => {
        const off = (Array.isArray(data?.products) ? data.products : []).filter((x: any) => x?.is_disabled === true || Number(x?.status) === 2).map((x: any) => String(x.sku).trim().toLowerCase());
        if (off.length) setInactiveSkus((prev) => new Set([...prev, ...off]));
      })
      .catch(() => { skus.forEach((x) => checkedSkusRef.current.delete(x)); });
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [skuKey]);
  const isInactive = (x: Product) => !!x.inactive || inactiveSkus.has(String(x.product_id ?? "").trim().toLowerCase());
  useEffect(() => { sessionStorage.setItem("pdv_payment_mode", paymentMode); }, [paymentMode]);
  useEffect(() => { localStorage.setItem("pdv_seller_coupon", sellerCoupon); }, [sellerCoupon]);

  const feedImageBySku = (() => {
    const m = new Map<string, string>();
    for (const p of products) if (p.image_link) m.set(p.product_id.trim().toLowerCase(), p.image_link);
    return m;
  })();
  const handleImgError = (e: React.SyntheticEvent<HTMLImageElement>, sku: string) => {
    const img = e.currentTarget;
    const feed = feedImageBySku.get(sku.trim().toLowerCase());
    if (feed && img.src !== feed) { img.src = feed; return; }
    img.style.display = "none";
  };
  const fullPrice = (p: Product) => parseLocalizedNumber(p.sale_price) ?? parseLocalizedNumber(p.price) ?? 0;
  const vistaPrice = (p: Product) => applyVistaDiscount(fullPrice(p));
  const [customerFound, setCustomerFound] = usePersist("cfound", false);
  const [customerAddress, setCustomerAddress] = usePersist<string | null>("caddr", null);
  const [customerId, setCustomerId] = usePersist<number | null>("cid", null);
  const [customerOrders, setCustomerOrders] = usePersist<any[]>("corders", []);
  const [customerStats, setCustomerStats] = usePersist<{ orders_count: number; total_spent: number; last_order_at: string | null } | null>("cstats", null);
  const [customerAddrData, setCustomerAddrData] = usePersist<any | null>("caddrdata", null);
  const [customerRegistered, setCustomerRegistered] = usePersist("creg", true);
  const [lookupError, setLookupError] = useState<string | null>(null);
  const [diagSteps, setDiagSteps] = useState<{ name: string; ok: boolean; message: string }[] | null>(null);
  const runDiagnose = async () => {
    setDiagSteps([{ name: "Executando...", ok: true, message: "" }]);
    try {
      const { data, error } = await supabase.functions.invoke("magento-pdv", { body: { action: "diagnose", email: customerEmail } });
      if (error) {
        let detail = error.message;
        try { const b = await (error as any).context?.json?.(); if (b?.error) detail = b.error; } catch { /* sem corpo */ }
        setDiagSteps([{ name: "Função magento-pdv", ok: false, message: String(detail).includes("desconhecida") ? "Versão antiga publicada no servidor: publique a função magento-pdv atualizada." : detail }]);
        return;
      }
      setDiagSteps(data?.steps || []);
    } catch (e: any) { setDiagSteps([{ name: "Função magento-pdv", ok: false, message: e.message }]); }
  };
  const [loadingHistory, setLoadingHistory] = useState(false);
  const loadCustomerHistory = async (email: string, id?: number | null) => {
    setLoadingHistory(true);
    try {
      const { data } = await supabase.functions.invoke("magento-pdv", { body: { action: "customer_history", customer_email: email, customer_id: id ?? undefined } });
      setCustomerOrders(Array.isArray(data?.orders) ? data.orders : []);
    } catch { setCustomerOrders([]); } finally { setLoadingHistory(false); }
  };

  // Buscar cliente no Magento 2 por e-mail
  const searchCustomerByEmail = async (rawEmail: string) => {
    const email = rawEmail.trim();
    if (!email) {
      toast({ title: "Informe o e-mail", description: "Digite um e-mail para consultar o cliente.", variant: "destructive" });
      return;
    }
    // Validação rápida evita chamada à edge para entrada obviamente inválida.
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      toast({ title: "E-mail inválido", description: "Confira o endereço digitado.", variant: "destructive" });
      return;
    }

    setLoadingCustomerSearch(true);
    setLookupError(null);
    try {
      const { data, error } = await supabase.functions.invoke("magento-pdv", {
        body: { action: "search_customer_by_email", email },
      });
      if (error) {
        let detail = error.message;
        try { const b = await (error as any).context?.json?.(); if (b?.error) detail = b.error; } catch { /* corpo indisponível */ }
        if (String(detail).includes("Ação desconhecida")) {
          throw new Error("O servidor da loja está com uma versão antiga do sistema. É preciso publicar a atualização no servidor para a busca de cliente funcionar.");
        }
        throw new Error(detail);
      }
      if (data?.error) {
        if (String(data.error).includes("Ação desconhecida")) {
          throw new Error("O servidor da loja está com uma versão antiga do sistema. É preciso publicar a atualização no servidor para a busca de cliente funcionar.");
        }
        throw new Error(data.error);
      }

      if (data?.found && data?.customer) {
        const c = data.customer;
        const fullName = `${c.firstname || ""} ${c.lastname || ""}`.trim();
        if (fullName) setCustomerName(fullName);
        setCustomerRegistered(data.registered !== false);
        setCustomerStats(data.stats || null);
        // A busca já devolve os pedidos; não precisa de nova chamada.
        setCustomerOrders(Array.isArray(data.orders) ? data.orders : []);

        setCustomerEmail(c.email || email);
        if (c.telephone) setCustomerPhone(c.telephone);
        setCustomerId(c.id != null && Number.isFinite(Number(c.id)) ? Number(c.id) : null);

        // Endereço do Magento alimenta o checkout; guardamos para exibir.
        const addr = c.billing_address || c.shipping_address;
        setCustomerAddrData(addr || null);
        setCustomerAddress(
          addr
            ? [
                addr.street,
                `${addr.city || ""}${addr.region ? `/${addr.region}` : ""}`,
                addr.postcode ? `CEP ${addr.postcode}` : "",
                addr.country_id,
                addr.telephone ? `Tel ${addr.telephone}` : "",
              ].filter(Boolean).join(", ")
            : null
        );

        setCustomerFound(true);
        if (!Array.isArray(data.orders)) loadCustomerHistory(c.email || email, c.id != null ? Number(c.id) : null);
        // Aplica 2% de desconto automático em todos os items do carrinho quando cliente está cadastrado
        if (data.orders_error) toast({ title: "Histórico indisponível", description: data.orders_error, variant: "destructive" });
        toast({
          title: "Cliente encontrado",
          description: `${data.registered === false ? "Sem cadastro no site — dados do último pedido" : "Cadastro do Magento 2"}${addr ? ", com endereço" : ", sem endereço"}${data.stats?.orders_count ? ` · ${data.stats.orders_count} pedido(s)` : ""}.`,
        });
      } else {
        setCustomerFound(false);
        setCustomerAddress(null);
        setCustomerId(null);
        setLookupError("Nenhum cadastro nem pedido encontrado para este e-mail. Se o cliente existe, confira a digitação ou rode o diagnóstico.");
        // Remove o desconto automático de 2% se estava aplicado
        toast({
          title: "Cliente não encontrado",
          description: "E-mail não cadastrado no Magento 2. O cliente pode se cadastrar via link rápido.",
          variant: "destructive",
        });
      }
    } catch (e: any) {
      setCustomerFound(false);
      setCustomerAddress(null);
      setCustomerId(null);
      console.error("[PDV] busca de cliente por e-mail falhou:", e);
      setLookupError(e.message);
      toast({ title: "Erro na busca", description: e.message, variant: "destructive" });
    } finally {
      setLoadingCustomerSearch(false);
    }
  };

  const calcMargin = (sale: number, cost: number, discountPct: number) => {
    const eff = sale * (1 - discountPct / 100);
    if (eff <= 0) return -100;
    return ((eff - cost) / eff) * 100;
  };

  const getItemSalePrice = (item: CartItem): number => {
    // Base: preço do Magento (já considera preço especial ativo).
    let base = fullPrice(item.product);
    if (!base && item.fiscal) {
      base = parseLocalizedNumber(item.fiscal.valor_promo_prazo) ?? parseLocalizedNumber(item.fiscal.valor_prazo) ?? 0;
    }
    return paymentMode === "vista" ? applyVistaDiscount(base) : base;
  };

  // Teto efetivo por item: o definido pelo admin; cliente cadastrado mantém os 2% automáticos.
  const discountCap = maxDiscount;
  const itemMargin = (item: CartItem): number | null => {
    const cost = costBySku[item.product.product_id] || 0;
    const sale = getItemSalePrice(item);
    return cost && sale ? calcMargin(sale, cost, item.discountPct || 0) : null;
  };
  // Itens que exigem liberação: desconto acima do teto ou margem abaixo do mínimo.
  const blockedItems: BlockedItem[] = isAdmin ? [] : cart.flatMap((item) => {
    const m = itemMargin(item);
    const overDiscount = (item.discountPct || 0) > discountCap;
    const lowMargin = m !== null && m < marginThreshold;
    if (!overDiscount && !lowMargin) return [];
    return [{
      sku: item.product.product_id, name: item.product.title, quantity: item.quantity,
      unit_price: getItemSalePrice(item), discount_pct: item.discountPct || 0, margin_pct: m,
      reason: overDiscount ? "desconto" : "margem",
    } as BlockedItem];
  });
  const isCovered = (b: BlockedItem) =>
    !!approval && approval.paymentMode === paymentMode && approval.map[b.sku] !== undefined && b.discount_pct <= approval.map[b.sku] + 0.001;
  const pendingApproval = blockedItems.filter((b) => !isCovered(b));
  const needsAuth = pendingApproval.length > 0;
  const discountAuthorized = blockedItems.length > 0 && !needsAuth;
  // Carrinho zerado ("nova proposta"): descarta liberação anterior.
  useEffect(() => { if (cart.length === 0 && approval) { setApproval(null); try { sessionStorage.removeItem("pdv_pending_request"); } catch { /* ignore */ } } }, [cart.length]);
  const marginBlocked = blockedItems.some((b) => b.reason === "margem");

  const applyBulkDiscount = () => {
    const pct = Math.max(0, Math.min(100, parseFloat(bulkDiscount.replace(",", ".")) || 0));
    setCart((prev) => prev.map((item) => ({ ...item, discountPct: pct })));
    toast({ title: "Desconto aplicado", description: `${pct}% em todos os itens${pct > maxDiscount ? ` (acima do seu teto de ${discountCap}% — exige liberação do admin)` : ""}.` });
  };

  const subtotalCart = cart.reduce((sum, item) => {
    const sale = getItemSalePrice(item);
    const discounted = sale * (1 - (item.discountPct || 0) / 100);
    return sum + discounted * item.quantity;
  }, 0);

  const totalShipping = cart.reduce((sum, item) => sum + (item.shippingValue || 0), 0) + (parseFloat(globalShipping) || 0);

  const totalDiscountValue = cart.reduce((sum, item) => {
    const sale = getItemSalePrice(item);
    const discountVal = sale * ((item.discountPct || 0) / 100) * item.quantity;
    return sum + discountVal;
  }, 0);

  const totalCartValue = subtotalCart + totalShipping;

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
    const trimmed = term.trim();
    if (!trimmed) { setProductSearchResults([]); return; }
    setLoadingSearch(true);
    try {
      const { data, error } = await supabase.functions.invoke("magento-products", {
        body: { search_term: trimmed, pageSize: 20, fetchAll: false },
      });
      if (error) throw new Error(error.message);
      if (data?.error) throw new Error(data.error);

      // A edge devolve o contrato do Magento; traduz para o do PDV.
      const rawProducts: any[] = Array.isArray(data?.products)
        ? data.products
        : Array.isArray(data?.items) ? data.items : [];

      const storeBase = typeof data?.store_base_url === "string" ? data.store_base_url : "";

      const adapted = rawProducts
        .map((p: any) => adaptMagentoProduct(p, storeBase, feedImageBySku.get(String(p?.sku ?? "").trim().toLowerCase())))
        .filter((p: Product) => p.product_id !== "");

      setProductSearchResults(adapted);

      // Leitor de código de barras / SKU digitado exato: adiciona direto ao carrinho.
      const exact = adapted.filter((p: Product) => p.product_id.toLowerCase() === trimmed.toLowerCase());
      if (exact.length === 1 && adapted.length >= 1 && !exact[0].inactive) {
        addToCart(exact[0]);
        fetchCost(exact[0].product_id);
        setSearchTerm("");
        toast({ title: "Adicionado ao carrinho", description: exact[0].title });
      }

      if (adapted.length === 0) {
        // Alimenta a aba "Buscas sem resultado". Opcional: nunca atrapalha a venda. E-mail, CPF e telefone não são gravados.
        const miss = trimmed.toLowerCase().slice(0, 80);
        if (miss.length >= 3 && !/@|\d{9,}/.test(miss.replace(/[\s().-]/g, ""))) void (supabase as any).from("catalog_search_misses").insert({ term: miss, source: "pdv" }).then(() => undefined, () => undefined);
        toast({
          title: "Nenhum produto encontrado",
          description: `Nada corresponde a "${trimmed}". Tente outro termo ou parte do SKU.`,
        });
      }
    } catch (e: any) {
      toast({ title: "Erro na busca", description: e.message, variant: "destructive" });
    } finally {
      setLoadingSearch(false);
    }
  };

  const addToCart = (product: Product) => {
    if (isInactive(product)) {
      toast({ title: "Produto inativado", description: `${product.product_id} está desativado e não pode ser vendido.`, variant: "destructive" });
      return;
    }
    setCart((prev) => {
      const existing = prev.find((item) => item.product.product_id === product.product_id);
      if (existing) {
        return prev.map((item) =>
          item.product.product_id === product.product_id
            ? { ...item, quantity: item.quantity + 1 }
            : item
        );
      }
      return [...prev, { product, fiscal: fiscalMap.get(product.product_id.trim().toLowerCase()), quantity: 1, discountPct: 0, shippingValue: 0 }];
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
        item.product.product_id === sku ? { ...item, discountPct: Math.max(0, Math.min(100, pct)) } : item
      )
    );
  };

  const updateItemShipping = (sku: string, value: number) => {
    setCart((prev) =>
      prev.map((item) =>
        item.product.product_id === sku ? { ...item, shippingValue: Math.max(0, value) } : item
      )
    );
  };

  const removeFromCart = (sku: string) => {
    setCart((prev) => prev.filter((item) => item.product.product_id !== sku));
  };

  const buildProposalText = (link?: string | null, appliedCode?: string | null) => {
    const lines = cart.map((i) => {
      const unit = getItemSalePrice(i) * (1 - (i.discountPct || 0) / 100);
      return `• ${i.quantity}x ${i.product.title} (SKU ${i.product.product_id}) — R$ ${(unit * i.quantity).toFixed(2)}${i.product.link ? `\n  ${i.product.link}` : ""}`;
    });
    return [
      `Olá ${customerName}, segue sua proposta (${paymentMode === "vista" ? "à vista, 10% off" : "a prazo"}):`,
      ...lines,
      totalShipping > 0 ? `Frete: R$ ${totalShipping.toFixed(2)}` : "",
      `Total: R$ ${totalCartValue.toFixed(2)}`,
      appliedCode && appliedCode.toUpperCase() !== sellerCoupon.trim().toUpperCase()
        ? `Desconto combinado já aplicado no carrinho pelo cupom ${appliedCode} (válido por 7 dias, uso único).`
        : sellerCoupon ? `Cupom do consultor: ${sellerCoupon.toUpperCase()} (informe no campo de cupom/comentários do pedido)` : "",
      link ? `Finalize aqui: ${link}` : "",
    ].filter(Boolean).join("\n");
  };

  const handleSendOrder = async () => {
    if (cart.length === 0) { toast({ title: "Carrinho vazio", variant: "destructive" }); return; }
    if (needsAuth) {
      toast({
        title: pendingApproval.some((b) => b.reason === "margem") ? "Trava de margem" : "Desconto acima do teto",
        description: `Peça a liberação do administrador (teto ${discountCap}%, margem mínima ${marginThreshold}%).`,
        variant: "destructive",
      });
      return;
    }
    if (customerPhone && customerPhone.replace(/\D/g, "").length < 10) {
      toast({ title: "WhatsApp inválido", description: "Informe DDD + número (ex.: 11 99999-8888).", variant: "destructive" });
      return;
    }
    if (!customerEmail && !customerPhone) { toast({ title: "Dados do cliente incompletos", description: "Informe e-mail ou WhatsApp do cliente.", variant: "destructive" }); return; }
    if (!customerName) setCustomerName(customerEmail ? customerEmail.split("@")[0] : "Cliente");

    setCheckoutLoading(true);
    const user = (await supabase.auth.getUser()).data.user;
    const sellerLabel = (user?.user_metadata as any)?.full_name || user?.email || "";
    try {
      const { data, error } = await supabase.functions.invoke("magento-pdv", {
        body: {
          action: "create_checkout_link",
          items: cart.map((i) => ({
            sku: i.product.product_id,
            quantity: i.quantity,
            name: i.product.title,
            unit_price: getItemSalePrice(i),
            discount_percent: i.discountPct || 0,
            shipping_value: i.shippingValue || 0,
          })),
          customer: {
            name: customerName || (customerEmail ? customerEmail.split("@")[0] : "Cliente"),
            email: customerEmail,
            phone: customerPhone,
            customer_id: customerId,
            address: customerAddress,
            address_data: customerAddrData,
          },
          seller_id: user?.id,
          seller_name: sellerLabel,
          seller_coupon: sellerCoupon.trim() || null,
          source: "pdv",
          discount_approval_id: approval?.requestId ?? null,
          pin_authorization_id: approval?.pinAuthId ?? null,
          payment_mode: paymentMode,
          notes: orderNotes.trim() || null,
          shipping: { method: shippingMethod, total: totalShipping },
          totals: {
            subtotal: subtotalCart,
            discount: totalDiscountValue,
            shipping: totalShipping,
            grand_total: totalCartValue,
          },
        },
      });
      if (error || data?.error) {
        let detail: string = data?.error || error?.message || "erro desconhecido";
        try {
          const ctx = (error as any)?.context;
          if (ctx && typeof ctx.json === "function") { const j = await ctx.json(); if (j?.error) detail = String(j.error); }
        } catch { /* mantém a mensagem genérica */ }
        throw new Error(detail);
      }
      setCheckoutResult({ ...data, proposal_text: buildProposalText(data?.checkout_url, data?.applied_coupon_code) } as any);
      toast({
        title: "Proposta gerada!",
        description: data?.coupon_applied ? `Link criado e cupom ${sellerCoupon.toUpperCase()} aplicado.` : "Link gerado e vendedor vinculado.",
      });
      if (data?.warnings?.length) console.warn("[PDV] avisos:", data.warnings);
    } catch (e: any) {
      // Sem link do Magento: ainda gera a proposta para WhatsApp com links dos produtos e cupom.
      setCheckoutResult({ checkout_url: "", total_value: totalCartValue, proposal_text: buildProposalText(null), link_error: e.message } as any);
      toast({ title: "Link do Magento indisponível", description: `Proposta gerada sem link de checkout. ${e.message}`, variant: "destructive" });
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
                  value={searchTerm}
                  onChange={(e) => setSearchTerm(e.target.value)}
                  onKeyDown={(e) => e.key === 'Enter' && searchProducts(searchTerm)}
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
                      <div className={`relative w-full h-32 bg-muted rounded-md mb-2 flex items-center justify-center text-muted-foreground text-xs overflow-hidden ${isInactive(p) ? "opacity-60" : ""}`}>
                        {isInactive(p) && <div className="absolute inset-0 z-10 flex items-center justify-center bg-background/40"><span className="-rotate-12 border-4 border-red-600 text-red-600 bg-white/90 font-black text-xl px-3 py-0.5 rounded uppercase tracking-wider">Inativado</span></div>}
                        {p.image_link ? (
                          <img src={p.image_link} alt={p.title} loading="lazy" onError={(e) => handleImgError(e, p.product_id)} className="w-full h-full object-contain" />
                        ) : "Sem Imagem"}
                      </div>
                      <h3 className="font-bold text-sm line-clamp-2">{p.title}</h3>
                      <p className="text-[11px] text-muted-foreground font-mono mt-0.5">SKU: {p.product_id}</p>
                    </div>
                    <div className="mt-3 pt-2 border-t flex items-center justify-between gap-2">
                      <div>
                        <p className="text-sm font-black text-destructive">R$ {vistaPrice(p).toFixed(2)} <span className="text-[9px] font-normal text-muted-foreground">à vista</span></p>
                        <p className="text-[10px] text-muted-foreground">R$ {fullPrice(p).toFixed(2)} a prazo</p>
                      </div>
                      <Button size="sm" onClick={() => { addToCart(p); if (costBySku[p.product_id] === undefined) fetchCost(p.product_id); }} className="h-8 gap-1 shrink-0" disabled={!p.product_id || isInactive(p)}>
                        <Plus size={14} /> Adicionar
                      </Button>
                    </div>
                  </Card>
                ))}
              </div>
            )}
          </Card>

          <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 gap-4 max-h-[500px] overflow-y-auto pr-1">
            {products.slice(0, 20).map((p) => {
              return (
                <Card key={p.product_id} className="p-3 flex flex-col justify-between hover:border-primary/50 transition-colors">
                  <div>
                    <div className={`relative w-full h-32 bg-muted rounded-md mb-2 flex items-center justify-center text-muted-foreground text-xs overflow-hidden ${isInactive(p) ? "opacity-60" : ""}`}>
                        {isInactive(p) && <div className="absolute inset-0 z-10 flex items-center justify-center bg-background/40"><span className="-rotate-12 border-4 border-red-600 text-red-600 bg-white/90 font-black text-xl px-3 py-0.5 rounded uppercase tracking-wider">Inativado</span></div>}
                      {p.image_link ? (
                        <img src={p.image_link} alt={p.title} loading="lazy" onError={(e) => handleImgError(e, p.product_id)} className="w-full h-full object-contain" />
                      ) : "Sem Imagem"}
                    </div>
                    <h3 className="font-bold text-sm line-clamp-2">{p.title}</h3>
                    <p className="text-[11px] text-muted-foreground font-mono mt-0.5">SKU: {p.product_id}</p>
                  </div>
                  <div className="mt-3 pt-2 border-t flex items-center justify-between gap-2">
                    <div>
                      <p className="text-sm font-black text-destructive">R$ {vistaPrice(p).toFixed(2)} <span className="text-[9px] font-normal text-muted-foreground">à vista</span></p>
                      <p className="text-[10px] text-muted-foreground">R$ {fullPrice(p).toFixed(2)} a prazo</p>
                    </div>
                    <Button size="sm" onClick={() => { addToCart(p); if (costBySku[p.product_id] === undefined) fetchCost(p.product_id); }} className="h-8 gap-1 shrink-0" disabled={isInactive(p)}><Plus size={14} /> {isInactive(p) ? "Inativo" : "Adicionar"}</Button>
                  </div>
                </Card>
              );
            })}
          </div>
        </div>

        {/* Carrinho & Checkout */}
        <div className="space-y-4">
          <Card className="p-4 space-y-4 flex flex-col justify-between">
            <div>
              <h2 className="text-base font-bold flex items-center gap-2 border-b pb-2">
                <ShoppingCart size={18} /> Carrinho Atual ({cart.reduce((acc, i) => acc + i.quantity, 0)})
              </h2>

              <div className="space-y-3 mt-3 max-h-[350px] overflow-y-auto pr-1">
                {cart.length === 0 ? (
                  <p className="text-xs text-muted-foreground text-center py-6">O carrinho está vazio.</p>
                ) : (
                  cart.map((item) => {
                    const salePrice = getItemSalePrice(item);
                    const cost = costBySku[item.product.product_id] || 0;
                    const effectivePrice = salePrice * (1 - (item.discountPct || 0) / 100);
                    const margin = cost ? ((effectivePrice - cost) / effectivePrice) * 100 : null;
                    const bad = margin !== null && margin < marginThreshold;

                    return (
                      <div key={item.product.product_id} className={`border rounded-lg p-2.5 space-y-2 ${bad ? 'border-red-500/50 bg-red-500/5' : ''}`}>
                        <div className="flex items-center justify-between gap-2">
                          <div className="min-w-0 flex-1">
                            <p className="text-xs font-bold truncate">{item.product.title}</p>
                            <p className="text-[10px] text-muted-foreground">SKU {item.product.product_id}</p>
                          </div>
                          <div className="flex items-center gap-1 shrink-0">
                            <button onClick={() => updateQuantity(item.product.product_id, -1)} className="p-1 rounded hover:bg-muted"><Minus size={12} /></button>
                            <span className="text-xs font-bold w-5 text-center">{item.quantity}</span>
                            <button onClick={() => updateQuantity(item.product.product_id, 1)} className="p-1 rounded hover:bg-muted"><Plus size={12} /></button>
                            <button onClick={() => removeFromCart(item.product.product_id)} className="p-1 rounded hover:bg-muted text-destructive"><Trash2 size={12} /></button>
                          </div>
                        </div>

                        <div className="grid grid-cols-3 gap-1.5">
                          <div className="flex flex-col gap-0.5">
                            <span className="text-[9px] text-muted-foreground uppercase">Preço un.</span>
                            <span className="text-[11px] font-mono font-bold">R$ {salePrice.toFixed(2)}</span>
                          </div>
<div className="flex flex-col gap-0.5">
                              <span className="text-[9px] text-muted-foreground uppercase flex items-center gap-0.5"><Tag size={8} /> Desc.%</span>
                              <Input
                                type="number"
                                min={0}
                                max={100}
                                step={0.5}
                                value={item.discountPct || ""}
                                onChange={(e) => updateItemDiscount(item.product.product_id, Math.min(isAdmin ? 100 : discountCap, Math.max(0, parseFloat(e.target.value) || 0)))}
                                className="h-6 text-[10px] px-1 w-full"
                                placeholder="0"
                              />
                              <span className="text-[8px] text-muted-foreground">{isAdmin ? "sem limite (admin)" : `máx. ${discountCap}%`}</span>
                              {(item.discountPct || 0) > discountCap && <span className="text-[8px] text-amber-600">acima do teto de {discountCap}%</span>}
                            </div>
                          <div className="flex flex-col gap-0.5">
                            <span className="text-[9px] text-muted-foreground uppercase flex items-center gap-0.5"><Truck size={8} /> Frete</span>
                            <Input
                              type="number"
                              min={0}
                              step={0.01}
                              value={item.shippingValue || ""}
                              onChange={(e) => updateItemShipping(item.product.product_id, parseFloat(e.target.value) || 0)}
                              className="h-6 text-[10px] px-1 w-full"
                              placeholder="0,00"
                            />
                          </div>
                        </div>

                        <div className="flex items-center justify-between text-[10px]">
                          <span className="text-muted-foreground">Líquido: R$ {effectivePrice.toFixed(2)} × {item.quantity}</span>
                          <div className={`px-1.5 py-0.5 rounded font-black ${margin === null ? 'bg-muted text-muted-foreground' : bad ? 'bg-red-500 text-white' : 'bg-emerald-500 text-white'}`}>
                            {margin === null ? '—' : `${margin.toFixed(1)}%`}
                          </div>
                        </div>
                      </div>
                    );
                  })
                )}
              </div>
              <PdvCartSuggestions skus={cart.map((i) => i.product.product_id)} onAdd={(sku) => void searchProducts(sku)} busy={loadingSearch} />
            </div>

            <div className="space-y-3 border-t pt-3">
              <div className="space-y-2">
                <p className="text-xs font-bold text-muted-foreground uppercase tracking-widest">Cliente</p>
                <Input placeholder="Nome" value={customerName} onChange={(e) => setCustomerName(e.target.value)} className="h-8 text-xs" />
<div className="flex gap-2">
                  <Input
                    placeholder="E-mail"
                    value={customerEmail}
                    onChange={(e) => { setCustomerEmail(e.target.value); if (customerFound) { setCustomerFound(false); setCustomerAddress(null); setCustomerOrders([]); setCustomerStats(null); setCustomerId(null); } }}
                    className="h-8 text-xs flex-1"
                    onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); e.stopPropagation(); if (!loadingCustomerSearch) searchCustomerByEmail(e.currentTarget.value); } }}
                    onBlur={(e) => { const v = e.target.value.trim(); if (!customerFound && !loadingCustomerSearch && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v)) searchCustomerByEmail(v); }}
                  />
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    onClick={(e) => {
                      e.preventDefault();
                      if (!loadingCustomerSearch) searchCustomerByEmail(customerEmail);
                    }}
                    disabled={loadingCustomerSearch || !customerEmail.trim()}
                    className="h-8 shrink-0"
                    title="Buscar cliente no Magento 2"
                  >
                    {loadingCustomerSearch ? <Loader2 className="w-4 h-4 animate-spin" /> : <UserCheck className="w-4 h-4" />}
                  </Button>
                </div>
                {lookupError && (
                  <div className="text-[10px] rounded border border-destructive/40 bg-destructive/5 p-1.5 text-destructive space-y-1">
                    <p>{lookupError}</p>
                    <Button type="button" size="sm" variant="outline" className="h-6 text-[10px]" onClick={runDiagnose}>Diagnosticar integração</Button>
                  </div>
                )}
                {diagSteps && (
                  <div className="text-[10px] rounded border bg-muted/40 p-1.5 space-y-0.5">
                    {diagSteps.map((st, i) => (
                      <p key={i} className={st.ok ? "text-emerald-600" : "text-destructive"}>{st.ok ? "✓" : "✗"} <b>{st.name}</b>{st.message ? `: ${st.message}` : ""}</p>
                    ))}
                  </div>
                )}
                {customerFound && (
                  <div className="text-[10px] text-emerald-600 space-y-0.5">
                    <p className="flex items-center gap-1">
                      <UserCheck className="w-3 h-3" /> {customerRegistered ? "Cliente cadastrado no Magento 2" : "Cliente sem cadastro (comprou como convidado)"} — dados preenchidos automaticamente
                    </p>
                    {customerStats && customerStats.orders_count > 0 && (
                      <p className="text-foreground rounded border bg-muted/40 p-1.5 font-mono">
                        {customerStats.orders_count} pedido(s) · total R$ {customerStats.total_spent.toFixed(2)}
                        {customerStats.last_order_at ? ` · última compra ${new Date(customerStats.last_order_at).toLocaleDateString("pt-BR")}` : ""}
                      </p>
                    )}
                    <p className="text-foreground flex items-start gap-1 rounded border bg-muted/40 p-1.5">
                      <Truck className="w-3 h-3 mt-0.5 shrink-0" /> {customerAddress || "Cliente sem endereço cadastrado no Magento"}
                    </p>
                    <div className="rounded border bg-muted/40 p-1.5 text-foreground">
                      <p className="font-bold mb-1">Histórico de pedidos {loadingHistory ? "(carregando...)" : `(${customerOrders.length})`}</p>
                      {!loadingHistory && customerOrders.length === 0 && <p className="text-muted-foreground">Nenhum pedido encontrado.</p>}
                      {customerOrders.slice(0, 8).map((o) => (
                        <div key={o.id} className="font-mono border-b border-border/40 last:border-0 py-0.5">
                          <div className="flex justify-between">
                            <span>#{o.increment_id || o.id} · {o.created_at ? new Date(o.created_at).toLocaleDateString("pt-BR") : "—"}</span>
                            <span>{o.status} · R$ {Number(o.total || 0).toFixed(2)}</span>
                          </div>
                          {Array.isArray(o.items) && o.items.length > 0 && (
                            <div className="text-muted-foreground truncate">{o.items.map((i: any) => `${i.qty}x ${i.name}`).join(", ")}</div>
                          )}
                        </div>
                      ))}
                    </div>
                  </div>
                )}
                <Input placeholder="WhatsApp" value={customerPhone} onChange={(e) => setCustomerPhone(e.target.value)} className="h-8 text-xs" />
              </div>

              {/* Shipping & Totals Summary */}
              <div className="rounded-xl border bg-muted/30 p-3 space-y-2">
                <p className="text-[11px] font-black uppercase tracking-widest flex items-center gap-1"><Truck size={12} /> Frete & Totais</p>
                <div className="grid grid-cols-2 gap-2">
                  <div className="flex flex-col gap-0.5">
                    <span className="text-[9px] text-muted-foreground uppercase">Método de envio</span>
                    <select
                      value={shippingMethod}
                      onChange={(e) => setShippingMethod(e.target.value)}
                      className="h-7 px-1 text-[10px] bg-secondary border border-border rounded font-mono"
                    >
                      <option value="correios">Correios</option>
                      <option value="transportadora">Transportadora</option>
                      <option value="retirada">Retirada</option>
                      <option value="motoboy">Motoboy</option>
                    </select>
                  </div>
                  <div className="flex flex-col gap-0.5">
                    <span className="text-[9px] text-muted-foreground uppercase">Frete global (R$)</span>
                    <Input
                      type="number"
                      min={0}
                      step={0.01}
                      value={globalShipping}
                      onChange={(e) => setGlobalShipping(e.target.value)}
                      className="h-7 text-[10px] px-1"
                      placeholder="0,00"
                    />
                  </div>
                </div>
                <div className="space-y-1 pt-1 border-t border-border/30">
                  <div className="flex justify-between text-[10px] font-mono">
                    <span className="text-muted-foreground">Subtotal itens:</span>
                    <span>R$ {subtotalCart.toFixed(2)}</span>
                  </div>
                  {totalDiscountValue > 0 && (
                    <div className="flex justify-between text-[10px] font-mono text-amber-500">
                      <span>Descontos:</span>
                      <span>- R$ {totalDiscountValue.toFixed(2)}</span>
                    </div>
                  )}
                  <div className="flex justify-between text-[10px] font-mono">
                    <span className="text-muted-foreground">Frete total:</span>
                    <span>R$ {totalShipping.toFixed(2)}</span>
                  </div>
                </div>
              </div>

              <div className="rounded-xl border bg-muted/30 p-3 space-y-2">
                <p className="text-[11px] font-black uppercase tracking-widest flex items-center gap-1"><Calculator size={12} /> Trava de margem (bloqueio duro)</p>
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <span className="text-xs">Mínima</span>
                    <Input type="number" value={marginThreshold} onChange={(e) => setMarginThreshold(Number(e.target.value) || 0)} disabled={!isAdmin} title={isAdmin ? undefined : "Somente o administrador altera a margem mínima"} className="h-7 w-20 text-xs" />
                    <span className="text-xs">%</span>
                  </div>
                  {discountAuthorized && (
                    <Badge variant="outline" className="bg-emerald-500/10 text-emerald-500 border-emerald-500/20 text-[10px]">
                      LIBERADO
                    </Badge>
                  )}
                </div>
                <div className="flex items-center gap-2">
                  <Input placeholder="Desc. em todos (%)" value={bulkDiscount} onChange={(e) => setBulkDiscount(e.target.value)} className="h-7 text-xs flex-1" />
                  <Button type="button" size="sm" variant="outline" className="h-7 text-[10px]" onClick={applyBulkDiscount} disabled={!cart.length || !bulkDiscount}>Aplicar</Button>
                </div>
                <p className="text-[10px] text-muted-foreground">Seu teto de desconto: <b>{discountCap}%</b>. Acima disso, ou abaixo da margem mínima, o pedido só segue após liberação do administrador (solicitação pelo sistema ou PIN).</p>
              </div>

              <div className="rounded-xl border bg-muted/30 p-3 space-y-2">
                <p className="text-[11px] font-black uppercase tracking-widest flex items-center gap-1"><DollarSign size={12} /> Pagamento & Cupom do consultor</p>
                <div className="grid grid-cols-2 gap-1">
                  <Button type="button" size="sm" variant={paymentMode === "vista" ? "default" : "outline"} className="h-7 text-[10px]" onClick={() => setPaymentMode("vista")}>À vista (-10%)</Button>
                  <Button type="button" size="sm" variant={paymentMode === "prazo" ? "default" : "outline"} className="h-7 text-[10px]" onClick={() => setPaymentMode("prazo")}>A prazo</Button>
                </div>
                <Input placeholder="Cupom do vendedor (ex: JOAO10)" value={sellerCoupon} onChange={(e) => setSellerCoupon(e.target.value.toUpperCase())} className="h-7 text-[10px] font-mono" />
                <Input placeholder="Observações para o pedido (opcional)" value={orderNotes} onChange={(e) => setOrderNotes(e.target.value)} className="h-7 text-[10px]" />
                <p className="text-[9px] text-muted-foreground">O cupom é aplicado no carrinho do Magento e registrado nos comentários do pedido para validar a venda do consultor.</p>
              </div>

              <div className="flex justify-between items-center pt-2 border-t">
                <span className="text-sm font-bold">Total:</span>
                <span className="text-lg font-black text-primary">R$ {totalCartValue.toFixed(2)}</span>
              </div>

              {checkoutResult ? (
                <div className="p-3 bg-emerald-500/10 border border-emerald-500/30 rounded-xl space-y-2 text-center">
                  <CheckCircle className="mx-auto text-emerald-600" size={24} />
                  <p className="text-xs font-bold text-emerald-700">{checkoutResult.checkout_url ? "Link Gerado!" : "Proposta pronta (sem link do carrinho)"}</p>
                  {!checkoutResult.checkout_url && (checkoutResult as any).link_error && <p className="text-[11px] text-destructive break-words">Motivo: {(checkoutResult as any).link_error}</p>}
                  {checkoutResult.checkout_url && <a href={checkoutResult.checkout_url} target="_blank" rel="noreferrer" className="text-xs text-primary underline block break-all font-mono">{checkoutResult.checkout_url}</a>}
                  {(sellerCoupon || (checkoutResult as any).applied_coupon_code) && <p className="text-[10px] font-mono">Cupom: <b>{(checkoutResult as any).applied_coupon_code || sellerCoupon}</b>{(checkoutResult as any).coupon_applied ? " ✓ aplicado" : ""}</p>}
                  <div className="grid grid-cols-1 gap-1">
                    <Button size="sm" className="h-8 text-xs gap-1" onClick={() => setWaModalOpen(true)} disabled={!customerPhone}><MessageCircle size={12} /> Enviar pelo WhatsApp do sistema</Button>
                    <Button size="sm" variant="outline" className="h-8 text-xs gap-1" disabled={!customerPhone} onClick={() => window.open(`https://api.whatsapp.com/send?phone=${toBrPhone(customerPhone)}&text=${encodeURIComponent((checkoutResult as any).proposal_text || buildProposalText(checkoutResult.checkout_url))}`)}><ExternalLink size={12} /> Abrir no WhatsApp Web</Button>
                    <Button size="sm" variant="outline" className="h-8 text-xs" onClick={() => navigator.clipboard.writeText((checkoutResult as any).proposal_text || checkoutResult.checkout_url || '')}>Copiar proposta</Button>
                    <Button size="sm" variant="ghost" className="h-7 text-[10px]" onClick={() => setCheckoutResult(null)}>Nova proposta</Button>
                  </div>
                </div>
              ) : (
                needsAuth ? (
                  <Button onClick={() => setApprovalDialogOpen(true)} className="w-full gap-2 bg-amber-600 hover:bg-amber-700 text-white" disabled={cart.length === 0}>
                    <ShieldAlert size={15} /> Solicitar liberação do admin
                  </Button>
                ) : (
                  <Button onClick={() => { if (cart.length) handleSendOrder(); }} disabled={checkoutLoading || cart.length === 0} className="w-full gap-2">
                    {checkoutLoading ? 'Gerando...' : <><Send size={15} /> Enviar Proposta no WhatsApp</>}
                  </Button>
                )
              )}
            </div>
          </Card>
        </div>
      </div>
      
      <WhatsAppSendModal
        open={waModalOpen}
        onOpenChange={setWaModalOpen}
        contactName={customerName}
        contactPhone={customerPhone}
        defaultMessage={(checkoutResult as any)?.proposal_text || ""}
        onSuccess={async (res) => {
          const id = (checkoutResult as any)?.pdv_order_id;
          if (id) {
            await supabase.from("pdv_orders").update({
              status: "sent",
              sent_via_whatsapp_at: new Date().toISOString(),
              whatsapp_conversation_id: res?.conversation_id ?? null,
              updated_at: new Date().toISOString(),
            }).eq("id", id);
          }
        }}
      />

      <PDVDiscountApprovalDialog
        open={approvalDialogOpen}
        onOpenChange={setApprovalDialogOpen}
        blocked={blockedItems}
        maxAllowed={discountCap}
        paymentMode={paymentMode}
        customerName={customerName}
        totalValue={totalCartValue}
        sellerName={sellerName}
        onApproved={(requestId, map) => setApproval({ requestId, map, paymentMode })}
        onUsePin={() => { setApprovalDialogOpen(false); setAuthDialogOpen(true); }}
      />
      <PDVDiscountAuthDialog
        open={authDialogOpen}
        onOpenChange={setAuthDialogOpen}
        cart={cart}
        totalValue={totalCartValue}
        onSuccess={(authId) => setApproval({ pinAuthId: authId, paymentMode, map: Object.fromEntries(blockedItems.map((b) => [b.sku, b.discount_pct])) })}
      />
    </div>
  );
}
