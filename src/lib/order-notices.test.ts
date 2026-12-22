import { describe, expect, it } from "vitest";
import { asksAboutOrder, customerNote, historiesOf, mailText, isMarketplace, orderNumbers, phoneKey, planNotice, stageOf, trackFromText, trackOf } from "../../supabase/functions/_shared/order-status";
import { fill, findCarrier, lookupsOf, realCarrier, resolveTrack } from "../../supabase/functions/_shared/carriers";
import { groupReasons } from "../../supabase/functions/_shared/chatbot-insights";

const NOW = Date.parse("2026-12-22T15:00:00Z"), NFE = "42261212345678000199550010000012341000012345";
const order = (p: any = {}) => ({ entity_id: 9, increment_id: "100000555", status: "processing", state: "processing", created_at: "2026-12-22 10:00:00", status_histories: [], ...p });
const note = (entity_id: number, comment: string, p: any = {}) => ({ entity_id, comment, created_at: "2026-12-22 12:00:00", is_visible_on_front: 1, is_customer_notified: 0, ...p });
const opts = { now: NOW, since: NOW - 86400_000, firstName: "Ana" };

describe("status do pedido", () => {
  it("lê status próprios e o state padrão", () => {
    expect(stageOf({ status: "pedido_enviado", state: "processing" })).toBe("enviado");
    expect(stageOf({ status: "nao_entregue", state: "complete" })).toBe("enviado");
    expect(stageOf({ status: "xyz", state: "canceled" })).toBe("cancelado");
    expect(stageOf({ status: "fraud", state: "payment_review" })).toBeNull();
    expect(stageOf({ status: "pending", state: "new" })).toBe("aguardando_pagamento");
  });
  it("avisa cada mudança uma vez e não volta atrás", () => {
    const a = planNotice(order(), null, null, opts);
    expect(a.text).toContain("Pagamento confirmado");
    expect(planNotice(order(), null, a.next, opts).text).toBeNull();
    const b = planNotice(order({ status: "complete", state: "complete" }), null, a.next, opts);
    expect(b.text).toContain("foi enviado");
    expect(planNotice(order(), null, b.next, opts).text).toBeNull();
    expect(planNotice(order({ status: "canceled", state: "canceled" }), null, b.next, opts).text).toContain("cancelado");
  });
  it("pedido antigo é só memorizado, a não ser que o vendedor acabe de escrever", () => {
    const old = order({ created_at: "2026-11-01 10:00:00", status_histories: [note(1, "Recado velho"), note(2, "Saiu hoje cedo")] });
    expect(planNotice(old, null, null, opts).text).toBeNull();
    const t = planNotice(old, null, null, { ...opts, explicit: true }).text!;
    expect(t).toContain("Saiu hoje cedo"); expect(t).not.toContain("Recado velho"); expect(t).not.toContain("Pagamento");
  });
  it("repassa só o que foi escrito para o cliente", () => {
    const prev = planNotice(order(), null, null, opts).next;
    const o = order({ status_histories: [note(1, "Captured amount of R$ 10"), note(2, "cliente chato", { is_visible_on_front: 0 }), note(3, "Seu pedido <b>sai</b> amanhã"), note(4, "Entregar à tarde", { created_at: "2026-12-22 10:00:20" })] });
    const t = planNotice(o, null, prev, opts).text!;
    expect(t).toContain("Seu pedido sai amanhã"); expect(t).not.toMatch(/Captured|chato|tarde/);
    expect(historiesOf(o)).toHaveLength(4);
  });
  it("avisa o trajeto quando muda", () => {
    const track = { key: "k", link: "https://t.com/1", code: "", carrier: "X" };
    const p = planNotice(order(), track, null, opts).next;
    const r = planNotice(order(), track, p, { ...opts, reading: { stage: "saiu_entrega", event: "SAIDA PARA ENTREGA" } });
    expect(r.text).toContain("saiu para entrega"); expect(r.text).not.toContain("Acompanhe");
    expect(planNotice(order(), track, r.next, { ...opts, reading: { stage: "saiu_entrega", event: "x" } }).text).toBeNull();
  });
});

