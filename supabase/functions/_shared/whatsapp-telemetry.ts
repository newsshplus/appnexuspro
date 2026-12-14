export type WhatsAppMetricEvent = {
  organizationId: string;
  inboxId: string;
  conversationId: string;
  eventType: string;
  eventKey: string;
  messageId?: string | null;
  botRunId?: string | null;
  provider?: string | null;
  actorUserId?: string | null;
  occurredAt?: string;
  metadata?: Record<string, unknown>;
};

export async function recordWhatsAppMetric(sb: any, event: WhatsAppMetricEvent): Promise<void> {
  const { error } = await sb.from("whatsapp_metric_events").upsert({
    organization_id: event.organizationId,
    inbox_id: event.inboxId,
    conversation_id: event.conversationId,
    event_type: event.eventType,
    event_key: event.eventKey,
    message_id: event.messageId || null,
    bot_run_id: event.botRunId || null,
    provider: event.provider || null,
    actor_user_id: event.actorUserId || null,
    occurred_at: event.occurredAt || new Date().toISOString(),
    metadata: event.metadata || {},
  }, { onConflict: "event_key", ignoreDuplicates: true });
  if (error) console.error("[whatsapp-metrics] event could not be persisted:", error.message);
}
