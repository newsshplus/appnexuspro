import { supabase } from "@/integrations/supabase/client";

/** Auditoria de pedidos (20261104_auditoria_pedidos.sql). O servidor devolve lista vazia para quem não é auditor. */
export type AuditAlert = "recriado" | "vendedor_diferente" | "mesmo_magento" | "site_com_vendedor";
export interface AuditItem { sku: string; descricao: string | null; qtd: number; valor: number }
export interface AuditReplacement {
  numero_pedido: string; data: string; status: string; vendedor: string; cliente: string; valor: number; canal: string | null;
  requisicao_parceiro: string | null; itens: AuditItem[]; dias_depois: number; vendedor_diferente: boolean;
  mesmo_magento: boolean; no_magento: boolean; magento_status: string | null; itens_magento: AuditItem[];
  validado: boolean; validado_por: string | null; validado_em: string | null;
}
export interface AuditCancelled {
  numero_pedido: string; data: string; status: string; vendedor: string; cliente: string; valor: number; canal: string | null;
  requisicao_parceiro: string | null; origem_site: boolean; itens: AuditItem[]; substitutos: AuditReplacement[]; alertas: AuditAlert[];
  no_magento: boolean; magento_status: string | null; itens_magento: AuditItem[];
  validado: boolean; validado_por: string | null; validado_em: string | null;
}
export interface SiteOrderAlert {
  numero_pedido: string; data: string; status: string; vendedor: string; cliente: string; canal: string | null;
  requisicao_parceiro: string | null; valor: number; validado: boolean; validado_por: string | null;
}

export interface PedidoRefeito {
  numero_pedido: string; data: string; vendedor: string;
  cancelados: { numero_pedido: string; data: string; status: string; vendedor: string; valor: number; canal: string | null; requisicao_parceiro: string | null }[];
}
export async function fetchPedidosRefeitos(from: string, to: string): Promise<PedidoRefeito[]> {
  const { data, error } = await (supabase as any).rpc("fn_pedidos_refeitos", { p_from: from, p_to: to });
  if (error) throw error;
  return (data || []) as PedidoRefeito[];
}

export const ALERT_LABEL: Record<AuditAlert, string> = {
  recriado: "Cliente fez novo pedido depois do cancelamento",
  vendedor_diferente: "Novo pedido com OUTRO vendedor",
  mesmo_magento: "NF refeita com o MESMO pedido do Magento por OUTRO vendedor (possível troca de vendedor para esconder o pedido do site)",
  site_com_vendedor: "Pedido do site com vendedor (verificar)",
};

export async function fetchAuditoriaCancelamentos(from: string, to: string, vendedor?: string | null): Promise<AuditCancelled[]> {
  const { data, error } = await (supabase as any).rpc("fn_auditoria_cancelamentos", { p_from: from, p_to: to, p_vendedor: vendedor ?? null });
  if (error) throw error;
  return (data || []) as AuditCancelled[];
}

export async function fetchAlertasPedidosSite(from: string, to: string): Promise<SiteOrderAlert[]> {
  const { data, error } = await (supabase as any).rpc("fn_alertas_pedidos_site", { p_from: from, p_to: to });
  if (error) throw error;
  return (data || []) as SiteOrderAlert[];
}

/**
 * Regra de validação (espelho do SQL): só categoria Site, ou Tele Vendas puxada do Magento (requisição do parceiro).
 * Mercado Livre, Amazon e demais canais nunca pedem validação; vendedores HF e Horus ficam de fora.
 */
const norm = (s: unknown) => String(s ?? "").trim().toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "");
export const NEUTRAL_SELLERS = ["hf", "horus"];

/** Plataforma real de um pedido do Magento (espelho de magento_platform no SQL): Mercado Livre, Amazon… ou "Site". */
export function magentoPlatformOf(m: { shipping_description?: string | null; shipping_method?: string | null; payment_method?: string | null; source_platform?: string | null } | null | undefined): string | null {
  if (!m) return null;
  const t = `${m.shipping_description ?? ""} ${m.shipping_method ?? ""} ${m.payment_method ?? ""} ${m.source_platform ?? ""}`.toLowerCase();
  if (/mercado ?livre|mercadolivre/.test(t)) return "Mercado Livre";
  if (/amazon/.test(t)) return "Amazon";
  if (/magalu|magazine/.test(t)) return "Magazine Luiza";
  if (/shopee/.test(t)) return "Shopee";
  if (/americanas|b2w/.test(t)) return "B2W";
  if (/tiktok/.test(t)) return "TikTok Shop";
  const src = String(m.source_platform ?? "").trim();
  return src && src !== "Site" ? src : "Site";
}

export function isSiteOrderWithSeller(row: any, platform?: string | null): boolean {
  // Pedido que o Magento identifica como de outra plataforma (ML, Amazon…) nunca pede validação.
  if (platform && platform !== "Site") return false;
  const cat = norm(row?.categoria);
  const v = norm(row?.vendedora);
  if (NEUTRAL_SELLERS.includes(v)) return false;
  if (cat === "site") return v !== "";
  if (cat === "tele vendas") return String(row?.requisicao_parceiro ?? "").trim() !== "";
  return false;
}

// ---- Ficha completa de NF (fn_auditoria_pedido) ----
export interface NfItem { sku: string | null; descricao: string | null; qtd: number; valor: number; valor_unitario?: number }
export interface NfFull {
  numero_pedido: string; data: string; status: string; status_class: string; vendedor: string; cliente: string; nome_cliente: string | null;
  email: string | null; telefone: string | null; cidade: string | null; estado: string | null; empresa: string | null; canal: string | null;
  categoria: string | null; tipo_cliente: string | null; forma_pagto: string | null; payment_method: string | null; transportadora: string | null;
  tipo_frete: string | null; valor_sem_frete: number; valor_frete: number | null; valor_total: number; desconto: number | null;
  observacoes: string | null; requisicao_parceiro: string | null; importado_em: string | null; itens: NfItem[];
  magento: null | {
    increment_id: string; status: string; data: string; cliente: string | null; email: string | null; total: number; frete: number | null;
    desconto: number | null; cupom: string | null; observacao_cliente: string | null; pagamento: string | null; plataforma: string | null; itens: NfItem[];
    envio?: string | null; entrega?: { nome: string | null; rua: string | null; cidade: string | null; uf: string | null; cep: string | null; telefone: string | null };
  };
  validacao: null | { por: string | null; em: string | null; obs: string | null };
}
export interface AuditoriaPedido { atual: NfFull | null; origens: NfFull[]; depois: NfFull[] }

export async function fetchAuditoriaPedido(numero: string): Promise<AuditoriaPedido | null> {
  const { data, error } = await (supabase as any).rpc("fn_auditoria_pedido", { p_numero: numero });
  if (error) throw error;
  return (data || null) as AuditoriaPedido | null;
}
