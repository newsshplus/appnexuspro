# Plano de Correção: Sincronização Magento e Módulos BI

O usuário reportou falhas na sincronização com Magento, afetando carrinhos abandonados, cupons, RFM e análise de produtos. A investigação revelou que as funções de borda estão configuradas corretamente em teoria, mas o fluxo de dados entre o Magento e o banco de dados local precisa de ajustes na normalização de URLs, tratamento de permissões de tokens e consistência de mapeamento.

## 1. Ajustes Técnicos em Edge Functions

### `magento-products`
- **Problema**: Tokens de integração às vezes falham com 401/403 se não tiverem ACL `Magento_Catalog::products`.
- **Solução**: Garantir que o fallback para token de admin (usando username/password) esteja robusto e que a URL do Magento sempre termine em `/rest`.
- **Mapeamento**: Validar se o campo `stock` está sendo extraído corretamente para o `magento_inventory`.

### `magento-sync` (Carrinhos Abandonados)
- **Problema**: Filtros de data rígidos (ex: `twoDaysAgo`) podem estar ocultando dados reais em ambientes de teste ou produções com baixo volume recente.
- **Solução**: Flexibilizar temporariamente os filtros de sincronização para garantir que dados históricos apareçam durante a validação. Melhorar o tratamento de erros ao buscar endereços de visitantes.

### `magento-sync-orders` (Cupons, RFM, BI)
- **Problema**: O processamento em lotes pode falhar se o Magento retornar formatos inesperados ou se o banco de dados tiver restrições de unicidade.
- **Solução**: Adicionar logs detalhados de cada etapa (Cupons, Termos de Busca, Carrinhos) e garantir que o `onConflict` nas tabelas de agregação (`magento_product_reports`, `magento_coupons_usage`) funcione corretamente.

## 2. Ajustes na Interface (Frontend)

### Carrinhos Abandonados (`AbandonedCartsPage.tsx`)
- **Problema**: A tela pode exibir "Nenhum carrinho encontrado" devido a filtros de UI que não batem com os dados sincronizados (ex: filtro de `activeTab` vs `source_type`).
- **Solução**: Sincronizar as abas da interface com os tipos de dados reais vindos do Magento (`quote` vs `order`).

### Análise de Produtos (`ProductAnalysis.tsx`)
- **Problema**: A análise de produtos consome dados de várias tabelas (`fiscal_items`, `google_feed_products`, `purchases`, `sales`). Se uma delas estiver vazia ou com SKUs desalinhados, a análise falha.
- **Solução**: Adicionar indicadores de "Status de Dados" para cada fonte, permitindo que o usuário veja onde está o gargalo (ex: "Feed carregado, mas compras (China) sem dados").

## 3. Verificação de Configurações
- Validar as credenciais no banco (`system_settings`) para garantir que o `magento_access_token` é válido.
- Garantir que a URL do Magento não contém espaços ou barras duplas no final.

---

### Detalhes Técnicos para Implementação

- **Edge Functions**: Atualizar `magento-products` e `magento-sync` para normalizar URLs globalmente usando um utilitário compartilhado.
- **Database**: Verificar se as tabelas `magento_inventory` e `magento_abandoned_carts` possuem os índices necessários.
- **Auto-Sync**: Garantir que o `AutoSystemSync` dispare os gatilhos corretos após a sincronização manual.
