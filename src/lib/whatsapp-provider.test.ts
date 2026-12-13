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
});
