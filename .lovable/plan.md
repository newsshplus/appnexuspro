---
title: Supabase Migration and Integration
description: Migrating the application to the new Supabase connected to the project, removing all old references and adapting the code to the existing schema.
---

# Plan - Supabase Migration and Integration

The goal is to move the application away from the old Supabase credentials (in `.env`) and use the new Supabase already connected to the project via Lovable Cloud. This involves removing hardcoded environment variables, updating the Supabase client, and ensuring all database queries match the schema of the new connected database.

## Technical Details

- The current configuration uses `VITE_SUPABASE_URL` and `VITE_SUPABASE_PUBLISHABLE_KEY` from a local `.env` file.
- Lovable Cloud automatically provides Supabase connection details to the build environment. By removing the old `.env` variables, the application will default to the project's connected Supabase.
- I will verify the schema of the connected database and adapt the application's types and queries if there are any discrepancies.

## Proposed Changes

### Configuration and Cleanup
- **Remove old credentials**: Delete the `.env` file containing the old Supabase URL and keys.
- **Update Supabase Client**: Modify `src/integrations/supabase/client.ts` to ensure it uses the environment variables provided by the Lovable platform.

### Code Adaptation
- **Revise Edge Function Calls**: Update `src/pages/AdminPage.tsx`, `src/pages/ConfiguracoesPage.tsx`, `src/pages/RelatoriosPage.tsx`, and `src/pages/WarRoomPage.tsx` to ensure they use the correct URL for Edge Functions on the new project.
- **Audit Database Queries**: Review all usage of `supabase.from(...)` to ensure they align with the tables existing in the new database.
- **Update Types**: Regenerate or update `src/integrations/supabase/types.ts` if the new schema differs significantly.

### Verification
- **Test Authentication**: Verify that login, sessions, and roles (from the `user_roles` table) work correctly with the new database.
- **Test Data Access**: Ensure reading and writing to core tables like `abandoned_carts`, `activity_logs`, etc., functions as expected.
- **Test Storage**: If the app uses Supabase Storage, verify bucket access and file uploads/downloads.
