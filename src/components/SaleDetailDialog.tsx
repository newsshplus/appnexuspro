import { useCallback, useEffect, useMemo, useState } from "react";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { supabase } from "@/integrations/supabase/client";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import { Loader2, Package, Tag, MessageSquare, CreditCard, Truck, User, MapPin, Building2, Calendar, DollarSign, Search, History, RefreshCw, AlertTriangle, Hash, FileText, Send } from "lucide-react";
import { invokeEdge } from "@/lib/edge-functions";
import { toast } from "@/hooks/use-toast";
import { WhatsAppSendModal } from "@/components/WhatsAppSendModal";

interface SaleLike {
  id: string;
  numero_pedido: string;
  data_pedido: string;
  vendedora: string;
  cliente: string;
  quantidade: number;
  valor_unitario: number;
  valor_total: number;
  valor_sem_frete?: number;
  valor_frete?: number;
  status: string;
  empresa?: string;
  canal?: string;
  cidade?: string;
  estado?: string;
  tipo_cliente?: string;
  forma_pagto?: string;
  categoria?: string;
  matriz_filial?: string;
  tipo_frete?: string;
  icms_uf_destino?: number;
  observacoes?: string | null;
  sku?: string;
  descricao?: string;
  requisicao_parceiro?: string | null;
  nome_cliente?: string | null;
}

interface MagentoOrder {
  id: string;
  increment_id: string;
  magento_order_id: string;
  customer_name?: string;
  customer_email?: string;
  total_amount: number;
  subtotal?: number;
  tax_amount?: number;
  shipping_amount?: number;
  discount_amount?: number;
  coupon_code?: string;
  payment_method?: string;
  status: string;
  order_date: string;
  canal?: string;
  source_platform?: string;
}

interface MagentoItem {
  sku: string;
  name: string;
  qty_ordered: number;
  price: number;
  row_total: number;
}

const brl = (n?: number | null) =>
  new Intl.NumberFormat("pt-BR", { style: "currency", currency: "BRL" }).format(Number(n || 0));

const Field = ({ label, value, icon: Icon }: { label: string; value?: React.ReactNode; icon?: any }) =>
  value === undefined || value === null || value === "" ? null : (
    <div className="flex flex-col gap-0.5 py-1.5">
      <span className="text-[10px] font-mono uppercase tracking-wider text-muted-foreground flex items-center gap-1.5">
        {Icon && <Icon className="w-3 h-3" />} {label}
      </span>
      <span className="text-sm text-foreground font-medium break-words">{value}</span>
    </div>
  );

