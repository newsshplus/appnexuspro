import { startLoading, useOnDataChanged } from "@/lib/data-refresh";
import { useCallback, useEffect, useState } from "react";
import { supabase } from "@/integrations/supabase/client";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Loader2 } from "lucide-react";
import { toast } from "sonner";

type Row = { user_id: string; name: string; calls_out: number; calls_out_answered: number; calls_in_answered: number; talk_seconds: number; resp_count: number; resp_avg_min: number | null; resp_median_min: number | null; resp_unanswered: number; lost_to_pool: number; call_score_avg: number | null; calls_hostile_client: number };
const fmtMin = (m: number | null) => (m == null ? "—" : m < 1 ? "<1 min" : m < 60 ? `${Math.round(m)} min` : `${Math.floor(m / 60)}h${String(Math.round(m % 60)).padStart(2, "0")}`);
const fmtDur = (s: number) => { const m = Math.round(s / 60); return m < 60 ? `${m} min` : `${Math.floor(m / 60)}h${String(m % 60).padStart(2, "0")}`; };

/** Quadro de desempenho por vendedor (ligações, resposta no WhatsApp em horário comercial, leads perdidos, nota das chamadas). Só admin. */
export default function SellerPerformancePanel() {
  const [days, setDays] = useState(1);
  const [rows, setRows] = useState<Row[]>([]);
  const [missed, setMissed] = useState(0);
  const [loading, setLoading] = useState(true);

  const load = useCallback(async (d: number) => {
    setLoading(startLoading());
    const { data, error } = await supabase.functions.invoke("seller-performance", { body: { days: d } });
    if (error || (data as any)?.error) toast.error((data as any)?.error || "Não foi possível carregar o desempenho.");
    else { setRows((data as any).sellers || []); setMissed(((data as any).missed_calls || []).length); }
    setLoading(false);
  }, []);
  useEffect(() => { void load(days); }, [days, load]);
  useOnDataChanged(() => load(days));

  const exportCsv = () => {
    const head = ["Vendedor", "Ligações feitas", "Ligações atendidas", "Recebidas", "Tempo falado (min)", "Respostas WhatsApp", "Média resposta (min)", "Mediana resposta (min)", "Sem resposta", "Leads perdidos", "Nota das chamadas", "Clientes hostis"];
    const esc = (v: unknown) => `"${String(v ?? "").replace(/"/g, '""')}"`;
    const lines = rows.map((r) => [r.name, r.calls_out, r.calls_out_answered, r.calls_in_answered, Math.round(r.talk_seconds / 60), r.resp_count, r.resp_avg_min?.toFixed(1) ?? "", r.resp_median_min?.toFixed(1) ?? "", r.resp_unanswered, r.lost_to_pool, r.call_score_avg?.toFixed(1) ?? "", r.calls_hostile_client].map(esc).join(";"));
    const blob = new Blob(["\uFEFF" + [head.map(esc).join(";"), ...lines].join("\n")], { type: "text/csv;charset=utf-8" });
    const a = document.createElement("a"); a.href = URL.createObjectURL(blob); a.download = `desempenho-vendedores-${days}d.csv`; a.click(); URL.revokeObjectURL(a.href);
  };
  const slow = (r: Row) => r.resp_avg_min != null && r.resp_avg_min > 15;
  return (
    <Card>
      <CardHeader className="flex flex-row flex-wrap items-center justify-between gap-2 space-y-0">
        <CardTitle className="text-base">Desempenho por vendedor</CardTitle>
        <div className="flex gap-1">{[[1, "Ontem"], [7, "7 dias"], [30, "30 dias"]].map(([d, l]) => <Button key={d} size="sm" variant={days === d ? "default" : "outline"} onClick={() => setDays(d as number)}>{l}</Button>)}<Button size="sm" variant="outline" disabled={!rows.length} onClick={exportCsv}>Exportar CSV</Button></div>
      </CardHeader>
      <CardContent className="space-y-3">
        {loading ? <div className="flex justify-center p-8"><Loader2 className="h-6 w-6 animate-spin" /></div> : rows.length === 0 ? <p className="text-sm text-muted-foreground">Sem atividade no período.</p> : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead><tr className="border-b text-left text-xs text-muted-foreground"><th className="p-2">Vendedor</th><th className="p-2">Ligações feitas / atendidas</th><th className="p-2">Recebidas</th><th className="p-2">Tempo falado</th><th className="p-2">Resposta no WhatsApp (média · mediana)</th><th className="p-2">Sem resposta</th><th className="p-2">Leads perdidos</th><th className="p-2">Nota das chamadas</th></tr></thead>
              <tbody>{rows.map((r) => (
                <tr key={r.user_id} className="border-b">
                  <td className="p-2 font-medium">{r.name}</td>
                  <td className="p-2">{r.calls_out} / {r.calls_out_answered}</td>
                  <td className="p-2">{r.calls_in_answered}</td>
                  <td className="p-2">{fmtDur(r.talk_seconds)}</td>
                  <td className="p-2"><span className={slow(r) ? "font-semibold text-red-600" : ""}>{fmtMin(r.resp_avg_min)} · {fmtMin(r.resp_median_min)}</span> <span className="text-xs text-muted-foreground">({r.resp_count})</span></td>
                  <td className="p-2">{r.resp_unanswered || "—"}</td>
                  <td className="p-2">{r.lost_to_pool ? <Badge variant="destructive">{r.lost_to_pool}</Badge> : "—"}</td>
                  <td className="p-2">{r.call_score_avg != null ? r.call_score_avg.toFixed(1) : "—"}{r.calls_hostile_client > 0 && <span className="ml-1 text-xs text-muted-foreground">({r.calls_hostile_client} cliente(s) hostil)</span>}</td>
                </tr>))}</tbody>
            </table>
          </div>)}
        <p className="text-xs text-muted-foreground">{missed} chamada(s) recebida(s) perdida(s) no período. Resposta no WhatsApp conta só mensagens humanas e só em horário comercial (configurado em horários do CRM; padrão seg–sex 9h–18h). Vermelho: média acima de 15 min.</p>
      </CardContent>
    </Card>
  );
}
