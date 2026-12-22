import { supabase } from "@/integrations/supabase/client";
import { fetchMargemProduto, fetchSazonalidade } from "@/lib/faturamentoApi";
import { fetchAll } from "@/pages/intelligence/shared";
import type { CancelSale } from "./cancellations";
import type { SiteOrder } from "./discountEffect";

/** Leituras usadas por mais de uma tela: a mesma chave evita baixar os mesmos dados duas vezes. */
const db = supabase as any;
export const dayAgo = (n: number) => new Date(Date.now() - n * 86_400_000).toISOString().slice(0, 10);
const HOUR = 60 * 60_000;

/** Vendas mês a mês por produto, com folga para comparar com o ano anterior. */
export const seasonQuery = { queryKey: ["product-months"], staleTime: HOUR, retry: false, queryFn: () => { const n = new Date(); return fetchSazonalidade(new Date(Date.UTC(n.getFullYear() - 2, n.getMonth() - 6, 1)).toISOString().slice(0, 10)); } };
export const stockQuery = { queryKey: ["product-stock"], staleTime: 10 * 60_000, retry: false, queryFn: async () => { const l = await fetchAll<{ sku: string; qty: number | null; updated_at: string | null }>((a, b) => db.from("magento_inventory").select("sku,qty,updated_at").order("sku").range(a, b)); return { bySku: new Map(l.map((r) => [String(r.sku).trim(), r.qty == null ? null : Number(r.qty)])), readAt: l.reduce((a, r) => (String(r.updated_at || "") > a ? String(r.updated_at) : a), "") }; } };
export const margin90Query = { queryKey: ["product-margin", 90], staleTime: HOUR, retry: false, queryFn: () => fetchMargemProduto(dayAgo(90)) };
export const cancelQuery = { queryKey: ["cancellations"], staleTime: 10 * 60_000, retry: false, queryFn: () => fetchAll<CancelSale>((a, b) => db.from("sales_orders").select("id,numero_pedido,data_pedido,nome_cliente,cliente,canal,categoria,forma_pagto,vendedora,status_class,valor_sem_frete,requisicao_parceiro,observacoes").gte("data_pedido", dayAgo(365)).in("status_class", ["faturada", "cancelada", "devolvida"]).order("data_pedido", { ascending: false }).order("id").range(a, b), 40000) };
export const siteOrdersQuery = { queryKey: ["site-discounts"], staleTime: 30 * 60_000, retry: false, queryFn: () => fetchAll<SiteOrder>((a, b) => db.from("magento_orders").select("id,increment_id,customer_name,customer_email,customer_phone,order_date,status,subtotal,discount_amount,total_amount,coupon_code,payment_method,shipping_method,source_platform").order("order_date", { ascending: false }).order("id").range(a, b), 40000) };
