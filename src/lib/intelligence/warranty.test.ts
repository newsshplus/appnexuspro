import { describe, expect, it } from "vitest";
import { chargeText, dueFrom, leftText, mailFor, moneyIn, reportOf, rightOf, sameOpen, sortCases, toCharge, type Case } from "./warranty";
import { warrantyAlerts } from "../../../supabase/functions/_shared/warranty-watch";
const today = "2026-12-20", c = (o: Partial<Case>): Case => ({ id: "1", code: 1, created_at: "", created_by: "a", assigned_to: "a", status: "aberto", defect: "defeito", detail: "", order_number: "NF1", sku: "A-1", product: "Furadeira", qty: 1, customer_name: "Marina Alves", customer_phone: "", customer_email: "m@exemplo.com", bought_on: null, received_on: null, opened_on: "2026-12-01", due_on: "2026-12-31", resolution: "", closed_on: null, cost: 0, blame: "", charge_to: "", charge_status: "", recovered: 0, photos: [], history: [], ...o });

describe("prazos", () => {
  it("conta 30 dias e diz quanto falta", () => { expect(dueFrom("2026-12-01")).toBe("2026-12-31"); expect([leftText(-2), leftText(0), leftText(1), leftText(4)]).toEqual(["passou do prazo há 2 dias", "vence hoje", "falta 1 dia", "faltam 4 dias"]); });
  it("separa desistência, garantia legal e fora do prazo", () => {
    expect(rightOf("2026-12-15", null, today)).toMatchObject({ ok: true, text: expect.stringContaining("desistir") }); expect(rightOf(null, "2026-10-20", today)).toMatchObject({ ok: true, text: expect.stringContaining("61 dias desde a compra") });
    expect(rightOf("2026-08-01", null, today).ok).toBe(false); expect(rightOf(null, null, today).ok).toBeNull(); expect(rightOf("2027-01-01", null, today).ok).toBeNull();
  });
  it("põe o mais urgente primeiro e acha caso repetido", () => {
    const l = [c({ code: 1 }), c({ code: 2, status: "resolvido", closed_on: "2026-12-02" }), c({ code: 3, due_on: "2026-12-10", sku: "B" })];
    expect(sortCases(l).map((x) => x.code)).toEqual([3, 1, 2]); expect(sameOpen(l, "nf1", "a-1")?.code).toBe(1); expect(sameOpen([l[1]], "NF1", "A-1")).toBeUndefined();
  });
});

it("cobra só o que é de fábrica ou transportadora, sem dados do cliente", () => {
  const b = toCharge([c({ blame: "fabrica", charge_to: "Norte", cost: 100, photos: ["x"] }), c({ code: 2, blame: "fabrica", charge_to: "NORTE ", cost: 50, defect: "falta" }), c({ code: 3, blame: "fabrica", charge_to: "Norte", charge_status: "cobrado" }), c({ code: 4, blame: "loja" }), c({ code: 5, blame: "fabrica", status: "recusado" }), c({ code: 6, blame: "transportadora", charge_to: "Rápida", cost: 20 })]);
  expect(b.map((x) => [x.to, x.cases.length, x.cost])).toEqual([["Norte", 2, 150], ["Rápida", 1, 20]]);
  const en = chargeText(b[0]); expect(en).toContain("2 units. 1 does not work, 1 missing part or accessory. Our case numbers: 1, 2."); expect(en).toContain("photos of 1 of these 2 cases"); expect(chargeText(b[1])).toContain("Pedido NF1");
  expect(en + chargeText(b[1])).not.toMatch(/Marina|exemplo/);
});

it("resume custo, demora e produtos com taxa só quando há venda suficiente", () => {
  const r = reportOf([c({ cost: 100, blame: "fabrica", recovered: 40 }), c({ code: 2, status: "resolvido", closed_on: "2026-12-11", cost: 50 }), c({ code: 3, sku: "B", due_on: "2026-12-10" }), c({ code: 4, sku: "C", defect: "arrependimento" }), c({ code: 5, opened_on: "2025-01-01", status: "resolvido" })], new Map([["A-1", 40], ["B", 5]]), today);
  expect(r).toMatchObject({ total: 4, open: 3, late: 1, cost: 150, recovered: 40, days: 10 }); expect(r.worst.map((w) => [w.sku, w.cases, w.rate])).toEqual([["A-1", 2, 5], ["B", 1, null]]);
});
it("lê dinheiro e monta o e-mail da situação", () => { expect([moneyIn("1.250,90"), moneyIn("1250.9"), moneyIn("1.250"), moneyIn(""), moneyIn("R$ 30")]).toEqual([1250.9, 1250.9, 1250, 0, 30]); expect(mailFor(c({}), "Ana").body).toContain("Olá, Marina!"); });
it("aviso da manhã: dono do caso e gestor, sem nome de cliente", () => {
  const a = warrantyAlerts([{ code: 7, due_on: "2026-12-18", assigned_to: "v" }, { code: 8, due_on: "2026-12-24", assigned_to: "g" }, { code: 9, due_on: "2027-01-20", assigned_to: "v" }], ["g"], Date.parse("2026-12-20T11:00:00Z"));
  expect(a.map((x) => [x.user_id, x.message.split(". ")[0]])).toEqual([["v", "1 caso passou do prazo: nº 7"], ["g", "1 caso passou do prazo e 1 caso vence em até 5 dias: nº 7, nº 8"]]); expect(warrantyAlerts([], ["g"])).toEqual([]);
});
