import { useEffect, useRef, useState } from "react";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription, DialogFooter } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { supabase } from "@/integrations/supabase/client";
import { toast } from "sonner";
import { CheckCircle2, Clock, Loader2, ShieldAlert, XCircle } from "lucide-react";

export interface BlockedItem {
  sku: string;
  name: string;
  quantity: number;
  unit_price: number;
  discount_pct: number;
  margin_pct: number | null;
  reason: "desconto" | "margem";
}

interface Props {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  blocked: BlockedItem[];
  maxAllowed: number;
  paymentMode: "vista" | "prazo";
  customerName: string;
  totalValue: number;
  sellerName: string;
  /** Chamado quando o admin libera: mapa sku -> % máximo liberado. */
  onApproved: (requestId: string, approved: Record<string, number>) => void;
  /** Alternativa presencial: admin digita o PIN. */
  onUsePin: () => void;
}

type Req = { id: string; status: "pending" | "approved" | "rejected" | "canceled"; approved_items: Record<string, number> | null; decided_by_name: string | null; decision_note: string | null };

const STORAGE = "pdv_pending_request";
const brl = (v: number) => v.toLocaleString("pt-BR", { style: "currency", currency: "BRL" });

export function PDVDiscountApprovalDialog({ open, onOpenChange, blocked, maxAllowed, paymentMode, customerName, totalValue, sellerName, onApproved, onUsePin }: Props) {
  const [req, setReq] = useState<Req | null>(null);
  const [reason, setReason] = useState("");
  const [sending, setSending] = useState(false);
  const notified = useRef<string | null>(null);

  const apply = (r: Req) => {
    setReq(r);
    if (r.status === "approved" && notified.current !== r.id) {
      notified.current = r.id;
      onApproved(r.id, r.approved_items || {});
      toast.success(`Desconto liberado${r.decided_by_name ? ` por ${r.decided_by_name}` : ""}.`);
    }
  };

  // Retoma uma solicitação pendente (ex.: vendedor recarregou a página).
  useEffect(() => {
    if (!open) return;
    let id: string | null = null;
    try { id = sessionStorage.getItem(STORAGE); } catch { /* ignore */ }
    if (!id) { setReq(null); return; }
    supabase.from("pdv_discount_requests" as any).select("id,status,approved_items,decided_by_name,decision_note").eq("id", id).maybeSingle()
      .then(({ data }) => { if (data && (data as any).status !== "canceled") apply(data as any); else { setReq(null); try { sessionStorage.removeItem(STORAGE); } catch { /* ignore */ } } });
  }, [open]);

  // Aguarda a decisão do admin: realtime + consulta periódica de segurança.
  useEffect(() => {
    if (!open || !req || req.status !== "pending") return;
    const channel = supabase
      .channel(`pdv-req-${req.id}`)
      .on("postgres_changes", { event: "UPDATE", schema: "public", table: "pdv_discount_requests", filter: `id=eq.${req.id}` }, (p) => apply(p.new as any))
      .subscribe();
    const timer = setInterval(async () => {
      const { data } = await supabase.from("pdv_discount_requests" as any).select("id,status,approved_items,decided_by_name,decision_note").eq("id", req.id).maybeSingle();
      if (data && (data as any).status !== "pending") apply(data as any);
    }, 6000);
    return () => { supabase.removeChannel(channel); clearInterval(timer); };
  }, [open, req?.id, req?.status]);

  const submit = async () => {
    setSending(true);
    try {
      const { data: u } = await supabase.auth.getUser();
      if (!u.user) throw new Error("Sessão expirada. Entre novamente.");
      const requestedPct = Math.max(...blocked.map((b) => b.discount_pct), 0);
      const { data, error } = await supabase.from("pdv_discount_requests" as any).insert({
        requested_by: u.user.id,
        seller_name: sellerName,
        customer_name: customerName || null,
        payment_mode: paymentMode,
        max_allowed_pct: maxAllowed,
        requested_pct: requestedPct,
        total_value: totalValue,
        items: blocked,
        reason: reason.trim() || null,
      } as any).select("id,status,approved_items,decided_by_name,decision_note").single();
      if (error) throw error;
      try { sessionStorage.setItem(STORAGE, (data as any).id); } catch { /* ignore */ }
      notified.current = null;
      setReq(data as any);
      toast.success("Solicitação enviada ao administrador.");
    } catch (e: any) {
      toast.error("Não foi possível solicitar: " + e.message);
    } finally { setSending(false); }
  };

  const cancel = async () => {
    if (req) await supabase.from("pdv_discount_requests" as any).update({ status: "canceled" } as any).eq("id", req.id);
    try { sessionStorage.removeItem(STORAGE); } catch { /* ignore */ }
    setReq(null);
  };

  const reset = () => { try { sessionStorage.removeItem(STORAGE); } catch { /* ignore */ } setReq(null); setReason(""); };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-lg">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2 text-amber-500"><ShieldAlert className="w-5 h-5" /> Liberação de desconto</DialogTitle>
          <DialogDescription>
            Seu teto é <b>{maxAllowed}%</b>. Os itens abaixo precisam da aprovação de um administrador para o pedido continuar.
          </DialogDescription>
        </DialogHeader>

        <div className="rounded-lg border text-xs divide-y max-h-48 overflow-y-auto">
          {(req ? (req as any).items ?? blocked : blocked).map((b: BlockedItem) => (
            <div key={b.sku} className="p-2 flex justify-between gap-2">
              <div className="min-w-0"><p className="font-bold truncate">{b.name}</p><p className="text-muted-foreground font-mono">SKU {b.sku} · {b.quantity}x {brl(b.unit_price)}</p></div>
              <div className="text-right shrink-0">
                <p className="font-black">{b.discount_pct}% off</p>
                <p className="text-muted-foreground">{b.reason === "margem" ? `margem ${b.margin_pct?.toFixed(1) ?? "?"}%` : `teto ${maxAllowed}%`}</p>
              </div>
            </div>
          ))}
        </div>
        <p className="text-xs text-muted-foreground">Pagamento: <b>{paymentMode === "vista" ? "à vista" : "a prazo"}</b> · Total: <b>{brl(totalValue)}</b>{customerName ? ` · Cliente: ${customerName}` : ""}</p>

        {!req && (
          <Textarea placeholder="Justificativa para o administrador (ex.: cliente fecha hoje, concorrente com preço menor)" value={reason} onChange={(e) => setReason(e.target.value)} className="min-h-[70px] text-xs" />
        )}

        {req?.status === "pending" && (
          <div className="rounded-lg border border-amber-500/40 bg-amber-500/10 p-3 text-sm flex items-center gap-2">
            <Loader2 className="w-4 h-4 animate-spin text-amber-500" /> Aguardando o administrador liberar... <Clock className="w-4 h-4 ml-auto text-muted-foreground" />
          </div>
        )}
        {req?.status === "approved" && (
          <div className="rounded-lg border border-emerald-500/40 bg-emerald-500/10 p-3 text-sm flex items-start gap-2">
            <CheckCircle2 className="w-4 h-4 text-emerald-600 mt-0.5" />
            <div>Liberado{req.decided_by_name ? ` por ${req.decided_by_name}` : ""}. {req.decision_note && <span className="text-muted-foreground">“{req.decision_note}”</span>}
              {Object.entries(req.approved_items || {}).map(([sku, pct]) => <p key={sku} className="text-xs font-mono">SKU {sku}: até {pct}%</p>)}
            </div>
          </div>
        )}
        {req?.status === "rejected" && (
          <div className="rounded-lg border border-destructive/40 bg-destructive/10 p-3 text-sm flex items-start gap-2">
            <XCircle className="w-4 h-4 text-destructive mt-0.5" />
            <div>Desconto recusado{req.decided_by_name ? ` por ${req.decided_by_name}` : ""}. {req.decision_note && <span>“{req.decision_note}”</span>}<p className="text-xs text-muted-foreground">Reduza o desconto até {maxAllowed}% ou faça uma nova solicitação.</p></div>
          </div>
        )}

        <DialogFooter className="gap-2 sm:justify-between">
          <Button variant="ghost" size="sm" className="text-[11px]" onClick={onUsePin}>Admin presente? Usar PIN</Button>
          <div className="flex gap-2">
            {!req && <Button onClick={submit} disabled={sending || blocked.length === 0} className="bg-amber-600 hover:bg-amber-700 text-white">{sending && <Loader2 className="w-4 h-4 animate-spin mr-1" />}Solicitar liberação</Button>}
            {req?.status === "pending" && <Button variant="outline" onClick={cancel}>Cancelar solicitação</Button>}
            {req?.status === "rejected" && <Button variant="outline" onClick={reset}>Nova solicitação</Button>}
            {req?.status === "approved" && <Button onClick={() => onOpenChange(false)}>Continuar pedido</Button>}
          </div>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
