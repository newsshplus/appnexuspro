import { describe, expect, it } from "vitest";
import { buildJourneys, stageFunnel } from "./stageFunnel";
import { lookalikes, type LookSale } from "./lookalike";
import { buildReferrals, codeRange, parseReferral, referralCode, referralLink } from "./referral";
import { competitorGaps } from "../../../supabase/functions/_shared/alert-rules";
import { parseCoaching } from "../../../supabase/functions/_shared/coaching";

const t = (m: number) => new Date(Date.UTC(2026, 11, 1, 12, m)).toISOString();
const msg = (conversation_id: string, direction: "in" | "out", m: number) => ({ conversation_id, direction, created_at: t(m), sent_by: direction === "out" ? "u1" : null });
const order = (o: object) => ({ id: "o", whatsapp_conversation_id: null, customer_phone: null, created_at: t(30), status: "sent", total_value: 100, seller_id: "u1", ...o });

describe("funil por etapa", () => {
  it("junta número oficial e direto do mesmo cliente e ignora venda anterior ao contato", () => {
    const convs = [{ id: "a", contact_phone: "5511999998888", contact_name: "Ana" }, { id: "b", contact_phone: "11 99999-8888", contact_name: "Ana" }, { id: "c", contact_phone: "5511777776666", contact_name: "Bia" }];
    const js = buildJourneys([msg("b", "in", 9), msg("a", "in", 0), msg("a", "out", 4), msg("c", "in", 5)], convs, [
      order({ customer_phone: "(11) 99999-8888", status: "paid", total_value: 500 }), order({ whatsapp_conversation_id: "c", status: "paid", created_at: t(1) }), order({ whatsapp_conversation_id: "c", status: "cancelled" }),
    ]);
    expect(js.map((j) => [j.name, j.stage, j.value])).toEqual([["Ana", 4, 500], ["Bia", 0, 0]]);
    expect(js[0].toReply).toBe(4);
    const f = stageFunnel(js);
    expect(f.stages.map((s) => s.n)).toEqual([2, 1, 1, 1, 1]);
    expect(f.worst).toBeNull(); // só 2 clientes: não aponta gargalo
  });
  it("aponta a etapa que perde mais clientes", () => {
    const msgs = Array.from({ length: 12 }, (_, i) => [msg(`c${i}`, "in", 0), msg(`c${i}`, "out", 1), ...(i < 3 ? [msg(`c${i}`, "in", 2)] : [])]).flat();
    expect(stageFunnel(buildJourneys(msgs, [], [])).worst).toBe(2);
  });
});

describe("clientes parecidos", () => {
  const row = (i: number, n: number, estado: string, o: Partial<LookSale> = {}): LookSale => ({ numero_pedido: `${i}-${n}`, data_pedido: `2026-0${n}-10`, cliente: `Cliente ${i}`, nome_cliente: null, customer_phone: `119${String(10000000 + i)}`, estado, tipo_cliente: null, canal: "Televendas", valor_faturavel: 500, vendedora: "Ana", ...o });
  const rows = Array.from({ length: 100 }, (_, i) => { const sp = i < 50; const loyal = sp ? i < 35 : i < 60; return [row(i, 1, sp ? "SP" : "RJ"), ...(loyal ? [row(i, 3, "SP")] : [])]; }).flat();
  it("sugere só quem comprou uma vez e tem o perfil de quem volta", () => {
    const r = lookalikes(rows, new Date("2026-12-20"))!;
    expect(r.base).toBeCloseTo(45);
    expect(r.candidates).toHaveLength(15);
    expect(r.candidates.every((c) => c.reasons.includes("Estado: SP"))).toBe(true);
  });
  it("não conclui nada com poucos clientes e deixa marketplace fora", () => {
    expect(lookalikes(rows.slice(0, 20), new Date("2026-12-20"))).toBeNull();
    expect(lookalikes(rows.map((r) => ({ ...r, canal: "Mercado Livre" })), new Date("2026-12-20"))).toBeNull();
  });
});

describe("indicação", () => {
  const id = "1a2b3c4d-1111-4222-8333-444455556666";
  it("o link leva o código e a mensagem recebida devolve quem indicou", () => {
    const text = decodeURIComponent(referralLink("(11) 4000-1234", id).split("text=")[1]);
    expect(referralLink("(11) 4000-1234", id)).toContain("wa.me/551140001234?");
    expect(text).toContain("indicação (IND-"); // a tela procura exatamente este trecho
    expect(parseReferral(text)).toBe("1a2b3c4d");
    const [lo, hi] = codeRange("1a2b3c4d"); expect(id >= lo && id <= hi).toBe(true);
  });
  it("conta cada indicado uma vez e não aceita indicar a si mesmo", () => {
    const from = { id, contact_name: "Ana", contact_phone: "5511999990000" }, to = { id: "x", contact_name: "Bia", contact_phone: "5511888880000" }, self = { id: "y", contact_name: "Ana", contact_phone: "11999990000" };
    const m = (c: string, at: string) => ({ conversation_id: c, content: `(${referralCode(id)})`, created_at: at });
    const r = buildReferrals([m("x", t(5)), m("x", t(9)), m("y", t(6))], [from, to, self], [
      { whatsapp_conversation_id: null, customer_phone: "11 88888-0000", status: "paid", total_value: 300, created_at: t(20) }, { whatsapp_conversation_id: "x", customer_phone: null, status: "paid", total_value: 999, created_at: t(1) }]);
    expect(r).toHaveLength(1);
    expect(r[0]).toMatchObject({ paid: 300, proposals: 1, from: { contact_name: "Ana" } });
  });
});

it("alerta de concorrente usa o menor preço recente e descarta preço absurdo", () => {
  const now = new Date("2026-12-22"), r = (o: object) => ({ sku: "a1", product_name: "Serra", our_price: 100, competitor_name: "Loja X — Serra", competitor_price: 80, last_check_at: "2026-12-20", ...o });
  expect(competitorGaps([r({}), r({ competitor_price: 85 }), r({ competitor_price: 30 }), r({ sku: "b", competitor_price: 95 }), r({ sku: "c", last_check_at: "2026-11-01" }), r({ sku: "d", last_check_at: null })], now))
    .toEqual([{ key: "A1", name: "Serra", ours: 100, theirs: 80, store: "Loja X", pct: 20 }]);
});

it("nota do atendimento ignora item que não se aplica e recusa resposta inválida", () => {
  const c = parseCoaching('```json {"itens":{"necessidade":2,"resposta":1,"objecao":null,"avanco":0,"clareza":2},"acertos":["Foi cordial"],"melhorar":[],"proxima_mensagem":"Oi"} ```')!;
  expect(c.score).toBe(6.3); expect(c.checks).toHaveLength(4);
  expect(parseCoaching("não sei")).toBeNull(); expect(parseCoaching('{"itens":{}}')).toBeNull();
});
