import { readFileSync } from "node:fs";
import { expect, it } from "vitest";
import { CONTACT_ACTION, readContact, resting } from "../../../supabase/functions/_shared/recovery";
import { CHECKS, checkReport } from "./checklist";
import { analysisOf, codesOf, lastTouch, readTouch, restingCodes, resultsBy, touchDetails, unify, type Motive } from "./contacts";
import { GUIDE, findTabs } from "./guide";

const now = new Date("2026-12-23T15:00:00Z"), ago = (n: number) => new Date(now.getTime() - n * 86400_000).toISOString(), ana = { name: "Ana", phone: "11999990001", email: "Ana@x.com", key: "ana@x.com" };
const touch = (p: typeof ana, a: string, how: any, n: number, u = "u1", r?: any) => readTouch({ details: touchDetails(p, a, how, r), created_at: ago(n), user_id: u })!;
const motive = (analysis: string, p: any, value = 100, key = ""): Motive => ({ id: `${analysis}-1`, analysis, person: p, key, title: "", why: "", subject: "", body: "", value, seller: "" });
it("o registro não leva dado do cliente e a Recuperação também entende", () => {
  const d = touchDetails(ana, "epoca", "email"); expect(d).not.toMatch(/ana@|99999|"Ana"/i); expect(CONTACT_ACTION).toBe("recuperacao_venda");
  const c = readContact({ details: d, created_at: ago(1), user_id: "u1" })!; expect(resting([c], now).has(codesOf(ana)[0])).toBe(true);
  expect(readTouch({ details: "quebrado", created_at: ago(1) })).toBeNull(); expect([analysisOf("semdono-x"), analysisOf("despacho-9")]).toEqual(["semdono", ""]);
});
it("contato por e-mail faz descansar quem aparece só com telefone em outra análise", () => {
  const l = [touch(ana, "epoca", "email", 3), touch(ana, "deixou", "ligacao", 1)]; expect(lastTouch(l, { name: "Ana", phone: "11999990001", email: "" })?.analysis).toBe("deixou");
  expect(unify([motive("trocar", { name: "Ana", phone: "11999990001", email: "" })], l, new Map(), now)).toEqual([]); expect(restingCodes([touch(ana, "epoca", "email", 20)], now).size).toBe(0);
});
it("junta motivos do mesmo cliente, mas não empresas diferentes com o telefone da loja", () => {
  const shop = "1133330000", r = unify([motive("epoca", ana, 50, "ana@x.com"), motive("problema", { ...ana, email: "" }, 900), motive("reabrir", { name: "Beto", phone: shop, email: "" }, 1000), { ...motive("orcamento", { name: "Beto", phone: shop, email: "" }, 1000), expected: 200 }, motive("epoca", { name: "Carla", phone: shop, email: "" })], [], new Map([["ana@x.com", 40]]), now);
  expect(r.map((u) => [u.person.name, u.motives.map((m) => m.analysis).join(), u.expected])).toEqual([["Beto", "reabrir", 200], ["Ana", "problema,epoca", 40], ["Carla", "epoca", null]]);
});
it("resultado por análise usa a compra de até 30 dias depois", () => {
  const row = (key: string, email: string, n: number) => ({ key, name: key, phone: key === "ana@x.com" ? "11999990001" : "", email, date: ago(n).slice(0, 10), value: 300 }), phoneOnly = { name: "Ana", phone: "11999990001", email: "", key: "" };
  const r = resultsBy([touch(phoneOnly, "epoca", "ligacao", 40), touch(ana, "deixou", "email", 200), touch(ana, "deixou", "sem_interesse", 5, "u1", "preco")], [row("ana@x.com", "ana@x.com", 30), row("ana@x.com", "ana@x.com", 300)], now);
  expect(r.analyses.map((a) => [a.id, a.contacted, a.bought, a.revenue])).toEqual([["epoca", 1, 1, 300], ["deixou", 1, 0, 0]]); expect(r.reasons).toEqual([{ label: "Achou caro", n: 1 }]);
});
it("toda análise tem pergunta e a busca entende frases comuns", () => {
  const src = readFileSync("src/pages/InteligenciaVendasPage.tsx", "utf8"), tabs = [...src.matchAll(/\{ value: "([^"]+)", group: "([^"]+)", label: "([^"]+)"/g)].map((m) => ({ value: m[1], group: m[2], label: m[3] }));
  expect(tabs.length).toBeGreaterThan(60); expect(tabs.filter((t) => !GUIDE[t.value])).toEqual([]); const top = (q: string) => findTabs(tabs, q)[0]?.value;
  expect([top("quem fez pedido e não pagou"), top("curva abc"), top("mais vendidos"), top("frete está fazendo perder venda?"), top("o que falta testar")]).toEqual(["naopagos", "abc", "abc", "frete", "testes"]); expect(findTabs(tabs, "xyzw")).toEqual([]);
});
it("lista de testes sem repetição e com situação", () => {
  expect(new Set(CHECKS.map((c) => c.id)).size).toBe(CHECKS.length); const p = { keys: new Set<string>(), faq: 0, carriers: 0, hours: 0, cartHours: 4, cartsAt: "", cartsError: "", alertsOn: 0, sellers: 0, ordersAt: "", sentMsgs: 0, appOn: false };
  const t = checkReport({ ga4: { s: "ok", at: "" }, robo: { s: "erro", at: "", note: "não leu o áudio" } }, p, now.getTime()); expect(t).toContain("OK: Google Analytics 4"); expect(t).toContain("PROBLEMA: Robô responde em cada caixa (não leu o áudio)"); expect(t).toContain("envia sozinha após 4 h");
});
