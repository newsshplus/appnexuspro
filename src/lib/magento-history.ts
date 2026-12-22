import { supabase } from "@/integrations/supabase/client";
import { edgeErrorMessage } from "@/lib/edgeError";
import { magentoResultFailure } from "@/lib/magento-result";

export interface MonthRange { label: string; from: string; to: string }

/** Os N meses anteriores ao atual, do mais recente para o mais antigo. */
export function previousMonths(n: number, now = new Date()): MonthRange[] {
  const iso = (d: Date) => d.toISOString().slice(0, 10);
  return Array.from({ length: n }, (_, i) => {
    const first = new Date(Date.UTC(now.getFullYear(), now.getMonth() - 1 - i, 1));
    const last = new Date(Date.UTC(first.getUTCFullYear(), first.getUTCMonth() + 1, 0));
    return { label: `${String(first.getUTCMonth() + 1).padStart(2, "0")}/${first.getUTCFullYear()}`, from: iso(first), to: iso(last) };
  });
}

/**
 * Meses sem pedido do Magento nos 5 primeiros dias. A importação vai do fim para o começo do mês,
 * então um mês interrompido também aparece aqui e é refeito (gravar de novo não duplica).
 */
export async function missingMonths(n = 12): Promise<MonthRange[]> {
  const found = await Promise.all(previousMonths(n).map(async (m) => {
    const { count, error } = await (supabase as any).from("magento_orders").select("id", { count: "exact", head: true })
      .gte("order_date", `${m.from}T00:00:00Z`).lt("order_date", `${m.from.slice(0, 8)}06T00:00:00Z`);
    if (error) throw error;
    return count ? null : m;
  }));
  return found.filter(Boolean) as MonthRange[];
}

/** Importa um mês em lotes. Devolve quantos pedidos vieram. */
export async function importMonth(m: MonthRange, onProgress: (orders: number) => void): Promise<number> {
  let page = 1, total = 0;
  for (let i = 0; i < 400; i++) {
    const { data, error } = await supabase.functions.invoke("magento-sync-orders", { body: { startDate: m.from, endDate: m.to, currentPage: page, maxPages: 1 } });
    if (error) throw new Error(await edgeErrorMessage(error));
    const failure = magentoResultFailure(data);
    if (failure) throw new Error(failure);
    if (data?.skipped) throw new Error(data.message || "Magento não configurado.");
    if (data?.cached) { if (data.reason === "in_progress") throw new Error(data.message); return total; }
    total += Number(data?.count || 0); onProgress(total);
    if (!data?.hasMore || !data?.nextPage) return total;
    page = data.nextPage;
  }
  throw new Error(`${m.label}: muitos lotes; clique de novo para continuar.`);
}
