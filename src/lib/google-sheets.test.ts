import { describe, expect, it } from "vitest";
import { dedupeSalesOrderUpserts, ensureUniqueOrderIds } from "@/lib/google-sheets";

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

describe("nota repetida em empresas/status diferentes", () => {
  it("não funde HF e M HORUS com o mesmo número de nota", () => {
    const rows = [
      { numero_pedido: "500", sku: "", empresa: "HF", status: "Faturada", valor_sem_frete: 100 },
      { numero_pedido: "500", sku: "", empresa: "M HORUS", status: "Faturada", valor_sem_frete: 40 },
    ];
    const deduped = dedupeSalesOrderUpserts(rows);
    expect(deduped).toHaveLength(2);
    const unique = ensureUniqueOrderIds(deduped);
    expect(new Set(unique.map((r) => r.numero_pedido)).size).toBe(2);
    expect(unique[0].numero_pedido).toBe("500");
    expect(unique.reduce((s, r) => s + Number(r.valor_sem_frete), 0)).toBe(140);
  });

  it("mantém Faturada e Cancelada da mesma nota separadas", () => {
    const deduped = dedupeSalesOrderUpserts([
      { numero_pedido: "600", sku: "", empresa: "HF", status: "Faturada", valor_sem_frete: 10 },
      { numero_pedido: "600", sku: "", empresa: "HF", status: "Cancelada", valor_sem_frete: 10 },
    ]);
    expect(deduped).toHaveLength(2);
  });
});
