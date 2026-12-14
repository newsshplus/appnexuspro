import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
export const RECORDING_BUCKET = "nexuspro-private-call-recordings";
export const MAX_RECORDING_BYTES = 100 * 1024 * 1024;
export const SIGNED_URL_SECONDS = 60;
export function adminClient() {
  return createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, { auth: { persistSession: false, autoRefreshToken: false } });
}
export function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });
}
export function safeEqual(a: string, b: string): boolean {
  const x = new TextEncoder().encode(a), y = new TextEncoder().encode(b);
  if (x.length !== y.length) return false;
  let diff = 0;
  for (let i = 0; i < x.length; i++) diff |= x[i] ^ y[i];
  return diff === 0;
}
export async function actorFromRequest(req: Request, sb = adminClient()) {
  const token = (req.headers.get("Authorization") || "").replace(/^Bearer\s+/i, "").trim();
  const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") || "";
  if (!token || (serviceKey && safeEqual(token, serviceKey))) return null;
  const { data, error } = await sb.auth.getUser(token);
  if (error || !data?.user) return null;
  return data.user;
}
export async function isAdmin(sb: ReturnType<typeof adminClient>, userId: string) {
  const { data } = await sb.from("user_roles").select("user_id").eq("user_id", userId).eq("role", "admin").maybeSingle();
  return Boolean(data);
}
export async function audit(sb: ReturnType<typeof adminClient>, actorUserId: string | null, eventType: string, details: Record<string, unknown>) {
  const { error } = await sb.from("nexuspro_telephony_audit_events").insert({ actor_user_id: actorUserId, event_type: eventType, details });
  if (error) console.error("[telephony-private] audit insert failed:", error.message);
}
export const MIME_EXTENSIONS: Record<string, string> = {
  "audio/webm": "webm", "audio/ogg": "ogg", "audio/mpeg": "mp3", "audio/wav": "wav", "audio/mp4": "m4a",
};
export async function sha256(bytes: Uint8Array) {
  const digest = await crypto.subtle.digest("SHA-256", new Uint8Array(bytes).buffer);
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, "0")).join("");
}
export async function readLimitedBody(req: Request, maxBytes: number) {
  const reader = req.body?.getReader();
  if (!reader) throw new Error("O corpo do ficheiro está vazio.");
  const chunks: Uint8Array[] = [];
  let total = 0;
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    total += value.byteLength;
    if (total > maxBytes) {
      await reader.cancel();
      throw new Error("Ficheiro excede o limite permitido.");
    }
    chunks.push(value);
  }
  const bytes = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) { bytes.set(chunk, offset); offset += chunk.byteLength; }
  return bytes;
}
