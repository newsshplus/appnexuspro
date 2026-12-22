import { beforeEach, describe, expect, it, vi } from "vitest";
const m = vi.hoisted(() => ({ invoke: vi.fn() }));
vi.mock("@/integrations/supabase/client", () => ({ supabase: { functions: { invoke: m.invoke } } }));
import { importMonth, previousMonths } from "./magento-history";

describe("histórico do Magento", () => {
  beforeEach(() => m.invoke.mockReset());
  it("lista os meses anteriores com o último dia certo, atravessando o ano", () => {
    const r = previousMonths(12, new Date(2026, 1, 15));
    expect(r[0]).toEqual({ label: "01/2026", from: "2026-01-01", to: "2026-01-31" });
    expect(r[1].to).toBe("2025-12-31"); expect(r[11].from).toBe("2025-02-01"); expect(r[11].to).toBe("2025-02-28");
  });
  it("segue as páginas até o fim e soma os pedidos", async () => {
    m.invoke.mockResolvedValueOnce({ data: { success: true, count: 50, hasMore: true, nextPage: 2 } }).mockResolvedValueOnce({ data: { success: true, count: 7, hasMore: false } });
    expect(await importMonth(previousMonths(1)[0], () => {})).toBe(57);
    expect(m.invoke.mock.calls[1][1].body.currentPage).toBe(2);
  });
  it("para com aviso quando outra pessoa está sincronizando", async () => {
    m.invoke.mockResolvedValue({ data: { success: true, cached: true, reason: "in_progress", message: "Em andamento" } });
    await expect(importMonth(previousMonths(1)[0], () => {})).rejects.toThrow("Em andamento");
  });
});
