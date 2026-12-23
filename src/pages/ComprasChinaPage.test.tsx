import { fireEvent, render, screen } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => {
  const data = {
    fetchedAt: "2026-12-11T08:00:00Z", source: "xlsx", cronograma: [], suppliers: [], aux: [], ignored: [], warnings: [],
    catalog: [
      { sku: "ZT-053", title: "Ferramenta", image: "", price: 100, brand: "HF", availability: "in stock", link: "" },
      { sku: "STOCK-LOW-ONLY", title: "Produto com stock baixo", image: "", price: 50, brand: "HF", availability: "in stock", link: "" },
    ],
    salesBySku: { "ZT-053": { sku: "ZT-053", qty90: 10, qty365: 20, valor90: 1000, valor365: 2000, pedidos: 2, ultimaVenda: "2026-12-10" } },
    inventoryBySku: {
      "ZT-053": { sku: "ZT-053", qty: 3, isInStock: true, updatedAt: "2026-12-11" },
      "STOCK-LOW-ONLY": { sku: "STOCK-LOW-ONLY", qty: 4, isInStock: true, updatedAt: "2026-12-11" },
    },
    fiscalBySku: {},
    purchases: [{ sku: "ZT-053", productName: "Ferramenta", supplier: "Fábrica", purchaseDate: "2026-11-01", qty: 10, totalUsd: 100, unitBrl: 50 }],
  };
  return {
    data,
    invoke: vi.fn().mockResolvedValue({ data: { products: [] }, error: null }),
    refresh: vi.fn(),
  };
});

vi.mock("@/components/DashboardHeader", () => ({ DashboardHeader: () => null }));
vi.mock("@/integrations/supabase/client", () => ({
  supabase: { functions: { invoke: mocks.invoke } },
}));
vi.mock("@/hooks/useCachedData", () => ({
  useCachedData: () => ({
    loading: false, refreshing: false, error: null, refresh: mocks.refresh,
    data: mocks.data,
  }),
}));

import { MemoryRouter } from "react-router-dom";
import ComprasChinaPage, { aggregateSalesRows, COMPRAS_CHINA_SHEETS, parseCsvRows, getItemEan, getItemManufacturerCode, getItemSku, getItemUnit, getItemTotal, getItemCurrency, getItemTotalCurrency, getItemDisplayCurrencies, hasItemCurrencyConflict, sumItemTotalsUsd, getDeclaredQuoteTotalUsd, summarizeSupplierPrices, parseNumber, areProductClustersCompatible, getExactProductCodeMatch, buildProductComparisonCandidates, buildUniqueCatalogNameIndex, findCatalogProductByUniqueName, buildUniqueCatalogSkuIndex, findCatalogProductByUniqueSku, buildMagentoImageMap, getItemPhotoCandidates, normalizeInventorySku, countUniqueSkuMatches, shouldIncludeReorderCandidate, shouldIncludeSupplierSheet, isLowStockWithoutRecentSales, resolveReorderProductName, buildReorderCandidateSkus, buildLatestPurchaseBySku, isPurchaseHistoryLimited, buildPurchasePriceAnalysis, productSpecSignature, hasConflictingProductSpecs } from "./ComprasChinaPage";

describe("selecção das abas de fornecedores", () => {
  it("inclui apenas abas com produtos realmente identificados", () => {
    expect(shouldIncludeSupplierSheet({
      name: "Fornecedor A", quotes: [], itemCount: 2, totalUsd: 100,
    })).toBe(true);
    expect(shouldIncludeSupplierSheet({
      name: "Notas internas", quotes: [], itemCount: 0, totalUsd: 0,
    })).toBe(false);
    expect(shouldIncludeSupplierSheet({
      name: "Aba com cabeçalho sem produtos",
      quotes: [{ quote: "Q-1", importador: "", totalUsd: null, pagamentos: "", pesoKg: null, cbm: null, qty: "", invoice: "", consolidado: "", trade: "", embarqueChina: "", previsaoNavio: "", items: [] }],
      itemCount: 0,
      totalUsd: 0,
    })).toBe(false);
  });
});

describe("limite do histórico de compras", () => {
  it("identifica quando o histórico foi truncado nos 2.000 registos mais recentes", () => {
    expect(isPurchaseHistoryLimited(["Histórico de compras: foram carregados 2.000 registos, o limite actual. O histórico pode não estar completo."])).toBe(true);
    expect(isPurchaseHistoryLimited(["Stock Magento: leitura concluída."])).toBe(false);
    expect(isPurchaseHistoryLimited([])).toBe(false);
  });
});

