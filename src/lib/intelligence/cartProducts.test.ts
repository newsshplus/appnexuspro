import { describe, expect, it, vi } from "vitest";
import { nextStock, returnedBy, trackStock } from "../../../supabase/functions/_shared/back-stock";
import { buildRecovery, emailFor } from "../../../supabase/functions/_shared/recovery";
import { must, soft } from "@/pages/intelligence/shared";
import { cartRecoveryMessage } from "./messages";
import { cartNews, leadNews, newsText, stuckProducts, type CartLite, type SiteSale } from "./cartProducts";

const now = Date.parse("2026-12-23T15:00:00Z"), ago = (d: number) => new Date(now - d * 86_400_000).toISOString();
const cart = (id: string, sku: string, x: Partial<CartLite> = {}): CartLite => ({ id, customer_email: `${id}@x.com`, items: [{ sku, name: `Produto ${sku}`, price: 100, qty: 1 }], updated_at: ago(5), recovered_at: null, ...x });
const sale = (n: number, sku: string, x: Partial<SiteSale> = {}): SiteSale => ({ customer_email: `v${n}@x.com`, order_date: ago(4), source_platform: null, magento_order_items: [{ sku }], ...x });
const many = <T,>(n: number, f: (i: number) => T) => Array.from({ length: n }, (_, i) => f(i));
const cat = (price: [string, number][], qty: [string, number][]) => ({ price: new Map(price), qty: new Map(qty) });

