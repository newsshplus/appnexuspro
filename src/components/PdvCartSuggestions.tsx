import { useEffect, useMemo, useState } from "react";
import { Plus } from "lucide-react";
import { Button } from "@/components/ui/button";
import { fetchProdutosJuntos } from "@/lib/faturamentoApi";
import { suggestForCart, type PairRow } from "@/lib/intelligence/basketPairs";

/** "Quem leva isto também leva": oferece no carrinho o que costuma sair no mesmo pedido. Some se não houver histórico. */
export default function PdvCartSuggestions({ skus, onAdd, busy }: { skus: string[]; onAdd: (sku: string) => void; busy?: boolean }) {
  const [rows, setRows] = useState<PairRow[]>([]);
  const key = [...new Set(skus)].sort().join("\n");
  useEffect(() => {
    let alive = true;
    if (!key) { setRows([]); return; }
    // Espera a pessoa terminar de montar o carrinho antes de consultar.
    const t = setTimeout(() => {
      fetchProdutosJuntos(new Date(Date.now() - 365 * 86400000).toISOString().slice(0, 10), key.split("\n"), 2, 100)
        .then((r) => { if (alive) setRows(r); }).catch(() => { if (alive) setRows([]); });
    }, 700);
    return () => { alive = false; clearTimeout(t); };
  }, [key]);
  const list = useMemo(() => suggestForCart(rows, key.split("\n")), [rows, key]);
  if (!key || !list.length) return null;
  return (
    <div className="mt-3 rounded-md border border-primary/30 bg-primary/5 p-2 text-xs">
      <p className="mb-1 font-semibold">Quem leva isto também leva</p>
      {list.map((s) => (
        <div key={s.sku} className="flex items-center justify-between gap-2 py-1">
          <span className="min-w-0"><span className="block truncate">{s.name}</span><span className="text-[10px] text-muted-foreground">{s.sku} · {Math.round(s.pct)}% dos pedidos</span></span>
          <Button size="sm" variant="outline" className="h-7 shrink-0 gap-1 text-[10px]" disabled={busy} onClick={() => onAdd(s.sku)}><Plus className="h-3 w-3" /> Adicionar</Button>
        </div>))}
    </div>
  );
}
