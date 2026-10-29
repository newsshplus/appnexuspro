# Fase 2 — Regra única de faturamento, estoque e rastreabilidade de migrations

## 1. Faturamento (fonte única no banco)
Aplicar `supabase/APLICAR_FASE2.sql` (SQL Editor). Cria em `sales_orders` colunas **geradas** (não gravadas pelo cliente):
`status_class`, `is_faturavel`, `valor_faturavel`, `categoria_norm`, `canal_norm`; views `vw_vendas_validas`, `vw_devolucoes`, `vw_faturamento_diario`;
funções `fn_faturamento_resumo`, `fn_faturamento_vendedor_canal`, `fn_faturamento_semanal`, `fn_relatorio_pagamento`.

Regra: só **Faturada** (status vazio = Faturada); **Interna** nunca; valor = **valor_sem_frete** (sem fallback ao total);
devolução = Devolvida / Dev. Integ. / Dev. Parc., 1× por pedido; líquido (Pagamento) = faturado − devolvido; cancelada não entra no faturado nem abate.

Front: `src/lib/salesRules.ts` só lê essas colunas (espelho JS idêntico para linhas sem elas); `faturamentoApi.ts` expõe as funções SQL.
War Room, Metas, Relatórios, Relatório de Pagamento (que passou de `valor_sem_frete || valor_total` para a regra oficial) e filtros de IA/saúde (`.eq("is_faturavel", true)`) usam a mesma regra.
Efeito esperado: valores do Relatório de Pagamento podem cair onde antes caíam em `valor_total` (pedido sem valor sem frete) — correto pela regra da diretoria.

## 2. Estoque (magento-products)
Leitura em duas etapas sem teto de 100: `lowStock` paginado (1000/página) + `/stockItems/{sku}` em lotes (200, concorrência 16, orçamento 90 s, mais antigos primeiro).
Leitura que falha **não** grava 0: o último valor é preservado. Log esperado: `Stock resolved: produto=…, massa=…, sku=…, nao_lidos=…`.
Deploy: `scripts/deploy-functions.ps1 -Only magento-products`.

## 3. Migrations
`20261102b_has_role_alinhamento.sql` cria `has_role(text)` (produção) e `has_role(uuid,text)` (+ variante `app_role` se o enum existir).
Snapshot real: rode `scripts/db-snapshot.sql` no SQL Editor (inventário JSON) e/ou `scripts/snapshot-db.sh` no servidor (pg_dump --schema-only) e salve em `supabase/snapshots/`.
Sem acesso ao banco de produção a partir desta sessão, o snapshot em si precisa ser gerado por você com esses scripts.
