import { describe, expect, it } from "vitest";
import { currentWeekGoals, ordersNeeded, samePointLastMonth, ticketBySeller } from "./goalInsights";
import { redact, topicStats } from "./conversationTopics";

describe("goalInsights", () => {
  const w = { vendedor: "Ana", canal: "", semana_ini: "2026-12-21", semana_fim: "2026-12-26", faturado: 700, meta_semanal: 1000, bonus_semanal: 50, bateu: false };
  it("mostra só a semana atual com meta, usando os valores oficiais", () => {
    expect(currentWeekGoals([w, { ...w, semana_ini: "2026-12-14", semana_fim: "2026-12-19" }, { ...w, meta_semanal: 0 }], "2026-12-22")).toMatchObject([{ falta: 300, bonus: 50, bateu: false }]);
  });
  it("compara com o mesmo número de dias úteis, inclusive na virada do ano", () => {
    const s = [{ date: "2025-12-01", value: 10 }, { date: "2025-12-02", value: 20 }, { date: "2025-12-31", value: 40 }];
    expect(samePointLastMonth(s, 2026, 1, 2)).toBe(30);
    expect(samePointLastMonth(s, 2026, 1, 40)).toBe(70);
    expect(samePointLastMonth(s, 2026, 1, 0)).toBeNull();
  });
  it("calcula pedidos necessários pelo ticket", () => {
    const t = ticketBySeller([{ vendedor: "Ána", faturado: 300, pedidos: 2 }, { vendedor: "ana", faturado: 100, pedidos: 2 }] as any);
    expect(t.get("ana")).toBe(100);
    expect(ordersNeeded(250, 100)).toBe(3);
    expect(ordersNeeded(250, undefined)).toBeNull();
  });
});

describe("temas das conversas", () => {
  it("conta conversas, não mensagens", () => {
    const { stats, conversations } = topicStats([
      { conversation_id: "1", content: "Qual o preço?" }, { conversation_id: "1", content: "e o preço do outro?" }, { conversation_id: "2", content: "achei caro" }, { conversation_id: "3", content: "bom dia" },
    ]);
    expect(conversations).toBe(3);
    expect(stats.find((s) => s.id === "preco")?.conversations).toBe(1);
    expect(stats.find((s) => s.id === "caro")?.conversations).toBe(1);
  });
  it("oculta dados pessoais", () => {
    const r = redact("sou joao@x.com, cpf 123.456.789-00, fone (47) 99999-1234, veja https://a.com/x");
    expect(r).not.toMatch(/joao|456|9999|a\.com/);
  });
});
