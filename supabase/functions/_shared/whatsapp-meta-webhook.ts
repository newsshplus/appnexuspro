import { adFromMetaReferral, buttonReplyText, withAdBlock } from "./chatbot-flow.ts";
// Helpers puros para validação e normalização dos eventos da Meta WhatsApp.
export function constantTimeEqual(a: string, b: string): boolean {
  const x = new TextEncoder().encode(a);
  const y = new TextEncoder().encode(b);
  if (x.length !== y.length) return false;
  let diff = 0;
  for (let i = 0; i < x.length; i++) diff |= x[i] ^ y[i];
  return diff === 0;
}

export async function verifyMetaSignature(rawBody: string, signature: string | null, appSecret: string): Promise<boolean> {
  if (!signature?.startsWith("sha256=") || !appSecret) return false;
  const key = await crypto.subtle.importKey(
    "raw", new TextEncoder().encode(appSecret), { name: "HMAC", hash: "SHA-256" }, false, ["sign"],
  );
  const digest = new Uint8Array(await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(rawBody)));
  const hex = Array.from(digest, (byte) => byte.toString(16).padStart(2, "0")).join("");
  return constantTimeEqual(signature.slice(7).toLowerCase(), hex);
}

export function normalizeMetaMessage(message: any): { content: string; mediaType: string | null; mediaMime: string | null; mediaName: string | null } {
  const type = String(message?.type || "");
  const node = message?.[type] || {};
  const content = type === "text" ? node.body
    : type === "interactive" ? (buttonReplyText(node.button_reply?.id ?? node.list_reply?.id, node.button_reply?.title ?? node.list_reply?.title) || "[interação]")
    : type === "button" ? (node.text || "[botão]")
    : type === "location" ? "[localização]"
    : type === "contacts" ? "[contacto]"
    : type === "reaction" ? (node.emoji || "[reação]")
    : ["image", "audio", "video", "document", "sticker"].includes(type)
      ? (node.caption || `[${type === "sticker" ? "sticker" : type}]`)
      : "[mensagem]";
  const mediaType = ["image", "audio", "video", "document", "sticker"].includes(type)
    ? (type === "sticker" ? "image" : type) : null;
  return {
    content: withAdBlock(String(content || "[mensagem]"), adFromMetaReferral(message?.referral)),
    mediaType,
    mediaMime: node.mime_type || null,
    mediaName: node.filename || null,
  };
}


