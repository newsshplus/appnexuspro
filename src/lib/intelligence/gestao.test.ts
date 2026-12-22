import { describe, expect, it } from "vitest";
import { channelMoves, companyForecast } from "./companyForecast";
import { marginRows, marginSummary, priceFor } from "./margin";
import { pickConversations, winningPhrases, winningTraits, type ReplyConversation } from "./winningReplies";
import { DB_REQUIREMENTS, readProbe } from "../db-requirements";
import { bigStalled, coolDown, inStock, listComplaints, salesDrops, toWindow } from "../../../supabase/functions/_shared/alert-rules";

const months = (n: number, now: Date, f: (y: number, m: number) => number) => Array.from({ length: n }, (_, i) => {
  const d = new Date(Date.UTC(now.getFullYear(), now.getMonth() - n + i, 1)); return { date: `${d.toISOString().slice(0, 7)}-01`, value: f(d.getUTCFullYear(), d.getUTCMonth()) };
});

describe("previsão da empresa", () => {
  const now = new Date(2026, 11, 22);
  it("repete a época do ano com o crescimento recente e erro zero em série perfeita", () => {
    const r = companyForecast(months(25, now, (y, m) => (m === 0 ? 50 : 100) * (y === 2026 ? 1.2 : y === 2025 ? 1 : 1 / 1.2)), now)!;
    expect(r.method).toBe("ano_anterior");
    expect(r.months.map((x) => x.month)).toEqual(["2027-01", "2027-02", "2027-03"]);
    expect(r.months[0].value).toBeCloseTo(72); // 50 * 1,2 de jan/26 * 1,2
    expect(r.growthPct).toBeCloseTo(20);
    expect(r.errorPct!).toBeCloseTo(0);
  });
  it("sem ano anterior usa a média; com pouco histórico não inventa", () => {
    expect(companyForecast(months(5, now, () => 90), now)!).toMatchObject({ method: "media", errorPct: null });
    expect(companyForecast(months(2, now, () => 90), now)).toBeNull();
    expect(companyForecast([], now)).toBeNull();
  });
  it("compara canais, inclusive o que sumiu e o novo", () => {
    const m = channelMoves([{ canal: "A", faturado: 50 }, { canal: "N", faturado: 10 }], [{ canal: "A", faturado: 100 }, { canal: "X", faturado: 30 }]);
    expect(m.map((x) => [x.canal, x.diff, x.pct])).toEqual([["A", -50, -50], ["X", -30, -100], ["N", 10, null]]);
  });
});

describe("respostas que vendem", () => {
  const conv = (id: number, paid: boolean, out: string, customer = "Maria Silva"): ReplyConversation => ({ id: String(id), paid, customer, messages: [
    { direction: "in", content: "oi", created_at: "2026-12-01T10:00:00Z" }, { direction: "out", content: out, created_at: "2026-12-01T10:02:00Z" }] });
  it("marca sinal só com amostra e diferença suficientes", () => {
    const c = [...Array(20)].map((_, i) => conv(i, i < 16, "Maria, o prazo de entrega é curto")).concat([...Array(20)].map((_, i) => conv(100 + i, i < 4, "temos o produto")));
    const t = winningTraits(c).find((x) => x.key === "prazo")!;
    expect(t).toMatchObject({ withN: 20, withoutN: 20, signal: true }); expect(t.diff).toBeCloseTo(60);
    expect(winningTraits(c.slice(0, 5).concat(c.slice(20, 25))).some((x) => x.signal)).toBe(false);
  });
  it("junta a mesma frase com nomes diferentes sem mostrar o nome", () => {
    const p = winningPhrases([..."abcde"].map((_, i) => conv(i, i < 4, `Olá, ${["Ana", "Bruno", "Carla", "Davi", "Elisa"][i]}! Posso separar o seu pedido?`, ["Ana", "Bruno", "Carla", "Davi", "Elisa"][i])));
    expect(p).toEqual([{ text: "Olá, Posso separar o seu pedido?", uses: 5, rate: 80 }]);
  });
  it("deixa de fora proposta recente em aberto", () => {
    const now = new Date("2026-12-20T00:00:00Z"), o = (id: string, status: string, d: string) => ({ whatsapp_conversation_id: id, status, created_at: `2026-12-${d}T00:00:00Z`, customer_name: null });
    expect(pickConversations([o("a", "sent", "18"), o("b", "sent", "01"), o("c", "paid", "19"), o("c", "sent", "10")], now).map((c) => [c.id, c.paid, c.at.slice(8, 10)])).toEqual([["b", false, "01"], ["c", true, "10"]]);
  });
});

