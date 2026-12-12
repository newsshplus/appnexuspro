# NexusPro 2027 — Auditoria técnica (Prompt 1, somente leitura)

Base auditada: `main` @ `28a8d20` (12/12/2026). Nada foi alterado em código, banco ou configuração para produzir este relatório.
Fora do alcance desta auditoria (não verificado): o banco de produção real (só li as migrações), o conteúdo da planilha de Compras China (não tenho acesso ao Google Sheets daqui), o `vite build`/`tsc`/testes (não executáveis neste ambiente).

## 1. Arquitetura atual

- **Front:** React 18 + Vite 5 + TS, rotas em `src/App.tsx` com hubs (`/vendas`, `/operacoes`, `/ia`, `/fiscal`, `/admin`). Cache stale‑while‑revalidate em IndexedDB/localStorage (`useCachedData`, `persistent-cache`).
- **Back:** Supabase self‑hosted (VPS) com 55 Edge Functions Deno (`supabase/functions`), 142 migrações, CI com tsc, lint, vitest, build, `harden-functions.py`, `deno fmt/check`.
- **Faturamento (fonte única):** `sales_orders` + colunas geradas `status_class`, `is_faturavel`, `valor_faturavel`; views `vw_vendas_validas`, `vw_devolucoes`; RPCs server‑side (`fn_painel_vendas`, `fn_faturamento_*`, `fn_vendas_paginado`, `fn_demanda_sku`, `get_product_sales_agg`…). Migrações `20261102`–`20261104`.
- **Testes existentes (8 arquivos):** `salesRules`, `edgeError`, `magento-result`, 4 em `lib/intelligence`, 1 exemplo. Nenhum teste de importação, Compras China, crosslayer, commercial/pdv/nexus‑intelligence.

## 2. Funcionalidades existentes (comprovadas no código)

| Área | Situação |
|---|---|
| Vendas via Google Sheets | `salesSheetSync.ts` + `google-sheets.ts`: lê CSV, detecta formato de data, deduplica por `numero_pedido`, upsert em lotes de 200 em `sales_orders`. Funciona e está ligado ao “Atualizar Tudo”. |
| Importação manual | `ImportHub.tsx` (aba Importar do `OperacoesHub`) → `processSpreadsheet` (vendas/compras) + `GoogleSheetsSync`. |
| Mapa de colunas | `ColumnMappingPanel.tsx` só dentro de `AdminPage` (mapeia colunas da planilha de vendas por letra). |
| Compras China | `ComprasChinaPage.tsx` (1381 linhas): lê a planilha por URL fixa, aba IMPORTAÇÕES (cronograma), abas de fornecedor (cotações/itens), abas auxiliares (DI, FRETES…), cruza com catálogo, vendas 90/365d, fiscal, estoque Magento. Ligado em `OperacoesHub`. |
| Carrinhos / PDV | `AbandonedCartsPage`, `PdvPropostasPage`, `PdvAprovacoesPage`, tabelas `abandoned_carts`, `magento_abandoned_carts`, `cart_recovery_log`, `pdv_orders`. |
| Inteligência | `pages/intelligence/*` (Briefing, Carrinhos, Demanda/Estoque, Desconto, Forecast, Funil) + testes unitários em `lib/intelligence`. |
| Camada OpenCode | `intelligent-motor.ts`, `commercial-intelligence.ts`, `data-crosslayer.ts`, `pdv-intelligence.ts`, `nexus-intelligence.ts`, `SalesDashboard.tsx`, `NexusIntelligencePage.tsx`: existem, mas **sem rota/menu/consumidor** (ver P‑ALTO‑1). |

## 3. Problemas comprovados

### CRÍTICOS