describe("abertura de Compras China", () => {
  it("abre as abas com vendas, estoque e compras sem referências indefinidas", () => {
    render(<QueryClientProvider client={new QueryClient()}><MemoryRouter><ComprasChinaPage /></MemoryRouter></QueryClientProvider>);
    for (const name of ["Custos & Histórico", "Produtos & cruzamento", "Cronograma", "Por fornecedor (0)", "DI / Fretes / Aux"]) {
      fireEvent.mouseDown(screen.getByRole("tab", { name }), { button: 0, ctrlKey: false });
    }
    expect(screen.getByRole("tab", { name: "DI / Fretes / Aux" })).toBeTruthy();
  });

  it("inclui na tabela de recompra SKUs com stock Magento baixo sem linha nas folhas de fornecedores", () => {
    render(<QueryClientProvider client={new QueryClient()}><MemoryRouter><ComprasChinaPage /></MemoryRouter></QueryClientProvider>);
    fireEvent.mouseDown(screen.getByRole("tab", { name: "Visão CEO" }), { button: 0, ctrlKey: false });
    expect(screen.getAllByText("STOCK-LOW-ONLY").length).toBeGreaterThanOrEqual(1);
  });

  it("mostra produtos e preços na aba do fornecedor mesmo com cabeçalhos em inglês", () => {
    mocks.data.suppliers = [{
      name: "Fornecedor Demo",
      quotes: [{
        quote: "Q-1", importador: "", totalUsd: 37.5, pagamentos: "", pesoKg: null, cbm: null,
        qty: "", invoice: "", consolidado: "", trade: "", embarqueChina: "", previsaoNavio: "",
        items: [{
          "Product Name": "Serra circular 7 polegadas",
          "SKU Compra": "SKU-ABC",
          "Quantity": "3",
          "Unit Price": "USD 12.50",
          "Total Value": "USD 37.50",
        }],
      }],
      itemCount: 1,
      totalUsd: 37.5,
    }];
    render(<QueryClientProvider client={new QueryClient()}><MemoryRouter><ComprasChinaPage /></MemoryRouter></QueryClientProvider>);
    fireEvent.mouseDown(screen.getByRole("tab", { name: "Por fornecedor (1)" }), { button: 0, ctrlKey: false });
    expect(screen.getByText("Serra circular 7 polegadas")).toBeTruthy();
    expect(screen.getByText("SKU-ABC")).toBeTruthy();
    expect(screen.getByText("3")).toBeTruthy();
    expect(screen.getByText(/12,50/)).toBeTruthy();
    mocks.data.suppliers = [];
  });
});

describe("identificação dos códigos dos produtos", () => {
  it("não confunde EAN/GTIN com SKU", () => {
    const row = {
      "GTIN (EAN)": "7908140000000",
      "Código Fabricante": "JY-018",
      "SKU Compra": "CH-018",
    };
    expect(getItemSku(row)).toBe("CH-018");
    expect(getItemManufacturerCode(row)).toBe("JY-018");
    expect(getItemEan(row)).toBe("7908140000000");
  });

  it("não inventa SKU quando a planilha só tem EAN e código do fabricante", () => {
    const row = {
      "EAN/GTIN": "7908140000000",
      "Código do Fabricante": "JY-018",
    };
    expect(getItemSku(row)).toBe("");
    expect(getItemManufacturerCode(row)).toBe("JY-018");
    expect(getItemEan(row)).toBe("7908140000000");
  });
});


describe("identificação segura dos valores de compra", () => {
  it("prioriza preço unitário e não usa preço genérico ou total como unitário", () => {
    expect(getItemUnit({ "Unit Price": "12.50", "Total Price": "125.00", "Quantity": "10" })).toBe(12.5);
    expect(getItemUnit({ "Price": "125.00", "Total": "125.00", "Quantity": "10" })).toBeNull();
  });

  it("reconhece Valor de Compra e mantém Total separado", () => {
    const row = { "Valor de Compra": "2,25", "Quantidade": "100", "Total QTYxValor": "225,00" };
    expect(getItemUnit(row)).toBe(2.25);
    expect(getItemTotal(row)).toBe(225);
  });
});


describe("leitura de moedas nos preços dos fornecedores", () => {
  it.each([
    [{ "Valor de Compra": "R$ 38,00" }, "BRL", 38],
    [{ "Unit Price": "US$ 29.00" }, "USD", 29],
    [{ "Unit Price": "€ 15,50" }, "EUR", 15.5],
    [{ "Unit Price": "¥ 120.00" }, "CNY", 120],
    [{ "Unit Price": "120.00 RMB" }, "CNY", 120],
    [{ "Unit Price (EUR)": "15.50" }, "EUR", 15.5],
    [{ "Preço Unitário EUR": "15,50" }, "EUR", 15.5],
    [{ "Unit Price (CNY)": "120.00" }, "CNY", 120],
    [{ "Valor Unitário (BRL)": "38,00" }, "BRL", 38],
    [{ "Unit Price": "15.50" }, "USD", 15.5],
  ])("identifica a moeda pelo cabeçalho ou pelo valor em %j", (row, currency, amount) => {
    expect(getItemCurrency(row)).toBe(currency);
    expect(parseNumber(getItemUnit(row) === null ? getPriceValue(row) : getItemUnit(row))).toBe(amount);
  });
});

function getPriceValue(row: Record<string, string>) {
  return Object.values(row)[0];
}


describe("compatibilidade de unidades nas especificações", () => {
  it("não confunde quantidade de peças com capacidade em litros", () => {
    expect(productSpecSignature("Carrinho com 96 peças")).toEqual(new Set(["96pcs"]));
    expect(productSpecSignature("Carrinho com 96 litros")).toEqual(new Set(["96l"]));
    expect(hasConflictingProductSpecs(
      productSpecSignature("Carrinho com 96 peças"),
      productSpecSignature("Carrinho com 96 litros"),
    )).toBe(true);
  });

  it("reconhece unidades equivalentes escritas de formas diferentes", () => {
    expect(productSpecSignature("Caixa com 96 pcs")).toEqual(new Set(["96pcs"]));
    expect(productSpecSignature("Caixa com 96 unidades")).toEqual(new Set(["96pcs"]));
    expect(hasConflictingProductSpecs(
      productSpecSignature("Caixa com 96 pcs"),
      productSpecSignature("Caixa com 96 unidades"),
    )).toBe(false);
  });

  it("continua a rejeitar diferenças de voltagem e potência", () => {
    expect(hasConflictingProductSpecs(
      productSpecSignature("Ferramenta 18V 500W"),
      productSpecSignature("Ferramenta 20V 700W"),
    )).toBe(true);
  });

  it("não confunde milímetros com metros nem quilogramas com gramas", () => {
    expect(hasConflictingProductSpecs(
      productSpecSignature("Peça com 120mm"),
      productSpecSignature("Peça com 120cm"),
    )).toBe(true);
    expect(hasConflictingProductSpecs(
      productSpecSignature("Carga de 5kg"),
      productSpecSignature("Carga de 5g"),
    )).toBe(true);
  });
});

