# Plan - Import Sellers and Sectors to Users Screen

Import sellers and sectors automatically from `sales_orders` to the Users management screen in the Admin panel.

## Proposed Changes

### Database & Backend
- No database changes required as `seller_categories` and `seller_assignments` tables already exist.

### Admin Screen (`src/pages/AdminPage.tsx`)
- Add `syncingSellers` and `syncingCategories` states to track loading status.
- Implement `handleSyncSellersFromOrders`:
    - Fetch all distinct `vendedora` values from `sales_orders`.
    - Compare with existing `activeSellers` (local state) and trigger a refresh.
    - *Note: Since `activeSellers` is already loaded from `sales_orders` on mount, I will add a manual refresh button to trigger this logic again.*
- Implement `handleSyncCategoriesFromOrders`:
    - Fetch all distinct `canal` (sector/channel) values from `sales_orders`.
    - Compare with existing `seller_categories` in the database.
    - Insert any missing sectors into the `seller_categories` table.
- Update the UI in the **Users** tab:
    - Add a "Sync Sectors" button in the "Setores / Categorias" card.
    - Add a "Refresh Sellers" button near the "Nome do Vendedor" dropdown in the "Criar Novo Usuário" section.

## Verification Plan
- Verify that the "Sync Sectors" button appears in the Admin > Users tab.
- Click the button and check if new sectors (from `sales_orders.canal`) are added to the list.
- Verify that the "Refresh Sellers" button updates the list of available sellers in the creation form.
