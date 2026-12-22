import { useEffect, useMemo, useState } from "react";
import { Download, Link2 } from "lucide-react";
import { Card } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { toast } from "sonner";
import { downloadCsv } from "@/lib/csv";
import { fetchProdutosJuntos, isMissingSql } from "@/lib/faturamentoApi";
import { buildPairs, type Pair } from "@/lib/intelligence/basketPairs";
import KitBuilder from "@/components/KitBuilder";
import { useAuth } from "@/hooks/useAuth";
import { useCrossSell } from "@/hooks/useCrossSell";
import { suggestFor } from "@/lib/intelligence/crossSell";
import { Empty, Loading, brl, NeedsSql, pct } from "./shared";

/** Produtos que saem no mesmo pedido: base para combo, vitrine e oferta na conversa. */
export default function PairsTab() {
  const { isAdmin } = useAuth();
  const [days, setDays] = useState(365);
  const [pairs, setPairs] = useState<Pair[]>([]);
  const [state, setState] = useState<"loading" | "ok" | "sql">("loading");
  const [q, setQ] = useState("");

  useEffect(() => {
    let alive = true;
    setState("loading");
    fetchProdutosJuntos(new Date(Date.now() - days * 86400000).toISOString().slice(0, 10), null, 2, 500)
      .then((r) => { if (alive) { setPairs(buildPairs(r)); setState("ok"); } })
      .catch((e) => { if (!alive) return; setPairs([]); setState(isMissingSql(e) ? "sql" : "ok"); if (!isMissingSql(e)) toast.error("Erro ao cruzar os pedidos: " + (e?.message || e)); });
    return () => { alive = false; };
  }, [days]);

  const shown = useMemo(() => {
    const t = q.trim().toLowerCase();
    return (t ? pairs.filter((p) => `${p.a.sku} ${p.a.name} ${p.b.sku} ${p.b.name}`.toLowerCase().includes(t)) : pairs).slice(0, 100);
  }, [pairs, q]);

  return (
    <div className="p-3 sm:p-6 space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-lg font-black flex items-center gap-2"><Link2 className="h-5 w-5 text-primary" /> Produtos que vendem juntos</h2>
          <p className="text-xs text-muted-foreground">Itens do mesmo pedido, em toda a empresa. Use para montar combo ou oferecer o segundo item. O PDV já sugere isto no carrinho.</p>
        </div>
        <div className="flex flex-wrap gap-2">
          {[90, 180, 365].map((d) => <Button key={d} size="sm" variant={days === d ? "default" : "outline"} onClick={() => setDays(d)}>{d} dias</Button>)}
          <Button size="sm" variant="outline" disabled={!pairs.length} onClick={() => downloadCsv("vendem-juntos.csv", ["SKU", "Produto", "SKU junto", "Produto junto", "Pedidos com os dois", "% de quem leva"], pairs.map((p) => [p.a.sku, p.a.name, p.b.sku, p.b.name, p.orders, Math.round(p.confidence * 100)]))}><Download className="mr-1 h-3.5 w-3.5" /> CSV</Button>
        </div>
      </div>
      <CrossCard />
      {isAdmin && state === "ok" && pairs.length > 0 && <KitBuilder pairs={pairs} days={days} />}
      {state === "loading" ? <Loading /> : state === "sql" ? <NeedsSql /> : pairs.length === 0 ? (
        <Empty>Nenhum par se repetiu em 2 pedidos ou mais neste período. Se a planilha traz só uma linha por nota, os pares vêm apenas dos pedidos do Magento.</Empty>
      ) : (
        <>
          <Input placeholder="Filtrar por produto ou SKU" value={q} onChange={(e) => setQ(e.target.value)} className="max-w-sm" />
          <Card className="overflow-x-auto">
            <table className="w-full text-xs">
              <thead className="text-left text-muted-foreground border-b"><tr><th className="p-2">Quem leva</th><th className="p-2">também leva</th><th className="p-2 text-right">Em</th><th className="p-2 text-right">Pedidos com os dois</th><th className="p-2 text-right" title="Quantas vezes mais do que seria por acaso">Acima do acaso</th></tr></thead>
              <tbody>{shown.map((p) => (
                <tr key={`${p.a.sku}|${p.b.sku}`} className="border-b last:border-0">
                  {[p.a, p.b].map((x) => <td key={x.sku} className="p-2"><span className="font-bold">{x.name}</span><span className="block text-[10px] text-muted-foreground">{x.sku}</span></td>)}
                  <td className="p-2 text-right font-bold">{pct(p.confidence * 100)} das vezes</td>
                  <td className="p-2 text-right">{p.orders}</td>
                  <td className="p-2 text-right">{p.lift >= 10 ? Math.round(p.lift) : p.lift.toFixed(1)}x</td>
                </tr>))}</tbody>
            </table>
          </Card>
          <p className="text-[11px] text-muted-foreground">Com menos de 5 pedidos, trate como indício. Pedidos com mais de 30 produtos diferentes ficam de fora.</p>
        </>
      )}
    </div>
  );
}

