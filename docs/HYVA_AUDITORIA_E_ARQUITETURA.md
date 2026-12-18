# Hyvä + atendimento inteligente (RAG) para Magento 2 — Etapa 1 e 2: auditoria e arquitectura

Estado: auditoria concluída a partir dos repositórios oficiais (clonados só para leitura, nada alterado).
Nada disto foi ainda instalado ou testado numa loja Magento.

## 1. O que os repositórios oficiais realmente são

| Repositório | O que é | Licença | Relevância para o nosso chat |
|---|---|---|---|
| `magento2-default-theme` | Tema Hyvä por omissão (templates `.phtml`, Tailwind, Alpine.js). Requer `hyva-themes/magento2-theme-module >=1.5.7`. | OSL-3.0 + AFL-3.0 | Referência visual e de padrões (Alpine, Tailwind, layout XML). |
| `magento2-theme-module` | Módulo companheiro do tema (`Hyva\Theme`): store Alpine `privateContent`, plugin `x-html-safe`, suporte a **CSP** (compilação Alpine CSP), comandos CLI. | OSL-3.0 | Define COMO um widget deve ser escrito para ser compatível (Alpine, CSP, sem inline script). |
| `magento2-module-ai` (`Hyva_Ai`) | Framework **apenas de administração**: pool de fornecedores, escolha de modelos, teste de ligação, endpoint `hyva_ai/ai/process` (Controller `Adminhtml`, ACL `Hyva_Ai::process`), worker opcional (Node/Cloudflare). Existe para as funcionalidades de CMS/tradução do Hyvä. | OSL-3.0 | **Não tem chat de loja, nem RAG, nem catálogo, nem carrinho.** Não há nenhum ficheiro de frontend. |
| `magento2-module-ai-anthropic` | Fornecedor Claude para `Hyva_Ai` (usa `anthropic-ai/sdk` + Guzzle). | OSL-3.0 | Só serve dentro do `Hyva_Ai` (admin). |
| `hyva-ai-tools` | Skills para assistentes de código (criar módulo, componente Alpine, tema filho, compilar Tailwind…). Não é código da loja. | OSL-3.0 | Útil só para quem desenvolve o módulo/tema Magento; não entra em produção. |

Conclusões objectivas:
1. O módulo de IA da Hyvä **não resolve o nosso objectivo**: não há atendimento ao cliente, RAG, nem operações de loja. Confirma a sua decisão de construir o nosso próprio sistema.
2. A parte reutilizável é o **padrão técnico**: Alpine.js, Tailwind, store `privateContent`, regras de CSP. Não vale a pena depender do `Hyva_Ai`: ele é admin-only e obrigaria a instalar vários pacotes por Composer só para ficar com uma camada que não usamos no frontend.
3. Os pacotes Hyvä (Composer) distribuem-se pelo repositório privado da Hyvä para quem tem licença ("For Hyvä license holders" no README). Os espelhos no GitHub são públicos, mas a instalação normal numa loja é com a licença Hyvä. Não vamos copiar código deles; só seguimos os padrões.
4. Licença OSL-3.0: permite utilizar e criar trabalhos derivados, mas trabalhos derivados têm de manter OSL-3.0. Por isso **não copiamos ficheiros**; o nosso módulo e widget serão código nosso, e a única ligação à Hyvä é seguir as convenções do tema (o que não cria obra derivada).

## 2. Instalação sem VPS: o que é possível e o que não é

