# Relatório de Análise do Sistema — NEXUS PRO (appnexuspro)

Gerado em 29/10/2026, a partir do código do repositório `newsshplus/appnexuspro` (branch `main`, commit `a7a0c4c` e posteriores) e do que foi observado em produção durante as sessões de trabalho (logs do servidor, telas e erros reportados).

**Como ler:** cada afirmação marcada **[verificado]** vem de leitura direta do código, de contagem no repositório ou de saída de comando/log do servidor. Marcada **[inferido]** é dedução razoável que precisa ser confirmada. Marcada **[não testado]** é código entregue que ainda não foi validado em produção. Não foram lidos linha a linha os 237 arquivos do frontend; módulos menos tocados (Fiscal, Transportadoras, Estúdio Criativo, Câmbio) foram mapeados por estrutura e nomes, não por revisão completa.

---

## 1. Visão geral e objetivo

**O que é.** O NEXUS PRO é um painel interno de gestão comercial de uma distribuidora brasileira de ferramentas e peças (o nome padrão da empresa concedente de crédito no código é "HF Multiferramentas") **[verificado: `credit_grantor_name` padrão em `analyze-credit-score`]**. Vende por loja própria em Magento 2, por marketplaces (Mercado Livre, Amazon, Magazine Luiza aparecem como canais nas metas) e por televendas **[verificado: canais vistos no ranking da War Room]**.

**Para quem.**

| Perfil | Papel no banco | Uso principal |
|---|---|---|
| Diretoria / gestão | `admin` | War Room (faturamento, ranking, metas), aprovações de desconto, administração, IA |
| Vendedores / consultores | `user` | PDV assistido, carrinhos abandonados, WhatsApp, briefing, suas metas |
| Financeiro | `financeiro` | Score de crédito, relatório de pagamento/comissão |
| E-commerce / operações | `admin`/`user` | Auditoria do catálogo Magento, estoque, preços, SEO, transportadoras, importação |
| Marketing/conteúdo | `user` | Estúdio criativo, títulos virais, blog, SEO com IA |

Papéis: enum `app_role` com `admin` e `user` na migration original; a tela de usuários oferece também `financeiro` **[verificado: `AdminPage.tsx`]** — o enum no banco real pode divergir (ver seção 5).

**Objetivos de negócio atendidos hoje:** (1) enxergar faturamento e metas em tempo quase real; (2) vender de forma assistida (proposta + link de checkout do Magento + WhatsApp); (3) recuperar carrinhos abandonados; (4) decidir crédito para venda a prazo para CNPJ com apoio de IA; (5) vigiar a saúde do catálogo/preços/estoque do e-commerce; (6) automatizar conteúdo e análises com IA.

---

## 2. Arquitetura e tecnologias

### 2.1 Stack

**Frontend (SPA)** — 237 arquivos / ~53,8 mil linhas em `src` (191 `.tsx`, 45 `.ts`) **[verificado]**.
- React 18.3 + TypeScript 5.8 + Vite 5.4 (plugin SWC). Roteamento React Router 6.30 com páginas carregadas sob demanda (`lazyWithRetry`).
- UI: Tailwind 3.4 + shadcn/ui sobre Radix (50 componentes em `components/ui`), lucide-react, framer-motion, sonner (toasts), Recharts (gráficos), react-markdown, jsPDF/pdfjs-dist, `xlsx` (instalado por tarball do CDN SheetJS).
- Estado: Context API (`SyncContext`, `DataContext`, `I18nContext`), TanStack Query 5 (uso parcial), cache persistente próprio (`persistent-cache.ts`, IndexedDB/localStorage) e `sessionStorage`/`localStorage` espalhados (89 ocorrências).
- Formulários: react-hook-form + zod (uso parcial).
- Testes: Vitest + jsdom, Playwright configurado (não há pasta de e2e).
- Build/publicação do frontend: a partir do `main` do GitHub, publicado pela plataforma Next (ex-Lovable). Removido nesta sessão: `lovable-tagger`, plugins `@lovable.dev/*`.

**Backend** — Supabase **self-hosted** em VPS Ubuntu 24.04 (`vps.nextsolutions.pt`, Docker Swarm) **[verificado: `docker service ls`]**.
- Há **duas pilhas Supabase** no mesmo servidor: `supabase_supabase_*` e `supabase_spnexuspro_supabase_spnexuspro_*`. O domínio `sbnexuspro.nextsolutions.pt` é atendido pela segunda (Kong da pilha `spnexuspro`). Funções lidas de `/root/supabase_spnexuspro/docker/volumes/functions` **[verificado]**.
- Serviços da pilha: Postgres 15.8 (supabase/postgres), GoTrue v2.182 (auth), PostgREST v13, Realtime v2.63, Storage v1.29, imgproxy, Kong 2.8, postgres-meta, Studio 2025.11, Supavisor, Vector/Logflare, edge-runtime v1.69.23 (Deno).
- **48 Edge Functions** (~12,3 mil linhas, Deno/TypeScript) + `_shared` (`ai-route.ts`, `cron-auth.ts`, `whatsapp.ts`, `auth.ts`, `phone.ts`) **[verificado]**.
- Banco: 85 tabelas/views tipadas em `types.ts`; 134 arquivos de migration (formatos de nome misturados) **[verificado]**.
- Agendamentos: `pg_cron` — `daily-ai-model-sync` (00:00), `system-auto-sync-optimized` (a cada 4 h), `sync-google-feed-daily` (03:00) **[verificado em migrations]**; além do auto-sync de 12 h disparado pelo navegador (`AutoSystemSync`).

