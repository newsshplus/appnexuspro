import { describe, expect, it } from "vitest";
import { learnAt, orderText, ordersAt, scoreOf, shoppersOf, shortages, travel, type SoldRow } from "./futureOrders";

const T = 20_600, iso = (d: number) => new Date(d * 864e5).toISOString().slice(0, 10);
const row = (i: number, d: number, sku = "LUVA", q = 2, email = `c${i}@x.com`): SoldRow => ({ sku, descricao: `Produto ${sku}`, customer_email: email, customer_phone: null, cliente: `Cliente ${i}`, valor_faturavel: q * 50, quantidade: q, data_pedido: iso(d) });
/** 60 clientes fiéis compram luva a cada 40 dias; 300 compraram uma mesa e quase nunca voltam. */
const store = (): SoldRow[] => { const l: SoldRow[] = []; for (let i = 0; i < 60; i++) for (let d = T - 700 + (i % 40); d <= T; d += 40) l.push(row(i, d)); for (let i = 100; i < 400; i++) l.push(row(i, T - 690 + (i * 7) % 680, "MESA", 1)); return l; };
const all = shoppersOf(store()), now = learnAt(all, T)!, orders = ordersAt(all, T, now);
const cat = (qty: Record<string, number>, price: Record<string, number> = {}) => ({ qty: new Map(Object.entries(qty)), price: new Map(Object.entries(price)) });

describe("pedidos do futuro", () => {
  it("junta o mesmo dia num pedido e tira marketplace", () => { const s = shoppersOf([row(1, 10), row(1, 10, "MESA", 1), row(2, 10, "LUVA", 1, "a@mercadolivre.com")]); expect(s).toHaveLength(1); expect([s[0].days.length, s[0].values[0], s[0].lines.length]).toEqual([1, 150, 2]); });
  it("aponta quem repõe, com produto, quantidade e data", () => { expect(orders.length).toBeGreaterThan(20); expect(orders.every((o) => o.items[0].sku === "LUVA" && o.items[0].qty === 2)).toBe(true); const o = orders[0]; expect(o.on! - (T - o.since)).toBe(40); });
  it("a viagem não usa nada do que veio depois", () => {
    const at = T - 90, cut = shoppersOf(store().filter((r) => r.data_pedido <= iso(at))); const seen = travel(all, at)!.list.map((c) => c.order), blind = ordersAt(cut, at, learnAt(cut, at)!);
    const slim = (l: typeof seen) => l.map((o) => [o.key, o.p, o.on, o.expected, o.items]).sort((a, b) => String(a[0]).localeCompare(String(b[0]))); expect(slim(seen)).toEqual(slim(blind));
  });
  it("mede o acerto contra os outros clientes", () => { const s = scoreOf([30, 60, 90].map((d) => travel(all, T - d)!))!; expect(s.rate).toBeGreaterThan(s.common * 3); expect(s.sure).toBe(true); expect(s.same).toBeGreaterThan(0.9); expect(s.expected / s.real).toBeGreaterThan(0.7); expect(s.expected / s.real).toBeLessThan(1.4); });
  it("separa quem comprou, quem demorou e quem sumiu", () => { const at = T - 90, base = store().filter((r) => !(r.customer_email === "c1@x.com" && r.data_pedido > iso(at)) && !(r.customer_email === "c2@x.com" && r.data_pedido > iso(at) && r.data_pedido <= iso(at + 45))), l = travel(shoppersOf(base), at)!.list, f = (k: string) => l.find((c) => c.order.key === k)?.fate; expect([f("c1@x.com"), f("c2@x.com")]).toEqual(["nunca", "depois"]); });
  it("sem histórico não inventa", () => { expect(learnAt(shoppersOf(store().filter((r) => r.data_pedido > iso(T - 150))), T)).toBeNull(); expect(scoreOf([])).toBeNull(); });
  it("produto em falta vira alerta de compra e sai da oferta", () => {
    expect(shortages(orders, cat({ LUVA: 0 }))[0]).toMatchObject({ sku: "LUVA", people: orders.length }); expect(shortages(orders, cat({ LUVA: 5 }))).toEqual([]);
    const o = { ...orders[0], items: [{ ...orders[0].items[0] }, { ...orders[0].items[0], sku: "FITA", name: "Fita", qty: 1 }] }, t = orderText(o, cat({ LUVA: 9, FITA: 0 }, { LUVA: 30, FITA: 9 }));
    expect(t).toContain("2x Produto LUVA"); expect(t).toMatch(/Total hoje no site: R\$\s60,00/); expect(t).toContain("Fita: sem estoque"); expect(t).not.toMatch(/gr[aá]tis/i);
    expect(orderText(o, cat({ LUVA: 9 }))).not.toContain("Total"); expect(orderText(o, cat({ LUVA: 0, FITA: 0 }))).toContain("está sem estoque");
  });
  it("40 mil linhas em tempo aceitável", () => { const big = Array.from({ length: 40_000 }, (_, i) => row(i % 12_000, T - ((i * 37) % 725), `S${i % 900}`, 1)), t0 = performance.now(), s = shoppersOf(big); travel(s, T - 30); expect(performance.now() - t0).toBeLessThan(6000); });
});
