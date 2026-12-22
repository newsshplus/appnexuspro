import { useMemo, useState } from "react";
import { Download, Loader2, MapPinned } from "lucide-react";
import { Button } from "@/components/ui/button";
import { toast } from "sonner";
import { downloadCsv } from "@/lib/csv";
import { buildCustomers, type Customer } from "@/lib/customer-segments";
import { UF_GRID, STOPPED_DAYS, cityStats, regionStats, regionReach, regionTrend, stoppedCustomers, type RegionStats, type RegionTrend } from "@/lib/customer-regions";
import { loadPurchaseRows } from "@/lib/purchase-rows";

const brl = (v: number) => v.toLocaleString("pt-BR", { style: "currency", currency: "BRL", maximumFractionDigits: 0 });
const signed = (v: number | null) => (v == null ? "base pequena" : `${v > 0 ? "+" : ""}${Math.round(v)}%`);
const VIEWS: { id: "customers" | "total" | "stopped" | "perCustomer" | "trend" | "reach"; label: string; fmt: (v: number) => string }[] = [
  { id: "customers", label: "Clientes", fmt: String }, { id: "total", label: "Faturado", fmt: brl },
  { id: "stopped", label: "Clientes parados", fmt: String }, { id: "perCustomer", label: "Valor por cliente", fmt: brl },
  { id: "trend", label: "Crescimento", fmt: signed }, { id: "reach", label: "Alcance", fmt: (v) => `${v.toLocaleString("pt-BR", { maximumFractionDigits: 1 })} por 100 mil hab.` },
];

