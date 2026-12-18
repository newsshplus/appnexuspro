import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  fetchRows: vi.fn(),
  upsert: vi.fn(),
  settings: vi.fn(),
}));

vi.mock("@/integrations/supabase/client", () => ({
  supabase: { from: (table: string) => table === "sales_orders"
    ? { upsert: mocks.upsert }
    : { select: () => ({ in: mocks.settings }) } },
}));

vi.mock("@/lib/google-sheets", async (importOriginal) => ({
  ...await importOriginal<typeof import("@/lib/google-sheets")>(),
  fetchSheetData: mocks.fetchRows,
}));

import { syncSalesSheet } from "./salesSheetSync";

describe("atualização das vendas pelo Google Sheets", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    localStorage.clear();
    localStorage.setItem("relatorios_sheets_url", "https://docs.google.com/spreadsheets/d/test-sheet/edit");
    mocks.upsert.mockResolvedValue({ error: null });
    mocks.settings.mockResolvedValue({ data: [] });
  });

  it("grava o novo valor da planilha na segunda atualização", async () => {
    const sale = { data: "14/12/2026", nota: "100", sku: "SKU-A", cliente: "Cliente", representante: "Vendedor", empresa: "Loja", valorItens: 100, valorSemFrete: 100 };
    mocks.fetchRows.mockResolvedValueOnce([sale]).mockResolvedValueOnce([{ ...sale, valorItens: 250, valorSemFrete: 250 }]);
    expect(await syncSalesSheet()).toMatchObject({ ok: true, count: 1 });
    expect(await syncSalesSheet()).toMatchObject({ ok: true, count: 1 });
    expect(mocks.fetchRows).toHaveBeenCalledTimes(2);
    expect(mocks.upsert.mock.calls[0][0][0].valor_total).toBe(100);
    expect(mocks.upsert.mock.calls[1][0][0].valor_total).toBe(250);
    expect(mocks.upsert.mock.calls[1][0][0].data_pedido).toBe("2026-12-14");
  });

  it("não confirma sucesso se nenhuma linha válida puder ser gravada", async () => {
    mocks.fetchRows.mockResolvedValue([{ data: "", nota: "100", sku: "SKU-A" }]);
    expect(await syncSalesSheet()).toMatchObject({ ok: false, count: 0 });
    expect(mocks.upsert).not.toHaveBeenCalled();
  });

  it("não confirma sucesso se o link não estiver configurado", async () => {
    localStorage.clear();
    expect(await syncSalesSheet()).toMatchObject({ ok: false, count: 0 });
    expect(mocks.fetchRows).not.toHaveBeenCalled();
  });

  it("expõe falha de gravação em vez de confirmar a atualização", async () => {
    mocks.fetchRows.mockResolvedValue([{ data: "14/12/2026", nota: "100", sku: "SKU-A", valorItens: 250, valorSemFrete: 250 }]);
    mocks.upsert.mockResolvedValue({ error: { message: "Falha ao gravar vendas" } });
    await expect(syncSalesSheet()).rejects.toThrow("Falha ao gravar vendas");
  });
});