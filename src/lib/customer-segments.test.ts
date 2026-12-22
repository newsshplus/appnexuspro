import { describe, expect, it } from "vitest";
import { buildCustomers, campaignSegments, cleanPhone, WAVES, type CustomerRow } from "./customer-segments";
import { analyzeQuality } from "./customer-quality";

const now = new Date("2026-12-22T12:00:00Z");
const row = (o: Partial<CustomerRow>): CustomerRow => ({ key: "", name: "Ana Souza", phone: "", email: "", date: "2026-12-01", value: 100, order: "1", ...o });

describe("cleanPhone", () => {
  it("aceita com e sem DDI e recusa inválidos", () => {
    expect(cleanPhone("+55 (47) 99999-1234")).toBe("47999991234");
    expect(cleanPhone("4733334444")).toBe("4733334444");
    expect(cleanPhone("55999991234")).toBe("55999991234"); // DDD 55 (RS)
    for (const bad of ["", "123", "00000000000", "47888881234", "11111111111"]) expect(cleanPhone(bad)).toBe("");
  });
});

describe("clientes e ondas", () => {
  it("une pedido sem e-mail ao cliente do mesmo telefone", () => {
    const c = buildCustomers([row({ email: "a@x.com", phone: "47999991234", date: "2026-01-01", order: "1" }), row({ phone: "5547999991234", date: "2026-12-20", order: "2" })], now);
    expect(c).toHaveLength(1);
    expect(c[0]).toMatchObject({ orders: 2, total: 200, daysSince: 2 });
  });
  it("não une quando o telefone tem dois e-mails", () => {
    expect(buildCustomers([row({ email: "a@x.com", phone: "47999991234" }), row({ email: "b@x.com", phone: "47999991234" })], now)).toHaveLength(2);
  });
  it("contato da loja em vários nomes não junta clientes, mas grafias do mesmo nome juntam", () => {
    const shop = ["Ana Lima", "Beta Agro", "Caio Reis"].map((name, i) => row({ name, email: "vendas@loja.com", phone: `4799999123${i}` }));
    expect(buildCustomers(shop, now)).toHaveLength(3);
    expect(buildCustomers(["João Silva", "JOAO DA SILVA", "Joao Silva ME"].map((name) => row({ name, email: "j@x.com" })), now)).toHaveLength(1);
    expect(buildCustomers([row({ name: "Ana Lima", email: "a@x.com" }), row({ name: "Lima Obras Ltda", email: "a@x.com" })], now)).toHaveLength(1);
  });
  it("cada cliente cai em no máximo uma onda", () => {
    for (const d of [0, 59, 60, 119, 120, 239, 240, 900]) expect(WAVES.filter((w) => w.match({ daysSince: d } as any)).length).toBe(d < 60 ? 0 : 1);
  });
  it("segmento VIP pega o topo, e nunca com base vazia", () => {
    const all = buildCustomers(Array.from({ length: 20 }, (_, i) => [row({ email: `c${i}@x.com`, order: `${i}a`, value: i * 10 }), row({ email: `c${i}@x.com`, order: `${i}b`, value: i * 10 })]).flat(), now);
    const vip = campaignSegments(all)[0];
    expect(all.filter(vip.match).map((c) => c.total)).toEqual([380, 360]);
    expect(campaignSegments([])[0].match(all[0])).toBe(false);
  });
});

describe("qualidade", () => {
  it("aponta falta de contato, telefone inválido e duplicado", () => {
    const r = analyzeQuality([
      row({ name: "Sem Nada", order: "1" }), row({ name: "Ruim", phone: "123", order: "2" }),
      row({ email: "a@x.com", phone: "47999991234", order: "3" }), row({ email: "b@x.com", phone: "47999991234", order: "4" }),
    ], now);
    expect(r.counts).toEqual({ sem_contato: 2, sem_telefone: 1, telefone_invalido: 1, sem_email: 2, duplicado: 2 });
    expect(r.reachableValuePct).toBe(50);
  });
});
