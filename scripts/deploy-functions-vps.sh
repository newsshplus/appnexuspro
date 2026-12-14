#!/usr/bin/env bash
# Atualiza as Edge Functions do NexusPro no Supabase auto-hospedado (VPS).
# Uso (na VPS, como root):  bash deploy-functions-vps.sh
# Não altera a pasta "main" (roteador). Faz backup antes de copiar.
set -euo pipefail
F=/root/supabase_spnexuspro/docker/volumes/functions
SRC=/root/nexus_src
SERVICE=supabase_spnexuspro_supabase_spnexuspro_functions

cp -a "$F" "${F}_backup_$(date +%Y%m%d_%H%M)"
if [ -d "$SRC/.git" ]; then git -C "$SRC" pull --ff-only; else git clone --depth 1 https://github.com/newsshplus/appnexuspro.git "$SRC"; fi
rsync -a --exclude 'main' "$SRC/supabase/functions/" "$F/"
docker service update --force "$SERVICE"
echo "OK: funções atualizadas."
