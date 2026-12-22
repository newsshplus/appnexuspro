import { describe, expect, it } from "vitest";
import { afterSale, afterSaleReply, asksDiscount, backText, cartCommand, discountText, pointedText, quotedFrom, skuIn } from "../../supabase/functions/_shared/bot-sale";
import { parseOffer } from "../../supabase/functions/_shared/bot-pick";
import { normalizeAstraWebhook } from "../../supabase/functions/_shared/whatsapp-astracall-webhook";
import { normalizeGoEvolutionWebhook } from "../../supabase/functions/_shared/whatsapp-go-evolution-webhook";

describe("vendas do robô", () => {
  it("mensagem marcada em cada API", () => {
    expect(quotedFrom({ id: "novo", context: { id: "w1", from: "55" } })?.id).toBe("w1");
    expect(quotedFrom({ id: "novo", type: "text" })).toBeNull();
    expect(quotedFrom({ text: "oi", contextInfo: { stanzaId: "e1", quotedMessage: { imageMessage: { caption: "Trena" } } } })).toEqual({ id: "e1", text: "Trena" });
    expect(quotedFrom({ contextInfo: { externalAdReply: {} } })).toBeNull();
    expect(quotedFrom({ id: 9, content_attributes: { in_reply_to_external_id: "c1" } })?.id).toBe("c1");
    const g: any = normalizeGoEvolutionWebhook({ event: "Message", data: { key: { id: "g", remoteJid: "55@s.whatsapp.net" }, message: { extendedTextMessage: { text: "esse", contextInfo: { stanzaID: "g0" } } } } });
    expect(g.message.quoted.id).toBe("g0");
    const a: any = normalizeAstraWebhook({ event: "message", data: { id: "a", chat: "55@s.whatsapp.net", text: "esse", quoted: { id: "a0", text: "Card" } } });
    expect(a.message.quoted).toEqual({ id: "a0", text: "Card" });
    const plainMsg: any = normalizeAstraWebhook({ event: "message", data: { id: "a", chat: "55@s.whatsapp.net", text: "oi", key: { id: "a" } } });
    expect(plainMsg.message.quoted).toBeNull();
    expect(skuIn("Trena\nSKU 100\nhttps://x")).toBe("100"); expect(skuIn("A (SKU 1) | B (SKU 2)")).toBe("");
    expect(pointedText("quero esse", "Trena SKU 100")).toBe("quero esse (SKU 100)"); expect(pointedText("cadê meu pedido", "SKU 100")).toBe("cadê meu pedido");
  });
  it("desconto", () => {
    for (const t of ["tem desconto?", "consegue fazer um desconto pra mim?", "tem cupom?", "faz mais barato?", "qual o melhor preço?", "faz por 250?"]) expect(asksDiscount(t), t).not.toBeNull();
    for (const t of ["tem desconto na furadeira bosch?", "quanto custa a trena?", "quero 2", "tem mais barato?"]) expect(asksDiscount(t), t).toBeNull();
    expect(asksDiscount("faz por R$ 1.250,00?")?.offer).toBe(1250);
    expect(discountText("a trena", 100).replace(/\u00a0/g, " ")).toContain("de R$ 100,00 por *R$ 90,00*");
  });
  it("carrinho", () => {
    for (const t of ["o que tem no meu carrinho?", "meu carrinho", "quanto deu tudo?", "qual o total?"]) expect(cartCommand(t), t).toBe("show");
    for (const t of ["esvazia o carrinho", "cancela o carrinho", "tira tudo"]) expect(cartCommand(t), t).toBe("clear");
    for (const t of ["coloca no carrinho", "quanto custa o carrinho de mão?", "não limpa o carrinho", "quanto fica o frete?", "quanto fica o carrinho de ferramentas?"]) expect(cartCommand(t), t).toBeNull();
  });
  it("pós-venda", () => {
    const k = (t: string) => afterSale(t)?.kind ?? null;
    expect(k("quero cancelar meu pedido")).toBe("cancelar"); expect(k("quero trocar o produto que comprei")).toBe("troca"); expect(k("a furadeira chegou quebrada")).toBe("problema");
    expect(k("veio o produto errado")).toBe("problema"); expect(k("preciso mudar o endereço de entrega")).toBe("endereco"); expect(k("comprei uma serra e parou de funcionar")).toBe("problema");
    for (const t of ["e se vier com defeito?", "qual o prazo de troca?", "quero trocar a cor", "chegou a furadeira?", "tem serra sem defeito?", "cancela"]) expect(k(t), t).toBeNull();
    expect(afterSaleReply({ kind: "problema", label: "" }, { number: "123", stage: "entregue" })).toContain("pedido 123 (entregue)");
  });
  it("voltou ao estoque", () => {
    expect(parseOffer(backText("Ana", "Trena 5m", "TR-5", 50, 2))).toEqual([{ sku: "TR-5", quantity: 2 }]); expect(parseOffer("oi")).toEqual([]);
  });
});
