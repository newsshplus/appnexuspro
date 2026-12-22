import { describe, expect, it } from "vitest";
import { backtest, buildRecovery, buyersOf, chance, contactDetails, cutsUntil, dayOf, emailFor, leadCode, learn, mailto, momentOf, offerFor, outcomes, outlook, readContact, resting, type OpenDeal, type Purchase } from "../../../supabase/functions/_shared/recovery";

import { alertsFor } from "../../../supabase/functions/_shared/recovery-alert";
import { loadDeals } from "../../../supabase/functions/_shared/recovery-data";

import { contactShare, fillContacts } from "../../../supabase/functions/_shared/sales-contact";

const now = new Date("2026-12-20T12:00:00Z"), today = dayOf(now.toISOString());
const iso = (d: number) => new Date(d * 86400000).toISOString().slice(0, 10);
let seed = 7; const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
/** Carteira simulada: metade compra a cada ~40 dias, metade comprou uma vez e raramente volta. */
function world(n = 400): Purchase[] {
  seed = 7; const rows: Purchase[] = [];
  const buy = (i: number, d: number, value: number) => rows.push({ key: `c${i}@x.com`, name: `Cliente ${i}`, phone: "", email: `c${i}@x.com`, date: iso(d), value, seller: "Ana" });
  for (let i = 0; i < n; i++) {
    let d = today - 700 + Math.floor(rnd() * 500);
    if (i % 2) { for (; d <= today; d += 25 + Math.floor(rnd() * 30)) buy(i, d, 100 + rnd() * 100); }
    else { buy(i, d, 200); if (rnd() < 0.1) buy(i, Math.min(today, d + 20 + Math.floor(rnd() * 200)), 200); }
  }
  return rows;
}
describe("recuperação de vendas", () => {
  const rows = world(), map = buyersOf(rows), buyers = [...map.values()], first = Math.min(...buyers.map((b) => b.days[0]));
  it("não usa o futuro na foto do passado", () => {
    const b = buyersOf([{ ...rows[0], key: "k", date: "2026-01-01", value: 10 }, { ...rows[0], key: "k", date: "2026-03-01", value: 999 }]).get("k")!;
    expect(momentOf(b, dayOf("2026-02-01"))).toMatchObject({ group: "1", since: 31, ticket: 10 });
    expect(momentOf(b, dayOf("2025-12-01"))).toBeNull();
    expect(cutsUntil(today - 30, first).every((c) => c + 30 <= today)).toBe(true);
  });
  it("aprende quem volta e acerta nos meses já fechados", () => {
    const m = learn(buyers, cutsUntil(today - 30, first));
    const p = (i: number) => chance(m, momentOf(map.get(`c${i}@x.com`)!, today)!);
    expect(p(1)).toBeGreaterThan(0.4);
    const once = buyers.find((b) => b.days.length === 1 && today - b.days[0] > 240 && today - b.days[0] < 500)!;
    expect(chance(m, momentOf(once, today)!)).toBeLessThan(0.1);
    const t = backtest(buyers, today, first)!;
    expect(t.months).toBe(3); expect(t.errorPct).toBeLessThan(15); expect(t.topShare).toBeGreaterThan(30);
  });
  it("histórico curto não vira previsão", () => {
    const r = buildRecovery(rows.slice(0, 5), [], now);
    expect(r.enough).toBe(false); expect(r.leads).toHaveLength(0); expect(r.future.expected).toBe(0);
  });
  it("negócio aberto: chance pelos casos parecidos, sai da lista quem já comprou", () => {
    const deals: OpenDeal[] = Array.from({ length: 80 }, (_, i) => ({ source: "carrinho", email: `c${i * 2}@x.com`, phone: "", name: "", date: iso(today - 100), value: 50 }));
    deals.push({ source: "carrinho", email: "Novo@x.com", phone: "", name: "Bia Souza", date: iso(today - 2), value: 900, what: "Furadeira" });
    const paid = { ...rows[0], key: "pagou@x.com", email: "pagou@x.com", date: iso(today - 1) };
    deals.push({ source: "carrinho", email: "pagou@x.com", phone: "", name: "Pago", date: iso(today - 3), value: 900 });
    const r = buildRecovery([...rows, paid], deals, now);
    const lead = r.leads.find((l) => l.key === "novo@x.com")!;
    expect(lead).toMatchObject({ source: "carrinho", name: "Bia Souza", since: 2, base: expect.any(Number) }); expect(lead.p).toBeLessThan(0.3); expect(lead.base).toBeGreaterThan(30);
    expect(r.leads.some((l) => l.key === "pagou@x.com" && l.source === "carrinho")).toBe(false);
    expect(new Set(r.leads.map((l) => l.key)).size).toBe(r.leads.length);
    const few = buildRecovery(rows, deals.slice(-2), now).leads.find((l) => l.key === "novo@x.com")!;
    expect(few.p).toBe(0); expect(few.base).toBe(0);
  });
  it("mede o que o contato trouxe", () => {
    const l = buildRecovery(rows, [], now).leads[0], b = map.get(l.key)!, last = b.days[b.days.length - 1];
    const row = (d: number, how: "email" | "sem_interesse" = "email") => readContact({ details: contactDetails(l, how), created_at: `${iso(d)}T10:00:00Z` })!;
    expect(contactDetails(l, "email")).not.toContain("@"); expect(row(today).code).toBe(leadCode(l.key));
    const o = outcomes([row(last - 5), row(last - 2)], rows, now);
    expect(o).toMatchObject({ contacted: 1, bought: 1 }); expect(o.revenue).toBeGreaterThan(0);
    expect(outcomes([row(today)], rows, now).closed).toBe(0);
    expect(resting([row(today - 14)], now).size).toBe(1); expect(resting([row(today - 16)], now).size).toBe(0); expect(resting([row(today - 60, "sem_interesse")], now).size).toBe(1);
    expect(readContact({ details: "texto", created_at: "2026-01-01" })).toBeNull();
  });
  it("e-mail pronto, sem promessa de frete grátis", () => {
    const l = { ...buildRecovery(rows, [], now).leads[0], source: "carrinho" as const, name: "BIA souza", what: "2x Broca & Bucha", email: "bia+1@x.com" };
    const m = emailFor(l, "Ana"), link = mailto(l.email, m);
    expect(m.body).toContain("Olá, Bia!"); expect(m.body).not.toMatch(/gr[aá]tis/i); expect(link.startsWith("mailto:bia%2B1@x.com?subject=")).toBe(true); expect(link).toContain("Broca%20%26%20Bucha");
  });
  it("avisa só o dono do cliente, sem dado pessoal, e respeita quem já foi contatado", () => {
    const leads = buildRecovery(rows, [], now).leads, sellers = [{ user_id: "u1", seller_name: "ANA" }, { user_id: "u2", seller_name: "Beto" }];
    const a = alertsFor(leads, [], sellers, now);
    expect(a).toHaveLength(1); expect(a[0].user_id).toBe("u1"); expect(a[0].message).toContain("5 clientes seus"); expect(a[0].message).not.toMatch(/Cliente \d|@/);
    const all = leads.map((l) => readContact({ details: contactDetails(l, "ligacao"), created_at: `${iso(today)}T10:00:00Z` })!);
    expect(alertsFor(leads, all, sellers, now)).toHaveLength(0);
  });
  it("carrinho pago, marketplace e falha de leitura", async () => {
    const data: Record<string, any> = {
      abandoned_carts: [{ customer_email: "a@x.com", total_value: 100, updated_at: iso(today - 1), recovered_at: iso(today) }, { customer_email: "b@x.com", customer_name: "Bia", total_value: 100, updated_at: iso(today - 1), items: [{ qty: 2, name: "Broca" }] }, { customer_email: "z@mail.mercadolivre.com", total_value: 9, updated_at: iso(today - 1) }],
      magento_orders: [{ increment_id: "3", customer_email: "pago@x.com", total_amount: 70, order_date: iso(today - 3) }, { increment_id: "1", customer_email: "ml@x.com", total_amount: 50, order_date: iso(today - 1), shipping_method: "mercadolivre" }, { increment_id: "2", customer_email: "a@x.com", total_amount: 50, order_date: iso(today - 2) }],
    };
    const sb = { from: (t: string) => { let paid = false; const q: any = new Proxy({}, { get: (_, k) => (k === "not" ? () => { paid = true; return q; } : k === "range" && paid ? async () => ({ data: [{ customer_email: "pago@x.com", order_date: iso(today) }], error: null }) : k === "range" ? async () => (data[t] ? { data: data[t], error: null } : { data: null, error: { message: "x" } }) : () => q) }); return q; } };
    const { deals, failed } = await loadDeals(sb, now.getTime());
    expect(failed).toEqual(["orçamentos"]); expect(deals).toHaveLength(6);
    const r = buildRecovery([], deals, now).leads;
    expect(r.map((l) => l.key)).toEqual(["b@x.com"]); expect(r[0].what).toBe("2x Broca");
  });
  it("traz o contato do pedido do Magento sem misturar clientes", () => {
    const r = (o: any) => ({ email: "", phone: "", name: "", ref: "", client: "", city: "Joinville", state: "SC", ...o });
    const out = fillContacts([
      r({ ref: "1234", name: "Bia Souza" }), r({ name: "BIA SOUZA" }), r({ name: "Bia Souza", city: "Itajaí" }), r({ ref: "77", name: "Lia ML" }), r({ ref: "9", name: "Ivo Reis", email: "ja@x.com" }), r({ name: "Bia" }),
      r({ ref: "50", name: "Ana Lima" }), r({ ref: "51", name: "Ana Lima" }), r({ name: "Ana Lima" }),
    ], [
      { increment_id: "000001234", customer_email: "Bia@X.com", customer_phone: "(47) 98888-7777" }, { increment_id: "77", customer_email: "p@mail.com", shipping_method: "mercadolivre" }, { increment_id: "9", customer_email: "outro@x.com" },
      { increment_id: "50", customer_email: "a1@x.com" }, { increment_id: "51", customer_email: "a2@x.com" },
    ]);
    expect(out.map((x) => x.email)).toEqual(["bia@x.com", "bia@x.com", "", "", "ja@x.com", "", "a1@x.com", "a2@x.com", ""]);
    expect(out[0].phone).toBe("47988887777"); expect(Math.round(contactShare(out))).toBe(56);
  });
  it("cliente sem vendedor vinculado avisa o gestor", () => {
    const leads = buildRecovery(rows, [], now).leads, a = alertsFor(leads, [], [], now, ["adm"]);
    expect(a).toHaveLength(1); expect(a[0]).toMatchObject({ user_id: "adm" }); expect(a[0].message).toContain("sem vendedor vinculado");
  });
  it("30, 60 e 90 dias crescem e cada prazo é testado", () => {
    const o = outlook(rows, now);
    expect(o.terms.map((t) => t.days)).toEqual([30, 60, 90]);
    expect(o.terms[1].expected).toBeGreaterThan(o.terms[0].expected * 1.4); expect(o.terms[2].expected).toBeGreaterThan(o.terms[1].expected);
    for (const t of o.terms) expect(t.errorPct!).toBeLessThan(20);
    expect(o.sellers.reduce((a, s) => a + s.expected, 0)).toBeCloseTo(o.terms[0].expected, 4);
    expect(outlook(rows.slice(0, 5), now).terms).toHaveLength(0);
  });
  it("sugere o par real, não a coincidência nem o que já está no pedido", () => {
    const pr = (sku: string, sku_par: string, pedidos: number, total_pedidos = 1000) => ({ sku, nome: sku, sku_par, nome_par: sku_par, pedidos, pedidos_sku: 20, pedidos_par: 40, total_pedidos });
    expect(offerFor([pr("A", "B", 10), pr("A", "C", 5)], ["a"])).toMatchObject({ name: "B", pct: 50 });
    expect(offerFor([pr("A", "B", 10)], ["B"])).toMatchObject({ name: "A", pct: 25 });
    expect(offerFor([pr("A", "B", 10)], ["A", "B"])).toBeNull(); expect(offerFor([pr("A", "B", 2)], ["A"])).toBeNull(); expect(offerFor([pr("A", "B", 5, 100)], ["A"])).toBeNull();
  });
  it("motivo define quando volta; repasse não conta como contato", () => {
    const l = buildRecovery(rows, [], now).leads[0];
    const c = (how: any, d: number, r?: any) => readContact({ details: contactDetails(l, how, r), created_at: `${iso(today - d)}T10:00:00Z` })!;
    expect(resting([c("sem_interesse", 31, "depois")], now).size).toBe(0); expect(resting([c("sem_interesse", 31, "preco")], now).size).toBe(1); expect(resting([c("sem_interesse", 200, "contato_errado")], now).size).toBe(1);
    expect(outcomes([c("repassado", 40)], rows, now).contacted).toBe(0);
    expect(emailFor(l, "Ana", "Broca SDS").body).toContain("também costuma levar: Broca SDS");
  });
});
