import type { SkuForecast } from "./demand";

export interface Arriving { sku: string; name: string; stock: number | null; price: number | null; priceVista: number | null; coming: { eta: Date | null; qty: number }[] }
export interface PreItem { sku: string; name: string; eta: Date; coming: number; stock: number; outIn: number | null; gapDays: number; wait: number; reserved: number; free: number; value: number; price: number | null; priceVista: number | null }
const DAY = 86_400_000;
/** O que dá para vender antes de chegar. Guarda uma parte para atraso ou avaria e desconta a lista de espera e o que já foi reservado. */
export function preSale(products: Arriving[], forecast: Map<string, SkuForecast>, wait: Map<string, number>, reserved: Record<string, number>, keepPct: number, buffer: number, now = Date.now()): PreItem[] {
  return products.flatMap((p) => {
    // Só a primeira chegada: prometer o segundo navio seria arriscado.
    const c = p.coming.filter((x) => x.eta && x.qty > 0).map((x) => ({ eta: x.eta!.getTime() + buffer * DAY, qty: x.qty })).filter((x) => x.eta > now).sort((a, b) => a.eta - b.eta); if (!c.length) return [];
    const first = c[0].eta, coming = c.filter((x) => x.eta - first <= 7 * DAY).reduce((a, x) => a + x.qty, 0), stock = p.stock || 0, days = Math.ceil((first - now) / DAY), daily = forecast.get(p.sku)?.daily || [];
    let left = stock, outIn: number | null = stock <= 0 ? 0 : null; for (let d = 0; d < days && outIn === null && daily.length; d++) { left -= daily[d] ?? 0; if (left <= 0) outIn = d; }
    const w = wait.get(p.sku) || 0, r = reserved[p.sku] || 0, free = Math.max(0, Math.floor(coming * (1 - keepPct / 100)) - w - r), price = p.priceVista ?? p.price;
    return [{ sku: p.sku, name: p.name, eta: new Date(first), coming, stock, outIn, gapDays: outIn === null ? 0 : days - outIn, wait: w, reserved: r, free, value: free * (price || 0), price: p.price, priceVista: p.priceVista }];
  }).sort((a, b) => Number(b.gapDays > 0) - Number(a.gapDays > 0) || b.value - a.value);
}
