# Architecture rules
- Reuse `edgeErrorMessage` for Magento function failures so tests and synchronization expose server diagnostics consistently without treating failed responses as success.