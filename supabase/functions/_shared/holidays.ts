// Feriados nacionais. Datas municipais, estaduais e pontos facultativos (Carnaval, Corpus Christi, vésperas) não entram.
const FIXED = new Set(["01-01", "04-21", "05-01", "09-07", "10-12", "11-02", "11-15", "11-20", "12-25"]);
/** Domingo de Páscoa (algoritmo gregoriano), em milissegundos UTC. */
export function easter(y: number): number {
  const a = y % 19, b = Math.floor(y / 100), c = y % 100, h = (19 * a + b - Math.floor(b / 4) - Math.floor((b - Math.floor((b + 8) / 25) + 1) / 3) + 15) % 30;
  const l = (32 + 2 * (b % 4) + 2 * Math.floor(c / 4) - h - (c % 4)) % 7, m = Math.floor((a + 11 * h + 22 * l) / 451), n = h + l - 7 * m + 114;
  return Date.UTC(y, Math.floor(n / 31) - 1, (n % 31) + 1);
}
/** `day` no formato AAAA-MM-DD, calendário de Brasília. */
export const isHoliday = (day: string): boolean => FIXED.has(day.slice(5)) || Date.parse(`${day}T00:00:00Z`) === easter(Number(day.slice(0, 4))) - 2 * 86_400_000;
