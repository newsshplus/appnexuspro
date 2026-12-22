import { describe, expect, it } from "vitest";
import { abVariant, joinAb, messageFor, splitAb } from "../../../supabase/functions/_shared/broadcast-ab";
import { extractCnpjs } from "../../../supabase/functions/_shared/cnpj";
import { broadcastResult } from "./broadcastResult";
import { idleStock } from "./idleStock";
import { doneUntil, loadDone, saveDone } from "./briefingDone";
import { dropReason, type AbcRow } from "./abc";

const phones = Array.from({ length: 400 }, (_, i) => `119${80000000 + i * 37}`);
describe("teste A/B do disparo", () => {
  it("divide perto da metade e dá a mesma versão com ou sem 55", () => {
    const a = phones.filter((p) => abVariant(p) === "A").length;
    expect(a).toBeGreaterThan(160); expect(a).toBeLessThan(240);
    expect(phones.every((p) => abVariant(p) === abVariant(`55${p}`))).toBe(true);
  });
  it("campanha antiga, sem versão B, continua igual", () => {
    expect(splitAb("Olá {nome}!\nTudo bem?")).toEqual({ a: "Olá {nome}!\nTudo bem?", b: null });
    expect(phones.every((p) => messageFor(joinAb("oi", "  "), p) === "oi")).toBe(true);
    expect(new Set(phones.map((p) => messageFor(joinAb("oi", "olá"), p)))).toEqual(new Set(["oi", "olá"]));
  });
  it("aponta a vencedora, separa pedido de saída e ignora venda fora do prazo", () => {
    const sent_at = "2026-12-01T12:00:00Z", rec = phones.map((phone) => ({ phone, sent_at })), A = phones.filter((p) => abVariant(p) === "A"), B = phones.filter((p) => abVariant(p) === "B");
    const at = "2026-12-02T12:00:00Z", rep = [...A.slice(0, 80), ...B.slice(0, 10)].map((p) => ({ phone: `55${p}`, at, content: "quero" }));
    const r = broadcastResult(rec, [...rep, { phone: B[20], at, content: "SAIR" }, { phone: B[21], at: "2026-12-10T12:00:00Z", content: "oi" }],
      [{ customer_phone: A[0], created_at: "2026-12-05", status: "paid", total_value: 100 }, { customer_phone: A[1], created_at: "2026-12-30", status: "paid", total_value: 900 }, { customer_phone: A[2], created_at: "2026-12-05", status: "sent", total_value: 5 }], true);
    expect(r.winner).toBe("A"); expect(r.b).toMatchObject({ replied: 10, optOut: 1, buyers: 0 }); expect(r.a).toMatchObject({ replied: 80, buyers: 1, value: 100 });
    expect(broadcastResult(rec.slice(0, 20), rep, [], true).winner).toBeNull();
  });
});

it("estoque parado deixa fora o que vendeu, chegou agora ou acabou, e lista interessados sem repetir", () => {
  const s = (sku: string, qty: number) => ({ sku, qty, product_name: `P ${sku}` });
  const cart = (phone: string, updated_at: string) => ({ customer_name: "Ana", phone, updated_at, items: [{ sku: "A" }] });
  const r = idleStock({ stock: [s("A", 2), s("B", 5), s("C", 3), s("D", 0), s("E", 9)], sold: [{ sku: "B", quantidade: 1 }], recent: new Set(["C"]),
    prices: [{ product_id: "A", price: 100, sale_price: 80, title: null }], carts: [cart("11999998888", "2026-10-01"), cart("5511999998888", "2026-11-01"), cart("123", "2026-11-01")] });
  expect(r.map((x) => [x.sku, x.value])).toEqual([["A", 160], ["E", 0]]);
  expect(r[0].interested).toEqual([{ name: "Ana", phone: "11999998888", at: "2026-11-01" }]);
});

it("briefing: feito volta amanhã, recompra em 15 dias, e o vencido é descartado", () => {
  const now = new Date(2026, 11, 22, 15);
  expect(doneUntil("prop-1", now)).toBe(new Date(2026, 11, 23).getTime());
  expect(doneUntil("re-Ana", now) - now.getTime()).toBe(15 * 86400000);
  saveDone("u", { a: 10, b: 30 }); expect(loadDone("u", 20)).toEqual({ b: 30 });
});

it("motivo da queda segue os indícios e não inventa", () => {
  const r = (o: Partial<AbcRow>): AbcRow => ({ sku: "A", name: "", qty: 5, share: 1, cum: 1, cls: "A", prevQty: 10, trendPct: -50, stock: 50, coverDays: 90, flags: [], ...o });
  const p = { ours: 100, best: 80, store: "Loja X" };
  expect(dropReason(r({ stock: 0 }), p, null)).toBe("Está sem estoque");
  expect(dropReason(r({}), p, null)).toBe("Loja X vende 20% mais barato");
  expect(dropReason(r({}), undefined, -45)).toBe("Acompanha a queda geral");
  expect(dropReason(r({}), undefined, 5)).toContain("Sem motivo nos dados");
  expect(dropReason(r({ trendPct: -10 }), p, null)).toBeNull(); expect(dropReason(r({ prevQty: 2 }), p, null)).toBeNull();
});

it("lê CNPJs de texto livre, sem repetir nem aceitar inválido", () => {
  expect(extractCnpjs("BB 00.000.000/0001-91; 00000000000191\nerrado 11.111.111/1111-11, Petro 33.000.167/0001-01 tel 11999998888")).toEqual(["00000000000191", "33000167000101"]);
});