/** Em pedidos diferentes: tipo de produto que clientes parecidos compram e este cliente ainda não comprou. */
function CrossCard() {
  const { data, isLoading, error } = useCrossSell(true);
  const [from, setFrom] = useState("");
  const list = useMemo(() => {
    if (!data) return [];
    return [...data.byKey.entries()].map(([key, c]) => ({ key, ...c, offer: suggestFor(data, from ? [...c.families].filter((f) => f === from) : c.families, 5).find((o) => !c.families.has(o.family)) })).filter((c) => c.offer && (c.phone || c.email)).sort((a, b) => b.offer!.pct * b.total - a.offer!.pct * a.total);
  }, [data, from]);
  if (isLoading) return <p className="text-xs text-muted-foreground">Cruzando as compras de cada cliente…</p>;
  if (error) return isMissingSql(error) ? null : <p className="text-xs text-amber-600">Não foi possível cruzar as compras dos clientes.</p>;
  if (!data) return null;
  return (
    <Card className="p-3 space-y-2 text-xs">
      <div className="flex flex-wrap items-center justify-between gap-2"><h3 className="text-sm font-black">O que oferecer a quem já é cliente</h3>
        {list.length > 0 && <div className="flex flex-wrap gap-2"><select aria-label="Já comprou" className="h-8 rounded-md border bg-background px-2" value={from} onChange={(e) => setFrom(e.target.value)}><option value="">Já comprou qualquer tipo</option>{[...new Set(data.rules.map((r) => r.from))].sort().map((f) => <option key={f}>{f}</option>)}</select>
          <Button size="sm" variant="outline" className="h-8 text-xs" onClick={() => downloadCsv("ofertas-por-cliente.csv", ["Cliente", "Telefone", "E-mail", "Já comprou", "Oferecer", "Produto mais vendido", "% dos parecidos que compram"], list.map((c) => [c.name, c.phone, c.email, c.offer!.from, c.offer!.family, c.offer!.product, Math.round(c.offer!.pct)]))}><Download className="mr-1 h-3.5 w-3.5" /> CSV</Button></div>}</div>
      <p className="text-muted-foreground">Compara clientes, mesmo em pedidos diferentes, nos últimos 24 meses. O tipo do produto sai da primeira palavra do nome.</p>
      {list.length === 0 && <p>Ainda não há combinação que se repita em pelo menos 8 clientes, acima do acaso.</p>}
      {list.slice(0, 15).map((c) => <div key={c.key} className="flex flex-col gap-0.5 border-b pb-1 last:border-0 sm:flex-row sm:justify-between"><span className="min-w-0 break-words"><b>{c.name || c.email}</b> · {brl(c.total)}</span><span className="text-muted-foreground sm:text-right">comprou {c.offer!.from}; {Math.round(c.offer!.pct)}% desses também levam <b className="text-foreground">{c.offer!.family}</b></span></div>)}
      {list.length > 15 && <p className="text-muted-foreground">Mostrando 15 de {list.length}. O CSV traz todos.</p>}
    </Card>
  );
}
