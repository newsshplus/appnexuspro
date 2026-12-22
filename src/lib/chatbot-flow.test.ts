import { describe, expect, it } from "vitest";
import { adFromContext, adFromMetaReferral, adImageUrl, buttonReplyFrom, buttonReplyText, cartSummary, changeCart, captionOf, followupText, lastBurst, orderByVisual, parseVisualMatches, photoHandoffReason, photoKind, photoNote, pickCatalogText, searchableText, skuWasShown, withAdBlock, withoutAdBlock } from "../../supabase/functions/_shared/chatbot-flow";
import { adReferralProduct, findHumanHandoffRequest, normalizeAdReferral, parseChatbotDecision } from "../../supabase/functions/_shared/whatsapp-chatbot";
import { normalizeMetaMessage } from "../../supabase/functions/_shared/whatsapp-meta-webhook";
import { normalizeAstraWebhook } from "../../supabase/functions/_shared/whatsapp-astracall-webhook";
import { normalizeGoEvolutionWebhook } from "../../supabase/functions/_shared/whatsapp-go-evolution-webhook";
import { mediaCaption } from "@/components/whatsapp/MessageMedia";

const adBody = "A Furadeira de Impacto 650W BOSCH é perfeita para sua obra.\nCompre agora com 10% de desconto";

describe("anúncio em todas as APIs", () => {
  it("API oficial: referral vira o produto do anúncio e mantém o texto do cliente", () => {
    const m = normalizeMetaMessage({ type: "text", text: { body: "Olá, tenho interesse" }, referral: { headline: "Converse conosco", body: adBody, source_url: "https://fb.me/x", source_id: "1", image_url: "https://scontent.example/a.jpg", ctwa_clid: "abc" } });
    expect(adReferralProduct(m.content)).toBe("Furadeira de Impacto 650W BOSCH");
    expect(withoutAdBlock(m.content)).toBe("Olá, tenho interesse");
    expect(adImageUrl(m.content)).toBe("https://scontent.example/a.jpg");
    expect(normalizeAdReferral(m.content)).not.toContain("ctwa_clid");
  });
  it("AstraCall/CHCall e GoEvolution: externalAdReply", () => {
    const ctx = { contextInfo: { externalAdReply: { title: "Oferta", body: adBody, sourceUrl: "https://fb.me/x", sourceId: "9", showAdAttribution: true } } };
    const astra = normalizeAstraWebhook({ event: "message", data: { id: "1", chat: "5547@s.whatsapp.net", text: "oi", ...ctx } }) as any;
    const go = normalizeGoEvolutionWebhook({ event: "Message", data: { key: { id: "1", remoteJid: "5547@s.whatsapp.net" }, message: { extendedTextMessage: { text: "oi", ...ctx } } } }) as any;
    for (const text of [astra.message.text, go.message.text]) {
      expect(adReferralProduct(text)).toBe("Furadeira de Impacto 650W BOSCH");
      expect(withoutAdBlock(text)).toBe("oi");
    }
  });
  it("prévia comum de link não é anúncio e o bloco não duplica", () => {
    expect(adFromContext({ contextInfo: { externalAdReply: { title: "Site", body: "x", sourceUrl: "https://a.b" } } })).toBe("");
    expect(adFromMetaReferral(undefined)).toBe("");
    const once = withAdBlock("oi", adFromMetaReferral({ headline: "A", body: "B" }));
    expect(withAdBlock(once, adFromMetaReferral({ headline: "A", body: "B" }))).toBe(once);
  });
});

describe("botões dos cards", () => {
  it("levam o SKU escolhido em cada formato", () => {
    expect(buttonReplyText("quero:ABC-1", "Quero o 1º")).toBe("Quero este produto (SKU ABC-1)");
    expect(buttonReplyText("outro", "Sim")).toBe("Sim");
    expect(normalizeMetaMessage({ type: "interactive", interactive: { button_reply: { id: "quero:77", title: "Quero este" } } }).content).toContain("SKU 77");
    expect(buttonReplyFrom({ interactiveResponseMessage: { nativeFlowResponseMessage: { paramsJson: '{"id":"quero:88"}' } } })).toContain("SKU 88");
    expect(buttonReplyFrom({ conversation: "oi" })).toBe("");
  });
});

