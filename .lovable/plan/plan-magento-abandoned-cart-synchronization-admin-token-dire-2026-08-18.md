# Plan - Magento Abandoned Cart Synchronization (Admin Token & Direct API)

Refactor the Magento abandoned cart synchronization to use Admin Token authentication (username/password) and direct REST API endpoints as requested, while maintaining professional UI standards and detailed feedback.

## User Review Required

> [!IMPORTANT]
> - The sync will now require Magento Admin credentials (username/password) instead of just an Integration Token.
> - We will use the direct `/rest/V1/carts/search` endpoint with strict filtering for active carts with items.
> - The interface in "Conta > Integração E-commerce" will be updated to include fields for Magento Admin User and Password.

## Proposed Changes

### Backend (Edge Functions)

#### 1. `supabase/functions/magento-sync/index.ts`
- **Authentication**: Update to fetch a fresh admin token using `/rest/V1/integration/admin/token` before each sync.
- **Cart Search**: Implement direct call to `/rest/V1/carts/search` with the requested search criteria:
    - `is_active = 1`
    - `items_count > 0`
- **Processing**:
    - Iterate through items, capturing customer details and product lists (name, sku, price, qty).
    - Skip carts where `customer_email` is null.
    - Persist results to `abandoned_carts` table.
- **Resilience**: Maintain the fallback logic to also sync recent/canceled orders to ensure maximum visibility of potential sales.

### Frontend (User Interface)

#### 2. `src/pages/EcommerceIntegracaoPage.tsx`
- Add Input fields for `Magento Admin User` and `Magento Admin Password`.
- Update the "Save" logic to store these new credentials in `system_settings`.
- Ensure the "Test Connection" button validates these credentials using the `ecommerce-sync` Edge Function.

#### 3. `src/pages/AbandonedCartsPage.tsx`
- Enhance the "Sincronizar Agora" button feedback.
- Ensure the table displays:
    - Customer Name and Email.
    - Total Value and Date.
    - A clear list of abandoned items (name, SKU, qty).

### Database (System Settings)

#### 4. `system_settings`
- Ensure `magento_username` and `magento_password` are properly supported and read by all relevant functions.

## Technical Details

- **Magento API Endpoint**: `POST /rest/V1/integration/admin/token` for auth.
- **Magento API Endpoint**: `GET /rest/V1/carts/search` with `searchCriteria`.
- **Concurrency**: Maintain the current pool-based processing (6 workers) to avoid worker resource limits (Error 546).
- **Data Integrity**: Use `.upsert()` with `magento_quote_id` as conflict target to avoid duplicates.

## Verification Plan

1. **Unit Test**: Invoke `magento-sync` Edge Function manually via `supabase` tool to verify successful token acquisition and cart fetching.
2. **Visual Check**: Open the "Abandonados" page and trigger a sync, verifying that real data (customer info + products) appears in the list.
3. **Configuration Check**: Verify that saving Magento Admin credentials in the Integration page persists correctly and is used by the sync function.
