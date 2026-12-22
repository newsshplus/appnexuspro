import { startLoading, useOnDataChanged } from "@/lib/data-refresh";
import { useEffect, useMemo, useState } from "react";
import { Loader2, RefreshCw, Send, ShoppingCart, CheckCircle2, TrendingUp, MessageCircle } from "lucide-react";
import { Card } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/hooks/useAuth";
import { toast } from "sonner";

interface PdvOrder {
  id: string;
  seller_id: string | null;
  seller_name: string | null;
  customer_name: string | null;
  customer_email: string | null;
  customer_phone: string | null;
  total_value: number | null;
  status: "draft" | "awaiting_payment" | "sent" | "paid" | "canceled" | "expired";
  source: "pdv" | "abandoned_cart" | "whatsapp";
  payment_link: string | null;
  sent_via_whatsapp_at: string | null;
  created_at: string;
}

const STATUS: Record<PdvOrder["status"], { label: string; cls: string }> = {
  draft: { label: "Rascunho", cls: "bg-muted text-muted-foreground" },
  awaiting_payment: { label: "Aguardando pagamento", cls: "bg-amber-500/15 text-amber-600" },
  sent: { label: "Enviada no WhatsApp", cls: "bg-blue-500/15 text-blue-600" },
  paid: { label: "Paga", cls: "bg-emerald-500/15 text-emerald-600" },
  canceled: { label: "Cancelada", cls: "bg-rose-500/15 text-rose-600" },
  expired: { label: "Expirada", cls: "bg-muted text-muted-foreground" },
};

const brl = (v: number | null | undefined) =>
  (v ?? 0).toLocaleString("pt-BR", { style: "currency", currency: "BRL" });

