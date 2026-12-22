import { useMemo } from "react";
import { useQuery } from "@tanstack/react-query";
import { usePortfolio } from "@/hooks/useRecovery";
import { useCrossSell } from "@/hooks/useCrossSell";
import { portfolio } from "@/lib/intelligence/portfolio";
import { demandForecast } from "@/lib/intelligence/demand";
import { losingProducts } from "@/lib/intelligence/productMoves";
import { cancellations } from "@/lib/intelligence/cancellations";
import { discountEffect } from "@/lib/intelligence/discountEffect";
import { marginRows } from "@/lib/intelligence/margin";
import { decisions } from "@/lib/intelligence/decisions";
import { cancelQuery, dayAgo, margin90Query, seasonQuery, siteOrdersQuery, stockQuery } from "@/lib/intelligence/queries";

/** Junta as análises que já existem e devolve as decisões que mais valem dinheiro. O que falhar é dito, nunca escondido. */
export function useDecisions(max = 5) {
  const p = usePortfolio(), items = useCrossSell(true), season = useQuery(seasonQuery), stock = useQuery(stockQuery), margin = useQuery(margin90Query), cancel = useQuery(cancelQuery), site = useQuery(siteOrdersQuery);
  const price = useMemo(() => { const m = new Map<string, [number, number]>(); for (const r of items.data?.rows || []) { const k = String(r.sku || "").trim(), g = m.get(k) ?? [0, 0]; g[0] += Number(r.valor_faturavel) || 0; g[1] += Number(r.quantidade) || 0; m.set(k, g); } return new Map([...m].filter(([, g]) => g[1] > 0).map(([k, g]) => [k, g[0] / g[1]])); }, [items.data]);
  const port = useMemo(() => (p.rows ? portfolio(p.rows, p.model) : null), [p.rows, p.model]);
  const list = useMemo(() => decisions({
    portfolio: port, leads: p.recovery.leads, forecast: season.data ? demandForecast(season.data) : null, stock: stock.data?.bySku, price,
    losing: items.data ? losingProducts(items.data.rows, stock.data?.bySku || new Map()).list : [], margin: margin.data ? marginRows(margin.data) : [],
    cancel: cancel.data ? cancellations(cancel.data, dayAgo(90)) : null, discount: site.data ? discountEffect(site.data, dayAgo(90)) : null,
  }, max), [port, p.recovery.leads, season.data, stock.data, price, items.data, margin.data, cancel.data, site.data, max]);
  const parts = [["clientes", !!p.error, p.loading], ["produtos vendidos", items.isError, items.isLoading], ["previsão por produto", season.isError, season.isLoading], ["estoque", stock.isError, stock.isLoading], ["margem", margin.isError, margin.isLoading], ["cancelamentos", cancel.isError, cancel.isLoading], ["descontos", site.isError, site.isLoading]] as const;
  return { list, loading: parts.some((x) => x[2]), failed: parts.filter((x) => x[1]).map((x) => x[0]), rows: p.rows, items: items.data?.rows, cancel: cancel.data, season: season.data };
}
