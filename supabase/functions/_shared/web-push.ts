// Notificação no aparelho (Web Push): RFC 8291 (conteúdo cifrado) e RFC 8292 (identificação do servidor).
import { b64u, unb64u } from "./app-session.ts";

export type Subscription = { endpoint: string; p256dh: string; auth: string };
export type Vapid = { publicKey: string; privateJwk: JsonWebKey };
const enc = new TextEncoder();
const join = (...p: Uint8Array[]) => { const o = new Uint8Array(p.reduce((n, x) => n + x.length, 0)); let at = 0; for (const x of p) { o.set(x, at); at += x.length; } return o; };

/** Só os serviços oficiais de notificação: o endereço vem do aparelho e o servidor faz uma chamada para ele. */
export function pushHostAllowed(endpoint: string): boolean {
  try {
    const u = new URL(endpoint);
    return u.protocol === "https:" && !u.port && !u.username && /^(fcm\.googleapis\.com|updates\.push\.services\.mozilla\.com|([\w-]+\.)*push\.apple\.com|([\w-]+\.)+notify\.windows\.com)$/.test(u.hostname);
  } catch { return false; }
}
export function parseSubscription(raw: any): Subscription | null {
  try {
    const s = { endpoint: String(raw?.endpoint || ""), p256dh: String(raw?.keys?.p256dh || ""), auth: String(raw?.keys?.auth || "") };
    return s.endpoint.length < 1000 && pushHostAllowed(s.endpoint) && unb64u(s.p256dh).length === 65 && unb64u(s.auth).length === 16 ? s : null;
  } catch { return null; }
}

export async function newVapid(): Promise<Vapid> {
  const k = await crypto.subtle.generateKey({ name: "ECDSA", namedCurve: "P-256" }, true, ["sign", "verify"]) as CryptoKeyPair;
  return { publicKey: b64u(new Uint8Array(await crypto.subtle.exportKey("raw", k.publicKey))), privateJwk: await crypto.subtle.exportKey("jwk", k.privateKey) };
}

async function hkdf(salt: Uint8Array, ikm: Uint8Array, info: Uint8Array, len: number) {
  const k = await crypto.subtle.importKey("raw", ikm as BufferSource, "HKDF", false, ["deriveBits"]);
  return new Uint8Array(await crypto.subtle.deriveBits({ name: "HKDF", hash: "SHA-256", salt: salt as BufferSource, info: info as BufferSource }, k, len * 8));
}

/** `fixed` só existe para o teste com o exemplo oficial da RFC. */
export async function encrypt(sub: Subscription, text: string, fixed?: { keys: CryptoKeyPair; salt: Uint8Array }): Promise<Uint8Array> {
  const ua = unb64u(sub.p256dh), secret = unb64u(sub.auth);
  const keys = fixed?.keys || await crypto.subtle.generateKey({ name: "ECDH", namedCurve: "P-256" }, true, ["deriveBits"]) as CryptoKeyPair;
  const salt = fixed?.salt || crypto.getRandomValues(new Uint8Array(16));
  const mine = new Uint8Array(await crypto.subtle.exportKey("raw", keys.publicKey));
  const theirs = await crypto.subtle.importKey("raw", ua as BufferSource, { name: "ECDH", namedCurve: "P-256" }, false, []);
  const shared = new Uint8Array(await crypto.subtle.deriveBits({ name: "ECDH", public: theirs }, keys.privateKey, 256));
  const ikm = await hkdf(secret, shared, join(enc.encode("WebPush: info\0"), ua, mine), 32);
  const cek = await hkdf(salt, ikm, enc.encode("Content-Encoding: aes128gcm\0"), 16);
  const nonce = await hkdf(salt, ikm, enc.encode("Content-Encoding: nonce\0"), 12);
  const aes = await crypto.subtle.importKey("raw", cek as BufferSource, "AES-GCM", false, ["encrypt"]);
  const data = new Uint8Array(await crypto.subtle.encrypt({ name: "AES-GCM", iv: nonce as BufferSource }, aes, join(enc.encode(text), new Uint8Array([2])) as BufferSource));
  return join(salt, new Uint8Array([0, 0, 16, 0, mine.length]), mine, data); // registro de 4096 bytes
}

async function authorization(endpoint: string, v: Vapid, contact: string) {
  const head = `${b64u(enc.encode('{"typ":"JWT","alg":"ES256"}'))}.${b64u(enc.encode(JSON.stringify({ aud: new URL(endpoint).origin, exp: Math.floor(Date.now() / 1000) + 12 * 3600, sub: contact })))}`;
  const key = await crypto.subtle.importKey("jwk", v.privateJwk, { name: "ECDSA", namedCurve: "P-256" }, false, ["sign"]);
  const sig = new Uint8Array(await crypto.subtle.sign({ name: "ECDSA", hash: "SHA-256" }, key, enc.encode(head)));
  return `vapid t=${head}.${b64u(sig)}, k=${v.publicKey}`;
}

export async function sendPush(sub: Subscription, v: Vapid, contact: string, message: { title: string; body: string; url: string; tag?: string }): Promise<"ok" | "gone" | "error"> {
  if (!pushHostAllowed(sub.endpoint)) return "gone";
  try {
    const r = await fetch(sub.endpoint, {
      method: "POST", redirect: "error", signal: AbortSignal.timeout(8000), body: await encrypt(sub, JSON.stringify(message)) as BodyInit,
      headers: { Authorization: await authorization(sub.endpoint, v, contact), "Content-Encoding": "aes128gcm", "Content-Type": "application/octet-stream", TTL: "172800", Urgency: "high" },
    });
    await r.body?.cancel();
    if (r.status === 404 || r.status === 410) return "gone";
    if (!r.ok) console.error("[web-push] HTTP", r.status, new URL(sub.endpoint).hostname);
    return r.ok ? "ok" : "error";
  } catch (e) { console.error("[web-push]", e instanceof Error ? e.name : "falha"); return "error"; }
}
