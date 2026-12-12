import { describe, expect, it, vi } from "vitest";

vi.mock("@/integrations/supabase/client", () => ({ supabase: {} }));

import { calculateAbandonedCartAnalysis, calculatePdvAnalysis, type AbandonedCartNormalized } from "./pdv-intelligence";
import { parseValueSmart, normalizeHeaderForMap } from "./intelligent-motor";
import { classifyIntent, runNexusIntelligence, safeExecuteQuery } from "./nexus-intelligence";

describe("regressões da atualização de inteligência", () => {
  it("soma os carrinhos e preserva categoria e cliente no agrupamento", () => {
    const cart: AbandonedCartNormalized = {
      id: "1", quoteId: "10", customerName: "Cliente", customerEmail: "cliente@example.test",
      customerPhone: null, totalValue: 150, itemsCount: 1,
      items: [{ sku: "ZT-053", name: "Ferramenta", category: "Ferramentas", quantity: 2, value: 150 }],
      createdAt: null, updatedAt: null, checkoutStep: null, raw: {}, source: "magento",
    };
    const result = calculateAbandonedCartAnalysis([cart, { ...cart, id: "2" }], []);
    expect(result.totalValue).toBe(300);
    expect(result.categoriesAbandoned).toEqual([{ category: "Ferramentas", count: 2, value: 300 }]);
    expect(result.productsAbandoned).toEqual([{ sku: "ZT-053", name: "Ferramenta", count: 4, value: 300 }]);
    expect(result.recurrentCustomers).toEqual([{ customerId: "cliente@example.test", name: "Cliente", orderCount: 2 }]);
  });

  it("só conta carrinho como recuperado quando existe pedido pago com o mesmo quote_id", () => {
    const cart: AbandonedCartNormalized = {
      id: "cart-1", quoteId: "quote-10", customerName: "Cliente", customerEmail: "cliente@example.test",
      customerPhone: null, totalValue: 150, itemsCount: 1, items: [],
      createdAt: null, updatedAt: null, checkoutStep: null, raw: {}, source: "magento",
    };
    const orders = [
      {
        id: "order-paid", seller_id: null, seller_name: null, customer_name: "Cliente",
        customer_email: null, customer_phone: null, total_value: 150, status: "paid" as const,
        source: "abandoned_cart" as const, payment_link: null, quote_id: "quote-10",
        sent_via_whatsapp_at: null, created_at: "2026-12-01T10:00:00Z",
      },
      {
        id: "order-pending", seller_id: null, seller_name: null, customer_name: "Cliente",
        customer_email: null, customer_phone: null, total_value: 200, status: "awaiting_payment" as const,
        source: "abandoned_cart" as const, payment_link: "https://checkout.test",
        quote_id: "quote-20", sent_via_whatsapp_at: null, created_at: "2026-12-01T10:00:00Z",
      },
    ];
    const result = calculateAbandonedCartAnalysis([cart, { ...cart, id: "cart-2", quoteId: "quote-20" }], orders);
    expect(result.confirmedConversions).toBe(1);
    expect(result.totalRecovered).toBe(150);
    expect(result.recoveryRate).toBe(50);
  });

  it("analisa PDV vazio sem acessar uma variável inexistente", () => {
    const result = calculatePdvAnalysis([]);
    expect(result.totalProposals).toBe(0);
    expect(result.productsSold).toEqual([]);
    expect(result.conversionRate).toBe(0);
  });

  it("interpreta valores brasileiros e americanos sem erro de substituição", () => {
    expect(parseValueSmart("R$ 1.234,56", "pt-BR")).toBe(1234.56);
    expect(parseValueSmart("$1,234.56", "en-US")).toBe(1234.56);
    expect(normalizeHeaderForMap("Descrição do Produto")).toBe("descricao_do_produto");
  });

  it("reconhece perguntas equivalentes com acentos, variações e pontuação", () => {
    const cases: Array<[string, string]> = [
      ["Quanto vendemos hoje?", "sales_daily"],
      ["Qual foi o melhor dia deste mês?", "sales_best_day"],
      ["Top 20 produtos mais vendidos!", "top_products"],
      ["Qual setor está a crescer?", "sector_growth"],
      ["Qual setor está a perder vendas?", "sector_decline"],
      ["Quais produtos precisam de reposição?", "products_restock"],
      ["Quais produtos comprados na China ainda não venderam?", "china_products"],
      ["Quais fornecedores têm melhores preços?", "supplier_prices"],
      ["Quantos carrinhos abandonados temos?", "abandoned_carts"],
      ["Quanto recuperamos dos carrinhos?", "abandoned_recovery"],
      ["Qual é o desempenho do PDV?", "pdv_performance"],
      ["Quais produtos têm maior margem?", "high_margin"],
      ["Qual foi a evolução das vendas nos últimos 90 dias?", "sales_evolution"],
    ];

    for (const [question, expectedIntent] of cases) {
      expect(classifyIntent(question).intent, question).toBe(expectedIntent);
    }
    expect(classifyIntent("Evolucao das vendas no ultimo trimestre").intent).toBe("sales_evolution");
    expect(classifyIntent("Quais produtos da China estão sem vendas?").intent).toBe("china_products");
    expect(classifyIntent("Quanto vendemos hoje?").confidence).toBeGreaterThan(0.6);
  });

  it("reutiliza a intenção anterior apenas em perguntas de seguimento", () => {
    expect(classifyIntent("E desses, quais são os principais?", "top_products").intent).toBe("top_products");
    expect(classifyIntent("Explique melhor", "sales_daily").intent).toBe("sales_daily");
    expect(classifyIntent("Quero falar sobre outra coisa", "sales_daily").intent).toBe("custom");
    expect(classifyIntent("E desses, quais são os principais?").intent).toBe("custom");
  });

  it("responde a seguimentos usando apenas o resultado anterior, sem repetir a consulta", async () => {
    const previousAnswer = [
      "1. SKU-A | 20 un. | R$ 200,00",
      "2. SKU-B | 18 un. | R$ 180,00",
      "3. SKU-C | 15 un. | R$ 150,00",
      "4. SKU-D | 12 un. | R$ 120,00",
      "5. SKU-E | 10 un. | R$ 100,00",
      "6. SKU-F | 8 un. | R$ 80,00",
    ].join("\n");

    const result = await runNexusIntelligence("E desses, quais são os principais?", {
      user_role: "admin",
      allowed_sources: ["sales"],
      previous_intent: "top_products",
      previous_answer: previousAnswer,
      previous_explanation: "Ranking calculado pelas vendas faturáveis.",
      previous_data_source: "sales_orders",
    });

    expect(result.success).toBe(true);
    expect(result.answer).toContain("1. SKU-A");
    expect(result.answer).toContain("5. SKU-E");
    expect(result.answer).not.toContain("SKU-F");
    expect(result.explanation).toContain("sem nova consulta");
  });

  it("propaga o cancelamento para o executor da consulta", async () => {
    const controller = new AbortController();
    const pending = safeExecuteQuery(
      () => new Promise(() => undefined),
      { user_role: "viewer", allowed_sources: ["sales"], signal: controller.signal },
    );

    controller.abort();
    const result = await pending;
    expect(result.error).toContain("cancelada");
  });

  it("carrega o classificador e retorna uma resposta segura para consulta desconhecida", async () => {
    expect(classifyIntent("Quais os 20 produtos mais vendidos?").intent).toBe("top_products");
    const result = await runNexusIntelligence("consulta sem intenção reconhecida");
    expect(result.success).toBe(false);
    expect(result.intent).toBe("custom");
  });
});