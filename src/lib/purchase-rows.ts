import { supabase } from "@/integrations/supabase/client";
import { isCountableSale, saleValue } from "@/lib/salesRules";
import type { CustomerRow } from "@/lib/customer-segments";

const PAGE = 1000;

/**
 * Pedidos faturáveis (regra oficial de salesRules) para análise de clientes. Só leitura.
 * Lê do mais recente para o mais antigo: se atingir o teto, o que fica de fora é histórico velho, nunca a última compra.
 */
export async function loadPurchaseRows(days = 900, maxPages = 40): Promise<{ rows: CustomerRow[]; truncated: boolean }> {
  const since = new Date(Date.now() - days * 86400000).toISOString().slice(0, 10);
  const rows: CustomerRow[] = [];
  for (let page = 0; page < maxPages; page++) {
    const { data, error } = await (supabase as any).from("sales_orders")
      .select("id,numero_pedido,data_pedido,nome_cliente,cliente,customer_phone,customer_email,descricao,vendedora,status,status_class,is_faturavel,valor_faturavel,valor_sem_frete,categoria,estado,cidade")
      .gte("data_pedido", since).order("data_pedido", { ascending: false }).order("id", { ascending: true })
      .range(page * PAGE, page * PAGE + PAGE - 1);
    if (error) throw error;
    for (const r of data || []) {
      if (!isCountableSale(r)) continue;
      rows.push({
        key: "", name: String(r.nome_cliente || r.cliente || "").trim(), phone: String(r.customer_phone || "").replace(/\D/g, ""),
        email: String(r.customer_email || "").trim().toLowerCase(), date: String(r.data_pedido).slice(0, 10), value: saleValue(r),
        order: String(r.numero_pedido || ""), product: String(r.descricao || "").trim(), seller: String(r.vendedora || "").trim(),
        state: String(r.estado || "").trim(), city: String(r.cidade || "").trim(),
      });
    }
    if ((data || []).length < PAGE) return { rows, truncated: false };
  }
  return { rows, truncated: true };
}
