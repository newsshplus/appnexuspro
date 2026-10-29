// Segredos das caixas de WhatsApp ficam em whatsapp_inbox_secrets (sem acesso para usuários; só service role).
// Durante a transição lê também as colunas antigas de whatsapp_inboxes.

export async function getInboxSecrets(sb: any, inbox: any): Promise<{ evolutionApiKey: string; webhookSecret: string }> {
  const { data } = await sb.from("whatsapp_inbox_secrets").select("evolution_api_key, webhook_secret").eq("inbox_id", inbox.id).maybeSingle();
  return {
    evolutionApiKey: data?.evolution_api_key || inbox.evolution_api_key || "",
    webhookSecret: data?.webhook_secret || inbox.webhook_secret || "",
  };
}

/** Confere o segredo do webhook de uma caixa (nova tabela, com reserva nas colunas antigas). */
export async function inboxMatchesSecret(sb: any, inboxId: string, secret: string): Promise<any | null> {
  if (!inboxId || !secret) return null;
  const { data: row } = await sb.from("whatsapp_inbox_secrets").select("inbox_id").eq("inbox_id", inboxId).eq("webhook_secret", secret).maybeSingle();
  if (row) {
    const { data: inbox } = await sb.from("whatsapp_inboxes").select("*").eq("id", inboxId).maybeSingle();
    return inbox || null;
  }
  const { data: legacy } = await sb.from("whatsapp_inboxes").select("*").eq("id", inboxId).eq("webhook_secret", secret).maybeSingle();
  return legacy || null;
}
