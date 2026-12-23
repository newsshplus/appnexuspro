import { describe, expect, it } from "vitest";
import { groupPrice, parseList, usualItems } from "../../../supabase/functions/_shared/app-quick";
import { hasTerm, mergeTenders, readItems, readTender } from "../../../supabase/functions/_shared/tenders";
import { productTypes } from "@/pages/intelligence/TendersTab";
import { trainingTable } from "@/pages/intelligence/TrainingTab";
import { buildReferrals, parseReferral, partnerCode, partnerLink } from "./referral";

describe("compra rápida", () => {
  it("soma os pedidos, usa a quantidade do último e ignora cancelado", () => {
    const o = (created_at: string, qty: number, more = {}) => ({ created_at, status: "complete", items: [{ sku: "A", name: "Serra", qty_ordered: qty, product_type: "simple" }], ...more });
    expect(usualItems([o("2026-01-01", 1), o("2026-05-01", 4), o("2026-06-01", 9, { status: "canceled" })])).toEqual([{ sku: "A", name: "Serra", times: 2, qty: 4, last: "2026-05-01" }]);
  });
  it("lê lista colada da planilha", () => { expect(parseList("010053\t2\n010101;10\nX9\n010053 1\nabc dois\nA 2 sobra")).toEqual({ items: [{ sku: "010053", qty: 3 }, { sku: "010101", qty: 10 }, { sku: "X9", qty: 1 }], bad: ["abc dois", "A 2 sobra"] }); });
  it("preço do grupo só do próprio grupo, e nunca acima do preço do site", () => {
    const t = (customer_group: string, price: number, quantity = 1, price_type = "fixed") => ({ sku: "A", customer_group, price, quantity, price_type });
    expect(groupPrice("A", 100, 95, [t("Empresas", 90), t("Outros", 10), t("ALL GROUPS", 20, 10, "discount"), t("Empresas", 99, 5)], "Empresas")).toEqual({ price: 90, steps: [{ qty: 10, price: 80 }] });
    expect(groupPrice("A", 100, 95, [t("Empresas", 120)], "Empresas").price).toBe(95); expect(groupPrice("A", 100, 95, [t("Empresas", 90)], "").price).toBe(95);
  });
});
describe("licitações", () => {
  const now = new Date("2026-12-23T12:00:00Z"), raw = (o = {}) => ({ title: "Edital 1", description: "Aquisição de paleteiras manuais", item_url: "/compras/12345678000199/2026/00045", orgao_nome: "Prefeitura", uf: "sc", data_fim_vigencia: "2026-12-30T09:00:00", ...o });
  it("lê o edital nos dois formatos de campo e descarta vencido ou cancelado", () => {
    const t = readTender(raw(), "paleteira", now)!; expect(t).toMatchObject({ link: "https://pncp.gov.br/app/editais/12345678000199/2026/00045", days: 7, uf: "SC", until: "2026-12-30T12:00:00.000Z" });
    expect(readTender(raw({ data_fim_vigencia: undefined, dataFimVigencia: "2026-12-20T09:00:00" }), "x", now)).toBeNull(); expect(readTender(raw({ cancelado: true }), "x", now)).toBeNull(); expect(readTender({ title: "sem link" }, "x", now)).toBeNull();
  });
  it("reconhece plural, junta repetidos e põe na frente quem cita o produto", () => {
    expect(hasTerm("CADEIRAS para escritório", "cadeira de escritorio")).toBe(true); expect(hasTerm("Caminhões", "caminhão")).toBe(true); expect(hasTerm("serralheria", "serra")).toBe(false);
    const a = readTender(raw({ item_url: "/compras/12345678000199/2026/1", description: "Material diverso", data_fim_vigencia: "2026-12-24T12:00:00" }), "paleteira", now)!, b = readTender(raw(), "paleteira", now)!, c = readTender(raw(), "carrinho", now)!;
    const l = mergeTenders([a, b, c]); expect(l.map((t) => t.terms.join())).toEqual(["paleteira,carrinho", "paleteira"]);
    expect(readItems([{ numeroItem: 1, descricao: "Mesa", quantidade: 2, valorUnitarioEstimado: 10 }, { numeroItem: 2, descricao: "PALETEIRA 2T", quantidade: 3, valorUnitarioEstimado: 1000, tipoBeneficioNome: "Participação exclusiva para ME/EPP" }], ["paleteira"])[0]).toMatchObject({ n: 2, total: 3000, small: true, match: true });
  });
  it("sugere os tipos de produto do catálogo", () => { expect(productTypes(["Paleteira A", "Paleteira B", "PALETEIRA C", "Kit X", "Kit Y", "Kit Z", "Serra 1"])).toEqual(["paleteira"]); });
});
it("parceiro sem conversa recebe o crédito da venda, sem contar a si mesmo", () => {
  const p = { id: "1a2b3c4d-0000-4000-8000-000000000001", contact_name: "Rui", contact_phone: "5547911112222" }, to = { id: "c1", contact_name: "Bia", contact_phone: "5547933334444" }, self = { id: "c2", contact_name: "Rui", contact_phone: "47911112222" }, text = decodeURIComponent(partnerLink("4740001234", p.id).split("text=")[1]);
  expect(text).toContain(`indicação (${partnerCode(p.id)})`); expect(parseReferral(text)).toBeNull();
  const r = buildReferrals([{ conversation_id: "c1", content: text, created_at: "2026-12-01" }, { conversation_id: "c2", content: text, created_at: "2026-12-02" }], [to, self], [{ whatsapp_conversation_id: "c1", customer_phone: null, status: "paid", total_value: 500, created_at: "2026-12-05" }], [p]);
  expect(r).toHaveLength(1); expect(r[0]).toMatchObject({ paid: 500, from: { id: p.id } });
});
it("resumo dos treinos mostra a média e a situação mais difícil", () => { const r = (scene: string, score: number, at = "2026-12-01") => ({ user_id: "u", at, scene, score }); expect(trainingTable([r("caro", 8), r("frete", 4, "2026-12-03"), r("caro", 6)])).toEqual([{ id: "u", n: 3, avg: 6, last: "2026-12-03", worst: { s: "frete", v: 4 } }]); });
