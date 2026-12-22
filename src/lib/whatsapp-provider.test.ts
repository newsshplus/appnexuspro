import { afterEach, describe, expect, it, vi } from "vitest";
import { sendWhatsAppMessage } from "../../supabase/functions/_shared/whatsapp-provider";

describe("NexusPro WhatsApp provider adapter", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("sends text through the Meta Cloud API using the inbox credentials", async () => {
    const fetchMock = vi.fn().mockResolvedValue(new Response(JSON.stringify({
      messages: [{ id: "wamid.meta-123" }],
    }), { status: 200, headers: { "Content-Type": "application/json" } }));
    vi.stubGlobal("fetch", fetchMock);

    const response = await sendWhatsAppMessage({
      provider: "meta_cloud_api",
      inbox: {},
      secrets: {
        metaAccessToken: "secret-token",
        metaPhoneNumberId: "123456789",
        metaApiVersion: "v23.0",
      },
      phone: "5511999999999",
      content: "Olá!",
    });

    expect(response.ok).toBe(true);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(fetchMock.mock.calls[0][0]).toBe("https://graph.facebook.com/v23.0/123456789/messages");
    const options = fetchMock.mock.calls[0][1] as RequestInit;
    expect((options.headers as Record<string, string>).Authorization).toBe("Bearer secret-token");
    expect(JSON.parse(String(options.body))).toMatchObject({
      messaging_product: "whatsapp",
      to: "5511999999999",
      type: "text",
      text: { body: "Olá!", preview_url: false },
    });
  });

  it("sends Meta media using the supported Cloud API link payload", async () => {
    const fetchMock = vi.fn().mockResolvedValue(new Response(JSON.stringify({
      messages: [{ id: "wamid.media-123" }],
    }), { status: 200, headers: { "Content-Type": "application/json" } }));
    vi.stubGlobal("fetch", fetchMock);

    const response = await sendWhatsAppMessage({
      provider: "meta_cloud_api",
      inbox: {},
      secrets: {
        metaAccessToken: "secret-token",
        metaPhoneNumberId: "123456789",
        metaApiVersion: "v23.0",
      },
      phone: "5511999999999",
      content: "foto",
      mediaUrl: "https://example.com/image.jpg",
      mediaType: "image",
    });

    expect(response.ok).toBe(true);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    const options = fetchMock.mock.calls[0][1] as RequestInit;
    expect(JSON.parse(String(options.body))).toMatchObject({
      messaging_product: "whatsapp",
      to: "5511999999999",
      type: "image",
      image: { link: "https://example.com/image.jpg", caption: "foto" },
    });
  });

  it("keeps existing Evolution text delivery compatible", async () => {
    const fetchMock = vi.fn().mockResolvedValue(new Response(JSON.stringify({
      key: { id: "evo-123" },
    }), { status: 200, headers: { "Content-Type": "application/json" } }));
    vi.stubGlobal("fetch", fetchMock);

    const response = await sendWhatsAppMessage({
      provider: "evolution_api",
      inbox: { evolution_api_url: "https://evo.example", instance_name: "sales" },
      secrets: { evolutionApiKey: "evo-secret" },
      phone: "5511999999999",
      content: "Olá!",
    });

    expect(response.ok).toBe(true);
    expect(fetchMock.mock.calls[0][0]).toBe("https://evo.example/message/sendText/sales");
    const options = fetchMock.mock.calls[0][1] as RequestInit;
    expect((options.headers as Record<string, string>).apikey).toBe("evo-secret");
    expect(JSON.parse(String(options.body))).toEqual({ number: "5511999999999", text: "Olá!" });
  });


  it("sends Meta quick-reply buttons using the official interactive payload", async () => {
    const fetchMock = vi.fn().mockResolvedValue(new Response(JSON.stringify({ messages: [{ id: "wamid.buttons-1" }] }), { status: 200 }));
    vi.stubGlobal("fetch", fetchMock);
    const response = await sendWhatsAppMessage({
      provider: "meta_cloud_api",
      inbox: {},
      secrets: { metaAccessToken: "secret-token", metaPhoneNumberId: "123456789", metaApiVersion: "v23.0" },
      phone: "5511999999999",
      content: "Como podemos ajudar?",
      interactive: { kind: "buttons", body: "Como podemos ajudar?", buttons: [{ id: "sales", text: "Vendas" }, { id: "support", text: "Suporte" }] },
    });
    expect(response.ok).toBe(true);
    const payload = JSON.parse(String((fetchMock.mock.calls[0][1] as RequestInit).body));
    expect(payload.interactive.action.buttons).toEqual([
      { type: "reply", reply: { id: "sales", title: "Vendas" } },
      { type: "reply", reply: { id: "support", title: "Suporte" } },
    ]);
  });

  it("sends a CHCall carousel to the documented session endpoint", async () => {
    const fetchMock = vi.fn().mockResolvedValue(new Response(JSON.stringify({ id: "chcall-carousel-1" }), { status: 200 }));
    vi.stubGlobal("fetch", fetchMock);
    const response = await sendWhatsAppMessage({
      provider: "astracall_api",
      inbox: { evolution_api_url: "https://chcall.example/api", instance_name: "session-01" },
      secrets: { evolutionApiKey: "chcall-secret" },
      phone: "5511999999999",
      content: "Veja as opções",
      interactive: {
        kind: "carousel",
        body: "Veja as opções",
        cards: [{ imageUrl: "https://cdn.example/item.jpg", title: "Produto", body: "Descrição", buttons: [{ id: "open", text: "Ver produto", type: "cta_url", value: "https://shop.example/item" }] }],
      },
    });
    expect(response.ok).toBe(true);
    expect(fetchMock.mock.calls[0][0]).toBe("https://chcall.example/api/sessions/session-01/messages/carousel");
    const payload = JSON.parse(String((fetchMock.mock.calls[0][1] as RequestInit).body));
    expect(payload.cards[0].buttons[0]).toMatchObject({ type: "cta_url", url: "https://shop.example/item" });
  });

  it("rejects interactive payloads for GoEvolution until its installed version is validated", async () => {
    const fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);
    const response = await sendWhatsAppMessage({
      provider: "go_evolution_api",
      inbox: { evolution_api_url: "https://go.example", instance_name: "session" },
      secrets: { evolutionApiKey: "secret" },
      phone: "5511999999999",
      content: "Escolha",
      interactive: { kind: "buttons", body: "Escolha", buttons: [{ id: "yes", text: "Sim" }] },
    });
    expect(response.status).toBe(422);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("fails closed for an unknown provider before checking inbox credentials", async () => {
    const fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);

    const response = await sendWhatsAppMessage({
      provider: "unknown_provider",
      inbox: {},
      secrets: {},
      phone: "5511999999999",
      content: "Olá!",
    });

    expect(response.status).toBe(422);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("sends AstraCall text through the existing session and authenticates the client", async () => {
    const fetchMock = vi.fn().mockResolvedValue(new Response(JSON.stringify({ id: "astra-text-1" }), { status: 200 }));
    vi.stubGlobal("fetch", fetchMock);
    const response = await sendWhatsAppMessage({
      provider: "astracall_api",
      inbox: { id: "inbox-123", evolution_api_url: "https://astra.example", instance_name: "session-01" },
      secrets: { evolutionApiKey: "astra-secret" },
      phone: "351910000000",
      content: "Teste AstraCall",
    });
    expect(response.ok).toBe(true);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(fetchMock.mock.calls[0][0]).toBe("https://astra.example/api/sessions/session-01/messages/text");
    const options = fetchMock.mock.calls[0][1] as RequestInit;
    expect(options.headers).toMatchObject({
      apikey: "astra-secret",
      "X-API-Key": "astra-secret",
      "X-Client-Id": "bebrave-inbox-123",
    });
    expect(JSON.parse(String(options.body))).toMatchObject({ to: "351910000000", text: "Teste AstraCall" });
  });

  it("sends AstraCall media through the selected existing session", async () => {
    const fetchMock = vi.fn().mockResolvedValue(new Response(JSON.stringify({ id: "astra-media-1" }), { status: 200 }));
    vi.stubGlobal("fetch", fetchMock);
    const response = await sendWhatsAppMessage({
      provider: "astracall_api",
      inbox: { evolution_api_url: "https://astra.example/api", instance_name: "session-01" },
      secrets: { evolutionApiKey: "astra-secret" },
      phone: "351910000000",
      content: "Documento",
      mediaUrl: "https://cdn.example/invoice.pdf",
      mediaType: "document",
      mediaName: "invoice.pdf",
    });
    expect(response.ok).toBe(true);
    expect(fetchMock.mock.calls[0][0]).toBe("https://astra.example/api/sessions/session-01/messages/document");
    const payload = JSON.parse(String((fetchMock.mock.calls[0][1] as RequestInit).body));
    expect(payload).toMatchObject({
      to: "351910000000", type: "document",
      base64: "https://cdn.example/invoice.pdf", media: "https://cdn.example/invoice.pdf", fileName: "invoice.pdf",
    });
  });

  it("sends GoEvolution text to the configured existing instance", async () => {
    const fetchMock = vi.fn().mockResolvedValue(new Response(JSON.stringify({ key: { id: "go-text-1" } }), { status: 200 }));
    vi.stubGlobal("fetch", fetchMock);
    const response = await sendWhatsAppMessage({
      provider: "go_evolution_api",
      inbox: { evolution_api_url: "https://go.example", instance_name: "123e4567-e89b-12d3-a456-426614174000" },
      secrets: { evolutionApiKey: "go-secret" },
      phone: "351910000000",
      content: "Teste GoEvolution",
    });
    expect(response.ok).toBe(true);
    expect(fetchMock.mock.calls[0][0]).toBe("https://go.example/send/text");
    const options = fetchMock.mock.calls[0][1] as RequestInit;
    expect(options.headers).toMatchObject({
      apikey: "go-secret", Authorization: "Bearer go-secret",
      instanceId: "123e4567-e89b-12d3-a456-426614174000",
    });
    expect(JSON.parse(String(options.body))).toEqual({ number: "351910000000", text: "Teste GoEvolution" });
  });

  it("sends GoEvolution media to the configured existing instance", async () => {
    const fetchMock = vi.fn().mockResolvedValue(new Response(JSON.stringify({ key: { id: "go-media-1" } }), { status: 200 }));
    vi.stubGlobal("fetch", fetchMock);
    const response = await sendWhatsAppMessage({
      provider: "go_evolution_api",
      inbox: { evolution_api_url: "https://go.example", instance_name: "session-01" },
      secrets: { evolutionApiKey: "go-secret" },
      phone: "351910000000",
      content: "Imagem de teste",
      mediaUrl: "https://cdn.example/photo.jpg",
      mediaType: "image",
      mediaName: "photo.jpg",
    });
    expect(response.ok).toBe(true);
    expect(fetchMock.mock.calls[0][0]).toBe("https://go.example/send/media");
    const payload = JSON.parse(String((fetchMock.mock.calls[0][1] as RequestInit).body));
    expect(payload).toMatchObject({
      number: "351910000000", type: "image", url: "https://cdn.example/photo.jpg",
      fileName: "photo.jpg", caption: "Imagem de teste",
    });
  });

});

describe("card de produto em todas as APIs", () => {
  afterEach(() => { vi.unstubAllGlobals(); });
  const product = { kind: "product" as const, body: "*Serra*\nR$ 10,00", url: "https://loja/serra", imageUrl: "https://loja/serra.jpg", buttonText: "Ver produto" };
  const send = async (provider: string) => {
    const f = vi.fn().mockResolvedValue(new Response("{}", { status: 200 }));
    vi.stubGlobal("fetch", f);
    const r = await sendWhatsAppMessage({ provider, inbox: { evolution_api_url: "https://api.x", instance_name: "s" }, secrets: { evolutionApiKey: "k", metaAccessToken: "t", metaPhoneNumberId: "1", metaApiVersion: "v23.0" }, phone: "55", content: "x", interactive: product });
    return { ok: r.ok, body: JSON.parse(String((f.mock.calls[0][1] as RequestInit).body)) };
  };
  it("Meta usa foto com botão de link", async () => {
    const { body } = await send("meta_cloud_api");
    expect(body.interactive).toMatchObject({ type: "cta_url", header: { type: "image", image: { link: product.imageUrl } }, action: { name: "cta_url", parameters: { display_text: "Ver produto", url: product.url } } });
  });
  it("Evolution e GoEvolution mandam a foto com preço e link na legenda", async () => {
    for (const p of ["evolution_api", "go_evolution_api"]) {
      const { ok, body } = await send(p);
      expect(ok).toBe(true);
      expect(body.caption).toContain(product.url);
      expect(body.media || body.url).toBe(product.imageUrl);
    }
  });
});