describe("compatibilidade entre grupos de produtos", () => {
  it("não permite que um produto sem especificações una variantes de 18 V e 20 V", () => {
    const grupo18v = [new Set(["18v"])];
    const grupoPonte = [new Set<string>(), new Set(["20v"])];

    expect(areProductClustersCompatible(grupo18v, grupoPonte)).toBe(false);
  });

  it("permite unir grupos com a mesma especificação", () => {
    expect(
      areProductClustersCompatible([new Set(["18v"])], [new Set(["18v"])])
    ).toBe(true);
  });

  it("mantém compatibilidade quando um dos produtos não tem especificações", () => {
    expect(
      areProductClustersCompatible([new Set<string>()], [new Set(["18v"])])
    ).toBe(true);
  });

  it("rejeita directamente variantes com voltagens diferentes", () => {
    expect(
      areProductClustersCompatible([new Set(["18v"])], [new Set(["20v"])])
    ).toBe(false);
  });

  it("rejeita conflitos de potência mesmo quando a voltagem coincide", () => {
    expect(
      areProductClustersCompatible(
        [new Set(["18v", "500w"])],
        [new Set(["18v", "700w"])]
      )
    ).toBe(false);
  });
});


describe("cruzamento por identificadores do mesmo tipo", () => {
  it("reconhece SKU apenas quando ambos os produtos têm o mesmo SKU", () => {
    expect(getExactProductCodeMatch(
      { sku: "CH-018" },
      { sku: "CH-018" }
    )).toBe("SKU igual");
  });

  it("não confunde SKU de um produto com código do fabricante de outro", () => {
    expect(getExactProductCodeMatch(
      { sku: "ABC-100" },
      { codigoFabricante: "ABC-100" }
    )).toBeNull();
  });

  it("reconhece código do fabricante apenas com código do fabricante", () => {
    expect(getExactProductCodeMatch(
      { codigoFabricante: "JY-018" },
      { codigoFabricante: "JY-018" }
    )).toBe("Código do fabricante igual");
  });

  it("reconhece EAN/GTIN apenas com EAN/GTIN", () => {
    expect(getExactProductCodeMatch(
      { ean: "7908140000000" },
      { ean: "7908140000000" }
    )).toBe("EAN/GTIN igual");
  });

  it("não confunde EAN com SKU ou código do fabricante", () => {
    expect(getExactProductCodeMatch(
      { ean: "7908140000000" },
      { sku: "7908140000000", codigoFabricante: "7908140000000" }
    )).toBeNull();
  });

  it("ignora identificadores vazios e não cria correspondência", () => {
    expect(getExactProductCodeMatch(
      { sku: "", codigoFabricante: "", ean: "" },
      { sku: "", codigoFabricante: "", ean: "" }
    )).toBeNull();
  });
});


describe("associação de produtos ao catálogo por nome", () => {
  const product = (sku: string, title: string) => ({
    sku, title, image: `https://img.example/${sku}.jpg`, price: 10,
    brand: "Marca", availability: "in stock", link: "",
  });

  it("encontra um produto quando o nome normalizado é único", () => {
    const index = buildUniqueCatalogNameIndex([
      product("CAT-01", "Furadeira profissional 18V"),
    ]);

    expect(findCatalogProductByUniqueName(index, "Furadeira profissional 18V")?.sku).toBe("CAT-01");
  });

  it("não escolhe arbitrariamente quando existem nomes duplicados", () => {
    const index = buildUniqueCatalogNameIndex([
      product("CAT-01", "Furadeira profissional 18V"),
      product("CAT-02", "Furadeira profissional 18V"),
    ]);

    expect(findCatalogProductByUniqueName(index, "Furadeira profissional 18V")).toBeUndefined();
  });

  it("detecta duplicados mesmo com diferenças de maiúsculas e acentos", () => {
    const index = buildUniqueCatalogNameIndex([
      product("CAT-01", "Máquina de corte profissional"),
      product("CAT-02", "MAQUINA DE CORTE PROFISSIONAL"),
    ]);

    expect(findCatalogProductByUniqueName(index, "Máquina de corte profissional")).toBeUndefined();
  });

  it("não associa nomes demasiado curtos", () => {
    const index = buildUniqueCatalogNameIndex([
      product("CAT-01", "Serra"),
    ]);

    expect(findCatalogProductByUniqueName(index, "Serra")).toBeUndefined();
  });

  it("não transforma um nome ausente numa associação", () => {
    const index = buildUniqueCatalogNameIndex([
      product("CAT-01", "Furadeira profissional 18V"),
    ]);

    expect(findCatalogProductByUniqueName(index, "")).toBeUndefined();
  });
});


