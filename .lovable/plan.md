# Plano de Implementação - Correção de Telas Vazias e Botões de Sincronização

O usuário relatou que a tela de "Checkout Health" (provavelmente uma das abas do BI/E-commerce) está zerada e sem opção de atualizar. Além disso, solicitou correções em locais com falta de informações e a adição de botões para atualizar onde estiverem faltando.

## Ações Identificadas

1.  **Checkout Health (AdvancedBIPage e EcommerceUnified)**:
    *   Verificar por que a aba "checkout" pode aparecer zerada.
    *   Adicionar botões de atualização/sincronização caso não existam.
    *   Garantir que os filtros de data afetem corretamente os dados desta aba.

2.  **Botões de Sincronização Globais**:
    *   Adicionar botões de sincronização manual em páginas que dependem de dados externos (Magento/Sheets) e que ainda não possuem.
    *   Padronizar o comportamento de "Atualizar Tudo" ou "Sincronizar" para dar feedback visual claro.

3.  **Refinamento de UI em Hubs**:
    *   Garantir que todas as telas dentro de `HubTabs` tenham acesso fácil a ferramentas de atualização de dados.

## Detalhes Técnicos

### 1. Checkout Health (`src/pages/AdvancedBIPage.tsx`)
*   A aba `checkout` usa o hook `useAbandonedCartsPeriod`.
*   O botão "Sincronizar Magento" no topo do `AdvancedBIPage` (linha 572) já existe, mas pode não estar visível se `embedded` for true (usado no `EcommerceUnified`).
*   **Ajuste**: Garantir que o botão de sincronização seja exibido ou acessível mesmo no modo `embedded` se for a intenção do usuário ter controle granular.

### 2. E-commerce Health (`src/components/EcommerceHealth.tsx`)
*   Adicionar botão de "Atualizar" explícito na barra de filtros caso o usuário sinta falta (atualmente existe um `handleUpdate` mas talvez precise de mais destaque visual).

### 3. Vendas Hub e Operações Hub
*   Verificar `RelatoriosPage.tsx`, `MetasPage.tsx` e `InventoryDashboard.tsx` para consistência de botões de refresh.

## Etapas de Execução

1.  **Modificar `AdvancedBIPage.tsx`**: Adicionar botão de sincronização na aba de Checkout se não houver um global visível.
2.  **Modificar `EcommerceDashboard.tsx`**: Garantir que a sincronização do Magento afete todas as abas e dê feedback.
3.  **Verificar outras telas**: Adicionar botões de "Refresh" ou "Sync" em telas de auditoria que dependem de cache persistente.

---
Vou prosseguir com as edições nos arquivos identificados.