**Serviços de terceiros e vizinhos de infraestrutura**
- **Magento 2 REST** (token de integração Bearer ou token de admin por usuário/senha; OAuth1 foi removido por inoperante). Observado: WAF da loja bloqueia chamadas sem `User-Agent` de navegador.
- **Evolution API** (WhatsApp) por caixa (`whatsapp_inboxes`), com webhook para `whatsapp-webhook`.
- **IA**: roteamento por tabela no Admin (`ai-route.ts`) entre Groq, xAI/Grok, OpenRouter, 9Router (instância local), OpenAI/Gemini via chaves e um gateway legado (`ai.gateway.lovable.dev`, variável `LOVABLE_API_KEY`) mantido por contrato técnico **[verificado]**.
- Google Sheets/Google Merchant Feed (importação de vendas e catálogo), scraping de Reclame Aqui e Mercado Livre, monitor de câmbio, base TIPI/NCM.
- Outros serviços no mesmo VPS (n8n, Chatwoot, evolution-go, wacalls, conector WhatsApp, MinIO, Traefik, Portainer, Vaultwarden, CRM Be Brave) **[verificado: lista de serviços]** — hoje **não integrados** ao NEXUS, mas são oportunidade (seção 6).

### 2.2 Comunicação entre componentes

```
Navegador (SPA React)
  ├─ supabase-js ─► Kong ─► PostgREST ─► Postgres (RLS)        (leitura/escrita direta de tabelas)
  ├─ supabase-js ─► Kong ─► GoTrue                              (login, sessão JWT)
  ├─ supabase-js ─► Kong ─► Realtime (WebSocket)                (vendas, WhatsApp, metas, aprovações)
  └─ functions.invoke ─► Kong ─► edge-runtime (Deno)            (regras que exigem segredo/servidor)
                                   ├─ Magento 2 REST            (produtos, estoque, pedidos, carrinhos, clientes, checkout)
                                   ├─ Evolution API             (envio WhatsApp)
                                   ├─ Provedores de IA          (texto/visão)
                                   └─ Postgres (service role)   (grava resultados)
Evolution API ─► whatsapp-webhook (Edge) ─► whatsapp_conversations / whatsapp_messages ─► Realtime ─► SPA
pg_cron ─► system-auto-sync / sync-google-feed / daily-ai-model-sync (Edge via HTTP)
```

Padrão dominante: **o navegador consulta o Postgres diretamente** e agrega no cliente; as Edge Functions entram para integrações externas e para qualquer operação com credencial. Quase todas usam a **service role** (42 de 48 referenciam `SERVICE_ROLE_KEY`).

### 2.3 Deploy, CI e ambientes

- **CI** (`.github/workflows/ci.yml`): `npm ci`, `tsc --noEmit`, lint, testes, build **[verificado]**.
- **Deploy de funções** (`deploy-edge-functions.yml` + `scripts/deploy-edge-functions.sh`): `rsync` por SSH para o volume do edge-runtime e reinício do serviço; só roda se os secrets `DEPLOY_SSH_KEY/KNOWN_HOSTS/HOST` existirem — **[inferido: não configurados]**, pois o deploy foi feito manualmente nesta sessão por `scp` (scripts PowerShell novos: `deploy-functions.ps1`, `testar-funcoes.ps1`).
- **Migrations**: não há aplicação automática; foram coladas à mão no SQL Editor (arquivo consolidado `supabase/APLICAR_NO_SQL_EDITOR.sql`).
- `supabase/config.toml` define `verify_jwt` por função (17 com `false`); no self-hosted a verificação real depende do roteador do edge-runtime, então esse arquivo é só documentação **[inferido]**.

---

## 3. Mapeamento de funcionalidades

### 3.1 Rotas (`App.tsx`)

