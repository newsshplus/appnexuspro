import { useMemo } from "react";
import { useQuery } from "@tanstack/react-query";
import { Headset } from "lucide-react";
import { Card } from "@/components/ui/card";
import { supabase } from "@/integrations/supabase/client";
import { DAYS } from "@/lib/intelligence/contactTime";
import { BANDS, staffing, type Slot } from "@/lib/intelligence/lot7";
import { fmtMinutes, type Msg } from "@/lib/intelligence/responseTimes";
import { fetchAll, pct } from "@/pages/intelligence/shared";

const MAX = 30000, one = (v: number) => v.toLocaleString("pt-BR", { maximumFractionDigits: 1 });
/** Escala: em que dia e horário o cliente fica esperando uma pessoa responder. */
export default function StaffingCard() {
  const q = useQuery({ queryKey: ["staffing"], staleTime: 10 * 60_000, retry: false, queryFn: () => fetchAll<Msg>((a, b) => (supabase as any).from("whatsapp_messages").select("conversation_id, direction, created_at, sent_by").gte("created_at", new Date(Date.now() - 56 * 86400_000).toISOString()).order("created_at", { ascending: false }).order("id").range(a, b), MAX) });
  const s = useMemo(() => (q.data ? staffing(q.data) : null), [q.data]), cell = useMemo(() => new Map((s?.slots || []).map((x) => [`${x.day}-${x.band}`, x])), [s]), name = (x: Slot) => `${DAYS[x.day]}, ${BANDS[x.band][2]}`, since = q.data?.at(-1)?.created_at;
  return (
    <Card className="space-y-3 p-3 text-xs"><div><h3 className="flex items-center gap-2 text-sm font-black"><Headset className="h-4 w-4 text-primary" />Escala de atendimento</h3><p className="text-muted-foreground">Quando o cliente fica esperando uma pessoa por mais de 30 minutos. {q.data && since && `Conversas desde ${new Date(since).toLocaleDateString("pt-BR")}.`}</p></div>
      {q.isLoading ? <p>Calculando...</p> : q.error ? <p className="text-rose-600">Não consegui ler as conversas. <button type="button" className="underline" onClick={() => void q.refetch()}>Tentar de novo</button></p> : !s?.turns ? <p className="text-muted-foreground">Ainda não há conversas respondidas por pessoas.</p> : <>
        {s.worst.length ? <div className="space-y-1"><p className="font-semibold">Onde mais falta gente:</p>{s.worst.map((x) => <p key={name(x)}><b>{name(x)}:</b> {x.late} de {x.turns} esperaram mais de 30 min. Espera típica de {fmtMinutes(x.wait)}, com {one(x.people)} {x.people >= 2 ? "pessoas" : "pessoa"} respondendo em média.</p>)}</div> : <p>Nenhum horário concentra demora. No total, {pct((s.late / s.turns) * 100)} esperaram mais de 30 minutos.</p>}
        <div className="overflow-x-auto"><table className="w-full"><thead><tr className="text-muted-foreground"><th />{[1, 2, 3, 4, 5, 6, 0].map((d) => <th key={d} className="p-0.5 font-normal">{DAYS[d]}</th>)}</tr></thead><tbody>{BANDS.map(([, , label], b) => <tr key={label}><td className="pr-1 text-[11px] leading-tight">{label}</td>{[1, 2, 3, 4, 5, 6, 0].map((d) => { const x = cell.get(`${d}-${b}`), r = x ? x.late / x.turns : 0; return <td key={d} className="p-0.5"><div className="flex h-8 min-w-[30px] items-center justify-center rounded" title={x ? `${x.late} de ${x.turns} esperaram mais de 30 min` : "Sem conversas"} style={{ background: x ? `hsl(0 70% 45% / ${0.05 + 0.6 * r})` : "hsl(var(--muted) / 0.4)" }}>{x ? pct(r * 100) : ""}</div></td>; })}</tr>)}</tbody></table></div>
        <p className="text-muted-foreground">Cada quadro mostra a parte que esperou demais. {s.robot > 0 && `${s.robot.toLocaleString("pt-BR")} vezes o robô respondeu e ninguém precisou entrar, então não contam.`} Resposta dada direto no celular, fora do sistema, pode aparecer como demora.</p></>}
    </Card>);
}
