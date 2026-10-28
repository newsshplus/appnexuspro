export interface DailySale { date: string; value: number }

export interface ForecastInput {
  year: number;
  month: number;            // 1-12
  today: Date;
  goal: number;
  sales: DailySale[];       // vendas faturadas do mês (uma linha por pedido/dia)
}

export type PaceStatus = "batida" | "no_ritmo" | "atencao" | "risco" | "sem_meta";

export interface ForecastResult {
  realized: number;
  goal: number;
  attainmentPct: number;
  elapsedBizDays: number;
  totalBizDays: number;
  remainingBizDays: number;
  dailyRate: number;
  projected: number;
  projectedLow: number;
  projectedHigh: number;
  projectedPct: number;
  gap: number;
  requiredDaily: number;
  status: PaceStatus;
}

const iso = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
const isBiz = (d: Date) => d.getDay() !== 0 && d.getDay() !== 6;

/** Dias úteis (seg–sex) do mês, em ordem. */
export function businessDays(year: number, month: number): string[] {
  const out: string[] = [];
  const last = new Date(year, month, 0).getDate();
  for (let day = 1; day <= last; day++) {
    const d = new Date(year, month - 1, day);
    if (isBiz(d)) out.push(iso(d));
  }
  return out;
}

const mean = (xs: number[]) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : 0);
const stdev = (xs: number[]) => {
  if (xs.length < 2) return 0;
  const m = mean(xs);
  return Math.sqrt(mean(xs.map((x) => (x - m) ** 2)));
};

/**
 * Projeção de fechamento do mês. Ritmo diário = 60% média dos últimos 7 dias úteis + 40% média do mês
 * (o recente pesa mais sem ser refém de um dia atípico). Faixa = ritmo ± 1 desvio-padrão diário.
 */
export function forecastMonth({ year, month, today, goal, sales }: ForecastInput): ForecastResult {
  const biz = businessDays(year, month);
  const todayIso = iso(today);
  const inMonth = today.getFullYear() === year && today.getMonth() + 1 === month;
  const past = new Date(year, month - 1, 1) < new Date(today.getFullYear(), today.getMonth(), 1);
  const elapsed = past ? biz : biz.filter((d) => d <= todayIso);
  const remaining = past ? [] : biz.filter((d) => d > todayIso);

  const byDay = new Map<string, number>();
  for (const s of sales) byDay.set(s.date, (byDay.get(s.date) || 0) + s.value);
  const realized = [...byDay.values()].reduce((a, b) => a + b, 0);

  // Vendas em fim de semana entram no realizado, mas o ritmo é medido por dia útil.
  const dailyValues = elapsed.map((d) => byDay.get(d) || 0);
  const monthAvg = elapsed.length ? realized / elapsed.length : 0;
  const recent = dailyValues.slice(-7);
  const dailyRate = elapsed.length ? (recent.length >= 3 ? 0.6 * mean(recent) + 0.4 * monthAvg : monthAvg) : 0;
  const sd = stdev(dailyValues);

  const projected = realized + dailyRate * remaining.length;
  const projectedLow = realized + Math.max(0, dailyRate - sd) * remaining.length;
  const projectedHigh = realized + (dailyRate + sd) * remaining.length;
  const gap = Math.max(0, goal - realized);
  const requiredDaily = remaining.length ? gap / remaining.length : gap > 0 ? gap : 0;
  const projectedPct = goal > 0 ? (projected / goal) * 100 : 0;

  let status: PaceStatus = "sem_meta";
  if (goal > 0) {
    if (realized >= goal) status = "batida";
    else if (projectedPct >= 100) status = "no_ritmo";
    else if (projectedPct >= 85) status = "atencao";
    else status = "risco";
  }

  return {
    realized, goal,
    attainmentPct: goal > 0 ? (realized / goal) * 100 : 0,
    elapsedBizDays: elapsed.length, totalBizDays: biz.length, remainingBizDays: remaining.length,
    dailyRate, projected, projectedLow, projectedHigh, projectedPct, gap, requiredDaily, status,
  };
}

export const normalizeName = (s: string | null | undefined) =>
  String(s || "").trim().toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "");
