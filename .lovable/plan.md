# Plano de Ação - Diagnóstico e Correção da Sincronização de Carrinhos Abandonados (Magento)

O objetivo é investigar por que os carrinhos abandonados do Magento não estão aparecendo no sistema, garantindo que as tabelas `abandoned_carts` e `magento_abandoned_carts` sejam populadas corretamente e que a interface reflita esses dados.

## Análise Técnica
- O sistema possui duas tabelas para carrinhos: `abandoned_carts` (operacional) e `magento_abandoned_carts` (analítica).
- Existem duas Edge Functions principais: `magento-sync` (focada em `abandoned_carts`) e `magento-sync-orders` (que também sincroniza `magento_abandoned_carts`).
- A interface `AbandonedCartsPage` usa o hook `useAbandonedCartsPeriod` com `source: "crm"`, consultando `abandoned_carts`.
- A função `magento-sync` processa "Quotes" ativas e pedidos pendentes/cancelados recentes (48h a 90 dias).

## Etapas de Implementação

### 1. Ajustes nas Edge Functions
- **Resiliência e Logging**: Adicionar logs detalhados em `magento-sync` e `magento-sync-orders` para identificar se a API do Magento está retornando itens mas a filtragem os descarta.
- **Janela de Busca**: Relaxar ou validar os critérios de busca de "Quotes" em `magento-sync`. Atualmente busca apenas as últimas 100 quotes ativas.
- **Normalização de URL**: Garantir que o sufixo `/rest/V1` seja tratado corretamente em todas as chamadas, evitando 404s silenciosos.

### 2. Melhoria no Hook de Dados
- **useAbandonedCartsPeriod**: Garantir que a sincronização entre as duas tabelas (`abandoned_carts` e `magento_abandoned_carts`) não gere confusão visual para o usuário.

### 3. Ajustes na Interface (UI)
- **AbandonedCartsPage**: 
    - Adicionar um log visual ou feedback mais claro durante a sincronização manual.
    - Garantir que o botão "Atualizar Lista" chame o refetch do hook corretamente.
- **DashboardHeader**: Garantir que o "Atualizar Tudo" (que chama `system-auto-sync`) realmente processe os carrinhos abandonados em background.

### 4. Validação
- Testar a chamada direta da Edge Function via painel de diagnóstico (se disponível) ou log de console para confirmar recebimento de dados do Magento.
- Verificar se as permissões de RLS no Supabase permitem que o usuário 'admin' veja todos os registros inseridos pelas funções.

## Detalhes Técnicos
- **Edge Functions**: `magento-sync`, `magento-sync-orders`, `system-auto-sync`.
- **Tabelas**: `public.abandoned_carts`, `public.magento_abandoned_carts`.
- **API Magento**: Endpoints `/V1/carts/search` e `/V1/orders`.