/** Relatório de funil do PDV: propostas -> enviadas no WhatsApp -> pagas, por vendedor e origem. */
export default function PdvPropostasPage() {
  const { isAdmin } = useAuth();
  const [orders, setOrders] = useState<PdvOrder[]>([]);
  const [loading, setLoading] = useState(true);
  const [days, setDays] = useState(30);
  const [q, setQ] = useState("");

  const load = async () => {
    setLoading(startLoading());
    const since = new Date(Date.now() - days * 86400000).toISOString();
    const { data, error } = await (supabase as any)
      .from("pdv_orders")
      .select("id, seller_id, seller_name, customer_name, customer_email, customer_phone, total_value, status, source, payment_link, sent_via_whatsapp_at, created_at")
      .gte("created_at", since)
      .order("created_at", { ascending: false })
      .limit(500);
    if (error) toast.error("Erro ao carregar propostas: " + error.message);
    setOrders((data as PdvOrder[]) || []);
    setLoading(false);
  };
  useEffect(() => { load(); }, [days]);
  useOnDataChanged(load);

  const markPaid = async (id: string) => {
    const { error } = await (supabase as any).from("pdv_orders").update({ status: "paid", updated_at: new Date().toISOString() }).eq("id", id);
    if (error) return toast.error(error.message);
    setOrders((p) => p.map((o) => (o.id === id ? { ...o, status: "paid" } : o)));
  };

  const filtered = useMemo(() => {
    const t = q.trim().toLowerCase();
    return t
      ? orders.filter((o) => [o.customer_name, o.customer_email, o.customer_phone, o.seller_name].some((v) => (v || "").toLowerCase().includes(t)))
      : orders;
  }, [orders, q]);

  const kpi = useMemo(() => {
    const paid = filtered.filter((o) => o.status === "paid");
    const sent = filtered.filter((o) => o.sent_via_whatsapp_at);
    const sum = (l: PdvOrder[]) => l.reduce((a, o) => a + (o.total_value || 0), 0);
    return {
      total: filtered.length, value: sum(filtered),
      sent: sent.length, paid: paid.length, paidValue: sum(paid),
      conv: filtered.length ? (paid.length / filtered.length) * 100 : 0,
      fromCarts: filtered.filter((o) => o.source === "abandoned_cart").length,
    };
  }, [filtered]);

  const bySeller = useMemo(() => {
    const m = new Map<string, { name: string; n: number; paid: number; value: number }>();
    filtered.forEach((o) => {
      const k = o.seller_id || "—";
      const cur = m.get(k) || { name: o.seller_name || "Sem vendedor", n: 0, paid: 0, value: 0 };
      cur.n++; if (o.status === "paid") { cur.paid++; cur.value += o.total_value || 0; }
      m.set(k, cur);
    });
    return [...m.values()].sort((a, b) => b.value - a.value);
  }, [filtered]);

  return (
    <div className="p-3 sm:p-6 space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-black flex items-center gap-2"><Send className="h-5 w-5 text-primary" /> Propostas do PDV</h1>
          <p className="text-xs text-muted-foreground">{isAdmin ? "Todas as propostas da equipe" : "Suas propostas"} — do PDV e de carrinhos abandonados recuperados.</p>
        </div>
        <div className="flex items-center gap-2">
          {[7, 30, 90].map((d) => (
            <Button key={d} size="sm" variant={days === d ? "default" : "outline"} className="h-8 text-xs" onClick={() => setDays(d)}>{d} dias</Button>
          ))}
          <Button size="sm" variant="outline" className="h-8" onClick={load} aria-label="Atualizar"><RefreshCw className="h-4 w-4" /></Button>
        </div>
      </div>

      <div className="grid grid-cols-2 lg:grid-cols-5 gap-3">
        {[
          { icon: ShoppingCart, label: "Propostas", value: String(kpi.total), sub: brl(kpi.value) },
          { icon: MessageCircle, label: "Enviadas no WhatsApp", value: String(kpi.sent), sub: kpi.total ? `${((kpi.sent / kpi.total) * 100).toFixed(0)}% das propostas` : "—" },
          { icon: CheckCircle2, label: "Pagas", value: String(kpi.paid), sub: brl(kpi.paidValue) },
          { icon: TrendingUp, label: "Conversão", value: `${kpi.conv.toFixed(1)}%`, sub: "pagas / propostas" },
          { icon: ShoppingCart, label: "De carrinhos abandonados", value: String(kpi.fromCarts), sub: "recuperação via PDV" },
        ].map((k) => (
          <Card key={k.label} className="p-3">
            <p className="text-[10px] uppercase tracking-widest text-muted-foreground flex items-center gap-1"><k.icon className="h-3 w-3" /> {k.label}</p>
            <p className="text-2xl font-black mt-1">{k.value}</p>
            <p className="text-[11px] text-muted-foreground">{k.sub}</p>
          </Card>
        ))}
      </div>

      {isAdmin && bySeller.length > 0 && (
        <Card className="p-3">
          <p className="text-xs font-bold uppercase tracking-widest mb-2">Ranking por vendedor</p>
          <div className="space-y-1">
            {bySeller.slice(0, 10).map((s) => (
              <div key={s.name} className="flex justify-between text-xs font-mono">
                <span>{s.name}</span>
                <span>{s.paid}/{s.n} pagas · {brl(s.value)}</span>
              </div>
            ))}
          </div>
        </Card>
      )}

      <Input placeholder="Buscar cliente, e-mail, telefone ou vendedor..." value={q} onChange={(e) => setQ(e.target.value)} className="h-9 text-xs max-w-md" />

      <Card className="overflow-x-auto">
        {loading ? (
          <div className="flex justify-center p-10"><Loader2 className="h-6 w-6 animate-spin text-muted-foreground" /></div>
        ) : filtered.length === 0 ? (
          <p className="text-center text-xs text-muted-foreground p-10">Nenhuma proposta no período.</p>
        ) : (
          <table className="w-full text-xs">
            <thead className="text-left text-muted-foreground border-b">
              <tr><th className="p-2">Data</th><th className="p-2">Cliente</th><th className="p-2">Vendedor</th><th className="p-2">Origem</th><th className="p-2 text-right">Total</th><th className="p-2">Status</th><th className="p-2" /></tr>
            </thead>
            <tbody>
              {filtered.map((o) => (
                <tr key={o.id} className="border-b last:border-0">
                  <td className="p-2 whitespace-nowrap">{new Date(o.created_at).toLocaleString("pt-BR", { dateStyle: "short", timeStyle: "short" })}</td>
                  <td className="p-2"><div className="font-bold">{o.customer_name || "—"}</div><div className="text-muted-foreground">{o.customer_phone || o.customer_email}</div></td>
                  <td className="p-2">{o.seller_name || "—"}</td>
                  <td className="p-2">{o.source === "abandoned_cart" ? "Carrinho abandonado" : o.source === "whatsapp" ? "WhatsApp" : "PDV"}</td>
                  <td className="p-2 text-right font-mono">{brl(o.total_value)}</td>
                  <td className="p-2"><Badge className={STATUS[o.status].cls} variant="outline">{STATUS[o.status].label}</Badge></td>
                  <td className="p-2 whitespace-nowrap">
                    {o.payment_link && <a href={o.payment_link} target="_blank" rel="noreferrer" className="text-primary underline mr-2">Link</a>}
                    {o.status !== "paid" && o.status !== "canceled" && <Button size="sm" variant="ghost" className="h-6 text-[10px]" onClick={() => markPaid(o.id)}>Marcar paga</Button>}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </Card>
    </div>
  );
}
