import { useState } from "react";
import { Link } from "react-router-dom";
import { FileDown, Lightbulb, Loader2 } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { useDecisions } from "@/hooks/useDecisions";
import { fetchPainelVendas } from "@/lib/faturamentoApi";
import { companyForecast, monthKey } from "@/lib/intelligence/companyForecast";
import type { DailySale } from "@/lib/intelligence/forecast";
import { downloadReport, monthlyReport, monthName } from "@/lib/intelligence/monthlyReport";
import { brl } from "@/pages/intelligence/shared";

/** As 5 decisões da semana, cada uma com valor, e o relatório do mês em PDF. */
export default function OwnerDecisions({ daily }: { daily: DailySale[] }) {
  const { list, loading, failed, rows, items, cancel } = useDecisions();
  const now = new Date(), months = Array.from({ length: 6 }, (_, i) => monthKey(now.getFullYear(), now.getMonth() - 1 - i));
  const [month, setMonth] = useState(months[0]), [busy, setBusy] = useState(false);
  const report = async () => {
    setBusy(true);
    try {
      const y = Number(month.slice(0, 4)), m = Number(month.slice(5)) - 1;
      const read = async (yy: number, mm: number) => { const k = monthKey(yy, mm), last = new Date(Date.UTC(yy, mm + 1, 0)).toISOString().slice(0, 10), r = (await fetchPainelVendas(`${k}-01`, last)) as any; return { faturado: Number(r?.faturado ?? (r?.por_dia || []).reduce((a: number, d: any) => a + (Number(d.faturado) || 0), 0)) || 0, pedidos: Number(r?.pedidos_faturados) || 0, canais: (r?.por_canal || []).map((c: any) => ({ canal: String(c.canal || "Não informado"), faturado: Number(c.faturado) || 0 })) }; };
      const [a, b, c] = await Promise.all([read(y, m), read(y, m - 1), read(y - 1, m)]);
      await downloadReport(month, monthlyReport({ month, now: a, before: b, lastYear: c, rows, items, cancel, next: companyForecast(daily, now), actions: list, missing: failed }));
    } catch (e: any) { toast.error("Não foi possível gerar o relatório: " + (e?.message || e)); }
    finally { setBusy(false); }
  };
  return (
    <Card className="space-y-3 p-3 text-sm">
      <h3 className="flex items-center gap-2 font-bold"><Lightbulb className="h-4 w-4 text-primary" />Decisões da semana</h3>
      {list.map((d, i) => <div key={d.id} className="rounded-md border"><Link to={d.href} className="flex items-start gap-3 p-2 hover:bg-muted/50"><b className="text-primary">{i + 1}</b><span className="min-w-0 flex-1"><b className="break-words">{d.title}</b><span className="block text-xs text-muted-foreground">{d.why}</span></span><b className="shrink-0">{brl(d.value)}</b></Link><Link to="/vendas?tab=inteligencia&painel=diario" state={{ title: d.title, why: d.why, value: d.value }} className="block border-t px-2 py-1.5 text-xs font-semibold text-primary">Decidi fazer: registrar e medir</Link></div>)}
      {loading ? <p className="flex items-center gap-2 text-xs text-muted-foreground"><Loader2 className="h-3.5 w-3.5 animate-spin" />Ainda lendo parte dos dados. A ordem pode mudar.</p> : !list.length && <p className="text-xs text-muted-foreground">Nenhuma decisão com valor relevante agora.</p>}
      {failed.length > 0 && <p className="text-xs text-muted-foreground">Não consegui ler: {failed.join(", ")}.</p>}
      <p className="text-xs text-muted-foreground">Valores estimados para 90 dias, na mesma régua. Podem se sobrepor: não some.</p>
      <div className="flex flex-wrap items-center gap-2 border-t pt-3"><select aria-label="Mês do relatório" className="h-9 rounded-md border bg-background px-2 text-sm" value={month} onChange={(e) => setMonth(e.target.value)}>{months.map((k) => <option key={k} value={k}>{monthName(k)}</option>)}</select>
        <Button size="sm" variant="outline" disabled={busy || loading} onClick={() => void report()}>{busy ? <Loader2 className="mr-1 h-4 w-4 animate-spin" /> : <FileDown className="mr-1 h-4 w-4" />}Relatório em PDF</Button></div>
    </Card>);
}
