import { supabase } from "@/integrations/supabase/client";
import { getGlobalRefreshAt } from "@/lib/persistent-cache";

/** Todas as vendas que o usuário pode ver, baixadas UMA vez e reaproveitadas por Dashboard, Vendas, Metas e Pagamento. */
const FIELDS = "id,numero_pedido,data_pedido,vendedora,cliente,nome_cliente,sku,descricao,quantidade,valor_unitario,valor_total,valor_sem_frete,valor_frete,status,empresa,canal,cidade,estado,tipo_cliente,icms_uf_destino,forma_pagto,categoria,matriz_filial,requisicao_parceiro,observacoes,tipo_frete,transportadora,magento_order_id";
const PAGE = 1000, PARALLEL = 4, MAX_AGE = 30 * 60_000;

let memo: { user: string; at: number; rows: Promise<any[]> } | null = null;

async function download(onProgress?: (pct: number, rows: number) => void) {
  const rows: any[] = [];
  for (let from = 0; ; from += PAGE * PARALLEL) {
    const pages = await Promise.all(Array.from({ length: PARALLEL }, (_, i) =>
      supabase.from("sales_orders").select(FIELDS).order("id", { ascending: true }).range(from + i * PAGE, from + (i + 1) * PAGE - 1)));
    for (const { data, error } of pages) { if (error) throw error; rows.push(...(data || [])); }
    onProgress?.(Math.min(90, 20 + rows.length / 200), rows.length);
    if (pages.some(({ data }) => (data || []).length < PAGE)) return rows;
  }
}

export async function loadAllSales<T>(onProgress?: (pct: number, rows: number) => void): Promise<T[]> {
  const { data } = await supabase.auth.getSession();
  const user = data.session?.user.id || "";
  if (!memo || memo.user !== user || memo.at < getGlobalRefreshAt() || Date.now() - memo.at > MAX_AGE) {
    const mine = { user, at: Date.now(), rows: download(onProgress) };
    memo = mine;
    mine.rows.catch(() => { if (memo === mine) memo = null; }); // falha não fica guardada
  }
  return (await memo.rows) as T[];
}
