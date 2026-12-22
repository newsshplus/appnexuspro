import { describe, expect, it } from "vitest";
import { buildPairs, suggestForCart } from "./basketPairs";
import { seasonIndex, seasonalFor } from "./seasonality";
import { customerWindow, summarizeSlots } from "./contactTime";
import { groupMisses, termKey } from "./searchMisses";
import { cityStats, normalizeUf, regionStats } from "@/lib/customer-regions";
import { buildCustomers } from "@/lib/customer-segments";
import { missTerm } from "../../../supabase/functions/_shared/whatsapp-catalog-context";

const row = (o: object) => ({ sku: "A", nome: "Aa", sku_par: "B", nome_par: "Bb", pedidos: 4, pedidos_sku: 40, pedidos_par: 5, total_pedidos: 200, ...o });
describe("vendem juntos", () => {
  it("mostra o lado com a maior porcentagem e descarta coincidência", () => {
    const [p, ...rest] = buildPairs([row({}), row({ sku_par: "C", pedidos: 2, pedidos_sku: 100, pedidos_par: 100 })]);
    expect(rest).toHaveLength(0);
    expect(p.a.sku).toBe("B"); expect(p.b.sku).toBe("A"); expect(p.confidence).toBeCloseTo(0.8); expect(p.lift).toBeCloseTo(4);
  });
  it("não sugere o que já está no carrinho", () => {
    expect(suggestForCart([row({}), row({ sku_par: "C", nome_par: "Cc" })], ["A", "b"]).map((s) => s.sku)).toEqual(["C"]);
  });
});

describe("sazonalidade", () => {
  const now = new Date(2026, 11, 22);
  const gen = (f: (y: number, m: number) => number) => { const o: Record<string, number> = {}; for (let y = 2023; y <= 2026; y++) for (let m = 1; m <= 12; m++) { const v = f(y, m); if (v && (y < 2026 || m < 12) && (y > 2023 || m === 12)) o[`${y}-${String(m).padStart(2, "0")}`] = v; } return o; };
  it("crescimento de um ano para o outro não vira sazonalidade", () => {
    const s = seasonIndex(gen((y) => ({ 2023: 10, 2024: 10, 2025: 20, 2026: 40 }[y]!)), now);
    expect(s.years).toBe(3); expect(s.index[5]).toBeCloseTo(1, 1);
  });
  it("aponta o produto que sobe no mês e confirma quando repete", () => {
    const meses = gen((_, m) => (m === 1 ? 40 : 10));
    const { up, down } = seasonalFor({ geral: {}, produtos: [{ sku: "X", nome: "Vent", total: 400, meses }] }, 1, now);
    expect(up[0]).toMatchObject({ sku: "X", years: 3, confirmed: true, expected: 40 }); expect(down).toHaveLength(0);
  });
  it("sem 12 meses completos não conclui", () => { expect(seasonIndex({ "2026-08": 10 }, now).years).toBe(0); });
});

describe("melhor horário", () => {
  it("usa Brasília e conta uma rajada uma vez só", () => {
    const day = (d: number, h: number, m = 0) => new Date(Date.UTC(2026, 10, d, h, m)).toISOString();
    expect(customerWindow([day(1, 13), day(1, 13, 5), day(1, 13, 9), day(1, 13, 20), day(1, 13, 30)])).toBeNull();
    const w = customerWindow([day(1, 13), day(2, 13), day(3, 14), day(4, 13), day(5, 22)])!;
    expect(w.from).toBeLessThanOrEqual(10); expect(w.to).toBeGreaterThan(11); expect(w.share).toBeCloseTo(0.8);
  });
  it("só recomenda hora com amostra mínima", () => {
    const s = summarizeSlots([{ dia: 1, hora: 9, recebidas: 5, iniciadas: 40, respondidas: 20 }, { dia: 1, hora: 20, recebidas: 9, iniciadas: 2, respondidas: 2 }]);
    expect(s.bestHours.map((h) => h.slot)).toEqual([9]); expect(s.peakHour?.slot).toBe(20);
  });
});

describe("buscas sem resultado", () => {
  it("junta plural e ordem, e ignora termo da loja que já tem resultado", () => {
    expect(termKey("Chaves de impacto")).toBe(termKey("impacto chave"));
    const g = groupMisses([{ term: "chave impacto", source: "whatsapp", created_at: "2026-12-01T10:00:00Z" }, { term: "chaves impacto", source: "pdv", created_at: "2026-12-02T10:00:00Z" }], [
      { term: "impacto chave", uses_count: 9, results_count: 0, report_date: "2026-12-01" }, { term: "impacto chave", uses_count: 7, results_count: 0, report_date: "2026-11-01" },
      { term: "serra", uses_count: 50, results_count: 3, report_date: "2026-12-01" }, { term: "serra", uses_count: 40, results_count: 0, report_date: "2026-11-01" }]);
    expect(g).toHaveLength(1); expect(g[0]).toMatchObject({ chat: 1, pdv: 1, store: 9, last: "2026-12-02T10:00:00Z" });
  });
  it("não guarda dado pessoal", () => {
    expect(missTerm("Vocês têm furadeira magnética? meu email é joao@x.com")).not.toMatch(/joao|@/);
    expect(missTerm("tem betoneira 123.456.789-00 (11) 98765-4321")).toBe("betoneira");
  });
});

describe("clientes por região", () => {
  const r = (o: object) => ({ key: "", name: "", phone: "", email: "", date: "2026-12-01", value: 100, order: "1", ...o });
  it("normaliza estado e junta a mesma cidade", () => {
    expect([normalizeUf("São Paulo"), normalizeUf(" sp "), normalizeUf("Lisboa")]).toEqual(["SP", "SP", ""]);
    const all = buildCustomers([r({ email: "a@a", state: "SP", city: "São Paulo" }), r({ email: "b@b", order: "2", state: "São Paulo", city: "SAO PAULO", date: "2026-01-01", value: 50 }), r({ email: "c@c", order: "3" })], new Date("2026-12-22"));
    const { states, unknown } = regionStats(all);
    expect(unknown).toBe(1); expect(states.get("SP")).toMatchObject({ customers: 2, stopped: 1, stoppedValue: 50, total: 150 });
    expect(cityStats(all, "SP")).toHaveLength(1);
  });
});
