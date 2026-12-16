# Architecture rules
- Reuse `edgeErrorMessage` for Magento function failures so tests and synchronization expose server diagnostics consistently without treating failed responses as success.
- Request one Magento orders page-batch per invocation in interactive synchronization to reduce execution pressure; continue using the returned cursor and never mark timeouts or skipped work as confirmed success.
- Share gold action colors across light and dark themes; use semantic shadow tokens with light-surface intensity and override named surfaces to keep light screens readable.
- Validate legacy Magento operation results with `magentoResultFailure` so simulated tests and warning responses are never displayed as confirmed connections or complete synchronization.
- Load asynchronous intelligence data through TanStack Query hooks, never await during React rendering; this keeps pages synchronous and prevents unresolved promises from reaching the UI.
- Preserve caller-defined group and item types in menu-layout hooks so ordering retains navigation labels, icons and restrictions.
- Keep a per-user local cache of menu layout as a fallback when `user_menu_preferences` is not installed; use `isMissingSchemaError` for PGRST205 and resume remote persistence on the next successful write.
- Read telephony lists through their RLS-scoped tables, use `edgeErrorMessage` for telephony function actions, and show the setup state instead of repeating generic errors when the telephony schema is absent.