**C1 — Compras China conta vendas canceladas/devolvidas/internas como vendas.**
`ComprasChinaPage.tsx:loadSalesAgg` (≈l.371‑395) faz `select("sku,quantidade,valor_total,data_pedido,status")` e soma tudo; `status` é lido e nunca usado. A regra oficial é `is_faturavel` (`20261102_faturamento_fonte_unica.sql:38‑39`). Resultado: giro, “sugestão de recompra” e “último vendido” superestimados; contradiz a regra de faturamento único. Também usa `valor_total` (com frete) em vez de `valor_faturavel`.

**C2 — Importação de compras sobrescreve histórico (1 linha por SKU).**
`spreadsheetService.ts:493` `upsert(..., { onConflict: "sku" })` em `purchases`. Só vale se `purchases.sku` for único; ou a importação falha com erro de constraint, ou cada nova compra substitui a anterior e o histórico de preços/quantidades se perde. Não há chave natural (fornecedor+data+SKU+invoice) nem idempotência de reimportação. A Edge Function `process-spreadsheets` faz `insert` simples (reimportar duplica tudo) — as duas rotas se contradizem.

**C3 — `process-spreadsheets` depende do Lovable AI Gateway e do `LOVABLE_API_KEY`.**
`process-spreadsheets/index.ts` chama `https://ai.gateway.lovable.dev` com `google/gemini-2.5-flash`. O projeto migrou para IA própria com failover (`_shared/ai-providers.ts`, `ai-route.ts`). Em self‑hosted a chave pode não existir: a função cai. Além disso: lê **só a primeira aba**, faz `upsert` de `products` com nome genérico “Product X” e envia 5 linhas de amostra (dados de cliente) a um serviço externo sem sanitização.