Factos do Magento 2 (não dependem de suposição nossa):
- O Magento **não carrega nem executa módulos PHP enviados por ZIP no painel**. Um módulo tem de ser instalado antes (Composer, Marketplace ou cópia de ficheiros) e activado com `setup:upgrade`/deploy. Isto é uma limitação do Magento, não evitável por nós.
- O painel do Magento permite, sem tocar no servidor: criar uma **Integração** (Sistema > Extensões > Integrações) com chave OAuth/token e escolher recursos da API; adicionar scripts à loja em **Conteúdo > Design > Configuração > HTML Head / Scripts e folhas de estilo**; criar blocos/widgets CMS.
- O Magento Open Source **não tem webhooks nativos** (os webhooks existem no Adobe Commerce / App Builder). Eventos em tempo real exigem um módulo com observers, ou sincronização por consulta de `updated_at`.
- A CSP do Magento 2.4.x pode estar em modo "report-only" ou "restrict" (checkout/pagamento em modo restrito). Um script externo precisa estar na lista de permissões CSP da loja, o que normalmente é um ficheiro `csp_whitelist.xml` num módulo. Sem módulo, o widget só funciona onde a CSP não estiver em modo restrito. **A confirmar na loja real.**

### Modelo recomendado: três níveis, cada um com o menor acesso à VPS possível

| Nível | O que faz | Precisa de VPS/Composer? | Estado |
|---|---|---|---|
| **A. Ligação por Integração** (0 código na loja) | Administrador cria uma Integração no painel Magento, cola o URL e o token no nosso painel. Pesquisa/preços/stock/encomendas/carrinhos em tempo real por REST. Sincronização incremental por `updated_at`. | **Não** | Implementável já, reaproveita `magento-pdv`/`magento-sync` existentes. |
| **B. Widget por script no painel** | Administrador cola uma linha `<script>` em Conteúdo > Design > Configuração. O widget (Alpine/Shadow DOM, sem dependências) carrega do nosso domínio. | **Não**, se a CSP da loja permitir o nosso domínio | Implementável; CSP a validar. |
| **C. Módulo Magento opcional** (`NexusAi_Chat`) | Instalado uma única vez por Composer/Marketplace pela equipa técnica (não pelo administrador da loja). Dá: `csp_whitelist.xml`, observers de produto/stock/encomenda (eventos em tempo real), bloco Hyvä nativo no layout e configuração em Lojas > Configuração. | Sim, uma vez | Fase posterior, só se necessário. |

Ou seja: o dia-a-dia (ligar loja, configurar IA, fontes, agentes, relatórios) acontece no **nosso painel** (appnexuspro) e no painel Magento só se cria a Integração e cola o script. Onde o nível A/B não bastar (webhooks em tempo real, CSP restrita), o nível C é instalado uma vez e depois gerido pelo painel.

## 3. Arquitectura proposta (reutiliza o que já existe)

Já existe no appnexuspro (a reutilizar, não duplicar):
- `_shared/ai-providers.ts` + `ai-route.ts`: **multi-fornecedor** (9Router, Groq, OpenAI, Gemini, xAI, OpenRouter, Lovable gateway) com failover. Resolve "não ficar preso a um modelo". Anthropic entra via 9Router/OpenRouter; podemos acrescentar um adaptador directo.
- `_shared/whatsapp-magento-catalog.ts`, `whatsapp-catalog-context.ts`: pesquisa de catálogo em tempo real (SKU, nome, stock), rótulos de estoque, produtos de anúncio.
- `_shared/whatsapp-chatbot.ts`: prompt/decisão (JSON, handoff, carrinho, consultoria de vendas), foto do produto por visão (`whatsapp-image-identify.ts`).
- `magento-pdv`: criação de carrinho na conta do cliente, link de checkout, proposta no PDV (`create_whatsapp_checkout_link`), consulta de cadastro por e-mail.
- Sincronização partilhada com trava e cache (`sync-guard`, `sync-coordinator`).
- Simulador do chatbot.
- Não existe ainda: **embeddings/pgvector**, tabelas multi-loja, widget web, webhooks Magento, relatórios do agente.

Componentes novos (tudo em Supabase self-hosted + React, sem VPS para o utilizador):

