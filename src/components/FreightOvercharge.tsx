import { useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { supabase } from "@/integrations/supabase/client";
import { downloadCsv } from "@/lib/csv";
import { freightOver, type FreightRow, type OverCarrier } from "@/lib/intelligence/fieldTools";
import { brl2, fetchAll } from "@/pages/intelligence/shared";

const br = (d: string) => d.slice(0, 10).split("-").reverse().join("/");
/** Frete pago acima da cotação, por transportadora, com o texto pronto para contestar. */
export default function FreightOvercharge() {
  const [days, setDays] = useState(90), [open, setOpen] = useState("");
  const q = useQuery({ queryKey: ["freight-over"], staleTime: 10 * 60_000, retry: false, queryFn: () => fetchAll<FreightRow>((a, b) => (supabase as any).from("freight_records").select("id,numero_nf,transportadora,valor_cotacao,valor_pago_transportadora,valor_frete_cliente,numero_conhecimento,data_emissao,empresa").gte("data_emissao", new Date(Date.now() - 365 * 864e5).toISOString().slice(0, 10)).order("data_emissao", { ascending: false }).order("id").range(a, b)) });
  const r = useMemo(() => freightOver(q.data || [], new Date(Date.now() - days * 864e5).toISOString().slice(0, 10)), [q.data, days]);
  const textOf = (c: OverCarrier) => `Olá!\n\nConferindo os conhecimentos emitidos, encontramos cobrança acima do valor cotado em ${c.list.length === 1 ? "1 nota" : `${c.list.length} notas`}, no total de ${brl2(c.total)}:\n\n${c.list.map((x) => `- NF ${x.nf}${x.cte ? `, CT-e ${x.cte}` : ""}, ${br(x.date)}: cotado ${brl2(x.quoted)}, cobrado ${brl2(x.paid)}, diferença ${brl2(x.diff)}`).join("\n")}\n\nPodem verificar e informar o motivo ou o crédito da diferença?`;
  const copy = async (c: OverCarrier) => { try { await navigator.clipboard.writeText(textOf(c)); toast.success("Texto copiado."); } catch { toast.error("O navegador não deixou copiar."); } };
  if (q.isLoading) return null;
  if (q.error) return <Card className="mb-4 p-3 text-xs text-amber-600">Não consegui conferir os fretes agora.</Card>;
  return (
    <Card className="mb-4 space-y-3 p-3 text-xs sm:p-4"><div className="flex flex-wrap items-start justify-between gap-2"><div className="min-w-0 flex-1 basis-60"><h3 className="text-sm font-black">Frete cobrado acima da cotação</h3><p className="text-muted-foreground">{r.checked} notas conferidas. {r.missing > 0 && `${r.missing} ficaram de fora por faltar a cotação ou o valor pago.`} Diferença de até R$ 5 ou 3% não entra.</p></div>
      <div className="flex gap-1">{[30, 90, 365].map((d) => <Button key={d} size="sm" variant={days === d ? "default" : "outline"} onClick={() => setDays(d)}>{d} dias</Button>)}</div></div>
      {!r.checked ? <p className="rounded-lg bg-muted/40 p-2">Preencha a cotação e o valor pago nas notas abaixo para a conferência funcionar.</p> : !r.carriers.length ? <p className="text-emerald-600">Nenhuma cobrança acima do cotado neste período.</p> : <>
        <p>Para contestar: <b className="text-lg text-rose-600">{brl2(r.total)}</b></p>
        <div className="divide-y rounded-lg border">{r.carriers.map((c) => <div key={c.name} className="space-y-2 p-2"><div className="flex flex-wrap items-center justify-between gap-2"><button type="button" aria-expanded={open === c.name} className="min-h-9 min-w-0 text-left" onClick={() => setOpen(open === c.name ? "" : c.name)}><b className="break-words text-sm">{c.name}</b><span className="block text-muted-foreground">{c.list.length} de {c.checked} notas · {open === c.name ? "esconder" : "ver notas"}</span></button>
          <span className="flex items-center gap-2"><b>{brl2(c.total)}</b><Button size="sm" variant="outline" onClick={() => void copy(c)}>Copiar contestação</Button></span></div>
          {open === c.name && <div className="space-y-1">{c.list.map((x) => <p key={x.id} className="flex justify-between gap-2"><span>NF {x.nf}{x.cte && ` · CT-e ${x.cte}`} · {br(x.date)}<span className="block text-muted-foreground">cotado {brl2(x.quoted)}, pago {brl2(x.paid)}</span></span><b className="shrink-0">+{brl2(x.diff)}</b></p>)}</div>}</div>)}</div>
        <Button size="sm" variant="outline" onClick={() => downloadCsv("frete-acima-da-cotacao.csv", ["Transportadora", "NF", "CT-e", "Data", "Cotado", "Pago", "Diferença"], r.carriers.flatMap((c) => c.list.map((x) => [c.name, x.nf, x.cte, br(x.date), x.quoted, x.paid, Math.round(x.diff * 100) / 100])))}>CSV</Button></>}
    </Card>);
}
