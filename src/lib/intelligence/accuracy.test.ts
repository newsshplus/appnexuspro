import { describe, expect, it } from "vitest";
import { clientTrials, closingTrials, judge, nextMonthTrials, productTrials, verdictOf } from "./accuracy";
import { monthOutlook } from "./companyForecast";
const now = new Date(2026, 11, 20, 12), days = (from: string, to: string, f: (d: Date) => number) => { const out = []; for (let t = Date.parse(`${from}T12:00:00Z`); t <= Date.parse(`${to}T12:00:00Z`); t += 864e5) { const d = new Date(t); if (d.getUTCDay() % 6) out.push({ date: d.toISOString().slice(0, 10), value: f(d) }); } return out; };

describe("fechamento do mês", () => {
  const flat = days("2024-01-01", "2026-12-18", () => 100);
  it("loja estável: acerta quase tudo", () => { const j = judge(closingTrials(flat, 10, now))!; expect(j.trials).toHaveLength(12); expect(j.error).toBeLessThan(5); expect(j.verdict).toBe("confie"); expect(judge(nextMonthTrials(flat, now))!.verdict).toBe("confie"); });
  it("não olha para a frente: mudar as vendas depois do dia 10 não muda o que foi previsto", () => {
    const jump = flat.map((s) => (s.date > "2026-11-10" ? { ...s, value: 900 } : s)), a = closingTrials(flat, 10, now).at(-1)!, b = closingTrials(jump, 10, now).at(-1)!; expect(b.said).toBeCloseTo(a.said); expect(b.real).toBeGreaterThan(a.real * 3); expect(b.month).toBe("2026-11");
    expect(b.said).toBeCloseTo(monthOutlook(flat.filter((s) => s.date <= "2026-11-10"), new Date(2026, 10, 10, 12))!.value);
  });
  it("histórico curto não inventa mês", () => { expect(closingTrials(days("2026-10-15", "2026-12-18", () => 5), 10, now)).toHaveLength(0); expect(judge([])).toBeNull(); });
});
it("aponta mania de errar para cima só quando é constante", () => {
  const t = (said: number, real: number) => ({ month: "2026-01", said, real, low: said * 0.9, high: said * 1.1, simple: real });
  const j = judge([t(120, 100), t(130, 100), t(115, 100), t(99, 100)])!; expect(j).toMatchObject({ side: "mais", inside: 1, verdict: "nao" }); expect(j.bias).toBeCloseTo(16); expect(j.ratio[0]).toBeCloseTo(100 / 130); expect(judge([t(120, 100), t(80, 100), t(130, 100), t(85, 100)])!.side).toBeNull();
  expect([verdictOf(2, 1, 9), verdictOf(6, 10, 20), verdictOf(6, 25, 30), verdictOf(6, 25, 10), verdictOf(6, 50, 90)]).toEqual(["pouco", "confie", "margem", "nao", "nao"]);
});
it("produtos: mede o erro e separa quem vendeu além do previsto", () => {
  const ks = Array.from({ length: 12 }, (_, i) => `2026-${String(i + 1).padStart(2, "0")}`).slice(0, 11), m = (f: (i: number) => number) => Object.fromEntries(ks.map((k, i) => [k, f(i)])), produtos = [{ sku: "A", nome: "Estável", total: 1, meses: m(() => 20) }, { sku: "B", nome: "Disparou", total: 1, meses: m((i) => (i >= 8 ? 30 * (i - 7) : 2)) }, { sku: "C", nome: "Parou", total: 1, meses: m((i) => (i >= 8 ? 0 : 40)) }];
  const r = productTrials({ geral: m(() => 60), produtos }, now)!; expect(r.months).toHaveLength(6); expect(r.under.map((x) => x.sku)).toEqual(["B"]); expect(r.over.map((x) => x.sku)).toEqual(["C"]); expect(r.months[0].error).toBeCloseTo(0);
});
it("clientes: compara os apontados com os outros", () => {
  const iso = (b: number) => new Date(now.getTime() - b * 864e5).toISOString().slice(0, 10), rows: any[] = [];
  for (let i = 0; i < 12; i++) for (let b = 20 + i; b < 700; b += 45) rows.push({ key: `r${i}`, name: `R${i}`, email: `r${i}@x.com`, phone: "", date: iso(b), value: 100 });
  for (let i = 0; i < 12; i++) for (const b of [300, 302, 900]) rows.push({ key: `s${i}`, name: `S${i}`, email: `s${i}@x.com`, phone: "", date: iso(b + i), value: 100 });
  const r = clientTrials(rows, now)!; expect(r.rate).toBeGreaterThan(90); expect(r.common).toBeLessThan(r.rate); expect(r.verdict).toBe("confie"); expect(clientTrials(rows.slice(0, 20), now)).toBeNull();
});
