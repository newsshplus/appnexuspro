import { describe, expect, it } from "vitest";
import { dueOn, newContacts, saveAutoContacts } from "../../../supabase/functions/_shared/auto-contacts";
import { loadCartOwners } from "../../../supabase/functions/_shared/cart-owner";
import { isHoliday } from "../../../supabase/functions/_shared/holidays";
import { businessMinutes, inBusinessHours } from "../../../supabase/functions/_shared/seller-metrics";
import { cartDeadlines, dueAt, enrollOldCarts, passCarts, runAuto } from "../../../supabase/functions/_shared/cart-pass";
import { drawReach, sellerPool } from "../../../supabase/functions/_shared/draw";
import { autoNote, parseRotation, markSeen } from "../../../supabase/functions/_shared/rotation";
import { ownerOf } from "../../../supabase/functions/_shared/recovery-alert";
import { weekMoney } from "../../../supabase/functions/_shared/recovery-week";
import { buyersOf } from "../../../supabase/functions/_shared/recovery";
import { cartResults, speedVerdict } from "./cartResults";
import { codesOf, readTouch, touchDetails } from "./contacts";
import { splitCarts } from "./splitCarts";
import { refusedOrder, unpaidContacts, unpaidOrders, type SiteOrder } from "./unpaidOrders";

const D = 86400_000, now = Date.UTC(2026, 11, 23, 15), iso = (d: number) => new Date(now - d * D).toISOString();
const o = (id: string, email: string, d: number, status = "pending", total = 100): SiteOrder => ({ increment_id: id, customer_name: "Ana", customer_email: email, total_amount: total, status, order_date: iso(d), payment_method: "pix" });
const t = (email: string, d: number, how: any = "whatsapp", a = "nao_pago") => readTouch({ user_id: "u", created_at: iso(d), details: touchDetails({ name: "", phone: "", email }, a, how) })!;

