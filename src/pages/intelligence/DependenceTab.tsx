import { useMemo } from "react";
import { useQuery } from "@tanstack/react-query";
import { ShieldAlert } from "lucide-react";
import { Card } from "@/components/ui/card";
import { usePurchaseRows } from "@/hooks/usePurchaseRows";
import { fetchMargemProduto } from "@/lib/faturamentoApi";
import { dependence, type Dependence } from "@/lib/intelligence/lot7";
import { Empty, Loading, brl, pct } from "./shared";

const TONE = { alta: ["Alta", "text-rose-600"], media: ["Média", "text-amber-600"], baixa: ["Baixa", "text-emerald-600"] } as const;
const DO: Record<string, string> = {
  cliente: "Marque um contato de rotina com os maiores e veja em Clientes em risco se algum está comprando menos.", produto: "Confira o estoque e o próximo contêiner do líder e procure um segundo produto para o mesmo cliente.",
  vendedor: "Garanta que os clientes estejam no CRM, com histórico, e que outra pessoa conheça os maiores.", canal: "Regra ou taxa nova desse canal pesa em tudo. Veja em Produto por canal o que dá para vender também em outro.", estado: "Veja em Nova região quais estados já compram e podem crescer.",
};
/** Dependência: o quanto a venda de 12 meses está apoiada em poucos clientes, produtos, vendedores, canais ou estados. */
export default function DependenceTab() {
  const q = usePurchaseRows(), products = useQuery({ queryKey: ["dependence-products"], staleTime: 10 * 60_000, retry: false, queryFn: async () => { const d = await fetchMargemProduto(new Date(Date.now() - 365 * 86400_000).toISOString().slice(0, 10)); return [...d.produtos, ...d.produtos_sem_custo].map((p) => ({ group: p.sku, name: p.nome || p.sku, value: p.receita })); } });
  const list = useMemo(() => {
    if (!q.data) return []; const rows = q.data.rows, full = !q.data.truncated, by = (id: string, label: string, f: (r: (typeof rows)[number]) => string, name?: (r: (typeof rows)[number]) => string) => dependence(id, label, rows.map((r) => ({ group: f(r), name: name?.(r), value: r.value, date: r.date })), new Date(), full);
    return [by("cliente", "Clientes", (r) => r.key, (r) => r.name), products.data ? dependence("produto", "Produtos (pedidos do Magento)", products.data) : null, by("vendedor", "Vendedores", (r) => (r.seller || "").toUpperCase()), by("canal", "Canais", (r) => r.channel || ""), by("estado", "Estados", (r) => (r.state || "").toUpperCase())].filter((d): d is Dependence => !!d);
  }, [q.data, products.data]);
  if (q.isLoading) return <Loading />;
  if (q.error) return <div className="p-3 sm:p-6"><Empty>Não foi possível ler as vendas agora. <button type="button" className="font-semibold underline" onClick={() => void q.refetch()}>Tentar de novo</button></Empty></div>;
  return (
    <div className="space-y-3 p-3 text-xs sm:p-6"><div className="max-w-2xl"><h2 className="flex items-center gap-2 text-lg font-black"><ShieldAlert className="h-5 w-5 text-primary" /> Dependência</h2><p className="text-muted-foreground">O que aconteceria se você perdesse o maior cliente, produto, vendedor ou canal. Vendas faturadas dos últimos 12 meses.</p></div>
      {!list.length ? <Empty>Sem vendas nos últimos 12 meses.</Empty> : list.map((d) => <Card key={d.id} className="space-y-2 p-3"><div className="flex items-start justify-between gap-2"><h3 className="text-sm font-black">{d.label}</h3><span className={`shrink-0 font-bold ${TONE[d.level][1]}`}>Dependência {TONE[d.level][0].toLowerCase()}</span></div>
        <p className="break-words"><b>{d.top[0].name}</b> responde por <b>{pct(d.first, 1)}</b> da venda, cerca de {brl(d.monthly)} por mês.{d.before !== null && ` No ano anterior era ${pct(d.before, 1)}.`} {d.count > 1 && `${d.half} de ${d.count.toLocaleString("pt-BR")} ${d.half === 1 ? "faz" : "fazem"} metade do faturamento.`}</p>
        <div className="space-y-1.5">{d.top.map((s) => <div key={s.name}><p className="flex justify-between gap-2"><span className="min-w-0 break-words">{s.name}</span><span className="shrink-0 font-semibold">{pct(s.pct, 1)} · {brl(s.value)}</span></p><div className="mt-1 h-1.5 rounded bg-muted"><div className="h-full rounded bg-primary" style={{ width: `${Math.min(100, s.pct)}%` }} /></div></div>)}</div>
        {d.level !== "baixa" && <p><b>O que fazer:</b> {DO[d.id]}</p>}</Card>)}
      {products.error && <p className="text-amber-600">Não consegui ler as vendas por produto agora.</p>}{q.data?.truncated && <p className="text-amber-600">O histórico é grande e a parte mais antiga ficou de fora, por isso não há comparação com o ano anterior.</p>}
      <p className="text-muted-foreground">Os cortes de alta, média e baixa são uma referência de gestão, não uma regra: cliente acima de 10% da venda, ou canal e vendedor acima da metade, já pedem um plano B.</p>
    </div>);
}
