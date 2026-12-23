import { useEffect, useMemo, useState } from "react";
import { CalendarRange } from "lucide-react";
import { Card } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { supabase } from "@/integrations/supabase/client";
import { toast } from "sonner";
import { fetchSazonalidade, isMissingSql } from "@/lib/faturamentoApi";
import { seasonalFor, seasonIndex, type SeasonData, type SeasonRow } from "@/lib/intelligence/seasonality";
import { Empty, Loading, NeedsSql, ReadFailed, ReadPartial, fetchAll, soft } from "./shared";

const M = ["Jan", "Fev", "Mar", "Abr", "Mai", "Jun", "Jul", "Ago", "Set", "Out", "Nov", "Dez"];
const delta = (i: number) => `${i >= 1 ? "+" : "−"}${Math.abs(Math.round((i - 1) * 100))}%`;

function Curve({ values, month, tall }: { values: (number | null)[]; month: number; tall?: boolean }) {
  const max = Math.max(1, ...values.map((v) => v ?? 0));
  return (
    <div className={`flex items-end gap-0.5 ${tall ? "h-24" : "h-8"}`}>
      {values.map((v, i) => (
        <div key={i} className="flex h-full flex-1 flex-col justify-end" title={`${M[i]}: ${v == null ? "sem dados" : delta(v)} em relação à média`}>
          <div className={`min-w-[5px] rounded-t-sm ${i + 1 === month ? "bg-primary" : "bg-muted-foreground/30"}`} style={{ height: `${((v ?? 0) / max) * 100}%` }} />
          {tall && <span className={`text-center text-[10px] ${i + 1 === month ? "font-bold" : "text-muted-foreground"}`}>{M[i]}</span>}
        </div>))}
    </div>
  );
}

/** Produtos que costumam subir ou cair em cada mês do ano, para comprar e anunciar antes. */
export default function SeasonTab() {
  const [month, setMonth] = useState(((new Date().getMonth() + 1) % 12) + 1); // mês que vem
  const [data, setData] = useState<SeasonData | null>(null);
  const [stock, setStock] = useState<Map<string, number>>(new Map());
  const [state, setState] = useState<"loading" | "ok" | "sql" | "failed">("loading");
  const [parts, setParts] = useState<string[]>([]);
  const [again, setAgain] = useState(0), retry = () => setAgain((n) => n + 1);

  useEffect(() => {
    let alive = true;
    (async () => {
      setState("loading"); const missed: string[] = [];
      const now = new Date();
      const from = new Date(Date.UTC(now.getFullYear() - 3, now.getMonth(), 1)).toISOString().slice(0, 10);
      try {
        const [d, inv] = await Promise.all([fetchSazonalidade(from),
          soft<any>(missed, "estoque", fetchAll<any>((a, b) => (supabase as any).from("magento_inventory").select("sku, qty").order("sku").range(a, b), 20000))]);
        if (!alive) return;
        setParts(missed); setData(d); setStock(new Map(inv.filter((i) => i.qty != null).map((i) => [String(i.sku).trim(), Number(i.qty)]))); setState("ok");
      } catch (e: any) {
        if (!alive) return;
        setState(isMissingSql(e) ? "sql" : "failed");
        if (!isMissingSql(e)) toast.error("Erro ao calcular a sazonalidade: " + (e?.message || e));
      }
    })();
    return () => { alive = false; };
  }, [again]);

  const { up, down } = useMemo(() => (data ? seasonalFor(data, month) : { up: [], down: [] }), [data, month]);
  const general = useMemo(() => (data ? seasonIndex(data.geral) : null), [data]);

  const table = (title: string, hint: string, rows: SeasonRow[], buy: boolean) => (
    <Card className="overflow-x-auto">
      <div className="p-3 pb-1"><p className="font-bold text-sm">{title}</p><p className="text-[11px] text-muted-foreground">{hint}</p></div>
      {rows.length === 0 ? <p className="p-3 text-xs text-muted-foreground">Nenhum produto com movimento claro neste mês.</p> : (
        <table className="w-full text-xs">
          <thead className="text-left text-muted-foreground border-b"><tr><th className="p-2">Produto</th><th className="p-2 text-right">Em {M[month - 1]}</th><th className="p-2 text-right">Mês normal</th><th className="p-2 text-right">Esperado</th><th className="p-2 text-right">Estoque</th><th className="p-2 w-28">Ano</th></tr></thead>
          <tbody>{rows.slice(0, 40).map((r) => {
            const s = stock.get(r.sku);
            return (
              <tr key={r.sku} className="border-b last:border-0">
                <td className="p-2"><span className="font-bold">{r.name}</span><span className="block text-[10px] text-muted-foreground">{r.sku} · <Badge variant="outline" className="px-1 py-0 text-[9px]">{r.confirmed ? `repetiu em ${r.years} anos` : "indício"}</Badge></span></td>
                <td className={`p-2 text-right font-bold ${buy ? "text-emerald-600" : "text-rose-600"}`}>{delta(r.index)}</td>
                <td className="p-2 text-right">{r.typical}</td><td className="p-2 text-right">{r.expected}</td>
                <td className={`p-2 text-right ${buy && s != null && s < r.expected ? "font-bold text-rose-600" : ""}`}>{s ?? "—"}</td>
                <td className="p-2"><Curve values={r.curve} month={month} /></td>
              </tr>);
          })}</tbody>
        </table>)}
    </Card>
  );

  return (
    <div className="p-3 sm:p-6 space-y-4">
      <div>
        <h2 className="text-lg font-black flex items-center gap-2"><CalendarRange className="h-5 w-5 text-primary" /> Produtos sazonais</h2>
        <p className="text-xs text-muted-foreground">Compara cada mês com a média do próprio ano do produto, em unidades. "Esperado" é uma estimativa pelo histórico, não uma meta.</p>
      </div>
      <div className="flex flex-wrap gap-1">{M.map((l, i) => <button key={l} aria-pressed={month === i + 1} onClick={() => setMonth(i + 1)} className={`h-8 px-3 text-xs rounded border ${month === i + 1 ? "bg-primary text-primary-foreground" : ""}`}>{l}</button>)}</div>
      {state === "ok" && <ReadPartial parts={parts} onRetry={retry} />}
      {state === "loading" ? <Loading /> : state === "failed" ? <ReadFailed onRetry={retry} /> : state === "sql" ? <NeedsSql /> : !general?.years ? <Empty>É preciso pelo menos 12 meses completos de vendas com SKU para enxergar sazonalidade.</Empty> : (
        <>
          <Card className="p-3"><p className="mb-2 text-xs font-bold">Movimento geral por mês ({general.years} {general.years === 1 ? "ano" : "anos"} de histórico)</p><Curve values={general.index} month={month} tall /></Card>
          {table(`Sobem em ${M[month - 1]}`, "Compre e anuncie antes. Estoque em vermelho não cobre o esperado.", up, true)}
          {table(`Caem em ${M[month - 1]}`, "Evite repor muito; bom momento para promoção.", down, false)}
        </>
      )}
    </div>
  );
}
