# Fase 1 — Correção das vulnerabilidades críticas

Este documento descreve o que foi implementado, **a ordem exata de implantação**, como testar e como voltar atrás.
Nada aqui foi executado contra o seu servidor: o código foi validado por compilação (frontend), por análise de sintaxe (Edge Functions e SQL) e por leitura. Os testes de ponta a ponta dependem de você rodar os passos da seção 3.

## 0. Achado adicional (mais grave que o relatório inicial)

Ao varrer as migrations apareceu algo pior do que "políticas permissivas para usuários logados": as migrations `20260905_fix_rls_and_populate.sql` e `20260905_fix_rls_anon_access.sql` criam políticas `FOR ALL USING (auth.role() = 'anon')` em tabelas como `system_settings`, `sales_orders`, `seller_goals` e `user_roles`. Se essas migrations estão aplicadas no seu banco, **qualquer pessoa com a chave anon (que é pública, está no código do site) pode ler e gravar** essas tabelas, o que inclui chaves de IA, senha do Magento e a concessão de papel admin. A Parte C do SQL remove esse acesso. Para saber se ele existe hoje, rode a auditoria da seção 5 *antes* de mais nada.

## 1. O que foi implementado

### 1.1 PIN do administrador no servidor
| Antes | Agora |
|---|---|
| `PDVDiscountAuthDialog` lia `system_settings.pdv_admin_pin` e comparava no navegador | O navegador envia o PIN para a função `validate-admin-pin`; nada é lido ou comparado no cliente |
| PIN em texto puro; autorização gravada com `requested_by = authorized_by` (o próprio vendedor) | PIN guardado como hash bcrypt em `pdv_admin_pin`; verificação na função SQL `pdv_verify_pin` (só service role) |
| Sem limite de tentativas | Bloqueio por 15 min após 5 erros (`pdv_pin_attempts`) |
| `magento-pdv` aceitava um id de `pdv_discount_authorizations` | Aceita apenas token de `pdv_release_tokens`: vinculado ao vendedor, 60 min, revogável |

- Admin define/troca o PIN em **Vendas → Aprovações → "PIN de liberação presencial"** (RPC `set_pdv_admin_pin`, mínimo 6 caracteres). Trocar o PIN invalida os tokens vigentes.
- O PIN que já existia em `system_settings` é migrado (hash) e a linha original é apagada pela Parte A do SQL.
- Sem PIN definido a liberação por PIN fica bloqueada (não existe mais PIN padrão).
- A trilha para os painéis de descontos continua: cada liberação grava em `pdv_discount_authorizations`.

### 1.2 Segredos fora de tabelas legíveis
- **Chaves da Evolution por caixa e segredo do webhook** saíram de `whatsapp_inboxes` para `whatsapp_inbox_secrets` (RLS sem nenhuma política: só service role). A tela de caixas usa RPCs restritas a admin: `create_whatsapp_inbox`, `list_whatsapp_inbox_webhooks`, `set_whatsapp_inbox_key`, `rotate_whatsapp_webhook_secret` (botão "Regenerar segredo"). O segredo novo é aleatório criptográfico (antes era `Math.random()`).
- **Segredos globais** (`groq_api_key`, `magento_password`, `magento_access_token`, `evolution_api_key`, etc.): as funções agora leem **primeiro a variável de ambiente** do serviço de funções (nome da chave em maiúsculas: `GROQ_API_KEY`) e só depois `system_settings` (`_shared/secrets.ts`, `applyEnvSecrets`). Enquanto o valor existir na tabela, ele funciona como reserva.
- **`system_settings` com RLS por sensibilidade:** chaves cujo nome casa com `api_key|password|secret|consumer_key|_token|_pin|...` só são lidas/gravadas por **admin**. Demais chaves (modelos de IA, flags, metas de desconto) continuam legíveis por qualquer usuário logado. Escrita: somente admin.
- **Token do Magento no navegador:** `AdvancedBIPage` chamava o Magento direto, lendo o token da tabela. Agora usa a função `magento-proxy` (somente GET em `/V1/orders`, `/V1/stockItems`, `/V1/products`).

