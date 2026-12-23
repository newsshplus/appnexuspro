import { describe, expect, it } from "vitest";
import { loadCartOwners, ownerForCart } from "../../../supabase/functions/_shared/cart-owner";
import { contactDetails, readContact, splitLeads, type Lead } from "../../../supabase/functions/_shared/recovery";
import { awayAlerts, backAlerts, careOf, leavingAlert, sendRecoveryAlerts, WEEK_TITLE } from "../../../supabase/functions/_shared/recovery-alert";
import { coverDay, coverDone } from "../../../supabase/functions/_shared/cover-day";
import { backToday, brDay, parseRotation } from "../../../supabase/functions/_shared/rotation";
import { recoveryFor } from "../../../supabase/functions/_shared/recovery-mine";

const now = new Date("2026-12-21T12:00:00Z"), DAY = 86_400_000; // segunda-feira
const iso = (ago: number) => new Date(now.getTime() - ago * DAY).toISOString();
/** Banco falso que aplica os filtros usados aqui e respeita range/limit. */
function bank(db: Record<string, any[]>) {
  const writes: [string, any][] = [];
  const from = (t: string) => {
    let rows = db[t] || [], one = false, ins = false; const q: any = {};
    const f = (fn: (r: any) => boolean) => { rows = rows.filter(fn); return q; };
    Object.assign(q, {
      select: () => q, neq: () => q, limit: (n: number) => { rows = rows.slice(0, n); return q; }, order: () => q,
      eq: (k: string, v: any) => f((r) => r[k] === v), in: (k: string, v: any[]) => f((r) => v.includes(r[k])), gte: (k: string, v: any) => f((r) => String(r[k]) >= String(v)),
      not: (k: string, op: string, v: any) => f((r) => (op === "is" ? r[k] != null : !String(v).replace(/[()]/g, "").split(",").includes(r[k]))), ilike: (k: string, v: string) => f((r) => String(r[k]).toLowerCase() === v.replace(/\\/g, "").toLowerCase()),
      range: (a: number, b: number) => { rows = rows.slice(a, b + 1); return q; }, single: () => { one = true; return q; },
      insert: (v: any) => { ins = true; writes.push([t, v]); return q; },
      then: (ok: any) => ok({ data: ins ? { id: `n${writes.length}` } : one ? rows[0] : rows, error: null }),
    });
    return q;
  };
  return { from, writes } as any;
}
const lead = (key: string, seller: string, value: number, sellerId?: string): Lead => ({ key, seller, sellerId, value, expected: value / 2, p: 0.5, source: "ritmo", name: key, phone: "", email: key, product: "", what: "", skus: [], since: 30, rhythm: 20, orders: 3, base: 50 });

