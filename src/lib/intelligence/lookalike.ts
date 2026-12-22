import { phoneKey } from "./messages";

/** Clientes de uma compra só que se parecem com os que voltam a comprar. Compara o perfil da PRIMEIRA compra dos dois grupos. */
export interface LookSale { numero_pedido: string; data_pedido: string; cliente: string | null; nome_cliente: string | null; customer_phone: string | null; estado: string | null; tipo_cliente: string | null; canal: string | null; valor_faturavel: number | null; vendedora: string | null }
export interface LookTrait { key: string; label: string; value: string; n: number; rate: number }
export interface LookCandidate { key: string; name: string; phone: string; seller: string; lastDay: string; total: number; score: number; reasons: string[] }
export interface LookResult { base: number; learned: number; loyal: number; traits: LookTrait[]; candidates: LookCandidate[] }

export const MARKET = /mercado|shopee|amazon|magalu|magazine|marketplace|b2w|americanas|casas bahia|via varejo|leroy|madeira|carrefour|tiktok/i;
const LABEL: Record<string, string> = { estado: "Estado", tipo: "Tipo de cliente", canal: "Canal", valor: "Valor da 1ª compra" };
const band = (v: number) => (v < 300 ? "até R$ 300" : v < 1000 ? "R$ 300 a R$ 1 mil" : v < 3000 ? "R$ 1 mil a R$ 3 mil" : v < 10000 ? "R$ 3 mil a R$ 10 mil" : "acima de R$ 10 mil");
const tidy = (s: string | null) => String(s || "").trim();
const days = (a: string, b: string) => (Date.parse(b.slice(0, 10)) - Date.parse(a.slice(0, 10))) / 86400000;

export function lookalikes(rows: LookSale[], now = new Date(), minGroup = 15): LookResult | null {
  const today = now.toISOString().slice(0, 10);
  const people = new Map<string, { name: string; phone: string; orders: Map<string, { day: string; value: number; row: LookSale }> }>();
  for (const r of rows) {
    if (MARKET.test(tidy(r.canal))) continue; // cliente de marketplace não pode ser abordado por fora
    const name = tidy(r.nome_cliente) || tidy(r.cliente), pk = phoneKey(r.customer_phone);
    const key = pk.length === 8 ? pk : name.toLowerCase();
    if (!key || !r.data_pedido) continue;
    const p = people.get(key) || { name, phone: "", orders: new Map() };
    if (pk.length === 8) p.phone = tidy(r.customer_phone);
    const o = p.orders.get(r.numero_pedido) || { day: r.data_pedido.slice(0, 10), value: 0, row: r };
    o.value += Number(r.valor_faturavel) || 0;
    p.orders.set(r.numero_pedido, o); people.set(key, p);
  }
  const all = [...people].map(([key, p]) => {
    const os = [...p.orders.values()].filter((o) => o.value > 0).sort((a, b) => a.day.localeCompare(b.day));
    if (!os.length) return null;
    const f = os[0];
    const traits: Record<string, string> = { valor: band(f.value) };
    if (tidy(f.row.estado)) traits.estado = tidy(f.row.estado).toUpperCase();
    if (tidy(f.row.tipo_cliente)) traits.tipo = tidy(f.row.tipo_cliente);
    if (tidy(f.row.canal)) traits.canal = tidy(f.row.canal);
    return { key, name: p.name, phone: p.phone, os, traits, loyal: new Set(os.map((o) => o.day)).size >= 2, age: days(f.day, today) };
  }).filter((x): x is NonNullable<typeof x> => !!x);
  // Quem comprou há menos de 90 dias ainda não teve tempo de voltar: não ensina nada sobre quem volta.
  const learn = all.filter((p) => p.age >= 90);
  const loyal = learn.filter((p) => p.loyal).length;
  if (loyal < 20 || learn.length - loyal < 20) return null;
  const base = loyal / learn.length;
  const groups = new Map<string, { key: string; value: string; n: number; loyal: number }>();
  for (const p of learn) for (const [key, value] of Object.entries(p.traits)) {
    const g = groups.get(`${key}|${value}`) || { key, value, n: 0, loyal: 0 };
    g.n++; if (p.loyal) g.loyal++; groups.set(`${key}|${value}`, g);
  }
  // Taxa puxada para a média quando o grupo é pequeno, para um estado com 15 clientes não parecer milagre.
  const traits = new Map([...groups].filter(([, g]) => g.n >= minGroup).map(([k, g]) => [k, { key: g.key, label: LABEL[g.key], value: g.value, n: g.n, rate: ((g.loyal + base * 20) / (g.n + 20)) * 100 }]));
  const candidates: LookCandidate[] = [];
  for (const p of all) {
    if (p.loyal || p.age < 30) continue;
    const ts = Object.entries(p.traits).map(([k, v]) => traits.get(`${k}|${v}`)).filter((t): t is LookTrait => !!t);
    if (!ts.length) continue;
    const score = ts.reduce((a, t) => a + Math.log(t.rate / 100 / base), 0);
    const good = ts.filter((t) => t.rate > base * 110).sort((a, b) => b.rate - a.rate);
    if (score <= 0.1 || !good.length) continue;
    const last = p.os[p.os.length - 1];
    candidates.push({ key: p.key, name: p.name, phone: p.phone, seller: tidy(last.row.vendedora), lastDay: last.day, total: p.os.reduce((a, o) => a + o.value, 0), score, reasons: good.map((t) => `${t.label}: ${t.value}`) });
  }
  candidates.sort((a, b) => b.score - a.score || b.total - a.total);
  return { base: base * 100, learned: learn.length, loyal, traits: [...traits.values()].sort((a, b) => b.rate - a.rate), candidates };
}
