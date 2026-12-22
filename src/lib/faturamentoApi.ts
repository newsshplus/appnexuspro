import { supabase } from "@/integrations/supabase/client";
import type { PairRow } from "@/lib/intelligence/basketPairs";
import type { SeasonData } from "@/lib/intelligence/seasonality";
import type { MarginData } from "@/lib/intelligence/margin";
import type { SlotRow } from "@/lib/intelligence/contactTime";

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

// ---- Relatórios pesados: agregação e paginação no PostgreSQL (20261103_relatorios_server_side.sql) ----
const num = (v: any) => (v == null ? 0 : Number(v));
const call = async (fn: string, args: Record<string, unknown>) => {
  const { data, error } = await (supabase as any).rpc(fn, args);
  if (error) throw error;
  return data;
};

export const fetchFaturamentoDiaVendedor = async (from: string, to: string): Promise<{ vendedor: string; dia: string; faturado: number }[]> =>
  ((await call("fn_faturamento_dia_vendedor", { p_from: from, p_to: to })) || []).map((r: any) => ({ ...r, faturado: num(r.faturado) }));

/** Vendas por produto (docs/VENDAS_PRODUTO.sql): Magento hoje; notas quando a planilha por produto existir. */
export type FonteProduto = "magento" | "notas";
export const fetchFonteProduto = async (): Promise<FonteProduto> => ((await call("fn_fonte_vendas_produto", {})) === "notas" ? "notas" : "magento");
export const setFonteProduto = (fonte: FonteProduto) => call("fn_definir_fonte_vendas_produto", { p_fonte: fonte });

/** Lê em páginas: a API corta em 1.000 linhas e o catálogo vendido pode passar disso. */
export const fetchDemandaSku = async (from: string): Promise<{ sku: string; quantidade: number; pedidos: number }[]> => {
  const out: { sku: string; quantidade: number; pedidos: number }[] = [];
  for (let at = 0; at < 50000; at += 1000) {
    const { data, error } = await (supabase as any).rpc("fn_demanda_sku", { p_from: from }).order("quantidade", { ascending: false }).order("sku").range(at, at + 999);
    if (error) throw error;
    out.push(...(data || []).map((r: any) => ({ sku: r.sku, quantidade: num(r.quantidade), pedidos: num(r.pedidos) })));
    if ((data || []).length < 1000) break;
  }
  return out;
};

export interface ClienteRecompra { chave: string; nome: string; telefone: string | null; vendedor: string; dias: string[]; total: number }
export const fetchClientesRecompra = async (from: string): Promise<ClienteRecompra[]> =>
  ((await call("fn_clientes_recompra", { p_from: from })) || []).map((r: any) => ({ ...r, total: num(r.total) }));

export interface VendasPaginadoParams { from: string; to: string; vendedor?: string | null; statusClass?: string | null; busca?: string; ordem?: "data_desc" | "valor_desc"; page?: number; pageSize?: number }
export async function fetchVendasPaginado(p: VendasPaginadoParams) {
  const pageSize = p.pageSize ?? 50, page = p.page ?? 0;
  const rows: any[] = (await call("fn_vendas_paginado", {
    p_from: p.from, p_to: p.to, p_vendedor: p.vendedor ?? null, p_status_class: p.statusClass ?? null,
    p_busca: p.busca ?? null, p_ordem: p.ordem ?? "data_desc", p_limit: pageSize, p_offset: page * pageSize,
  })) || [];
  return { total: rows.length ? Number(rows[0].total) : 0, rows, page, pageSize };
}

export const fetchPainelVendas = (from: string, to: string, vendedor?: string | null) =>
  call("fn_painel_vendas", { p_from: from, p_to: to, p_vendedor: vendedor ?? null });

// ---- Análises (docs/ANALISES_PRODUTO_HORARIO.sql) ----
export const fetchProdutosJuntos = async (from: string, skus: string[] | null = null, min = 2, limit = 200): Promise<PairRow[]> =>
  (await call("fn_produtos_juntos", { p_from: from, p_skus: skus, p_min: min, p_limit: limit })) || [];
export const fetchSazonalidade = async (from: string): Promise<SeasonData> =>
  (await call("fn_sazonalidade_sku", { p_from: from })) || { geral: {}, produtos: [] };
export const fetchMelhorHorario = async (days: number): Promise<SlotRow[]> => (await call("fn_melhor_horario", { p_days: days })) || [];
export const fetchMargemProduto = async (from: string): Promise<MarginData> => {
  const d = (await call("fn_margem_produto", { p_from: from })) || {};
  const n = (v: any) => num(v);
  return {
    receita_total: n(d.receita_total), receita_com_custo: n(d.receita_com_custo),
    produtos_sem_custo: (d.produtos_sem_custo || []).map((r: any) => ({ ...r, receita: n(r.receita) })),
    produtos: (d.produtos || []).map((r: any) => ({ ...r, unidades: n(r.unidades), receita: n(r.receita), custo: n(r.custo) })),
  };
};
/** Função ou tabela ainda não criada: a tela pede para rodar o SQL em vez de mostrar erro técnico. */
export const isMissingSql = (e: any) => /PGRST202|PGRST205|42883|42P01/.test(String(e?.code || "")) || /could not find the|does not exist/i.test(String(e?.message || ""));