describe("vendedores e recuperação", () => {
  it("carrinho vai para quem já atende; cliente novo, para quem recebeu menos", async () => {
    const sb = bank({
      user_roles: [{ user_id: "ana", role: "user" }, { user_id: "bia", role: "user" }, { user_id: "chefe", role: "admin" }], seller_assignments: [{ user_id: "ana", seller_name: "ANA" }, { user_id: "bia", seller_name: "Bia" }, { user_id: "chefe", seller_name: "x@x.com" }],
      abandoned_carts: [1, 2, 3].map(() => ({ assigned_seller_id: "bia", updated_at: iso(2) })),
      magento_orders: [{ increment_id: "000000123", customer_email: "Cliente_1@x.com" }], sales_orders: [{ requisicao_parceiro: "123", vendedora: "BIA " }],
    });
    const o = await loadCartOwners(sb, now.getTime());
    expect(await ownerForCart(sb, o, "cliente_1@x.com")).toBe("bia");
    for (let i = 0; i < 8; i++) expect(["ana", "bia"]).toContain(await ownerForCart(sb, o, i ? "novo@x.com" : ""));
    expect(await ownerForCart(sb, { sellers: [], load: new Map(), pool: [] }, "a@x.com")).toBeNull();
  });
  it("reparte por valor e respeita o limite por pessoa", () => {
    const s = splitLeads([100, 90, 20, 10, 5].map((v, i) => lead(`c${i}`, "", v)), [{ user_id: "a" }, { user_id: "b" }], 2);
    expect(s.map((x) => x.leads.map((l) => l.value))).toEqual([[100, 10], [90, 20]]);
    expect(splitLeads([lead("c", "", 1)], [], 5)).toEqual([]);
  });

  const S = [{ user_id: "ana", seller_name: "Ana" }, { user_id: "bia", seller_name: "BIA" }];
  const sales: any[] = [], orders: any[] = []; let seed = 7; const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  for (let i = 0; i < 400; i++) for (let d = 100 + Math.floor(rnd() * 600); d >= 0; d -= 25 + Math.floor(rnd() * 40)) {
    const id = String(sales.length + 1);
    sales.push({ id, requisicao_parceiro: id, data_pedido: iso(d).slice(0, 10), nome_cliente: `C ${i}`, vendedora: i < 40 ? "Bia" : "Ana", valor_faturavel: 100, is_faturavel: true });
    orders.push({ id, increment_id: id.padStart(9, "0"), customer_email: `c${i}@x.com`, order_date: iso(d + 1), status: "complete" });
  }
  sales.sort((a, b) => b.data_pedido.localeCompare(a.data_pedido));
  const db = () => ({ seller_assignments: S, sales_orders: sales, magento_orders: orders, activity_logs: [] as any[], user_roles: [{ user_id: "chefe", role: "admin" }] });
  it("vendedor com poucos clientes tem previsão e recebe só o que é dele", async () => {
    const r = (await recoveryFor(bank(db()), "bia", now))!, a = (await recoveryFor(bank(db()), "ana", now))!;
    expect(r.enough).toBe(true); expect(r.leads.length).toBeGreaterThan(0); expect(r.leads.every((l) => l.seller === "Bia")).toBe(true);
    expect(r.future.people).toBe(40); expect(a.future.people).toBe(360); expect(r.outlook.terms).toHaveLength(3);
    expect(r.test!.real).toBeLessThan(a.test!.real / 5); expect(r.outlook.sellers).toEqual([]);
    expect(await recoveryFor(bank(db()), "estranho", now)).toBeNull();
    const d = db(); d.activity_logs = [{ id: 1, user_id: "ana", action: "recuperacao_venda", created_at: iso(1), details: contactDetails(r.leads[0], "ligacao") }];
    const later = (await recoveryFor(bank(d), "bia", now))!;
    expect(later.leads).toHaveLength(r.leads.length - 1); expect(later.result.contacted).toBe(0);
  });
  it("mostra quem parou de contatar e fecha a semana só para o gestor", async () => {
    const d = db(); d.activity_logs = [{ id: 1, user_id: "ana", action: "recuperacao_venda", created_at: iso(1), details: contactDetails(lead("z", "Ana", 10), "email") }];
    const c = careOf([lead("a", "Bia", 100), lead("b", "Ana", 10)], [], S, now); expect(c.map((x) => [x.name, x.open, x.week, x.last])).toEqual([["BIA", 1, 0, null], ["Ana", 1, 0, null]]);
    const sb = bank(d); await sendRecoveryAlerts(sb, now);
    const week = sb.writes.filter(([t, v]: any) => t === "notifications" && v.title === WEEK_TITLE);
    expect(week).toHaveLength(1); expect(week[0][1].message).toMatch(/^1 contato feito nos últimos 7 dias\. Do único cliente contatado.*Sem nenhum contato na semana: BIA \(\d+ esperando\)/);
    const tue = bank(d); await sendRecoveryAlerts(tue, new Date(now.getTime() + DAY)); expect(tue.writes.some(([, v]: any) => v.title === WEEK_TITLE)).toBe(false);
  });
  it("quem cobre vê os clientes do ausente, marcados, só durante a ausência", async () => {
    const d = brDay(now.getTime()), set = (away: any) => ({ ...db(), user_roles: [{ user_id: "ana", role: "user" }, { user_id: "bia", role: "user" }], system_settings: [{ key: "sales_rotation", value: JSON.stringify({ away }) }] });
    const own = (await recoveryFor(bank(set({})), "ana", now))!, r = (await recoveryFor(bank(set({ bia: { from: d, to: d, cover: "ana" } })), "ana", now))!, extra = r.leads.filter((l: Lead) => l.cover);
    expect(extra.length).toBeGreaterThan(0); expect(extra.every((l: Lead) => l.cover === "BIA" && l.seller === "Bia")).toBe(true); expect(r.leads.length - extra.length).toBe(own.leads.length); expect(r.outlook).toEqual(own.outlook);
    for (const away of [{ bia: { from: "2020-01-01", to: "2020-01-02", cover: "ana" } }, { bia: { from: d, to: d, cover: "ana" }, ana: { from: d, to: d } }, { bia: { from: d, to: d } }]) expect((await recoveryFor(bank(set(away)), "ana", now))!.leads.some((l: Lead) => l.cover)).toBe(false);
  });
  it("avisos de ausência: quem cobre, gestor e véspera sem cobertura", () => {
    const t = Date.parse("2026-12-23T12:00:00Z"), care = [{ user_id: "bia", name: "BIA", open: 3, expected: 1, week: 0, last: null }], rot = (away: any) => parseRotation(JSON.stringify({ away }));
    const a = awayAlerts(care, S, rot({ bia: { from: "2026-12-20", to: "2026-12-30", cover: "ana" } }), new Map([["bia", 1]]), ["chefe"], t);
    expect(a.map((x) => x.user_id)).toEqual(["ana", "chefe"]); expect(a[0].message).toContain("3 clientes esperando contato e 1 conversa do WhatsApp com mensagem não lida"); expect(a[1].message).toContain("Ana está cobrindo.");
    expect(awayAlerts(care, S, rot({ bia: { from: "2026-12-20", to: "2026-12-30" } }), new Map(), ["chefe"], t).map((x) => x.message)[0]).toContain("Ninguém está cobrindo.");
    const v = (from: string, at = t, cover?: string) => leavingAlert(care, S, rot({ bia: { from, to: "2027-01-05", cover } }), ["chefe"], at).length;
    expect([v("2026-12-24"), v("2026-12-25"), v("2026-12-23"), v("2026-12-24", t, "ana"), v("2026-12-28", Date.parse("2026-12-26T12:00:00Z"))]).toEqual([1, 0, 0, 0, 1]);
  });
  it("dia de quem está ausente: só para quem cobre, e só conclui o que é do ausente", async () => {
    const d = brDay(now.getTime()), h = (n: number) => new Date(now.getTime() - n * 3_600_000).toISOString(), done: any[] = [];
    const base = (away: any) => ({ system_settings: [{ key: "sales_rotation", value: JSON.stringify({ away }) }], seller_assignments: S,
      crm_tasks: [{ id: "1", owner_user_id: "bia", status: "pending", due_at: h(30), title: "Retornar: X", contact_id: "c", crm_contacts: { full_name: "X", phone: "11", email: "" } }, { id: "2", owner_user_id: "bia", status: "pending", due_at: h(-72), title: "futuro" }, { id: "3", owner_user_id: "ana", status: "pending", due_at: h(30), title: "da Ana" }, { id: "4", owner_user_id: "bia", status: "done", due_at: h(30), title: "feito" }],
      nexuspro_telephony_call_sessions: [{ id: "p", assigned_user_id: "bia", direction: "inbound", status: "missed", remote_party: "11999990001", started_at: h(5) }, { id: "q", assigned_user_id: "bia", direction: "inbound", status: "missed", remote_party: "11999990002", started_at: h(5) }, { id: "r", status: "completed", remote_party: "+5511999990002", started_at: h(1) }],
      pdv_orders: [{ id: 9, seller_id: "bia", status: "sent", created_at: h(100), total_value: 50, customer_name: "Y" }, { id: 8, seller_id: "ana", status: "sent", created_at: h(100), total_value: 50 }] });
    const wrap = (db: any) => { const sb = bank(db), from = sb.from; sb.from = (t: string) => { const q = from(t); q.lt = (k: string, v: string) => { const all: any[] = []; q.then((r: any) => all.push(...r.data)); const keep = all.filter((r) => r[k] && r[k] < v); const c: any = { gte: () => c, order: () => c, limit: () => c, then: (ok: any) => Promise.resolve({ data: keep, error: null }).then(ok) }; return c; }; const neq = q.neq; q.neq = (k: string, v: any) => (t.startsWith("nexus") ? { order: () => ({ limit: async () => ({ data: (db[t] as any[]).filter((r) => r[k] !== v), error: null }) }) } : neq(k, v)); q.update = (v: any) => { done.push(v); return q; }; return q; }; return sb; };
    const on = { bia: { from: d, to: d, cover: "ana" } }, [c] = await coverDay(wrap(base(on)), "ana", now.getTime());
    expect([c.name, c.tasks.map((t) => t.id), c.calls.map((x) => x.phone), c.quotes.map((x) => x.id)]).toEqual(["BIA", ["1"], ["11999990001"], ["9"]]);
    expect(await coverDay(wrap(base({})), "ana", now.getTime())).toEqual([]); expect(await coverDay(wrap(base(on)), "outro", now.getTime())).toEqual([]);
    expect(await coverDone(wrap(base(on)), "ana", "1", now.getTime())).toBe(true); expect(await coverDone(wrap(base(on)), "ana", "3", now.getTime())).toBe(false); expect(await coverDone(wrap(base({})), "ana", "1", now.getTime())).toBe(false);
  });
  it("resumo da volta: só na primeira manhã, com o que a cobertura fez", () => {
    const rot = parseRotation(JSON.stringify({ away: { bia: { from: "2026-12-10", to: "2026-12-18" } } })), at = (d: string) => Date.parse(`${d}T12:00:00Z`);
    expect(["2026-12-18", "2026-12-19", "2026-12-20", "2026-12-21"].map((d) => backToday(rot, at(d)).length)).toEqual([0, 1, 0, 0]);
    const wk = parseRotation(JSON.stringify({ away: { bia: { from: "2026-12-10", to: "2026-12-19" } } })); expect(backToday(wk, at("2026-12-21"))).toEqual(["bia"]);
    const c = (key: string, day: string, cover?: string) => readContact({ user_id: "ana", created_at: `${day}T12:00:00Z`, details: contactDetails({ ...lead(key, "Bia", 10), cover }, "email") })!;
    const go = (l: any[], due = 0, done = 0) => backAlerts([], l, S, rot, new Map(), new Map([["bia", due]]), new Map([["bia", done]]), at("2026-12-19"));
    const [a] = go([c("x", "2026-12-12", "BIA"), c("x", "2026-12-13", "BIA"), c("y", "2026-12-12"), c("z", "2026-12-01", "BIA")], 2, 1);
    expect([a.user_id, a.message]).toEqual(["bia", "De 10/12 a 18/12: 1 cliente seu recebeu contato e 1 retorno foi concluído. Esperando você agora: 2 retornos marcados até hoje. Comece por Vendas > Meu dia."]); expect(go([])).toEqual([]);
  });
});
