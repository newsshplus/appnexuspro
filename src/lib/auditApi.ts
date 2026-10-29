import { supabase } from "@/integrations/supabase/client";

/** Auditoria de pedidos (20261104_auditoria_pedidos.sql). O servidor devolve lista vazia para quem não é auditor. */
export type AuditAlert = "recriado" | "vendedor_diferente" | "site_com_vendedor";
export interface AuditItem { sku: string; descricao: string | null; qtd: number; valor: number }
export interface AuditReplacement {
  numero_pedido: string; data: string; status: string; vendedor: string; cliente: string; valor: number; canal: string | null;
  requisicao_parceiro: string | null; itens: AuditItem[]; dias_depois: number; vendedor_diferente: boolean;
}
export interface AuditCancelled {
  numero_pedido: string; data: string; status: string; vendedor: string; cliente: string; valor: number; canal: string | null;
  requisicao_parceiro: string | null; origem_site: boolean; itens: AuditItem[]; substitutos: AuditReplacement[]; alertas: AuditAlert[];
}
export interface SiteOrderAlert {
  numero_pedido: string; data: string; status: string; vendedor: string; cliente: string; canal: string | null;
  requisicao_parceiro: string | null; valor: number; validado: boolean; validado_por: string | null;
}

export const ALERT_LABEL: Record<AuditAlert, string> = {
  recriado: "Cliente fez novo pedido depois do cancelamento",
  vendedor_diferente: "Novo pedido com OUTRO vendedor",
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

/** Regra do pedido do site: origem site/Magento com vendedor diferente da conta da loja (HF). Mesma regra do SQL. */
const norm = (s: unknown) => String(s ?? "").trim().toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "");
export function isSiteOrderWithSeller(row: any): boolean {
  const site = ["site", "e-commerce", "ecommerce", "magento", "loja virtual"].includes(norm(row?.categoria)) || String(row?.requisicao_parceiro ?? "").trim() !== "";
  const v = norm(row?.vendedora);
  return site && v !== "" && v !== "hf" && norm(row?.categoria) !== "interna";
}
