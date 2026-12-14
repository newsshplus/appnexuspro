import { describe, expect, it } from "vitest";
import { dedupeSalesOrderUpserts } from "@/lib/google-sheets";

describe("dedupeSalesOrderUpserts", () => {
  it("preserva SKUs diferentes dentro do mesmo pedido", () => {
    const result = dedupeSalesOrderUpserts([
      { numero_pedido: "100", sku: "SKU-A", valor_total: 10, valor_sem_frete: 9 },
      { numero_pedido: "100", sku: "SKU-B", valor_total: 20, valor_sem_frete: 18 },
    ]);
    expect(result).toHaveLength(2);
    expect(result.map((row) => row.sku)).toEqual(["SKU-A", "SKU-B"]);
  });

  it("consolida apenas linhas repetidas do mesmo pedido e SKU", () => {
    const result = dedupeSalesOrderUpserts([
      { numero_pedido: "100", sku: "SKU-A", valor_total: 10, valor_sem_frete: 9 },
      { numero_pedido: "100", sku: "SKU-A", valor_total: 5, valor_sem_frete: 4 },
    ]);
    expect(result).toHaveLength(1);
    expect(result[0].valor_total).toBe(15);
    expect(result[0].valor_sem_frete).toBe(13);
  });

  it("ignora linhas sem número de pedido", () => {
    expect(dedupeSalesOrderUpserts([
      { numero_pedido: "", sku: "SKU-A", valor_total: 10 },
    ])).toHaveLength(0);
  });

  it("mantém planilhas por nota (sem coluna SKU): uma linha por pedido", () => {
    const result = dedupeSalesOrderUpserts([
      { numero_pedido: "100", sku: "", valor_total: 10, valor_sem_frete: 9 },
      { numero_pedido: "101", sku: "", valor_total: 20, valor_sem_frete: 18 },
    ]);
    expect(result).toHaveLength(2);
  });
});
