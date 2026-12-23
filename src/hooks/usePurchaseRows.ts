import { useQuery } from "@tanstack/react-query";
import { withCustomerKeys } from "@/lib/customer-segments";
import { loadPurchaseRows } from "@/lib/purchase-rows";

/** Vendas faturadas dos últimos 24 meses, com contato, canal e estado. Dividida entre as análises que precisam da linha completa. */
export const usePurchaseRows = () => useQuery({ queryKey: ["purchase-rows-730"], staleTime: 10 * 60_000, retry: false, queryFn: async () => { const { rows, truncated } = await loadPurchaseRows(730); return { rows: withCustomerKeys(rows), truncated }; } });
