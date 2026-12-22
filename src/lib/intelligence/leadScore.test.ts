import { describe, expect, it } from "vitest";
import { scoreLead } from "./leadScore";

const now = new Date("2026-12-22T15:00:00Z");
describe("scoreLead", () => {
  it("lead que pediu preço agora e tem proposta é quente", () => {
    const r = scoreLead({ lastInboundAt: "2026-12-22T14:30:00Z", lastOutboundAt: null, inboundCount: 5, intentHits: 2, openQuoteValue: 900, humanReplied: false }, now);
    expect(r.label).toBe("quente");
  });
  it("conversa antiga sem interesse é fria", () => {
    const r = scoreLead({ lastInboundAt: "2026-12-10T10:00:00Z", lastOutboundAt: "2026-12-10T11:00:00Z", inboundCount: 1, intentHits: 0, openQuoteValue: 0, humanReplied: true }, now);
    expect(r.label).toBe("frio");
  });
});
