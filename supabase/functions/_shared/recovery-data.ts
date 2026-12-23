// Leitura dos dados da recuperação de vendas. Recebe o cliente do banco: a tela usa a sessão do vendedor, o aviso diário usa o servidor.
import { withCustomerKeys } from "./customer-keys.ts";
import { magentoPlatformOf } from "./magento-platform.ts";
import { CONTACT_COLUMNS, fillContacts, type MagentoContact } from "./sales-contact.ts";
import type { OpenDeal, Purchase } from "./recovery.ts";

const PAGE = 1000, DEAL_DAYS = 180;
type Query = (from: number, to: number) => PromiseLike<{ data: any[] | null; error: any }>;
async function all(q: Query, max = 40): Promise<any[]> {
  const out: any[] = [];
  for (let i = 0; i < max; i++) {
    const { data, error } = await q(i * PAGE, i * PAGE + PAGE - 1);
    if (error) throw error;
    out.push(...(data || []));
    if ((data || []).length < PAGE) break;
  }
  return out;
}
const t = (v: unknown) => String(v ?? "").trim();
const itemsText = (items: unknown) => (Array.isArray(items) ? items : []).slice(0, 3).map((i: any) => `${Number(i?.qty) || 1}x ${t(i?.name)}`).filter((x) => !/x $/.test(x)).join(", ");

const skusOf = (items: unknown) => (Array.isArray(items) ? items : []).map((i: any) => t(i?.sku)).filter(Boolean);

const priced = (items: unknown) => (Array.isArray(items) ? items : []).map((i: any) => ({ sku: t(i?.sku), name: t(i?.name), price: Number(i?.price) || 0 })).filter((i) => i.sku);

/** Carrinhos, pedidos do site sem pagamento e orçamentos dos últimos 180 dias: os recentes viram contato, os antigos ensinam a chance. */
export async function loadDeals(sb: any, now = Date.now()): Promise<{ deals: OpenDeal[]; failed: string[] }> {
  const since = new Date(now - DEAL_DAYS * 86_400_000).toISOString();
  const parts = await Promise.allSettled([
    all((a, b) => sb.from("abandoned_carts").select("id,customer_name,customer_email,phone,total_value,items,updated_at,recovered_at,assigned_seller_id").eq("source_type", "quote").gte("updated_at", since).order("updated_at", { ascending: false }).order("id").range(a, b), 20),
    all((a, b) => sb.from("magento_orders").select("id,increment_id,customer_name,customer_email,customer_phone,ship_phone,total_amount,status,order_date,payment_method,shipping_method,source_platform").in("status", ["new", "pending", "pending_payment", "payment_review", "canceled", "cancelled"]).gte("order_date", since).order("order_date", { ascending: false }).order("id").range(a, b), 20),
    all((a, b) => sb.from("magento_orders").select("id,customer_email,customer_phone,ship_phone,order_date").not("status", "in", "(new,pending,pending_payment,payment_review,canceled,cancelled,closed,fraud,holded)").gte("order_date", new Date(now - 60 * 86_400_000).toISOString()).order("order_date", { ascending: false }).order("id").range(a, b), 20),
    all((a, b) => sb.from("pdv_orders").select("id,customer_name,customer_email,customer_phone,total_value,items,status,created_at,seller_id,seller_name").neq("status", "draft").gte("created_at", since).order("created_at", { ascending: false }).order("id").range(a, b), 20),
  ]);
  const got = (i: number): any[] => { const p = parts[i]; return p.status === "fulfilled" ? p.value : []; };
  const deals: OpenDeal[] = [
    ...got(0).map((c): OpenDeal => ({ source: "carrinho", name: t(c.customer_name), email: t(c.customer_email), phone: t(c.phone), date: c.updated_at, value: Number(c.total_value) || 0, sellerId: c.assigned_seller_id, what: itemsText(c.items), skus: skusOf(c.items), items: priced(c.items), state: c.recovered_at ? "paid" : undefined })),
    ...got(1).filter((o) => magentoPlatformOf(o) === "Site").map((o): OpenDeal => ({ source: "nao_pago", name: t(o.customer_name), email: t(o.customer_email), phone: t(o.customer_phone) || t(o.ship_phone), date: o.order_date, value: Number(o.total_amount) || 0, what: t(o.increment_id) })),
    // Pedido já pago no site e ainda não faturado na planilha: valor zero, só tira o cliente da lista.
    ...got(2).map((o): OpenDeal => ({ source: "nao_pago", name: "", email: t(o.customer_email), phone: t(o.customer_phone) || t(o.ship_phone), date: o.order_date, value: 0, state: "paid" })),
    ...got(3).map((q): OpenDeal => ({ source: "orcamento", name: t(q.customer_name), email: t(q.customer_email), phone: t(q.customer_phone), date: q.created_at, value: Number(q.total_value) || 0, seller: t(q.seller_name), sellerId: q.seller_id, what: itemsText(q.items), skus: skusOf(q.items), state: q.status === "paid" ? "paid" : ["sent", "awaiting_payment"].includes(q.status) ? undefined : "closed" })),
  ];
  return { deals, failed: ["carrinhos", "pedidos sem pagamento", "pedidos pagos", "orçamentos"].filter((_, i) => parts[i].status === "rejected") };
}