### 1.3 Endurecimento das Edge Functions
- `_shared/cors.ts` + `_shared/guard.ts`: **todas as 50 funções** (48 originais + 2 novas) passam por `withAuth(política, handler)`:
  - `user` — JWT de usuário válido (`auth.getUser`) **ou** a service role (cron/servidor interno);
  - `admin` — usuário com papel admin (`create-user`, `update-user`, `clone-goals`, `sync-ai-models`, `recalculate-import-costs`);
  - `public` — `whatsapp-webhook` (valida inbox + segredo) e `admin-setup` (só funciona enquanto não existe admin).
- **CORS:** o `*` foi removido. A origem permitida vem da variável `ALLOWED_ORIGIN` (um ou vários domínios separados por vírgula); o guard devolve a origem da requisição se estiver na lista. **Sem a variável, o CORS continua aberto e o log avisa** — por isso você precisa definir o domínio (seção 3, passo 2).
- Chave de emergência: `AUTH_ENFORCE=false` desliga só a exigência de login (mantém CORS) se algo essencial quebrar; volte a `true` depois.
- Ferramenta de manutenção: `python3 scripts/harden-functions.py` (idempotente) aplica o padrão em funções novas; `--check` roda na CI e **reprova o build** se alguma função ficar sem `withAuth` ou com CORS `*`.

### 1.4 RLS por papel (Parte C do SQL)
Substitui **todas** as políticas das tabelas abaixo por uma matriz explícita, remove o acesso do papel `anon` e converte as views `vw_*` para `security_invoker`.

| Grupo | Leitura | Escrita |
|---|---|---|
| `system_settings` | todos (chaves não sensíveis) / admin (sensíveis) | admin |
| `user_roles`, `user_menu_permissions` | o próprio usuário ou admin | admin |
| `profiles` | todos | o próprio usuário |
| `ai_tokens`, `activity_logs`, `notification_reads` | o próprio ou admin | o próprio (exclusão: admin) |
| `notifications`, `notification_targets` | todos / o próprio | admin |
| metas, comissões, cadastros (`seller_*`, `commission_rates`, `collective_goals`, `custom_links`, `ncm_directory`, `tipi_ncm`, ...) | todos | **admin** |
| dados comerciais importados (`sales_orders`, `sales`, `purchases`, `fiscal_items`, `google_feed_products`, `products`, `magento_orders/items/inventory/...`, ...) | todos | **admin, financeiro ou permissão `can_upload`** |
| operacionais com escrita no navegador (`abandoned_carts`, `follow_ups`, `freight_*`, `magento_competitor_prices`, `ecommerce_ai_forecasts`) | todos | qualquer logado (**revisar na fase 2**) |
| `whatsapp_inboxes/conversations/messages` | quem tem permissão de leitura na caixa, ou admin | caixas/permissões: admin; conversas: atualizar (zerar não lidas); mensagens: nenhuma pelo navegador |
| tabelas de PIN/tokens/segredos | nenhuma (service role) / admin lê auditoria | — |

Observação honesta: "leitura para todos os logados" ainda existe em tabelas de negócio (vendedor lê vendas de outros vendedores). Isso é o comportamento atual do sistema e muda telas; fica para a fase 2 (RLS por vendedor/canal).

## 2. Arquivos

- SQL: `supabase/migrations/20261101_security_a_helpers_pin.sql`, `20261101b_security_b_whatsapp_secrets.sql`, `20261101c_security_c_rls.sql` — consolidado em **`supabase/APLICAR_SEGURANCA_FASE1.sql`** (66 comandos, sintaxe validada).
- Funções novas: `validate-admin-pin`, `magento-proxy`; compartilhado: `_shared/cors.ts`, `guard.ts`, `secrets.ts`, `inbox-secrets.ts`.
- Funções alteradas: as 48 existentes (CORS + guard), `magento-pdv` (token do PIN), `whatsapp-send`/`whatsapp-webhook` (segredos de caixa), 13 funções com leitura de segredos (ambiente primeiro).
- Frontend: `PDVDiscountAuthDialog`, `PdvAprovacoesPage` (PIN), `WhatsAppInboxesManager` (RPCs), `AdvancedBIPage` (proxy).
- Scripts: `deploy-functions.ps1` (agora um pacote único), `set-function-secrets.ps1`, `testar-seguranca.ps1`, `harden-functions.py`.