1. **Base de dados** (migrations próprias, sem tocar nas existentes): `ai_stores` (loja, URL, credenciais cifradas, permissões leitura/escrita, estado), `ai_knowledge_sources`, `ai_documents`, `ai_chunks` (com `vector` — requer a extensão pgvector no Supabase self-hosted, **a confirmar**; fallback: pesquisa textual `tsvector`), `ai_sync_events` (idempotência por `store_id + event_id`), `ai_conversations`, `ai_messages`, `ai_operations_log`, `ai_agents`. Tudo com `store_id` e RLS por loja → nenhuma mistura de dados.
2. **RAG híbrido**:
   - Camada A (conhecimento): descrições, fichas técnicas, FAQ, políticas, PDFs, páginas CMS → chunks + embeddings + pesquisa semântica (+ BM25) por loja. Modelo de embeddings configurável (OpenAI/Gemini/outro).
   - Camada B (operacional, sem embeddings): preço, stock, estado de encomenda, carrinho, cupões e métodos de envio **sempre** consultados ao Magento no momento da resposta (REST `/V1/products`, salable-quantity/`stockItems`, `/V1/orders`, `/V1/carts`, `/V1/shipping-methods`, `/V1/coupons`). O LLM só usa ferramentas (tool calling) de lista fechada; nunca executa código.
3. **Sincronização**: nível A = incremental por `updated_at` com reconciliação periódica; nível C = observers do módulo enviam eventos assinados (HMAC) para uma Edge Function com idempotência, reprocessamento de falhados, atraso e divergências monitorizados.
4. **Agente comercial**: ferramentas `buscar_produto`, `consultar_stock/preço`, `comparar`, `criar_carrinho`, `aplicar_cupão`, `calcular_envio`, `consultar_pedido` (com validação de identidade), `transferir_humano`. Regras já usadas no chatbot (consultoria, nunca expor stock real, não inventar).
5. **Pedidos**: o agente cria/actualiza o **carrinho** e entrega o link do **checkout nativo** do Magento (o pagamento é sempre do Magento; não guardamos dados de cartão; não contornamos o checkout). Só criamos pedido directo quando o método de pagamento da loja for offline e com confirmação explícita; idempotência por chave de operação; o número do pedido só vem da resposta real do Magento.
6. **Widget Hyvä**: pacote JS pequeno (Alpine, sem inline script, compatível com CSP), tema/cores/posição/mensagens configuráveis no nosso painel, contexto da página/produto e do carrinho enviado ao agente, desktop e telemóvel.
7. **Painel admin** (no appnexuspro): Dashboard, Lojas ligadas, Configuração Magento, Base de conhecimento, RAG e sincronização, Agentes, Chat e atendimento, Operações comerciais, Histórico, Relatórios.
8. **Integrações futuras**: eventos e API internos para APPNEXUSPRO (caixa de entrada/handoff), beBrave, WhatsApp, filas e follow-up. O agente é o mesmo do WhatsApp — o canal muda, não o cérebro.

## 4. Segurança mínima desta fase
Credenciais só no servidor (cifradas), nunca no widget; widget com token público por loja e limite de pedidos; `store_id` imposto no servidor, nunca vindo do navegador; webhooks assinados; ferramentas com lista fechada e validação de parâmetros; sem dados de pagamento. A auditoria completa fica para a fase final.

## 5. Plano de etapas (11)
1. Auditoria — **concluída** (este documento). 2. Arquitectura e método de instalação — **definido acima**. 3. Conector (tabelas + Edge Function de ligação/teste). 4. Painel de configuração e autenticação. 5. Consulta de dados Magento. 6. RAG híbrido + sincronização. 7. Agente comercial. 8. Carrinho/checkout/pedidos. 9. Widget Hyvä. 10. Relatórios e testes. 11. Integração APPNEXUSPRO/beBrave. Faltam **9 etapas** de implementação.

## 6. O que preciso para validar de verdade
- URL e versão do Magento, se usa Hyvä (e a variante com CSP), e acesso a um ambiente de **testes** (não produção) para validar carrinho/checkout/pedidos.
- Confirmar se o Supabase self-hosted tem a extensão `vector` (pgvector).
- Decidir se o nível C (módulo Composer) é aceitável como instalação única pela vossa equipa técnica, caso a CSP bloqueie o widget.