Rotas reais: `/login`, `/` e `/war-room` (War Room), `/vendas` (hub), `/fiscal`, `/operacoes` (hub), `/ia` (hub), `/catalog-ai`, `/admin`, `/whatsapp`, `/whatsapp-inbox`, `/ai-insights`, `/audit-tools`, `/link/:linkId` (links customizados), mais `/dev/module-card-preview` e `/dev/ecommerce-nav-preview` (**páginas de desenvolvimento publicadas em produção**). Cerca de 30 rotas legadas são apenas redirecionamentos para abas dos hubs (`/relatorios`, `/metas`, `/score`, `/magento-bi`...). Navegação lateral em `AppSidebar` com permissões por caminho (`user_menu_permissions`, padrão permissivo) e grupos: Principal, Vendas & PDV, E-commerce, Fiscal, Operações, Ferramentas IA, Integrações.

### 3.2 Módulos

**War Room (`WarRoomPage`, 1,8 mil linhas)** — painel executivo.
- Cards: Total Faturado, Vendas do Dia (com seletor de data), Cancelamentos, Devoluções; ticket médio; filtro por vendedor, mensal ou período personalizado.
- Abas: Visão Geral, Ranking & Vendedores, Canais & Setores, Análise de IA (análise "CEO" da equipe, ritmo, coach por nicho).
- Ranking de Vendas por vendedor **e canal** com meta, % e status (Meta Batida / No Ritmo / Abaixo), agora com linhas "(sem meta)" para o faturado não coberto por meta.

**Hub Vendas (`/vendas`)**
- *Relatórios* (`RelatoriosPage`): dashboard (`SalesDashboard`), cards "Desempenho e Metas por Vendedor" (`SellerPerformanceCards`), geografia, detalhe de venda (`SaleDetailDialog`), importação Magento/Planilha, filtros persistidos em `localStorage`.
- *Metas* (`MetasPage`, 1,2 mil linhas): metas por vendedor/canal/mês, semanais, bônus, faixas de comissão (start/média/top/bônus), clonagem de metas, plano com IA, metas coletivas.
- *Pagamento* (`RelatorioPagamentoPage`): apuração por vendedor com devoluções, comissão e bônus semanais (`SellerGoalWeeklyCards`).
- *Carrinhos* (`AbandonedCartsPage`, 1,2 mil linhas): sincronização Magento, lista, filtros, régua configurável de mensagens, envio WhatsApp, conversão em pedido PDV, relatório de recuperação, auditoria.
- *Inteligência* (novo, 7 abas): Briefing de hoje, Previsão da meta, Demanda × estoque, Carrinhos prioritários (nota 0–100), Funil e respostas (tempo de resposta WhatsApp), Descontos.
- *Propostas PDV*: funil de propostas (geradas → enviadas no WhatsApp → pagas) por vendedor.
- *Aprovações* (admin): fila de pedidos de liberação de desconto, teto do vendedor, histórico e contexto de conversão.

**Hub Operações (`/operacoes`)**
- *Importar* (`ImportHub`, `ColumnMappingPanel`, Google Sheets sync), *Transportadoras* (módulo de 1,5 mil linhas: fretes, volume, planilha de frete).
- *E-commerce* (`EcommerceUnified`): Visão Geral, Auditoria/Ruptura (`EcommerceHealth`: preço ≤ 0,01, sem estoque, sem promoção, links quebrados, estoque inteligente com previsão de IA), Checkout Health, Clientes RFM, Estoque Preditivo, Monitor de Preços, cupons por vendedor, saúde da API Magento.
- *Catálogo & PDV* (`CatalogoPage`): Catálogo, **PDV/Venda Assistida**, Abandonados, Histórico do cliente/Upsell, Auditoria SEO.

**PDV assistido (`PDVTab`, ~1 mil linhas + `magento-pdv`, 732 linhas)**
- Busca de produto por nome/SKU no Magento (SKU exato adiciona ao carrinho), imagens por SKU, carrinho com quantidade, desconto por item/lote, frete por item e global, método de envio, forma de pagamento (à vista = −10% sobre preço Magento ou especial; a prazo = preço cheio), cupom do consultor, observações.
- Busca de cliente no Magento por e-mail (cadastro, endereço, telefone, histórico, total gasto; fallback por pedidos para cliente convidado).
- Regras: margem mínima (custo via atributo `cost` do Magento), **teto de desconto do vendedor** configurável (`pdv_max_discount_percent`), cliente cadastrado com 2% automático, **fluxo de aprovação** (solicitação do vendedor → alerta em tempo real ao admin → liberar/recusar/limitar → liberação válida por 60 min), alternativa por PIN, validação no servidor (`assertDiscountsAllowed`), vendedor identificado pelo JWT.
- Saída: carrinho guest no Magento + link de checkout (com e-mail/endereço pré-preenchidos, cupom e comentário do consultor), registro em `pdv_orders`, texto da proposta, envio pela caixa de WhatsApp do sistema ou `wa.me`.
- Limitação conhecida: descontos do PDV **não** são aplicados no carrinho Magento (só cupom); o preço no link pode diferir da proposta.

