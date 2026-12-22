import { beforeEach, describe, expect, it, vi } from "vitest";
import { runJob, SYNC_JOBS } from "./DashboardHeader";

const mocks = vi.hoisted(() => ({ invoke: vi.fn() }));
vi.mock("@/integrations/supabase/client", () => ({ supabase: { functions: { invoke: mocks.invoke } } }));

describe("log de atualização Magento", () => {
  beforeEach(() => vi.clearAllMocks());

  it("mostra a resposta real do servidor sem marcar erro como sucesso", async () => {
    mocks.invoke.mockResolvedValue({ error: { message: "Edge Function returned a non-2xx status code", context: new Response(JSON.stringify({ error: "Magento recusou pedidos (HTTP 403)" }), { status: 500 }) } });
    const update = vi.fn();
    await runJob({ label: "Pedidos", fn: "magento-sync-orders" }, update);
    expect(update).toHaveBeenLastCalledWith(expect.objectContaining({ status: "error", message: "Magento recusou pedidos (HTTP 403)" }));
    expect(update.mock.calls.some(([patch]) => patch.status === "ok")).toBe(false);
  });

  it.each([
    { success: false, message: "Falha ao gravar pedidos" },
    { success: true, skipped: true, message: "Magento não configurado" },
    { success: true, warning: "Consulta incompleta" },
  ])("rejeita resultado não confirmado: %j", async (data) => {
    mocks.invoke.mockResolvedValue({ data, error: null });
    const update = vi.fn();
    await runJob({ label: "Pedidos", fn: "magento-sync" }, update);
    expect(update).toHaveBeenLastCalledWith(expect.objectContaining({ status: "error" }));
  });

  it("continua pelas páginas mantendo o limite de um lote por chamada", async () => {
    mocks.invoke.mockResolvedValueOnce({ data: { success: true, count: 50, hasMore: true, nextPage: 2 } }).mockResolvedValueOnce({ data: { success: true, count: 3, hasMore: false } });
    const update = vi.fn();
    await runJob({ label: "Pedidos", fn: "magento-sync-orders", body: { currentPage: 1, maxPages: 1 }, paginate: (data, prev) => data.hasMore ? { ...prev, currentPage: data.nextPage } : null }, update);
    expect(mocks.invoke).toHaveBeenNthCalledWith(2, "magento-sync-orders", { body: { currentPage: 2, maxPages: 1 } });
    expect(update).toHaveBeenLastCalledWith(expect.objectContaining({ status: "ok" }));
  });

  it("não trata timeout como confirmação de processamento", async () => {
    mocks.invoke.mockResolvedValue({ error: { message: "Gateway timeout 504" } });
    const update = vi.fn();
    await runJob({ label: "Pedidos", fn: "magento-sync-orders" }, update);
    expect(update).toHaveBeenLastCalledWith(expect.objectContaining({ status: "error" }));
  });

  it("percorre o catálogo página a página até a última", async () => {
    mocks.invoke.mockImplementation(async (_fn: string, { body }: any) => ({ data: { page: body.page, page_size: 200, total_count: 450, total_pages: 3 }, error: null }));
    const update = vi.fn();
    await runJob(SYNC_JOBS.find((j) => j.fn === "magento-products")!, update);
    expect(mocks.invoke.mock.calls.map((c) => c[1].body.page)).toEqual([1, 2, 3]);
    expect(update).toHaveBeenLastCalledWith(expect.objectContaining({ status: "ok", message: "450 de 450 produtos" }));
  });
});