describe("foto e áudio", () => {
  it("a foto lida vira busca e a legenda é preservada", () => {
    const n = photoNote("tem esse?", "furadeira bosch gsb 13", "cor azul | [mandril]");
    expect(searchableText(n)).toBe("quanto custa furadeira bosch gsb 13");
    expect(captionOf(n)).toBe("tem esse?");
    expect(captionOf("[imagem]")).toBe("");
    expect(searchableText(photoNote("oi", "", "uma paisagem"))).toBe("oi");
    expect(searchableText("[áudio transcrito] tem serra mármore?")).toBe("tem serra mármore?");
    expect(mediaCaption(n)).toBe("tem esse?\n🔎 IA viu na foto: cor azul mandril");
    expect(mediaCaption("[image]")).toBe("");
  });
  it("comprovante, nota e defeito vão para uma pessoa; produto não", () => {
    expect(photoHandoffReason(photoKind("Nota fiscal"))).toContain("nota fiscal");
    expect(photoHandoffReason(photoKind("comprovante"))).toContain("comprovante");
    expect(photoHandoffReason(photoKind("defeito"))).toContain("defeito");
    expect(photoHandoffReason(photoKind(undefined))).toBeNull();
  });
  it("comparação visual: iguais primeiro, diferentes fora, SKU inventado ignorado", () => {
    const m = parseVisualMatches('```json\n{"comparacao":[{"sku":"A","resultado":"diferente"},{"sku":"B","resultado":"parecido"},{"sku":"C","resultado":"Igual"},{"sku":"X","resultado":"igual"}]}```', ["A", "B", "C"]);
    expect(orderByVisual([{ sku: "A" }, { sku: "B" }, { sku: "D" }, { sku: "C" }], m).map((p) => p.sku)).toEqual(["C", "B", "D"]);
    expect(parseVisualMatches("sem json", ["A"])).toEqual([]);
  });
  it("mensagens em sequência viram um pedido só", () => {
    const b = lastBurst([{ direction: "in", content: "antiga" }, { direction: "out" }, { direction: "in", content: "oi" }, { direction: "in", content: "tem furadeira?" }, { direction: "in", content: "obrigado" }]);
    expect(b.map((x) => x.content)).toEqual(["oi", "tem furadeira?", "obrigado"]);
    expect(pickCatalogText(b.map((x) => x.content!), (t) => /tem /.test(t), () => false)).toBe("tem furadeira?");
    expect(pickCatalogText(["[imagem]"], () => false, () => false)).toBe("");
  });
});

describe("carrinho", () => {
  const cart = [{ sku: "A", name: "Serra", quantity: 1, unit_price: 100 }];
  it("soma, troca e tira", () => {
    expect(changeCart(cart, "add_item", { sku: "A", name: "Serra" }, 2)[0].quantity).toBe(3);
    expect(changeCart(cart, "set_quantity", { sku: "A", name: "Serra" }, 2)[0].quantity).toBe(2);
    expect(changeCart(cart, "remove_item", { sku: "A", name: "Serra" }, 0)).toEqual([]);
    expect(cartSummary(changeCart(cart, "add_item", { sku: "B", name: "Disco", price: 10.5 }, 2)).replace(/\u00a0/g, " ")).toContain("R$ 121,00");
    expect(cartSummary([{ sku: "B", name: "Disco", quantity: 1, unit_price: null }])).not.toContain("Total");
    expect(parseChatbotDecision('{"reply":"ok","confidence":1,"cart_action":"remove_item","sku":"A"}')?.cartAction).toBe("remove_item");
  });
  it("só aceita SKU já mostrado", () => {
    expect(skuWasShown("123", "ATENDIMENTO: Serra (SKU 123)")).toBe(true);
    expect(skuWasShown("123", "ATENDIMENTO: Serra (SKU 1234)")).toBe(false);
    expect(skuWasShown("A", "", cart)).toBe(true);
  });
});

describe("retomada", () => {
  it("acrescenta carrinho, link ou produto e respeita os marcadores", () => {
    const items = [{ sku: "A", name: "Serra", quantity: 2 }];
    expect(followupText("Olá {nome}!", "Ana", { items, checkoutUrl: "https://l" })).toBe("Olá Ana!\n\nSeu carrinho continua guardado:\n• 2x Serra\n\nPara finalizar, é só abrir: https://l");
    expect(followupText("Olá {nome}, tudo bem?", "", { product: { name: "Disco", link: "https://d" } })).toBe("Olá, tudo bem?\n\nVocê estava vendo: Disco\nhttps://d");
    expect(followupText("Ainda quer {produto}?", "", { items })).toBe("Ainda quer Serra?");
    expect(followupText("Oi", "", {})).toBe("Oi");
  });
});

describe("pedido de atendente", () => {
  it("não confunde dúvida de produto com pedido de pessoa", () => {
    for (const t of ["suporta o peso de uma pessoa?", "você é vendedor?", "serve para processo de solda?", "tem banco para pessoa alta?"]) expect(findHumanHandoffRequest(t)).toBeNull();
    for (const t of ["quero falar com uma pessoa", "quero falar com um vendedor", "me passa para uma vendedora", "atendimento humano", "Reclamação", "quero cancelar", "vou abrir um processo", "tem uma pessoa real aí?"]) expect(findHumanHandoffRequest(t)).not.toBeNull();
  });
});
