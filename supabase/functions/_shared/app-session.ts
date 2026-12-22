// Sessão do aplicativo do cliente: um código assinado pelo servidor. A senha da loja nunca é guardada.
const enc = new TextEncoder();
export const b64u = (b: Uint8Array): string => { let s = ""; for (const x of b) s += String.fromCharCode(x); return btoa(s).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, ""); };
export const unb64u = (s: string): Uint8Array => Uint8Array.from(atob(s.replace(/-/g, "+").replace(/_/g, "/")), (c) => c.charCodeAt(0));

export type Session = { c: number; v: number; e: number }; // cliente, versão (sair de todos), validade
const DAYS = 60;
const keyOf = (secret: string, use: KeyUsage) => crypto.subtle.importKey("raw", enc.encode(`customer-app:${secret}`), { name: "HMAC", hash: "SHA-256" }, false, [use]);

export async function signSession(secret: string, customer: number, version: number, now = Date.now()): Promise<string> {
  if (!secret) throw new Error("Chave do servidor ausente.");
  const body = b64u(enc.encode(JSON.stringify({ c: customer, v: version, e: now + DAYS * 86400_000 } satisfies Session)));
  return `${body}.${b64u(new Uint8Array(await crypto.subtle.sign("HMAC", await keyOf(secret, "sign"), enc.encode(body))))}`;
}
export async function readSession(secret: string, token: unknown, now = Date.now()): Promise<Session | null> {
  try {
    const [body, sig, extra] = String(token || "").split(".");
    if (!secret || !body || !sig || extra !== undefined) return null;
    if (!(await crypto.subtle.verify("HMAC", await keyOf(secret, "verify"), unb64u(sig) as BufferSource, enc.encode(body)))) return null;
    const s = JSON.parse(new TextDecoder().decode(unb64u(body)));
    return Number.isInteger(s.c) && s.c > 0 && Number.isInteger(s.v) && s.e > now ? s : null;
  } catch { return null; }
}