describe("contato em pedido sem pagamento", () => {
  const orders = [o("1", "pagou@x.com", 6, "complete", 300), o("2", "novo@x.com", 6), o("3", "novo@x.com", 3, "processing", 80), o("4", "nada@x.com", 6), o("5", "nota@x.com", 6), o("6", "livre@x.com", 2)];
  const bought = [{ email: "nota@x.com", phone: null, day: iso(4).slice(0, 10), value: 50 }];
  it("conta o pedido pago, a nova compra e a nota, sem repetir a venda", () => {
    const touches = [t("pagou@x.com", 5), t("novo@x.com", 5, "email"), t("nada@x.com", 5, "ligacao"), t("nota@x.com", 5), t("nota@x.com", 4), t("livre@x.com", 1, "whatsapp", "ritmo")];
    const x = unpaidContacts(orders, bought, touches, unpaidOrders(orders, bought, new Date(now)).rows, now), r = cartResults(x.rows, x.contacts, now);
    expect([r.contacted, r.bought, r.revenue]).toEqual([4, 3, 430]); expect(r.idle).toEqual({ n: 1, value: 100 });
  });
  it("não credita compra anterior ao contato", () => {
    const l = [o("1", "a@x.com", 10), o("2", "a@x.com", 6, "complete")], x = unpaidContacts(l, [], [t("a@x.com", 8)], [], now);
    expect(cartResults(x.rows, x.contacts, now).revenue).toBe(100);
    const y = unpaidContacts([o("1", "a@x.com", 10)], [{ email: "a@x.com", phone: null, day: iso(9).slice(0, 10), value: 9 }], [t("a@x.com", 8)], [], now); expect(cartResults(y.rows, y.contacts, now).bought).toBe(0);
  });
  it("quem não vai comprar sai, só se disse depois do pedido", () => {
    const r = unpaidOrders([o("1", "a@x.com", 5)], [], new Date(now)).rows[0];
    expect([refusedOrder(r, [t("a@x.com", 4, "sem_interesse")]), refusedOrder(r, [t("a@x.com", 9, "sem_interesse")]), refusedOrder(r, [t("a@x.com", 4)])]).toEqual([true, false, false]);
  });
});
it("sorteia em quantidades iguais, respeitando quem já atende", () => {
  const l = [{ id: "1", value: 100 }, { id: "2", value: 60 }, { id: "3", value: 50 }, { id: "5", value: 5, known: "saiu" }], s = splitCarts([...l, { id: "4", value: 10, known: "a" }], ["a", "b"]);
  expect(Object.fromEntries(s.map((x) => [x.id, [x.carts.length, x.known]]))).toEqual({ a: [3, 1], b: [2, 0] }); expect(s.flatMap((x) => x.carts).length).toBe(5);
  expect(splitCarts(l, [])).toEqual([]);
});
describe("sorteio do cliente sem vendedor", () => {
  const S = [{ user_id: "a", seller_name: "Ana" }, { user_id: "b", seller_name: "Bia" }], lead = (key: string, seller = "") => ({ key, seller, source: "carrinho" }) as any;
  it("é estável, reparte entre todos e não mexe em cliente com vendedor", () => {
    const got = Array.from({ length: 400 }, (_, i) => ownerOf(lead(`c${i}@x.com`), S, ["a", "b"])); expect(got.filter((x) => x === "a").length).toBeGreaterThan(150); expect(got.filter((x) => x === "b").length).toBeGreaterThan(150);
    expect(got).toEqual(got.map((_, i) => ownerOf(lead(`c${i}@x.com`), S, ["b", "a"])));
    expect([ownerOf(lead("x", "Bia"), S, ["a"]), ownerOf(lead("x", "Saiu da loja"), S, ["a"]), ownerOf(lead("x"), S)]).toEqual(["b", "", ""]);
  });
});
describe("contato registrado sozinho", () => {
  const at = (d: number) => now - d * D, cart = (x: any = {}) => ({ analysis: "carrinho" as const, email: "a@x.com", phone: "11 98888-7777", at: at(10), until: null, ...x }), talk = (d: number, x: any = {}) => ({ phone: "551188887777", userId: "u", at: at(d), how: "whatsapp" as const, ...x });
  it("casa sem o nono dígito, uma vez a cada 3 dias por pessoa", () => {
    const r = newContacts([cart()], [talk(11), talk(9), talk(8), talk(5), talk(8, { userId: "v", how: "ligacao" })], []);
    expect(r.map((x) => [x.user_id, x.created_at])).toEqual([["u", iso(9)], ["v", iso(8)], ["u", iso(5)]]);
    expect(newContacts([cart()], [talk(9), talk(5)], r.map((x) => readTouch(x)!))).toEqual([]);
    expect(readTouch(r[1])).toMatchObject({ analysis: "carrinho", how: "ligacao", codes: codesOf({ name: "", email: "a@x.com", phone: "11988887777" }) });
  });
  it("não conta depois da compra nem em telefone de vários clientes", () => {
    expect(newContacts([cart({ until: at(9.5) })], [talk(9)], [])).toEqual([]);
    expect(newContacts([cart(), cart({ email: "b@x.com" })], [talk(9)], [])).toEqual([]);
  });
  it("lê conversas e chamadas e grava só código do cliente", async () => {
    const saved: any[] = [], data: Record<string, any[]> = {
      abandoned_carts: [{ customer_email: "a@x.com", phone: "11988887777", updated_at: iso(6) }], magento_orders: [{ customer_email: "p@x.com", customer_phone: "21977776666", order_date: iso(6), payment_method: "pix" }],
      whatsapp_conversations: [{ id: "c1", contact_phone: "5511988887777" }, { id: "c2", contact_phone: "5531999990000" }], whatsapp_messages: [{ conversation_id: "c1", direction: "out", sent_by: "u", created_at: iso(5), status: "sent" }],
      nexuspro_telephony_call_sessions: [{ assigned_user_id: "v", remote_party: "021977776666", started_at: iso(4), duration_seconds: 60 }, { assigned_user_id: "w", remote_party: "21977776666", started_at: iso(4), duration_seconds: 20 }], activity_logs: [],
    };
    const sb = { from: (t: string) => { const q: any = new Proxy({}, { get: (_, k) => k === "then" ? (ok: any) => ok({ data: data[t], error: null }) : (...a: any[]) => { if (k === "insert") saved.push(...a[0]); return q; } }); return q; } };
    expect(await saveAutoContacts(sb, now)).toBe(2); expect(saved.map((x) => [x.user_id, JSON.parse(x.details).a, JSON.parse(x.details).h])).toEqual([["v", "nao_pago", "ligacao"], ["u", "carrinho", "whatsapp"]].reverse());
    expect(JSON.stringify(saved)).not.toMatch(/@|8888/);
    data.cart_recovery_log = []; data.activity_logs = saved; data.abandoned_carts[0] = { ...data.abandoned_carts[0], id: "k", total_value: 90, recovered_at: iso(3), recovered_value: 80 }; Object.assign(data.magento_orders[0], { increment_id: "9", status: "pending", total_amount: 40 });
    expect(await weekMoney(sb, saved.map((x) => readTouch(x)!), [], now)).toMatch(/^ Nos contatos dos últimos 30 dias: carrinhos, 1 de 1 viraram venda \(R\$\s80\); pedidos sem pagamento, 0 de 1 viraram venda \(R\$\s0\)\.$/);
    expect(await weekMoney(sb, [], [], now)).toMatch(/^ Parados sem nenhum contato: 1 pedido sem pagamento \(R\$\s40\)\.$/);
  });
});
describe("orçamento e recompra registrados sozinhos", () => {
  const talk = (d: number, x: any = {}) => ({ phone: "5511988887777", userId: "u", at: now - d * D, how: "whatsapp" as const, started: true, ...x }), quote = { analysis: "orcamento" as const, email: "a@x.com", phone: "11988887777", at: now - 9 * D, until: null };
  const buy = (...ago: number[]) => [...buyersOf(ago.map((d) => ({ key: "a@x.com", name: "Ana", phone: "11988887777", email: "a@x.com", date: iso(d).slice(0, 10), value: 100 }))).values()];
  const kinds = (r: { details: string }[]) => r.map((x) => JSON.parse(x.details).a);
  it("só conta quando o vendedor puxou a conversa, e não repete outro registro", () => {
    expect(kinds(newContacts([quote], [talk(5), talk(1, { started: false })], []))).toEqual(["orcamento"]); expect(newContacts([quote], [talk(10)], [])).toEqual([]);
    expect(newContacts([quote], [talk(5)], [t("a@x.com", 5, "email", "reabrir")])).toEqual([]);
  });
  it("recompra vale só com o cliente na hora, sem compra depois", () => {
    expect([dueOn(buy(90, 60, 30)[0], now), dueOn(buy(90, 60, 10)[0], now), dueOn(buy(40)[0], now), dueOn(buy(5)[0], now)]).toEqual(["ritmo", null, "segunda", null]);
    expect(kinds(newContacts([], [talk(0)], [], buy(90, 60, 31)))).toEqual(["ritmo"]); expect(kinds(newContacts([quote], [talk(0)], [], buy(90, 60, 31)))).toEqual(["orcamento"]);
    expect(newContacts([], [talk(0)], [], [...buy(90, 60, 31), { ...buy(40)[0], key: "b" }])).toEqual([]);
  });
});
describe("férias e repasse de carrinho", () => {
  const cart = (id: string, x: any = {}) => ({ id, customer_email: `${id}@x.com`, phone: null, total_value: 100, updated_at: iso(6), recovered_at: null, assigned_seller_id: "a", ...x }), drawn = (k: string, u: string, d: number, x: any = {}) => ({ action: "carrinho_sorteado", created_at: iso(d), details: JSON.stringify({ k, u, ...x }) });
  const db = (settings: any, carts: any[], logs: any[], extra: any = {}) => {
    const data: Record<string, any[]> = { system_settings: [{ key: "sales_rotation", value: JSON.stringify(settings) }, { key: "sales_seen", value: JSON.stringify(settings.seen ?? { a: "2026-12-23", b: "2026-12-23" }) }], user_roles: ["a", "b"].map((user_id) => ({ user_id, role: "user" })).concat({ user_id: "chefe", role: "admin" }), seller_assignments: [{ user_id: "a", seller_name: "Ana" }, { user_id: "b", seller_name: "Bia" }], abandoned_carts: carts, activity_logs: logs, ...extra }, bells: string[] = [];
    const from = (tb: string) => {
      let rows = data[tb] || [], patch: any = null, made: any[] | null = null; const f = (fn: (r: any) => boolean) => { rows = rows.filter(fn); return q; };
      const q: any = { select: () => q, order: () => q, not: () => q, gte: () => q, single: () => q, limit: () => q, range: (a: number) => (a ? f(() => false) : q), eq: (k: string, v: any) => f((r) => r[k] === v), is: (k: string) => f((r) => r[k] == null), in: (k: string, v: any[]) => f((r) => v.includes(r[k])), ilike: (k: string, v: string) => f((r) => r[k] === v), update: (p: any) => { patch = p; return q; },
        insert: (v: any) => { made = [v].flat(); if (tb === "activity_logs") logs.push(...made.map((r) => ({ ...r, created_at: new Date(now).toISOString() }))); if (tb === "notifications") bells.push(made[0].title); return q; },
        then: (ok: any) => { if (patch) rows.forEach((r) => Object.assign(r, patch)); return ok({ data: made ? { id: "n" } : rows, error: null }); } };
      return q;
    };
    return { from, bells } as any;
  };
  const pass = async (sb: any) => passCarts(sb, await loadCartOwners(sb, now), now);
  it("ausente sai do sorteio só no período", async () => {
    const s = (from: string, to: string) => sellerPool(db({ away: { a: { from, to } } }, [], []), now);
    expect([await s("2026-12-20", "2026-12-23"), await s("2026-12-24", "2027-01-05"), await s("2026-12-01", "2026-12-22")]).toEqual([["b"], ["a", "b"], ["a", "b"]]);
    expect(parseRotation('{"away":{"a":{"from":"2026-12-24","to":"2026-12-01"}},"days":"x"}')).toEqual({ away: {}, days: 1 }); expect(parseRotation("lixo").days).toBe(1);
  });
  it("passa só o sorteado, vencido e sem contato", async () => {
    const carts = [cart("velho"), cart("novo"), cart("falou"), cart("pago", { recovered_at: iso(1) }), cart("gestor", { assigned_seller_id: "b" }), cart("manual"), cart("cliente")];
    const logs: any[] = [...["velho", "falou", "pago", "gestor", "cliente"].map((k) => drawn(k, "a", 5)), drawn("novo", "a", 0.05), { action: "recuperacao_venda", user_id: "a", created_at: iso(2), details: touchDetails({ name: "", phone: "", email: "falou@x.com" }, "ritmo", "ligacao") }];
    const sb = db({}, carts, logs, { magento_orders: [{ customer_email: "cliente@x.com", increment_id: "77" }], sales_orders: [{ requisicao_parceiro: "77", vendedora: "Ana" }] });
    expect(await pass(sb)).toEqual({ moved: 1, stuck: 0, waiting: 0 }); expect(carts.map((c) => c.assigned_seller_id)).toEqual(["b", "a", "a", "a", "b", "a", "a"]);
    expect(sb.bells).toEqual(["Novos carrinhos para você", "Carrinhos passados adiante", "Carrinhos sorteados sem contato"]); expect(await pass(sb)).toEqual({ moved: 0, stuck: 0, waiting: 0 });
    expect(await pass(db({ days: 0 }, [cart("k")], [drawn("k", "a", 5)]))).toEqual({ moved: 0, stuck: 0, waiting: 0 });
  });
  it("carrinhos antigos entram no prazo uma única vez, sem trocar de mãos na hora", async () => {
    const carts = [cart("velho"), cart("outro", { assigned_seller_id: "b" }), cart("sorteado"), cart("cliente"), cart("pago", { recovered_at: iso(1) }), cart("chefia", { assigned_seller_id: "chefe" })].map((c) => ({ ...c, source_type: "quote" })), logs = [drawn("sorteado", "a", 0.05)];
    const old = (days?: number) => { const sb = db({ days }, carts, logs, { magento_orders: [{ customer_email: "cliente@x.com", increment_id: "77" }], sales_orders: [{ requisicao_parceiro: "77", vendedora: "Ana" }] }), from = sb.from; sb.from = (tb: string) => { const q = from(tb); if (tb === "system_settings") { q.upsert = (v: any) => { saved.push(v); return q; }; const eq = q.eq; q.eq = (k: string, v: any) => (v === "sales_old_carts" ? { limit: async () => ({ data: saved, error: null }) } : eq(k, v)); } return q; }; return sb; }, saved: any[] = [];
    const go = async (sb: any) => enrollOldCarts(sb, await loadCartOwners(sb, now), now);
    expect(await go(old(0))).toBe(0); expect(saved).toEqual([]);
    const sb = old(); expect(await go(sb)).toBe(2); expect(logs.slice(1).map((l) => JSON.parse(l.details))).toEqual([{ k: "velho", u: "a" }, { k: "outro", u: "b" }]);
    expect(sb.bells).toEqual(["Seus carrinhos agora têm prazo", "Seus carrinhos agora têm prazo", "Carrinhos antigos entraram no prazo"]); expect(await pass(sb)).toEqual({ moved: 0, stuck: 0, waiting: 0 });
    logs.length = 0; expect(await go(sb)).toBe(0); expect(logs).toEqual([]);
  });
  it("só passa para quem usa o sistema, com limite por rodada", async () => {
    const many = (n: number) => Array.from({ length: n }, (_, i) => cart(`c${i}`)), logs = (n: number) => many(n).map((c) => drawn(c.id, "a", 5));
    for (const seen of [{}, { a: "2026-12-23" }, { b: "2026-12-10" }]) { const c = many(3), sb = db({ seen }, c, logs(3)); expect(await pass(sb)).toEqual({ moved: 0, stuck: 0, waiting: 3 }); expect(c.every((x) => x.assigned_seller_id === "a")).toBe(true); expect(sb.bells).toEqual([]); }
    expect(await pass(db({ seen: { b: "2026-12-20" } }, many(14), logs(14)))).toEqual({ moved: 10, stuck: 0, waiting: 4 });
  });
  it("anota o acesso uma vez por dia, sem impedir a lista se falhar", async () => {
    const saved: any[] = [], sb = db({ seen: { a: "2026-12-01", b: "2026-12-23" } }, [], []), from = sb.from; sb.from = (t: string) => { const q = from(t); q.upsert = (v: any) => { saved.push(JSON.parse(v.value)); return q; }; return q; };
    await markSeen(sb, "b", now); expect(saved).toEqual([]); await markSeen(sb, "a", now); expect(saved).toEqual([{ a: "2026-12-23", b: "2026-12-23" }]);
    await expect(markSeen({ from: () => { throw new Error("x"); } }, "a", now)).resolves.toBeUndefined();
  });
  it("feriado nacional não conta no prazo", () => {
    expect(["2026-12-25", "2026-04-03", "2027-03-26", "2025-04-18", "2026-11-20"].every(isHoliday)).toBe(true); expect(["2026-12-24", "2026-04-05", "2026-02-17"].some(isHoliday)).toBe(false);
    const hours = Object.fromEntries([1, 2, 3, 4, 5, 6, 7].map((d) => [d, { open: d <= 5, opens: 540, closes: 1080 }])) as any; // quinta 24/12, 15h40 -> segunda 28/12
    expect(Math.abs(dueAt(Date.parse("2026-12-24T18:40:00Z"), 540, hours) - Date.parse("2026-12-28T18:40:00Z"))).toBeLessThan(60_000);
    expect(["2026-12-24T15:00:00Z", "2026-12-25T15:00:00Z", "2026-12-28T15:00:00Z"].map((d) => inBusinessHours(new Date(d), hours))).toEqual([true, false, true]); expect(businessMinutes(new Date("2026-12-25T13:00:00Z"), new Date("2026-12-25T18:00:00Z"), hours)).toBe(0);
  });
  it("para depois que todos tentaram e avisa o gestor uma vez", async () => {
    const c = cart("k", { assigned_seller_id: "b" }), sb = db({}, [c], [drawn("k", "a", 9), drawn("k", "b", 5)]);
    expect(await pass(sb)).toEqual({ moved: 0, stuck: 1, waiting: 0 }); expect(c.assigned_seller_id).toBe("b"); expect(await pass(sb)).toEqual({ moved: 0, stuck: 0, waiting: 0 }); expect(sb.bells).toHaveLength(1);
  });
  it("quem saiu de férias passa o carrinho sorteado na hora, e ninguém livre não gera repasse", async () => {
    const c = cart("k"), away = { a: { from: "2026-12-20", to: "2026-12-30" } }; expect(await pass(db({ away }, [c], [drawn("k", "a", 0.05)]))).toEqual({ moved: 1, stuck: 0, waiting: 0 }); expect(c.assigned_seller_id).toBe("b");
    expect(await pass(db({ away: { ...away, b: away.a } }, [cart("k")], [drawn("k", "a", 5)]))).toEqual({ moved: 0, stuck: 0, waiting: 0 });
  });
  it("prazo em horário comercial, só do que é da pessoa e está sem contato", async () => {
    const hours = Object.fromEntries([1, 2, 3, 4, 5, 6, 7].map((d) => [d, { open: d <= 5, opens: 540, closes: 1080 }])) as any, due = dueAt(Date.parse("2026-12-18T19:00:00Z"), 540, hours); // sexta, 16h
    expect(Math.abs(due - Date.parse("2026-12-21T19:00:00Z"))).toBeLessThan(60_000);
    const sb = () => db({}, [cart("k"), cart("m", { assigned_seller_id: "b" }), cart("fim"), cart("falou")], [drawn("k", "a", 0.05), drawn("m", "b", 5), drawn("fim", "a", 5, { end: 1 }), drawn("falou", "a", 0.05), { action: "recuperacao_venda", user_id: "a", created_at: iso(0.01), details: touchDetails({ name: "", phone: "", email: "falou@x.com" }, "carrinho", "email") }]);
    const mine = await cartDeadlines(sb(), "a", now); expect(Object.keys(mine)).toEqual(["k", "fim"]); expect(mine.k.due! > now).toBe(true); expect(mine.fim.due).toBeNull(); expect(Object.keys(await cartDeadlines(sb(), null, now))).toEqual(["k", "m", "fim"]);
    expect(await cartDeadlines(db({ days: 0 }, [cart("k")], [drawn("k", "a", 1)]), null, now)).toEqual({});
  });
  it("falha ao registrar contatos não passa carrinho e fica anotada", async () => {
    const c = cart("k"), sb = db({}, [c], [drawn("k", "a", 9)]), saved: any[] = [], from = sb.from;
    sb.from = (tb: string) => { if (tb === "whatsapp_conversations") throw new Error("fora do ar"); const q = from(tb); if (tb === "system_settings") q.upsert = (v: any) => { saved.push(v); return q; }; return q; };
    await runAuto(sb, () => loadCartOwners(sb, now), now); expect(c.assigned_seller_id).toBe("a"); expect(autoNote(saved[0].value, now)).toEqual({ status: "error", text: "Falhou em 23/12 às 12:00: fora do ar" });
    const ok = JSON.stringify({ at: iso(0), contacts: 1, moved: 2, stuck: 0, error: "" }); expect([autoNote(ok, now).status, autoNote(ok, now + 3 * D).status, autoNote(null).status]).toEqual(["ok", "warning", "warning"]);
  });
  it("mostra quem o sorteio alcança e as caixas sem ninguém", async () => {
    const t: any = { user_roles: [{ user_id: "a" }, { user_id: "b" }, { user_id: "x" }], seller_assignments: [{ user_id: "a", seller_name: "Ana" }, { user_id: "b", seller_name: "Bia" }, { user_id: "g", seller_name: "Gil" }], whatsapp_inboxes: [{ id: "1", name: "Loja" }, { id: "2", name: "Peças" }], whatsapp_inbox_permissions: [{ user_id: "a", inbox_id: "1", can_send: true }, { user_id: "b", inbox_id: "2", can_send: false }, { user_id: "g", inbox_id: "2", can_send: true }] };
    const sb = { from: (n: string) => { const r: any = { data: t[n], error: null }; return { select: () => ({ ...r, eq: () => r }) }; } };
    expect(await drawReach(sb, ["a", "b", "g"])).toEqual({ people: { a: { carts: true, inboxes: ["Loja"] }, b: { carts: true, inboxes: [] }, g: { carts: false, inboxes: [] } }, inboxes: ["Loja", "Peças"], empty: ["Peças"] });
  });
  it("rapidez do contato: só contatos maduros e só afirma com prova", () => {
    const r = cartResults([10, 10, 40, 20, 20].map((d, i) => ({ id: `c${i}`, at: now - d * D, value: 1, boughtAt: i === 2 ? now - 39 * D : i === 3 ? now - 2 * D : null, boughtValue: 1, owner: null })), [1, 1, 2, 10, 50].map((h, i) => ({ cartId: `c${i}`, at: now - [10, 10, 40, 20, 20][i] * D + h * 3_600_000, userId: "a", how: "whatsapp" as const })), now);
    expect(r.speed).toEqual({ rows: [{ id: "4h", contacted: 1, bought: 1 }, { id: "24h", contacted: 1, bought: 0 }, { id: "depois", contacted: 1, bought: 0 }], verdict: "cedo" });
    const v = (x: number, y: number) => speedVerdict([{ id: "4h", contacted: 50, bought: x }, { id: "24h", contacted: 0, bought: 0 }, { id: "depois", contacted: 50, bought: y }]); expect([v(20, 5), v(6, 5), v(5, 20), v(0, 0)]).toEqual(["rapido", "sem_diferenca", "depois", "sem_diferenca"]);
  });
  it("avisa o gestor só quando o registro começa a falhar", async () => {
    const run = async (last: string) => { const sb = db({}, [cart("k")], []), from = sb.from, sent: any[] = []; sb.from = (tb: string) => { if (tb === "whatsapp_conversations") throw new Error("fora do ar"); if (tb === "notifications") return { insert: (v: any) => { sent.push(v); return { select: () => ({ single: async () => ({ data: { id: "n" }, error: null }) }) }; } }; if (tb === "system_settings") { const q: any = { select: () => q, eq: () => q, upsert: async () => ({}), limit: async () => ({ data: [{ value: last }], error: null }) }; return q; } return from(tb); }; await runAuto(sb, () => loadCartOwners(sb, now), now); return sent.length; };
    expect(await run('{"error":""}')).toBeGreaterThan(0); expect(await run('{"error":"fora do ar"}')).toBe(0);
  });
});