describe("associação segura de produtos ao catálogo por SKU", () => {
  const product = (sku: string, title = "Produto de teste") => ({
    sku, title, image: `https://img.example/${sku}.jpg`, price: 10,
    brand: "Marca", availability: "in stock", link: "",
  });

  it("encontra um produto quando o SKU exacto é único", () => {
    const normalizeSku = (value: string) => value.trim().toUpperCase();
    const index = buildUniqueCatalogSkuIndex([product("00123")], normalizeSku);
    expect(findCatalogProductByUniqueSku(index, "00123", normalizeSku)?.sku).toBe("00123");
  });

  it("não escolhe arbitrariamente quando existem SKUs exactos duplicados", () => {
    const normalizeSku = (value: string) => value.trim().toUpperCase();
    const index = buildUniqueCatalogSkuIndex([product("ABC-01"), product("ABC-01", "Outro produto")], normalizeSku);
    expect(findCatalogProductByUniqueSku(index, "ABC-01", normalizeSku)).toBeUndefined();
  });

  it("rejeita colisões causadas pela normalização de zeros à esquerda", () => {
    const normalizeSku = (value: string) => value.trim().replace(/^0+/, "");
    const index = buildUniqueCatalogSkuIndex([product("00123"), product("123", "Outro produto")], normalizeSku);
    expect(findCatalogProductByUniqueSku(index, "123", normalizeSku)).toBeUndefined();
  });

  it("não associa um SKU vazio", () => {
    const normalizeSku = (value: string) => value.trim().toUpperCase();
    const index = buildUniqueCatalogSkuIndex([product("00123")], normalizeSku);
    expect(findCatalogProductByUniqueSku(index, "", normalizeSku)).toBeUndefined();
  });
});


describe("imagens de produtos Magento", () => {
  it("indexa imagens apenas por SKU válido e URL HTTP(S)", () => {
    expect(buildMagentoImageMap([
      { sku: " ab-123 ", image_url: "https://loja.example/media/a.jpg" },
      { sku: "AB-124", image_url: "javascript:alert(1)" },
      { sku: "", image_url: "https://loja.example/media/sem-sku.jpg" },
      { sku: "AB-125", image_url: null },
    ])).toEqual({ "AB-123": "https://loja.example/media/a.jpg" });
  });
  
  it("extrai URL de imagem quando a planilha exporta a fórmula IMAGE", () => {
    expect(getItemPhotoCandidates({
      "Imagem do produto": '=IMAGE("https://cdn.example.com/produtos/serra.jpg")',
    })).toEqual(["https://cdn.example.com/produtos/serra.jpg"]);
  });

  it("mantém URLs diretos de imagem e ignora URLs sem relação com imagem", () => {
    expect(getItemPhotoCandidates({
      "Link do produto": "https://loja.example/produto/serra",
      "Foto": "https://cdn.example.com/serra.webp",
    })).toEqual(["https://cdn.example.com/serra.webp"]);
  });
});

describe("geração de candidatos para comparação de produtos", () => {
  it("reconhece produtos com vários termos técnicos específicos em comum", () => {
    const items = [
      { fornecedor: "Fábrica A", nome: "Furadeira impacto 18V brushless bateria" },
      { fornecedor: "Fábrica B", nome: "Furadeira impacto 18V brushless sem bateria" },
      { fornecedor: "Fábrica C", nome: "Serra circular profissional industrial" },
    ];
    expect(buildProductComparisonCandidates(items)).toContainEqual([0, 1]);
    expect(buildProductComparisonCandidates(items)).not.toContainEqual([0, 2]);
  });

  it("não agrupa produtos diferentes apenas por palavras comerciais genéricas", () => {
    const items = [
      { fornecedor: "Fornecedor A", nome: "Carrinho ergonômico para chave de impacto profissional 96 peças" },
      { fornecedor: "Fornecedor B", nome: "Carrinho ergonômico para ferramentas profissionais 96 litros" },
      { fornecedor: "Fornecedor C", nome: "Chave de impacto industrial profissional 96V" },
    ];
    const pairs = buildProductComparisonCandidates(items);
    expect(pairs).not.toContainEqual([0, 1]);
    expect(pairs).not.toContainEqual([0, 2]);
  });

  it("reconhece sinónimos de produto entre português do Brasil e de Portugal", () => {
    const items = [
      { fornecedor: "Fornecedor A", nome: "Furadeira de impacto 18V brushless bateria" },
      { fornecedor: "Fornecedor B", nome: "Berbequim de impacto 18V brushless bateria" },
      { fornecedor: "Fornecedor C", nome: "Esmerilhadeira angular 18V brushless bateria" },
      { fornecedor: "Fornecedor D", nome: "Rebarbadora angular 18V brushless bateria" },
    ];
    const pairs = buildProductComparisonCandidates(items);
    expect(pairs).toContainEqual([0, 1]);
    expect(pairs).toContainEqual([2, 3]);
    expect(pairs).not.toContainEqual([0, 2]);
  });

  it("distingue subtipos de serra com especificações técnicas partilhadas", () => {
    const items = [
      { fornecedor: "Fornecedor A", nome: "Serra circular 18V brushless bateria" },
      { fornecedor: "Fornecedor B", nome: "Serra sabre 18V brushless bateria" },
    ];
    expect(buildProductComparisonCandidates(items)).not.toContainEqual([0, 1]);
  });

  it("não cruza tipos de produto diferentes só porque partilham termos técnicos", () => {
    const items = [
      { fornecedor: "Fornecedor A", nome: "Carrinho ergonômico para chave de impacto bateria brushless industrial" },
      { fornecedor: "Fornecedor B", nome: "Chave de impacto bateria brushless profissional" },
      { fornecedor: "Fornecedor C", nome: "Carrinho ergonômico para ferramentas bateria brushless industrial" },
    ];
    const pairs = buildProductComparisonCandidates(items);
    expect(pairs).not.toContainEqual([0, 1]);
    expect(pairs).toContainEqual([0, 2]);
  });

  it("inclui correspondências por SKU, código de fabricante e EAN", () => {
    const items = [
      { fornecedor: "A", sku: "SKU-1" },
      { fornecedor: "B", sku: "SKU-1" },
      { fornecedor: "C", codigoFabricante: "FAB-2" },
      { fornecedor: "D", codigoFabricante: "FAB-2" },
      { fornecedor: "E", ean: "1234567890123" },
      { fornecedor: "F", ean: "1234567890123" },
    ];
    const pairs = buildProductComparisonCandidates(items);
    expect(pairs).toContainEqual([0, 1]);
    expect(pairs).toContainEqual([2, 3]);
    expect(pairs).toContainEqual([4, 5]);
  });

  it("não cria candidatos entre dois itens do mesmo fornecedor", () => {
    const items = [
      { fornecedor: "Mesmo fornecedor", sku: "SKU-1", nome: "Furadeira profissional industrial" },
      { fornecedor: "Mesmo fornecedor", sku: "SKU-1", nome: "Furadeira profissional industrial" },
      { fornecedor: "Outro fornecedor", sku: "SKU-1", nome: "Furadeira profissional industrial" },
    ];
    const pairs = buildProductComparisonCandidates(items);
    expect(pairs).not.toContainEqual([0, 1]);
    expect(pairs).toContainEqual([0, 2]);
    expect(pairs).toContainEqual([1, 2]);
  });

  it("remove pares duplicados quando partilham vários trios de tokens", () => {
    const items = [
      { fornecedor: "A", nome: "Furadeira impacto 18V brushless compacta" },
      { fornecedor: "B", nome: "Furadeira impacto 18V brushless portátil" },
    ];
    const pairs = buildProductComparisonCandidates(items);
    expect(pairs.filter(pair => pair[0] === 0 && pair[1] === 1)).toHaveLength(1);
  });
});

