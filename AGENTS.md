# Architecture rules
- Reuse `edgeErrorMessage` for Magento function failures so tests and synchronization expose server diagnostics consistently without treating failed responses as success.
- Validate legacy Magento operation results with `magentoResultFailure` so simulated tests and warning responses are never displayed as confirmed connections or complete synchronization.
- Load asynchronous intelligence data through TanStack Query hooks, never await during React rendering; this keeps pages synchronous and prevents unresolved promises from reaching the UI.
- Preserve caller-defined group and item types in menu-layout hooks so ordering retains navigation labels, icons and restrictions.