describe("margem", () => {
  const d = { receita_total: 400, receita_com_custo: 300, produtos_sem_custo: [], produtos: [
    { sku: "A", nome: "A", unidades: 2, receita: 200, custo: 100, fonte: "magento" }, { sku: "B", nome: "B", unidades: 1, receita: 100, custo: 120, fonte: "compra" }] };
  it("resume lucro, prejuízo e cobertura", () => {
    const r = marginRows(d, 15);
    expect(r.map((x) => x.flag)).toEqual([null, "prejuizo"]);
    expect(marginSummary(r, d)).toMatchObject({ receita: 300, lucro: 80, cobertura: 75, prejuizo: 20 });
    expect(priceFor(d.produtos[1], 20)).toBeCloseTo(150);
  });
});

describe("alertas", () => {
  const now = new Date("2026-12-22T12:00:00Z");
  it("não confunde out of stock com estoque", () => { expect(inStock("out of stock")).toBe(false); expect(inStock("out_of_stock")).toBe(false); expect(inStock("in_stock")).toBe(true); expect(inStock(null, true)).toBe(true); });
  it("avisa queda no total e em canal relevante, sem canal pequeno", () => {
    const w = (total: number, canais: Record<string, number>) => toWindow({ por_dia: [{ faturado: total }], por_canal: Object.entries(canais).map(([canal, faturado]) => ({ canal, faturado })) });
    expect(salesDrops(w(90, { Site: 20, Loja: 70 }), w(400, { Site: 200, Loja: 196, Mini: 4 })).map((d) => [d.key, d.pct])).toEqual([["canal:Site", 60]]);
    expect(salesDrops(w(0, {}), w(0, {}))).toEqual([]);
  });
  it("não repete aviso dentro do intervalo", () => {
    const r = coolDown([{ key: "a" }, { key: "b" }, { key: "c" }], { a: "2026-12-20T12:00:00Z", b: "2026-12-01T12:00:00Z" }, now, 5);
    expect(r.fresh.map((x) => x.key)).toEqual(["b", "c"]);
  });
  it("lê reclamações do retrato e proposta grande parada", () => {
    expect(listComplaints([{ company_name: "X", complaints: [{ id: "1", titulo: "Atraso" }, { id: "1", titulo: "Atraso" }] }, { company_name: "X", complaints: null }])).toHaveLength(1);
    const o = [...Array(12)].map((_, i) => ({ id: i, status: i === 11 ? "sent" : "paid", total_value: i === 11 ? 900 : 100, created_at: "2026-12-20T12:00:00Z", customer_name: "C", seller_name: null }));
    expect(bigStalled(o, now)).toMatchObject([{ key: "11", value: 900, days: 2 }]);
    expect(bigStalled(o.slice(5), now)).toEqual([]);
  });
});

describe("diagnóstico do banco", () => {
  it("separa estrutura ausente de falta de permissão", () => {
    expect(readProbe({ code: "42703" })).toBe("ausente"); expect(readProbe({ code: "PGRST205" })).toBe("ausente");
    expect(readProbe({ code: "42501" })).toBe("ok"); expect(readProbe({ message: "timeout" })).toBe("indefinido"); expect(readProbe(null)).toBe("ok");
  });
  it("aponta sempre para um arquivo que existe", async () => {
    const { existsSync } = await import("node:fs");
    expect(DB_REQUIREMENTS.filter((q) => !existsSync(q.doc)).map((q) => q.doc)).toEqual([]);
  });
});