describe("parser CSV da planilha Compras China", () => {
  it("preserva vírgulas, aspas escapadas e quebras de linha dentro de campos", () => {
    expect(parseCsvRows('SKU,Descrição,Nota\r\n00123,"Carrinho, profissional","linha 1\nlinha 2"\r\n')).toEqual([
      ["SKU", "Descrição", "Nota"],
      ["00123", "Carrinho, profissional", "linha 1\nlinha 2"],
    ]);
  });
  it("preserva zeros à esquerda e células vazias", () => {
    expect(parseCsvRows('SKU,Preço,Observação\n000012,,""\n')).toEqual([
      ["SKU", "Preço", "Observação"], ["000012", "", ""],
    ]);
  });
  it("reconhece as 45 abas com identificadores confirmados", () => {
    expect(COMPRAS_CHINA_SHEETS).toHaveLength(45);
    expect(COMPRAS_CHINA_SHEETS[0]).toEqual({ name: "IMPORTAÇÕES", gid: 348555235 });
    expect(COMPRAS_CHINA_SHEETS[44]).toEqual({ name: "Planner - Datas Comemorativas", gid: 1404313888 });
  });
});


describe("cruzamento de vendas faturáveis em Compras China", () => {
  const cutoff90 = Date.parse("2026-09-15T00:00:00Z");

  it("exclui vendas canceladas, devolvidas e da categoria interna", () => {
    const result = aggregateSalesRows([
      { sku: "SKU-1", quantidade: 3, valor_sem_frete: 300, valor_total: 360, status: "Faturada", categoria: "Normal", data_pedido: "2026-12-10" },
      { sku: "SKU-1", quantidade: 8, valor_sem_frete: 800, valor_total: 900, status: "Cancelada", categoria: "Normal", data_pedido: "2026-12-11" },
      { sku: "SKU-1", quantidade: 5, valor_sem_frete: 500, valor_total: 550, status: "Devolvida", categoria: "Normal", data_pedido: "2026-12-12" },
      { sku: "SKU-1", quantidade: 7, valor_sem_frete: 700, valor_total: 750, status: "Faturada", categoria: "Interna", data_pedido: "2026-12-13" },
    ], cutoff90);

    expect(result["SKU-1"]).toMatchObject({ qty90: 3, qty365: 3, valor90: 300, valor365: 300, pedidos: 1 });
  });

  it("usa valor faturável/sem frete e não o valor bruto com frete", () => {
    const result = aggregateSalesRows([
      { sku: "SKU-2", quantidade: 2, valor_sem_frete: 180, valor_total: 240, status: "Faturada", categoria: "Normal", data_pedido: "2026-12-10" },
    ], cutoff90);

    expect(result["SKU-2"].valor90).toBe(180);
    expect(result["SKU-2"].valor365).toBe(180);
  });

  it("respeita is_faturavel calculado no banco mesmo quando o status textual é ambíguo", () => {
    const result = aggregateSalesRows([
      { sku: "SKU-3", quantidade: 4, valor_faturavel: 320, valor_sem_frete: 320, valor_total: 400, is_faturavel: false, status: "Faturada", categoria: "Normal", data_pedido: "2026-12-10" },
      { sku: "SKU-3", quantidade: 2, valor_faturavel: 160, valor_sem_frete: 160, valor_total: 200, is_faturavel: true, status: "Outro", categoria: "Normal", data_pedido: "2026-12-11" },
    ], cutoff90);

    expect(result["SKU-3"]).toMatchObject({ qty90: 2, qty365: 2, valor90: 160, valor365: 160, pedidos: 1 });
  });

  it("acumula páginas sem perder os totais anteriores", () => {
    const first = aggregateSalesRows([
      { sku: "SKU-4", quantidade: 1, valor_sem_frete: 50, status: "Faturada", categoria: "Normal", data_pedido: "2026-12-10" },
    ], cutoff90);
    const second = aggregateSalesRows([
      { sku: "SKU-4", quantidade: 2, valor_sem_frete: 100, status: "Faturada", categoria: "Normal", data_pedido: "2026-12-11" },
    ], cutoff90, first);

    expect(second["SKU-4"]).toMatchObject({ qty90: 3, qty365: 3, valor90: 150, valor365: 150, pedidos: 2 });
    expect(first["SKU-4"].qty365).toBe(1);
  });

  it("mantém SKUs com zeros à esquerda separados nas vendas", () => {
    const result = aggregateSalesRows([
      { sku: "00123", quantidade: 2, valor_sem_frete: 100, status: "Faturada", categoria: "Normal", data_pedido: "2026-12-10" },
      { sku: "123", quantidade: 5, valor_sem_frete: 250, status: "Faturada", categoria: "Normal", data_pedido: "2026-12-11" },
    ], cutoff90);

    expect(result["00123"]).toMatchObject({ qty90: 2, qty365: 2, valor365: 100 });
    expect(result["123"]).toMatchObject({ qty90: 5, qty365: 5, valor365: 250 });
    expect(Object.keys(result)).toEqual(expect.arrayContaining(["00123", "123"]));
  });
});


