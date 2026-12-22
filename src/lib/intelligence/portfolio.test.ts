import { describe, expect, it } from "vitest";
import { dayQueue, learnQuotes, portfolio, quoteChance, type QuoteCase } from "./portfolio";
import { crossSell, familyOf, suggestFor, type ItemRow } from "./crossSell";
import { monthOutlook } from "./companyForecast";
import { businessDays } from "./forecast";
import { buildRecovery, contactDetails, leadCode, learn, buyersOf, packModel, readContact, resting, unpackModel, type Lead, type Purchase } from "../../../supabase/functions/_shared/recovery";
import { alertsFor } from "../../../supabase/functions/_shared/recovery-alert";

const now = new Date("2026-12-22T12:00:00Z"), DAY = 86_400_000, ago = (n: number) => new Date(now.getTime() - n * DAY).toISOString();
const buy = (key: string, n: number, value: number): Purchase => ({ key, name: key, phone: "", email: `${key}@x.com`, date: ago(n).slice(0, 10), value, seller: "Ana" });

describe("carteira", () => {
  const steady = Array.from({ length: 20 }, (_, i) => Array.from({ length: 24 }, (_, m) => buy(`s${i}`, m * 30 + 5, 100))).flat();
  it("acha quem compra menos, sem confundir com quem parou nem com a queda geral", () => {
    const fall = [350, 320, 290, 260, 230, 200].map((d) => buy("cai", d, 500)).concat(buy("cai", 90, 200), buy("cai", 20, 200));
    const gone = [350, 320, 290, 260, 230].map((d) => buy("parou", d, 500));
    const p = portfolio([...steady, ...fall, ...gone], null, now);
    expect(p.falling.map((f) => f.client.key)).toEqual(["cai"]); expect(p.falling[0]).toMatchObject({ before: 3000, now: 400 });
    expect(portfolio([...steady.map((r) => (Date.parse(r.date) > now.getTime() - 180 * DAY ? { ...r, value: 50 } : r))], null, now).falling).toEqual([]);
    expect(portfolio(steady.filter((r) => Date.parse(r.date) > now.getTime() - 200 * DAY), null, now).market).toBeNull();
  });
  it("maiores clientes somam metade e excluem marketplace", () => {
    const p = portfolio([...steady, buy("rei", 100, 40000), { ...buy("ml", 10, 90000), email: "x@mercadolivre.com" }], null, now);
    expect(p.top.map((c) => c.key)).toEqual(["rei"]); expect(p.topShare).toBeGreaterThan(50);
  });
  it("modelo viaja sem dados de cliente e dá a mesma chance", () => {
    const m = learn(buyersOf(steady).values(), [Math.floor(now.getTime() / DAY) - 60]), back = unpackModel(JSON.parse(JSON.stringify(packModel(m))));
    expect(back).toEqual(m); expect(JSON.stringify(packModel(m))).not.toContain("@");
  });
  it("agendado sai da lista até a data e volta no dia seguinte", () => {
    const l = { key: "a", source: "ritmo", p: 0.1, value: 1 } as Lead, c = readContact({ details: contactDetails(l, "agendado", undefined, "2026-12-30"), created_at: now.toISOString() })!;
    expect(resting([c], new Date("2026-12-30T12:00:00Z")).has(leadCode("a"))).toBe(true); expect(resting([c], new Date("2026-12-31T12:00:00Z")).size).toBe(0);
  });
  it("avisa o vendedor quando um dos maiores atrasa", () => {
    const r = buildRecovery(steady.filter((x) => x.key !== "s0" || Date.parse(x.date) < now.getTime() - 60 * DAY), [], now), S = [{ user_id: "u", seller_name: "Ana" }];
    const lead = { ...r.leads[0], seller: "Ana" };
    expect(alertsFor([{ ...lead, vip: true }], [], S, now)[0].message).toContain("1 dos seus clientes que mais compram"); expect(alertsFor([{ ...lead, vip: false }], [], S, now)[0].message).not.toContain("mais compram");
  });
});
describe("orçamentos, fila e previsão do mês", () => {
  it("chance cai com a idade e some sem histórico", () => {
    const cases: QuoteCase[] = Array.from({ length: 200 }, (_, i) => ({ created_at: ago(60 + (i % 200)), status: i % 2 ? "paid" : "expired", paid_at: i % 2 ? ago(60 + (i % 200) - 1) : null, total_value: 100 + i }));
    const m = learnQuotes(cases, now.getTime())!, at = (d: number) => quoteChance(m, { created_at: ago(d), status: "sent", total_value: 150 }, now.getTime())!;
    expect(at(0)).toBeGreaterThan(0.4); expect(at(10)).toBeLessThan(at(0) / 2); expect(learnQuotes(cases.slice(0, 20), now.getTime())).toBeNull(); expect(quoteChance(null, cases[0])).toBeNull();
  });
  it("fila: espera, data marcada, depois valor", () => {
    const q = dayQueue([{ kind: "lead", id: "l", at: "", expected: 900, data: 0 }, { kind: "tarefa", id: "t", at: "2026-12-22", dated: true, expected: null, data: 0 }, { kind: "orcamento", id: "o", at: "2026-12-01", expected: 1000, data: 0 }, { kind: "conversa", id: "c", at: "2026-12-22", expected: null, data: 0 }]);
    expect(q.map((x) => x.id)).toEqual(["c", "t", "o", "l"]);
  });
  it("faixa do mês vem do erro medido", () => {
    const today = new Date(2026, 11, 15, 12), sales = Array.from({ length: 12 }, (_, i) => businessDays(2026, i + 1).map((date) => ({ date, value: 100 }))).flat().filter((s) => s.date <= "2026-12-15");
    const o = monthOutlook(sales, today)!;
    expect(o.value).toBeCloseTo(businessDays(2026, 12).length * 100); expect(o.errorPct).toBeCloseTo(0); expect(o.tested).toBe(6); expect(o.low).toBeCloseTo(o.value);
    expect(monthOutlook([], today)).toBeNull();
  });
});
describe("o que oferecer", () => {
  const row = (who: string, descricao: string): ItemRow => ({ sku: descricao, descricao, customer_email: `${who}@x.com`, customer_phone: null, cliente: who, valor_faturavel: 10 });
  it("tipo sai do nome", () => { expect([familyOf("Kit 3 Cadeiras Gamer"), familyOf("Mesa de Jantar"), familyOf("Órgão 2"), familyOf("")]).toEqual(["cadeira", "mesa", "orgao", ""]); });
  it("sugere só o que se repete acima do acaso e falta ao cliente", () => {
    const rows = [...Array.from({ length: 20 }, (_, i) => [row(`a${i}`, "Mesa X"), ...(i < 12 ? [row(`a${i}`, "Cadeira Y")] : [])]).flat(), ...Array.from({ length: 40 }, (_, i) => row(`b${i}`, "Luminária Z"))];
    const x = crossSell(rows);
    expect(suggestFor(x, ["mesa"])[0]).toMatchObject({ family: "cadeira", clients: 12, product: "Cadeira Y" }); expect(suggestFor(x, ["mesa"])[0].pct).toBeCloseTo(60);
    expect(suggestFor(x, ["mesa", "cadeira"])).toEqual([]); expect(suggestFor(x, ["luminaria"])).toEqual([]);
  });
});
