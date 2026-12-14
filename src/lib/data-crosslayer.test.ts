import { describe, expect, it, vi } from "vitest";

vi.mock("@/integrations/supabase/client", () => ({ supabase: {} }));
vi.mock("@/pages/ComprasChinaPage", () => ({
  toText: (value: unknown) => String(value ?? ""),
  norm: (value: unknown) => String(value ?? "").trim().toLowerCase(),
  loadComprasChina: vi.fn(async () => ({ purchases: [], suppliers: [] })),
}));

import { normalizeCrossLayerSku, parseCrossLayerNumber } from "@/lib/data-crosslayer";

describe("normalização do cruzamento de fontes", () => {
  it("interpreta correctamente valores BR e US", () => {
    expect(parseCrossLayerNumber("R$ 1.234,56")).toBe(1234.56);
    expect(parseCrossLayerNumber("$1,234.56")).toBe(1234.56);
    expect(parseCrossLayerNumber("2500")).toBe(2500);
    expect(parseCrossLayerNumber("1.234")).toBe(1234);
  });

  it("preserva zeros à esquerda nos SKUs", () => {
    expect(normalizeCrossLayerSku(" 00123 ")).toBe("00123");
    expect(normalizeCrossLayerSku("ab 123")).toBe("AB123");
    expect(normalizeCrossLayerSku("123")).not.toBe(normalizeCrossLayerSku("00123"));
  });
});