describe("correspondência do estoque Magento", () => {
  it("preserva zeros à esquerda para não misturar SKUs diferentes", () => {
    expect(normalizeInventorySku(" 00123 ")).toBe("00123");
    expect(normalizeInventorySku("123")).toBe("123");
    expect(normalizeInventorySku(" ab 01 ")).toBe("AB01");
    expect(normalizeInventorySku("00123")).not.toBe(normalizeInventorySku("123"));
  });
});


describe("contagem de correspondências por SKU", () => {
  it("conta cada produto uma única vez mesmo quando aparece em várias compras", () => {
    const rows = [
      { sku: "ZT-053", matched: true },
      { sku: " ZT-053 ", matched: true },
      { sku: "ZT-053", matched: false },
      { sku: "AB-100", matched: true },
      { sku: "", matched: true },
    ];
    expect(countUniqueSkuMatches(rows, row => row.matched)).toBe(2);
  });

  it("não junta SKUs diferentes apenas por zeros à esquerda", () => {
    const rows = [
      { sku: "00123", matched: true },
      { sku: "123", matched: true },
    ];
    expect(countUniqueSkuMatches(rows, row => row.matched)).toBe(2);
  });
});


describe("filtro de produtos na sugestão de recompra", () => {
  it("inclui SKUs com stock baixo mesmo sem qualquer venda registada", () => {
    const sales = {
      "SKU-VENDA": { sku: "SKU-VENDA", qty90: 4, qty365: 8, valor90: 40, valor365: 80, pedidos: 2, ultimaVenda: "2026-12-10" },
    };
    const inventory = {
      "SKU-VENDA": { sku: "SKU-VENDA", qty: 100, isInStock: true, updatedAt: "" },
      "SKU-BAIXO": { sku: "SKU-BAIXO", qty: 3, isInStock: true, updatedAt: "" },
      "SKU-ZERO": { sku: "SKU-ZERO", qty: 0, isInStock: false, updatedAt: "" },
      "SKU-DESCONHECIDO": { sku: "SKU-DESCONHECIDO", qty: null, isInStock: null, updatedAt: "" },
    };
    expect(buildReorderCandidateSkus(sales, inventory)).toEqual(expect.arrayContaining(["SKU-VENDA", "SKU-BAIXO", "SKU-ZERO"]));
    expect(buildReorderCandidateSkus(sales, inventory)).not.toContain("SKU-DESCONHECIDO");
  });

  it("separa SKUs com zeros à esquerda na lista de candidatos", () => {
    const inventory = {
      "00123": { sku: "00123", qty: 4, isInStock: true, updatedAt: "" },
      "123": { sku: "123", qty: 90, isInStock: true, updatedAt: "" },
    };
    expect(buildReorderCandidateSkus({}, inventory)).toEqual(["00123"]);
  });

  it("não interpreta stock desconhecido como zero nem como stock baixo", () => {
    expect(shouldIncludeReorderCandidate(0, null)).toBe(false);
    expect(shouldIncludeReorderCandidate(0, undefined)).toBe(false);
  });

  it("mantém produtos com vendas recentes mesmo sem informação de stock", () => {
    expect(shouldIncludeReorderCandidate(1, null)).toBe(true);
  });

  it("inclui stock baixo conhecido, incluindo zero, e exclui stock confortável sem vendas", () => {
    expect(shouldIncludeReorderCandidate(0, 0)).toBe(true);
    expect(shouldIncludeReorderCandidate(0, 19)).toBe(true);
    expect(shouldIncludeReorderCandidate(0, 20)).toBe(false);
    expect(shouldIncludeReorderCandidate(0, 80)).toBe(false);
  });
});


describe("nome do produto na sugestão de recompra", () => {
  it("prioriza o título do catálogo", () => {
    expect(resolveReorderProductName("Furadeira 18V", "Furadeira profissional", "00123")).toBe("Furadeira 18V");
  });
  it("usa o nome da última compra quando não existe título no catálogo", () => {
    expect(resolveReorderProductName("", "Carrinho ergonómico", "00123")).toBe("Carrinho ergonómico");
  });
  it("usa o SKU como último recurso sem inventar uma descrição", () => {
    expect(resolveReorderProductName(null, "", "00123")).toBe("00123");
    expect(resolveReorderProductName(null, null, "")).toBe("—");
  });
});

