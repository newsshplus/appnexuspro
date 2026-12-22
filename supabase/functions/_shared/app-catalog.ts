// Converte respostas do Magento no que o aplicativo do cliente pode ver. Nada além disto sai (custo, margem, dados internos).
import { historiesOf, plainText, stageOf, STAGE_LABEL, TRACK_LABEL, type Track, type WatchState } from "./order-status.ts";
import { activeSpecialPrice } from "./whatsapp-magento-catalog.ts";

export const PRODUCT_FIELDS = "items[sku,name,price,type_id,custom_attributes],total_count";
const attr = (p: any, code: string) => { const v = (p?.custom_attributes || []).find((a: any) => a?.attribute_code === code)?.value; return v === undefined || v === null || Array.isArray(v) ? "" : String(v); };
const r2 = (n: number) => Math.round(n * 100) / 100;

export type Card = { sku: string; name: string; image: string; price: number | null; was: number | null; cash: number | null; installment: number | null; simple: boolean };
export function card(p: any, site: string): Card {
  const base = Number(p.price) > 0 ? Number(p.price) : null;
  const promo = activeSpecialPrice(p, base);
  const price = promo ? promo.price : base;
  const img = [attr(p, "small_image"), attr(p, "image"), attr(p, "thumbnail")].find((x) => x && x !== "no_selection") || "";
  return {
    sku: String(p.sku), name: String(p.name || ""), image: img ? `${site}/media/catalog/product${img.startsWith("/") ? "" : "/"}${img}` : "",
    price, was: promo ? base : null, cash: price ? r2(price * 0.9) : null, installment: price ? r2(price / 10) : null, // mesmas condições usadas pelo chatbot
    simple: p.type_id === "simple" || p.type_id === "virtual",
  };
}
export function productPage(p: any, site: string, stock: any) {
  const key = attr(p, "url_key"), html = attr(p, "url_path");
  const images = (p.media_gallery_entries || []).filter((m: any) => m?.media_type === "image" && !m.disabled && m.file).map((m: any) => `${site}/media/catalog/product${m.file}`);
  const c = card(p, site);
  return {
    ...c, images: images.length ? images.slice(0, 10) : c.image ? [c.image] : [],
    description: plainText(attr(p, "description") || attr(p, "short_description")).slice(0, 6000),
    in_stock: stock ? stock.is_in_stock === true || Number(stock.is_in_stock) === 1 : null,
    url: html ? `${site}/${html}` : key ? `${site}/${key}.html` : site,
  };
}

export const STEPS = ["Pedido recebido", "Pagamento confirmado", "Em preparação", "Enviado", "Entregue"];
export function orderSummary(o: any, w?: WatchState | null) {
  const stage = stageOf(o), delivered = w?.e === "entregue" && (stage === "enviado" || stage === "pago" || stage === "separacao");
  const step = delivered || stage === "entregue" ? 4 : stage === "enviado" || (w?.e && w.e !== "postado") ? 3 : stage === "separacao" ? 2 : stage === "pago" ? 1 : 0;
  const closed = stage === "cancelado" || stage === "estornado";
  const items = (o.items || []).filter((i: any) => !i.parent_item_id);
  return {
    number: String(o.increment_id), date: String(o.created_at || "").replace(" ", "T") + "Z", total: Number(o.grand_total) || 0,
    label: delivered ? "entregue" : stage ? STAGE_LABEL[stage] : "em processamento", step: closed ? -1 : step, closed,
    count: items.reduce((n: number, i: any) => n + (Number(i.qty_ordered) || 0), 0), first: String(items[0]?.name || ""),
  };
}
export function orderPage(o: any, track: Track | null, w?: WatchState | null) {
  const a = o.extension_attributes?.shipping_assignments?.[0]?.shipping?.address;
  return {
    ...orderSummary(o, w),
    items: (o.items || []).filter((i: any) => !i.parent_item_id).map((i: any) => ({ sku: String(i.sku), name: String(i.name), qty: Number(i.qty_ordered) || 0, price: Number(i.price) || 0 })),
    subtotal: Number(o.subtotal) || 0, shipping: Number(o.shipping_amount) || 0, discount: Math.abs(Number(o.discount_amount) || 0),
    address: a ? [(a.street || []).join(", "), a.city, a.region_code || a.region, a.postcode].filter(Boolean).join(" · ") : "",
    track: track ? { link: /^https?:\/\//i.test(track.link) ? track.link : "", code: track.code, carrier: /^custom$/i.test(track.carrier) ? "" : track.carrier, nf: track.nf || "" } : null,
    movement: w?.e ? { label: TRACK_LABEL[w.e], event: w.ev || "", at: w.k ? new Date(w.k).toISOString() : "" } : null,
    notes: historiesOf(o).filter((h) => h.toCustomer && !h.checkout).slice(-5).map((h) => h.text),
  };
}
export function flatCategories(root: any): { id: number; name: string; children: { id: number; name: string }[] }[] {
  const on = (c: any) => c?.is_active && Number(c.product_count) !== 0;
  // O primeiro nível costuma ser só a "categoria raiz" da loja.
  const top = (root?.children_data || []).filter(on);
  const level = top.length === 1 && top[0].children_data?.length ? top[0].children_data.filter(on) : top;
  return level.map((c: any) => ({ id: Number(c.id), name: String(c.name), children: (c.children_data || []).filter(on).map((x: any) => ({ id: Number(x.id), name: String(x.name) })) })).slice(0, 40);
}
