import { useEffect, useState } from "react";
import { supabase } from "@/integrations/supabase/client";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Loader2 } from "lucide-react";

type Row = { id: string; order_number: string; contact_name: string | null; contact_phone: string | null; order_value: number | null; status: string; rating: number | null; comment: string | null; sent_at: string };

/** Resultado da pesquisa de pós-venda: nota média, quem avaliou mal e comentários. Só leitura (admin/gerente). */
export default function PostsalePanel() {
  const [rows, setRows] = useState<Row[]>([]);
  const [loading, setLoading] = useState(true);
  useEffect(() => {
    void (async () => {
      const { data } = await (supabase as any).from("whatsapp_postsale_surveys").select("id,order_number,contact_name,contact_phone,order_value,status,rating,comment,sent_at").order("sent_at", { ascending: false }).limit(300);
      setRows(data || []); setLoading(false);
    })();
  }, []);
  if (loading) return <div className="flex justify-center p-10"><Loader2 className="h-6 w-6 animate-spin" /></div>;
  const rated = rows.filter((r) => r.rating != null);
  const avg = rated.length ? rated.reduce((a, r) => a + (r.rating || 0), 0) / rated.length : null;
  const low = rated.filter((r) => (r.rating || 0) <= 3);
  const kpi = (l: string, v: string) => <div className="rounded-lg border p-3"><p className="text-xs text-muted-foreground">{l}</p><p className="text-lg font-semibold">{v}</p></div>;
  return (
    <div className="space-y-4">
      <div className="grid grid-cols-2 gap-2 md:grid-cols-4">
        {kpi("Pesquisas enviadas", String(rows.length))}
        {kpi("Respondidas", `${rated.length}${rows.length ? ` (${Math.round((rated.length / rows.length) * 100)}%)` : ""}`)}
        {kpi("Nota média", avg != null ? avg.toFixed(2) + " / 5" : "—")}
        {kpi("Notas baixas (1–3)", String(low.length))}
      </div>
      <Card><CardHeader><CardTitle className="text-base">Avaliações</CardTitle></CardHeader><CardContent className="space-y-2">
        {rows.length === 0 ? <p className="text-sm text-muted-foreground">Nenhuma pesquisa enviada ainda. Ative em Atendimento &gt; Resumo diário.</p> : rows.map((r) => (
          <div key={r.id} className="rounded-md border p-2 text-sm">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="font-medium">{r.contact_name || r.contact_phone} · pedido {r.order_number}</span>
              <span className="flex items-center gap-2 text-xs text-muted-foreground">{new Date(r.sent_at).toLocaleDateString("pt-BR")}
                {r.rating != null ? <Badge variant={r.rating <= 3 ? "destructive" : "secondary"}>{r.rating}/5</Badge> : <Badge variant="outline">{r.status === "expired" ? "sem resposta" : "aguardando"}</Badge>}</span>
            </div>
            {r.comment && <p className="mt-1 text-muted-foreground">"{r.comment}"</p>}
          </div>))}
      </CardContent></Card>
    </div>
  );
}
