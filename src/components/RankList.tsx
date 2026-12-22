import { useState } from "react";

export interface RankItem { name: string; value: number; extra?: string }
const fmt = (n: number) => n.toLocaleString("pt-BR", { maximumFractionDigits: 0 });

/** Lista com o nome inteiro, os números embaixo e uma barra de proporção. Cabe na largura do celular. */
export default function RankList({ items, unit, first = 8 }: { items: RankItem[]; unit: string; first?: number }) {
  const [all, setAll] = useState(false), max = Math.max(1, ...items.map((i) => i.value)), list = all ? items : items.slice(0, first);
  if (!items.length) return <p className="text-sm text-muted-foreground">Sem dados neste período.</p>;
  return (
    <div className="space-y-3">
      {list.map((i, n) => <div key={`${i.name}-${n}`} className="space-y-1 text-sm">
        <p className="break-words font-medium [overflow-wrap:anywhere]">{i.name}</p>
        <div className="flex flex-wrap justify-between gap-x-3 text-xs text-muted-foreground"><span><b className="text-foreground">{fmt(i.value)}</b> {unit}</span>{i.extra && <span>{i.extra}</span>}</div>
        <div className="h-1.5 rounded-full bg-muted"><div className="h-full rounded-full bg-primary" style={{ width: `${Math.max(1, (i.value / max) * 100)}%` }} /></div>
      </div>)}
      {items.length > first && <button type="button" className="h-10 w-full rounded-md border border-border text-sm hover:bg-accent" onClick={() => setAll(!all)}>{all ? "Mostrar menos" : `Mostrar mais (${items.length - first})`}</button>}
    </div>
  );
}
