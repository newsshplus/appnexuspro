import { describe, expect, it } from "vitest";
import { dependence, leadSources, staffing, stockYield, tenderLink, tenderReminder, tenderResult, type CrmLead } from "./lot7";

describe("rendimento do estoque", () => {
  const m = (sku: string, unidades: number, receita: number, custo: number) => ({ sku, nome: sku, unidades, receita, custo, fonte: "magento" });
  it("separa o que repor, o que falta e o que está travado", () => {
    const r = stockYield([m("a", 180, 36000, 18000), m("b", 10, 2000, 1000), m("c", 90, 9000, 4500), m("d", 1, 10, 0), m("e", 5, 100, 50)], [{ sku: "A", qty: 30 }, { sku: "b", qty: 100 }, { sku: "c", qty: 0 }], 180);
    expect(r.rows.map((x) => [x.sku, x.kind])).toEqual([["a", "repor"], ["b", "travado"], ["c", "falta"]]);
    expect(r.rows[0].invested).toBe(3000); expect(r.rows[0].yearly).toBeCloseTo(36500); expect(r.rows[1].excess).toBeCloseTo(9000); expect(r.unknown).toBe(1);
  });
});
it("dependência compara o líder com o ano anterior", () => {
  const now = new Date("2026-12-23T12:00:00Z"), r = (group: string, value: number, date: string) => ({ group, value, date });
  const d = dependence("cliente", "Clientes", [r("a", 60, "2026-06-01"), r("b", 40, "2026-06-01"), r("a", 10, "2025-06-01"), r("b", 90, "2025-06-01"), r("", 999, "2026-06-01"), r("a", 999, "2020-01-01")], now)!;
  expect(d).toMatchObject({ first: 60, before: 10, half: 1, count: 2, level: "alta", monthly: 5 }); expect(dependence("canal", "x", [], now)).toBeNull();
});
describe("escala", () => {
  const now = new Date("2026-12-23T12:00:00Z"), m = (conversation_id: string, direction: "in" | "out", hm: string, sent_by: string | null = null) => ({ conversation_id, direction, created_at: `2026-12-21T${hm}:00Z`, sent_by });
  it("mede a espera por uma pessoa e ignora o que o robô resolveu", () => {
    const s = staffing([m("a", "in", "12:00"), m("a", "in", "12:05"), m("a", "out", "13:00", "u1"), m("b", "in", "12:00"), m("b", "out", "12:01"), m("c", "in", "12:10"), m("c", "out", "12:11"), m("c", "out", "12:20", "u2"), m("d", "in", "12:30")], now);
    expect(s).toMatchObject({ turns: 3, late: 2, robot: 1 }); expect(s.slots).toHaveLength(1); expect(s.slots[0]).toMatchObject({ day: 1, band: 1, wait: 60 });
  });
});
describe("origem dos contatos", () => {
  const now = new Date("2026-12-23T12:00:00Z"), c = (o: Partial<CrmLead>): CrmLead => ({ id: "1", full_name: "X", company: null, phone: null, email: null, cnpj: null, source: "import", tags: [], created_at: "2026-10-01T12:00:00Z", ...o }), s = (o: object) => ({ name: "", phone: "", email: "", date: "2026-10-11", value: 100, ...o });
  it("conta a venda uma vez, separa quem já era cliente e liga pela razão social só com CNPJ", () => {
    const r = leadSources([c({ phone: "47999991111", email: "a@x.com" }), c({ phone: "47999992222" }), c({}), c({ tags: ["Empresa nova"], cnpj: "1", company: "Silva Ltda" }), c({ full_name: "Silva Ltda", phone: "47999993333" })],
      [s({ phone: "5547999991111", email: "a@x.com" }), s({ phone: "47999992222", date: "2026-01-01" }), s({ name: "SILVA LTDA ME", value: 50 })], now);
    expect(r.find((x) => x.source === "Lista importada")).toMatchObject({ contacts: 4, ready: 2, bought: 1, pct: 50, value: 100, days: 10, client: 1, blind: 1 });
    expect(r.find((x) => x.source === "Empresas recém-abertas")).toMatchObject({ ready: 1, bought: 1, value: 50 });
  });
});
it("aviso da licitação sai 2 dias antes, às 9h, e nunca depois do prazo", () => {
  const now = new Date("2026-12-23T12:00:00Z"); expect(tenderReminder("2026-12-30T12:00:00Z", now)).toBe("2026-12-28T12:00:00.000Z"); expect(tenderReminder("2026-12-24T12:00:00Z", now)).toBe("2026-12-23T13:00:00.000Z"); expect(tenderReminder("2026-12-23T12:30:00Z", now)).toBe("2026-12-23T12:00:00.000Z"); expect(tenderReminder("", now)).toBe("2026-12-24T12:00:00.000Z");
  const d = "Até amanhã. https://pncp.gov.br/app/editais/12345678000199/2026/45 Resultado: Ganhamos."; expect(tenderLink(d)).toMatch(/45$/); expect(tenderResult(d)).toBe("Ganhamos"); expect(tenderResult("x")).toBeNull();
});