**WhatsApp (`WhatsappInbox`, `WhatsAppInboxesManager`, funções `whatsapp-*`)**
- Várias caixas (Evolution API), permissões por usuário (`whatsapp_inbox_permissions` com `can_read/can_send`), lista de conversas com não lidas, mensagens em tempo real, envio de texto/mídia/áudio, ticks de status (enviado/entregue/lido), mensagens enviadas pelo celular espelhadas, envio iniciado por telefone (PDV, carrinhos, briefing), **sugestão de resposta por IA** com contexto comercial do cliente.

**IA e conteúdo (`/ia`)**: Estúdio Criativo, Títulos Virais, Blog & eBook, Hub Conteúdo (texto/imagem/vídeo), Reclame Aqui (scraping e análise), Auditoria SEO do Magento, **Score de Crédito**.
- *Score de Crédito* (`ScorePage`, 2,2 mil linhas + `analyze-credit-score`, 1,1 mil): consulta de CNPJ/CPF, anexos (imagens/PDF com OCR e visão), dossiê profundo (`perform-deep-scan`), Reclame Aqui, política comercial de pagamento, carteira de análises. Parecer da IA no formato: abertura, Pontos Chave, Riscos e Oportunidades, Cenários, Recomendações, Conclusão com decisão (APROVADO / COM RESSALVAS / EM ATENÇÃO / REPROVADO).

**Fiscal (`/fiscal`)**: auditor de NCM, simulador de IPI, classificador por IA, repositório fiscal, monitor de alterações da TIPI.

**Administração (`/admin`, 1,75 mil linhas, 16 abas)**: Usuários (criar/atualizar, papéis, vínculo vendedor), Configurações (`system_settings`), IA e 9Router (grade de rotas por tarefa, chaves, modelos), E-commerce, Integração, Câmbio (alertas), WhatsApp (caixas e permissões), Transportadoras, Repositório, Colunas, Links, Notificações, Alertas, Módulos (feature flags), Logs de atividade, Diagnóstico (`HealthCheck`).

**Transversais**: notificações (`notifications`, `notification_reads`), log de atividades, feature flags, central de ajuda, tema, alerta de câmbio por WhatsApp, `AutoSystemSync` (sincronização de segundo plano) e `SyncContext`.

### 3.3 Regras de negócio centrais (e onde vivem)

| Regra | Definição atual | Onde |
|---|---|---|
| Faturamento válido | `status = "Faturada"`, exclui categoria `Interna`, valor = **valor sem frete** (sem cair para o total) | `lib/salesRules.ts` (usada em War Room, Relatórios, Metas, cards, previsão). **Exceção:** `RelatorioPagamentoPage` ainda usa `valor_sem_frete || valor_total` |
| Meta | por vendedor + canal + mês; duplicidades mantêm a maior; semana de segunda a sábado | `MetasPage`, `WarRoomPage`, `SellerPerformanceCards` (lógica repetida em 3 lugares) |
| Canal de uma venda | casa com `categoria` **ou** `canal` (campo duplicado semanticamente) | idem |
| Preço PDV | à vista = preço Magento (ou especial) × 0,9; a prazo = cheio | `PDVTab` |
| Desconto | teto admin, 2% cliente cadastrado, margem mínima, aprovação/PIN | `PDVTab`, `magento-pdv`, `pdv_discount_requests` |
| Política de crédito | faturamento só CNPJ; faixas de valor × prazo (30/60, 30/60/90, 30/60/90/120) com entrada obrigatória; concedente nunca é analisado | prompt padrão + regras obrigatórias em `analyze-credit-score` (texto editável no Admin) |
| Telefone WhatsApp | adiciona DDI 55 a números sem DDI; JIDs recebidos ficam como vieram | `_shared/phone.ts` |

---

## 4. Fluxos de dados e processos

### 4.1 Entrada de dados

1. **Vendas (`sales_orders`)** — linhas por **item** com campos do pedido repetidos. Entradas: importação de planilha/Google Sheets (mapeamento de colunas configurável, `process-spreadsheets`, `google-sheets.ts`, `spreadsheetService.ts`) e sincronização Magento (`magento-sync`, `magento-sync-orders`, `ecommerce-sync`, webhooks `magento_webhook_events`). O `AutoSystemSync` lê tudo paginado para cache local.
2. **Catálogo/estoque** — `magento-products` percorre o catálogo (5.557 produtos, 6 páginas de 1.000), monta mapa de estoque, grava `magento_inventory`. O estoque embutido vem vazio (`source_items=0`) e o fallback por SKU é pulado acima de 100 candidatos; foi adicionada leitura em massa por `/V1/stockItems/lowStock` **[não testado]**.
3. **Carrinhos** — `magento-sync` busca `/V1/carts/search` e pedidos não concluídos, enriquece com cliente/telefone e grava `abandoned_carts` (atribuição aleatória a vendedores `user`).
4. **WhatsApp** — Evolution → `whatsapp-webhook` (valida `inbox` + `secret` na query string) → upsert de conversa e inserção de mensagem; gatilho SQL atualiza prévia/não lidas; Realtime empurra para a SPA.
5. **PDV** — SPA → `magento-pdv` → Magento (carrinho guest, itens, cupom, endereço de cobrança, comentário) → `pdv_orders`.
6. **IA / documentos** — anexos convertidos no navegador (imagens, texto de PDF) → `analyze-credit-score` → provedor de IA (visão/texto) → resposta textual; análises guardadas em `credit_analyses`/`credit_scores`.
7. **Externos** — câmbio, TIPI, feed do Google, concorrentes (Mercado Livre), Reclame Aqui, planilha de frete.

