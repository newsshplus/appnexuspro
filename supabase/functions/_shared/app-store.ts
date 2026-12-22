// Dados do aplicativo do cliente em um espaço privado de arquivos (sem tabela nova): aparelhos com notificação e chave do servidor.
import type { Fav } from "./app-alerts.ts";
import { newVapid, sendPush, type Subscription, type Vapid } from "./web-push.ts";

export const APP_BUCKET = "customer-app", APP_KEY = "customer_app_config";
export type AppConfig = { enabled: boolean; name: string; color: string; whatsapp: string; highlight: string; cart_hours: number };
export type Device = Subscription & { at: string };
type CustomerFile = { v: number; subs: Device[]; promo?: boolean; favs?: Fav[] };

export async function appConfig(sb: any): Promise<AppConfig> {
  const { data } = await sb.from("system_settings").select("value").eq("key", APP_KEY).maybeSingle();
  let c: any = {}; try { c = JSON.parse(data?.value || "{}"); } catch { /* padrão */ }
  return { enabled: c.enabled === true, name: c.name || "HF Multiferramentas", color: /^#[0-9a-f]{6}$/i.test(c.color || "") ? c.color : "#f2b705", whatsapp: String(c.whatsapp || ""), highlight: String(c.highlight || ""), cart_hours: Math.max(0, Math.min(72, Number(c.cart_hours) || 0)) };
}

async function read<T>(sb: any, path: string): Promise<T | null> {
  const { data, error } = await sb.storage.from(APP_BUCKET).download(path);
  if (error) {
    const status = Number(error.originalError?.status || error.statusCode || error.status);
    if (status === 400 || status === 404 || /not found/i.test(error.message || "")) return null;
    throw new Error("Armazenamento do aplicativo indisponível.");
  }
  return JSON.parse(await data.text());
}
async function write(sb: any, path: string, value: unknown, upsert = true): Promise<boolean> {
  const go = () => sb.storage.from(APP_BUCKET).upload(path, new Blob([JSON.stringify(value)], { type: "application/json" }), { contentType: "application/json", cacheControl: "0", upsert });
  let { error } = await go();
  if (error && /bucket/i.test(error.message || "")) { await sb.storage.createBucket(APP_BUCKET, { public: false }); ({ error } = await go()); }
  return !error;
}

const file = (id: number) => `customers/${id}.json`;
export const customerFile = async (sb: any, id: number): Promise<CustomerFile> => (await read<CustomerFile>(sb, file(id))) || { v: 0, subs: [] };
export async function saveCustomer(sb: any, id: number, value: CustomerFile): Promise<void> {
  if (!(await write(sb, file(id), value))) throw new Error("Não foi possível salvar. Tente de novo.");
}

export { read as readFile, write as writeFile };
/** Clientes que têm algo guardado no aplicativo. */
export async function customerIds(sb: any): Promise<number[]> {
  const out: number[] = [];
  for (let offset = 0; offset < 50_000; offset += 1000) {
    const { data, error } = await sb.storage.from(APP_BUCKET).list("customers", { limit: 1000, offset, sortBy: { column: "name", order: "asc" } });
    if (error) { if (/not found/i.test(error.message || "")) return out; throw new Error("Armazenamento do aplicativo indisponível."); }
    for (const f of data || []) { const id = parseInt(f.name, 10); if (id > 0) out.push(id); }
    if ((data || []).length < 1000) break;
  }
  return out;
}

export async function vapid(sb: any): Promise<Vapid> {
  const found = await read<Vapid>(sb, "vapid.json");
  if (found) return found;
  const made = await newVapid();
  if (await write(sb, "vapid.json", made, false)) return made;
  const other = await read<Vapid>(sb, "vapid.json"); // outra chamada criou primeiro
  if (!other) throw new Error("Não foi possível preparar as notificações.");
  return other;
}

/** Envia aos aparelhos do cliente e retira os que desinstalaram. null = não tem aparelho com notificação. */
export async function pushToCustomer(sb: any, id: number, contact: string, message: { title: string; body: string; url: string; tag?: string }, promo = false): Promise<boolean | null> {
  try {
    const c = await customerFile(sb, id);
    if (!c.subs.length || (promo && !c.promo)) return null; // oferta só para quem autorizou
    const key = await vapid(sb);
    const res = await Promise.all(c.subs.map((s) => sendPush(s, key, contact, message)));
    const gone = c.subs.filter((_s, i) => res[i] === "gone").map((s) => s.endpoint);
    if (gone.length) { const now = await customerFile(sb, id); await saveCustomer(sb, id, { ...now, subs: now.subs.filter((s) => !gone.includes(s.endpoint)) }); }
    return res.includes("ok") ? true : gone.length === c.subs.length ? null : false;
  } catch (e) { console.error("[app-store] notificação", e instanceof Error ? e.message : e); return false; }
}
