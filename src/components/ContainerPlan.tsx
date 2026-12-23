import { useMemo, useState } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { downloadCsv } from "@/lib/csv";
import { BOXES, fillBox, type BoxNeed } from "@/lib/intelligence/lot5";

const n = (v: number, d = 1) => v.toLocaleString("pt-BR", { maximumFractionDigits: d }), usd = (v: number) => v.toLocaleString("pt-BR", { style: "currency", currency: "USD", maximumFractionDigits: 0 }), brl = (v: number) => v.toLocaleString("pt-BR", { style: "currency", currency: "BRL", maximumFractionDigits: 0 });
/** Melhor combinação para um contêiner: o que falta antes entra primeiro, e o espaço que sobra vai para o que rende mais. */
export default function ContainerPlan({ needs }: { needs: BoxNeed[] }) {
  const [box, setBox] = useState(BOXES[2]), [budget, setBudget] = useState(""), [supplier, setSupplier] = useState("");
  const names = useMemo(() => [...new Set(needs.map((x) => x.supplier))].sort(), [needs]), r = useMemo(() => fillBox(supplier ? needs.filter((x) => x.supplier === supplier) : needs, box, Number(budget.replace(/\D/g, "")) || 0), [needs, supplier, box, budget]);
  if (!needs.length) return null;
  const full = (r.cbm / box.cbm) * 100, missing = r.noSize.length;
  return (
    <div className="space-y-3 rounded-lg border p-3 text-xs"><h4 className="text-sm font-bold">Montar o contêiner</h4>
      <div className="flex flex-wrap items-end gap-2">{BOXES.map((b) => <Button key={b.id} size="sm" variant={box.id === b.id ? "default" : "outline"} onClick={() => setBox(b)}>{b.name}</Button>)}
        <label>Dinheiro disponível (USD)<Input className="h-9 w-36" inputMode="numeric" placeholder="sem limite" value={budget} onChange={(e) => setBudget(e.target.value)} /></label>
        <label>Fornecedor<select className="block h-9 max-w-[220px] rounded-md border border-input bg-background px-2 text-sm" value={supplier} onChange={(e) => setSupplier(e.target.value)}><option value="">Todos juntos</option>{names.map((s) => <option key={s}>{s}</option>)}</select></label></div>
      {!r.lines.length ? <p className="text-muted-foreground">{missing ? "Não encontrei medida e preço em dólar para estes produtos em nenhuma aba." : "Nada cabe com esse valor."}</p> : <>
        <p><b>{n(r.cbm)} de {box.cbm} m³</b> ({n(full, 0)}%), {n(r.kg, 0)} kg, <b>{usd(r.usd)}</b> na fábrica. Vendido à vista no site: {brl(r.sale)}.{r.stop && ` O que limitou primeiro: ${r.stop}.`}</p>
        <div className="h-2 rounded bg-muted"><div className="h-2 rounded bg-primary" style={{ width: `${Math.min(100, full)}%` }} /></div>
        <div className="max-h-80 divide-y overflow-y-auto rounded-md border">{r.lines.map((l) => <div key={l.sku} className="flex justify-between gap-2 p-2"><span className="min-w-0 break-words"><b>{l.name}</b><span className="block text-muted-foreground">{l.sku} · {l.supplier} · {l.sized && "cerca de "}{n(l.cbm)} m³{l.extra > 0 && ` · ${n(l.extra, 0)} a mais para aproveitar o espaço`}{l.qty < l.wanted && ` · precisava de ${n(l.wanted, 0)}`}</span></span><span className="shrink-0 text-right"><b className="text-sm">{n(l.qty, 0)}</b><span className="block">{usd(l.usd)}</span></span></div>)}</div>
        <Button size="sm" variant="outline" onClick={() => downloadCsv("conteiner.csv", ["SKU", "Produto", "Fornecedor", "Quantidade", "m3", "kg", "USD"], r.lines.map((l) => [l.sku, l.name, l.supplier, l.qty, Math.round(l.cbm * 1000) / 1000, Math.round(l.kg), Math.round(l.usd)]))}>CSV</Button></>}
      {r.lines.some((l) => l.sized) && <p className="text-amber-600">Onde aparece "cerca de", a planilha não traz o CBM do produto. Estimei pelas medidas do texto ou pela parte dele em um contêiner já comprado.</p>}
      {r.out.length > 0 && <p className="text-amber-600">Ficou para o próximo, inteiro ou em parte: {r.out.slice(0, 6).map((x) => x.name).join(", ")}{r.out.length > 6 && ` e mais ${r.out.length - 6}`}.</p>}
      {missing > 0 && <p className="text-amber-600">Sem nenhuma medida, em aba nenhuma, e por isso fora da conta: {r.noSize.slice(0, 6).map((x) => x.name).join(", ")}{missing > 6 && ` e mais ${missing - 6}`}.</p>}
      {r.noCost.length > 0 && <p className="text-amber-600">{r.noCost.length} sem preço em dólar também ficaram de fora.</p>}
      {r.noWeight > 0 && <p className="text-amber-600">{r.noWeight} sem peso na planilha: confirme o peso total com o fornecedor.</p>}
      <p className="text-muted-foreground">Considera o espaço que costuma ser aproveitado, não o volume total. Confirme caixa fechada e arrumação com o fornecedor.</p></div>);
}
