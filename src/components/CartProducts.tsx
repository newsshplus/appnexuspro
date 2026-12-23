import { useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Loader2, PackageSearch } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { MIN_CARTS, stuckProducts, type CartLite, type StuckProduct, type Why } from "@/lib/intelligence/cartProducts";
import { catalogQuery, profitQuery } from "@/lib/intelligence/queries";
import { brl, pct } from "@/pages/intelligence/shared";

const LABEL: Record<Why, string> = { sem_estoque: "Sem estoque", preco_caiu: "Ficou mais barato", nao_vende: "Entra e não vende", acima: "Para mais que o normal" };
const todo = (p: StuckProduct, w: Why): string => ({
  sem_estoque: "O site está sem este produto. Reponha, ou ofereça um parecido a quem deixou no carrinho.",
  preco_caiu: p.price ? `Estava ${brl(p.price[0])} no carrinho e hoje está ${brl(p.price[1])} no site. É um bom motivo para falar com o cliente.` : "",
  nao_vende: "Ninguém comprou no site no período. Abra a página como cliente: confira preço, frete para um CEP distante, fotos e medidas.",
  acima: "Compare o preço e o frete com os dos concorrentes, e veja se a página responde às dúvidas do cliente.",
})[w];

/** Para o gestor: o que fica parado no carrinho e o que dá para corrigir na loja. */
export default function CartProducts({ carts, onPick }: { carts: CartLite[]; onPick: (p: { name: string; ids: string[] }) => void }) {
  const sales = useQuery(profitQuery(60)), cat = useQuery(catalogQuery), [show, setShow] = useState(10);
  const r = useMemo(() => (sales.data ? stuckProducts(carts, sales.data.orders, cat.data ?? null) : null), [carts, sales.data, cat.data]);
  return (
    <Card className="space-y-3 p-3 text-xs">
      <div><h3 className="flex items-center gap-2 text-sm font-black"><PackageSearch className="h-4 w-4 text-primary" /> O que fica parado no carrinho</h3><p className="text-muted-foreground">Compara os produtos dos carrinhos abertos com o que foi comprado no site no mesmo período.</p></div>
      {sales.isLoading || cat.isLoading ? <Loader2 className="h-4 w-4 animate-spin" /> : !r ? <p>Não foi possível ler as vendas do site. <button type="button" className="font-semibold underline" onClick={() => void sales.refetch()}>Tentar de novo</button></p> : <>
        {cat.isError && <p className="text-amber-600">Preço e estoque não foram lidos agora: a lista abaixo não mostra falta nem queda de preço. <button type="button" className="font-semibold underline" onClick={() => void cat.refetch()}>Tentar de novo</button></p>}
        {!r.list.length ? <p>Nenhum produto se repete em {MIN_CARTS} carrinhos ou mais, e nenhum está sem estoque ou ficou mais barato.</p> : <div className="divide-y">{r.list.slice(0, show).map((p) => (
          <div key={p.sku} className="space-y-1 py-2">
            <div className="flex items-start justify-between gap-3"><p className="min-w-0 break-words text-sm font-bold">{p.name}</p><b className="shrink-0">{brl(p.value)}</b></div>
            <p className="text-muted-foreground">SKU {p.sku} · {p.carts} {p.carts === 1 ? "cliente deixou" : "clientes deixaram"} no carrinho, {p.bought} {p.bought === 1 ? "comprou" : "compraram"} no site{p.stock !== null && ` · ${p.stock.toLocaleString("pt-BR")} em estoque`}</p>
            {p.why.map((w) => <p key={w}><Badge variant="outline" className="mr-1 text-amber-600">{LABEL[w]}</Badge>{todo(p, w)}</p>)}
            <Button size="sm" variant="outline" className="h-8 text-xs" onClick={() => onPick({ name: p.name, ids: p.ids })}>Ver os clientes</Button>
          </div>))}</div>}
        {r.list.length > show && <Button size="sm" variant="outline" className="w-full" onClick={() => setShow(show + 10)}>Mostrar mais ({r.list.length - show})</Button>}
        <p className="text-muted-foreground">Desde {new Date(r.since).toLocaleDateString("pt-BR")}, sem os carrinhos do último dia. {r.usual === null ? "Ainda há poucos casos para comparar um produto com a média da loja." : `Na média da loja, de cada 100 clientes que escolheram um produto, ${pct(r.usual * 100).replace("%", "")} deixaram no carrinho.`} Só entram carrinhos com o e-mail do cliente, então serve para comparar produtos entre si, não como taxa de abandono do site.</p>
      </>}
    </Card>);
}
