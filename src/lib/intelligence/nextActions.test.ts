import { describe, expect, it } from "vitest";
import { buyPlan } from "./buyPlan";
import { buyersFor, losingProducts, searchedNotSold, type SoldRow } from "./productMoves";
import { marginBy, type CostOrder } from "./marginBy";
import { simBase, simPrice } from "./simulator";
import { dataGaps } from "./dataQuality";
import { decisions } from "./decisions";
import { monthlyReport } from "./monthlyReport";

const now = new Date("2026-12-22T12:00:00Z"), ago = (d: number) => new Date(now.getTime() - d * 86_400_000).toISOString().slice(0, 10);
const item = (sku: string, descricao: string, d: number, o: Partial<SoldRow> = {}): SoldRow => ({ sku, descricao, data_pedido: ago(d), quantidade: 1, valor_faturavel: 100, cliente: "Ana Lima", customer_email: "ana@x.com", customer_phone: null, ...o });
describe("plano de compra", () => {
  const daily = Array(300).fill(1);
  it("quantidade e prazo", () => { expect(buyPlan({ stock: 150, daily, coming: [] }, 100, 90)).toMatchObject({ runsOutIn: 150, orderIn: 50, gapDays: 0, qty: 40 }); });
  it("já atrasado mostra os dias sem produto", () => { expect(buyPlan({ stock: 60, daily, coming: [] }, 100, 90)).toMatchObject({ orderIn: 0, gapDays: 40, lostUnits: 40, qty: 90 }); });
  it("mercadoria a caminho reduz o pedido", () => { expect(buyPlan({ stock: 60, daily, coming: [{ day: 50, qty: 100 }] }, 100, 90)!.qty).toBe(30); expect(buyPlan({ stock: 60, daily, coming: [{ day: 50, qty: 500 }] }, 100, 90)).toBeNull(); });
});
describe("produtos", () => {
  it("queda só conta além do movimento da loja", () => {
    const rows: SoldRow[] = [item("Z", "Velho", 700)];
    for (let i = 0; i < 40; i++) { rows.push(item("A", "Mesa", 370 + i), item("B", "Cadeira", 370 + i), item("B", "Cadeira", 1 + i)); if (i < 5) rows.push(item("A", "Mesa", 1 + i, { valor_faturavel: 130 })); }
    const r = losingProducts(rows, new Map([["A", 10]]), now); expect(r.list.map((l) => l.sku)).toEqual(["A"]); expect(r.list[0].hint).toBe("Preço subiu 30%"); expect(losingProducts(rows.filter((x) => x.data_pedido > ago(300)), new Map(), now).market).toBeNull();
  });
  it("comprador de parecido, sem quem já tem o produto", () => {
    const f = buyersFor([item("1", "Cadeira Gamer Azul", 30), item("2", "Cadeira de Praia", 20, { cliente: "Rui Sá", customer_email: "rui@x.com", valor_faturavel: 900 }), item("9", "Cadeira Gamer Preta", 10, { cliente: "Bia Reis", customer_email: "bia@x.com" }), item("3", "Mesa", 5, { cliente: "Leo Paz", customer_email: "leo@x.com" })]);
    expect(f("9", "Cadeira Gamer Preta").map((p) => p.email)).toEqual(["ana@x.com", "rui@x.com"]);
  });
  it("busca do período é a diferença do contador", () => {
    const t = (term: string, uses_count: number, report_date: string, results_count = 5) => ({ term, uses_count, report_date, results_count });
    const r = searchedNotSold([t("cadeira gamer", 100, ago(29)), t("cadeira gamer", 150, ago(1)), t("mesa", 500, ago(29)), t("mesa", 505, ago(1)), t("sofa", 1, ago(29), 0), t("sofa", 90, ago(1), 0)], [item("3", "Mesa", 5)], ago(30));
    expect(r.list).toEqual([{ term: "cadeira gamer", searches: 50, found: 5, sold: 0, per100: 0 }]);
  });
});
describe("margem por vendedor e cliente", () => {
  it("aplica o desconto e deixa sem custo fora", () => {
    const o: CostOrder = { increment_id: "000012", customer_name: "Ana Lima", customer_email: "a@a.com", customer_phone: null, subtotal: 200, discount_amount: 20, magento_order_items: [{ sku: "A", qty_ordered: 1, row_total: 100, base_cost: 50 }, { sku: "B", qty_ordered: 1, row_total: 100, base_cost: 0 }] };
    const r = marginBy([o], new Map([["12", "Julia"]]), new Map()); expect(r.sellers[0]).toMatchObject({ name: "Julia", revenue: 180, withCost: 90, profit: 40, coverage: 50 });
    expect(marginBy([o], new Map(), new Map([["B", 30]])).clients[0].profit).toBe(100);
  });
});
describe("simulador", () => {
  it("ponto de equilíbrio do preço", () => {
    const b = { month: 1000, orders: 10, ticket: 100, margin: 20, stopped: 0, stoppedOnce: 0, stoppedYear: 0, oneTime: 0 }, r = simPrice(b, 5, 0);
    expect(r.revenue).toBeCloseTo(50); expect(r.profit).toBeCloseTo(50); expect(r.breakEven).toBeCloseTo(-20); expect(simPrice(b, 5, -20).profit).toBeCloseTo(0); expect(simPrice(b, -25, 0).breakEven).toBeNull();
  });
  it("parados e compra única", () => {
    const s = (key: string, d: number) => ({ key, name: key, phone: "", email: "", date: ago(d), value: 100, order: key + d }), b = simBase([s("a", 200), s("a", 300), s("b", 10), s("c", 800)], null, now)!;
    expect(b).toMatchObject({ stopped: 1, stoppedOnce: 100, stoppedYear: 200, oneTime: 1 });
  });
});
it("faltas nos dados por canal", () => {
  const r = (o: object) => ({ key: "", name: "", phone: "", email: "a@a", date: ago(5), value: 10, seller: "J", product: "P", state: "SP", channel: "Site", ...o });
  const g = dataGaps([r({}), r({ email: "", channel: "Loja", value: 90 }), r({ seller: "" }), r({ date: ago(400), seller: "" })], 180, now); expect(g.total).toBe(3); expect(g.gaps[0]).toMatchObject({ id: "contato", n: 1, channels: [{ name: "Loja", pct: 100 }] }); expect(g.gaps.find((x) => x.id === "vendedor")!.n).toBe(1);
});
it("decisões ordenadas pelo valor, no máximo 5", () => {
  const d = decisions({ losing: [{ sku: "A", name: "Mesa", lost: 500 } as any], discount: { anywayCost: 900, anywayOrders: 3 } as any, leads: [{ p: 0.5, value: 200 } as any], margin: [{ flag: null, lucro: 5 } as any] });
  expect(d.map((x) => [x.id, x.value])).toEqual([["cupom", 900], ["queda-produto", 500], ["leads", 100]]); expect(decisions({})).toEqual([]);
});
it("relatório do mês sem dados do cliente", () => {
  const t = { faturado: 1000, pedidos: 10, canais: [{ canal: "Site", faturado: 1000 }] };
  const b = monthlyReport({ month: "2026-11", now: t, before: { ...t, faturado: 500 }, lastYear: { faturado: 0, pedidos: 0, canais: [] }, rows: [{ key: "k", name: "Ana Secreta", phone: "", email: "", date: "2026-11-05", value: 1000, seller: "Julia" }], actions: [], missing: ["margem"] });
  expect(b[0].rows![0]).toEqual(["Faturado", "R$ 1.000", "R$ 500 (+100%)", "sem vendas"]); expect(JSON.stringify(b)).not.toContain("Secreta"); expect(b.at(-1)!.text![0]).toContain("margem"); expect(b.find((x) => x.title === "Clientes")!.text![0]).toContain("1 compraram pela primeira vez");
});
