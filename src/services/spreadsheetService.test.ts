import { describe, expect, it, vi } from "vitest";

vi.mock("@/integrations/supabase/client", () => ({ supabase: {} }));

import { parseDateToIso, parsePtNumber } from "@/services/spreadsheetService";

describe("validação de valores do importador", () => {
  it("interpreta números no formato português", () => {
    expect(parsePtNumber("R$ 1.234,56")).toBe(1234.56);
    expect(parsePtNumber("2.500")).toBe(2500);
    expect(parsePtNumber("19,90")).toBe(19.9);
  });

  it("normaliza datas portuguesas e ISO", () => {
    expect(parseDateToIso("31/12/2026")).toBe("2026-12-31");
    expect(parseDateToIso("2026-12-31")).toBe("2026-12-31");
  });

  it("não inventa uma data para valores ausentes ou inválidos", () => {
    expect(parseDateToIso("")).toBeNull();
    expect(parseDateToIso("31/31/2026")).toBeNull();
  });
});
