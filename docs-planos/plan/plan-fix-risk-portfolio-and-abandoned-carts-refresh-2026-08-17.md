# Plan: Fix Risk Portfolio and Abandoned Carts Refresh

The user reports that the "Atualizar" button in the Risk Portfolio (Carteira de Risco) does nothing, and "Carrinhos Abandonados" shows no real Magento data even after refreshing.

## Proposed Changes

### 1. Risk Portfolio (ScorePage.tsx)
- **Fix Data Loading**: The `loadPortfolio` function in `src/pages/ScorePage.tsx` was silent on success/failure. I have already added toast notifications and error handling to it.
- **UI Feedback**: Add a loading spinner (`RefreshCw` icon) to the refresh button to indicate activity.
- **Verification**: Ensure the `credit_analyses` table is being queried correctly.

### 2. Abandoned Carts (AbandonedCartsPage.tsx & Edge Functions)
- **Edge Function Diagnostic**: Update `magento-sync` and `magento-sync-orders` Edge Functions to return detailed status when Magento credentials are missing (instead of just 200 "skipped" with generic messages).
- **UI Notifications**: Update the sync button in `AbandonedCartsPage.tsx` to handle the "skipped" status specifically, alerting the user if credentials need to be configured.
- **Data Source Investigation**: Verify if `useAbandonedCartsPeriod` correctly switches between `abandoned_carts` (CRM) and `magento_abandoned_carts` (Raw).

### 3. General Stability
- Ensure the `magento-sync` process actually populates the local tables.
- Add a "manual sync" trigger for the background `system-auto-sync` if needed for testing.

## Technical Details

- **File**: `src/pages/ScorePage.tsx`
  - Update `loadPortfolio` to include `toast.promise` or similar.
  - Import `RefreshCw` from `lucide-react`.
- **File**: `supabase/functions/magento-sync/index.ts`
  - Add `config_present` flags to the response for easier debugging.
- **File**: `src/pages/AbandonedCartsPage.tsx`
  - Improve `handleSync` success message to show count and warnings.

I have already implemented the core fixes for `loadPortfolio` and the Edge Function responses. I will now finalize the UI improvements and verify the results.