describe("índice da última compra por SKU", () => {
  it("selecciona a compra mais recente sem juntar códigos com zeros à esquerda", () => {
    const result = buildLatestPurchaseBySku([
      { sku: "00123", productName: "Produto A", supplier: "Fornecedor antigo", purchaseDate: "2026-01-01", qty: 1, totalUsd: 10, unitBrl: null },
      { sku: "00123", productName: "Produto A", supplier: "Fornecedor recente", purchaseDate: "2026-12-01", qty: 2, totalUsd: 30, unitBrl: null },
      { sku: "123", productName: "Produto B", supplier: "Outro fornecedor", purchaseDate: "2026-11-01", qty: 1, totalUsd: 20, unitBrl: null },
    ]);
    expect(result.get("00123")?.supplier).toBe("Fornecedor recente");
    expect(result.get("123")?.supplier).toBe("Outro fornecedor");
  });
});


describe("indicação de stock baixo sem vendas recentes", () => {
  it("sinaliza stock conhecido abaixo de 20 para validação manual", () => {
    expect(isLowStockWithoutRecentSales(0, 0)).toBe(true);
    expect(isLowStockWithoutRecentSales(0, 19)).toBe(true);
  });

  it("não sinaliza stock confortável, desconhecido ou produtos com vendas recentes", () => {
    expect(isLowStockWithoutRecentSales(0, 20)).toBe(false);
    expect(isLowStockWithoutRecentSales(0, null)).toBe(false);
    expect(isLowStockWithoutRecentSales(5, 3)).toBe(false);
  });
});


describe("análise de evolução de preços e fornecedores", () => {
  it("compara apenas o mesmo SKU e a mesma moeda", () => {
    const result = buildPurchasePriceAnalysis([
      { sku: "SKU-1", nome: "Produto", fornecedor: "Fornecedor A", unit: 10, qty: 10, currency: "USD", embarque: "2026-10-01" },
      { sku: "SKU-1", nome: "Produto", fornecedor: "Fornecedor B", unit: 12, qty: 20, currency: "USD", embarque: "2026-11-01" },
      { sku: "SKU-1", nome: "Produto", fornecedor: "Fornecedor C", unit: 15, qty: 10, currency: "EUR", embarque: "2026-11-01" },
      { sku: "SKU-2", nome: "Outro", fornecedor: "Fornecedor A", unit: 8, qty: 5, currency: "USD" },
    ]);
    expect(result).toHaveLength(3);
    const usd = result.find(item => item.sku === "SKU-1" && item.currency === "USD");
    expect(usd?.min).toBe(10);
    expect(usd?.max).toBe(12);
    expect(usd?.weightedAverage).toBeCloseTo(11.3333, 3);
    expect(usd?.supplierCount).toBe(2);
    expect(usd?.variationPct).toBe(20);
    expect(result.some(item => item.sku === "SKU-1" && item.currency === "EUR")).toBe(true);
  });

  it("inclui custo unitário histórico em BRL sem misturar total USD", () => {
    const result = buildPurchasePriceAnalysis([], [
      { sku: "SKU-1", productName: "Produto", supplier: "Histórico A", purchaseDate: "2026-01-01", qty: 2, totalUsd: 100, unitBrl: 50 },
      { sku: "SKU-1", productName: "Produto", supplier: "Histórico B", purchaseDate: "2026-06-01", qty: 2, totalUsd: 120, unitBrl: 60 },
    ]);
    expect(result).toHaveLength(1);
    expect(result[0].currency).toBe("BRL");
    expect(result[0].min).toBe(50);
    expect(result[0].max).toBe(60);
    expect(result[0].points.map(point => point.date)).toEqual(["2026-01-01", "2026-06-01"]);
  });

  it("ignora preços ausentes, zero e SKU vazio", () => {
    expect(buildPurchasePriceAnalysis([
      { sku: "", fornecedor: "A", unit: 10, currency: "USD" },
      { sku: "SKU-1", fornecedor: "A", unit: 0, currency: "USD" },
      { sku: "SKU-2", fornecedor: "A", unit: null, currency: "USD" },
    ])).toEqual([]);
  });
});


describe("total USD declarado na cotação", () => {
  it("usa a coluna explicitamente identificada como total USD, não uma posição fixa", () => {
    expect(getDeclaredQuoteTotalUsd(
      ["Quote", "Importador", "Pagamento 30%", "Total USD", "Invoice"],
      ["Q-1", "Fábrica", "30%", "125.50", "INV-1"],
      [],
      [{ "Line Total USD": "100.00" }],
    )).toBe(125.5);
  });

  it("não trata total de outra moeda como USD e soma apenas linhas USD", () => {
    expect(getDeclaredQuoteTotalUsd(
      ["Quote", "Importador", "Total EUR"],
      ["Q-1", "Fábrica", "900.00"],
      [],
      [
        { "Line Total USD": "100.00" },
        { "Line Total EUR": "900.00" },
        { "Line Total CNY": "500.00" },
      ],
    )).toBe(100);
  });

  it("não assume que um cabeçalho genérico Total representa USD", () => {
    expect(getDeclaredQuoteTotalUsd(
      ["Quote", "Importador", "Total"],
      ["Q-1", "Fábrica", "900.00"],
      [],
      [{ "Line Total USD": "100.00" }],
    )).toBe(100);
  });
});

