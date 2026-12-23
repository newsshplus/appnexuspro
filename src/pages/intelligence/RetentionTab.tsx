import { useDataVersion } from "@/lib/data-refresh";
import { useEffect, useMemo, useState } from "react";
import { CalendarClock, Repeat, UserPlus } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { supabase } from "@/integrations/supabase/client";
import { WhatsAppSendModal } from "@/components/WhatsAppSendModal";
import { downloadCsv } from "@/lib/csv";
import type { LookSale } from "@/lib/intelligence/lookalike";
import { retention, type SecondBuy } from "@/lib/intelligence/retention";
import { useSellerScope } from "@/lib/intelligence/useSellerScope";
import { Empty, Kpi, Loading, brl, fetchAll, pct } from "./shared";

const MAX = 40000;
const cell = (v: number | null) => (v == null ? <span className="text-muted-foreground" title="Ainda não passou tempo suficiente">—</span> : pct(v));

/** Retenção: quantos clientes novos voltam a comprar e quem está na hora da segunda compra. */
export default function RetentionTab() {
  const { canSee } = useSellerScope();
  const [rows, setRows] = useState<LookSale[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [target, setTarget] = useState<SecondBuy | null>(null);
  const live = useDataVersion();
  useEffect(() => {
    let alive = true;
    const since = new Date(Date.now() - 900 * 86400000).toISOString().slice(0, 10);
    fetchAll<LookSale>((a, b) => (supabase as any).from("sales_orders").select("numero_pedido, data_pedido, cliente, nome_cliente, customer_phone, estado, tipo_cliente, canal, valor_faturavel, vendedora")
      .eq("is_faturavel", true).gte("data_pedido", since).order("data_pedido", { ascending: false }).order("id").range(a, b), MAX)
      .then((r) => alive && setRows(r)).catch((e) => alive && setError(e?.message || String(e))).finally(() => alive && setLoading(false));
    return () => { alive = false; };
  }, [live.version]);
  const r = useMemo(() => retention(rows), [rows]);
  const oldest = rows.length ? rows[rows.length - 1].data_pedido.slice(0, 10) : "";
  // Precisa de pelo menos 6 meses de notas antes da coorte mais antiga: sem isso, cliente antigo parece novo.
  const short = oldest && r.cohorts.length ? (Date.parse(`${r.cohorts[r.cohorts.length - 1].month}-01`) - Date.parse(oldest)) / 86400000 < 180 : false;
  // Mês atual ainda incompleto não entra na comparação.
  const thisMonth = new Date().toISOString().slice(0, 7), full = r.cohorts.filter((c) => c.month !== thisMonth), lastFull = full[0], prior = full.slice(1, 7), usual = prior.length >= 3 ? prior.reduce((a, c) => a + c.customers, 0) / prior.length : null;
  const most = Math.max(1, ...r.cohorts.map((c) => c.customers));
  const due = r.due.filter((d) => canSee(d.seller)), sum = r.newValue + r.backValue;
  const first = target?.name.split(/\s+/)[0] || "";
  return (
    <div className="p-3 sm:p-6 space-y-3">
      <div className="max-w-2xl">
        <h2 className="text-lg font-black flex items-center gap-2"><Repeat className="h-5 w-5 text-primary" /> Clientes que voltam</h2>
        <p className="text-xs text-muted-foreground">De cada mês, quantos clientes novos compraram de novo. Usa as notas faturadas, sem marketplace.</p>
      </div>
      {loading ? <Loading /> : error ? <Empty>Não foi possível ler as notas: {error}</Empty> : !r.cohorts.length ? <Empty>Sem notas faturadas suficientes para calcular.</Empty> : (
        <>
          {short && <Card className="p-3 border-amber-500/50 bg-amber-500/5 text-xs">As notas lidas começam em {oldest.split("-").reverse().join("/")}. Nos meses logo depois disso, clientes antigos podem aparecer como novos.</Card>}
          <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
            <Kpi icon={Repeat} label="Faturado de quem voltou" value={sum ? pct((r.backValue / sum) * 100) : "—"} sub={`${brl(r.backValue)} em 90 dias`} />
            <Kpi icon={UserPlus} label="De clientes novos" value={sum ? pct((r.newValue / sum) * 100) : "—"} sub={`${brl(r.newValue)} em 90 dias`} />
            {lastFull && <Kpi icon={UserPlus} label={`Clientes novos em ${lastFull.month.split("-").reverse().join("/")}`} value={lastFull.customers} sub={usual ? `${lastFull.customers >= usual ? "+" : "−"}${pct(Math.abs(lastFull.customers / usual - 1) * 100)} contra a média dos ${prior.length} meses anteriores` : "ainda sem meses para comparar"} tone={usual ? (lastFull.customers >= usual ? "text-emerald-600" : "text-rose-600") : ""} />}
            <Kpi icon={CalendarClock} label="2ª compra acontece em" value={r.medianGap == null ? "—" : `${Math.round(r.medianGap)} dias`} sub="metade volta até esse prazo, entre os que voltam" />
          </div>
          <Card className="overflow-x-auto"><table className="w-full text-xs">
            <thead className="border-b text-left text-muted-foreground"><tr><th className="p-2">1ª compra</th><th className="p-2">Novos</th><th className="p-2 text-right">1ª compra média</th><th className="p-2 text-right">30 dias</th><th className="p-2 text-right">90 dias</th><th className="p-2 text-right">180 dias</th></tr></thead>
            <tbody>{r.cohorts.map((c) => <tr key={c.month} className="border-b last:border-0"><td className="p-2 font-bold">{c.month.split("-").reverse().join("/")}</td><td className="p-2 min-w-[110px]"><span className="flex items-center gap-2"><span className="h-2 rounded bg-primary" style={{ width: `${(c.customers / most) * 60}px` }} />{c.customers}</span></td><td className="p-2 text-right">{brl(c.value / c.customers)}</td><td className="p-2 text-right">{cell(c.d30)}</td><td className="p-2 text-right">{cell(c.d90)}</td><td className="p-2 text-right">{cell(c.d180)}</td></tr>)}</tbody>
          </table></Card>
          <p className="text-[11px] text-muted-foreground">O traço indica que ainda não passou tempo suficiente para todos os clientes daquele mês.</p>
          <div className="flex items-center justify-between gap-2"><h3 className="text-sm font-black">Na hora da 2ª compra: {due.length}</h3>
            {due.length > 0 && <Button size="sm" variant="outline" onClick={() => downloadCsv("segunda-compra.csv", ["Cliente", "Telefone", "Vendedor", "Comprou em", "Total"], due.map((d) => [d.name, d.phone, d.seller, d.lastDay, d.total]))}>CSV</Button>}</div>
          {due.length === 0 ? <Empty>{r.medianGap == null ? "São precisos pelo menos 20 clientes que voltaram para saber o prazo." : "Ninguém com telefone está nesse prazo agora."}</Empty> : due.slice(0, 50).map((d) => (
            <Card key={d.key} className="flex items-center justify-between gap-3 p-3 text-xs"><div className="min-w-0"><p className="text-sm font-bold break-words">{d.name}</p><p className="text-muted-foreground">{brl(d.total)} há {d.days} dias{d.seller && ` · ${d.seller}`}</p></div><Button size="sm" variant="outline" className="shrink-0" onClick={() => setTarget(d)}>Chamar</Button></Card>))}
          {due.length > 50 && <p className="text-[11px] text-muted-foreground">Mostrando 50 de {due.length}. O CSV traz todos.</p>}
          {rows.length >= MAX && <p className="text-[11px] text-muted-foreground">Histórico muito grande: as notas mais antigas não entraram.</p>}
        </>
      )}
      <WhatsAppSendModal analysis="voltam" open={!!target} onOpenChange={(o) => !o && setTarget(null)} contactName={target?.name || ""} contactPhone={target?.phone || ""} onSuccess={() => setTarget(null)}
        defaultMessage={`Olá${first ? `, ${first}` : ""}! Deu tudo certo com a sua compra? Se precisar repor ou completar com mais alguma coisa, posso montar uma proposta para você.`} />
    </div>
  );
}
