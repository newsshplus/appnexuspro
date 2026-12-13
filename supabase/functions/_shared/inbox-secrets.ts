// WhatsApp credentials are isolated in whatsapp_inbox_secrets (service-role only).
// Legacy Evolution columns remain a read-only migration fallback for existing installations.
export async function getInboxSecrets(sb: any, inbox: any): Promise<{
  evolutionApiKey: string;
  webhookSecret: string;
  metaAccessToken: string;
  metaPhoneNumberId: string;
  metaApiVersion: string;
  metaAppSecret: string;
}> {
  const { data } = await sb.from("whatsapp_inbox_secrets")
    .select("evolution_api_key, webhook_secret, meta_access_token, meta_phone_number_id, meta_api_version, meta_app_secret")
    .eq("inbox_id", inbox.id)
    .maybeSingle();

  return {
    evolutionApiKey: data?.evolution_api_key || inbox.evolution_api_key || "",
    webhookSecret: data?.webhook_secret || inbox.webhook_secret || "",
    metaAccessToken: data?.meta_access_token || "",
    metaPhoneNumberId: data?.meta_phone_number_id || "",
    metaApiVersion: data?.meta_api_version || "",
    metaAppSecret: data?.meta_app_secret || "",
  };
}

/** Validates the inbox webhook secret without exposing credential fields. */
export async function inboxMatchesSecret(sb: any, inboxId: string, secret: string): Promise<any | null> {
  if (!inboxId || !secret) return null;
  const { data: row } = await sb.from("whatsapp_inbox_secrets")
    .select("inbox_id")
    .eq("inbox_id", inboxId)
    .eq("webhook_secret", secret)
    .maybeSingle();
  if (row) {
    const { data: inbox } = await sb.from("whatsapp_inboxes").select("*").eq("id", inboxId).maybeSingle();
    return inbox || null;
  }
  const { data: legacy } = await sb.from("whatsapp_inboxes").select("*")
    .eq("id", inboxId)
    .eq("webhook_secret", secret)
    .maybeSingle();
  return legacy || null;
}
