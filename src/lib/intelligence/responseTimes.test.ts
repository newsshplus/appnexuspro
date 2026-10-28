import { describe, expect, it } from "vitest";
import { conversationResponses, fmtMinutes, median } from "./responseTimes";

const m = (c: string, d: "in" | "out", t: string, by: string | null = null) => ({ conversation_id: c, direction: d, created_at: t, sent_by: by });

describe("conversationResponses", () => {
  it("mede o tempo até a primeira resposta e quem respondeu", () => {
    const r = conversationResponses([m("a", "in", "2026-10-01T10:00:00Z"), m("a", "out", "2026-10-01T10:12:00Z", "u1"), m("a", "out", "2026-10-01T11:00:00Z", "u2")]);
    expect(r[0].responseMinutes).toBe(12);
    expect(r[0].repliedBy).toBe("u1");
    expect(r[0].unansweredMinutes).toBeNull();
  });
  it("detecta conversa sem resposta", () => {
    const r = conversationResponses([m("b", "in", "2026-10-01T10:00:00Z")], new Date("2026-10-01T12:00:00Z"));
    expect(r[0].responseMinutes).toBeNull();
    expect(r[0].unansweredMinutes).toBe(120);
  });
  it("ignora conversas sem mensagem do cliente", () => {
    expect(conversationResponses([m("c", "out", "2026-10-01T10:00:00Z")])).toHaveLength(0);
  });
  it("mediana e formatação", () => {
    expect(median([1, 5, 9, 100])).toBe(7);
    expect(median([])).toBeNull();
    expect(fmtMinutes(90)).toBe("1.5 h");
    expect(fmtMinutes(0.2)).toBe("<1 min");
  });
});
