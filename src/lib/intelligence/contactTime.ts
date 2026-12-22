/** Melhor horário para falar com o cliente, sempre no horário de Brasília. Só leitura. */
export interface SlotRow { dia: number; hora: number; recebidas: number; iniciadas: number; respondidas: number }
export const DAYS = ["Dom", "Seg", "Ter", "Qua", "Qui", "Sex", "Sáb"];
const hh = (h: number) => `${h}h`;

const FMT = new Intl.DateTimeFormat("en-US", { timeZone: "America/Sao_Paulo", hour: "numeric", hourCycle: "h23" });
export const brHour = (iso: string) => Number(FMT.format(new Date(iso))) % 24;

/** Janela de 3 horas em que este cliente mais escreve. Precisa de 5 dias/horas distintos para não concluir com pouco. */
export function customerWindow(timestamps: string[]): { from: number; to: number; share: number; samples: number } | null {
  // Uma rajada de mensagens na mesma hora conta uma vez só.
  const uniq = new Set(timestamps.filter((t) => Number.isFinite(Date.parse(t))).map((t) => new Date(t).toISOString().slice(0, 13)));
  if (uniq.size < 5) return null;
  const count = new Array(24).fill(0);
  uniq.forEach((k) => { count[brHour(`${k}:00:00Z`)]++; });
  let best = 0, at = 0;
  for (let h = 0; h <= 21; h++) { const s = count[h] + count[h + 1] + count[h + 2]; if (s > best) { best = s; at = h; } }
  const share = best / uniq.size;
  return share >= 0.4 ? { from: at, to: at + 3, share, samples: uniq.size } : null;
}

const rate = (r: { iniciadas: number; respondidas: number }) => (r.iniciadas ? r.respondidas / r.iniciadas : 0);

/** Agrupa por hora e aponta as melhores e piores para chamar, só com amostra mínima. */
export function summarizeSlots(rows: SlotRow[], minStarts = 20) {
  const n = rows.map((r) => ({ dia: Number(r.dia), hora: Number(r.hora), recebidas: Number(r.recebidas), iniciadas: Number(r.iniciadas), respondidas: Number(r.respondidas) }));
  const group = (key: "hora" | "dia", size: number) => Array.from({ length: size }, (_, i) => n.filter((r) => r[key] === i)
    .reduce((a, r) => ({ ...a, recebidas: a.recebidas + r.recebidas, iniciadas: a.iniciadas + r.iniciadas, respondidas: a.respondidas + r.respondidas }), { slot: i, recebidas: 0, iniciadas: 0, respondidas: 0 }));
  const hours = group("hora", 24), days = group("dia", 7);
  const ok = hours.filter((h) => h.iniciadas >= minStarts).sort((a, b) => rate(b) - rate(a));
  const okDays = days.filter((d) => d.iniciadas >= minStarts).sort((a, b) => rate(b) - rate(a));
  const total = n.reduce((a, r) => ({ recebidas: a.recebidas + r.recebidas, iniciadas: a.iniciadas + r.iniciadas, respondidas: a.respondidas + r.respondidas }), { recebidas: 0, iniciadas: 0, respondidas: 0 });
  return {
    hours, days, total, rate,
    bestHours: ok.slice(0, 3), worstHours: ok.length >= 6 ? ok.slice(-2).reverse() : [],
    bestDay: okDays[0] ?? null, peakHour: total.recebidas ? [...hours].sort((a, b) => b.recebidas - a.recebidas)[0] : null,
  };
}
export const slotLabel = (from: number, to = from + 1) => `${hh(from)} às ${hh(to)}`;
