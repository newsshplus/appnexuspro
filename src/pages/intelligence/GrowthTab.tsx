import { useMemo, useState } from "react";
import { Scale, Sparkles, TrendingUp, UserRound } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { downloadCsv } from "@/lib/csv";
import { withCustomerKeys } from "@/lib/customer-segments";
import { usePortfolio } from "@/hooks/useRecovery";
import { useCrossSell } from "@/hooks/useCrossSell";
import { familyOf } from "@/lib/intelligence/crossSell";
import { bestOrigins, customerWorth, fairSellers, whyChanged, type Base, type Worth } from "@/lib/intelligence/growth";
import { Empty, Loading, brl, pct } from "./shared";

const signed = (v: number) => `${v >= 0 ? "+" : "−"}${brl(Math.abs(v))}`;
const tone = (v: number) => (v >= 0 ? "text-emerald-600" : "text-rose-600");
const n1 = (v: number) => v.toLocaleString("pt-BR", { maximumFractionDigits: 2 });
const CAUSE = { clientes: "Quantidade de clientes", frequencia: "Pedidos por cliente", ticket: "Valor de cada pedido" } as const;

function WorthTable({ rows, head }: { rows: Worth[]; head: string }) {
  return rows.length === 0 ? <p className="text-xs text-muted-foreground">Ainda não há grupos com 15 clientes que completaram 12 meses.</p> : (
    <div className="overflow-x-auto"><table className="w-full text-xs">
      <thead className="border-b text-left text-muted-foreground"><tr><th className="p-2">{head}</th><th className="p-2 text-right">Clientes</th><th className="p-2 text-right">1ª compra</th><th className="p-2 text-right">Em 12 meses</th><th className="p-2 text-right">Voltaram</th></tr></thead>
      <tbody>{rows.slice(0, 12).map((w) => <tr key={w.group} className="border-b last:border-0"><td className="p-2 font-bold">{w.group}</td><td className="p-2 text-right">{w.customers}</td><td className="p-2 text-right font-mono">{brl(w.first)}</td><td className="p-2 text-right font-mono font-bold">{brl(w.year)}</td><td className="p-2 text-right">{pct(w.backPct)}</td></tr>)}</tbody>
    </table></div>);
}