### 4.2 Processamento

Predominantemente **no navegador**: a maioria dos relatórios carrega linhas (até 20 mil em alguns casos), filtra e agrega em `useMemo`. Funções de servidor fazem integração e IA. Há views SQL pontuais (`vw_dashboard_stats`, `vw_unified_abandoned_carts`, `vw_pdv_discount_audit`, `vw_magento_*`, `vw_pdv_orders_funnel`).

### 4.3 Jornadas principais

- **Vendedor no PDV:** busca produto → adiciona → informa e-mail e clica em buscar cliente (preenche nome, telefone, endereço, histórico) → ajusta desconto → se passar do teto, solicita liberação e aguarda em tempo real → gera proposta e link → envia pelo WhatsApp do sistema → acompanha status em Propostas PDV.
- **Admin:** recebe alerta (toast + som) em qualquer tela → analisa pedido (itens, %, pagamento, histórico) → libera, limita ou recusa.
- **Recuperação de carrinho:** Briefing/Carrinhos prioritários listam por nota → botão Chamar abre o envio com mensagem pronta → contato registrado em `cart_recovery_log` → receita recuperada por atribuição (recuperado após contato).
- **Crédito:** financeiro consulta documento → anexa arquivos → gera parecer → decide condições conforme a política.
- **Gestão:** War Room → ranking/metas → Previsão da meta → Descontos → Funil.
- **E-commerce:** Atualizar Auditoria → Verificar Links / Sincronizar Magento → corrigir preços/estoque no Magento.

---

## 5. Pontos fracos, gargalos e débito técnico

### 5.1 Segurança (prioridade máxima)

1. **PIN de admin do PDV é comparado no navegador.** `PDVDiscountAuthDialog` lê `system_settings.pdv_admin_pin` e compara no cliente; quem tem leitura em `system_settings` enxerga o PIN. A liberação por PIN também é registrada em `pdv_discount_authorizations` com `requested_by = authorized_by` (o próprio vendedor), sem prova do admin **[verificado]**.
2. **Segredos em `system_settings`** (chaves Groq/Grok/OpenAI/Gemini/Stability, senha e tokens do Magento, chaves Evolution) lidos pela SPA e pelas funções. Dependem da RLS dessa tabela, que foi alterada várias vezes por scripts de emergência (`fix_rls_disable.sql`, `fix_rls_puro.sql`, `fix_all_rls.sql`, migrations `fix_system_settings_rls*`) **[verificado]**.
3. **`whatsapp_inboxes` guarda `evolution_api_key` e `webhook_secret` com política `USING (true)`** (qualquer usuário autenticado lê); a tela exibe o segredo do webhook.
4. **35 migrations com `USING (true)`/"Allow all"** (inclui todas as tabelas `whatsapp_*`); RLS não é por organização nem por vendedor na maioria das tabelas operacionais **[verificado]**.
5. **Funções:** CORS `*` em 48/48; 17 com `verify_jwt=false`, e só ~9 validam o usuário no código; 42 usam service role, logo uma função sem checagem equivale a acesso total ao banco. As que adicionei (`magento-sync`, `check-product-links`, `whatsapp-*`, `magento-pdv` em criação de link) validam token; as demais **[inferido]** precisam de auditoria função a função.
6. **Webhook** autenticado por segredo na URL (sem HMAC/assinatura, sem limite de taxa).
7. **Chave anon e URL do backend embutidas** no bundle como fallback (`integrations/supabase/config.ts`) — a anon key é pública por desenho, mas o fallback mascara variáveis de ambiente ausentes.
8. Divergência de esquema entre ambientes: `has_role` tem assinatura `(role_name text)` no banco real e `(uuid, app_role)` nas migrations; foi necessário criar `pdv_is_admin`. Isso indica que as migrations do repositório **não reproduzem o banco real**.

### 5.2 Dados e arquitetura

