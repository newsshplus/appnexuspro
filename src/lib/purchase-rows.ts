import { supabase } from "@/integrations/supabase/client";
import { isCountableSale, saleValue } from "@/lib/salesRules";
import { phoneTail } from "@/lib/customer360";
import { loadMagentoContacts } from "../../supabase/functions/_shared/recovery-data";
import { fillContacts } from "../../supabase/functions/_shared/sales-contact";
import type { CustomerRow } from "@/lib/customer-segments";

const PAGE = 1000;

/** Último produto de cada cliente (por e-mail e telefone), da fonte única de vendas por produto. Vazio se o SQL ainda não rodou. */
async function lastProducts(since: string): Promise<Map<string, { name: string; sku: string }>> {
  const map = new Map<string, { name: string; sku: string }>();
  for (let page = 0; page < 30; page++) {
    const { data, error } = await (supabase as any).from("vw_vendas_produto").select("id,sku,descricao,customer_email,customer_phone")
      .gte("data_pedido", since).order("data_pedido", { ascending: false }).order("valor_faturavel", { ascending: false }).order("id")
      .range(page * PAGE, page * PAGE + PAGE - 1);
    if (error) break;
    for (const r of data || []) {
      const name = String(r.descricao || "").trim(), phone = phoneTail(r.customer_phone);
      if (!name) continue;
      for (const k of [String(r.customer_email || "").trim().toLowerCase(), phone.length === 8 ? phone : ""]) if (k && !map.has(k)) map.set(k, { name, sku: String(r.sku || "").trim() });
    }
    if ((data || []).length < PAGE) break;
  }
  return map;
}

/**
 * Pedidos faturáveis (regra oficial de salesRules) para análise de clientes. Só leitura.
 * Lê do mais recente para o mais antigo: se atingir o teto, o que fica de fora é histórico velho, nunca a última compra.
 */
export async function loadPurchaseRows(days = 900, maxPages = 40): Promise<{ rows: CustomerRow[]; truncated: boolean }> {
  const since = new Date(Date.now() - days * 86400000).toISOString().slice(0, 10);
  const rows: (CustomerRow & { ref: string; sku?: string })[] = [];
  // A venda da planilha não traz contato: ele vem do pedido do Magento. Se a leitura falhar, segue só com o que a venda tem.
  const contacts = loadMagentoContacts(supabase, days).catch(() => []);
  const products = lastProducts(since).catch(() => new Map<string, { name: string; sku: string }>());
  const withProducts = async () => { const m = await products; fillContacts(rows, await contacts); rows.forEach((r) => { const p = m.get(r.email) || m.get(phoneTail(r.phone)); r.product = p?.name || ""; r.sku = p?.sku || ""; }); return rows; };
  for (let page = 0; page < maxPages; page++) {
    const { data, error } = await (supabase as any).from("sales_orders")
      .select("id,numero_pedido,data_pedido,nome_cliente,cliente,customer_phone,customer_email,vendedora,status,status_class,is_faturavel,valor_faturavel,valor_sem_frete,categoria,estado,cidade,requisicao_parceiro")
      .gte("data_pedido", since).order("data_pedido", { ascending: false }).order("id", { ascending: true })
      .range(page * PAGE, page * PAGE + PAGE - 1);
    if (error) throw error;
    for (const r of data || []) {
      if (!isCountableSale(r)) continue;
      rows.push({
        ref: String(r.requisicao_parceiro || ""), key: "", name: String(r.nome_cliente || r.cliente || "").trim(), phone: String(r.customer_phone || "").replace(/\D/g, ""),
        email: String(r.customer_email || "").trim().toLowerCase(), date: String(r.data_pedido).slice(0, 10), value: saleValue(r),
        order: String(r.numero_pedido || ""), product: "", seller: String(r.vendedora || "").trim(),
        state: String(r.estado || "").trim(), city: String(r.cidade || "").trim(),
      });
    }
    if ((data || []).length < PAGE) return { rows: await withProducts(), truncated: false };
  }
  return { rows: await withProducts(), truncated: true };
}
