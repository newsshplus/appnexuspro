import { describe, expect, it } from "vitest";
import { evaluateCreditPolicy } from "../../../supabase/functions/_shared/credit-policy";
import { creditIdea, creditVerdict, fitOrder, type IdeaInput } from "./creditIdea";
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
  it("limite pequeno sugere o menor pedido da política com entrada maior", () => { const r = creditIdea({ ...base, openedAt: ago(100) }, undefined, now); expect(r).toMatchObject({ limit: 3000, order: 5100, entryPct: 42 }); expect(r.order - r.entry).toBeLessThanOrEqual(3000); });
  it("junta os scores sem deixar o cadastro melhorar o Serasa", () => {
    const live = (score: number, system: number) => creditIdea({ ...base, systemScore: system, live: { score, limit: null, restrictions: false } }, undefined, now);
    expect(live(659, 920)).toMatchObject({ scoreUsed: 659, risk: "baixo", limit: 8000 }); expect(live(720, 300)).toMatchObject({ scoreUsed: 594, risk: "baixo" });
  });
  it("desconta o que já deve e bloqueia quando não sobra", () => {
    expect(creditIdea({ ...base, sales: buys, owed: 5000 }, undefined, now)).toMatchObject({ total: 15000, limit: 10000 });
    expect(creditIdea({ ...base, owed: 6000 }, undefined, now)).toMatchObject({ limit: 0, order: 0 });
  });
  it("relatório novo substitui veredito antigo, mas a restrição só sai se for conferida", () => {
    const old = analysis({ violations: [{ code: "restricoes" }] }, "reprovado"), live = { score: 800, limit: null, restrictions: null };
    expect(creditIdea({ ...base, analysis: old, live }, undefined, now).limit).toBe(0);
    const r = creditIdea({ ...base, analysis: old, live: { ...live, restrictions: false } }, undefined, now); expect(r.limit).toBe(10000); expect(r.warnings).toHaveLength(1);
  });
  it("veredito do pedido", () => {
    const run = (amount: number, entryPct: number, x: Partial<IdeaInput> = {}) => { const live = { score: 780, limit: 50000, restrictions: false }, idea = creditIdea({ ...base, live, ...x }, undefined, now); return creditVerdict(idea, evaluateCreditPolicy({ documentType: "cnpj", amount, entryPct, installments: 3, bureauScore: 780, bureauLimit: 50000, systemScore: 900, openedAt: "2010-01-01", availableLimit: idea.limit, hasRestrictions: false }, undefined, now)); };
    expect(run(10000, 30).tone).toBe("ok"); expect(run(20000, 30)).toMatchObject({ tone: "nao", title: "Sem limite disponível para este pedido" }); expect(run(20000, 30).tip).toContain("10.000,00");
    expect(run(3000, 30).title).toBe("Não passou na política"); expect(run(10000, 30, { late: true }).title).toBe("Sem limite disponível"); expect(run(10000, 0).tone).toBe("aviso");
  });
  it("encaixa o pedido pedindo mais entrada", () => {
    const r = creditIdea(base, undefined, now);
    expect(fitOrder(r, 8000)).toMatchObject({ kind: "ok", entryPct: 40 }); expect(fitOrder(r, 20000)).toMatchObject({ kind: "entrada", entryPct: 70, entry: 14000 }); expect(fitOrder(r, 3000)).toEqual({ kind: "vista" }); expect(fitOrder(r, 0)).toBeNull();
  });
});