/** Mapa de clientes por estado e cidade: onde estão, quanto compram e onde pararam. Carrega só quando pedido. */
export default function CustomerRegionMap() {
  const [all, setAll] = useState<Customer[] | null>(null);
  const [trend, setTrend] = useState<Map<string, RegionTrend>>(new Map());
  const [truncated, setTruncated] = useState(false);
  const [busy, setBusy] = useState(false);
  const [view, setView] = useState(VIEWS[0]);
  const [uf, setUf] = useState("");

  const load = async () => {
    setBusy(true);
    try { const r = await loadPurchaseRows(730); setAll(buildCustomers(r.rows)); setTrend(new Map(regionTrend(r.rows).map((t) => [t.uf, t]))); setTruncated(r.truncated); }
    catch (e: any) { toast.error("Não foi possível montar o mapa: " + (e?.message || e)); }
    finally { setBusy(false); }
  };
  const { states, unknown } = useMemo(() => (all ? regionStats(all) : { states: new Map<string, RegionStats>(), unknown: 0 }), [all]);
  const cities = useMemo(() => (all && uf ? cityStats(all, uf) : []), [all, uf]);
  const isTrend = view.id === "trend", isReach = view.id === "reach";
  const reach = useMemo(() => regionReach(states), [states]), reachOf = useMemo(() => new Map(reach.map((r) => [r.uf, r])), [reach]);
  const valueOf = (k: string) => (isTrend ? trend.get(k)?.pct ?? 0 : view.id === "reach" ? reachOf.get(k)?.per100k ?? 0 : states.get(k)?.[view.id as keyof Omit<RegionStats, "name">] ?? 0);
  const max = isTrend ? 50 : Math.max(isReach ? 0.1 : 1, ...Object.keys(UF_GRID).map(valueOf));
  const moves = [...trend.values()].filter((t) => t.pct != null).map((t) => ({ ...t, diff: t.cur - t.prev }));
  const up = moves.filter((t) => t.diff > 0).sort((a, b) => b.diff - a.diff).slice(0, 3), down = moves.filter((t) => t.diff < 0).sort((a, b) => a.diff - b.diff).slice(0, 3);
  const sel = states.get(uf);

  if (!all) return (
    <div className="mt-6 flex flex-wrap items-center justify-between gap-2 border-t border-border pt-4">
      <p className="text-xs text-muted-foreground">Veja no mapa quantos clientes há em cada estado e onde eles pararam de comprar (últimos 24 meses).</p>
      <Button size="sm" variant="outline" onClick={() => void load()} disabled={busy}>{busy ? <Loader2 className="mr-1 h-4 w-4 animate-spin" /> : <MapPinned className="mr-1 h-4 w-4" />} Mapa de clientes</Button>
    </div>
  );
  return (
    <div className="mt-6 space-y-3 border-t border-border pt-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h4 className="text-xs font-mono uppercase tracking-widest text-muted-foreground">Mapa de clientes · 24 meses</h4>
        <div className="flex flex-wrap gap-1">{VIEWS.map((v) => <Button key={v.id} size="sm" variant={view.id === v.id ? "default" : "outline"} className="h-7 text-[11px]" onClick={() => setView(v)}>{v.label}</Button>)}</div>
      </div>
      <div className="grid gap-6 lg:grid-cols-2">
        <div className="grid grid-cols-8 gap-1 self-start" role="group" aria-label={`${view.label} por estado`}>
          {Object.entries(UF_GRID).map(([k, [r, c]]) => {
            const v = valueOf(k);
            return (
              <button key={k} type="button" onClick={() => setUf(k === uf ? "" : k)} aria-pressed={k === uf} title={`${k}: ${isTrend ? signed(trend.get(k)?.pct ?? null) : view.fmt(v)}`}
                className={`flex aspect-square flex-col items-center justify-center rounded text-[10px] ${k === uf ? "ring-2 ring-primary" : ""}`}
                style={{ gridRow: r + 1, gridColumn: c + 1, background: isTrend && v ? `hsl(${v > 0 ? "152 60% 40%" : "350 75% 50%"} / ${0.12 + 0.45 * Math.min(1, Math.abs(v) / max)})` : v ? `hsl(var(--primary) / ${0.08 + 0.42 * (v / max)})` : "hsl(var(--muted) / 0.4)" }}>
                <b>{k}</b><span className={isTrend ? "text-[9px]" : "hidden text-[9px] sm:block"}>{!v ? "" : isTrend ? signed(v) : v >= 1000 ? `${(v / 1000).toLocaleString("pt-BR", { maximumFractionDigits: 0 })} mil` : isReach && v < 10 ? v.toLocaleString("pt-BR", { maximumFractionDigits: 1 }) : Math.round(v)}</span>
              </button>);
          })}
        </div>
        <div className="space-y-2 text-xs">
          {isTrend && <div className="space-y-1 rounded-md bg-muted/40 p-2">
            <p className="font-semibold">Últimos 90 dias contra os 90 anteriores</p>
            {[["Mais cresceram", up], ["Mais caíram", down]].map(([label, list]) => (list as typeof up).length > 0 && <p key={label as string}>{label as string}: {(list as typeof up).map((t) => `${t.uf} (${t.diff > 0 ? "+" : "−"}${brl(Math.abs(t.diff))}, ${signed(t.pct)})`).join(", ")}</p>)}
            {!up.length && !down.length && <p>Ainda não há vendas suficientes para comparar.</p>}
            {trend.get(uf) && <p><b>{uf}</b>: {brl(trend.get(uf)!.cur)} agora, {brl(trend.get(uf)!.prev)} antes.{trend.get(uf)!.yoy != null && ` Contra o mesmo período do ano passado: ${signed(trend.get(uf)!.yoy)}.`}</p>}
          </div>}
          {isReach && <div className="space-y-1 rounded-md bg-muted/40 p-2">
            <p className="font-semibold">Compram pouco para o tamanho do estado</p>
            {!reach.length ? <p>São precisos pelo menos 100 clientes com estado conhecido.</p> : <>
              {reach.filter((r) => r.gap >= 5).slice(0, 5).map((r) => <p key={r.uf} className="flex justify-between gap-2"><span><b>{r.uf}</b>: {r.customers} clientes, faltam {r.gap} para a média</span><span className="shrink-0">{brl(r.extra)}</span></p>)}
              <p className="text-[11px] text-muted-foreground">Compara com a média de clientes por habitante do país (Censo 2022). O valor é quanto esses clientes a mais renderiam em 24 meses. Distância e frete podem explicar parte da diferença.</p></>}
          </div>}
          {!sel ? <p className="text-muted-foreground">{uf ? `Nenhum cliente em ${uf}.` : "Toque em um estado para ver as cidades."}</p> : (
            <>
              <div className="flex flex-wrap items-center justify-between gap-2">
                <p><b>{uf}</b>: {sel.customers} clientes, {brl(sel.total)}. {sel.stopped} sem comprar há {STOPPED_DAYS} dias ou mais, que já compraram {brl(sel.stoppedValue)}.</p>
                <Button size="sm" variant="outline" className="h-7 text-[11px]" disabled={!sel.stopped} onClick={() => downloadCsv(`clientes-parados-${uf}.csv`, ["Cliente", "Telefone", "E-mail", "Cidade", "Vendedor", "Pedidos", "Total", "Última compra"], stoppedCustomers(all, uf).map((c) => [c.name, c.phone, c.email, c.city, c.seller, c.orders, Math.round(c.total), c.lastDate]))}><Download className="mr-1 h-3.5 w-3.5" /> Parados</Button>
              </div>
              <div className="max-h-[360px] overflow-auto">
                <table className="w-full"><thead className="sticky top-0 bg-card text-left text-muted-foreground"><tr><th className="p-1.5">Cidade</th><th className="p-1.5 text-right">Clientes</th><th className="p-1.5 text-right">Parados</th><th className="p-1.5 text-right">Valor dos parados</th><th className="p-1.5 text-right">Faturado</th></tr></thead>
                  <tbody>{cities.slice(0, 100).map((c) => <tr key={c.name} className="border-t border-border/50"><td className="p-1.5">{c.name}</td><td className="p-1.5 text-right">{c.customers}</td><td className="p-1.5 text-right">{c.stopped || "—"}</td><td className="p-1.5 text-right">{c.stopped ? brl(c.stoppedValue) : "—"}</td><td className="p-1.5 text-right">{brl(c.total)}</td></tr>)}</tbody></table>
              </div>
            </>)}
          <p className="text-[11px] text-muted-foreground">{unknown > 0 && `${unknown} clientes sem estado válido no pedido ficaram fora do mapa. `}{truncated && "Histórico muito grande: as compras mais antigas não entraram. "}Para falar com os parados, use Disparo em massa e filtre pelo estado.</p>
        </div>
      </div>
    </div>
  );
}
