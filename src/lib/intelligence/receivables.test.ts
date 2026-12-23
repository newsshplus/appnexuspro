import { describe, expect, it } from "vitest";
import { dateIn, debtOf, debtors, dunning, leftOf, parcels, payment, planImport, readSheet, totals, valueIn, type Title } from "./receivables";
import { receivableAlerts } from "../../../supabase/functions/_shared/receivable-watch";
const today = "2026-12-20", t = (o: Partial<Title>): Title => ({ id: "1", assigned_to: null, customer_name: "Oficina Modelo Ltda", customer_doc: "", customer_email: "", customer_phone: "", order_number: "P1", doc_number: "", parcel: "", amount: 100, due_on: "2026-12-15", status: "aberto", paid_amount: 0, paid_on: null, promise_on: null, contacted_on: null, import_key: null, history: [], ...o });

describe("quem cobrar", () => {
  it("junta os títulos do cliente e usa o atraso mais antigo", () => {
    const { now } = debtors([t({}), t({ id: "2", customer_name: "OFICINA MODELO", due_on: "2026-11-01", amount: 50, paid_amount: 20 }), t({ id: "3", due_on: "2027-02-01" })], today);
    expect(now).toHaveLength(1); expect(now[0]).toMatchObject({ late: 130, open: 230, worst: 49, stage: "decidir" }); expect(now[0].titles).toHaveLength(2);
  });
  it("espera a promessa e o contato recente, mas cobra promessa quebrada primeiro", () => {
    const r = debtors([t({ customer_name: "A", promise_on: "2026-12-22" }), t({ customer_name: "B", contacted_on: "2026-12-19" }), t({ customer_name: "C", amount: 900 }), t({ customer_name: "D", promise_on: "2026-12-19", contacted_on: "2026-12-18" }), t({ customer_name: "E", promise_on: "2026-12-10", contacted_on: "2026-12-19" })], today);
    expect(r.now.map((d) => d.name)).toEqual(["D", "C"]); expect(r.wait.map((d) => d.name).sort()).toEqual(["A", "B", "E"]);
    expect(dunning(r.now[0], "Ana").body).toContain("combinado o pagamento para 19/12/2026");
  });
  it("título novo atrasado aparece mesmo com promessa de outro", () => { expect(debtors([t({ promise_on: "2026-12-30" }), t({ id: "2" })], today).now).toHaveLength(1); });
  it("mostra o atraso de costume só com três pagamentos", () => { const p = (d: string) => t({ status: "pago", due_on: "2026-10-01", paid_on: d }); expect(debtors([t({}), p("2026-10-03"), p("2026-10-06"), p("2026-10-11")], today).now[0].usual).toBe(5); expect(debtors([t({}), p("2026-10-03")], today).now[0].usual).toBeNull(); });
});
it("soma vencido, a vencer e recebido no mês", () => {
  const r = totals([t({}), t({ due_on: "2026-12-25", amount: 30 }), t({ due_on: "2027-01-10", amount: 40 }), t({ status: "pago", paid_amount: 70, paid_on: "2026-12-02" }), t({ status: "cancelado", amount: 999 })], today);
  expect(r).toMatchObject({ late: 100, lateCount: 1, week: 30, month: 70, got: 70, open: 170 }); expect(r.ages[0]).toMatchObject({ value: 100, count: 1 });
});
it("dívida para o crédito usa CNPJ e, sem ele, o nome", () => { const l = [t({ customer_doc: "11.222.333/0001-44", customer_name: "Outro nome", due_on: "2026-12-01" }), t({ due_on: "2027-01-10", amount: 40 }), t({ customer_doc: "99999999000199" })]; expect(debtOf(l, "11222333000144", ["Oficina Modelo"], today)).toEqual({ owed: 140, late: 100 }); });
it("parcela sem perder centavo e baixa parcial", () => {
  expect(parcels(100, 3, "2026-12-31").map((p) => [p.amount, p.due_on, p.parcel])).toEqual([[33.33, "2026-12-31", "1/3"], [33.33, "2027-01-30", "2/3"], [33.34, "2027-03-01", "3/3"]]); expect(parcels(1.1, 1, today)[0].amount).toBe(1.1);
  const half = payment(t({}), 40, today); expect(half).toMatchObject({ status: "aberto", paid_amount: 40 }); expect(leftOf(t(half))).toBe(60); expect(payment(t({ paid_amount: 40 }), 60, today).status).toBe("pago");
});
describe("planilha", () => {
  it("lê datas e valores do Brasil", () => { expect([dateIn("05/02/2026"), dateIn(46058), dateIn("31/02/2026"), dateIn("2026-02-05T00:00")]).toEqual(["2026-02-05", "2026-02-05", null, "2026-02-05"]); expect([valueIn("R$ 1.250,90"), valueIn("1,250.90"), valueIn("1.250"), valueIn("12.5"), valueIn("")]).toEqual([1250.9, 1250.9, 1250, 12.5, null]); });
  const rows = [["Relatório de cobrança"], [], ["Sacado", "CNPJ/CPF", "Nosso Número", "Data de Vencimento", "Valor do Título", "Data de Pagamento", "Valor Pago", "Situação"], ["Alfa", "11.222.333/0001-44", "001", "10/12/2026", "1.000,00", "", "", "Vencido"], ["Beta", "", "002", "01/12/2026", "500,00", "02/12/2026", "500,00", "Liquidado"], ["Gama", "", "003", "sem data", "5", "", "", ""], ["Delta", "", "004", "10/12/2026", "200,00", "11/12/2026", "50,00", ""], ["Total", "", "", "", "1.700,00", "", "", ""]];
  it("acha o cabeçalho, separa pago, parcial e linha ruim", () => {
    const s = readSheet(rows, today)!; expect(s.titles.map((x) => [x.customer_name, x.amount, x.status, x.paid_amount])).toEqual([["Alfa", 1000, "aberto", 0], ["Beta", 500, "pago", 500], ["Delta", 200, "aberto", 50]]); expect(s.bad).toEqual([{ line: 6, why: "sem vencimento válido" }]); expect(readSheet([["a", "b"]], today)).toBeNull();
  });
  it("importar de novo não duplica nem desfaz pagamento", () => {
    const s = readSheet(rows, today)!, have = s.titles.map((x, i) => t({ ...x, id: String(i) })); expect(planImport(have, s)).toMatchObject({ add: [], change: [], same: 3, gone: [] });
    const paid = planImport([{ ...have[0], status: "pago", paid_amount: 1000 }, { ...have[1], status: "aberto", paid_amount: 0 }, t({ id: "9", import_key: "velho" }), t({ id: "10" })], s); expect(paid.kept).toBe(1); expect(paid.change).toEqual([{ id: "1", v: { status: "pago", paid_amount: 500, paid_on: "2026-12-02" } }]); expect(paid.add).toHaveLength(1); expect(paid.gone.map((g) => g.id)).toEqual(["9"]);
  });
});
it("aviso da manhã sem nome de cliente", () => {
  const a = receivableAlerts([{ amount: 100, paid_amount: 0, due_on: "2026-12-19", promise_on: null, assigned_to: "v" }, { amount: 50, paid_amount: 10, due_on: "2026-12-01", promise_on: "2026-12-19", assigned_to: null }, { amount: 9, paid_amount: 0, due_on: "2027-01-19", promise_on: null, assigned_to: "v" }], ["g"], Date.parse("2026-12-20T11:00:00Z"));
  expect(a.map((x) => x.user_id).sort()).toEqual(["g", "v"]); expect(a.find((x) => x.user_id === "g")!.message).toMatch(/2 títulos vencidos.*140.*1 promessa/); expect(receivableAlerts([{ amount: 9, paid_amount: 0, due_on: "2026-10-01", promise_on: null, assigned_to: null }], ["g"], Date.parse("2026-12-20T11:00:00Z"))).toEqual([]);
});