/** Contato dos pedidos do Magento, com folga para o pedido feito antes do faturamento. */
export function loadMagentoContacts(sb: any, days = 900, now = Date.now()): Promise<MagentoContact[]> {
  const since = new Date(now - (days + 60) * 86_400_000).toISOString();
  return all((a, b) => sb.from("magento_orders").select(CONTACT_COLUMNS).gte("order_date", since).order("order_date", { ascending: false }).order("id").range(a, b), 60);
}

export type LastProducts = Map<string, { name: string; sku: string }>;
const tail8 = (p: unknown) => { const d = t(p).replace(/\D/g, ""); return d.length >= 8 ? d.slice(-8) : ""; };
export const productOf = (m: LastProducts, r: { email: string; phone: string }) => m.get(r.email) || m.get(tail8(r.phone));
/** Último produto de cada cliente (por e-mail e telefone), da fonte única de vendas por produto. Vazio se o SQL ainda não rodou. */
export async function loadLastProducts(sb: any, days = 900, now = Date.now()): Promise<LastProducts> {
  const map: LastProducts = new Map(), since = new Date(now - days * 86_400_000).toISOString().slice(0, 10);
  const rows = await all((a, b) => sb.from("vw_vendas_produto").select("id,sku,descricao,customer_email,customer_phone").gte("data_pedido", since).order("data_pedido", { ascending: false }).order("valor_faturavel", { ascending: false }).order("id").range(a, b), 30);
  for (const r of rows) for (const k of [t(r.customer_email).toLowerCase(), tail8(r.customer_phone)]) if (k && t(r.descricao) && !map.has(k)) map.set(k, { name: t(r.descricao), sku: t(r.sku) });
  return map;
}

/** Pedidos faturados pela regra oficial do banco (is_faturavel e valor_faturavel). Usado só no servidor; a tela lê por loadPurchaseRows. */
export async function loadSales(sb: any, days = 900, now = Date.now()): Promise<Purchase[]> {
  const since = new Date(now - days * 86_400_000).toISOString().slice(0, 10);
  const [rows, orders] = await Promise.all([all((a, b) => sb.from("sales_orders").select("id,requisicao_parceiro,cidade,estado,data_pedido,nome_cliente,cliente,customer_phone,customer_email,vendedora,valor_faturavel").eq("is_faturavel", true).gte("data_pedido", since).order("data_pedido", { ascending: false }).order("id").range(a, b)), loadMagentoContacts(sb, days, now)]);
  return withCustomerKeys(fillContacts(rows.map((r) => ({ key: "", name: t(r.nome_cliente || r.cliente), phone: t(r.customer_phone), email: t(r.customer_email).toLowerCase(), date: t(r.data_pedido).slice(0, 10), value: Number(r.valor_faturavel) || 0, seller: t(r.vendedora), ref: t(r.requisicao_parceiro), client: t(r.cliente), city: t(r.cidade), state: t(r.estado) })), orders));
}
