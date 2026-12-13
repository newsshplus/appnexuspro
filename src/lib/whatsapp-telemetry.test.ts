import { afterEach, describe, expect, it, vi } from "vitest";
import { recordWhatsAppMetric } from "../../supabase/functions/_shared/whatsapp-telemetry";

describe("WhatsApp operational metrics persistence", () => {
  afterEach(() => vi.restoreAllMocks());

  it("writes an idempotent event keyed by the source event", async () => {
    const upsert = vi.fn().mockResolvedValue({ error: null });
    const from = vi.fn().mockReturnValue({ upsert });
    const sb = { from };

    await recordWhatsAppMetric(sb, {
      organizationId: "org-1",
      inboxId: "inbox-1",
      conversationId: "conversation-1",
      messageId: "message-1",
      eventType: "inbound_received",
      eventKey: "inbound_received:message-1",
      provider: "meta_cloud_api",
      occurredAt: "2026-12-13T10:00:00.000Z",
      metadata: { source: "webhook" },
    });

    expect(from).toHaveBeenCalledWith("whatsapp_metric_events");
    expect(upsert).toHaveBeenCalledWith({
      organization_id: "org-1",
      inbox_id: "inbox-1",
      conversation_id: "conversation-1",
      event_type: "inbound_received",
      event_key: "inbound_received:message-1",
      message_id: "message-1",
      bot_run_id: null,
      provider: "meta_cloud_api",
      actor_user_id: null,
      occurred_at: "2026-12-13T10:00:00.000Z",
      metadata: { source: "webhook" },
    }, { onConflict: "event_key", ignoreDuplicates: true });
  });

  it("does not interrupt WhatsApp processing when metric persistence fails", async () => {
    const upsert = vi.fn().mockResolvedValue({ error: { message: "temporary database error" } });
    const from = vi.fn().mockReturnValue({ upsert });
    const log = vi.spyOn(console, "error").mockImplementation(() => undefined);

    await expect(recordWhatsAppMetric({ from }, {
      organizationId: "org-1",
      inboxId: "inbox-1",
      conversationId: "conversation-1",
      eventType: "bot_sent",
      eventKey: "bot_sent:run-1",
    })).resolves.toBeUndefined();

    expect(log).toHaveBeenCalledWith(
      "[whatsapp-metrics] event could not be persisted:",
      "temporary database error",
    );
  });

  it("fills optional event fields with safe database defaults", async () => {
    const upsert = vi.fn().mockResolvedValue({ error: null });
    const from = vi.fn().mockReturnValue({ upsert });

    await recordWhatsAppMetric({ from }, {
      organizationId: "org-1",
      inboxId: "inbox-1",
      conversationId: "conversation-1",
      eventType: "human_sent",
      eventKey: "human_sent:message-1",
    });

    expect(upsert).toHaveBeenCalledWith(expect.objectContaining({
      message_id: null,
      bot_run_id: null,
      provider: null,
      actor_user_id: null,
      metadata: {},
    }), { onConflict: "event_key", ignoreDuplicates: true });
  });
});
