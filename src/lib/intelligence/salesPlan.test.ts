import { describe, expect, it } from "vitest";
import { chanceIn, closePlan, effortOf, paceOf, parsePlan, pendingMembers, pickMembers, planAlerts, progressOf, verdictFor, workDays, type Member, type Plan } from "../../../supabase/functions/_shared/sales-plan";
import { codesOf, readTouch, type Touch, type Unified } from "./contacts";
import { oddsOf, planMembers } from "./planMembers";

const mail = (i: number) => `c${i}@x.com`, person = (i: number) => ({ name: `Cliente ${i}`, phone: "", email: mail(i), key: mail(i) });
const member = (i: number, p = 0.2, v = 1000, s?: string): Member => ({ c: codesOf(person(i)), p, v, a: "ritmo", ...(s ? { s } : {}) });
const buy = (i: number, date: string, value = 1000) => ({ ...person(i), date, value }) as any;
const touch = (i: number, date: string, h = "ligacao", r?: string): Touch => readTouch({ details: JSON.stringify({ c: codesOf(person(i))[0], k: codesOf(person(i)), a: "ritmo", s: "analise", h, ...(r ? { r } : {}), p: 0, v: 0 }), created_at: `${date}T15:00:00Z`, user_id: "u1" })!;
const plan = (members: Member[], x: Partial<Plan> = {}): Plan => ({ id: "1", from: "2026-11-02", to: "2026-12-01", goal: 50_000, pace: 40_000, perDay: 10, members, ...x });

