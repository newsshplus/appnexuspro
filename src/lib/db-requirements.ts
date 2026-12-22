/** O que cada recurso precisa no banco. Serve para o Diagnóstico dizer qual SQL falta rodar, em vez de o recurso falhar calado. */
export interface DbRequirement { feature: string; doc: string; table?: string; columns?: string; rpc?: string; args?: Record<string, unknown> }

export const DB_REQUIREMENTS: DbRequirement[] = [
  { feature: "Histórico de mensagens do WhatsApp", doc: "docs/ANALISES_PRODUTO_HORARIO.sql", table: "whatsapp_messages", columns: "media_mime,media_name,sent_by" },
  { feature: "Vendem juntos", doc: "docs/ANALISES_PRODUTO_HORARIO.sql", rpc: "fn_produtos_juntos", args: { p_from: "2999-01-01", p_skus: null, p_min: 2, p_limit: 1 } },
  { feature: "Buscas sem resultado", doc: "docs/ANALISES_PRODUTO_HORARIO.sql", table: "catalog_search_misses", columns: "id,term" },
  { feature: "Alertas novos e margem", doc: "docs/ALERTAS_MARGEM.sql", rpc: "fn_margem_produto", args: { p_from: "2999-01-01" } },
  { feature: "Vendas por produto (Curva ABC, demanda, recompra)", doc: "docs/VENDAS_PRODUTO.sql", table: "vw_vendas_produto", columns: "sku,quantidade,fonte" },
  { feature: "Nota fiscal e rastreio do pedido", doc: "docs/ALERTAS_MARGEM.sql", table: "magento_orders", columns: "nfe_key,tracking_url" },
  { feature: "Atendimento humano e robô", doc: "supabase/migrations/20261213200000_whatsapp_human_handoff.sql", table: "whatsapp_conversations", columns: "handoff_status,handoff_requested_at" },
  { feature: "Setores do WhatsApp", doc: "docs/SETORES_WHATSAPP.sql", table: "whatsapp_teams", columns: "id,name" },
  { feature: "Bolsão e escalonamento", doc: "docs/ESCALONAMENTO_WHATSAPP.sql", table: "whatsapp_conversations", columns: "in_pool,assigned_at" },
  { feature: "Follow-up automático", doc: "docs/FOLLOWUP_WHATSAPP.sql", table: "whatsapp_followup_rules", columns: "inbox_id" },
  { feature: "Disparo em massa", doc: "docs/DISPARO_WHATSAPP.sql", table: "whatsapp_broadcasts", columns: "id" },
  { feature: "Lista de espera de produto", doc: "docs/WAITLIST.sql", table: "whatsapp_product_waitlist", columns: "id" },
  { feature: "Resumo diário (leads perdidos)", doc: "docs/RESUMO_DIARIO.sql", table: "whatsapp_escalation_log", columns: "from_user_id" },
  { feature: "Alerta de demora", doc: "docs/ALERTA_DEMORA.sql", table: "whatsapp_slow_reply_alerts", columns: "id" },
  { feature: "Pós-venda com nota", doc: "docs/POS_VENDA.sql", table: "whatsapp_postsale_surveys", columns: "id" },
  { feature: "Cobrança de orçamento", doc: "docs/COBRANCA_ORCAMENTO.sql", table: "pdv_quote_chases", columns: "order_id" },
  { feature: "2ª cobrança e motivo de perda", doc: "docs/ESCADA_E_PERDAS.sql", table: "pdv_orders", columns: "lost_reason,lost_at" },
  { feature: "Ponte oficial → número direto", doc: "docs/PONTE_CANAL.sql", table: "whatsapp_channel_bridges", columns: "id" },
  { feature: "Notas privadas", doc: "docs/NOTAS_PRIVADAS.sql", table: "whatsapp_conversation_notes", columns: "id" },
  { feature: "Chat do site", doc: "docs/SITE_CHAT.sql", table: "site_chat_stores", columns: "id" },
];

/** "ausente" só com erro de estrutura. Falta de permissão significa que a tabela existe. */
export function readProbe(error: { code?: string; message?: string } | null): "ok" | "ausente" | "indefinido" {
  if (!error) return "ok";
  const code = String(error.code || ""), msg = String(error.message || "");
  if (code === "42501" || /permission denied/i.test(msg)) return "ok";
  if (/^(42703|42P01|42883|PGRST202|PGRST204|PGRST205)$/.test(code) || /does not exist|could not find the/i.test(msg)) return "ausente";
  return "indefinido";
}
