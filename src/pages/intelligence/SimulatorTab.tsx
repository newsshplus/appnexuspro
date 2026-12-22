import { useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { SlidersHorizontal } from "lucide-react";
import { Card } from "@/components/ui/card";
import { usePortfolio } from "@/hooks/useRecovery";
import { marginRows, marginSummary } from "@/lib/intelligence/margin";
import { margin90Query } from "@/lib/intelligence/queries";
import { simBase, simPrice } from "@/lib/intelligence/simulator";
import { Empty, Loading, brl, pct } from "./shared";

const sign = (v: number) => `${v > 0 ? "+" : v < 0 ? "−" : ""}${Math.abs(v)}%`, money = (v: number) => `${v >= 0 ? "+" : "−"}${brl(Math.abs(v))}`, tone = (v: number) => (v >= 0 ? "text-emerald-600" : "text-rose-600");
function Slide({ label, value, min, max, step = 1, set }: { label: string; value: number; min: number; max: number; step?: number; set: (v: number) => void }) {
  return <label className="block text-xs"><span className="flex justify-between"><span>{label}</span><b className="text-sm">{min < 0 ? sign(value) : `${value}%`}</b></span><input type="range" className="w-full accent-[hsl(var(--primary))]" min={min} max={max} step={step} value={value} onChange={(e) => set(Number(e.target.value))} /></label>;
}

/** Simulador: quanto mudam a venda e o lucro com preço, clientes recuperados e segunda compra. Não altera nada no sistema. */
export default function SimulatorTab() {
  const { rows, loading, error } = usePortfolio(), m = useQuery(margin90Query);
  const [price, setPrice] = useState(5), [volume, setVolume] = useState(-5), [back, setBack] = useState(10), [second, setSecond] = useState(10);
  const sum = useMemo(() => (m.data ? marginSummary(marginRows(m.data), m.data) : null), [m.data]), b = useMemo(() => (rows ? simBase(rows, sum?.pct ?? null) : null), [rows, sum]);
  if (loading || m.isLoading) return <Loading />;
  if (error || !rows) return <Empty>Não foi possível ler as vendas agora.</Empty>;
  if (!b) return <Empty>São precisos pelo menos 90 dias de vendas para simular.</Empty>;
  const r = simPrice(b, price, volume);
  return (
    <div className="space-y-4 p-3 sm:p-6">
      <div><h2 className="flex items-center gap-2 text-lg font-black"><SlidersHorizontal className="h-5 w-5 text-primary" /> Simulador</h2><p className="text-xs text-muted-foreground">Parte da média mensal dos últimos 12 meses: {brl(b.month)} em {Math.round(b.orders)} pedidos. É só uma conta: não muda preço, meta nem comissão.</p></div>
      <div className="grid gap-3 lg:grid-cols-2">
        <Card className="space-y-3 p-3 sm:p-4"><h3 className="text-sm font-black">Mudar o preço</h3>
          <Slide label="Preço" value={price} min={-20} max={20} set={setPrice} /><Slide label="Quantidade vendida" value={volume} min={-40} max={40} set={setVolume} />
          <p className="text-sm">Venda por mês: <b className={tone(r.revenue)}>{money(r.revenue)}</b>{r.profit != null && <><br />Lucro bruto por mês: <b className={tone(r.profit)}>{money(r.profit)}</b></>}</p>
          {r.breakEven == null ? <p className="text-xs text-muted-foreground">Sem custo cadastrado não dá para calcular o lucro.</p> : price !== 0 && <p className="text-xs">Com o preço em {sign(price)}, {price > 0 ? <>o lucro só piora se a quantidade cair mais de <b>{pct(Math.abs(r.breakEven), 1)}</b>.</> : <>a quantidade precisa subir <b>{pct(r.breakEven, 1)}</b> para o lucro ficar igual.</>}</p>}
          {sum?.pct != null && <p className="text-xs text-muted-foreground">Usa a margem bruta de {pct(sum.pct, 1)} dos últimos 90 dias{sum.cobertura < 70 ? `, conhecida em só ${pct(sum.cobertura)} das vendas: trate como aproximação` : ""}. Quanto a quantidade muda é escolha sua: o sistema não tem teste de preço para prever isso.</p>}</Card>
        <Card className="space-y-3 p-3 sm:p-4"><h3 className="text-sm font-black">Trazer clientes de volta</h3>
          <Slide label={`Dos ${b.stopped.toLocaleString("pt-BR")} clientes parados`} value={back} min={0} max={50} set={setBack} />
          <p className="text-sm">Se cada um fizer uma compra: <b className="text-emerald-600">{money(b.stoppedOnce * back / 100)}</b><br />Se voltarem ao ritmo antigo, por ano: <b className="text-emerald-600">{money(b.stoppedYear * back / 100)}</b></p>
          <p className="text-xs text-muted-foreground">Parados: sem comprar há mais de 120 dias e menos de 2 anos. O primeiro número é o mais prudente.</p></Card>
        <Card className="space-y-3 p-3 sm:p-4"><h3 className="text-sm font-black">Conseguir a segunda compra</h3>
          <Slide label={`Dos ${b.oneTime.toLocaleString("pt-BR")} que compraram só uma vez em 12 meses`} value={second} min={0} max={50} set={setSecond} />
          <p className="text-sm">Vendas a mais: <b className="text-emerald-600">{money(b.oneTime * b.ticket * second / 100)}</b></p><p className="text-xs text-muted-foreground">Uma compra para cada um, no valor médio de {brl(b.ticket)}.</p></Card>
      </div>
    </div>);
}
