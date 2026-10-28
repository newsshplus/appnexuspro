import { describe, expect, it } from "vitest";
import { businessDays, forecastMonth, normalizeName } from "./forecast";

describe("forecastMonth", () => {
  it("conta dias úteis de outubro/2026 (22)", () => {
    expect(businessDays(2026, 10)).toHaveLength(22);
  });

  it("projeta fechamento pelo ritmo e marca risco", () => {
    // 10 dias úteis decorridos (até 14/10), R$1.000/dia = 10.000; restam 13 dias úteis (15..30 = 12?) -> usa a função
    const sales = businessDays(2026, 10).filter((d) => d <= "2026-10-14").map((date) => ({ date, value: 1000 }));
    const r = forecastMonth({ year: 2026, month: 10, today: new Date(2026, 9, 14), goal: 40000, sales });
    expect(r.realized).toBe(10000);
    expect(r.elapsedBizDays).toBe(10);
    expect(r.remainingBizDays).toBe(12);
    expect(r.projected).toBeCloseTo(22000, 0);
    expect(r.status).toBe("risco");
    expect(r.requiredDaily).toBeCloseTo(30000 / 12, 2);
  });

  it("meta batida e mês passado", () => {
    const r = forecastMonth({ year: 2026, month: 9, today: new Date(2026, 9, 14), goal: 100, sales: [{ date: "2026-09-02", value: 150 }] });
    expect(r.status).toBe("batida");
    expect(r.remainingBizDays).toBe(0);
  });

  it("sem meta", () => {
    const r = forecastMonth({ year: 2026, month: 10, today: new Date(2026, 9, 14), goal: 0, sales: [] });
    expect(r.status).toBe("sem_meta");
  });

  it("normaliza nomes", () => {
    expect(normalizeName("  Jéssica ")).toBe("jessica");
  });
});