- **Modelo de vendas desnormalizado:** `sales_orders` é por item, sem tabela de cabeçalho; "pedido" = `COUNT(DISTINCT numero_pedido)`. Há `magento_orders`/`magento_order_items` em paralelo → duas fontes da verdade para o mesmo fato.
- **Textos livres onde deveria haver chave:** `status` ("Faturada", "Dev. Integ.", "Dev. Parc."...), `vendedora` (nome, não FK), `canal` e `categoria` (semântica sobreposta). Todas as regras fazem normalização de texto e já houve divergência por acento/caixa.
- **Regra de faturamento duplicada em ≥ 6 variantes** (`??` vs `||`, com/sem fallback para valor total, filtros de status diferentes). Parcialmente consolidada em `salesRules.ts`; `RelatorioPagamentoPage` e `BriefingTab` ainda divergem. Este foi o principal gerador de "valores errados" reportados.
- **Agregação no cliente:** relatórios baixam dezenas de milhares de linhas e agregam no navegador, com cache em IndexedDB; custo cresce linearmente com o volume e não escala para mais usuários simultâneos.
- **Estoque inconsistente:** causa-raiz diagnosticada em log (`source_items=0`, fallback cortado em 100) — todos os 3.644 ativos apareciam "sem estoque", contaminando auditoria, previsão e a nova aba Demanda × Estoque. Correção por `lowStock` **[não testada]**; `magento_inventory` já recebeu quantidades zeradas.
- **Sincronização síncrona e pesada:** `magento-sync` e `magento-products` fazem dezenas/centenas de chamadas dentro de uma requisição HTTP; sem fila, sem retomada. Limites do edge-runtime geram 504/546 sem corpo (a tela mostrava "non-2xx"). Foi adicionado orçamento de 40 s e timeout por chamada **[não testado]**.
- **Sem camada de domínio:** regras de negócio dentro de componentes de 1–2 mil linhas (`ScorePage` 2.193, `WarRoomPage` 1.835, `AdminPage` 1.752, `TransportadorasModule` 1.539, `AbandonedCartsPage` 1.238, `MetasPage` 1.222, `PDVTab` 1.017).
- **Atribuição aleatória de carrinhos** a vendedores (`Math.random`) sem balanceamento nem regra de carteira.
- **Dois produtos paralelos:** o repositório `appnext` cobre o mesmo domínio (PDV, WhatsApp, pedidos) com arquitetura multi-tenant (`organization_id`) e `crm-assistant-tools` de 5,8 mil linhas; o NEXUS é single-tenant. Há conhecimento duplicado e divergência funcional.

### 5.3 Qualidade de código

- TypeScript permissivo: `strictNullChecks: false`, `noImplicitAny: false`; **677** usos de `any`/`as any` **[verificado]**; `types.ts` (3.697 linhas) **desatualizado** em relação ao banco (tabelas novas acessadas com `as any`).
- **Testes:** 6 arquivos (≈18 testes), todos de funções puras novas; **nenhum** teste de componente, de edge function ou e2e. A CI roda `tsc` e `lint`, mas o rigor do compilador é baixo.
- **111** `console.*` no frontend e logs não estruturados nas funções; sem monitoramento de erros (Sentry etc.) nem métricas; diagnóstico é manual por `docker service logs`.
- Código morto/duplicado: 11 componentes órfãos (`AnimatedProgressBar`, `MiniChart`, `SummaryCard`...), páginas órfãs (`AnalyticsPage`, `InventoryDashboard`, `ProductAnalysis`, `IntranetBuscaPage`, `ContaHub`), duas telas de carrinhos abandonados (aba do `CatalogoPage` e `AbandonedCartsPage`) e duas de WhatsApp (`WhatsAppPage`, `WhatsAppInboxPage`); rotas `/dev/*` em produção.
- Higiene do repositório: 8 `.sql` soltos na raiz (incluindo "fix_rls_disable"), dezenas de `AUDITORIA`/`roadmap` desatualizados, **três lockfiles** (`bun.lock`, `bun.lockb`, `package-lock.json`) e dependência `xlsx` por URL de CDN (quebra `npm ci` atrás de proxy: 403 observado).
- i18n apenas esboçado (`I18nContext` usado em poucos arquivos); textos fixos em português.
- Estado do PDV espalhado em `sessionStorage` com chaves próprias (`pdv_*`, `pdvtab_*`) e `CatalogoPage` repassando ~25 props para `PDVTab`.

### 5.4 Operação e deploy

- Deploy de funções **manual** e propenso a erro: pasta de destino errada (`/opt/supabase` × `/root/supabase_spnexuspro/...`), `_shared` não enviada, função `system-auto-sync` ausente de `index.ts` no servidor (`could not find an appropriate entrypoint` no log), duas pilhas Supabase no mesmo host (risco de apontar para a errada).
- Migrations aplicadas manualmente; sem controle de versão do esquema aplicado; sem ambiente de homologação.
- O frontend é publicado por plataforma externa; a sincronização `main` → publicação não é verificável a partir do repositório.
- Segredos de CI/CD ausentes (deploy automático desativado).

