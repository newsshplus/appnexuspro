import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { supabase } from "@/integrations/supabase/client";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Loader2, Package, Tag, MessageSquare, CreditCard, Truck, User, MapPin, Building2, Calendar, DollarSign, Search, History, RefreshCw, AlertTriangle, FileText, CheckCircle } from "lucide-react";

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
    comments: any[];
    totals: any | null;
    payment?: any | null;
    tracking?: any | null;
    source?: any | null;
  }>({ customer_note: null, comments: [], totals: null, payment: null, tracking: null, source: null });
  const [pushing, setPushing] = useState(false);
  const [nfeKey, setNfeKey] = useState("");
  const [trackingUrl, setTrackingUrl] = useState("");

  const incrementId = magento?.increment_id || (sale as any)?.requisicao_parceiro || null;

  const fetchMagento = useCallback(async () => {
    if (!incrementId) return;
    setLoading(true);
    try {
      const { data } = await supabase.functions.invoke("magento-order-details", {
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
      await supabase.functions.invoke("magento-order-details", {
        body: { incrementId, action: "push", nfeKey, trackingUrl },
      });
      await fetchMagento();
    } catch (e) {
      console.warn("[sale-detail] pushToMagento:", e);
    } finally {
      setPushing(false);
    }
  }, [incrementId, nfeKey, trackingUrl, fetchMagento]);

  useEffect(() => {
    let cancel = false;
    setMagento(null);
    setItems([]);
    setMagentoNotes({ customer_note: null, comments: [], totals: null });

    const run = async () => {
      setLoading(true);
      try {
        let magentoNum = (sale?.requisicao_parceiro || "").toString().trim().replace(/^"|"$/g, "");
        if (!magentoNum && sale?.numero_pedido) {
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
        if (magentoNum && sale && !sale.requisicao_parceiro) {
          (sale as any).requisicao_parceiro = magentoNum;
        }

        if (found?.id) {
          const { data: its } = await supabase
            .from("magento_order_items")
            .select("sku,name,qty_ordered,price,row_total")
            .eq("order_id", found.id);
          if (!cancel) setItems((its as any) || []);
        }

        if (found?.increment_id) {
          try {
            const { data: notesData } = await supabase.functions.invoke("magento-order-details", {
              body: { incrementId: found.increment_id },
            });
            if (!cancel && notesData) {
              setMagentoNotes({
                customer_note: notesData.customer_note || null,
                comments: notesData.comments || [],
                totals: notesData.totals || null,
              });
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
    if (sale) void run();
    return () => { cancel = true; };
  }, [sale]);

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
  const isMagentoPulled = isTeleVendas && !!magento && !!sale.vendedora && sale.vendedora.trim().toUpperCase() !== "HF";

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
              <span className="ml-2 text-xs font-normal text-accent" title="Nº do pedido no Magento">
                · Magento #{sale.requisicao_parceiro}
              </span>
            )}
          </DialogTitle>
        </DialogHeader>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-x-6 gap-y-1 border-b border-border pb-3 mb-3">
          <Field label="Cliente" icon={User} value={(sale.nome_cliente ? `${sale.nome_cliente} (cód. ${sale.cliente})` : sale.cliente)} />
          <Field label="Vendedora" icon={User} value={sale.vendedora} />
          <Field label="Data" icon={Calendar} value={new Date(sale.data_pedido).toLocaleDateString("pt-BR")} />
          <Field label="Empresa" icon={Building2} value={sale.empresa} />
          <Field label="Canal" icon={Tag} value={sale.canal} />
          <Field label="Categoria" icon={Tag} value={sale.categoria} />
          <Field label="Matriz/Filial" value={sale.matriz_filial} />
          <Field label="Tipo Cliente" value={sale.tipo_cliente} />
          <Field label="Cidade / UF" icon={MapPin} value={[sale.cidade, sale.estado].filter(Boolean).join(" / ")} />
          <Field label="Forma Pagamento" icon={CreditCard} value={sale.forma_pagto} />
          <Field label="Tipo Frete" icon={Truck} value={sale.tipo_frete} />
          <Field label="Transportadora / ICMS" value={sale.icms_uf_destino ? brl(sale.icms_uf_destino) : undefined} />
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
              <Loader2 className="w-3.5 h-3.5 animate-spin" /> Buscando dados...
            </div>
          ) : magento ? (
            <>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-x-6 gap-y-1 mb-3">
                <Field label="Increment ID" value={magento.increment_id} />
                <Field label="Status Magento" value={magento.status} />
                <Field label="Data Pedido" value={new Date(magento.order_date).toLocaleString("pt-BR")} />
                <Field label="Total Magento" value={brl(magentoNotes.totals?.grand_total ?? magento.total_amount)} />
              </div>

              <div className="mt-4 p-4 rounded-xl border border-border bg-card shadow-sm">
                <h4 className="text-xs font-mono uppercase tracking-wider text-muted-foreground mb-3 flex items-center gap-2">
                  <Truck className="w-4 h-4 text-primary" /> Comparação de Frete
                </h4>
                <div className="grid grid-cols-2 gap-4">
                  <div className="p-3 bg-secondary/30 rounded-lg border border-border/50">
                    <p className="text-[10px] uppercase text-muted-foreground font-semibold mb-1">Nota Fiscal (NFe)</p>
                    <p className="text-lg font-mono font-bold text-foreground">{brl(sale.valor_frete)}</p>
                  </div>
                  <div className="p-3 bg-secondary/30 rounded-lg border border-border/50">
                    <p className="text-[10px] uppercase text-muted-foreground font-semibold mb-1">Calculado no Magento</p>
                    <p className="text-lg font-mono font-bold text-foreground">{brl(magentoNotes.totals?.shipping_amount ?? magento.shipping_amount)}</p>
                  </div>
                </div>
                <div className="mt-3">
                  {(() => {
                    const freteNfe = Number(sale.valor_frete || 0);
                    const freteMagento = Number(magentoNotes.totals?.shipping_amount ?? magento.shipping_amount ?? 0);
                    const diff = freteNfe - freteMagento;
                    const diffPct = freteMagento > 0 ? (Math.abs(diff) / freteMagento) * 100 : 0;
                    
                    if (Math.abs(diff) <= 0.01) {
                      return (
                        <Badge className="bg-emerald-500/10 text-emerald-500 border-emerald-500/20 w-full justify-center py-1.5 text-sm gap-2">
                          <CheckCircle className="w-4 h-4" /> Frete Batido (Valores Idênticos)
                        </Badge>
                      );
                    } else {
                      return (
                        <Badge className="bg-red-500/10 text-red-500 border-red-500/20 w-full justify-center py-1.5 text-sm gap-2 flex-col sm:flex-row items-center">
                          <AlertTriangle className="w-4 h-4" /> 
                          <span>Divergência de {brl(Math.abs(diff))} ({diffPct.toFixed(1)}%)</span>
                          <span className="text-[10px] ml-1">({diff > 0 ? 'NFe maior' : 'Magento maior'})</span>
                        </Badge>
                      );
                    }
                  })()}
                </div>
              </div>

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
            </>
          ) : (
            <div className="bg-amber-500/15 p-3 rounded text-amber-800 dark:text-amber-300 text-sm flex items-center gap-2">
              <AlertTriangle className="w-4 h-4" /> Pedido não localizado ou sem Requisição Parceiro.
            </div>
          )}
        </div>
      </DialogContent>
    </Dialog>
  );
}
