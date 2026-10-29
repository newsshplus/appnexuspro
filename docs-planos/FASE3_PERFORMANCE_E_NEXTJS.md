# Fase 3 — Performance de relatórios, plano de migração para Next.js e integrações

## 1. Relatórios no PostgreSQL
`supabase/APLICAR_FASE3.sql` cria (todas SECURITY INVOKER, usam as colunas oficiais de faturamento):
`fn_faturamento_dia_vendedor`, `fn_demanda_sku`, `fn_clientes_recompra`, `fn_vendas_paginado` (filtro + total + paginação, máx. 500/pág.), `fn_painel_vendas` (jsonb: status, vendedor, canal, empresa, dia, top SKUs).
Já migrados (de até 20 mil linhas para dezenas): Previsão de fechamento, Demanda×Estoque, Briefing de recompra.
Próximos (mesma API em `src/lib/faturamentoApi.ts`): War Room e Relatórios → `fetchPainelVendas` + `fetchVendasPaginado`; Advanced BI.
Regra: relatório novo = função SQL; proibido `select *` com `.range()` em loop no navegador.
Evolução: se `fn_painel_vendas` passar de ~300 ms, trocar por MATERIALIZED VIEW diária atualizada por pg_cron após cada importação.

## 2. Migração SPA (Vite) → Next.js (App Router)
Princípio: não reescrever; migrar por fatias, com os dois apps coexistindo atrás do mesmo domínio.
Fase A (1–2 sem.) — preparação sem risco: extrair `src/lib`, `src/hooks`, `src/components/ui` para pacotes sem dependência de `react-router`; trocar `import.meta.env` por um módulo `config`; cliente Supabase com adaptador de storage por cookie (`@supabase/ssr`); testes de regra (vitest) rodando em CI.
Fase B (1 sem.) — casca Next.js: `app/` com layout, login e shell (menus por papel) em Client Components; `middleware.ts` valida a sessão pelo cookie; rota catch-all `app/[[...slug]]/page.tsx` carrega o SPA legado em `dynamic(..., { ssr:false })` — nada quebra.
Fase C (por página, ordem de valor) — SSR/RSC onde há ganho real: 1) Dashboard/War Room (Server Component chama `fn_painel_vendas` com a sessão do usuário; HTML já com números); 2) Metas e Relatório de Pagamento; 3) Vendas/Pedidos paginados (searchParams → `fn_vendas_paginado`); 4) páginas públicas/SEO (se houver catálogo/landing). Páginas interativas pesadas (PDV, WhatsApp, Realtime) ficam Client Components.
Fase D — desligar o catch-all quando todas as rotas migrarem; hospedagem: Docker/Node na VPS (mesmo Swarm) ou Vercel; Edge Functions do Supabase permanecem como estão (Next chama via `supabase.functions.invoke` ou rotas `app/api` apenas para BFF).
Dados e segurança: SSR usa a sessão do usuário (RLS preservada) — nunca service role em Server Components. Cache: `revalidate` curto (30–60 s) para painéis; `no-store` para dados do usuário.
Riscos: dependências que usam `window` (Recharts → client), react-router (substituir por `next/navigation` por fatias), variáveis `VITE_*` → `NEXT_PUBLIC_*`, auth por localStorage → cookie. Critério de pronto por fatia: paridade visual + mesmos números da regra única + LCP < 2,5 s.
Esforço estimado: A+B ≈ 3 semanas; C ≈ 1 semana por página crítica; D ≈ 1 semana.

## 3. Integrações
- `magento-sync-orders`: lote com orçamento de 100 s, devolve `hasMore/nextPage`; o painel (War Room) agora repete as chamadas até terminar e mostra o erro real do servidor. Termos de busca e carrinhos em lote, só na 1ª chamada. Erros do Magento (401 etc.) deixam de ser engolidos.
- `check-product-links`: só URLs http(s) públicas (anti-SSRF), 30 por lote, corpo descartado; painel mostra o erro real.
- WhatsApp: nova função `whatsapp-configure-webhook` (admin) — `POST /webhook/set/{instância}` (v2, com reserva v1), eventos MESSAGES_UPSERT/UPDATE, CONNECTION_UPDATE, QRCODE_UPDATED, confere com `/webhook/find` e atualiza o status. Botão “Reconfigurar webhook” em Admin > Caixas de WhatsApp. Variável opcional `PUBLIC_FUNCTIONS_URL` define a URL que a Evolution alcança. O receptor aceita eventos em maiúsculas/minúsculas, QR em base64 (v2) e marca `disconnected` em `close`.
Deploy: `scripts/deploy-functions.ps1 -Only magento-sync-orders,check-product-links,whatsapp-webhook,whatsapp-configure-webhook`.

## 4. Auditoria de pedidos (fase 4)
`supabase/APLICAR_FASE4.sql`: `app_can_audit`, `fn_auditoria_cancelamentos`, `fn_alertas_pedidos_site` e política que só deixa auditor validar pedido.
Quem audita: admin ou usuário com a permissão "🔎 Auditoria de pedidos" (Admin > Usuários > permissões). Não-auditores não veem os alertas, o detalhe por vendedor nem o botão Validar (veem "Aguardando admin").
War Room: clicar no vendedor em "Cancelamentos & Devoluções" abre NFs canceladas/devolvidas com itens e os pedidos do mesmo cliente feitos depois (até 60 dias), com alertas: recriado, vendedor diferente, site com vendedor.
Relatórios: pedido de site/Magento com vendedor diferente de HF aparece com "Verificar" e entra em "Pendentes de Validação" (só para auditor).
