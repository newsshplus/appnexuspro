import { describe, expect, it } from "vitest";
import { normalizeGoEvolutionWebhook } from "../../supabase/functions/_shared/whatsapp-go-evolution-webhook";

describe("GoEvolution webhook normalization", () => {
  it("normalizes text and outbound echo messages", () => {
    expect(normalizeGoEvolutionWebhook({ event: "MESSAGE", data: {
      key: { remoteJid: "351910000000@s.whatsapp.net", id: "in-1", fromMe: false },
      message: { conversation: "Olá" }, pushName: "Ana", timestamp: 1765700000,
    } })).toMatchObject({ kind: "message", message: { id: "in-1", text: "Olá", fromMe: false, pushName: "Ana" } });
    expect(normalizeGoEvolutionWebhook({ event: "MESSAGE", data: {
      key: { remoteJid: "351910000000@s.whatsapp.net", id: "out-1", fromMe: true },
      message: { extendedTextMessage: { text: "Resposta" } },
    } })).toMatchObject({ kind: "message", message: { id: "out-1", text: "Resposta", fromMe: true } });
  });

  it("normalizes media URL, MIME and filename", () => {
    expect(normalizeGoEvolutionWebhook({ event: "MESSAGE", data: {
      key: { remoteJid: "351910000000@s.whatsapp.net", id: "doc-1" },
      message: { documentMessage: { url: "https://cdn.example/file.pdf", mimetype: "application/pdf", fileName: "fatura.pdf" } },
    } })).toMatchObject({ kind: "message", message: {
      mediaType: "document", mediaUrl: "https://cdn.example/file.pdf", mediaMime: "application/pdf", mediaName: "fatura.pdf",
    } });
    expect(normalizeGoEvolutionWebhook({ event: "MESSAGE", data: {
      key: { remoteJid: "351910000000@s.whatsapp.net", id: "sticker-1" },
      message: { stickerMessage: { url: "https://cdn.example/sticker.webp", mimetype: "image/webp" } },
    } })).toMatchObject({ kind: "message", message: { mediaType: "image" } });
  });

  it("normalizes read receipts and ignores group and unrelated events", () => {
    expect(normalizeGoEvolutionWebhook({ event: "READ_RECEIPT", data: { key: { id: "out-2" }, status: "READ" } }))
      .toEqual({ kind: "status", updates: [{ id: "out-2", status: "read" }] });
    expect(normalizeGoEvolutionWebhook({ event: "MESSAGE", data: {
      key: { remoteJid: "120@g.us", id: "group-1" }, message: { conversation: "grupo" },
    } })).toEqual({ kind: "ignore" });
    expect(normalizeGoEvolutionWebhook({ event: "PRESENCE_UPDATE", data: {} })).toEqual({ kind: "ignore" });
  });
});
