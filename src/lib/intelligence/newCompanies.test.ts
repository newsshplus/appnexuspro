import { expect, it } from "vitest";
import { apiProblem, officeInfo, readCompany, searchQuery } from "../../../supabase/functions/_shared/new-companies";

const raw = (o = {}) => ({ taxId: "37335118000180", alias: null, founded: "2026-12-01", status: { id: 2, text: "Ativa" }, company: { name: "JOAO DA SILVA 12345678901", equity: 1000, size: { id: 1, text: "Microempresa" } }, address: { street: "Rua A", number: "10", district: "Centro", city: "Joinville", state: "SC", zip: "89200000", details: null }, phones: [{ type: "LANDLINE", area: "47", number: "30001234" }, { type: "MOBILE", area: "47", number: "999991234" }], emails: [{ ownership: "ACCOUNTING", address: "Fiscal@Contador.com" }], mainActivity: { id: 4520001, text: "Manutenção de veículos" }, ...o });
it("monta a busca só com empresa ativa, matriz e sem MEI", () => {
  const q = searchQuery({ segments: ["madeira"], codes: "4520-0/01", uf: "SC", ddd: "47", days: 30 }, new Date("2026-12-31T12:00:00Z")) as URLSearchParams;
  expect(Object.fromEntries(q)).toEqual({ limit: "20", "mainActivity.id.in": "3101200,4520001", "founded.gte": "2026-12-01", "status.id.in": "2", "head.eq": "true", "address.state.in": "SC", "phones.area.in": "47", "phones.ex": "true", "company.simei.optant.eq": "false" });
});
it("não gasta crédito com filtro incompleto", () => { expect(searchQuery({})).toMatch(/pelo menos um/); expect(searchQuery({ codes: "123" })).toMatch(/7 números/); expect(searchQuery({ segments: ["obra"], ddd: "1" })).toMatch(/DDD/); });
it("tira o CPF do nome do MEI, prefere celular e marca o contador", () => { expect(readCompany(raw())).toMatchObject({ name: "JOAO DA SILVA", alias: "", phone: "47999991234", mobile: true, accountant: true, email: "fiscal@contador.com" }); expect(readCompany(raw({ taxId: "1" }))).toBeNull(); });
it("leva para o CRM sem o e-mail do contador", () => { expect(officeInfo(raw())).toMatchObject({ situacao: "ATIVA", email: null, telefone: "47999991234", endereco: "Rua A, 10 - Centro - Joinville/SC - CEP 89200-000" }); });
it("explica chave recusada e falta de crédito", () => { expect(apiProblem(401)).toMatch(/chave/); expect(apiProblem(402)).toMatch(/créditos/); });
