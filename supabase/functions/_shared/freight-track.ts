import { CARRIER_KEY, digits, resolveTrack, type CarrierConfig, type Freight } from "./carriers.ts";
import { nfeKeyOf, trackOf, type Track } from "./order-status.ts";

export async function loadCarriers(sb: any): Promise<CarrierConfig> {
  const { data } = await sb.from("system_settings").select("value").eq("key", CARRIER_KEY).maybeSingle();
  try { const c = JSON.parse(data?.value || "{}"); return { empresas: c.empresas || {}, transportadoras: Array.isArray(c.transportadoras) ? c.transportadoras : [] }; } catch { return { empresas: {}, transportadoras: [] }; }
}
const bare = (n: unknown) => String(n ?? "").trim().replace(/^0+(?=\d)/, "");

/** Nota e transportadora de cada pedido do site, pelo número do pedido no módulo de fretes. */
export async function freightOf(sb: any, numbers: string[]): Promise<Map<string, Freight>> {
  const out = new Map<string, Freight>();
  if (!numbers.length) return out;
  const { data, error } = await sb.from("freight_records").select("numero_nf, transportadora, numero_conhecimento, empresa, numero_pedido_magento, data_emissao")
    .in("numero_pedido_magento", [...new Set(numbers.flatMap((n) => [n, bare(n)]))]).order("data_emissao", { ascending: true });
  if (error) console.error("[freight-track]", error.message);
  for (const r of data || []) out.set(bare(r.numero_pedido_magento), r);
  return out;
}
export function orderTrack(order: any, shipmentTracks: any[], freight: Map<string, Freight>, cfg: CarrierConfig): Track | null {
  const doc = digits(order.customer_taxvat || order.billing_address?.vat_id);
  return resolveTrack(trackOf(order, shipmentTracks), freight.get(bare(order.increment_id)) || null, cfg, doc, nfeKeyOf(order));
}