export default function SaleDetailDialog({ sale, onClose }: { sale: SaleLike | null; onClose: () => void }) {
  const [loading, setLoading] = useState(false);
  const [magento, setMagento] = useState<MagentoOrder | null>(null);
  const [items, setItems] = useState<MagentoItem[]>([]);
  const [history, setHistory] = useState<any[]>([]);
  const [historyLoading, setHistoryLoading] = useState(false);
  const [histQuery, setHistQuery] = useState("");
  const [magentoNotes, setMagentoNotes] = useState<{
    customer_note: string | null;
    comments: Array<{
      entity_id?: string;
      comment?: string;
      status?: string;
      created_at?: string;
      is_visible_on_front: boolean;
      is_customer_notified: boolean;
    }>;
    totals: any | null;
    payment?: any | null;
    tracking?: any | null;
    source?: any | null;
  }>({ customer_note: null, comments: [], totals: null, payment: null, tracking: null, source: null });
  const [pushing, setPushing] = useState(false);
  const [nfeKey, setNfeKey] = useState("");
  const [trackingUrl, setTrackingUrl] = useState("");
  const [customerMsg, setCustomerMsg] = useState("");
  const [whatsappOpen, setWhatsappOpen] = useState(false);

  // Painel laranja: busca o pedido direto no Magento quando não há vínculo local
  const [liveSearch, setLiveSearch] = useState<{ term: string; seller: string } | null>(null);
  const [liveResult, setLiveResult] = useState<any>(null);
  const [liveSearching, setLiveSearching] = useState(false);
  const [liveError, setLiveError] = useState<string | null>(null);

  // Precisa ser declarado antes dos callbacks abaixo: eles sao executados no
  // primeiro render e acessavam a variavel antes da inicializacao (TDZ).
  const vendedoraNorm = (sale?.vendedora || "").trim();

  const runLiveSearch = useCallback(async (term: string) => {
    const clean = term.trim();
    setLiveSearch({ term: clean, seller: vendedoraNorm });
    setLiveResult(null);
    setLiveError(null);

    if (!clean) return;
    setLiveSearching(true);
    try {
      const data = await invokeEdge<any>("magento-order-details", {
        body: { action: "search", term: clean, seller: vendedoraNorm || undefined },
      });
      if (data?.error) throw new Error(data.error);
      setLiveResult(data);
    } catch (e: any) {
      setLiveError(e?.message || "Não foi possível consultar o Magento");
    } finally {
      setLiveSearching(false);
    }
  }, [vendedoraNorm]);

  const incrementId = magento?.increment_id || (sale as any)?.requisicao_parceiro || null;

  const fetchMagento = useCallback(async () => {
    if (!incrementId) return;
    setLoading(true);
    try {
      const data = await invokeEdge<any>("magento-order-details", {
        body: { incrementId },
      });
      if (data) {
        setMagentoNotes({
          customer_note: data.customer_note || null,
          comments: data.comments || [],
          totals: data.totals || null,
          payment: data.payment || null,
          tracking: data.tracking || null,
          source: data.source || null,
        });
        
        setMagento(prev => {
          if (prev) return prev;
          return {
            id: data.entity_id || "temp",
            increment_id: incrementId,
            magento_order_id: data.entity_id || incrementId,
            customer_name: data.customer_firstname ? `${data.customer_firstname} ${data.customer_lastname || ''}` : undefined,
            customer_email: data.customer_email,
            status: data.status || "Tempo Real",
            order_date: data.created_at || new Date().toISOString(),
            total_amount: data.totals?.grand_total || 0,
            coupon_code: data.totals?.coupon_code,
            payment_method: data.payment?.method,
            subtotal: data.totals?.subtotal,
            tax_amount: data.totals?.tax_amount,
            shipping_amount: data.totals?.shipping_amount,
            discount_amount: data.totals?.discount_amount,
          } as MagentoOrder;
        });

        if (data.items && Array.isArray(data.items)) {
          setItems((prev) => {
            if (prev.length > 0) return prev;
            return data.items.map((i: any) => ({
              sku: i.sku,
              name: i.name,
              qty_ordered: i.qty_ordered,
              price: i.price,
              row_total: i.row_total
            }));
          });
        }
      }
    } catch (e) {
      console.warn("[sale-detail] fetchMagento:", e);
    } finally {
      setLoading(false);
    }
  }, [incrementId]);

  const pushToMagento = useCallback(async () => {
    if (!incrementId) return;
    setPushing(true);
    try {
      const data = await invokeEdge<any>("magento-order-details", {
        body: { incrementId, action: "push", nfeKey, trackingUrl, comment: customerMsg },
      });
      if (data?.error) throw new Error(data.error);
      toast({ title: "Pedido atualizado", description: data?.message || "Enviado ao Magento." });
      setNfeKey(""); setTrackingUrl(""); setCustomerMsg("");
      await fetchMagento();
    } catch (e: any) {
      toast({ title: "Não foi possível enviar ao Magento", description: e?.message, variant: "destructive" });
    } finally {
      setPushing(false);
    }
  }, [incrementId, nfeKey, trackingUrl, customerMsg, fetchMagento]);

  useEffect(() => {
    let cancel = false;
    setMagento(null);
    setItems([]);
    setMagentoNotes({ customer_note: null, comments: [], totals: null });

    const run = async () => {
      setLoading(true);
      try {
        // Sempre releitura fresca da linha para evitar cache local sem requisicao_parceiro
        let magentoNum = (sale.requisicao_parceiro || "").toString().trim().replace(/^"|"$/g, "");
        if (!magentoNum && sale.numero_pedido) {
          const { data: fresh } = await supabase
            .from("sales_orders")
            .select("requisicao_parceiro")
            .eq("numero_pedido", sale.numero_pedido)
            .maybeSingle();
          magentoNum = ((fresh as any)?.requisicao_parceiro || "").toString().trim().replace(/^"|"$/g, "");
        }

        if (!magentoNum) {
          if (!cancel) { setMagento(null); setItems([]); }
          return;
        }

        let { data: found } = await supabase
          .from("magento_orders")
          .select("*")
          .or(`increment_id.eq.${magentoNum},magento_order_id.eq.${magentoNum}`)
          .maybeSingle();

        if (!found) {
          const { data: fallback } = await supabase
            .from("magento_orders")
            .select("*")
            .ilike("increment_id", `%${magentoNum}%`)
            .limit(1)
            .maybeSingle();
          found = fallback;
        }

        if (cancel) return;
        setMagento(found as any);
        // Sincroniza o número em memória para o header e mensagens exibirem "Magento #..."
        if (magentoNum && !sale.requisicao_parceiro) {
          (sale as any).requisicao_parceiro = magentoNum;
        }

        if (found?.id) {
          const { data: its } = await supabase
            .from("magento_order_items")
            .select("sku,name,qty_ordered,price,row_total")
            .eq("order_id", found.id);
          if (!cancel) setItems((its as any) || []);
        }

        // Busca customer_note + comentários — também quando pedido ainda não está na DB local
        const idForNotes = found?.increment_id || magentoNum;
        if (idForNotes) {
          try {
            const notesData = await invokeEdge<any>("magento-order-details", {
              body: { incrementId: idForNotes },
            });
            if (!cancel && notesData) {
              setMagentoNotes({
                customer_note: notesData.customer_note || null,
                comments: notesData.comments || [],
                totals: notesData.totals || null,
                payment: notesData.payment || null,
                tracking: notesData.tracking || null,
                source: notesData.source || null,
              });
              // Quando não encontrou na DB local mas veio do Magento ao vivo, popula estado
              if (!found && notesData.entity_id) {
                if (!cancel) setMagento({
                  id: String(notesData.entity_id),
                  increment_id: idForNotes,
                  magento_order_id: String(notesData.entity_id),
                  customer_name: notesData.customer_firstname ? `${notesData.customer_firstname} ${notesData.customer_lastname || ''}`.trim() : undefined,
                  customer_email: notesData.customer_email,
                  status: notesData.status || "Tempo Real",
                  order_date: notesData.created_at || new Date().toISOString(),
                  total_amount: notesData.totals?.grand_total || 0,
                  coupon_code: notesData.totals?.coupon_code,
                  payment_method: notesData.payment?.method,
                  subtotal: notesData.totals?.subtotal,
                  tax_amount: notesData.totals?.tax_amount,
                  shipping_amount: notesData.totals?.shipping_amount,
                  discount_amount: notesData.totals?.discount_amount,
                } as MagentoOrder);
              }
            }
          } catch (e) {
            console.warn("[sale-detail] notas magento:", e);
          }
        }
      } catch (err) {
        console.warn("[sale-detail] falha ao buscar Magento:", err);
      } finally {
        if (!cancel) setLoading(false);
      }
    };
    void run();
    return () => { cancel = true; };
  }, [sale]);

  // Buscar histórico completo do cliente (todas as NFs)
  useEffect(() => {
    if (!sale) { setHistory([]); return; }
    let cancel = false;
    const run = async () => {
      setHistoryLoading(true);
      try {
        const filters: string[] = [];
        if (sale.cliente) filters.push(`cliente.eq.${sale.cliente}`);
        if (sale.nome_cliente) filters.push(`nome_cliente.eq.${sale.nome_cliente.replace(/,/g, "\\,")}`);
        if (!filters.length) { setHistory([]); return; }
        const { data } = await supabase
          .from("sales_orders")
          .select("id,numero_pedido,data_pedido,nome_cliente,cliente,valor_total,valor_sem_frete,status,requisicao_parceiro,vendedora")
          .or(filters.join(","))
          .order("data_pedido", { ascending: false })
          .limit(500);
        if (!cancel) setHistory((data as any[]) || []);
      } catch (e) {
        console.warn("[sale-detail] histórico:", e);
      } finally {
        if (!cancel) setHistoryLoading(false);
      }
    };
    void run();
    return () => { cancel = true; };
  }, [sale]);

  const filteredHistory = useMemo(() => {
    const q = histQuery.trim().toLowerCase();
    if (!q) return history;
    return history.filter((h) =>
      h.numero_pedido?.toLowerCase().includes(q) ||
      h.nome_cliente?.toLowerCase().includes(q) ||
      h.cliente?.toLowerCase().includes(q) ||
      h.requisicao_parceiro?.toLowerCase().includes(q)
    );
  }, [history, histQuery]);

  if (!sale) return null;

  const isTeleVendas = (sale.categoria || "").toString().trim().toLowerCase() === "tele vendas";
  const isMagentoPulled = isTeleVendas && !!magento && !!sale.vendedora && sale.vendedora.trim().toUpperCase() !== "HF" && sale.vendedora.trim() !== "-";

  // Análise de vínculo com vendedora
  const couponCode = magentoNotes.totals?.coupon_code || magento?.coupon_code || null;
  const isRealVendedora = !!vendedoraNorm && vendedoraNorm.toUpperCase() !== "HF" && vendedoraNorm !== "-";
  const observacoesLow = (sale.observacoes || "").toLowerCase();
  const magentoNoteLow = (magentoNotes.customer_note || "").toLowerCase();
  const vendedoraLow = vendedoraNorm.toLowerCase();
  let vendorLinkReason: string | null = null;
  if (couponCode) {
    vendorLinkReason = `Cupom aplicado: ${couponCode}`;
  } else if (isRealVendedora && vendedoraLow.length > 1) {
    if (observacoesLow.includes(vendedoraLow)) {
      vendorLinkReason = "Nome da vendedora encontrado em Observações do pedido";
    } else if (magentoNoteLow.includes(vendedoraLow)) {
      vendorLinkReason = "Nome da vendedora encontrado em Observações do Magento";
    }
  }

  return (
    <Dialog open={!!sale} onOpenChange={(o) => !o && onClose()}>
      <DialogContent className={`max-w-3xl max-h-[85vh] overflow-y-auto ${isMagentoPulled ? "border-2 border-yellow-500/70 shadow-[0_0_24px_rgba(234,179,8,0.35)]" : ""}`}>
        {isMagentoPulled && (
          <div className="bg-yellow-500/15 border border-yellow-500/50 text-yellow-700 dark:text-yellow-300 rounded-md px-3 py-2 mb-2 text-xs font-mono flex items-center gap-2">
            ⚠️ Pedido veio do <b>Magento</b> mas foi puxado pela vendedora <b>{sale.vendedora}</b> — revisar antes de confirmar.
          </div>
        )}
        <DialogHeader>
          <DialogTitle className="text-lg font-mono">
            Pedido #{sale.numero_pedido}
            <span className="ml-2 text-xs font-normal text-muted-foreground">{sale.status}</span>
            {sale.requisicao_parceiro && (
              <span className="ml-2 text-xs font-normal text-accent" title="Nº do pedido no Magento (Requisição Parceiro)">
                · Magento #{sale.requisicao_parceiro}
              </span>
            )}
          </DialogTitle>
        </DialogHeader>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-x-6 gap-y-1 border-b border-border pb-3 mb-3">
          <Field
            label="Cliente"
            icon={User}
            value={
              (sale.nome_cliente ? `${sale.nome_cliente} (cód. ${sale.cliente})` : sale.cliente)
            }
          />
          <Field label="Vendedora" icon={User} value={sale.vendedora} />
          <Field label="Data" icon={Calendar} value={new Date(sale.data_pedido).toLocaleDateString("pt-BR")} />
          <Field label="Empresa" icon={Building2} value={sale.empresa} />
          <Field label="Canal" icon={Tag} value={sale.canal} />
          <Field label="Categoria" icon={Tag} value={sale.categoria} />
          <Field label="Matriz/Filial" value={sale.matriz_filial} />
          <Field label="Tipo Cliente" value={sale.tipo_cliente} />
          <Field label="Cidade / UF" icon={MapPin} value={[sale.cidade, sale.estado].filter(Boolean).join(" / ")} />
          <div className="col-span-full flex justify-end pt-1">
            <Button
              size="sm"
              variant="outline"
              className="gap-1.5 text-xs border-emerald-500/40 text-emerald-600 hover:bg-emerald-500/10"
              onClick={() => setWhatsappOpen(true)}
            >
              <MessageSquare className="w-3.5 h-3.5" /> Enviar WhatsApp
            </Button>
          </div>
          <Field label="Forma Pagamento" icon={CreditCard} value={sale.forma_pagto} />
          <Field label="Tipo Frete" icon={Truck} value={sale.tipo_frete} />
          <Field label="Transportadora / ICMS UF Dest." value={sale.icms_uf_destino ? brl(sale.icms_uf_destino) : undefined} />
        </div>

        <div className="grid grid-cols-2 sm:grid-cols-4 gap-4 mb-4">
          <div className="rounded-lg border border-border p-3">
            <p className="text-[10px] font-mono uppercase text-muted-foreground">Total NF</p>
            <p className="text-base font-bold font-mono text-primary">{brl(sale.valor_total)}</p>
          </div>
          <div className="rounded-lg border border-border p-3">
            <p className="text-[10px] font-mono uppercase text-muted-foreground">Valor s/ Frete</p>
            <p className="text-base font-bold font-mono">{brl(sale.valor_sem_frete)}</p>
          </div>
          <div className="rounded-lg border border-border p-3">
            <p className="text-[10px] font-mono uppercase text-muted-foreground">Frete</p>
            <p className="text-base font-bold font-mono">{brl(sale.valor_frete)}</p>
          </div>
          <div className="rounded-lg border border-border p-3">
            <p className="text-[10px] font-mono uppercase text-muted-foreground">Qtd</p>
            <p className="text-base font-bold font-mono">{sale.quantidade}</p>
          </div>
        </div>

        {sale.observacoes && (
          <div className="mb-4 p-3 rounded-md bg-secondary/40 border border-border">
            <p className="text-[10px] font-mono uppercase text-muted-foreground mb-1 flex items-center gap-1.5">
              <MessageSquare className="w-3 h-3" /> Observações
            </p>
            <p className="text-xs text-foreground whitespace-pre-wrap">{sale.observacoes}</p>
          </div>
        )}

        <div className="border-t border-border pt-3">
          <p className="text-xs font-mono uppercase tracking-wider text-muted-foreground mb-3 flex items-center gap-1.5">
            <Package className="w-3 h-3" /> Dados do Magento
          </p>
          {loading ? (
            <div className="flex items-center gap-2 py-4 text-xs text-muted-foreground">
              <Loader2 className="w-3.5 h-3.5 animate-spin" /> Buscando dados do Magento...
            </div>
          ) : magento ? (
            <>
              {/* Cupom em Destaque */}
              {(magentoNotes.totals?.coupon_code || magento.coupon_code) && (
                <div className="mb-3 p-3 rounded-lg bg-green-500/10 border border-green-500/30 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-2">
                  <div className="flex items-center gap-2.5">
                    <div className="p-1.5 bg-green-500/20 rounded-md">
                      <Tag className="w-5 h-5 text-green-600 dark:text-green-400" />
                    </div>
                    <div>
                      <p className="text-[10px] font-mono uppercase text-green-700 dark:text-green-400 font-bold">Cupom Aplicado</p>
                      <p className="text-sm font-semibold text-foreground tracking-tight">{magentoNotes.totals?.coupon_code || magento.coupon_code}</p>
                      {magentoNotes.totals?.discount_description && (
                        <p className="text-[11px] text-green-700 dark:text-green-400 opacity-80 mt-0.5">{magentoNotes.totals.discount_description}</p>
                      )}
                    </div>
                  </div>
                  <div className="sm:text-right">
                     <p className="text-[10px] font-mono uppercase text-green-700 dark:text-green-400">Desconto Total</p>
                     <p className="text-sm font-bold text-green-600 dark:text-green-400">{brl(magentoNotes.totals?.discount_amount ?? magento.discount_amount ?? 0)}</p>
                  </div>
                </div>
              )}

              {/* Vínculo com Vendedora (TeleVendas) */}
              {isTeleVendas && (
                <div className={`mb-4 p-3 rounded-lg border flex flex-col gap-2 ${vendorLinkReason ? "bg-blue-500/10 border-blue-500/30" : "bg-muted/30 border-border"}`}>
                  <div className="flex items-start gap-2.5">
                    <Tag className={`w-4 h-4 mt-0.5 shrink-0 ${vendorLinkReason ? "text-blue-500" : "text-muted-foreground"}`} />
                    <div>
                      <p className={`text-xs font-semibold ${vendorLinkReason ? "text-blue-700 dark:text-blue-300" : "text-muted-foreground"}`}>
                        {vendorLinkReason
                          ? `Vínculo com vendedora${isRealVendedora ? ` ${vendedoraNorm}` : ""} identificado`
                          : "Sem vínculo com vendedora identificado"}
                      </p>
                      <p className="text-xs text-muted-foreground mt-0.5">
                        {vendorLinkReason || "Nenhum cupom, observação do pedido ou nota Magento contém o nome da vendedora."}
                      </p>
                    </div>
                  </div>
                  <div className="grid grid-cols-3 gap-1.5 text-[11px] border-t border-border/40 pt-2">
                    <div className={`flex items-center gap-1 px-2 py-1 rounded ${couponCode ? "bg-green-500/20 text-green-700 dark:text-green-300 font-medium" : "text-muted-foreground"}`}>
                      <Tag className="w-3 h-3 shrink-0" />
                      {couponCode ? `Cupom ✓` : "Sem cupom"}
                    </div>
                    <div className={`flex items-center gap-1 px-2 py-1 rounded ${isRealVendedora && observacoesLow.includes(vendedoraLow) ? "bg-blue-500/20 text-blue-700 dark:text-blue-300 font-medium" : "text-muted-foreground"}`}>
                      <FileText className="w-3 h-3 shrink-0" />
                      {isRealVendedora && observacoesLow.includes(vendedoraLow) ? "Obs. pedido ✓" : "Sem obs."}
                    </div>
                    <div className={`flex items-center gap-1 px-2 py-1 rounded ${isRealVendedora && magentoNoteLow.includes(vendedoraLow) ? "bg-blue-500/20 text-blue-700 dark:text-blue-300 font-medium" : "text-muted-foreground"}`}>
                      <MessageSquare className="w-3 h-3 shrink-0" />
                      {isRealVendedora && magentoNoteLow.includes(vendedoraLow) ? "Obs. Magento ✓" : "Sem nota"}
                    </div>
                  </div>
                </div>
              )}

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-x-6 gap-y-1 mb-3">
                <Field label="Increment ID" value={magento.increment_id} />
                <Field label="Order ID" value={magento.magento_order_id} />
                <Field label="Cliente Magento" value={magento.customer_name} />
                <Field label="E-mail" value={magento.customer_email} />
                <Field label="Status Magento" value={magento.status} />
                <Field label="Data Pedido" value={new Date(magento.order_date).toLocaleString("pt-BR")} />
                <Field label="Método Pagamento" icon={CreditCard} value={magento.payment_method} />
                <Field label="Canal / Plataforma" value={[magento.canal, magento.source_platform].filter(Boolean).join(" · ")} />
                <Field label="Subtotal" icon={DollarSign} value={brl(magentoNotes.totals?.subtotal ?? magento.subtotal)} />
                <Field label="Impostos" value={brl(magentoNotes.totals?.tax_amount ?? magento.tax_amount)} />
                <Field label="Frete Magento" icon={Truck} value={brl(magentoNotes.totals?.shipping_amount ?? magento.shipping_amount)} />
                <Field label="Total Magento" value={brl(magentoNotes.totals?.grand_total ?? magento.total_amount)} />
                <Field label="Método de Envio" icon={Truck} value={magentoNotes.totals?.shipping_description || magentoNotes.tracking?.shipping_description} />
                <Field label="Regra de Desconto" value={magentoNotes.totals?.discount_description} />
                <Field label="Pedido Marketplace" icon={Hash} value={magentoNotes.source?.market_place_order_id} />
                <Field label="Código de Rastreio" icon={Truck} value={magentoNotes.tracking?.numbers?.join(", ")} />
              </div>

              {/* Observações e Histórico de Status */}
              {(magentoNotes.customer_note || magentoNotes.comments.length > 0) && (
                <div className="mt-5 mb-4">
                  <h4 className="text-[11px] font-mono uppercase tracking-wider text-muted-foreground mb-3 flex items-center gap-1.5 border-b border-border pb-2">
                    <MessageSquare className="w-3.5 h-3.5" /> Observações e Histórico (Magento)
                  </h4>

                  {/* Nota do Cliente */}
                  {magentoNotes.customer_note && (
                    <div className="mb-3 p-3 rounded-md bg-yellow-500/10 border border-yellow-500/30">
                      <p className="text-[10px] font-mono uppercase text-yellow-700 dark:text-yellow-400 mb-1.5 font-bold flex items-center gap-1.5">
                        <User className="w-3.5 h-3.5" /> Observação do Cliente (no pedido)
                      </p>
                      <p className="text-sm text-foreground whitespace-pre-wrap italic opacity-90">"{magentoNotes.customer_note}"</p>
                    </div>
                  )}

                  {/* Timeline de Status */}
                  {magentoNotes.comments.length > 0 && (
                    <div className="rounded-md border border-border bg-accent/5 max-h-80 overflow-y-auto">
                      <div className="p-3 space-y-0">
                        {magentoNotes.comments.map((c, i) => (
                          <div key={i} className={`relative flex items-start gap-3 text-xs py-2.5 ${i < magentoNotes.comments.length - 1 ? "border-b border-border/40" : ""}`}>
                            {/* Indicador de visibilidade */}
                            <div className={`mt-1 w-2.5 h-2.5 rounded-full shrink-0 border-2 ${c.is_visible_on_front ? "bg-green-500 border-green-400" : "bg-muted-foreground/40 border-muted-foreground/30"}`} title={c.is_visible_on_front ? "Visível ao cliente" : "Apenas para a loja"} />
                            <div className="flex-1 min-w-0">
                              <div className="flex items-center flex-wrap gap-1.5 mb-1 text-[10px]">
                                {c.created_at && (
                                  <span className="font-mono text-muted-foreground">{new Date(c.created_at).toLocaleString("pt-BR")}</span>
                                )}
                                {c.status && (
                                  <span className="px-1.5 py-0.5 rounded-sm bg-accent/20 text-accent font-semibold border border-accent/20">{c.status}</span>
                                )}
                                {c.is_visible_on_front ? (
                                  <span className="px-1.5 py-0.5 rounded-sm bg-green-500/15 text-green-700 dark:text-green-400 border border-green-500/20 font-medium">
                                    ● Visível p/ cliente
                                  </span>
                                ) : (
                                  <span className="px-1.5 py-0.5 rounded-sm bg-muted/60 text-muted-foreground border border-border font-medium">
                                    ○ Apenas loja
                                  </span>
                                )}
                                {c.is_customer_notified && (
                                  <span className="px-1.5 py-0.5 rounded-sm bg-blue-500/10 text-blue-600 dark:text-blue-400 border border-blue-500/20 font-medium">
                                    ✉ Email enviado
                                  </span>
                                )}
                              </div>
                              {c.comment && (
                                <p className="text-foreground whitespace-pre-wrap leading-relaxed">{c.comment}</p>
                              )}
                            </div>
                          </div>
                        ))}
                      </div>
                    </div>
                  )}
                </div>
              )}

              {items.length > 0 && (
                <div className="overflow-x-auto border border-border rounded-md mt-4">
                  <table className="w-full text-xs">
                    <thead className="bg-secondary/40">
                      <tr>
                        <th className="text-left px-2 py-1.5 font-mono text-[10px] uppercase text-muted-foreground">SKU</th>
                        <th className="text-left px-2 py-1.5 font-mono text-[10px] uppercase text-muted-foreground">Produto</th>
                        <th className="text-center px-2 py-1.5 font-mono text-[10px] uppercase text-muted-foreground">Qtd</th>
                        <th className="text-right px-2 py-1.5 font-mono text-[10px] uppercase text-muted-foreground">Preço</th>
                        <th className="text-right px-2 py-1.5 font-mono text-[10px] uppercase text-muted-foreground">Total</th>
                      </tr>
                    </thead>
                    <tbody>
                      {items.map((it, i) => (
                        <tr key={i} className="border-t border-border">
                          <td className="px-2 py-1.5 font-mono text-primary">{it.sku}</td>
                          <td className="px-2 py-1.5">{it.name}</td>
                          <td className="px-2 py-1.5 text-center font-mono">{it.qty_ordered}</td>
                          <td className="px-2 py-1.5 text-right font-mono">{brl(it.price)}</td>
                          <td className="px-2 py-1.5 text-right font-mono font-bold">{brl(it.row_total)}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}

              {/* Enriquecimento: Pagamento detalhado */}
              {magento && (magentoNotes.payment?.title || magentoNotes.payment?.method || magentoNotes.tracking?.carrier || magentoNotes.source?.platform) && (
                <div className="mt-4 p-3 rounded-lg bg-muted/30 border border-border/50">
                  <p className="text-[10px] font-mono uppercase tracking-wider text-muted-foreground mb-2 flex items-center gap-1.5">
                    <CreditCard className="w-3 h-3" /> Detalhes de Pagamento &amp; Envio
                  </p>
                  <div className="grid grid-cols-2 sm:grid-cols-3 gap-x-6 gap-y-1">
                    <Field label="Pagamento" icon={CreditCard} value={magentoNotes.payment?.title || magento.payment_method} />
                    <Field label="Método" value={magentoNotes.payment?.method} />
                    <Field label="Cartão" value={magentoNotes.payment?.cc_type ? `${magentoNotes.payment.cc_type} •••• ${magentoNotes.payment.last_four || ""}` : undefined} />
                    <Field label="Referência Pgto" value={magentoNotes.payment?.po_number} />
                    <Field label="Transportadora" icon={Truck} value={magentoNotes.tracking?.carrier} />
                    <Field label="Canal/Marketplace" value={magentoNotes.source?.platform} />
                    <Field label="Origem/HUB" value={magentoNotes.source?.hub} />
                    <Field label="Cód. Canal" value={magentoNotes.source?.channel_code} />
                  </div>
                </div>
              )}

              {/* Alerta de Divergência de Valores */}
              {magento && magentoNotes.totals && (
                <div className="mt-3 p-3 rounded-md bg-destructive/10 border border-destructive/30">
                  <div className="flex items-center gap-2 mb-1">
                    <AlertTriangle className="w-4 h-4 text-destructive" />
                    <span className="text-sm font-semibold text-destructive">⚠ Divergência Detectada</span>
                  </div>
                  <div className="grid grid-cols-2 gap-2 text-xs">
                    <div className="p-2 bg-destructive/10 rounded">
                      <p className="font-mono text-destructive">Magento: {brl(magentoNotes.totals?.grand_total ?? magento.total_amount)}</p>
                      <p className="text-muted-foreground">Total Magento</p>
                    </div>
                    <div className="p-2 bg-primary/10 rounded">
                      <p className="font-mono text-primary">{brl((magento as any).valor_total)}</p>
                      <p className="text-muted-foreground">Total NEXUS (NF)</p>
                    </div>
                  </div>
                  {(Math.abs((magentoNotes.totals?.grand_total ?? magento.total_amount ?? 0) - ((magento as any).valor_total ?? 0)) > 0.01) && (
                    <p className="text-xs text-destructive mt-2">⚠️ Divergência de {brl(Math.abs((magentoNotes.totals?.grand_total ?? magento.total_amount ?? 0) - ((magento as any).valor_total ?? 0)))} detectada!</p>
                  )}
                </div>
              )}

              {/* Sincronização Inversa: Gravar no Magento e avisar o cliente */}
              {magento && magentoNotes.totals && (
                <div className="mt-3 pt-3 border-t border-border">
                  <p className="text-xs font-mono uppercase text-muted-foreground mb-2 flex items-center gap-1.5">
                    <FileText className="w-3 h-3" /> Rastreio e recado para o cliente
                  </p>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                    <Input
                      placeholder="Chave NFe (44 dígitos)"
                      className="text-xs"
                      onChange={(e) => setNfeKey(e.target.value)}
                      value={nfeKey}
                    />
                    <Input
                      placeholder="Link ou código de rastreio"
                      className="text-xs"
                      onChange={(e) => setTrackingUrl(e.target.value)}
                      value={trackingUrl}
                    />
                  </div>
                  <Input
                    placeholder="Recado para o cliente (opcional)"
                    className="text-xs mt-2"
                    maxLength={600}
                    onChange={(e) => setCustomerMsg(e.target.value)}
                    value={customerMsg}
                  />
                  <p className="text-xs text-muted-foreground mt-1">Fica gravado no pedido do Magento, sem mudar o status. Com o aviso de pedido ligado, o cliente recebe no WhatsApp e por e-mail.</p>
                  <Button
                    size="sm"
                    className="w-full mt-2 bg-primary hover:bg-primary/90"
                    onClick={pushToMagento}
                    disabled={pushing || !(nfeKey.trim() || trackingUrl.trim() || customerMsg.trim())}
                  >
                    {pushing ? <Loader2 className="w-3 h-3 animate-spin mr-1" /> : <FileText className="w-3 h-3 mr-1" />}
                    Gravar no Magento e avisar o cliente
                  </Button>
                </div>
              )}
            </>
          ) : (
            <div className="space-y-3">
              {isTeleVendas ? (
                /* Análise de vínculo para pedidos TeleVendas não encontrados no Magento */
                <div className={`p-3 rounded-lg border ${vendorLinkReason ? "bg-blue-500/10 border-blue-500/30" : "bg-muted/30 border-border"}`}>
                  <div className="flex items-start justify-between gap-2 mb-2">
                    <div className="flex items-start gap-2.5">
                      <Tag className={`w-4 h-4 mt-0.5 shrink-0 ${vendorLinkReason ? "text-blue-500" : "text-muted-foreground"}`} />
                      <div>
                        <p className={`text-sm font-semibold ${vendorLinkReason ? "text-blue-700 dark:text-blue-300" : ""}`}>
                          {vendorLinkReason
                            ? `Vínculo com vendedora${isRealVendedora ? ` ${vendedoraNorm}` : ""} identificado`
                            : "Sem vínculo com vendedora identificado"}
                        </p>
                        <p className="text-xs text-muted-foreground mt-0.5">
                          {vendorLinkReason || "Nenhum cupom, observação do pedido ou nota Magento contém o nome da vendedora."}
                        </p>
                        {sale.requisicao_parceiro && (
                          <p className="text-xs text-muted-foreground mt-1">
                            Magento #{sale.requisicao_parceiro} — não encontrado na base local
                          </p>
                        )}
                      </div>
                    </div>
                    {sale.requisicao_parceiro && (
                      <Button variant="outline" size="sm" onClick={fetchMagento} disabled={loading}
                        className="h-7 gap-1.5 text-xs shrink-0">
                        {loading ? <Loader2 className="w-3 h-3 animate-spin" /> : <RefreshCw className="w-3 h-3" />}
                        Buscar
                      </Button>
                    )}
                  </div>
                  <div className="grid grid-cols-3 gap-1.5 text-[11px] border-t border-border/40 pt-2">
                    <div className={`flex items-center gap-1 px-2 py-1 rounded ${couponCode ? "bg-green-500/20 text-green-700 dark:text-green-300 font-medium" : "text-muted-foreground"}`}>
                      <Tag className="w-3 h-3 shrink-0" />
                      {couponCode ? `Cupom ✓` : "Sem cupom"}
                    </div>
                    <div className={`flex items-center gap-1 px-2 py-1 rounded ${isRealVendedora && observacoesLow.includes(vendedoraLow) ? "bg-blue-500/20 text-blue-700 dark:text-blue-300 font-medium" : "text-muted-foreground"}`}>
                      <FileText className="w-3 h-3 shrink-0" />
                      {isRealVendedora && observacoesLow.includes(vendedoraLow) ? "Obs. pedido ✓" : "Sem obs."}
                    </div>
                    <div className={`flex items-center gap-1 px-2 py-1 rounded ${isRealVendedora && magentoNoteLow.includes(vendedoraLow) ? "bg-blue-500/20 text-blue-700 dark:text-blue-300 font-medium" : "text-muted-foreground"}`}>
                      <MessageSquare className="w-3 h-3 shrink-0" />
                      {isRealVendedora && magentoNoteLow.includes(vendedoraLow) ? "Obs. Magento ✓" : "Sem nota"}
                    </div>
                  </div>

                  {/* Campo laranja: busca o pedido direto no Magento */}
                  <div className="border-t border-border/40 pt-2">
                    <div className="flex items-center gap-1.5">
                      <Input
                        value={liveSearch?.term ?? ""}
                        onChange={(e) => setLiveSearch({ term: e.target.value, seller: vendedoraNorm })}
                        onKeyDown={(e) => {
                          if (e.key === "Enter") void runLiveSearch(liveSearch?.term ?? "");
                        }}
                        placeholder="Buscar no Magento por pedido, cliente, cupom ou vendedora..."
                        className="h-7 text-xs border-amber-400/60 bg-amber-500/5 focus-visible:ring-amber-400/40"
                      />
                      <Button
                        size="sm"
                        onClick={() => void runLiveSearch(liveSearch?.term ?? "")}
                        disabled={liveSearching || !(liveSearch?.term ?? "").trim()}
                        className="h-7 gap-1.5 text-xs shrink-0 bg-amber-500 hover:bg-amber-600 text-white"
                      >
                        {liveSearching ? <Loader2 className="w-3 h-3 animate-spin" /> : <Search className="w-3 h-3" />}
                        Buscar
                      </Button>
                    </div>

                    {liveError && (
                      <p className="mt-1.5 text-[11px] text-amber-700 dark:text-amber-300">{liveError}</p>
                    )}

                    {liveResult?.candidates?.length > 0 && (
                      <div className="mt-2 space-y-1.5">
                        {liveResult.candidates.map((c: any) => (
                          <div
                            key={c.entity_id}
                            className="rounded-md border border-amber-400/50 bg-amber-500/10 px-2.5 py-2 text-xs"
                          >
                            <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
                              <span className="font-bold">Magento #{c.increment_id}</span>
                              <span className="text-amber-800 dark:text-amber-200">
                                {[c.customer_firstname, c.customer_lastname].filter(Boolean).join(" ")}
                              </span>
                              {c.coupon_code && (
                                <span className="inline-flex items-center gap-1 font-medium">
                                  <Tag className="w-3 h-3" /> {c.coupon_code}
                                </span>
                              )}
                              {c.seller && (
                                <span className="inline-flex items-center gap-1 font-medium text-amber-900 dark:text-amber-100">
                                  <User className="w-3 h-3" /> {c.seller}
                                </span>
                              )}
                              <span className="ml-auto font-semibold">
                                {Number(c.grand_total || 0).toLocaleString("pt-BR", { style: "currency", currency: "BRL" })}
                              </span>
                            </div>
                            <div className="mt-0.5 text-[11px] text-amber-800/80 dark:text-amber-200/80">
                              {c.status}
                              {c.created_at ? ` — ${new Date(c.created_at).toLocaleString("pt-BR")}` : ""}
                              {c.payment_method ? ` — ${c.payment_method}` : ""}
                            </div>
                          </div>
                        ))}
                      </div>
                    )}

                    {liveResult && liveResult.candidates?.length === 0 && !liveError && (
                      <p className="mt-1.5 text-[11px] text-amber-700 dark:text-amber-300">
                        Nenhum pedido encontrado no Magento para “{liveResult.term ?? liveSearch?.term}”.
                      </p>
                    )}
                  </div>
                </div>
              ) : (
                <div className="bg-amber-500/15 border-l-4 border-amber-400 p-3 rounded-r text-amber-800 dark:text-amber-300 text-sm flex items-center justify-between">
                  <div className="flex items-center gap-2">
                    <AlertTriangle className="w-4 h-4 shrink-0" />
                    <span>
                      {sale.requisicao_parceiro
                        ? <>Requisição parceiro <b>#{sale.requisicao_parceiro}</b> ainda não foi validada no Magento.</>
                        : "Pedido sem Requisição Parceiro — origem direta com o cliente (não veio do Magento)."}
                    </span>
                  </div>
                  {sale.requisicao_parceiro && (
                    <Button variant="outline" size="sm" onClick={fetchMagento} disabled={loading}
                      className="h-7 gap-1.5 text-xs shrink-0 border-amber-400/50 hover:bg-amber-500/10">
                      {loading ? <Loader2 className="w-3 h-3 animate-spin" /> : <RefreshCw className="w-3 h-3" />}
                      Buscar agora
                    </Button>
                  )}
                </div>
              )}
            </div>
          )}
        </div>

        {/* Histórico completo do cliente */}
        <div className="border-t border-border pt-3 mt-3">
          <div className="flex items-center justify-between gap-2 mb-2 flex-wrap">
            <p className="text-xs font-mono uppercase tracking-wider text-muted-foreground flex items-center gap-1.5">
              <History className="w-3 h-3" /> Histórico do Cliente
              <span className="text-[10px] text-accent">({filteredHistory.length}{filteredHistory.length !== history.length ? `/${history.length}` : ""} NFs)</span>
            </p>
            <div className="relative">
              <Search className="w-3 h-3 absolute left-2 top-1/2 -translate-y-1/2 text-muted-foreground" />
              <Input
                value={histQuery}
                onChange={(e) => setHistQuery(e.target.value)}
                placeholder="Buscar por NF, cliente ou Magento..."
                className="h-7 pl-7 text-xs w-64"
              />
            </div>
          </div>
          {historyLoading ? (
            <div className="flex items-center gap-2 py-3 text-xs text-muted-foreground">
              <Loader2 className="w-3.5 h-3.5 animate-spin" /> Carregando histórico...
            </div>
          ) : filteredHistory.length === 0 ? (
            <p className="text-xs text-muted-foreground italic py-2">Nenhum pedido encontrado.</p>
          ) : (
            <div className="overflow-x-auto border border-border rounded-md max-h-64 overflow-y-auto">
              <table className="w-full text-xs">
                <thead className="bg-secondary/40 sticky top-0">
                  <tr>
                    <th className="text-left px-2 py-1.5 font-mono text-[10px] uppercase text-muted-foreground">Data/Hora</th>
                    <th className="text-left px-2 py-1.5 font-mono text-[10px] uppercase text-muted-foreground">NF</th>
                    <th className="text-left px-2 py-1.5 font-mono text-[10px] uppercase text-muted-foreground">Magento</th>
                    <th className="text-left px-2 py-1.5 font-mono text-[10px] uppercase text-muted-foreground">Vendedora</th>
                    <th className="text-left px-2 py-1.5 font-mono text-[10px] uppercase text-muted-foreground">Status</th>
                    <th className="text-right px-2 py-1.5 font-mono text-[10px] uppercase text-muted-foreground">Total</th>
                  </tr>
                </thead>
                <tbody>
                  {filteredHistory.map((h) => (
                    <tr key={h.id} className={`border-t border-border ${h.numero_pedido === sale.numero_pedido ? "bg-primary/10" : ""}`}>
                      <td className="px-2 py-1.5 font-mono text-muted-foreground whitespace-nowrap">
                        {h.data_pedido ? new Date(h.data_pedido).toLocaleString("pt-BR") : "—"}
                      </td>
                      <td className="px-2 py-1.5 font-mono text-primary font-bold">{h.numero_pedido || "—"}</td>
                      <td className="px-2 py-1.5 font-mono text-accent">{h.requisicao_parceiro || "—"}</td>
                      <td className="px-2 py-1.5 truncate max-w-[140px]">{h.vendedora || "—"}</td>
                      <td className="px-2 py-1.5 text-[10px]">{h.status || "—"}</td>
                      <td className="px-2 py-1.5 text-right font-mono">{brl(h.valor_sem_frete ?? h.valor_total)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      </DialogContent>

      <WhatsAppSendModal
        open={whatsappOpen}
        onOpenChange={setWhatsappOpen}
        contactName={sale.nome_cliente || sale.cliente || "Cliente"}
        contactPhone={""}
        defaultMessage={`Olá! Estamos entrando em contato sobre o pedido #${sale.numero_pedido}. Como podemos ajudar?`}
      />
    </Dialog>
  );
}