## 3. Ordem de implantação (siga na sequência)

**Passo 0 — Auditoria do estado atual (2 min).** No SQL Editor rode as consultas da seção 5 e guarde o resultado: mostra se hoje existe acesso anônimo.

**Passo 1 — Publicar as funções** (PowerShell, pasta do projeto):
```powershell
git pull origin main
Set-ExecutionPolicy -Scope Process -ExecutionPolicy Bypass
.\scripts\deploy-functions.ps1
```
Neste ponto o CORS ainda está aberto (sem `ALLOWED_ORIGIN`), mas a **autenticação já é exigida**. Se alguma tela parar com "Sessão inválida/401", veja a seção 6.

**Passo 2 — Definir o domínio e (opcional) migrar segredos para o ambiente:**
```powershell
.\scripts\set-function-secrets.ps1
```
Responda `ALLOWED_ORIGIN` com o endereço oficial do sistema (ex.: `https://app.suaempresa.com`; se houver endereço de teste, separe por vírgula). Preencha as chaves que quiser mover para o ambiente (`GROQ_API_KEY`, `MAGENTO_PASSWORD`, ...). O serviço reinicia uma vez.

**Passo 3 — Publicar o frontend** (o Next publica o `main`). O novo diálogo de PIN e o proxy do Magento só existem depois disso.

**Passo 4 — Rodar o SQL.** Cole `supabase/APLICAR_SEGURANCA_FASE1.sql` no SQL Editor e execute. Em seguida, em **Vendas → Aprovações**, defina o PIN (mín. 6 caracteres).

**Passo 5 — Testar** (seção 4).

**Passo 6 — Limpar os segredos do banco** (somente depois de confirmar que tudo funciona com as variáveis do passo 2):
```sql
-- Exemplo: apaga do banco os valores que já estão no ambiente das funções (ajuste a lista)
UPDATE system_settings SET value = '' WHERE key IN ('groq_api_key','grok_api_key','openai_api_key','gemini_api_key',
  'magento_access_token','magento_password','magento_consumer_secret','evolution_api_key');
```
Atenção: a aba "IA e 9Router" do Admin grava chaves em `system_settings`; com a chave no ambiente, o ambiente tem prioridade e o campo do Admin deixa de ter efeito para essa chave.

## 4. Como testar

Automático (anônimo):
```powershell
.\scripts\testar-seguranca.ps1 -AnonKey SUA_ANON_KEY -AllowedOrigin https://app.suaempresa.com
```
Esperado: funções respondem 401 para a chave anônima; preflight de origem estranha não recebe `*`; tabelas sensíveis não retornam dados para a chave anônima.

Manual (com usuários reais):
1. **Vendedor** abre o Admin → IA: não consegue ler chaves (campos vazios). **Admin** vê normalmente.
2. **PIN:** no PDV, passar do teto de desconto → "Admin presente? Usar PIN": PIN errado 5 vezes bloqueia por 15 min; PIN certo libera e a proposta é gerada; PIN trocado invalida a liberação anterior.
3. **WhatsApp:** vendedor sem permissão na caixa não vê conversas; com permissão envia mensagem; mensagem nova chega em tempo real; "Regenerar segredo" muda a URL do webhook (atualize na Evolution).
4. **Advanced BI** carrega pedidos/estoque (agora via proxy).
5. **Importação de planilha** por usuário sem `can_upload`: deve ser recusada; com a permissão, funciona.
6. **Cron:** o job `system-auto-sync-optimized` continua rodando (usa a service role).

