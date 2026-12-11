import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

vi.mock("@/components/DashboardHeader", () => ({ DashboardHeader: () => null }));
vi.mock("@/integrations/supabase/client", () => ({ supabase: {} }));
vi.mock("@/hooks/useCachedData", () => ({
  useCachedData: () => ({
    loading: false, refreshing: false, error: null, refresh: vi.fn(),
    data: {
      fetchedAt: "2026-12-11T08:00:00Z", source: "xlsx", cronograma: [], suppliers: [], aux: [], ignored: [], warnings: [],
      catalog: [{ sku: "ZT-053", title: "Ferramenta", image: "", price: 100, brand: "HF", availability: "in stock", link: "" }],
      salesBySku: { "ZT-053": { sku: "ZT-053", qty90: 10, qty365: 20, valor90: 1000, valor365: 2000, pedidos: 2, ultimaVenda: "2026-12-10" } },
      inventoryBySku: { "ZT-053": { sku: "ZT-053", qty: 3, isInStock: true, updatedAt: "2026-12-11" } },
      fiscalBySku: {}, purchases: [{ sku: "ZT-053", productName: "Ferramenta", supplier: "Fábrica", purchaseDate: "2026-11-01", qty: 10, totalUsd: 100, unitBrl: 50 }],
    },
  }),
}));

import ComprasChinaPage from "./ComprasChinaPage";

describe("abertura de Compras China", () => {
  it("abre as abas com vendas, estoque e compras sem referências indefinidas", () => {
    expect(() => {
      render(<ComprasChinaPage />);
      for (const name of ["Custos & Histórico", "Produtos & cruzamento", "Cronograma", "Por fornecedor (0)", "DI / Fretes / Aux"]) {
        fireEvent.mouseDown(screen.getByRole("tab", { name }), { button: 0, ctrlKey: false });
      }
    }).not.toThrow();
  });
});