describe("produtos parados no carrinho", () => {
  it("separa o que para mais que o normal, com a média da própria loja", () => {
    const carts = [...many(10, (i) => cart(`a${i}`, "ruim")), ...many(10, (i) => cart(`b${i}`, "bom"))], sales = [...many(1, (i) => sale(i, "RUIM")), ...many(30, (i) => sale(100 + i, "bom"))], r = stuckProducts(carts, sales, null, now);
    expect(r.list.map((p) => [p.sku, p.carts, p.bought, p.why])).toEqual([["RUIM", 10, 1, ["acima"]], ["BOM", 10, 30, []]]); expect(r.value).toBe(2000);
    expect(stuckProducts(carts, sales.slice(1), null, now).list[0].why).toEqual(["nao_vende"]);
  });
  it("não acusa ninguém com poucos casos, nem conta o mesmo cliente duas vezes", () => {
    const r = stuckProducts(many(4, (i) => cart(`a${i}`, "x")), [], null, now); expect([r.usual, r.list[0].why]).toEqual([null, []]);
    expect(stuckProducts(many(4, (i) => cart(`a${i}`, "x", { customer_email: "Um@x.com" })), [], null, now).list).toEqual([]);
  });
  it("ignora marketplace, carrinho comprado, do último dia e venda de antes do primeiro carrinho", () => {
    const carts = [...many(3, (i) => cart(`a${i}`, "x")), cart("pago", "x", { recovered_at: ago(1) }), cart("hoje", "x", { updated_at: ago(0.2) })];
    const r = stuckProducts(carts, [sale(1, "x"), sale(2, "x", { source_platform: "Mercado Livre" }), sale(3, "x", { order_date: ago(20) })], null, now); expect([r.list[0].carts, r.list[0].bought, r.carts]).toEqual([3, 1, 3]);
  });
  it("mostra falta de estoque e queda de preço mesmo em um carrinho só", () => {
    const r = stuckProducts([cart("a", "falta"), cart("b", "caiu"), cart("c", "igual"), cart("d", "semdado")], [], cat([["CAIU", 80], ["IGUAL", 99], ["FALTA", 50]], [["FALTA", 0], ["CAIU", 4], ["IGUAL", 9]]), now);
    expect(r.list.map((p) => [p.sku, p.why, p.price])).toEqual([["FALTA", ["sem_estoque"], [100, 50]], ["CAIU", ["preco_caiu"], [100, 80]]]);
  });
  it("diz ao cliente só o que mudou de verdade", () => {
    const site = { ...cat([["CAIU", 80], ["IGUAL", 99], ["ENCOMENDA", 100]], [["FALTA", 0], ["CAIU", 4], ["ENCOMENDA", 0]]), sells: new Set(["ENCOMENDA"]) }, it = (sku: string) => ({ sku, name: sku, price: 100, qty: 1 });
    const n = cartNews([it("caiu"), it("caiu"), it("falta"), it("igual"), it("encomenda"), it("semdado")], site); expect(n).toEqual({ out: ["falta"], drops: [{ name: "caiu", was: 100, now: 80 }], back: [] });
    expect(newsText(n).replace(/\s/g, " ")).toBe("Boa notícia: desde que você montou o carrinho, o preço baixou. caiu: de R$ 100,00 por R$ 80,00. No momento, falta está sem estoque. Posso avisar quando voltar ou indicar um parecido.");
    expect(newsText(cartNews([it("caiu")], null))).toBe(""); expect(cartRecoveryMessage({ name: "Ana", items: [{ name: "X" }] })).not.toMatch(/condição especial/); expect(cartRecoveryMessage({ template: "Oi {{name}}", name: "Ana", news: "Baixou." })).toBe("Oi Ana Baixou.");
  });
  it("percebe a volta do estoque uma vez e só para carrinho de antes da volta", () => {
    const inCarts = new Set(["A", "B", "C"]), s = (a: number, b: number) => new Map([["A", { qty: a, sells: false }], ["B", { qty: b, sells: true }]]), first = nextStock({ out: {}, back: {} }, inCarts, s(0, 0), now);
    expect(first).toEqual({ next: { out: { A: "2026-12-23" }, back: {} }, returned: [] });
    const unread = nextStock(first.next, inCarts, new Map(), now); expect(unread.next).toEqual(first.next);
    const ret = nextStock(first.next, inCarts, s(5, 0), now + 86_400_000); expect(ret).toEqual({ next: { out: {}, back: { A: "2026-12-24" } }, returned: ["A"] });
    expect(nextStock(ret.next, inCarts, s(5, 0), now + 2 * 86_400_000).returned).toEqual([]); expect(nextStock(ret.next, inCarts, s(0, 0), now + 2 * 86_400_000).next.back).toEqual({}); expect(nextStock(ret.next, inCarts, s(5, 0), now + 20 * 86_400_000).next.back).toEqual({});
    const site = cat([], [["A", 5]]), it = [{ sku: "a", name: "Mesa", price: 10 }]; expect(newsText(cartNews(it, site, ret.next.back, "2026-12-20T12:00:00Z"))).toBe("Mesa voltou ao estoque."); expect(cartNews(it, site, ret.next.back, "2026-12-26T12:00:00Z").back).toEqual([]);
    const c = (id: string | null, sku: string) => ({ items: [{ sku, name: "Mesa" }], updated_at: "", assigned_seller_id: id }); expect([...returnedBy([c("ana", "a"), c("ana", "A"), c("bia", "z"), c(null, "a")], ["A"])]).toEqual([["ana", { carts: 2, names: ["Mesa"] }], ["", { carts: 1, names: ["Mesa"] }]]);
  });
  it("grava a falta e, na volta, avisa uma vez quem atende", async () => {
    const t: Record<string, any[]> = { system_settings: [], user_roles: [{ user_id: "chefe", role: "admin" }], magento_inventory: [{ sku: "a", qty: 0, is_in_stock: false }], abandoned_carts: [{ id: "1", source_type: "quote", items: [{ sku: "a", name: "Mesa" }], updated_at: ago(3), assigned_seller_id: "ana", recovered_at: null }, { id: "2", source_type: "quote", items: [{ sku: "a", name: "Mesa" }], updated_at: ago(3), assigned_seller_id: null, recovered_at: null }] }, sent: any[] = [];
    const sb = { from: (n: string) => { let rows = t[n] || []; const q: any = { select: () => q, order: () => q, limit: () => q, gte: () => q, range: () => q, eq: (k: string, v: any) => { rows = rows.filter((r) => r[k] === v); return q; }, is: () => q, in: (k: string, v: any[]) => { rows = rows.filter((r) => v.includes(r[k])); return q; }, single: () => q, upsert: (v: any) => { t[n] = [v]; return q; }, insert: (v: any) => { sent.push(v); return q; }, then: (ok: any) => ok({ data: n === "notifications" ? { id: "n" } : rows, error: null }) }; return q; } };
    expect(await trackStock(sb, now)).toBe(0); expect(JSON.parse(t.system_settings[0].value).out).toEqual({ A: "2026-12-23" });
    t.magento_inventory[0] = { sku: "a", qty: 6, is_in_stock: true }; expect(await trackStock(sb, now)).toBe(1); expect(sent.filter((x) => x.user_id).map((x) => x.user_id)).toEqual(["ana", "chefe"]); expect(sent[0].message).toBe("1 carrinho aberto tem produto que voltou ao estoque: Mesa. Avise os clientes em Vendas > Inteligência > Carrinhos prioritários.");
    expect(await trackStock(sb, now)).toBe(0); expect(sent).toHaveLength(4); expect(JSON.stringify(t.system_settings)).not.toMatch(/ana|@/);
  });
  it("leva a novidade do carrinho para a lista de recuperação e o e-mail", async () => {
    const day = (n: number) => new Date(now - n * 86_400_000).toISOString(), site = cat([["A", 80]], [["A", 5], ["B", 0]]);
    const l = buildRecovery([], [{ source: "carrinho", name: "Ana Lima", email: "a@x.com", phone: "", date: day(2), value: 300, items: [{ sku: "a", name: "Mesa", price: 100 }, { sku: "b", name: "Broca", price: 9 }] }, { source: "orcamento", name: "Rui", email: "r@x.com", phone: "", date: day(2), value: 300, items: [{ sku: "a", name: "Mesa", price: 100 }] }], new Date(now)).leads, cart = l.find((x) => x.source === "carrinho")!, quote = l.find((x) => x.source === "orcamento")!;
    expect(leadNews(cart, site)).toEqual({ out: ["Broca"], drops: [{ name: "Mesa", was: 100, now: 80 }], back: [] }); expect(newsText(leadNews(quote, site))).toBe(""); expect(quote.items).toBeUndefined();
    expect(emailFor(cart, "Bia", "", newsText(leadNews(cart, site))).body).toContain("o preço baixou"); expect(emailFor(cart, "Bia").body).not.toContain("preço baixou");
  });
  it("leitura que falha não vira lista vazia calada", async () => {
    await expect(must(Promise.resolve({ data: null, error: new Error("x") }))).rejects.toThrow("x"); expect(await must(Promise.resolve({ data: [1], error: null }))).toEqual([1]);
    const parts: string[] = [], log = vi.spyOn(console, "error").mockImplementation(() => {}); expect(await soft(parts, "estoque", Promise.reject(new Error("x")))).toEqual([]); expect(await soft(parts, "preços", Promise.resolve([2]))).toEqual([2]); expect(parts).toEqual(["estoque"]); log.mockRestore();
  });
});
