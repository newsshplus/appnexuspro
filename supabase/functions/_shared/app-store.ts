// Dados do aplicativo do cliente em um espaço privado de arquivos (sem tabela nova): aparelhos com notificação e chave do servidor.
import { newVapid, sendPush, type Subscription, type Vapid } from "./web-push.ts";

export const APP_BUCKET = "customer-app", APP_KEY = "customer_app_config";
export type AppConfig = { enabled: boolean; name: string; color: string; whatsapp: string; highlight: string };
export type Device = Subscription & { at: string };
type CustomerFile = { v: number; subs: Device[] };

export async function appConfig(sb: any): Promise<AppConfig> {
  const { data } = await sb.from("system_settings").select("value").eq("key", APP_KEY).maybeSingle();
  let c: any = {}; try { c = JSON.parse(data?.value || "{}"); } catch { /* padrão */ }
  return { enabled: c.enabled === true, name: c.name || "HF Multiferramentas", color: /^#[0-9a-f]{6}$/i.test(c.color || "") ? c.color : "#f2b705", whatsapp: String(c.whatsapp || ""), highlight: String(c.highlight || "") };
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
export async function pushToCustomer(sb: any, id: number, contact: string, message: { title: string; body: string; url: string; tag?: string }): Promise<boolean | null> {
  try {
    const c = await customerFile(sb, id);
    if (!c.subs.length) return null;
    const key = await vapid(sb);
    const res = await Promise.all(c.subs.map((s) => sendPush(s, key, contact, message)));
    const gone = c.subs.filter((_s, i) => res[i] === "gone").map((s) => s.endpoint);
    if (gone.length) { const now = await customerFile(sb, id); await saveCustomer(sb, id, { ...now, subs: now.subs.filter((s) => !gone.includes(s.endpoint)) }); }
    return res.includes("ok") ? true : gone.length === c.subs.length ? null : false;
  } catch (e) { console.error("[app-store] notificação", e instanceof Error ? e.message : e); return false; }
}
