import { useCallback, useEffect, useState } from "react";
import { supabase } from "@/integrations/supabase/client";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Loader2 } from "lucide-react";
import { isCountableSale, saleValue } from "@/lib/salesRules";
import { computeChurnRisk, type ChurnClient, type PurchaseRow } from "@/lib/churn-risk";
import { digitsOnly } from "@/lib/customer360";

const db = supabase as any;
const brl = (v: number) => v.toLocaleString("pt-BR", { style: "currency", currency: "BRL" });

/** Clientes que compravam com regularidade e pararam: lista priorizada pelo valor já comprado, com atalho de mensagem. */
export default function ChurnRiskPanel() {
  const [clients, setClients] = useState<ChurnClient[]>([]);
  const [loading, setLoading] = useState(true);
  const [truncated, setTruncated] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    const since = new Date(Date.now() - 900 * 86400000).toISOString().slice(0, 10);
    const rows: PurchaseRow[] = [];
    let page = 0, more = true;
    while (more && page < 15) {
      const { data, error } = await db.from("sales_orders").select("numero_pedido,data_pedido,nome_cliente,cliente,customer_phone,customer_email,status,status_class,is_faturavel,valor_faturavel,valor_sem_frete,categoria")
        .gte("data_pedido", since).order("data_pedido", { ascending: true }).range(page * 1000, page * 1000 + 999);
      if (error) break;
      for (const r of data || []) {
        if (!isCountableSale(r)) continue;
        const phone = digitsOnly(r.customer_phone), email = String(r.customer_email || "").trim().toLowerCase();
        const name = String(r.nome_cliente || r.cliente || "").trim();
        const key = email || (phone.length >= 8 ? phone.slice(-8) : name.toLowerCase());
        rows.push({ key, name: name || email || phone, phone, email, date: String(r.data_pedido), value: saleValue(r), order: String(r.numero_pedido || "") });
      }
      more = (data || []).length === 1000; page++;
    }
    setTruncated(more);
    setClients(computeChurnRisk(rows).slice(0, 60));
    setLoading(false);
  }, []);
  useEffect(() => { void load(); }, [load]);

  const wa = (c: ChurnClient) => {
    const first = c.name.split(" ")[0] || "";
    const text = `Olá ${first}! Tudo bem? Faz um tempo que não nos falamos e lembrei de você. Precisa repor algo ou quer ver as novidades?`;
    return `https://wa.me/${c.phone.length >= 10 ? (c.phone.startsWith("55") ? c.phone : "55" + c.phone) : ""}?text=${encodeURIComponent(text)}`;
  };

  return (
    <Card>
      <CardHeader className="flex flex-row items-center justify-between space-y-0">
        <CardTitle className="text-base">Clientes que pararam de comprar</CardTitle>
        <Button size="sm" variant="outline" onClick={() => void load()} disabled={loading}>Atualizar</Button>
      </CardHeader>
      <CardContent className="space-y-2">
        <p className="text-sm text-muted-foreground">Clientes com 3+ pedidos que estão sem comprar há mais de 1,5× o intervalo normal deles (últimos ~2,5 anos). Ordenado pelo valor já comprado.</p>
        {loading ? <div className="flex justify-center p-8"><Loader2 className="h-6 w-6 animate-spin" /></div> : clients.length === 0 ? <p className="text-sm text-muted-foreground">Nenhum cliente em risco encontrado.</p> : clients.map((c) => (
          <div key={c.key} className="flex flex-wrap items-center justify-between gap-2 rounded-md border p-2 text-sm">
            <div className="min-w-0"><p className="font-medium truncate">{c.name}</p>
              <p className="text-xs text-muted-foreground">{c.orders} pedidos · {brl(c.total)} · compra a cada ~{c.avgIntervalDays} dias · última em {new Date(c.lastDate).toLocaleDateString("pt-BR")}</p></div>
            <div className="flex items-center gap-2"><Badge variant="destructive">{c.daysSince} dias sem comprar</Badge>
              {c.phone.length >= 10 && <Button size="sm" asChild><a href={wa(c)} target="_blank" rel="noreferrer">Chamar no WhatsApp</a></Button>}</div>
          </div>))}
        {truncated && <p className="text-xs text-muted-foreground">Mostrando uma parte dos pedidos (limite de leitura). Os valores podem estar incompletos para clientes muito antigos.</p>}
      </CardContent>
    </Card>
  );
}
