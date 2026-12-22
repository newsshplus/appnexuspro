import { magentoPlatformOf } from "../../../supabase/functions/_shared/magento-platform";
import { cleanPhone } from "@/lib/customer-segments";
import { paymentLabel } from "./unpaidOrders";
import { phoneKey } from "./messages";

export interface CheckOrder { increment_id: string; customer_name: string | null; customer_email: string | null; customer_phone: string | null; ship_phone?: string | null; ship_state?: string | null; order_date: string; status: string | null; total_amount: number | null; payment_method: string | null; shipping_method?: string | null; source_platform: string | null }
export interface Suspect { order: string; name: string; phone: string; value: number; date: string; points: number; signs: string[] }

const DAY = 86_400_000, FAIL = /^(cancell?ed|pending_payment|payment_review)$/i, WAIT = /^(processing|pending|new|payment_review|approved|paid|pago|separa|processando)/i, SAFE = new Set(["Pix", "Boleto", "Transferência ou depósito"]);
const DDD: Record<string, string> = Object.fromEntries(Object.entries({ SP: "11 12 13 14 15 16 17 18 19", RJ: "21 22 24", ES: "27 28", MG: "31 32 33 34 35 37 38", PR: "41 42 43 44 45 46", SC: "47 48 49", RS: "51 53 54 55", DF: "61", GO: "61 62 64", TO: "63", MT: "65 66", MS: "67", AC: "68", RO: "69", BA: "71 73 74 75 77", SE: "79", PE: "81 87", AL: "82", PB: "83", RN: "84", CE: "85 88", PI: "86 89", PA: "91 93 94", AM: "92 97", RR: "95", AP: "96", MA: "98 99" }).flatMap(([uf, l]) => l.split(" ").map((d) => [`${d}${uf}`, uf])));
const mail = (s: unknown) => String(s || "").trim().toLowerCase();

/** Pedidos do site no cartão, ainda não enviados, com dois ou mais sinais de golpe. É um convite para conferir, não uma acusação. */
export function suspicious(orders: CheckOrder[], checked: Set<string>, now = new Date(), days = 15) {
  const site = orders.filter((o) => magentoPlatformOf(o) === "Site"), paid = site.filter((o) => !FAIL.test(o.status || "")), values = paid.map((o) => Number(o.total_amount) || 0).filter((v) => v > 0).sort((a, b) => a - b), high = values.length >= 50 ? values[Math.floor(values.length * 0.95)] : null;
  const phoneOf = (o: CheckOrder) => { const k = phoneKey(cleanPhone(o.customer_phone) || cleanPhone(o.ship_phone)); return k.length === 8 ? k : ""; };
  const byMail = new Map<string, CheckOrder[]>(), byPhone = new Map<string, CheckOrder[]>(), put = (m: Map<string, CheckOrder[]>, k: string, o: CheckOrder) => { if (k) m.set(k, [...(m.get(k) || []), o]); };
  for (const o of site) { put(byMail, mail(o.customer_email), o); put(byPhone, phoneOf(o), o); }
  const list: Suspect[] = []; let seen = 0;
  for (const o of paid) {
    const t = Date.parse(o.order_date); if (now.getTime() - t > days * DAY || !WAIT.test(o.status || "") || SAFE.has(paymentLabel(o.payment_method))) continue;
    seen++; if (checked.has(o.increment_id)) continue;
    const same = [...new Set([...(byMail.get(mail(o.customer_email)) || []), ...(byPhone.get(phoneOf(o)) || [])])].filter((x) => x !== o), signs: string[] = []; let points = 0;
    const add = (p: number, s: string) => { points += p; signs.push(s); };
    const before = same.filter((x) => Date.parse(x.order_date) < t), first = !before.some((x) => !FAIL.test(x.status || "")), value = Number(o.total_amount) || 0;
    if (first && high !== null && value >= high) add(2, "primeira compra e valor entre os 5% maiores da loja");
    const tries = before.filter((x) => FAIL.test(x.status || "") && t - Date.parse(x.order_date) <= 3 * DAY).length; if (tries >= 2) add(2, `${tries} tentativas sem pagar nos 3 dias anteriores`);
    const names = new Set((byPhone.get(phoneOf(o)) || []).filter((x) => Math.abs(Date.parse(x.order_date) - t) <= 60 * DAY).map((x) => mail(x.customer_email)).filter(Boolean)); if (names.size >= 3) add(2, `o mesmo telefone usou ${names.size} e-mails em 60 dias`);
    const digits = String(o.customer_phone || o.ship_phone || "").replace(/\D/g, "").replace(/^55(?=\d{10,11}$)/, ""), uf = String(o.ship_state || "").trim().toUpperCase();
    if (digits.length >= 10 && /^[A-Z]{2}$/.test(uf) && Object.values(DDD).includes(uf) && !DDD[`${digits.slice(0, 2)}${uf}`]) add(1, `telefone com DDD ${digits.slice(0, 2)} e entrega em ${uf}`);
    const name = String(o.customer_name || "").trim(); if (name && (name.split(/\s+/).length < 2 || !/[aeiouáéíóúâêôãõ]/i.test(name))) add(1, "nome incompleto");
    if (signs.length >= 2 && points >= 3) list.push({ order: o.increment_id, name: name || "Sem nome", phone: cleanPhone(o.customer_phone) || cleanPhone(o.ship_phone), value, date: o.order_date, points, signs });
  }
  return { list: list.sort((a, b) => b.points - a.points || b.value - a.value), seen, high };
}
