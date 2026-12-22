// Trava simples em system_settings para rotinas do cron não rodarem em paralelo. true = conseguiu a vez.
export async function takeLock(sb: any, key: string, ms: number): Promise<boolean> {
  const now = new Date().toISOString(), until = new Date(Date.now() + ms).toISOString();
  const { data } = await sb.from("system_settings").update({ value: until }).eq("key", key).lt("value", now).select("key");
  if (data?.length) return true;
  const { data: row } = await sb.from("system_settings").select("key").eq("key", key).maybeSingle();
  if (row) return false;
  const { error } = await sb.from("system_settings").insert({ key, value: until });
  return !error;
}
export const freeLock = (sb: any, key: string) => sb.from("system_settings").update({ value: "2000-01-01T00:00:00.000Z" }).eq("key", key);
export async function readJson<T>(sb: any, key: string, fallback: T): Promise<T> {
  const { data, error } = await sb.from("system_settings").select("value").eq("key", key).maybeSingle();
  if (error) throw new Error(`Não foi possível ler ${key}: ${error.message}`);
  if (!data?.value) return fallback;
  return JSON.parse(data.value);
}
export async function saveJson(sb: any, key: string, value: unknown): Promise<void> {
  const { error } = await sb.from("system_settings").upsert({ key, value: JSON.stringify(value) }, { onConflict: "key" });
  if (error) throw new Error(`Não foi possível guardar ${key}: ${error.message}`);
}
