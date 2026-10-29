import { useCallback, useEffect, useState } from "react";
import { CheckCircle2, Loader2, RefreshCw, ShieldCheck, XCircle } from "lucide-react";
import { Card } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/hooks/useAuth";
import { toast } from "sonner";
import { conversionByBucket, discountPct, type DiscOrder } from "@/lib/intelligence/discounts";

interface Item { sku: string; name: string; quantity: number; unit_price: number; discount_pct: number; margin_pct: number | null; reason: "desconto" | "margem" }
interface Request {
  id: string; requested_by: string; seller_name: string | null; customer_name: string | null; payment_mode: string | null;
  max_allowed_pct: number; requested_pct: number; total_value: number | null; items: Item[]; reason: string | null;
  status: "pending" | "approved" | "rejected" | "canceled"; decided_by_name: string | null; decision_note: string | null;
  decided_at: string | null; created_at: string;
}

const brl = (v: number | null | undefined) => (v ?? 0).toLocaleString("pt-BR", { style: "currency", currency: "BRL" });
const STATUS = {
  pending: { label: "Pendente", cls: "bg-amber-500/15 text-amber-600" },
  approved: { label: "Liberado", cls: "bg-emerald-500/15 text-emerald-600" },
  rejected: { label: "Recusado", cls: "bg-rose-500/15 text-rose-600" },
  canceled: { label: "Cancelado", cls: "bg-muted text-muted-foreground" },
} as const;
const VALIDITY_MIN = 60;