it("e-mail sai sem emoji e não volta como recado", () => {
  const m = mailText("📦 *Pedido 1*\n\nOlá! Pagamento confirmado! ✅\nhttps://t.com/1");
  expect(m).not.toMatch(/[📦✅*]/u); expect(m).toContain("https://t.com/1");
  const o = order({ status_histories: [note(1, m)] });
  expect(historiesOf(o)).toEqual([]); expect(trackOf(o)).toBeNull();
});

describe("rastreio", () => {
  it("acha link e código, sem confundir com a chave da nota", () => {
    expect(trackFromText("Rastreio: https://t.com/a?x=1.")!.link).toBe("https://t.com/a?x=1");
    expect(trackFromText("objeto AB123456789BR")!.link).toContain("AB123456789BR");
    expect(trackFromText(`Chave NFe: ${NFE}`)).toBeNull();
    expect(trackFromText("veja o manual em https://loja.com/manual.pdf")).toBeNull();
    expect(trackOf(order({ status_histories: [note(1, "Rastreio: https://t.com/9")] }))!.link).toBe("https://t.com/9");
    expect(customerNote(`Chave NFe: ${NFE}\nRastreio: https://t.com/9\nObrigado!`, trackFromText("Rastreio: https://t.com/9"))).toBe("Obrigado!");
  });
  it("usa a nota e a transportadora do módulo de fretes", () => {
    const cfg = { empresas: { Matriz: "12.345.678/0001-99" }, transportadoras: [{ nome: "BRASPRESS TRANSPORTES URGENTES LTDA", modo: "ssw" as const, link: "", consulta: "" }, { nome: "Daytona", modo: "pagina" as const, link: "https://d.com/r", consulta: "POST https://d.com/b | cnpj={doc}&nf={nf}" }] };
    const t = resolveTrack(null, { numero_nf: "001234", transportadora: "Braspress", empresa: "Matriz" }, cfg, "", "")!;
    expect(t.link).toBe("https://ssw.inf.br/app/tracking/12345678000199/1234"); expect(t.nf).toBe("1234");
    expect(resolveTrack(null, { numero_nf: "5", transportadora: "DAYTONA EXPRESS" }, cfg, "111.222.333-44", "")!.lookups).toEqual([{ url: "https://d.com/b", body: "cnpj=11122233344&nf=5" }]);
    expect(resolveTrack(null, { numero_nf: "5", transportadora: "Desconhecida" }, cfg, "", "")).toBeNull();
    expect(lookupsOf(cfg.transportadoras[0], { chave: NFE })).toEqual([{ danfe: NFE }]);
    expect(fill("https://x/{cte}", {})).toBe(""); expect(findCarrier(cfg, "")).toBeNull();
    expect(realCarrier("CLIENTE RETIRA")).toBe(false); expect(realCarrier("RTE RODONAVES")).toBe(true);
  });
});

describe("pergunta do cliente", () => {
  it("separa pedido feito de dúvida de compra", () => {
    for (const t of ["cadê meu pedido?", "meu pedido já foi enviado?", "quero o rastreio", "status do pedido 100000555"]) expect(asksAboutOrder(t), t).toBe(true);
    for (const t of ["qual o prazo de entrega?", "quero fazer um pedido", "chega em quanto tempo no CEP 89000000?", "tem furadeira?"]) expect(asksAboutOrder(t), t).toBe(false);
    expect(orderNumbers("pedido #100000555 ana12345@x.com")).toEqual(["100000555"]);
  });
  it("não mistura clientes de DDDs diferentes nem marketplace", () => {
    expect(phoneKey("+55 (47) 99999-0000")).toBe(phoneKey("4799990000")); expect(phoneKey("11999990000")).not.toBe(phoneKey("47999990000"));
    expect(isMarketplace({ shipping_description: "Mercado Livre - Full" })).toBe(true); expect(isMarketplace(order())).toBe(false);
  });
  it("agrupa os motivos", () => { expect(groupReasons(["Produto não encontrado", "Nenhum produto achado", "Pedido não localizado com os dados"])[0]).toMatchObject({ label: "Produto não encontrado", count: 2 }); });
});