**C4 — Camada de inteligência (Prompts 2‑8 do OpenCode) não está acessível ao usuário e nunca foi executada.**
`NexusIntelligencePage`, `SalesDashboard`, `commercial/pdv-intelligence`, `data-crosslayer` não aparecem em `App.tsx`, `OperacoesHub`, `VendasHub` nem `AppSidebar`. O build/CI esteve vermelho em todos os commits dessa leva (#134‑#141); corrigi sintaxe/lint/imports, mas **comportamento nunca foi testado**. O `RESUMO_FINAL_PUBLICACAO.md` afirma “completo” sem evidência (e o `build_output.txt` do próprio OpenCode mostra falha de build).

### ALTOS

**A1 — Zeros à esquerda de SKU são removidos em todos os cruzamentos.**
`ComprasChinaPage.tsx:148` `normSku = ... .replace(/^0+/, "")`. Usado para casar catálogo, vendas, fiscal e estoque (`catalogBySku`, `loadSalesAgg`, `loadFiscalMap`, `loadInventoryMap`). O Prompt 4 exige validar a regra antes; hoje SKUs `0123` e `123` colidem, e `sales_orders.sku` é gravado sem normalizar (apenas a leitura normaliza).

**A2 — Posições fixas de coluna na aba IMPORTAÇÕES.**
`parseImportacoes` (≈l.211‑238) lê `r[0]…r[26]` por índice (30%/70%, frete, HF/Horus, peso, CBM, invoice, trade, embarque…). Qualquer coluna inserida/removida na planilha desloca todos os campos sem aviso. Idem `parseSupplierSheet` (`meta[1]`, `meta[4]`…`meta[19]`, itens por `row[1]`,`row[3]`,`row[4]`,`row[5]`). O `factoryCost`/`otherCosts` (`r[25]`, `r[26]`) são adivinhados.

**A3 — Truncamento silencioso por limites de paginação.**
`loadSalesAgg` `while (from < 20000)`, `loadCatalog` `< 5000`, `loadFiscalMap` `< 5000`, `loadInventoryMap` `< 10000`, `loadPurchases` `.limit(2000)`. `sales_orders` tem uma linha por item; 365 dias facilmente passam de 20 mil. Passando do limite, o dado é cortado sem aviso e o `catch {}` esconde erros (`error → break`). Também carrega tudo no navegador (contrário ao Prompt 4).

**A4 — Abas “ignoradas” e dados perdidos.**
`IGNORED_TABS = {"Planner - Datas Comemorativas","Clif"}` e `AUX_TABS` fixos por nome; `parseAuxSheet` limita a **500 linhas** (`slice(0,500)`). Abas novas viram “fornecedor” e abas auxiliares novas são tratadas como cotação. Planilha lida por **URL fixa no código** (`SHEET_URL`) sem configuração por ambiente e sem versão do arquivo.

**A5 — Moedas e câmbio.**
`purchases` guarda USD e BRL, mas o importador usa `exchange_rate_brl` **padrão 5** (`spreadsheetService.ts` compra, `|| 5`) quando a coluna não existe; `parseNumber` não distingue USD/BRL/RMB por célula (remove `USD|US$|R$` e segue). Custo final em BRL pode sair de câmbio inventado — contraria “não calcular custo final quando faltarem informações”.

**A6 — RLS: escrita ampla em tabelas de vendas.**
Migração antiga ainda define `sales_orders` com `FOR ALL … auth.role()='anon'` (“Allow anon all on sales_orders”). A fase de segurança `20261101c_security_c_rls.sql` reclassifica `sales_orders/purchases/sales/products/...` como `('auth','upload')`, o que sugere correção; **precisa ser confirmado no banco real** (política efetiva) com `select * from pg_policies`. Se a política anon persistir, qualquer visitante com a anon key grava vendas.

**A7 — Dois conceitos de “carrinho” sem vínculo com pedido.**
`abandoned_carts` e `magento_abandoned_carts` coexistem; `cart_recovery_log` guarda `cart_id`/`magento_quote_id` mas não encontrei chave para o **pedido** que confirma a recuperação (nem em `pdv_orders`: tem `quote_id`, sem `order_id`/`numero_pedido` Magento verificável aqui). Sem esse elo, “recuperado” não pode ser confirmado (exigência do Prompt 7).

### MÉDIOS

- **M1** — `ImportHub` usa `numero_pedido: r.nota || "-"` e `sku: r.sku || "-"`: vários pedidos sem nota colidem em `"-"` e o upsert sobrescreve (`salesSheetSync` tem `fallbackId`, o ImportHub não). Duas rotas de vendas com regras de ID diferentes.
- **M2** — `processSpreadsheet` lê só a **primeira aba**, colunas por nomes literais (`r["DATA"]`, `r["PEDIDO"]`…), datas `dd/mm/aaaa` fixas (sem detectar `mm/dd`), `numPedido || fallback` com 10 caracteres do cliente (colide).
- **M3** — `ColumnMappingPanel` mapeia por **letra de coluna** e fica só no Admin; não é usado pelo importador de arquivos.
- **M4** — Sem pré‑visualização, sem hash do arquivo, sem histórico de importação, sem reversão: não há tabelas `import_*` (só `import_cost_snapshots` para custos).
- **M5** — `parseDateText` aceita ano de 2 dígitos como `20xx` e formatos ambíguos `dd/mm` sem detectar locale; `dateToTs` falha silenciosamente (retorna 0) e o cronograma ordena errado.
- **M6** — Cache de Compras China por 30 min com chave `compras_china_v4` no navegador: mudanças de regra exigem trocar a chave manualmente.
- **M7** — `fiscal_items` e demais tabelas de catálogo são lidas por SKU inteiro no cliente; `google_feed_products.product_id` é tratado como SKU sem validar que seja o mesmo identificador do ERP.
- **M8** — Documentos soltos na raiz (`fix_all_rls.sql`, `fix_rls_disable.sql`, `fix_rls_puro.sql`, `insert_*`, `clone_metas_setembro.sql`) incluem **desabilitar RLS** e inserções de metas; risco se alguém os executar em produção. Não os executei nem alterei.

### BAIXOS

- **B1** — `AUDITORIA_COMPLETA.md` (setembro) desatualizada; **B2** — `build_output.txt` (UTF‑16) e `RESUMO_FINAL_PUBLICACAO.md` na raiz induzem a erro; **B3** — ~1.390 avisos de ESLint (`no-explicit-any` etc.), sem impacto no CI; **B4** — `bun.lock`/`bun.lockb` e `package-lock.json` coexistem; **B5** — `intelligent-motor.ts`/`spreadsheetService.ts` repetem utilitários de data/número já existentes em `google-sheets.ts` e `process-spreadsheets` (3 parsers diferentes).

## 4. Riscos

1. Decisões de compra baseadas em giro inflado (C1) e SKUs colapsados (A1).
2. Perda de histórico de compras (C2) e custos com câmbio presumido (A5).
3. Indisponibilidade da importação por IA (C3).
4. Falsa sensação de “pronto” por documentos do OpenCode; funcionalidades invisíveis ao usuário (C4).
5. RLS permissivo herdado de migrações antigas (A6) e scripts SQL perigosos na raiz (M8).
6. Metas e comissões: **nenhum arquivo protegido foi alterado pelo OpenCode** (`MetasPage.tsx`, `salesRules.ts`, `payout.ts` sem commits dele; última alteração é a minha, `f1e969a`). Risco indireto apenas: qualquer mudança em `sales_orders` (colunas geradas, índices) afeta o faturamento; deve ser tratada como alteração protegida.

## 5. Funcionalidades incompletas

Importador inteligente (sem UI, sem confiança, sem pré‑visualização, sem histórico, sem reversão, só 1 aba) · cruzamento confirmado/sugerido/não confirmado (não há tabela de correspondências nem aprovação humana) · dashboard geral (componente órfão) · margem/ABC/RFM/previsão (código sem uso e sem testes) · PDV×carrinho×pedido (sem elo de pedido) · Nexus Intelligence (sem rota, e as consultas precisam de funções SQL autorizadas, não SQL livre — não verificado se o código respeita isso) · custo real por componente (campos `factoryCost`/`otherCosts` por posição, sem validação).

## 6. Melhorias recomendadas (sem implementar)

1. Corrigir C1 antes de tudo, usando `is_faturavel` e `valor_faturavel` via RPC server‑side (`get_product_sales_agg`/nova função agregada), não carregar `sales_orders` no navegador.
2. Tabela de lotes de importação (`import_batches`: hash do arquivo, abas, mapeamento, status, usuário) + tabela bruta (`import_raw_rows`) + chave natural para `purchases` (fornecedor+invoice/quote+SKU+data) com `ON CONFLICT` idempotente.
3. Leitor de planilha por **cabeçalhos** (sinônimos + pontuação de confiança), com detecção de linha de cabeçalho; mapeamentos salvos por aba; IA só **sugere**, humano aprova; usar `_shared/ai-route.ts` (failover) em vez do gateway Lovable.
4. Tabela `product_sku_links` (sku_origem, sku_canônico, método, confiança, status confirmada/sugerida/não confirmada, aprovado_por) e política de SKU: comparar exato primeiro, normalizar zeros só mediante regra validada.
5. Elo de recuperação: guardar `numero_pedido`/`magento_order_id` em `cart_recovery_log` e `pdv_orders` e só marcar “recuperado” com pedido correspondente em `vw_vendas_validas`.
6. Ligar as telas já escritas (Nexus Intelligence, Dashboard) **depois** de cada uma ter RPCs autorizadas e testes.
7. Testes: unitários do parser (várias estruturas de planilha), de deduplicação, de agregação de vendas versus RPC oficial; teste de regressão que fixe os totais de metas/comissões.
8. Confirmar RLS efetivo e remover/arquivar os `.sql` perigosos da raiz (com autorização).

## 7. Arquivos envolvidos

`src/pages/ComprasChinaPage.tsx`, `src/services/spreadsheetService.ts`, `src/services/salesSheetSync.ts`, `src/lib/google-sheets.ts`, `src/pages/ImportHub.tsx`, `src/components/ColumnMappingPanel.tsx`, `src/components/GoogleSheetsSync.tsx`, `supabase/functions/process-spreadsheets/index.ts`, `src/lib/intelligent-motor.ts`, `src/lib/{commercial,pdv,nexus}-intelligence.ts`, `src/lib/data-crosslayer.ts`, `src/lib/use-data-crosslayer.ts`, `src/components/SalesDashboard.tsx`, `src/pages/NexusIntelligencePage.tsx`, `src/lib/faturamentoApi.ts`, `src/hooks/useCachedData.ts`, `src/pages/AbandonedCartsPage.tsx`, `src/pages/Pdv*.tsx`.
**Protegidos (não tocar):** `src/pages/MetasPage.tsx`, `src/lib/salesRules.ts`, `src/lib/payout.ts`.

## 8. Tabelas envolvidas

`sales_orders` (+ views `vw_vendas_validas`, `vw_devolucoes`), `sales`, `purchases`, `products`, `google_feed_products`, `fiscal_items`, `magento_inventory`, `magento_orders`, `magento_order_items`, `abandoned_carts`, `magento_abandoned_carts`, `cart_recovery_log`, `pdv_orders`, `freight_records`, `import_cost_snapshots`, `system_settings`. **Protegidas:** `seller_goals`, `commission_rates` (e as funções de faturamento/pagamento).

## 9. Dependências entre módulos

`Compras China` → (`google_feed_products`, `sales_orders`, `fiscal_items`, `magento_inventory`, `purchases`) · `data-crosslayer`/`commercial`/`nexus` → importam helpers de `ComprasChinaPage` (acoplamento de lib a página; risco de ciclo) · `ImportHub` → `spreadsheetService`, `google-sheets`, `GoogleSheetsSync` · “Atualizar Tudo” → `salesSheetSync` · Faturamento → RPCs `fn_*` → `sales_orders` (base de metas/comissões).

## 10. Plano por fases (ordem e critérios de aceitação)

| Fase | Entrega | Critério de aceitação |
|---|---|---|
| 0 | Confirmar no banco: RLS efetivo, unicidade de `purchases.sku`, contagem de linhas de `sales_orders` | Relatório com `pg_policies` e contagens; nenhuma escrita |
| 1 | Correção C1/A1/A3 em Compras China (vendas pelo faturável, agregação server‑side, regra de SKU documentada) | Giro por SKU = resultado de `get_product_sales_agg`; teste automático; metas/comissões idênticas antes/depois |
| 2 | Infra de importação (lotes, bruto, hash, idempotência, histórico, reversão) + chave natural de `purchases` | Reimportar o mesmo arquivo não muda contagens; reversão de um lote restaura o estado |
| 3 | Leitor por cabeçalho + confiança + aprovação humana + IA via `ai-route` | Suíte com ≥ 6 estruturas (XLSX multi‑aba, CSV BR/EN, datas e moedas variadas); sem valor inventado |
| 4 | Compras China sem posições fixas, custo real só com dados completos | Planilha com colunas reordenadas produz o mesmo resultado |
| 5 | Correspondência de produtos (confirmada/sugerida/não confirmada) | Nenhuma associação automática abaixo do limiar |
| 6 | Dashboard e Nexus Intelligence ligados a rotas, RPCs autorizadas e RLS | Totais do dashboard = fontes oficiais; IA só chama funções autorizadas |
| 7 | PDV × carrinhos × pedido com elo confirmado | Recuperação só com pedido existente; sem dupla contagem |
| 8 | Auditoria final: tsc, lint, vitest, build, regressão de metas/comissões | Todos os critérios acima comprovados |

Regra de condução: uma fase por vez, com resultados e autorização antes da seguinte; qualquer alteração em `sales_orders`, `seller_goals`, `commission_rates` ou nas funções de faturamento exige aprovação explícita.