## 5. Consultas de auditoria (somente leitura)

```sql
-- Políticas que liberam anon/public ou "true"
SELECT tablename, policyname, roles, cmd, qual, with_check FROM pg_policies
 WHERE schemaname='public' AND ('anon' = ANY(roles) OR roles='{public}' OR qual='true' OR with_check='true')
 ORDER BY tablename, policyname;

-- Tabelas sem RLS
SELECT c.relname FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace
 WHERE n.nspname='public' AND c.relkind='r' AND NOT c.relrowsecurity ORDER BY 1;

-- Privilégios do papel anon
SELECT table_name, string_agg(privilege_type, ',') FROM information_schema.role_table_grants
 WHERE grantee='anon' AND table_schema='public' GROUP BY 1 ORDER BY 1;
```
Depois da Parte C, a primeira consulta deve listar apenas as tabelas fora da matriz (a revisar na fase 2) e **nenhuma** com `anon`.

## 6. Rollback e solução de problemas

| Sintoma | Causa provável | O que fazer |
|---|---|---|
| Botões do sistema mostram "Sessão inválida" ou 401 após o passo 1 | chamada feita sem login (ex.: automação externa) ou função chamada por serviço sem a service role | defina `AUTH_ENFORCE=false` no serviço de funções, identifique o chamador e corrija; depois volte para `true` |
| Erro de CORS no navegador depois do passo 2 | `ALLOWED_ORIGIN` com domínio diferente do que o site realmente usa (com/sem `www`, http/https) | acrescente os domínios corretos separados por vírgula |
| "O PIN de liberação ainda não foi definido" | Parte A rodou e não havia PIN antigo para migrar | defina em Vendas → Aprovações |
| Tela sem dados após o passo 4 | alguma tabela da matriz precisa de acesso que a regra não deu (ex.: usuário sem `can_upload` gravando importação) | veja o erro `permission denied`/`row-level security` no console, ajuste a linha da tabela na matriz da Parte C e rode de novo |
| Mensagens de WhatsApp param de chegar | webhook ainda aponta para segredo antigo, ou funções `whatsapp-*` antigas rodando contra colunas já esvaziadas | publique as funções (passo 1) **antes** do SQL; se já rodou, execute `INSERT INTO whatsapp_inbox_secrets ...` conforme a Parte B e atualize a URL |
| Reverter só o RLS | — | restaure as políticas anteriores a partir do backup/`pg_policies` salvo no passo 0 (as políticas antigas eram permissivas; não recomendado manter) |

Reversão total das funções: reenviar o pacote anterior com o script de deploy (`git checkout <commit anterior> -- supabase/functions` e rodar `deploy-functions.ps1`).

## 7. O que ficou para a fase 2 (explícito)

1. **RLS por vendedor/canal** nas tabelas de negócio (hoje: qualquer logado lê vendas de todos).
2. **Escrita do navegador em tabelas operacionais** (`abandoned_carts`, `freight_*`, ...) para funções ou RPCs com regras.
3. **Consumo de tokens de IA** (`ai_tokens`) ainda é decidido no navegador: um usuário pode se reabastecer. Mover para função.
4. **Webhooks**: trocar o segredo na URL por assinatura HMAC; limite de taxa por IP.
5. **`has_role` e enum `app_role`** divergem entre migrations e banco real: gerar baseline do esquema real e alinhar.
6. **Gerenciador de segredos**: migrar do ambiente do container para Docker Secrets/Vault (hoje o ambiente é legível por quem acessa o Swarm).
7. **Rotacionar** todas as chaves que já estiveram expostas (Groq, Grok, OpenAI, Gemini, Magento, Evolution, 9Router): enquanto a Parte C não foi aplicada, elas estavam acessíveis; trate como comprometidas.
8. Auditar função a função as validações de **entrada** (SSRF em `check-product-links`, `meli-scraper`, `scrape-reclame-aqui`: hoje aceitam URLs arbitrárias).
