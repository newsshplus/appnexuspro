import { quotedFrom } from "./bot-sale.ts";
import { adFromContext, buttonReplyFrom, withAdBlock } from "./chatbot-flow.ts";
import type { AstraWebhookMessage, AstraWebhookEvent } from "./whatsapp-astracall-webhook.ts";

const record = (value: unknown): Record<string, any> =>
  value && typeof value === "object" ? value as Record<string, any> : {};
const firstText = (...values: unknown[]): string => {
  const found = values.find(value => typeof value === "string" && value.trim());
  return typeof found === "string" ? found.trim() : "";
};
const statusOf = (value: unknown): "sent" | "delivered" | "read" | null => {
  const raw = String(value ?? "").toLowerCase();
  if (/read|played|seen/.test(raw)) return "read";
  if (/deliver|receive/.test(raw)) return "delivered";
  if (/sent|server/.test(raw)) return "sent";
  const n = Number(raw);
  return n === 1 ? "sent" : n === 2 ? "delivered" : n >= 3 ? "read" : null;
};

export function normalizeGoEvolutionWebhook(payload: unknown): AstraWebhookEvent {
  const root = record(payload);
  const data = record(root.data ?? root);
  const key = record(data.key);
  const event = firstText(root.event, root.type, data.event, data.type).toLowerCase().replace(/_/g, ".");
  if (/read.receipt|ack|receipt|status/.test(event)) {
    const id = firstText(data.id, data.messageId, key.id, record(data.message).id);
    const status = statusOf(data.status ?? data.ack ?? data.receipt ?? data.state ?? (/read/.test(event) ? "read" : ""));
    return id && status ? { kind: "status", updates: [{ id, status }] } : { kind: "ignore" };
  }
  if (/connection/.test(event)) {
    const state = firstText(data.state, data.connection).toLowerCase();
    if (["open", "connected"].includes(state)) return { kind: "connection", state: "open" };
    if (["close", "closed", "disconnected"].includes(state)) return { kind: "connection", state: "close" };
    if (state === "connecting") return { kind: "connection", state: "connecting" };
    return { kind: "ignore" };
  }
  if (!["message", "messages.upsert", "message.upsert"].includes(event)) return { kind: "ignore" };

  const remoteJid = firstText(key.remoteJid, data.remoteJid, data.chat, data.from);
  const id = firstText(key.id, data.id, data.messageId);
  if (!remoteJid || !id || remoteJid.endsWith("@g.us") || /^(status@broadcast|newsletter@broadcast)$/i.test(remoteJid)) return { kind: "ignore" };
  const message = record(data.message);
  const image = record(message.imageMessage);
  const video = record(message.videoMessage);
  const audio = record(message.audioMessage);
  const document = record(message.documentMessage);
  const sticker = record(message.stickerMessage);
  const media = Object.keys(image).length ? { node: image, type: "image" }
    : Object.keys(video).length ? { node: video, type: "video" }
    : Object.keys(audio).length ? { node: audio, type: "audio" }
    : Object.keys(document).length ? { node: document, type: "document" }
    : Object.keys(sticker).length ? { node: sticker, type: "image" } : null;
  const ad = adFromContext(message.extendedTextMessage, image, video, data, message);
  const text = firstText(buttonReplyFrom(message, data), message.conversation, record(message.extendedTextMessage).text,
    image.caption, video.caption, document.caption, data.text, data.body);
  const timestampRaw = Number(data.timestamp ?? data.messageTimestamp) || Date.now();
  const timestamp = timestampRaw > 1e12 ? Math.floor(timestampRaw / 1000) : timestampRaw;
  const normalized: AstraWebhookMessage = {
    id,
    chat: remoteJid,
    fromMe: key.fromMe === true || data.fromMe === true,
    text: withAdBlock(text || (media ? media.type === "image" ? "[imagem]" : media.type === "video" ? "[vídeo]" : media.type === "audio" ? "[áudio]" : "[documento]" : ""), ad),
    pushName: firstText(data.pushName, data.senderName),
    timestamp,
    mediaType: media?.type || null,
    mediaMime: firstText(media?.node.mimetype, media?.node.mimeType) || null,
    mediaName: firstText(media?.node.fileName, media?.node.filename, media?.node.name) || null,
    mediaUrl: firstText(media?.node.url, media?.node.mediaUrl) || null,
    mediaBase64: firstText(media?.node.base64, message.base64, data.base64) || null,
    quoted: quotedFrom(message.extendedTextMessage, media?.node, message, data),
  };
  return { kind: "message", message: normalized };
}
