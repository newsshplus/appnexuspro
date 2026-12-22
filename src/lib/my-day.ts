import { phoneTail } from "@/lib/customer360";

export interface MissedCall { id: string; remote_party: string | null; started_at: string }
export interface AnyCall { remote_party: string | null; started_at: string; status: string }
/** Junta as perdidas do mesmo número e tira as que já tiveram retorno (qualquer chamada posterior que não foi perdida). */
export function pendingMissed(missed: MissedCall[], all: AnyCall[]): (MissedCall & { times: number })[] {
  const by = new Map<string, MissedCall & { times: number }>();
  for (const m of [...missed].sort((a, b) => b.started_at.localeCompare(a.started_at))) {
    const k = phoneTail(m.remote_party) || m.id, had = by.get(k);
    if (had) had.times++; else by.set(k, { ...m, times: 1 });
  }
  return [...by.values()].filter((m) => { const k = phoneTail(m.remote_party); return !k || !all.some((c) => c.status !== "missed" && c.status !== "failed" && phoneTail(c.remote_party) === k && c.started_at > m.started_at); });
}
