import { describe, expect, it } from "vitest";
import { creditIdea, fitOrder, type IdeaInput } from "./creditIdea";
import { creditLimits } from "./creditLimit";

const now = new Date("2026-12-22T12:00:00Z"), ago = (n: number) => new Date(now.getTime() - n * 864e5).toISOString();
const base: IdeaInput = { company: "ALFA FERRAMENTAS LTDA", isCnpj: true, active: true, openedAt: "2010-01-01", capital: 200000, systemScore: 900, sales: [], analysis: null, late: false };
const analysis = (policy: any, verdict = "aprovado", days = 10) => ({ company_name: "outro nome", document_type: "cnpj", verdict, created_at: ago(days), snapshot: { policy } });
const buys = [20, 50, 80, 110, 140, 170, 200, 230, 260, 290, 320, 350].map((n) => ({ key: "c", name: "Alfa", email: "", date: ago(n), value: 10000 }));

describe("ideia de crédito", () => {
  it("empresa nova sem Serasa nunca passa de risco moderado", () => {
    const r = creditIdea(base, undefined, now);
    expect(r).toMatchObject({ risk: "moderado", provisional: true, limit: 6000, entryPct: 40, order: 10000, installments: 2, source: "primeira" });
    expect(r.entry + r.parcel * r.installments).toBeCloseTo(r.order); expect(r.policy?.violations).toEqual([]);
  });
  it("Serasa bom libera mais e o limite do bureau segura", () => {
    expect(creditIdea({ ...base, analysis: analysis({ bureauScore: 800 }) }, undefined, now)).toMatchObject({ limit: 10000, installments: 3, provisional: false });
    expect(creditIdea({ ...base, analysis: analysis({ bureauScore: 800, bureauLimit: 7000 }) }, undefined, now).limit).toBe(7000);
    expect(creditIdea({ ...base, analysis: analysis({ bureauScore: 800 }, "aprovado", 300) }, undefined, now).provisional).toBe(true);
  });
  it("quem já compra segue o histórico", () => { const r = creditIdea({ ...base, sales: buys }, undefined, now); expect(r).toMatchObject({ source: "historico", entryPct: 30, limit: 15000, buys: 12 }); expect(r.order - r.entry).toBeLessThanOrEqual(r.limit); });
  it("bloqueia atraso, inativa, restrição, reprovada, CPF e risco muito elevado", () => {
    for (const x of [{ late: true }, { active: false }, { isCnpj: false }, { systemScore: 100 }, { analysis: analysis({ violations: [{ code: "restricoes" }] }) }, { analysis: analysis({}, "reprovado") }]) { const r = creditIdea({ ...base, sales: buys, ...x }, undefined, now); expect(r.limit).toBe(0); expect(r.order).toBe(0); expect(r.blocks.length).toBeGreaterThan(0); }
  });
  it("reprovação só pelo valor pequeno do pedido não condena a empresa", () => {
    const a = analysis({ violations: [{ code: "abaixo_do_piso" }], riskClass: "baixo" }, "reprovado");
    expect(creditIdea({ ...base, sales: buys, analysis: a }, undefined, now).limit).toBe(10500);
    expect(creditLimits(buys, [{ ...a, company_name: "Alfa Ferr" }].map((x) => ({ ...x, company_name: "Alfa Ferr" })), {}, String, now)[0].limit).toBe(15000);
  });
  it("cliente de compras pequenas não recebe menos que uma empresa desconhecida", () => { const small = creditIdea({ ...base, sales: buys.map((b) => ({ ...b, value: 1000 })) }, undefined, now); expect(small.limit).toBe(6000); expect(small.why.join()).toContain("pelo histórico"); });
  it("empresa com menos de 1 ano fica abaixo do mínimo e vai para à vista", () => expect(creditIdea({ ...base, openedAt: ago(100) }, undefined, now).limit).toBe(0));
  it("encaixa o pedido pedindo mais entrada", () => {
    const r = creditIdea(base, undefined, now);
    expect(fitOrder(r, 8000)).toMatchObject({ kind: "ok", entryPct: 40 }); expect(fitOrder(r, 20000)).toMatchObject({ kind: "entrada", entryPct: 70, entry: 14000 }); expect(fitOrder(r, 3000)).toEqual({ kind: "vista" }); expect(fitOrder(r, 0)).toBeNull();
  });
});
