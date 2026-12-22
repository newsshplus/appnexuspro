// Normalização dos eventos recebidos do webhook AstraCall/CHCall.
// Mantém o formato interno único usado pelo webhook WhatsApp do NexusPro.
import { quotedFrom, type Quoted } from "./bot-sale.ts";
import { adFromContext, buttonReplyFrom, withAdBlock } from "./chatbot-flow.ts";
export type AstraWebhookMessage = {
  id: string;
  chat: string;
  fromMe: boolean;
  text: string;
  pushName: string;
  timestamp: number;
  mediaType: string | null;
  mediaMime: string | null;
  mediaName: string | null;
  mediaUrl: string | null;
  mediaBase64: string | null;
  quoted?: Quoted | null;
};

export type AstraWebhookEvent =
  | { kind: "message"; message: AstraWebhookMessage }
  | { kind: "status"; updates: Array<{ id: string; status: "sent" | "delivered" | "read" }> }
  | { kind: "connection"; state: "open" | "close" | "connecting" }
  | { kind: "qr"; value: string }
  | { kind: "reaction" | "ignore" };

const record = (value: unknown): Record<string, any> =>
  value && typeof value === "object" ? value as Record<string, any> : {};
const text = (...values: unknown[]): string => {
  const found = values.find(value => typeof value === "string" && value.trim());
  return typeof found === "string" ? found.trim() : "";
};
const deliveryStatus = (value: unknown): "sent" | "delivered" | "read" | null => {
  const raw = String(value ?? "").toLowerCase();
  if (/read|played|seen/.test(raw)) return "read";
  if (/deliver|receiv/.test(raw)) return "delivered";
  if (/sent|server/.test(raw)) return "sent";
  const numeric = Number(raw);
  if (!Number.isFinite(numeric)) return null;
  return numeric >= 3 ? "read" : numeric === 2 ? "delivered" : numeric === 1 ? "sent" : null;
};

export function normalizeAstraWebhook(payload: unknown): AstraWebhookEvent {
  const root = record(payload);
  const data = record(root.data ?? root);
  const event = text(root.event, data.event, root.type, data.type).toLowerCase().replace(/_/g, ".");
  if (event === "reaction" || event.includes("reaction")) return { kind: "reaction" };

  if (/ack|receipt|status|deliver|read/.test(event)) {
    const rawIds = [
      data.id, data.messageId, record(data.key).id,
      ...(Array.isArray(data.ids) ? data.ids : []),
      ...(Array.isArray(data.messageIds) ? data.messageIds : []),
      ...(Array.isArray(data.MessageIDs) ? data.MessageIDs : []),
    ];
    const ids = [...new Set(rawIds.filter((id): id is string => typeof id === "string" && id.trim().length > 0).map(id => id.trim()))];
    const status = deliveryStatus(data.status ?? data.ack ?? data.receipt ?? data.state ?? data.type ??
      (/read/.test(event) ? "read" : /deliver/.test(event) ? "delivered" : ""));
    if (!status || !ids.length || /-self$|^sender$|^retry$|^inactive$|^peer_msg$|error/.test(String(data.type ?? "").toLowerCase())) {
      return { kind: "ignore" };
    }
    return { kind: "status", updates: ids.map(id => ({ id, status })) };
  }

  if (/connection\.update|connection\.change/.test(event)) {
    const state = text(data.state, data.connection).toLowerCase();
    if (state === "open" || state === "connected") return { kind: "connection", state: "open" };
    if (state === "close" || state === "closed" || state === "disconnected") return { kind: "connection", state: "close" };
    if (state === "connecting") return { kind: "connection", state: "connecting" };
    return { kind: "ignore" };
  }
  if (/qrcode|qr\.code/.test(event)) {
    const qr = typeof data.qrcode === "string" ? data.qrcode : text(record(data.qrcode).base64, data.base64);
    return qr ? { kind: "qr", value: qr } : { kind: "ignore" };
  }

  if (!/^(message|messages\.upsert)$/.test(event) && !event.includes("message.received")) {
    return { kind: "ignore" };
  }
  const key = record(data.key);
  const chat = text(data.chat, data.remoteJid, data.from, data.sender, key.remoteJid);
  const id = text(data.id, data.messageId, key.id);
  if (!chat || !id || chat.endsWith("@g.us") || /^(status@broadcast|newsletter@broadcast)$/i.test(chat)) {
    return { kind: "ignore" };
  }
  const rawType = text(data.type).toLowerCase().replace(/_message$/, "");
  const mime = text(data.mimetype, record(data.media).mimetype);
  const mediaType = rawType === "ptt" || rawType === "voice" ? "audio"
    : rawType === "sticker" ? "image"
    : ["image", "video", "audio", "document"].includes(rawType) ? rawType
    : mime.startsWith("image/") ? "image" : mime.startsWith("video/") ? "video" : mime.startsWith("audio/") ? "audio"
    : data.mediaUrl || data.url || data.base64 || record(data.media).url || record(data.media).base64 ? "document" : null;
  const inner = record(data.message);
  const ad = adFromContext(inner.extendedTextMessage, inner.imageMessage, inner.videoMessage, data, inner);
  const messageText = text(buttonReplyFrom(inner, data), data.text, data.caption, data.conversation, data.body, record(data.message).conversation,
    record(data.message).extendedTextMessage && record(record(data.message).extendedTextMessage).text);
  return {
    kind: "message",
    message: {
      id, chat, fromMe: data.fromMe === true || key.fromMe === true,
      text: withAdBlock(messageText || (mediaType ? `[${mediaType}]` : ""), ad),
      pushName: text(data.pushName, data.senderName),
      timestamp: Number(data.timestamp ?? data.messageTimestamp) || Date.now() / 1000,
      mediaType, mediaMime: mime || null,
      mediaName: text(data.fileName, data.filename, record(data.media).fileName, record(data.media).filename) || null,
      mediaUrl: text(data.mediaUrl, data.url, record(data.media).mediaUrl, record(data.media).url) || null,
      mediaBase64: text(data.base64, record(data.media).base64) || null,
      quoted: quotedFrom(inner.extendedTextMessage, inner.imageMessage, inner.videoMessage, inner.audioMessage, inner.documentMessage, inner, data),
    },
  };
}
