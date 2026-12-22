import { useOnDataChanged } from "@/lib/data-refresh";
import { useCallback, useEffect, useMemo, useState } from "react";
import { supabase } from "@/integrations/supabase/client";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { toast } from "sonner";
import { Loader2 } from "lucide-react";

type Row = { id: string; sku: string; product_name: string | null; contact_name: string | null; contact_phone: string | null; quantity: number; status: "waiting" | "notified" | "cancelled"; created_at: string; notified_at: string | null };
const db = supabase as any;

/** Clientes à espera de produto sem estoque: demanda por produto (ajuda a decidir a recompra) e quem já foi avisado. */
export default function ProductWaitlistPanel() {
  const [rows, setRows] = useState<Row[]>([]);
  const [loading, setLoading] = useState(true);
  const load = useCallback(async () => {
    const { data, error } = await db.from("whatsapp_product_waitlist").select("id,sku,product_name,contact_name,contact_phone,quantity,status,created_at,notified_at").order("created_at", { ascending: false }).limit(500);
    if (error) toast.error("Não foi possível carregar a lista de espera. Execute o SQL de instalação (docs/WAITLIST.sql).");
    setRows((data || []) as Row[]);
    setLoading(false);
  }, []);
  useEffect(() => { void load(); }, [load]);
  useOnDataChanged(load);

  const groups = useMemo(() => {
    const m = new Map<string, { sku: string; name: string; waiting: Row[]; notified: number }>();
    for (const r of rows) {
      const g = m.get(r.sku) ?? { sku: r.sku, name: r.product_name || r.sku, waiting: [], notified: 0 };
      if (r.status === "waiting") g.waiting.push(r); else if (r.status === "notified") g.notified++;
      m.set(r.sku, g);
    }
    return [...m.values()].filter((g) => g.waiting.length || g.notified).sort((a, b) => b.waiting.length - a.waiting.length);
  }, [rows]);

  const cancel = async (id: string) => {
    const { error } = await db.from("whatsapp_product_waitlist").update({ status: "cancelled" }).eq("id", id);
    if (error) return toast.error(error.message);
    toast.success("Removido da lista."); void load();
  };

  if (loading) return <div className="flex justify-center p-10"><Loader2 className="h-6 w-6 animate-spin" /></div>;
  const totalWaiting = rows.filter((r) => r.status === "waiting").length;
  return (
    <Card>
      <CardHeader>
        <CardTitle className="text-base">Lista de espera de produtos sem estoque <Badge variant="secondary" className="ml-2">{totalWaiting} cliente(s) esperando</Badge></CardTitle>
        <p className="text-sm text-muted-foreground">O chatbot oferece o aviso quando o produto está sem estoque. Quando o Magento confirma o estoque de volta, o cliente é avisado automaticamente por WhatsApp (a cada 15 min, entre 8h e 20h).</p>
      </CardHeader>
      <CardContent className="space-y-3">
        {groups.length === 0 ? <p className="text-sm text-muted-foreground">Ninguém na lista de espera ainda.</p> : groups.map((g) => (
          <div key={g.sku} className="rounded-lg border p-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <p className="font-medium">{g.name} <span className="font-mono text-xs text-muted-foreground">SKU {g.sku}</span></p>
              <div className="flex gap-2"><Badge variant={g.waiting.length ? "destructive" : "secondary"}>{g.waiting.length} esperando</Badge>{g.notified > 0 && <Badge variant="outline">{g.notified} já avisados</Badge>}</div>
            </div>
            {g.waiting.length > 0 && <ul className="mt-2 space-y-1 text-sm">{g.waiting.map((w) => (
              <li key={w.id} className="flex items-center justify-between gap-2"><span>{w.contact_name || "Cliente"} · {w.contact_phone} · {w.quantity} un · desde {new Date(w.created_at).toLocaleDateString("pt-BR")}</span><Button size="sm" variant="ghost" onClick={() => void cancel(w.id)}>Remover</Button></li>))}</ul>}
          </div>))}
      </CardContent>
    </Card>
  );
}
