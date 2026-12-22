import { invokeEdge } from "@/lib/edge-functions";
import { SEO_FIELDS, compare, withMedia, mediaOf, type SeoField, type SeoText } from "../../supabase/functions/_shared/seo";

export interface SeoResult { sku: string; enabled: boolean; original: SeoText; generated: SeoText; size: { l: string; w: string; h: string; weight: string }; terms: string[]; related: string[]; sources: string[]; lost: string[]; diagnosis: string; mediaBase: string }
export interface StoreView { id: number; code: string; name: string; is_active?: boolean | number }
const FN = "magento-seo-optimizer";
async function call<T>(body: Record<string, unknown>): Promise<T> { const d = await invokeEdge<any>(FN, { body }); if (d?.error) throw new Error(d.error); return d as T; }

export const suggestSeo = async (sku: string, storeViewCode: string): Promise<SeoResult> => { const d = await call<any>({ action: "suggest", sku, storeViewCode }); if (!d?.product) throw new Error("O servidor não devolveu a sugestão."); return { ...d.product, mediaBase: d.mediaBase || "" }; };
export interface SaveResult { before: SeoText; saved: SeoField[]; pending: SeoField[]; history: boolean }
export const saveSeo = (sku: string, storeViewCode: string, texts: Partial<SeoText>, size?: { weight?: string; dimensions?: string }) => call<SaveResult>({ action: "update-product-seo", productId: sku, storeViewCode, ...texts, ...size });
/** O texto novo com as fotos e vídeos que já estavam no antigo. */
export const toSave = (r: SeoResult, texts: SeoText, fields: SeoField[]): Partial<SeoText> => Object.fromEntries(fields.map((f) => [f, f === "description" || f === "short_description" ? withMedia(texts[f], mediaOf(r.original[f])) : texts[f].trim()]));
export const betterFields = (r: SeoResult, texts: SeoText = r.generated): SeoField[] => { const c = compare(r.original, texts, r.terms); return SEO_FIELDS.filter((f) => c[f].better); };
/** O Magento lista a visão 0 (admin), que não é a loja: gravar só nela pode não mudar o site. */
export const viewQuery = { queryKey: ["magento-store-views"], staleTime: 60 * 60_000, retry: 1, queryFn: async () => { const d = await invokeEdge<any>(FN, { body: { action: "list-store-views" } }); return (Array.isArray(d) ? d : []).filter((v: StoreView) => v.id !== 0 && v.code !== "admin" && v.is_active !== false && v.is_active !== 0) as StoreView[]; } };
export const mainView = (views: StoreView[]) => (views.length > 1 ? (views.find((v) => v.code === "default") ?? views[0]).code : "all");
/** Poucos por vez: a IA limita pedidos simultâneos. */
export async function pool<T>(list: T[], size: number, run: (x: T) => Promise<void>) { const q = [...list]; await Promise.all(Array.from({ length: size }, async () => { for (let x = q.shift(); x !== undefined; x = q.shift()) await run(x); })); }
