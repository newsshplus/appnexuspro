import { describe, expect, it } from "vitest";
import { normalizeMetaMessage, verifyMetaSignature } from "../../supabase/functions/_shared/whatsapp-meta-webhook";

async function signatureFor(body: string, secret: string): Promise<string> {
  const key = await crypto.subtle.importKey(
    "raw",
    new TextEncoder().encode(secret),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"],
  );
  const digest = new Uint8Array(await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(body)));
  return "sha256=" + Array.from(digest, (byte) => byte.toString(16).padStart(2, "0")).join("");
}

describe("Meta WhatsApp webhook security and normalization", () => {
  it("accepts a valid X-Hub-Signature-256 HMAC", async () => {
    const body = JSON.stringify({ object: "whatsapp_business_account", entry: [] });
    const signature = await signatureFor(body, "app-secret");
    await expect(verifyMetaSignature(body, signature, "app-secret")).resolves.toBe(true);
  });

  it("rejects missing, malformed, and invalid signatures", async () => {
    const body = '{"entry":[]}';
    await expect(verifyMetaSignature(body, null, "app-secret")).resolves.toBe(false);
    await expect(verifyMetaSignature(body, "sha1=invalid", "app-secret")).resolves.toBe(false);
    await expect(verifyMetaSignature(body, "sha256=invalid", "app-secret")).resolves.toBe(false);
    await expect(verifyMetaSignature(body, "sha256=anything", "")).resolves.toBe(false);
  });

  it("normalizes text and interactive messages", () => {
    expect(normalizeMetaMessage({ type: "text", text: { body: "Olá" } })).toMatchObject({
      content: "Olá", mediaType: null,
    });
    expect(normalizeMetaMessage({
      type: "interactive",
      interactive: { button_reply: { title: "Confirmar" } },
    }).content).toBe("Confirmar");
  });

  it("preserves media metadata and captions", () => {
    expect(normalizeMetaMessage({
      type: "document",
      document: { caption: "Factura", mime_type: "application/pdf", filename: "factura.pdf" },
    })).toEqual({
      content: "Factura",
      mediaType: "document",
      mediaMime: "application/pdf",
      mediaName: "factura.pdf",
    });
  });
});