### 5.5 Funcionalidades com lacunas

- **WhatsApp:** só Evolution; mídia recebida não é baixada/armazenada (`media_url` nulo no webhook); sem templates, campanhas em massa integradas, atribuição de conversa/fila, SLA, etiquetas, nem unificação de contato por 9º dígito.
- **PDV:** desconto não vai para o Magento; sem pedido interno para pagamento presencial; sem baixa de estoque; custo vem de um atributo do produto (pode estar vazio → trava de margem inoperante).
- **Carrinhos:** régua automática existe como configuração (`abandoned_cart_triggers`), mas o **disparo automático programado não foi implementado** (só envio manual).
- **Previsão/Briefing:** dias úteis sem feriados; recompra estimada só por média de intervalo.
- **Comissão** calculada no cliente (Metas/Pagamento): sem trilha de auditoria/fechamento de período.

---

## 6. Oportunidades de melhoria e novas implementações

Ordem sugerida: **P0 segurança → P1 fundação de dados → P2 plataforma/operacional → P3 produto**.

### P0 — Segurança (antes de qualquer expansão)
1. **PIN e liberações no servidor:** mover verificação do PIN para função/RPC (hash com `pgcrypto`, comparação no banco, tentativas limitadas); remover `pdv_admin_pin` de leitura pelo cliente; registrar o admin que liberou.
2. **Segregar segredos:** tabela `secrets`/Vault do Supabase acessível só por service role; `whatsapp_inboxes` sem chaves (tabela `whatsapp_inbox_secrets`); a SPA nunca recebe chaves de provedores.
3. **RLS por papel e por dono** em todas as tabelas operacionais (vendedor vê o próprio; admin vê tudo): substituir as 35 políticas `USING(true)`; testes automatizados de RLS (pgTAP).
4. **Padronizar autenticação nas Edge Functions:** helper único (`requireUser`, `requireRole`) obrigatório; CORS restrito ao domínio; rate limit; webhook com HMAC.
5. **Reproduzir o banco por migrations:** gerar baseline a partir do esquema real (`pg_dump --schema-only`), eliminar scripts "fix_rls_*", alinhar `has_role` e enum de papéis.

### P1 — Dados e arquitetura
6. **Camada de métricas no banco:** views/RPCs/materialized views para faturamento, metas, ranking, funil e descontos (uma única definição de "faturamento válido"); frontend apenas consome. Elimina 6 implementações e o download de 20 mil linhas.
7. **Normalizar vendas:** `orders` + `order_items`, `status` como enum/tabela de domínio, `seller_id` (FK) com tabela de apelidos para importações, `channel_id`; migração gradual mantendo `sales_orders` como view de compatibilidade.
8. **Estoque confiável:** validar `lowStock`/MSI (`inventory/source-items`) no Magento; job incremental por webhook de estoque; nunca gravar 0 quando a leitura falhou; coluna `stock_source` e `stock_updated_at`.
9. **Tipos gerados e fortes:** regenerar `types.ts` no CI; ativar `strictNullChecks` por pastas (começando por `lib/` e `pages/intelligence`); eliminar `any` nos fluxos de dinheiro.
10. **Decompor páginas gigantes** em módulos por domínio (`features/war-room`, `features/pdv`, `features/credit`, ...) com hooks de dados (TanStack Query) e componentes de apresentação.

### P2 — Plataforma e operação
11. **Pipeline de deploy completo:** GitHub Actions com secrets configurados: `supabase db push` (migrations), deploy de funções (inclui `_shared`), verificação pós-deploy (`testar-funcoes`) e rollback; ambiente de homologação (segunda pilha já existente no VPS pode servir).
12. **Observabilidade:** log estruturado nas funções (nível, correlação, usuário), erro no navegador (Sentry/GlitchTip no próprio VPS), painel de saúde das integrações (já há `magento_api_health_logs`), alertas (n8n já no VPS).
13. **Fila e trabalhos assíncronos:** `pgmq`/tabela de jobs + worker (Edge/n8n) para sync do Magento, OCR, envios de WhatsApp em lote; retomada e progresso. Substitui requisições longas.
14. **Testes:** contrato das funções (Deno test), RLS (pgTAP), e2e Playwright para PDV, aprovação de desconto e War Room; meta de cobertura nas regras de negócio.
15. **Limpeza:** remover órfãos e rotas `/dev`, unificar telas duplicadas, um único lockfile, `xlsx` via registro (ou `exceljs`), arquivar documentos antigos.

