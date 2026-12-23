import { useEffect, useMemo, useState } from "react";
import { Clock, MessageCircle, Send, ThumbsUp } from "lucide-react";
import { Card } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { toast } from "sonner";
import { fetchMelhorHorario, isMissingSql } from "@/lib/faturamentoApi";
import { DAYS, slotLabel, summarizeSlots, type SlotRow } from "@/lib/intelligence/contactTime";
import StaffingCard from "@/components/StaffingCard";
import { useAuth } from "@/hooks/useAuth";
import { Empty, Kpi, Loading, NeedsSql, pct } from "./shared";

/** Quando os clientes escrevem e em que hora respondem mais a quem os chama no WhatsApp. */
export default function ContactTimeTab() {
  const { isAdmin } = useAuth();
  const [days, setDays] = useState(90);
  const [rows, setRows] = useState<SlotRow[]>([]);
  const [state, setState] = useState<"loading" | "ok" | "sql">("loading");
  useEffect(() => {
    let alive = true;
    setState("loading");
    fetchMelhorHorario(days).then((r) => { if (alive) { setRows(r); setState("ok"); } })
      .catch((e) => { if (!alive) return; setRows([]); setState(isMissingSql(e) ? "sql" : "ok"); if (!isMissingSql(e)) toast.error("Erro ao calcular os horários: " + (e?.message || e)); });
    return () => { alive = false; };
  }, [days]);

  const s = useMemo(() => summarizeSlots(rows), [rows]);
  const cell = useMemo(() => new Map(rows.map((r) => [`${r.dia}-${r.hora}`, Number(r.recebidas)])), [rows]);
  const max = Math.max(1, ...cell.values());
  const hours = Array.from({ length: 24 }, (_, h) => h).filter((h) => (h >= 7 && h <= 21) || s.hours[h].recebidas > 0);

  return (
    <div className="p-3 sm:p-6 space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-lg font-black flex items-center gap-2"><Clock className="h-5 w-5 text-primary" /> Melhor horário para contato</h2>
          <p className="text-xs text-muted-foreground">Horário de Brasília, nas caixas de WhatsApp que você pode ver. Na conversa, cada cliente mostra o horário dele.</p>
        </div>
        <div className="flex gap-2">{[30, 90, 180].map((d) => <Button key={d} size="sm" variant={days === d ? "default" : "outline"} onClick={() => setDays(d)}>{d} dias</Button>)}</div>
      </div>
      {state === "loading" ? <Loading /> : state === "sql" ? <NeedsSql /> : !s.total.recebidas ? <Empty>Sem mensagens recebidas no período.</Empty> : (
        <>
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
            <Kpi icon={ThumbsUp} label="Melhor hora para chamar" value={s.bestHours[0] ? slotLabel(s.bestHours[0].slot) : "—"} sub={s.bestHours[0] ? `${pct(s.rate(s.bestHours[0]) * 100)} respondem em até 4h` : "ainda sem 20 contatos numa mesma hora"} tone="text-emerald-600" />
            <Kpi icon={ThumbsUp} label="Melhor dia" value={s.bestDay ? DAYS[s.bestDay.slot] : "—"} sub={s.bestDay ? `${pct(s.rate(s.bestDay) * 100)} respondem` : "amostra pequena"} />
            <Kpi icon={MessageCircle} label="Hora em que mais escrevem" value={s.peakHour ? slotLabel(s.peakHour.slot) : "—"} sub={`${s.total.recebidas.toLocaleString("pt-BR")} mensagens recebidas`} />
            <Kpi icon={Send} label="Contatos iniciados pela equipe" value={s.total.iniciadas.toLocaleString("pt-BR")} sub={`${pct(s.rate(s.total) * 100)} tiveram resposta em até 4h`} />
          </div>
          {s.worstHours.length > 0 && <p className="text-xs text-muted-foreground">Evite chamar das {s.worstHours.map((h) => `${slotLabel(h.slot)} (${pct(s.rate(h) * 100)})`).join(" e das ")}. Outras boas horas: {s.bestHours.slice(1).map((h) => `${slotLabel(h.slot)} (${pct(s.rate(h) * 100)})`).join(", ")}.</p>}
          <Card className="overflow-x-auto p-3">
            <p className="mb-2 text-xs font-bold">Quando os clientes escrevem</p>
            <table className="text-[10px]">
              <thead><tr><th />{hours.map((h) => <th key={h} className="w-9 px-0.5 font-normal text-muted-foreground">{h}h</th>)}</tr></thead>
              <tbody>{[1, 2, 3, 4, 5, 6, 0].map((d) => (
                <tr key={d}><td className="pr-2 font-bold">{DAYS[d]}</td>{hours.map((h) => {
                  const v = cell.get(`${d}-${h}`) ?? 0;
                  return <td key={h} className="p-0.5"><div className="flex h-7 min-w-[32px] items-center justify-center rounded" title={`${DAYS[d]}, ${slotLabel(h)}: ${v} mensagens`} style={{ background: v ? `hsl(var(--primary) / ${0.08 + 0.42 * (v / max)})` : "hsl(var(--muted) / 0.4)" }}>{v || ""}</div></td>;
                })}</tr>))}</tbody>
            </table>
          </Card>
          <Card className="overflow-x-auto">
            <table className="w-full text-xs">
              <thead className="text-left text-muted-foreground border-b"><tr><th className="p-2">Hora</th><th className="p-2 text-right">Contatos iniciados</th><th className="p-2 text-right">Respondidos em até 4h</th><th className="p-2 text-right">Taxa</th></tr></thead>
              <tbody>{s.hours.filter((h) => h.iniciadas > 0).map((h) => <tr key={h.slot} className="border-b last:border-0"><td className="p-2">{slotLabel(h.slot)}</td><td className="p-2 text-right">{h.iniciadas}</td><td className="p-2 text-right">{h.respondidas}</td><td className="p-2 text-right font-bold">{pct(s.rate(h) * 100)}{h.iniciadas < 20 && <span className="font-normal text-muted-foreground"> (pouca amostra)</span>}</td></tr>)}</tbody>
            </table>
          </Card>
          <p className="text-[11px] text-muted-foreground">Contato iniciado = mensagem escrita por uma pessoa da equipe depois de 6 horas sem conversa. Mensagens do robô não entram.</p>
        </>
      )}
      {isAdmin && <StaffingCard />}
    </div>
  );
}
