import { saleValue, isReturnSale } from "@/lib/salesRules";

/** Faixas de comissão (mesma regra do Relatório de Pagamento). */
const DEFAULT_THR = { start: 60, media: 80, top: 100, bonus: 101 } as const;
type Key = "start" | "media" | "top" | "bonus";

export interface CommissionRateLike {
  vendedor: string; canal?: string | null; percentual?: number | null;
  pct_start?: number | null; pct_media?: number | null; pct_top?: number | null; pct_bonus?: number | null;
  tier_mode?: string | null; thr_mode?: string | null;
  thr_start?: number | null; thr_media?: number | null; thr_top?: number | null; thr_bonus?: number | null;
}

const norm = (v: unknown) => String(v ?? "").trim().toLowerCase();

/** Comissão cadastrada para vendedor+canal (com reserva na linha sem canal). */
export function findCommission(rates: CommissionRateLike[], vendedor: string, canal: string): CommissionRateLike | null {
  return rates.find((c) => c.vendedor === vendedor && norm(c.canal) === norm(canal))
    || rates.find((c) => c.vendedor === vendedor && norm(c.canal) === "") || null;
}

export interface Tier { label: string; atingiu: boolean; valor: number; pctMeta: number; bateMeta: boolean }

/** Faixa atingida (pelo realizado = faturado) e comissão. `devolvido` abate só a BASE do valor da comissão, não a meta. */
export function tierFor(comm: CommissionRateLike | null, realizado: number, meta: number, devolvido = 0): Tier {
  const pctMeta = meta > 0 ? (realizado / meta) * 100 : 0;
  const base: Tier = { label: "Sem comissão", atingiu: false, valor: 0, pctMeta, bateMeta: meta > 0 && pctMeta >= 100 };
  if (!comm) return base;
  const thr = (k: Key) => { const raw = (comm as any)[`thr_${k}`]; const n = raw == null ? NaN : Number(raw); return Number.isFinite(n) && n > 0 ? n : DEFAULT_THR[k]; };
  const hit = (k: Key) => (comm.thr_mode === "valor" ? realizado >= thr(k) : pctMeta >= thr(k));
  const pick = (k: Key, label: string, rate: number | null | undefined): Tier | null => {
    if (!hit(k)) return null;
    const r = Number(rate) || 0;
    return { ...base, label, atingiu: r > 0, valor: comm.tier_mode === "valor" ? r : Math.max(0, realizado - devolvido) * (r / 100) };
  };
  return pick("bonus", "Bônus", comm.pct_bonus) || pick("top", "Top", comm.pct_top) || pick("media", "Média", comm.pct_media) || pick("start", "Start", comm.pct_start) || base;
}

/** Soma das devoluções, uma vez por pedido. */
export function returnsTotal(rows: any[]): number {
  const seen = new Set<string>();
  let total = 0;
  rows.forEach((r) => {
    if (!isReturnSale(r)) return;
    const k = `${r.status}|${String(r.numero_pedido ?? "").trim() || Math.random()}`;
    if (seen.has(k)) return;
    seen.add(k);
    total += saleValue(r);
  });
  return total;
}
