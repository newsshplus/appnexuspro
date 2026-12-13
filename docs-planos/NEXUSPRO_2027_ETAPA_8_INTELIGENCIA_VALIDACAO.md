# NexusPro 2027 · Etapa 8/8 · Inteligência e validação transversal

## Objectivo

Concluir a camada de dashboards e inteligência do plano NexusPro 2027, usando dados reais e a mesma regra oficial de faturamento do sistema. Esta etapa não cria uma segunda fonte de verdade nem altera os módulos operacionais já implementados.

## Implementação desta etapa

- Substituir os valores demonstrativos do painel `/ai-insights` por consultas reais ao RPC `fn_faturamento_resumo`.
- Utilizar a vista `vw_faturamento_diario` para a evolução diária e agregações por vendedor e canal.
- Permitir seleccionar 7, 30, 60 dias ou mês actual (do primeiro dia do mês até hoje).
- Permitir comparar com o período imediatamente anterior ou com as mesmas datas do ano anterior. Exemplo: 01/12/2026 a 15/12/2026 contra 01/12/2025 a 15/12/2025.
- Apresentar faturamento líquido, pedidos faturados, ticket médio e devoluções.
- Criar leituras automáticas baseadas em regras explícitas e nos resultados efectivamente consultados. Não apresentar percentagens de confiança inventadas nem recomendações que pareçam vir de um modelo quando não foram geradas por IA.
- Manter o acesso condicionado à feature flag `enable_ai_insights`.
- Respeitar RLS e a função oficial de faturamento. A interface não deve ampliar o conjunto de dados visível ao utilizador.
- Ligar o painel ao Nexus Intelligence e ao painel GA4 já existente, sem misturar dados agregados do GA4 com faturamento interno.

## Regras de dados

- Faturamento: utilizar exclusivamente `fn_faturamento_resumo`, que aplica a regra central do NexusPro.
- Evolução, vendedores e canais: utilizar `vw_faturamento_diario`, com as permissões RLS activas.
- Não utilizar valores fixos, amostras inventadas, conversões simuladas ou dados de demonstração como se fossem resultados reais.
- Quando não houver dados, mostrar estado vazio explícito.
- Quando a consulta falhar, apresentar erro e permitir nova tentativa. Não substituir silenciosamente o erro por números zero como se fossem resultados confirmados.

## Validação obrigatória

- Verificar tipos, lint, testes e build.
- Verificar sintaxe e tipos das Edge Functions.
- Confirmar que a PR usa a branch desta etapa e que o SHA validado é o mesmo SHA submetido para merge.
- Só fazer merge com Actions aprovadas e PR mergeable.
- Depois do merge, confirmar as Actions da `main`.
- Não declarar GA4 operacional enquanto os secrets `GA4_SERVICE_ACCOUNT_JSON` e `GA4_PROPERTY_ID` não estiverem configurados e uma consulta real não for confirmada.
- Não declarar deploy das Edge Functions enquanto o workflow de publicação não executar efectivamente os passos de SSH e publicação. A ausência de `DEPLOY_SSH_KEY`, `DEPLOY_KNOWN_HOSTS` ou `DEPLOY_HOST` deixa o deploy pendente.

## Limites

Esta etapa melhora o painel de inteligência comercial com dados internos reais e cria leituras descritivas. Não introduz previsões de machine learning, não altera regras de comissão, não escreve no GA4 e não modifica dados de produção. Qualquer integração externa que dependa de credenciais permanece pendente até à configuração segura dos respectivos secrets.