describe("totais de fornecedores por moeda", () => {
  it("soma no total USD apenas linhas declaradas em USD", () => {
    const items = [
      { "Line Total USD": "100.00" },
      { "Line Total (EUR)": "80.00" },
      { "Total Value CNY": "500.00" },
      { "Total Value BRL": "250.00" },
    ];
    expect(sumItemTotalsUsd(items)).toBe(100);
  });

  it("identifica a moeda do total da linha quando não existe preço unitário", () => {
    expect(getItemCurrency({ "Total Value (EUR)": "80.00" })).toBe("EUR");
    expect(getItemCurrency({ "Line Total CNY": "500.00" })).toBe("CNY");
    expect(getItemCurrency({ "Unit Price": "12.50", "Line Total (EUR)": "100.00" })).toBe("EUR");
    expect(getItemCurrency({ "Order Total EUR": "900.00", "Line Total USD": "100.00" })).toBe("USD");
  });

  it("apresenta unitário e total nas moedas declaradas quando existe conflito", () => {
    expect(getItemDisplayCurrencies({
      "Unit Price USD": "12.50",
      "Line Total EUR": "100.00",
    })).toEqual({
      unitCurrency: "USD",
      totalCurrency: "EUR",
      conflict: true,
    });
  });

  it("usa a moeda do unitário quando o total é calculado pela quantidade", () => {
    expect(getItemDisplayCurrencies({
      "Unit Price EUR": "12.50",
      "Quantity": "4",
    })).toEqual({
      unitCurrency: "EUR",
      totalCurrency: "EUR",
      conflict: false,
    });
  });

  it("identifica conflito entre moeda unitária e moeda do total", () => {
    expect(hasItemCurrencyConflict({ "Unit Price USD": "12.50", "Line Total EUR": "100.00" })).toBe(true);
    expect(hasItemCurrencyConflict({ "Unit Price EUR": "12.50", "Line Total EUR": "100.00" })).toBe(false);
    expect(hasItemCurrencyConflict({ "Unit Price": "12.50", "Line Total EUR": "100.00" })).toBe(false);
  });

  it("detecta a moeda explicitamente declarada no total da linha", () => {
    expect(getItemTotalCurrency({ "Unit Price USD": "12.50", "Line Total EUR": "100.00" })).toBe("EUR");
    expect(getItemTotalCurrency({ "Line Total USD": "100.00" })).toBe("USD");
    expect(getItemTotalCurrency({ "Line Total": "100.00" })).toBeNull();
  });

  it("exclui linhas com conflito explícito entre moeda unitária e moeda do total", () => {
    expect(sumItemTotalsUsd([
      { "Unit Price USD": "12.50", "Line Total EUR": "100.00" },
      { "Unit Price EUR": "12.50", "Line Total USD": "100.00" },
      { "Unit Price USD": "12.50", "Line Total USD": "100.00" },
      { "Unit Price": "12.50", "Line Total USD": "50.00" },
    ])).toBe(150);
  });

  it("não assume USD quando a linha não declara moeda", () => {
    expect(sumItemTotalsUsd([
      { "Unit Price": "12.50", "Line Total": "125.00" },
      { "Unit Price EUR": "10.00", "Line Total EUR": "100.00" },
      { "Unit Price USD": "8.00", "Line Total USD": "80.00" },
    ])).toBe(80);
  });

  it("mantém o total USD como zero quando todas as linhas estão noutras moedas", () => {
    expect(sumItemTotalsUsd([
      { "Line Total (EUR)": "80.00" },
      { "Total Value CNY": "500.00" },
    ])).toBe(0);
  });
});

describe("integridade dos preços e quantidades", () => {
  it("não usa totais de encomenda, frete ou factura como total da linha do produto", () => {
    expect(getItemTotal({
      "Line Total": "24.00",
      "Order Total": "900.00",
      "Freight Total": "40.00",
      "Invoice Total": "940.00",
    })).toBe(24);
    expect(getItemTotal({ "Order Total": "900.00", "Freight Total": "40.00" })).toBeNull();
  });

  it("não apresenta média ponderada parcial quando uma cotação não tem quantidade", () => {
    const summary = summarizeSupplierPrices([
      { unit: 10, qty: 10, currency: "USD" },
      { unit: 20, qty: null, currency: "USD" },
    ]);
    expect(summary).toHaveLength(1);
    expect(summary[0].weightedAverage).toBeNull();
    expect(summary[0].missingQtyCount).toBe(1);
    expect(summary[0].min).toBe(10);
    expect(summary[0].max).toBe(20);
  });

  it("mantém a média ponderada quando todas as quantidades estão preenchidas", () => {
    const summary = summarizeSupplierPrices([
      { unit: 10, qty: 10, currency: "USD" },
      { unit: 20, qty: 30, currency: "USD" },
    ]);
    expect(summary[0].weightedAverage).toBe(17.5);
    expect(summary[0].missingQtyCount).toBe(0);
  });

  it("não transforma quantidade ausente em zero nem a exclui silenciosamente da média", () => {
    const result = buildPurchasePriceAnalysis([
      { sku: "SKU-QTY", nome: "Produto", fornecedor: "Fornecedor A", unit: 10, qty: 10, currency: "USD" },
      { sku: "SKU-QTY", nome: "Produto", fornecedor: "Fornecedor B", unit: 20, qty: null, currency: "USD" },
    ]);
    expect(result).toHaveLength(1);
    expect(result[0].points.map(point => point.qty)).toEqual([10, null]);
    expect(result[0].weightedAverage).toBeNull();
    expect(result[0].suppliers.find(item => item.name === "Fornecedor B")?.weightedAverage).toBeNull();
  });
});
