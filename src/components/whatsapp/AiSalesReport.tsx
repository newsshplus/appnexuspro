import { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { RefreshCw } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { summarizeAiSales } from "@/lib/ai-sales";
import { edgeErrorMessage } from "@/lib/edgeError";

type AiOrder = {
  id: string;
  status: string;
  total_value: number | string | null;
  customer_name: string | null;
  customer_phone: string | null;
  magento_order_id: string | null;
  created_at: string;
  paid_at: string | null;
};

const STATUS: Record<string, string> = {
  awaiting_payment: "Aguardando pagamento",
  sent: "Link enviado",
  paid: "Pago",
  canceled: "Cancelado",
  expired: "Expirado",
  draft: "Rascunho",
};

const brl = (v: number) => v.toLocaleString("pt-BR", { style: "currency", currency: "BRL" });


export default function AiSalesReport({ days }: { days: number }) {
  const qc = useQueryClient();
  const [msg, setMsg] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const { data: orders = [], isLoading, error } = useQuery({
    queryKey: ["ai-sales", days],
    queryFn: async () => {
      const since = new Date(Date.now() - days * 86400000).toISOString();
      const { data, error } = await (supabase as any)
        .from("pdv_orders")
        .select("id, status, total_value, customer_name, customer_phone, magento_order_id, created_at, paid_at")
        .eq("source", "whatsapp")
        .gte("created_at", since)
        .order("created_at", { ascending: false })
        .limit(1000);
      if (error) throw error;
      return (data || []) as AiOrder[];
    },
  });

  const s = summarizeAiSales(orders);

  const reconcile = async () => {
    setBusy(true);
    setMsg(null);
    try {
      const { data, error } = await supabase.functions.invoke("magento-pdv", { body: { action: "reconcile_whatsapp_orders" } });
      if (error) throw new Error(await edgeErrorMessage(error));
      setMsg(`Conferidos ${data?.checked ?? 0}: ${data?.paid ?? 0} pagos, ${data?.canceled ?? 0} cancelados, ${data?.expired ?? 0} expirados.`);
      await qc.invalidateQueries({ queryKey: ["ai-sales"] });
    } catch (e: any) {
      setMsg(`Não foi possível conferir com o Magento: ${e?.message || e}`);
    } finally {
      setBusy(false);
    }
  };

  const cards: [string, string][] = [
    ["Links gerados", String(s.total)],
    ["Pagos", `${s.paid} · ${brl(s.paidValue)}`],
    ["Aguardando pagamento", `${s.pending} · ${brl(s.pendingValue)}`],
    ["Cancelados/expirados", String(s.lost)],
    ["Conversão", `${s.conversion.toFixed(1)}%`],
    ["Tempo médio até pagar", s.avgHoursToPay === null ? "—" : `${s.avgHoursToPay.toFixed(1)} h`],
  ];

  return (
    <section className="mt-6 rounded-xl border border-border bg-card p-4">
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
        <div>
          <h2 className="text-base font-semibold text-card-foreground">Vendas da IA — Chatbot IA Site</h2>
          <p className="text-xs text-muted-foreground">Carrinhos e links de pagamento criados pelo chatbot e o que foi concluído no site.</p>
        </div>
        <button type="button" onClick={reconcile} disabled={busy}
          className="inline-flex h-9 items-center gap-2 rounded-md border border-input bg-background px-3 text-sm disabled:opacity-50">
          <RefreshCw className={`h-4 w-4 ${busy ? "animate-spin" : ""}`} /> Conferir pagamentos
        </button>
      </div>
      {msg && <p className="mb-3 text-xs text-muted-foreground">{msg}</p>}
      {error && <p className="mb-3 text-xs text-destructive">Erro ao carregar: {(error as Error).message}</p>}
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-6">
        {cards.map(([label, value]) => (
          <div key={label} className="rounded-lg bg-secondary/50 p-3">
            <div className="text-xs text-muted-foreground">{label}</div>
            <div className="mt-1 text-sm font-semibold tabular-nums text-card-foreground">{isLoading ? "…" : value}</div>
          </div>
        ))}
      </div>
      <div className="mt-4 overflow-x-auto">
        <table className="w-full text-left text-sm">
          <thead className="text-xs text-muted-foreground">
            <tr><th className="py-2 pr-3">Data</th><th className="pr-3">Cliente</th><th className="pr-3">Valor</th><th className="pr-3">Status</th><th>Pedido Magento</th></tr>
          </thead>
          <tbody>
            {orders.slice(0, 50).map((o) => (
              <tr key={o.id} className="border-t border-border">
                <td className="py-2 pr-3 whitespace-nowrap">{new Date(o.created_at).toLocaleString("pt-BR")}</td>
                <td className="pr-3">{o.customer_name || o.customer_phone || "—"}</td>
                <td className="pr-3 tabular-nums">{brl(Number(o.total_value || 0))}</td>
                <td className="pr-3">{STATUS[o.status] || o.status}</td>
                <td>{o.magento_order_id || "—"}</td>
              </tr>
            ))}
            {!isLoading && orders.length === 0 && (
              <tr><td colSpan={5} className="py-4 text-center text-muted-foreground">Nenhuma venda da IA no período.</td></tr>
            )}
          </tbody>
        </table>
      </div>
    </section>
  );
}
