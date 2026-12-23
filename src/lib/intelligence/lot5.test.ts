import { describe, expect, it } from "vitest";
import { getItemMeasure } from "@/pages/ComprasChinaPage";
import { breakEven, catalogHtml, catalogItems, claimText, decimal, fillBox, lotDefects, priceLines, refillAgreed, refillDue, refillKey, refillNote, refills, regionStudy, type BoxNeed, type LotSale, type RefillSale } from "./lot5";

const now = new Date("2026-12-22T12:00:00Z"), ago = (n: number) => new Date(now.getTime() - n * 864e5).toISOString().slice(0, 10);
describe("reposição", () => {
  const s = (d: number, x: Partial<RefillSale> = {}): RefillSale => ({ sku: "A1", descricao: "Óleo 20W", data_pedido: ago(d), quantidade: 4, valor_faturavel: 200, cliente: "Alfa Ltda", customer_email: "a@x.com", customer_phone: null, ...x });
  it("acha ritmo, próxima data e atraso; ignora irregular, sumido e marketplace", () => {
    const r = refills([s(100), s(70), s(40), s(40, { quantidade: 2, valor_faturavel: 100 })], undefined, now); expect(r).toHaveLength(1); expect(r[0]).toMatchObject({ times: 3, every: 30, last: ago(40), next: ago(10), late: 10, qty: 5 });
    expect(refills([s(300), s(200), s(190)], undefined, now)).toEqual([]); expect(refills([s(300), s(270), s(240)], undefined, now)).toEqual([]); expect(refills([100, 70, 40].map((d) => s(d, { customer_email: "z@mercadolivre.com" })), undefined, now)).toEqual([]);
  });
  it("o combinado com o cliente vale mais que a média, e a tarefa aberta trava repetir", () => {
    const r = refills([s(100), s(70), s(40)], undefined, now)[0], t = (every: number, status: string, created_at: string) => ({ description: refillNote(r, every), status, due_at: "2027-01-10T12:00:00Z", created_at }), a = refillAgreed([t(60, "pending", "2026-12-02"), t(45, "done", "2026-10-01"), { description: "outra coisa", status: "pending", due_at: null, created_at: "2026-12-03" }]), k = refillKey("Alfa Ltda", "A1");
    expect(a.every.get(k)).toBe(60); expect(a.open.get(k)).toBe("2027-01-10"); expect(refills([s(100), s(70), s(40)], a.every, now)[0]).toMatchObject({ every: 60, late: 0 });
    expect(refillDue(ago(40), 60, now)).toBe(ago(-17)); expect(refillDue(ago(40), 30, now)).toBe("2026-12-23");
  });
});
describe("catálogo", () => {
  const f = (product_id: string, title: string, x = {}) => ({ product_id, title, price: 100, sale_price: 90, image_link: null, link: "https://l.com/a", ...x });
  it("só com estoque, preço e motivo; preço em 10x no cheio e 10% no Pix", () => {
    const i = catalogItems([f("1", "Motor de popa"), f("2", "Bomba d'água"), f("3", "Motor elétrico"), f("4", "Cadeira"), f("5", "Motor X", { price: null }), f("6", "Motor Y")], new Map([["1", 2], ["2", 1], ["3", 1], ["4", 9], ["5", 5]]), [{ sku: "1", name: "Motor de popa" }], [{ family: "bomba" }]);
    expect(i.map((x) => x.sku)).toEqual(["1", "2", "3"]); expect(priceLines(1000).ten).toContain("100,00"); expect(priceLines(1000).pix).toContain("900,00");
    const h = catalogHtml("<b>Ana</b>", "", [{ ...i[0], name: 'X"<script>' }]); expect(h).not.toContain("<script>"); expect(h).not.toContain("<b>Ana"); expect(h).not.toMatch(/frete gr[aá]tis/i);
  });
});
describe("contêiner", () => {
  const n = (sku: string, x: Partial<BoxNeed>): BoxNeed => ({ sku, name: sku, supplier: "F", qty: 10, extra: 0, orderIn: 0, unitUsd: 10, cbm: 1, kg: 10, price: 100, ...x });
  it("lê medida com 3 casas sem multiplicar por mil", () => { expect(decimal("0,025")).toBe(0.025); expect(decimal("0.0125 m³".replace("m³", ""))).toBe(0.0125); expect(decimal("1.250,5 kg")).toBe(1250.5); expect(decimal("")).toBeNull(); expect(decimal("abc")).toBeNull();
    expect(getItemMeasure({ "CBM UNITARIO": "0,125", "CBM TOTAL": "12" }, /cbm/, 20)).toBe(0.125); expect(getItemMeasure({ CBM: "12" }, /cbm/, 20)).toBeNull(); });
  it("urgente entra primeiro, sobra vai para o que rende mais por m³ e nada passa do limite", () => {
    const r = fillBox([n("tarde", { orderIn: 30, extra: 50, price: 500 }), n("ja", { orderIn: 0, extra: 50 }), n("semCbm", { cbm: null })], { cbm: 25, kg: 9999 }, 0);
    expect(r.lines.map((l) => [l.sku, l.qty, l.extra])).toEqual([["ja", 10, 0], ["tarde", 15, 5]]); expect(r).toMatchObject({ cbm: 25, usd: 250, stop: "espaço" }); expect(r.noSize).toHaveLength(1);
    expect(fillBox([n("a", {})], { cbm: 99, kg: 45 }, 0)).toMatchObject({ kg: 40, stop: "peso" }); const m = fillBox([n("a", {})], { cbm: 99, kg: 999 }, 35); expect(m.usd).toBe(30); expect(m.stop).toBe("dinheiro"); expect(m.out).toHaveLength(1);
  });
});
it("lote: devolução vai para o lote que estava vendendo e só acusa diferença grande", () => {
  const lot = (order: string, arrived: string) => ({ sku: "A", name: "Motor", supplier: "F", order, arrived, qty: 100 }), many = (d: string, s: number, b: number): LotSale[] => [...Array(s - b).fill({ sku: "A", date: d, qty: 1, back: false }), ...Array(b).fill({ sku: "A", date: d, qty: 1, back: true })];
  const r = lotDefects([lot("1", "2026-01-01"), lot("2", "2026-06-01")], [...many("2025-12-01", 5, 5), ...many("2026-03-01", 100, 2), ...many("2026-07-01", 100, 12)], new Map([["A", 10]]));
  expect(r.map((x) => [x.order, x.sold, x.returned, x.flag])).toEqual([["2", 100, 12, true], ["1", 100, 2, false]]); expect(r[0].value).toBe(120); expect(claimText(r[0])).toContain("12 (12.0%)");
});
it("região: frete da mesma nota conta uma vez e a conta de equilíbrio fecha", () => {
  const row = (order: string, state: string, value: number, d: number, freight: number) => ({ key: state, name: "", phone: "", email: "", order, state, value, date: ago(d), freight, company: "HF" }), cust = (state: string, k: number) => ({ key: state + k, name: "", phone: "", email: "", seller: "", orders: 2, total: 1000, lastDate: "", daysSince: 10, lastProduct: "", state, city: "Joinville" });
  const r = regionStudy([row("10", "SC", 500, 10, 50), row("10-B", "SC", 500, 10, 50), row("11", "São Paulo", 1000, 20, 300)] as any, [...Array.from({ length: 25 }, (_, i) => cust("SC", i)), ...Array.from({ length: 25 }, (_, i) => cust("SP", i))], now);
  expect(r.list.find((x) => x.uf === "SC")!.freightPct).toBe(5); expect(r.list.find((x) => x.uf === "SP")).toMatchObject({ freightPct: 30, idea: "Estudar depósito" }); expect(r.list[0].growth).toBeNull();
  expect(breakEven({ ...r.list[0], yearly: 120000 }, 5000, 25)).toEqual({ need: 20000, growth: 200 }); expect(breakEven(r.list[0], 0, 25)).toBeNull();
});