export default function PdvAprovacoesPage() {
  const { user, isAdmin } = useAuth();
  const [rows, setRows] = useState<Request[]>([]);
  const [loading, setLoading] = useState(true);
  const [maxPct, setMaxPct] = useState("");
  const [savingMax, setSavingMax] = useState(false);
  const [pinStatus, setPinStatus] = useState<{ configured: boolean; updated_at?: string } | null>(null);
  const [newPin, setNewPin] = useState("");
  const [savingPin, setSavingPin] = useState(false);
  const [caps, setCaps] = useState<Record<string, string>>({});
  const [notes, setNotes] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState<string | null>(null);
  const [discHistory, setDiscHistory] = useState<DiscOrder[]>([]);

  const load = useCallback(async () => {
    const { data, error } = await supabase.from("pdv_discount_requests" as any).select("*").order("created_at", { ascending: false }).limit(100);
    if (error) toast.error("Erro ao carregar solicitações: " + error.message);
    setRows((data as any) || []);
    setLoading(false);
  }, []);

  useEffect(() => {
    load();
    (supabase as any).from("pdv_orders").select("seller_id, seller_name, subtotal, discount_value, total_value, status, items").gte("created_at", new Date(Date.now() - 180 * 86400000).toISOString()).limit(5000).then(({ data }: any) => setDiscHistory(data || []));
    (supabase as any).rpc("pdv_admin_pin_status").then(({ data }: any) => { if (data) setPinStatus(data); });
    supabase.rpc("get_pdv_max_discount" as any).then(({ data }) => { if (data != null) setMaxPct(String(data)); });
    const ch = supabase.channel("pdv-disc-admin-page")
      .on("postgres_changes", { event: "*", schema: "public", table: "pdv_discount_requests" }, () => load())
      .subscribe();
    return () => { supabase.removeChannel(ch); };
  }, [load]);

  const saveMax = async () => {
    const v = parseFloat(maxPct.replace(",", "."));
    if (!Number.isFinite(v) || v < 0 || v > 100) return toast.error("Informe um percentual entre 0 e 100.");
    setSavingMax(true);
    const { error } = await supabase.rpc("set_pdv_max_discount" as any, { _pct: v });
    setSavingMax(false);
    if (error) return toast.error(error.message);
    toast.success(`Teto de desconto do vendedor: ${v}%`);
  };

  const savePin = async () => {
    if (newPin.trim().length < 6) return toast.error("O PIN precisa ter pelo menos 6 caracteres.");
    setSavingPin(true);
    const { error } = await (supabase as any).rpc("set_pdv_admin_pin", { _pin: newPin.trim() });
    setSavingPin(false);
    if (error) return toast.error(error.message);
    setNewPin("");
    setPinStatus({ configured: true, updated_at: new Date().toISOString() });
    toast.success("PIN de liberação atualizado. Liberações anteriores por PIN foram invalidadas.");
  };

  const decide = async (r: Request, approve: boolean) => {
    setBusy(r.id);
    try {
      const now = new Date();
      let approved_items: Record<string, number> | null = null;
      if (approve) {
        const cap = parseFloat((caps[r.id] ?? "").replace(",", "."));
        approved_items = {};
        r.items.forEach((i) => { approved_items![i.sku] = Number.isFinite(cap) ? Math.min(i.discount_pct, cap) : i.discount_pct; });
      }
      const meta = (user?.user_metadata as any) || {};
      const { error } = await supabase.from("pdv_discount_requests" as any).update({
        status: approve ? "approved" : "rejected",
        approved_items,
        decided_by: user?.id,
        decided_by_name: meta.full_name || user?.email || "Administrador",
        decided_at: now.toISOString(),
        decision_note: (notes[r.id] || "").trim() || null,
        expires_at: approve ? new Date(now.getTime() + VALIDITY_MIN * 60000).toISOString() : null,
      } as any).eq("id", r.id).eq("status", "pending");
      if (error) throw error;
      toast.success(approve ? "Desconto liberado para o vendedor." : "Solicitação recusada.");
      load();
    } catch (e: any) { toast.error(e.message); } finally { setBusy(null); }
  };

  if (!isAdmin) return <p className="p-6 text-sm text-muted-foreground">Apenas administradores acessam as aprovações de desconto.</p>;

  const pending = rows.filter((r) => r.status === "pending");
  const history = rows.filter((r) => r.status !== "pending");

  return (
    <div className="p-3 sm:p-6 space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-black flex items-center gap-2"><ShieldCheck className="h-5 w-5 text-primary" /> Aprovações de desconto</h1>
          <p className="text-xs text-muted-foreground">Pedidos do PDV que passaram do teto do vendedor aguardam sua liberação aqui.</p>
        </div>
        <Button size="sm" variant="outline" onClick={load} aria-label="Atualizar"><RefreshCw className="h-4 w-4" /></Button>
      </div>

      <Card className="p-3 flex flex-wrap items-center gap-3">
        <span className="text-xs font-bold uppercase tracking-widest">Desconto máximo do vendedor</span>
        <Input value={maxPct} onChange={(e) => setMaxPct(e.target.value)} className="h-8 w-20 text-xs" inputMode="decimal" />
        <span className="text-xs">%</span>
        <Button size="sm" className="h-8" onClick={saveMax} disabled={savingMax}>{savingMax ? "Salvando..." : "Salvar"}</Button>
        <span className="text-[11px] text-muted-foreground">Acima disso o vendedor precisa de liberação. Cliente cadastrado mantém os 2% automáticos.</span>
      </Card>

      <Card className="p-3 flex flex-wrap items-center gap-3">
        <span className="text-xs font-bold uppercase tracking-widest">PIN de liberação presencial</span>
        <Input type="password" autoComplete="new-password" value={newPin} onChange={(e) => setNewPin(e.target.value)} placeholder="Novo PIN (mín. 6)" className="h-8 w-44 text-xs" />
        <Button size="sm" className="h-8" onClick={savePin} disabled={savingPin || !newPin}>{savingPin ? "Salvando..." : pinStatus?.configured ? "Trocar PIN" : "Definir PIN"}</Button>
        <span className="text-[11px] text-muted-foreground">
          {pinStatus?.configured ? `Definido em ${pinStatus.updated_at ? new Date(pinStatus.updated_at).toLocaleString("pt-BR") : "—"}.` : "Ainda não definido: a liberação por PIN fica bloqueada."} O PIN é guardado com hash e validado no servidor; nunca é exibido.
        </span>
      </Card>

      <h2 className="text-sm font-black">Pendentes ({pending.length})</h2>
      {loading ? <Loader2 className="h-6 w-6 animate-spin mx-auto" /> : pending.length === 0 ? (
        <Card className="p-6 text-center text-xs text-muted-foreground">Nenhuma solicitação pendente.</Card>
      ) : pending.map((r) => (
        <Card key={r.id} className="p-3 space-y-2 border-amber-500/40">
          <div className="flex flex-wrap justify-between gap-2 text-xs">
            <div>
              <p className="font-black text-sm">{r.seller_name || "Vendedor"} pede {r.requested_pct}% de desconto</p>
              <p className="text-muted-foreground">Cliente: {r.customer_name || "—"} · Pagamento: <b>{r.payment_mode === "vista" ? "à vista" : "a prazo"}</b> · Total: <b>{brl(r.total_value)}</b> · teto dele: {r.max_allowed_pct}%</p>
            </div>
            <span className="text-muted-foreground">{new Date(r.created_at).toLocaleString("pt-BR", { dateStyle: "short", timeStyle: "short" })}</span>
          </div>
          <div className="rounded border divide-y text-xs">
            {r.items.map((i) => (
              <div key={i.sku} className="p-2 flex justify-between gap-2">
                <span className="min-w-0 truncate"><b>SKU {i.sku}</b> · {i.name} · {i.quantity}x {brl(i.unit_price)}</span>
                <span className="shrink-0 font-mono">{i.discount_pct}% ({brl(i.unit_price * i.quantity * i.discount_pct / 100)}){i.margin_pct != null ? ` · margem ${i.margin_pct.toFixed(1)}%` : ""}</span>
              </div>
            ))}
          </div>
          {r.reason && <p className="text-xs italic text-muted-foreground">“{r.reason}”</p>}
          {(() => {
            const mine = discHistory.filter((h) => h.seller_id === r.requested_by);
            const paid = mine.filter((h) => h.status === "paid");
            const avgPaid = paid.length ? paid.reduce((a, h) => a + discountPct(h), 0) / paid.length : null;
            const bk = conversionByBucket(discHistory).find((b) => b.label === (r.requested_pct > 10 ? "acima de 10%" : r.requested_pct > 5 ? "5–10%" : r.requested_pct > 2 ? "2–5%" : "até 2%"));
            return (
              <p className="text-[11px] text-muted-foreground rounded bg-muted/50 p-1.5">
                📊 Contexto: {mine.length} propostas do vendedor em 6 meses{avgPaid != null ? `, desconto médio nas pagas ${avgPaid.toFixed(1)}%` : ""}.
                {bk && bk.orders >= 3 ? ` Propostas nessa faixa de desconto convertem ${bk.rate.toFixed(0)}% (${bk.paid}/${bk.orders}) na empresa.` : " Pouco histórico nessa faixa."}
              </p>
            );
          })()}
          <div className="flex flex-wrap items-center gap-2">
            <Input placeholder="Observação (opcional)" value={notes[r.id] || ""} onChange={(e) => setNotes({ ...notes, [r.id]: e.target.value })} className="h-8 text-xs flex-1 min-w-[160px]" />
            <Input placeholder={`Limitar a % (pedido ${r.requested_pct})`} value={caps[r.id] || ""} onChange={(e) => setCaps({ ...caps, [r.id]: e.target.value })} className="h-8 text-xs w-40" inputMode="decimal" />
            <Button size="sm" className="h-8 gap-1 bg-emerald-600 hover:bg-emerald-700 text-white" disabled={busy === r.id} onClick={() => decide(r, true)}><CheckCircle2 className="h-4 w-4" /> Liberar</Button>
            <Button size="sm" variant="outline" className="h-8 gap-1 text-destructive" disabled={busy === r.id} onClick={() => decide(r, false)}><XCircle className="h-4 w-4" /> Recusar</Button>
          </div>
        </Card>
      ))}

      {history.length > 0 && (
        <>
          <h2 className="text-sm font-black pt-2">Histórico</h2>
          <Card className="overflow-x-auto">
            <table className="w-full text-xs">
              <thead className="text-left text-muted-foreground border-b"><tr><th className="p-2">Data</th><th className="p-2">Vendedor</th><th className="p-2">Cliente</th><th className="p-2">%</th><th className="p-2">Pagamento</th><th className="p-2 text-right">Total</th><th className="p-2">Status</th><th className="p-2">Por</th></tr></thead>
              <tbody>
                {history.map((r) => (
                  <tr key={r.id} className="border-b last:border-0">
                    <td className="p-2 whitespace-nowrap">{new Date(r.created_at).toLocaleString("pt-BR", { dateStyle: "short", timeStyle: "short" })}</td>
                    <td className="p-2">{r.seller_name || "—"}</td><td className="p-2">{r.customer_name || "—"}</td>
                    <td className="p-2">{r.requested_pct}%</td><td className="p-2">{r.payment_mode === "vista" ? "À vista" : "A prazo"}</td>
                    <td className="p-2 text-right font-mono">{brl(r.total_value)}</td>
                    <td className="p-2"><Badge variant="outline" className={STATUS[r.status].cls}>{STATUS[r.status].label}</Badge></td>
                    <td className="p-2">{r.decided_by_name || "—"}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </Card>
        </>
      )}
    </div>
  );
}