/** Crescimento: por que a venda mudou, quanto vale cada cliente, de onde vêm os melhores e a comparação justa entre vendedores. */
export default function GrowthTab() {
  const { rows, loading, error, truncated } = usePortfolio(), items = useCrossSell(true);
  const [days, setDays] = useState(30), [base, setBase] = useState<Base>("ano");
  const why = useMemo(() => (rows ? whyChanged(rows, days, base) : null), [rows, days, base]);
  const byChannel = useMemo(() => customerWorth((rows || []).map((r) => ({ key: r.key, date: r.date, value: r.value, group: r.channel || "Não informado" }))), [rows]);
  const byFamily = useMemo(() => customerWorth(withCustomerKeys((items.data?.rows || []).map((r) => ({ key: "", name: r.cliente || "", phone: r.customer_phone || "", email: (r.customer_email || "").trim().toLowerCase(), date: r.data_pedido, value: Number(r.valor_faturavel) || 0, group: familyOf(r.descricao) })))), [items.data]);
  const origins = useMemo(() => bestOrigins(rows || []), [rows]), fair = useMemo(() => fairSellers(rows || []), [rows]);
  if (loading) return <Loading />;
  if (error || !rows) return <Empty>Não foi possível ler as vendas agora{error ? `: ${error.message}` : ""}.</Empty>;
  const main = why && [...why.effects].sort((a, b) => Math.abs(b.value) - Math.abs(a.value)).find((e) => Math.sign(e.value) === Math.sign(why.diff));
  const largest = why ? Math.max(1, ...why.effects.map((e) => Math.abs(e.value))) : 1;
  return (
    <div className="space-y-4 p-3 sm:p-6">
      <div><h2 className="flex items-center gap-2 text-lg font-black"><TrendingUp className="h-5 w-5 text-primary" /> Crescimento</h2>
        <p className="text-xs text-muted-foreground">Vendas faturadas pela regra oficial. Nada aqui altera metas ou comissões.{truncated ? " O histórico é grande e a parte mais antiga ficou de fora." : ""}</p></div>

      <Card className="space-y-3 p-3 sm:p-4">
        <h3 className="text-sm font-black">Por que a venda mudou</h3>
        <div className="flex flex-wrap gap-2">
          {[30, 90, 180].map((d) => <Button key={d} size="sm" variant={days === d ? "default" : "outline"} onClick={() => setDays(d)}>{d} dias</Button>)}
          {([["ano", "Contra um ano antes"], ["antes", "Contra o período anterior"]] as const).map(([k, l]) => <Button key={k} size="sm" variant={base === k ? "default" : "outline"} onClick={() => setBase(k)}>{l}</Button>)}
        </div>
        {!why ? <p className="text-xs text-muted-foreground">Não há histórico suficiente para esta comparação. Escolha um período menor.</p> : <>
          <p className="text-sm">Foram <b>{brl(why.now.revenue)}</b>, contra {brl(why.before.revenue)}: <b className={tone(why.diff)}>{signed(why.diff)}</b>.{main ? ` O que mais pesou: ${CAUSE[main.id].toLowerCase()}.` : ""}</p>
          <div className="space-y-2">{why.effects.map((e) => {
            const [a, b] = e.id === "clientes" ? [why.before.customers, why.now.customers].map(String) : e.id === "frequencia" ? [n1(why.before.perCustomer), n1(why.now.perCustomer)] : [brl(why.before.ticket), brl(why.now.ticket)];
            return <div key={e.id} className="text-xs"><p className="flex justify-between gap-2"><span><b>{CAUSE[e.id]}</b> <span className="text-muted-foreground">de {a} para {b}</span></span><b className={`shrink-0 ${tone(e.value)}`}>{signed(e.value)}</b></p>
              <div className="mt-1 h-1.5 rounded bg-muted"><div className={`h-full rounded ${e.value >= 0 ? "bg-emerald-600" : "bg-rose-600"}`} style={{ width: `${(Math.abs(e.value) / largest) * 100}%` }} /></div></div>;
          })}</div>
          <p className="text-xs text-muted-foreground">As três partes somam a diferença inteira. Clientes de primeira compra trouxeram {brl(why.newValue)}, contra {brl(why.newBefore)} na comparação. Clientes antigos: {brl(why.now.revenue - why.newValue)}, contra {brl(why.before.revenue - why.newBefore)}.</p>
        </>}
      </Card>

      <Card className="space-y-3 p-3 sm:p-4">
        <h3 className="flex items-center gap-2 text-sm font-black"><UserRound className="h-4 w-4 text-primary" /> Quanto vale um cliente em 12 meses</h3>
        {byChannel.all && <p className="text-sm">Em média, um cliente novo compra {brl(byChannel.all.first)} na primeira vez e soma <b>{brl(byChannel.all.year)}</b> em 12 meses. {pct(byChannel.all.backPct)} voltam nesse prazo.</p>}
        <WorthTable rows={byChannel.groups} head="Canal da 1ª compra" /><WorthTable rows={byFamily.groups} head="Tipo do 1º produto" />
        <p className="text-xs text-muted-foreground">Só entram clientes que já completaram 12 meses desde a primeira compra. O tipo do produto vem dos pedidos do Magento. Use o valor de 12 meses como teto do que vale gastar para trazer um cliente, antes de descontar custo e impostos.</p>
      </Card>

      <Card className="space-y-3 p-3 sm:p-4">
        <h3 className="flex items-center gap-2 text-sm font-black"><Sparkles className="h-4 w-4 text-primary" /> De onde vêm os melhores clientes</h3>
        {origins.length === 0 ? <p className="text-xs text-muted-foreground">Ainda não há clientes suficientes para comparar.</p> : <div className="overflow-x-auto"><table className="w-full text-xs">
          <thead className="border-b text-left text-muted-foreground"><tr><th className="p-2">Canal de entrada</th><th className="p-2 text-right">Clientes no ano</th><th className="p-2 text-right">Entre os melhores</th><th className="p-2 text-right">Contra a média</th><th className="p-2 text-right">Compraram no ano</th></tr></thead>
          <tbody>{origins.map((o) => <tr key={o.channel} className="border-b last:border-0"><td className="p-2 font-bold">{o.channel}</td><td className="p-2 text-right">{o.customers}</td><td className="p-2 text-right">{o.best} ({pct(o.ratePct, 1)})</td><td className={`p-2 text-right font-bold ${tone(o.index - 1)}`}>{n1(o.index)}×</td><td className="p-2 text-right font-mono">{brl(o.value)}</td></tr>)}</tbody></table></div>}
        <p className="text-xs text-muted-foreground">"Melhores" são os 10% que mais compraram em 12 meses. Acima de 1× o canal traz mais clientes bons do que a média.</p>
      </Card>

      <Card className="space-y-3 p-3 sm:p-4">
        <div className="flex flex-wrap items-center justify-between gap-2"><h3 className="flex items-center gap-2 text-sm font-black"><Scale className="h-4 w-4 text-primary" /> Comparação justa entre vendedores</h3>
          <Button size="sm" variant="outline" disabled={!fair.length} onClick={() => downloadCsv("vendedores-comparacao.csv", ["Vendedor", "Clientes na carteira", "Esperado em 90 dias", "Real da carteira", "Real / esperado", "Clientes novos", "Venda para novos"], fair.map((f) => [f.seller, f.clients, Math.round(f.expected), Math.round(f.real), n1(f.index), f.newClients, Math.round(f.newValue)]))}>CSV</Button></div>
        {fair.length === 0 ? <p className="text-xs text-muted-foreground">Ainda não há histórico suficiente para saber o que cada carteira deveria render.</p> : <div className="overflow-x-auto"><table className="w-full text-xs">
          <thead className="border-b text-left text-muted-foreground"><tr><th className="p-2">Vendedor</th><th className="p-2 text-right">Carteira</th><th className="p-2 text-right">Esperado</th><th className="p-2 text-right">Real</th><th className="p-2 text-right">Resultado</th><th className="p-2 text-right">Clientes novos</th></tr></thead>
          <tbody>{fair.map((f) => <tr key={f.seller} className="border-b last:border-0"><td className="p-2 font-bold">{f.seller}</td><td className="p-2 text-right">{f.clients}</td><td className="p-2 text-right font-mono">{brl(f.expected)}</td><td className="p-2 text-right font-mono">{brl(f.real)}</td><td className={`p-2 text-right font-bold ${tone(f.index - 1)}`}>{pct(f.index * 100)}</td><td className="p-2 text-right whitespace-nowrap">{f.newClients} · {brl(f.newValue)}</td></tr>)}</tbody></table></div>}
        <p className="text-xs text-muted-foreground">Últimos 90 dias. O esperado é o que clientes com o mesmo histórico costumavam comprar. 100% é o normal para aquela carteira; acima disso, o resultado superou o histórico. Uma venda muito grande pode puxar o número. Serve para conversar e apoiar, não para calcular comissão.</p>
      </Card>
    </div>);
}
