import { useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Ban, PackageX, RotateCcw, Wallet } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { supabase } from "@/integrations/supabase/client";
import { downloadCsv } from "@/lib/csv";
import { familyOf } from "@/lib/intelligence/crossSell";
import { cancellations, type CancelGroup, type CancelSale } from "@/lib/intelligence/cancellations";
import { Empty, Kpi, Loading, brl, fetchAll, pct } from "./shared";

const db = supabase as any, day = (n: number) => new Date(Date.now() - n * 86_400_000).toISOString().slice(0, 10), br = (s: string) => s.split("-").reverse().join("/");
const BAD = ["canceled", "cancelled", "closed"];

function Groups({ title, rows }: { title: string; rows: CancelGroup[] }) {
  return <Card className="space-y-1 p-3 text-xs"><h3 className="text-sm font-black">{title}</h3>{rows.slice(0, 7).map((g) => <p key={g.name} className="flex justify-between gap-2 border-b py-1 last:border-0"><span className="min-w-0 break-words">{g.name}<span className="block text-muted-foreground">{g.orders} pedido(s) · {pct(g.pct, 1)} do que vende</span></span><b className="shrink-0">{brl(g.lost)}</b></p>)}{!rows.length && <p className="text-muted-foreground">Nada no período.</p>}</Card>;
}

/** Cancelamentos e devoluções: onde acontecem e quanto se perdeu de verdade, já sem os pedidos refeitos. */
export default function CancellationsTab() {
  const [days, setDays] = useState(180);
  const { data, isLoading, error } = useQuery({
    queryKey: ["cancellations"], staleTime: 10 * 60_000, retry: false,
    queryFn: async () => {
      const [sales, orders] = await Promise.all([
        fetchAll<CancelSale>((a, b) => db.from("sales_orders").select("id,numero_pedido,data_pedido,nome_cliente,cliente,canal,categoria,forma_pagto,vendedora,status_class,valor_sem_frete,requisicao_parceiro,observacoes").gte("data_pedido", day(365)).in("status_class", ["faturada", "cancelada", "devolvida"]).order("data_pedido", { ascending: false }).order("id").range(a, b), 40000),
        // O produto vem do Magento; se a leitura falhar, o resto da tela continua valendo.
        fetchAll<any>((a, b) => db.from("magento_orders").select("id,order_date,status,magento_order_items(name,sku,row_total)").in("status", BAD).gte("order_date", day(365)).order("order_date", { ascending: false }).order("id").range(a, b), 5000).catch(() => null),
      ]);
      return { sales, orders };
    },
  });
  const v = useMemo(() => (data ? cancellations(data.sales, day(days)) : null), [data, days]);
  const products = useMemo(() => {
    const m = new Map<string, { value: number; orders: Set<string> }>();
    for (const o of data?.orders || []) if (String(o.order_date).slice(0, 10) >= day(days)) for (const i of o.magento_order_items || []) { const x = Number(i.row_total) || 0; if (!(x > 0)) continue; const k = familyOf(i.name) || "Outros", g = m.get(k) ?? { value: 0, orders: new Set<string>() }; g.value += x; g.orders.add(String(o.id)); m.set(k, g); }
    return [...m].sort((a, b) => b[1].value - a[1].value).slice(0, 8);
  }, [data, days]);
  const most = Math.max(1, ...(v?.months.map((m) => m.pct) || [])), notes = v?.list.filter((l) => l.note).length || 0;
  return (
    <div className="space-y-4 p-3 sm:p-6">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="max-w-2xl"><h2 className="flex items-center gap-2 text-lg font-black"><Ban className="h-5 w-5 text-primary" /> Cancelamentos e devoluções</h2>
          <p className="text-xs text-muted-foreground">Se o mesmo cliente comprou de novo em até 60 dias, o valor recomprado sai da perda.</p></div>
        <div className="flex flex-wrap gap-2">{[90, 180, 365].map((d) => <Button key={d} size="sm" variant={days === d ? "default" : "outline"} onClick={() => setDays(d)}>{d} dias</Button>)}
          <Button size="sm" variant="outline" disabled={!v?.list.length} onClick={() => downloadCsv("cancelamentos.csv", ["Pedido", "Data", "Cliente", "Canal", "Situação", "Valor", "Recomprado", "Perdido", "Observação"], v!.list.map((l) => [l.order, br(l.date), l.name, l.channel, l.kind, l.value.toFixed(2), l.back.toFixed(2), (l.value - l.back).toFixed(2), l.note]))}>CSV</Button></div>
      </div>
      {isLoading ? <Loading /> : error || !v ? <Empty>Não foi possível ler os pedidos agora.</Empty> : !v.list.length ? <Empty>Nenhum cancelamento com valor no período.</Empty> : <>
        <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
          <Kpi icon={PackageX} label="Cancelado ou devolvido" value={brl(v.value)} sub={`${v.list.length} pedidos`} />
          <Kpi icon={RotateCcw} label="Recomprado depois" value={brl(v.back)} sub="pelos mesmos clientes em 60 dias" />
          <Kpi icon={Wallet} label="Perda real" value={brl(v.value - v.back)} tone="text-rose-600" />
          <Kpi icon={Ban} label="Do total vendido" value={pct(v.ratePct, 1)} sub="em valor" />
        </div>
        <div className="grid gap-3 lg:grid-cols-2">
          <Groups title="Por canal" rows={v.channel} /><Groups title="Por forma de pagamento" rows={v.payment} /><Groups title="Por vendedor" rows={v.seller} />
          <Card className="space-y-1 p-3 text-xs"><h3 className="text-sm font-black">Por tipo de produto</h3><p className="text-muted-foreground">Pedidos cancelados ou estornados no Magento.</p>
            {data?.orders === null ? <p>Não foi possível ler os itens agora.</p> : products.map(([k, g]) => <p key={k} className="flex justify-between gap-2 border-b py-1 last:border-0"><span className="capitalize">{k}<span className="block text-muted-foreground">{g.orders.size} pedido(s)</span></span><b>{brl(g.value)}</b></p>)}{data?.orders && !products.length && <p>Nada no período.</p>}</Card>
        </div>
        <Card className="space-y-2 p-3"><h3 className="text-sm font-black">Mês a mês, em % do vendido</h3>{v.months.map((m) => <div key={m.month} className="flex items-center gap-2 text-xs"><span className="w-14 shrink-0">{m.month.split("-").reverse().join("/")}</span><div className="h-2 flex-1 rounded bg-muted"><div className="h-full rounded bg-rose-600" style={{ width: `${(m.pct / most) * 100}%` }} /></div><span className="w-28 shrink-0 text-right">{pct(m.pct, 1)} · {brl(m.value)}</span></div>)}</Card>
        <Card className="space-y-1 p-3 text-xs"><h3 className="text-sm font-black">Maiores perdas</h3><p className="text-muted-foreground">{notes ? `${notes} de ${v.list.length} têm observação no pedido.` : "Nenhum pedido traz o motivo escrito. Anote na observação do pedido para a causa aparecer aqui."}</p>
          {v.list.filter((l) => l.value > l.back).slice(0, 30).map((l) => <div key={l.id} className="flex justify-between gap-2 border-b py-2 last:border-0"><span className="min-w-0 break-words"><b>{l.name || "Sem nome"}</b><span className="block text-muted-foreground">Pedido {l.order} · {br(l.date)} · {l.channel} · {l.kind}</span>{l.note && <span className="block">{l.note}</span>}</span><b className="shrink-0">{brl(l.value - l.back)}</b></div>)}</Card>
      </>}
    </div>);
}