describe("plano de venda", () => {
  it("dias de trabalho pulam fim de semana e feriado", () => { expect(workDays("2026-12-24", "2026-12-28")).toEqual(["2026-12-24", "2026-12-28"]); });
  it("chance cabe no prazo e não passa da medida em 30 dias", () => { expect(chanceIn(0.3, 30)).toBeCloseTo(0.3); expect(chanceIn(0.3, 90)).toBeCloseTo(0.3); expect(chanceIn(0.3, 15)).toBeCloseTo(1 - Math.sqrt(0.7)); });
  it("costume da loja: média dos períodos, sem o dia de hoje e só com histórico", () => {
    const d = Array.from({ length: 40 }, (_, i) => ({ date: new Date(Date.UTC(2026, 10, 20) - i * 864e5).toISOString().slice(0, 10), value: i ? 100 : 9999 }));
    expect(paceOf(d, 7, "2026-11-20")).toEqual({ mean: 700, low: 700, high: 700, n: 5, lastYear: null }); expect(paceOf(d, 15, "2026-11-20")).toBeNull();
  });
  it("o que a lista já compraria não cobre a falta", () => {
    const l = Array.from({ length: 100 }, (_, i) => member(i)), e = effortOf(43_000, 40_000, l);
    expect([e.gap, Math.round(e.expected), Math.round(e.ticket), e.extra, e.level]).toEqual([3000, 20_000, 1000, 3, "possivel"]); expect(e.low).toBeLessThan(20_000); expect(e.high).toBeGreaterThan(20_000);
    expect([effortOf(50_000, 40_000, l).level, effortOf(70_000, 40_000, l).level, effortOf(30_000, 40_000, l).level, effortOf(50_000, 40_000, []).level]).toEqual(["puxado", "nao_fecha", "ritmo", "sem_lista"]);
  });
  it("lista respeita o que cabe no prazo, do maior valor esperado ao menor", () => { expect(pickMembers([member(1, 0.1), member(2, 0.5), member(3, 0)], 5).map((m) => m.p)).toEqual([0.5, 0.1]); expect(pickMembers([member(1), member(2)], 1)).toHaveLength(1); });
  it("compra antes do contato não vira resultado do contato", () => {
    const p = plan([member(1), member(2), member(3), member(4)]), t = [touch(1, "2026-11-05"), touch(2, "2026-11-10"), touch(3, "2026-11-05", "sem_interesse", "preco")];
    const r = progressOf(p, t, [buy(1, "2026-11-08"), buy(2, "2026-11-04", 500)], "2026-11-12", 7000);
    expect([r.sold, r.contacted, r.touched.people, r.touched.bought, r.touched.revenue, r.quiet.bought, r.quiet.revenue, r.pending]).toEqual([7000, 3, 3, 1, 1000, 1, 500, 1]); expect(r.verdict).toBe("cedo");
    expect(pendingMembers(p, t, [])).toEqual([p.members[3]]);
  });
  it("contato errado sai da fila sem contar como contato; repasse continua pendente", () => { const p = plan([member(1), member(2)]), r = progressOf(p, [touch(1, "2026-11-05", "sem_interesse", "contato_errado"), touch(2, "2026-11-05", "repassado")], [], "2026-11-06", 0); expect([r.contacted, r.pending]).toEqual([0, 1]); });
  it("só afirma efeito quando passa do acaso", () => {
    const l = Array.from({ length: 100 }, (_, i) => member(i)), t = l.map((_, i) => touch(i, "2026-11-02")), run = (n: number) => progressOf(plan(l), t, Array.from({ length: n }, (_, i) => buy(i, "2026-11-20")), "2026-12-02", 0).verdict;
    expect([run(50), run(20), run(3)]).toEqual(["acima", "igual", "abaixo"]);
  });
  it("mês fraco para todos não vira culpa do contato", () => { const q = (bought: number, expected: number) => ({ people: 100, bought, expected, revenue: 0 }); expect([verdictFor(q(10, 20), q(10, 20)), verdictFor(q(0, 6), q(0, 11)), verdictFor(q(20, 20), q(4, 20)), verdictFor(q(4, 20), q(20, 20))]).toEqual(["igual", "cedo", "acima", "abaixo"]); });
  it("aviso sem nome de cliente, por responsável, só em dia de trabalho", () => {
    const p = plan([member(1, 0.2, 1000, "v1"), member(2, 0.2, 1000, "v2"), member(3)]), at = (d: string) => Date.parse(`${d}T11:00:00Z`), a = planAlerts(p, [], [], ["adm"], new Set(["v2"]), at("2026-11-03"));
    expect(a.map((x) => x.user_id)).toEqual(["adm", "v1"]); expect(a.map((x) => x.message).join()).not.toMatch(/Cliente \d|@/); expect(a[1].message).toContain("1 cliente seu do plano");
    expect(planAlerts(p, [], [], ["adm"], new Set(), at("2026-11-07"))).toEqual([]); expect(planAlerts(p, [], [], ["adm"], new Set(), at("2026-12-02"))[0].message).toContain("terminou"); expect(planAlerts(p, [], [], ["adm"], new Set(), at("2026-12-03"))).toEqual([]);
  });
  it("encerrar guarda só o resumo; texto estragado não quebra", () => { const p = plan([member(1)]), s = closePlan({ active: p, past: [] }, progressOf(p, [], [], "2026-11-03", 10)); expect(s.active).toBeNull(); expect(s.past[0]).toMatchObject({ goal: 50_000, sold: 10, members: 1 }); expect(parsePlan("{x")).toEqual({ active: null, past: [] }); });
  it("gravação não leva nome, e-mail nem telefone", () => {
    const u = { id: "1", person: person(1), seller: "Ana Souza", value: 900, expected: 90, motives: [{ analysis: "reabrir", expected: 90, value: 900 }] } as unknown as Unified, m = planMembers([u], null, [["v1", "ana souza"]], 30);
    expect(oddsOf(u, null)).toEqual({ p: 0.1, v: 900 }); expect(m[0]).toMatchObject({ p: 0.1, v: 900, s: "v1", a: "reabrir" }); expect(JSON.stringify(m)).not.toMatch(/Cliente|@|Ana/);
  });
});
