/** Plataforma real de um pedido do Magento (espelho de magento_platform no SQL): Mercado Livre, Amazon… ou "Site". */
export function magentoPlatformOf(m: { shipping_description?: string | null; shipping_method?: string | null; payment_method?: string | null; source_platform?: string | null } | null | undefined): string | null {
  if (!m) return null;
  const t = `${m.shipping_description ?? ""} ${m.shipping_method ?? ""} ${m.payment_method ?? ""} ${m.source_platform ?? ""}`.toLowerCase();
  if (/mercado ?livre|mercadolivre/.test(t)) return "Mercado Livre";
  if (/amazon/.test(t)) return "Amazon";
  if (/magalu|magazine/.test(t)) return "Magazine Luiza";
  if (/shopee/.test(t)) return "Shopee";
  if (/americanas|b2w/.test(t)) return "B2W";
  if (/tiktok/.test(t)) return "TikTok Shop";
  const src = String(m.source_platform ?? "").trim();
  return src && src !== "Site" ? src : "Site";
}
