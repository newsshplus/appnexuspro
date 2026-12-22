// Mídia recebida no WhatsApp, para TODAS as APIs: baixa (ou descodifica) e guarda no bucket privado "whatsapp-inbound".
// A mensagem fica com media_url = "storage://whatsapp-inbound/<caminho>"; a tela abre por whatsapp-media (link assinado).
import { buildCandidates } from "./ai-providers.ts";

export const MEDIA_BUCKET = "whatsapp-inbound";
const PREFIX = `storage://${MEDIA_BUCKET}/`;
const MAX_BYTES = 16 * 1024 * 1024;

const cleanMime = (m: unknown) => String(m ?? "").split(";")[0].trim().toLowerCase();
const EXT: Record<string, string> = { "image/jpeg": "jpg", "image/png": "png", "image/webp": "webp", "audio/ogg": "ogg", "audio/mpeg": "mp3", "audio/mp4": "m4a", "video/mp4": "mp4", "application/pdf": "pdf" };

/** Tipo real pelos primeiros bytes: arquivos ".enc" do WhatsApp (criptografados) não são reconhecidos e ficam de fora. */
export function sniffMime(b: Uint8Array): string | null {
  const ascii = (from: number, len: number) => String.fromCharCode(...b.subarray(from, from + len));
  if (b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return "image/jpeg";
  if (b[0] === 0x89 && ascii(1, 3) === "PNG") return "image/png";
  if (ascii(0, 4) === "RIFF" && ascii(8, 4) === "WEBP") return "image/webp";
  if (ascii(0, 3) === "GIF") return "image/gif";
  if (ascii(0, 4) === "OggS") return "audio/ogg";
  if (ascii(0, 3) === "ID3" || (b[0] === 0xff && (b[1] & 0xe6) === 0xe2)) return "audio/mpeg";
  if (ascii(0, 4) === "%PDF") return "application/pdf";
  if (ascii(4, 4) === "ftyp") return "video/mp4";
  return null;
}

const fromBase64 = (value: string): Uint8Array | null => {
  try { return Uint8Array.from(atob(value.replace(/^data:[^,]*,/, "").replace(/\s+/g, "")), (c) => c.charCodeAt(0)); } catch { return null; }
};

async function download(url: string, headers: Record<string, string> = {}): Promise<Uint8Array | null> {
  const r = await fetch(url, { headers, signal: AbortSignal.timeout(12000) });
  if (!r.ok || Number(r.headers.get("content-length") || 0) > MAX_BYTES) return null;
  const b = new Uint8Array(await r.arrayBuffer());
  return b.length && b.length <= MAX_BYTES ? b : null;
}

export type InboundSource = { mediaId?: string | null; base64?: string | null; url?: string | null; messageKey?: unknown; mime?: string | null };

/** Busca os bytes conforme a API: Meta (id da mídia), base64 do evento, Evolution (getBase64) ou link direto. */
async function readBytes(inbox: any, secrets: any, src: InboundSource): Promise<Uint8Array | null> {
  if (src.mediaId && secrets?.metaAccessToken && secrets?.metaApiVersion) {
    const auth = { Authorization: `Bearer ${secrets.metaAccessToken}` };
    const meta = await fetch(`https://graph.facebook.com/${secrets.metaApiVersion}/${encodeURIComponent(src.mediaId)}`, { headers: auth, signal: AbortSignal.timeout(8000) });
    const info = await meta.json().catch(() => null);
    return meta.ok && info?.url ? await download(info.url, { ...auth, "User-Agent": "Mozilla/5.0" }) : null;
  }
  if (src.base64) return fromBase64(src.base64);
  if (inbox.provider === "evolution_api" && src.messageKey && secrets?.evolutionApiKey && inbox.evolution_api_url && inbox.instance_name) {
    const r = await fetch(`${String(inbox.evolution_api_url).replace(/\/+$/, "")}/chat/getBase64FromMediaMessage/${encodeURIComponent(inbox.instance_name)}`, {
      method: "POST", headers: { apikey: secrets.evolutionApiKey, "Content-Type": "application/json" },
      body: JSON.stringify({ message: { key: src.messageKey }, convertToMp4: false }), signal: AbortSignal.timeout(12000),
    });
    const d = r.ok ? await r.json().catch(() => null) : null;
    if (d?.base64) return fromBase64(String(d.base64));
  }
  return src.url && /^https?:\/\//.test(src.url) ? await download(src.url) : null;
}

/** Guarda a mídia e atualiza a mensagem. Falha aqui nunca derruba o recebimento: a mensagem já está gravada. */
export async function storeInboundMedia(sb: any, inbox: any, secrets: any, messageId: string, src: InboundSource): Promise<void> {
  try {
    const bytes = await readBytes(inbox, secrets, src);
    if (!bytes) { console.error("[whatsapp-media] mídia não obtida", inbox.provider, messageId); return; }
    const real = sniffMime(bytes);
    const declared = cleanMime(src.mime);
    if (!real && /^image\//.test(declared)) { console.error("[whatsapp-media] imagem ilegível (criptografada?)", inbox.provider, messageId); return; }
    // "ftyp" serve para áudio m4a e vídeo: vale o tipo declarado.
    const mime = real === "video/mp4" && declared.startsWith("audio/") ? "audio/mp4" : real || declared || "application/octet-stream";
    const path = `${inbox.organization_id}/${inbox.id}/${crypto.randomUUID()}.${EXT[mime] || mime.split("/")[1]?.replace(/[^a-z0-9]/g, "").slice(0, 8) || "bin"}`;
    const upload = () => sb.storage.from(MEDIA_BUCKET).upload(path, bytes, { contentType: mime, upsert: false });
    let { error } = await upload();
    if (error && /not found/i.test(error.message || "")) {
      await sb.storage.createBucket(MEDIA_BUCKET, { public: false, fileSizeLimit: 20971520 });
      ({ error } = await upload());
    }
    if (error) { console.error("[whatsapp-media] storage:", error.message); return; }
    await sb.from("whatsapp_messages").update({ media_url: PREFIX + path, media_mime: mime }).eq("id", messageId);
  } catch (e) { console.error("[whatsapp-media]", e); }
}

export const storagePath = (url: unknown): string | null => { const u = String(url ?? ""); return u.startsWith(PREFIX) ? u.slice(PREFIX.length) : null; };

/** Lê a mídia de uma mensagem já gravada (bucket privado, data URL ou link). */
export async function loadMedia(sb: any, url: string): Promise<{ bytes: Uint8Array; mime: string } | null> {
  try {
    const path = storagePath(url);
    let bytes: Uint8Array | null = null;
    if (path) { const { data } = await sb.storage.from(MEDIA_BUCKET).download(path); bytes = data ? new Uint8Array(await data.arrayBuffer()) : null; }
    else if (url.startsWith("data:")) bytes = fromBase64(url);
    else if (/^https?:\/\//.test(url)) bytes = await download(url);
    const mime = bytes ? sniffMime(bytes) : null;
    return bytes && mime ? { bytes, mime } : null;
  } catch { return null; }
}

export function toDataUrl(bytes: Uint8Array, mime: string): string {
  let bin = "";
  for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return `data:${mime};base64,${btoa(bin)}`;
}

/** Transcreve o áudio do cliente (Groq Whisper, a mesma chave das chamadas). "" se não for possível. */
export async function transcribeAudio(sb: any, media: { bytes: Uint8Array; mime: string }): Promise<string> {
  try {
    const keys = [...new Set((await buildCandidates(sb)).filter((c) => c.provider === "groq").map((c) => c.key))].slice(0, 2);
    const mime = media.mime === "video/mp4" ? "audio/mp4" : media.mime;
    for (const key of keys) {
      const fd = new FormData();
      fd.append("file", new File([media.bytes as unknown as BlobPart], `audio.${EXT[mime] || "ogg"}`, { type: mime }));
      fd.append("model", "whisper-large-v3-turbo"); fd.append("language", "pt"); fd.append("response_format", "json");
      const r = await fetch("https://api.groq.com/openai/v1/audio/transcriptions", { method: "POST", headers: { Authorization: `Bearer ${key}` }, body: fd, signal: AbortSignal.timeout(12000) }).catch(() => null);
      if (r?.ok) return String((await r.json())?.text || "").trim();
    }
  } catch (e) { console.error("[whatsapp-media] transcrição", e); }
  return "";
}
