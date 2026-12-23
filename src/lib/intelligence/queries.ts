import { skuOf, type StockItem } from "./stockCount";
import { supabase } from "@/integrations/supabase/client";
import { fetchMargemProduto, fetchPainelVendas, fetchSazonalidade } from "@/lib/faturamentoApi";
import { fetchAll } from "@/pages/intelligence/shared";
import type { CancelSale } from "./cancellations";
import type { SiteOrder } from "./discountEffect";
import type { ProfitOrder } from "./realProfit";
import { refOf } from "../../../supabase/functions/_shared/sales-contact";
import { skuKey } from "./lot8";
import type { CrmOwner, FreightRow, SentOrder } from "./lot9";

/** Leituras usadas por mais de uma tela: a mesma chave evita baixar os mesmos dados duas vezes. */
const db = supabase as any;
export const dayAgo = (n: number) => new Date(Date.now() - n * 86_400_000).toISOString().slice(0, 10);
const HOUR = 60 * 60_000;

/** Vendas de 2 anos por produto e dia, para ligar cada uma ao lote importado. `good` = faturada de cliente. */
export const lotSalesQuery = { queryKey: ["lot-sales"], staleTime: 30 * 60_000, retry: false, queryFn: async () => {
  const rows = await fetchAll<any>((a, b) => db.from("sales_orders").select("id,sku,quantidade,data_pedido,status_class,categoria,valor_sem_frete").in("status_class", ["faturada", "devolvida"]).neq("sku", "").gte("data_pedido", dayAgo(730)).order("data_pedido", { ascending: false }).order("id").range(a, b), 40000);
  return rows.filter((r) => !/^interna$/i.test(String(r.categoria || "").trim())).map((r) => ({ sku: String(r.sku ?? "").trim().toUpperCase().replace(/\s+/g, ""), date: String(r.data_pedido).slice(0, 10), qty: Number(r.quantidade) || 1, value: Number(r.valor_sem_frete) || 0, back: r.status_class === "devolvida", good: r.status_class === "faturada" }));
} };
/** Estoque com nome, foto e valor da unidade, para a contagem. O custo é o último registrado em Compras; sem ele, vale o preço do site. */
export const countStockQuery = { queryKey: ["count-stock"], staleTime: 5 * 60_000, retry: false, queryFn: async () => {
  const [s, p, c] = await Promise.all([
    fetchAll<any>((a, b) => db.from("magento_inventory").select("sku,qty,updated_at").order("sku").range(a, b)),
    fetchAll<any>((a, b) => db.from("google_feed_products").select("product_id,title,image_link,price,sale_price").order("id").range(a, b)),
    fetchAll<any>((a, b) => db.from("purchases").select("id,sku,unit_cost_total_brl").gt("unit_cost_total_brl", 0).order("purchase_date", { ascending: true }).order("id").range(a, b)).catch(() => []),
  ]);
  const info = new Map<string, any>(p.map((x) => [skuOf(x.product_id), x])), cost = new Map<string, number>(c.map((x) => [skuOf(x.sku), Number(x.unit_cost_total_brl)])), m = new Map<string, StockItem>();
  for (const r of s) { const sku = skuOf(r.sku), i = info.get(sku), own = cost.get(sku); if (!sku || r.qty == null || !Number.isFinite(Number(r.qty))) continue; m.set(sku, { sku, name: i?.title || sku, image: i?.image_link || "", qty: Math.round(Number(r.qty)), unit: own || Number(i?.sale_price) || Number(i?.price) || 0, byCost: !!own }); }
  return { items: [...m.values()], readAt: s.reduce((a, r) => (String(r.updated_at || "") > a ? String(r.updated_at) : a), "") };
} };
/** Vendas mês a mês por produto, com folga para comparar com o ano anterior. */
export const seasonQuery = { queryKey: ["product-months"], staleTime: HOUR, retry: false, queryFn: () => { const n = new Date(); return fetchSazonalidade(new Date(Date.UTC(n.getFullYear() - 2, n.getMonth() - 6, 1)).toISOString().slice(0, 10)); } };
export const stockQuery = { queryKey: ["product-stock"], staleTime: 10 * 60_000, retry: false, queryFn: async () => { const l = await fetchAll<{ sku: string; qty: number | null; updated_at: string | null }>((a, b) => db.from("magento_inventory").select("sku,qty,updated_at").order("sku").range(a, b)); return { bySku: new Map(l.map((r) => [String(r.sku).trim(), r.qty == null ? null : Number(r.qty)])), readAt: l.reduce((a, r) => (String(r.updated_at || "") > a ? String(r.updated_at) : a), "") }; } };
export const margin90Query = { queryKey: ["product-margin", 90], staleTime: HOUR, retry: false, queryFn: () => fetchMargemProduto(dayAgo(90)) };
export const cancelQuery = { queryKey: ["cancellations"], staleTime: 10 * 60_000, retry: false, queryFn: () => fetchAll<CancelSale>((a, b) => db.from("sales_orders").select("id,numero_pedido,data_pedido,nome_cliente,cliente,canal,categoria,forma_pagto,vendedora,status_class,valor_sem_frete,requisicao_parceiro,observacoes").gte("data_pedido", dayAgo(365)).in("status_class", ["faturada", "cancelada", "devolvida"]).order("data_pedido", { ascending: false }).order("id").range(a, b), 40000) };
export const siteOrdersQuery = { queryKey: ["site-discounts"], staleTime: 30 * 60_000, retry: false, queryFn: () => fetchAll<SiteOrder>((a, b) => db.from("magento_orders").select("id,increment_id,customer_name,customer_email,customer_phone,order_date,status,subtotal,discount_amount,total_amount,coupon_code,payment_method,shipping_method,source_platform").order("order_date", { ascending: false }).order("id").range(a, b), 40000) };
const OUT = "(canceled,cancelled,closed,fraud,holded,pending_payment)";
/** Pedidos do Magento com itens, frete pago e custo de compra. Base do Lucro real, dos canais e do cruzamento com as visitas. */
export const profitQuery = (days: number) => ({ queryKey: ["real-profit", days], staleTime: 30 * 60_000, retry: false, queryFn: async () => {
  const from = dayAgo(days), [orders, freight, bought] = await Promise.all([
    fetchAll<ProfitOrder>((a, b) => db.from("magento_orders").select("id,increment_id,customer_name,customer_email,customer_phone,order_date,status,subtotal,discount_amount,shipping_amount,payment_method,shipping_method,source_platform,magento_order_items(sku,name,qty_ordered,row_total,base_cost)").gte("order_date", from).not("status", "in", OUT).order("order_date", { ascending: false }).order("id").range(a, b)),
    fetchAll<any>((a, b) => db.from("freight_records").select("id,numero_pedido_magento,valor_pago_transportadora").gt("valor_pago_transportadora", 0).gte("data_emissao", from).order("id").range(a, b)).then((rows) => ({ rows, ok: true }), () => ({ rows: [] as any[], ok: false })),
    fetchAll<any>((a, b) => db.from("purchases").select("id,sku,unit_cost_total_brl,purchase_date").gt("unit_cost_total_brl", 0).order("purchase_date", { ascending: true }).order("id").range(a, b)).catch(() => []),
  ]);
  // Um pedido pode sair em mais de uma nota: os fretes somam.
  const paid = new Map<string, number>(); for (const f of freight.rows) { const k = refOf(f.numero_pedido_magento); if (k) paid.set(k, (paid.get(k) || 0) + Number(f.valor_pago_transportadora)); }
  return { orders, paid, freightOk: freight.ok, cost: new Map<string, number>(bought.map((b) => [String(b.sku || "").trim(), Number(b.unit_cost_total_brl)])) };
} });
/** Preço do site e estoque por SKU, para comparar com orçamentos antigos. */
export const catalogQuery = { queryKey: ["reopen-catalog"], staleTime: 10 * 60_000, retry: false, queryFn: async () => { const [p, s] = await Promise.all([fetchAll<any>((a, b) => db.from("google_feed_products").select("product_id,price,sale_price").order("id").range(a, b)), fetchAll<any>((a, b) => db.from("magento_inventory").select("sku,qty,is_in_stock,updated_at").order("sku").range(a, b))]); return { /** Vendidos pelo site mesmo com saldo zero. */ sells: new Set<string>(s.filter((x) => x.is_in_stock === true).map((x) => skuKey(x.sku))), price: new Map<string, number>(p.map((x) => [skuKey(x.product_id), Number(x.sale_price) || Number(x.price) || 0])), qty: new Map<string, number>(s.map((x) => [skuKey(x.sku), Number(x.qty) || 0])), read: s.map((x) => x.updated_at || "").sort().pop() as string | undefined }; } };
/** Pedidos e fretes emitidos dos últimos 180 dias. */
export const dispatchQuery = { queryKey: ["dispatch", 180], staleTime: 5 * 60_000, retry: false, queryFn: async () => { const from = dayAgo(180); const [orders, freight] = await Promise.all([
    fetchAll<SentOrder>((a, b) => db.from("magento_orders").select("increment_id,customer_name,customer_email,customer_phone,ship_phone,order_date,status,total_amount,shipping_method,payment_method,source_platform").gte("order_date", from).order("order_date", { ascending: false }).order("id").range(a, b)),
    fetchAll<FreightRow>((a, b) => db.from("freight_records").select("numero_pedido_magento,data_emissao,transportadora").not("numero_pedido_magento", "is", null).gte("data_emissao", from).order("data_emissao", { ascending: false }).order("id").range(a, b)) ]); return { orders, freight, newest: freight[0]?.data_emissao?.slice(0, 10) || "" }; } };
/** Quem é o responsável por cada contato do CRM. */
export const ownersQuery = { queryKey: ["crm-owners"], staleTime: 2 * 60_000, retry: false, queryFn: () => fetchAll<CrmOwner>((a, b) => db.from("crm_contacts").select("phone_normalized,email_normalized,assigned_to").not("assigned_to", "is", null).order("id").range(a, b), 50000) };
/** Faturado por dia da loja toda, pela regra oficial. */
export const dailySalesQuery = { queryKey: ["daily-sales"], staleTime: 30 * 60_000, retry: false, queryFn: async () => { const n = new Date(), r = (await fetchPainelVendas(`${n.getFullYear() - 2}-01-01`, new Date(n.getTime() - n.getTimezoneOffset() * 60_000).toISOString().slice(0, 10))) as any; return (r?.por_dia || []).map((d: any) => ({ date: String(d.dia).slice(0, 10), value: Number(d.faturado) || 0 })) as { date: string; value: number }[]; } };
