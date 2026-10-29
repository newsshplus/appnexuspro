#!/usr/bin/env bash
# Snapshot do esquema REAL de produção (rodar NO SERVIDOR, via SSH). Saída: baseline para o repositório.
#   ssh root@vps.nextsolutions.pt 'bash -s' < scripts/snapshot-db.sh > supabase/snapshots/AAAAMMDD_schema_producao.sql
# Só lê (pg_dump --schema-only); não altera nada.
set -euo pipefail
DB_CONTAINER=$(docker ps --format '{{.Names}}' | grep -E 'supabase_spnexuspro.*_db' | head -1)
[ -n "$DB_CONTAINER" ] || { echo "container do banco não encontrado" >&2; exit 1; }
docker exec "$DB_CONTAINER" pg_dump -U postgres -d postgres --schema-only --no-owner --no-privileges \
  --schema=public --exclude-schema='pg_*' --exclude-schema=information_schema
