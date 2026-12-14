import { describe, expect, it } from "vitest";
import { normalizeAstraWebhook } from "../../supabase/functions/_shared/whatsapp-astracall-webhook";

describe("AstraCall webhook normalization", () => {
  it("normalizes inbound and phone-originated text messages", () => {
    expect(normalizeAstraWebhook({ event: "message", data: { id: "m1", chat: "351910000000@s.whatsapp.net", text: "Olá", pushName: "Ana" } })).toMatchObject({
      kind: "message", message: { id: "m1", chat: "351910000000@s.whatsapp.net", text: "Olá", fromMe: false, pushName: "Ana" },
    });
    expect(normalizeAstraWebhook({ event: "messages_upsert", data: { id: "m2", chat: "351910000000@s.whatsapp.net", text: "Resposta", fromMe: true } })).toMatchObject({
      kind: "message", message: { id: "m2", fromMe: true, text: "Resposta" },
    });
  });

  it("normalizes media metadata and ignores group/status messages", () => {
    expect(normalizeAstraWebhook({ event: "message", data: { id: "m3", chat: "351910000000@s.whatsapp.net", type: "image", mimetype: "image/jpeg", mediaUrl: "https://cdn.example/image.jpg" } })).toMatchObject({
      kind: "message", message: { mediaType: "image", mediaMime: "image/jpeg", mediaUrl: "https://cdn.example/image.jpg" },
    });
    expect(normalizeAstraWebhook({ event: "message", data: { id: "m4", chat: "120@g.us", text: "grupo" } })).toEqual({ kind: "ignore" });
    expect(normalizeAstraWebhook({ event: "message", data: { id: "m5", chat: "status@broadcast", text: "status" } })).toEqual({ kind: "ignore" });
  });

  it("normalizes delivery receipts and excludes self receipts", () => {
    expect(normalizeAstraWebhook({ event: "message.ack", data: { id: "out-1", status: 3 } })).toEqual({
      kind: "status", updates: [{ id: "out-1", status: "read" }],
    });
    expect(normalizeAstraWebhook({ event: "message.receipt", data: { id: "out-2", type: "sender" } })).toEqual({ kind: "ignore" });
  });

  it("recognizes connection, QR, and reaction events without treating them as messages", () => {
    expect(normalizeAstraWebhook({ event: "connection.update", data: { state: "open" } })).toEqual({ kind: "connection", state: "open" });
    expect(normalizeAstraWebhook({ event: "qrcode.updated", data: { base64: "data:image/png;base64,abc" } })).toEqual({ kind: "qr", value: "data:image/png;base64,abc" });
    expect(normalizeAstraWebhook({ event: "reaction", data: { messageId: "m1", emoji: "👍" } })).toEqual({ kind: "reaction" });
  });
});


describe("AstraCall webhook media persistence contract", () => {
  it("normalizes nested media payloads and maps stickers to image-compatible storage", () => {
    expect(normalizeAstraWebhook({ event: "message", data: { id: "m6", chat: "351910000000@s.whatsapp.net", type: "document", media: { mimetype: "application/pdf", url: "https://cdn.example/file.pdf", filename: "factura.pdf" } } })).toMatchObject({
      kind: "message", message: { mediaType: "document", mediaMime: "application/pdf", mediaUrl: "https://cdn.example/file.pdf" },
    });
    expect(normalizeAstraWebhook({ event: "message", data: { id: "m7", chat: "351910000000@s.whatsapp.net", type: "sticker", mimetype: "image/webp", mediaUrl: "https://cdn.example/sticker.webp" } })).toMatchObject({
      kind: "message", message: { mediaType: "image", mediaMime: "image/webp", mediaUrl: "https://cdn.example/sticker.webp" },
    });
  });
});
