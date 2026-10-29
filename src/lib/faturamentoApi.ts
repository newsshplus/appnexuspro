import { supabase } from "@/integrations/supabase/client";

/** Acesso às funções SQL oficiais de faturamento (única fonte; nada é recalculado no navegador). */
export interface FaturamentoResumo { faturado: number; pedidos: number; itens: number; devolvido: number; liquido: number; ticket_medio: number; sem_valor: number }
export interface FaturamentoVendedorCanal {
  vendedor: string; canal: string; meta_valor: number; meta_semanal: number; bonus_semanal: number;
  faturado: number; devolvido: number; liquido: number; pedidos: number; pct_meta: number | null; tem_meta: boolean;
}
export interface FaturamentoSemanal { vendedor: string; canal: string; semana_ini: string; semana_fim: string; faturado: number; meta_semanal: number; bonus_semanal: number; bateu: boolean }
export interface RelatorioPagamentoLinha extends Omit<FaturamentoVendedorCanal, "meta_semanal" | "bonus_semanal" | "tem_meta"> { bonus_semanas: number }

const rpc = async <T,>(fn: string, args: Record<string, unknown>): Promise<T[]> => {
  const { data, error } = await (supabase as any).rpc(fn, args);
  if (error) throw error;
  return (data || []).map((r: any) => Object.fromEntries(Object.entries(r).map(([k, v]) => [k, typeof v === "string" && /^-?\d+(\.\d+)?$/.test(v) && !["vendedor", "canal"].includes(k) ? Number(v) : v]))) as T[];
};

export const fetchFaturamentoResumo = async (from: string, to: string, vendedor?: string | null) =>
  (await rpc<FaturamentoResumo>("fn_faturamento_resumo", { p_from: from, p_to: to, p_vendedor: vendedor ?? null }))[0];
export const fetchFaturamentoVendedorCanal = (ano: number, mes: number) => rpc<FaturamentoVendedorCanal>("fn_faturamento_vendedor_canal", { p_ano: ano, p_mes: mes });
export const fetchFaturamentoSemanal = (ano: number, mes: number) => rpc<FaturamentoSemanal>("fn_faturamento_semanal", { p_ano: ano, p_mes: mes });
export const fetchRelatorioPagamento = (ano: number, mes: number) => rpc<RelatorioPagamentoLinha>("fn_relatorio_pagamento", { p_ano: ano, p_mes: mes });