### P3 — Produto (valor de negócio)
16. **Régua automática de recuperação** (já há nota de prioridade e log): cadência por nota/tempo, janela de horário, limite por cliente, descadastro, medição de receita atribuída; executada por job.
17. **WhatsApp avançado:** mídia recebida em Storage, templates e campanhas, atribuição/fila por vendedor, SLA com alerta de "sem resposta", etiquetas, unificação de contatos, integração opcional com Chatwoot/n8n já instalados no VPS, bot de triagem.
18. **PDV completo:** descontos aplicados no Magento via regra de preço/cupom único por proposta, pedido interno com baixa de estoque, pagamento (PIX/boleto) e status do link, assinatura/aceite da proposta, validade e lembretes.
19. **Crédito:** extração estruturada (JSON) dos documentos antes do parecer, integração direta com bureau (API Serasa/Boa Vista), limite por cliente e monitoramento contínuo, trilha de auditoria da decisão, workflow de alçadas.
20. **Previsão e metas:** calendário de feriados, sazonalidade (ano anterior), previsão por canal e por produto, simulação "e se" de desconto, alerta preditivo de ruptura baseado em velocidade de venda.
21. **Comissão e fechamento:** cálculo no servidor, fechamento mensal imutável, extrato por vendedor, contestação.
22. **Multi-empresa (se for estratégia):** adotar o modelo `organization_id` do `appnext` e consolidar os dois produtos numa base comum.
23. **Experiência:** modo mobile/PWA para vendedor, busca global (SKU/cliente/pedido), central de notificações com preferências, i18n real.

---

## 7. Estado das pendências desta sessão (para continuidade)

| Item | Estado |
|---|---|
| Migrations SQL (PDV, aprovações, log de carrinhos, realtime) | Aplicadas pelo usuário; verificação de 3 funções + 5 tabelas **OK** |
| Deploy das 9 funções + `_shared` na pilha `spnexuspro` | Concluído; serviço reiniciado e convergido |
| "Verificar Links" e "Sincronizar Magento" | Correções entregues (token, `User-Agent`, orçamento de tempo, erro legível); **aguardando teste do usuário** |
| Estoque em massa (`lowStock`) | Entregue; **aguardando validação** (log esperado: `Estoque em massa aplicado a N de 5557`) |
| Novo formato do parecer de crédito | Entregue; função publicada; **aguardando uma análise real** |
| Webhook do WhatsApp | URL corrigida na tela; **usuário precisa reconfigurar na Evolution** e ativar eventos `MESSAGES_UPSERT/UPDATE`, `CONNECTION_UPDATE`, `QRCODE_UPDATED` |
| `pdv_admin_pin` | Precisa ser cadastrado; revisar conforme P0-1 |
| Regra do valor faturado | Aplicada em War Room/Relatórios/Metas/cards; **Relatório de Pagamento fora** por envolver comissão |
| Publicação do frontend | Depende da plataforma Next publicar o `main` |
| Resíduos de marca | Mantidos por contrato técnico: variáveis `LOVABLE_API_KEY`/`LOVABLE_CRON_SECRET`, URL do gateway legado, id interno `"lovable"` de provedor, `bun.lockb` |

## 8. Inventário rápido (referência)

- **Hubs e abas:** Vendas (7), Operações (4 + subabas de e-commerce e catálogo), IA (7), Conta (3), Admin (16).
- **Edge Functions por área:** Magento (auth, products, sync, sync-orders, order-details, coupons-report, seo-optimizer, pdv, ecommerce-sync), WhatsApp (send, webhook, suggest-reply, send-whatsapp-cambio), IA (analyze-sales/goals/ceo-team/seller-pace/credit-score, generate-content/cover-image, viral-generate, catalog-ai, identify-product, ai-product-knowledge, ai-similar-products, ecommerce-ai-analysis, sync-ai-models), Dados externos (fetch-google-feed, scrape-reclame-aqui, meli-scraper, ml-competitor-scan, monitor-cambio, monitor-shopping-prices, check-tipi-changes, import-ncm, classify-ncm, simulate-ipi, sync-freight-sheet, process-spreadsheets, recalculate-import-costs), Administração (admin-setup, create-user, update-user, clone-goals, check-alert-conditions, system-auto-sync, check-product-links, perform-deep-scan).
- **Tabelas-chave:** `sales_orders`, `seller_goals`, `commission_rates`, `seller_assignments`, `user_roles`, `user_menu_permissions`, `system_settings`, `abandoned_carts`, `magento_orders`, `magento_order_items`, `magento_inventory`, `products`, `whatsapp_inboxes/conversations/messages/inbox_permissions`, `pdv_orders`, `pdv_discount_requests`, `pdv_discount_authorizations`, `pdv_pedidos_assistidos`, `cart_recovery_log`, `credit_analyses`, `credit_scores`, `notifications`, `activity_logs`, `ai_tokens`.
- **Métricas de tamanho:** frontend 53,8 mil linhas; funções 12,3 mil; migrations 4,5 mil; maiores arquivos citados na seção 5.3.
