import { useEffect, useMemo, useRef, useState } from "react";
import { useSearchParams } from "react-router-dom";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { ShipmentDates, usdText } from "@/components/ContainersComing";
import { dueText, readShipments, sameOrder } from "@/lib/china-shipments";

export interface ShipmentItem { fornecedor: string; quote: string; sku: string; codigoFabricante: string; nome: string; photo: string; qty: number | null; unit: number | null; total: number | null; currency: string; currencyConflict: boolean; stock: number | null; price: number | null }
const n = (v: number | null) => (v === null ? "?" : v.toLocaleString("pt-BR", { maximumFractionDigits: 2 }));

/** Embarque e chegada de cada pedido, com os produtos que estão vindo, quantidade e valores. */
export default function ChinaShipments({ rows, items }: { rows: string[][]; items: ShipmentItem[] }) {
  const [params] = useSearchParams(), asked = params.get("pedido") || "", [open, setOpen] = useState(asked), [find, setFind] = useState(""), [later, setLater] = useState(false), spot = useRef<HTMLDivElement>(null);
  const data = useMemo(() => readShipments(rows), [rows]), full = useMemo(() => data.list.map((s) => ({ s, items: items.filter((i) => sameOrder(s.ref, i.fornecedor, i.quote)) })), [data, items]);
  useEffect(() => { if (asked) setOpen(asked); }, [asked]);
  useEffect(() => { if (asked && open === asked && full.length) spot.current?.scrollIntoView?.({ block: "start", behavior: "smooth" }); }, [asked, open, full.length]);
  const low = find.trim().toLowerCase(), waiting = full.filter((x) => x.s.stage === "pedido").length;
  const list = full.filter((x) => (low ? `${x.s.ref} ${x.s.empresa} ${x.s.invoice} ${x.items.map((i) => `${i.sku} ${i.codigoFabricante} ${i.nome}`).join(" ")}`.toLowerCase().includes(low) : later || x.s.stage !== "pedido" || x.s.ref === asked));
  return (
    <Card className="space-y-3 p-3 text-xs sm:p-4"><div><h3 className="text-base font-bold">Embarques e chegadas</h3><p className="text-muted-foreground">Datas da aba IMPORTAÇÕES. {data.usual !== null ? `Nos últimos ${data.sample} pedidos que já chegaram, a carga entrou no galpão cerca de ${data.usual} dias depois da previsão do navio. É essa demora que uso em "no galpão perto de".` : "Ainda não há pedidos recentes suficientes para estimar a chegada no galpão."}</p></div>
      <Input aria-label="Buscar pedido, invoice ou produto" className="h-9 max-w-sm" placeholder="Buscar pedido, invoice, SKU ou produto" value={find} onChange={(e) => setFind(e.target.value)} />
      {!list.length && <p className="py-4 text-center text-muted-foreground">{low ? "Nenhum pedido em aberto com essa busca." : "Nenhum pedido embarcado em aberto."}</p>}
      {list.map(({ s, items: l }) => { const on = open === s.ref, same = l.length > 0 && l.every((i) => i.currency === "USD" && !i.currencyConflict), sum = same ? l.reduce((a, i) => a + (i.total || 0), 0) : 0; return (
        <div key={`${s.ref}${s.invoice}`} ref={s.ref === asked ? spot : undefined} className={`scroll-mt-20 space-y-1 rounded-lg border p-3 ${s.ref === asked ? "border-primary" : ""}`}>
          <div className="flex items-start justify-between gap-2"><p className="text-sm font-bold">{s.ref} <span className={s.days !== null && s.days < 0 ? "text-rose-600" : "text-primary"}>{s.stage === "pedido" ? "ainda não embarcou" : s.stage === "embarcar" ? "ainda vai embarcar" : s.days === null ? "sem previsão" : dueText(s.days)}</span></p><Button size="sm" variant="outline" className="h-8 shrink-0" aria-expanded={on} onClick={() => setOpen(on ? "" : s.ref)}>{on ? "Fechar" : `Produtos (${l.length})`}</Button></div>
          <p className="text-muted-foreground">{[s.empresa && `Empresa ${s.empresa}`, usdText(s.usd), s.containers && `${s.containers} ${s.containers === "1" ? "contêiner" : "contêineres"}`, s.cbm && `${s.cbm} m³`, `30% ${s.paid30 ? "pago" : "em aberto"}`, `70% ${s.paid70 ? "pago" : "em aberto"}`].filter(Boolean).join(" · ")}</p><ShipmentDates s={s} />
          {(s.invoice || s.trade) && <p className="break-words text-muted-foreground">{[s.invoice && `Invoice ${s.invoice}`, s.trade].filter(Boolean).join(" · ")}</p>}
          {on && (l.length ? <div className="divide-y border-t pt-1">{l.map((i, k) => <div key={k} className="flex gap-3 py-2">{i.photo ? <img src={i.photo} alt="" loading="lazy" className="h-12 w-12 shrink-0 rounded bg-white object-contain" /> : <div className="h-12 w-12 shrink-0 rounded bg-muted" />}<div className="min-w-0 break-words"><p className="font-semibold">{(i.nome || "Sem nome").split("\n")[0].slice(0, 120)}</p><p className="text-muted-foreground">{[i.sku && `SKU ${i.sku}`, i.codigoFabricante && `código ${i.codigoFabricante}`].filter(Boolean).join(" · ") || "Sem SKU"}</p><p>{n(i.qty)} unidades{i.unit !== null && ` a ${i.currency} ${n(i.unit)}`}{i.total !== null && `, total ${i.currency} ${n(i.total)}`}</p>{(i.stock !== null || i.price !== null) && <p className="text-muted-foreground">{[i.stock !== null && `${n(i.stock)} em estoque hoje`, i.price !== null && `vende a R$ ${n(i.price)}`].filter(Boolean).join(", ")}</p>}</div></div>)}
            {sum > 0 && <p className="pt-2 font-semibold">Soma dos produtos: {usdText(sum)}{s.usd !== null && Math.abs(sum - s.usd) > s.usd * 0.02 && <span className="font-normal text-amber-600"> (no cronograma está {usdText(s.usd)})</span>}</p>}</div>
            : <p className="border-t pt-2 text-amber-600">Não achei os produtos deste pedido em nenhuma aba de fornecedor.</p>)}
        </div>); })}
      {!low && waiting > 0 && <Button size="sm" variant="ghost" className="w-full" onClick={() => setLater(!later)}>{later ? "Esconder os que não embarcaram" : `Ver ${waiting} que ainda não embarcaram`}</Button>}
    </Card>);
}
