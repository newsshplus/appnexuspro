import { useQuery } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { crossSell, type CrossSell, type ItemRow } from "@/lib/intelligence/crossSell";
import { fetchAll } from "@/pages/intelligence/shared";

export interface SoldItem extends ItemRow { data_pedido: string; quantidade: number | null }

/** Compras por cliente e produto dos últimos 24 meses, da fonte única de vendas por produto. */
export function useCrossSell(enabled: boolean) {
  return useQuery({
    queryKey: ["cross-sell"], enabled, staleTime: 60 * 60_000, retry: false,
    queryFn: async (): Promise<CrossSell & { rows: SoldItem[] }> => { const rows = await fetchAll<SoldItem>((a, b) => (supabase as any).from("vw_vendas_produto").select("id,sku,descricao,customer_email,customer_phone,cliente,valor_faturavel,quantidade,data_pedido").gte("data_pedido", new Date(Date.now() - 730 * 86_400_000).toISOString().slice(0, 10)).order("data_pedido", { ascending: false }).order("id").range(a, b), 40000); return { ...crossSell(rows), rows }; },
  });
}
