import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Link } from "react-router-dom";
import { Ship } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { useAuth } from "@/hooks/useAuth";
import { dueText, IMPORTS_CSV, readShipments, shipmentPath, type Shipment } from "@/lib/china-shipments";
import { parseCsvText } from "@/lib/csv";

export const usdText = (n: number | null) => (n === null ? "" : n.toLocaleString("pt-BR", { style: "currency", currency: "USD" }));
export function ShipmentDates({ s }: { s: Shipment }) {
  return <><p>{s.shipped ? `${s.stage === "embarcar" ? "Embarca" : "Embarcou"} em ${s.shipped}${s.sailing !== null && s.sailing > 0 ? `, há ${s.sailing} dias` : ""}` : "Ainda sem data de embarque"}. {s.eta ? `Navio previsto para ${s.eta}.` : "Sem previsão de chegada."}{s.store && s.storeDays !== null && s.storeDays >= 0 && ` No galpão perto de ${s.store}.`}</p>{s.note && <p className="text-amber-600">{s.note}</p>}</>;
}

/** Dashboard: contêineres a caminho, com a empresa, o pedido para procurar e o valor. Só para quem abre Compras China. */
export default function ContainersComing() {
  const { canAccessPath } = useAuth(), allowed = canAccessPath("/operacoes?tab=compras-china"), [all, setAll] = useState(false);
  const q = useQuery({ queryKey: ["china-shipments"], enabled: allowed, staleTime: 15 * 60_000, retry: 1, queryFn: async () => { const r = await fetch(IMPORTS_CSV); if (!r.ok) throw new Error(`HTTP ${r.status}`); return readShipments(parseCsvText(await r.text())); } });
  if (!allowed || q.isLoading) return null;
  if (q.error) return <Card className="mb-6 p-3 text-xs text-muted-foreground">Não consegui ler os embarques da planilha Compras China agora. <button type="button" className="font-semibold underline" onClick={() => void q.refetch()}>Tentar de novo</button></Card>;
  const list = (q.data?.list || []).filter((s) => s.stage !== "pedido"); if (!list.length) return null;
  const sum = list.reduce((a, s) => a + (s.usd || 0), 0);
  return (
    <Card className="mb-6 space-y-2 p-3 text-xs sm:p-4"><div className="flex flex-wrap items-baseline justify-between gap-x-3"><h3 className="flex items-center gap-2 text-sm font-bold"><Ship className="h-4 w-4 text-primary" />Contêineres a caminho</h3><span className="text-muted-foreground">{list.length} {list.length === 1 ? "pedido" : "pedidos"}, {usdText(sum)}</span></div>
      <div className="grid gap-2 md:grid-cols-2 xl:grid-cols-3">{(all ? list : list.slice(0, 3)).map((s) => (
        <div key={`${s.ref}${s.invoice}`} className="flex flex-col gap-1 rounded-lg border p-3"><p className="text-sm font-bold">{s.ref} <span className={s.days !== null && s.days < 0 ? "text-rose-600" : "text-primary"}>{s.stage === "embarcar" ? "ainda vai embarcar" : s.days === null ? "sem previsão" : dueText(s.days)}</span></p>
          <p className="text-muted-foreground">{[s.empresa && `Empresa ${s.empresa}`, usdText(s.usd), s.containers && `${s.containers} ${s.containers === "1" ? "contêiner" : "contêineres"}`].filter(Boolean).join(" · ")}</p><ShipmentDates s={s} />{s.invoice && <p className="break-words text-muted-foreground">Invoice {s.invoice}</p>}
          <Button asChild size="sm" variant="outline" className="mt-auto h-8 self-start"><Link to={shipmentPath(s.ref)}>Ver produtos e valores</Link></Button></div>))}</div>
      {list.length > 3 && <Button size="sm" variant="ghost" className="h-8 w-full" onClick={() => setAll(!all)}>{all ? "Mostrar menos" : `Ver os outros ${list.length - 3}`}</Button>}
    </Card>);
}
