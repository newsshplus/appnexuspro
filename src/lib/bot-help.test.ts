import { describe, expect, it } from "vitest";
import { helpAnswer, MATCH_ASK } from "../../supabase/functions/_shared/bot-help";
import { asksSpec, specText } from "../../supabase/functions/_shared/bot-product";
import { callbackAt } from "../../supabase/functions/_shared/bot-talk";

const h = (t: string, bot: string[] = []) => helpAnswer(t, { bot, remind: true });
describe("ajuda para concluir e ficha técnica", () => {
  it("reconhece cada assunto", () => {
    const cases: [string, string][] = [["meu cartão foi recusado", "card_refused"], ["não passou o cartão", "card_refused"], ["esqueci minha senha", "password"], ["não consigo entrar na minha conta", "password"], ["o link não abre", "link_broken"], ["não consigo finalizar a compra", "checkout_error"], ["deu erro no pagamento", "checkout_error"], ["meu cupom não funciona", "checkout_error"], ["o pix venceu", "new_payment"], ["quero segunda via do boleto", "new_payment"],
      ["achei mais barato na internet", "price_match_ask"], ["vocês cobrem o preço?", "price_match_ask"], ["vou pensar", "thinking"], ["depois eu volto", "thinking"], ["vou falar com meu marido", "thinking"], ["é golpe?", "trust"], ["essa loja é confiável?", "trust"], ["você é um robô?", "who"], ["quem é você?", "who"]];
    for (const [t, k] of cases) expect(h(t)?.kind, t).toBe(k);
  });
  it("não se mete no resto", () => {
    for (const t of ["aceita cartão?", "tem mais barato?", "vocês têm robô aspirador?", "essa furadeira é segura?", "cartão ou pix?", "paguei o boleto vencido", "vou pensar em levar duas, qual o preço?", "quanto tempo o boleto demora?", "tem link?", "o disjuntor não abre", "a trava dá erro", "vou ver a bosch"]) expect(h(t), t).toBeNull();
  });
  it("na segunda vez chama uma pessoa", () => {
    const first = h("o link não abre")!; expect(first.handoff).toBeUndefined();
    expect(h("ainda não funciona", [first.reply])?.handoff).toContain("não consegue concluir"); expect(h("deu erro no pagamento", [first.reply, "x"])?.handoff).toBeTruthy(); expect(h("ainda não funciona")).toBeNull();
    expect(h("R$ 250 no site X", [`${MATCH_ASK}.`])?.handoff).toContain("250"); expect(h("deixa", [`${MATCH_ASK}.`])).toBeNull();
    expect(callbackAt("me chama amanhã às 10h")).toBeTruthy();
  });
  it("ficha só com o que está no site", () => {
    const p = { sku: "1", name: "X", details: "Furadeira potente e com peso equilibrado.\nPotência: 700 W\nPeso: 1,8 kg\nGarantia: 6 meses\nItens inclusos:\n1 furadeira\n1 chave de mandril\nAplicações:\nmadeira" };
    const s = (t: string) => { const at = asksSpec(t); return at === null ? null : specText(p, at); };
    expect(s("qual o peso?")).toContain("Peso: 1,8 kg"); expect(s("tem garantia?")).toContain("6 meses"); expect(s("qual a potência dela?")).toContain("700 W");
    expect(s("o que vem junto?")).toContain("• 1 furadeira\n• 1 chave de mandril\n\nFicou"); expect(s("quantos rpm?")).toBeNull();
    for (const t of ["qual o peso da makita?", "a garantia cobre queda?", "quero uma de maior potência"]) expect(asksSpec(t), t).toBeNull();
  });
});
