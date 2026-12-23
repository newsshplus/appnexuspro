// Acesso à CNPJá. A chave fica no servidor e nunca volta para a tela.
import { getSecret } from "./secrets.ts";
import { officeInfo } from "./new-companies.ts";
import type { CnpjInfo } from "./cnpj.ts";

export const CNPJA_KEY = "cnpja_api_key";
export const cnpjaKey = (sb: any) => getSecret(sb, CNPJA_KEY);
export const cnpja = (key: string, path: string) => fetch(`https://api.cnpja.com/${path}`, { headers: { Authorization: key, Accept: "application/json" }, signal: AbortSignal.timeout(20_000) });
export async function credits(key: string): Promise<number | null> {
  try { const r = await cnpja(key, "credit"); if (!r.ok) return null; const d = await r.json(); return (Number(d.perpetual) || 0) + (Number(d.transient) || 0); } catch { return null; }
}
/** Empresa nova demora semanas para chegar à consulta gratuita. Lê o que a CNPJá já tem guardado, sem gastar crédito. */
export async function cnpjaInfo(sb: any, cnpj: string): Promise<CnpjInfo | null> {
  try { const key = await cnpjaKey(sb); if (!key) return null; const r = await cnpja(key, `office/${cnpj}?strategy=CACHE`); return r.ok ? officeInfo(await r.json()) : null; } catch { return null; }
}
