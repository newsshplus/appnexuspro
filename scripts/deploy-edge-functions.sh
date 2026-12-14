#!/usr/bin/env bash
# =============================================================================
# Deploy das Edge Functions na instância self-hosted do Supabase.
#
# O edge-runtime do Supabase self-hosted carrega as funções de
#   <SUPABASE_VOLUMES>/volumes/functions/<nome>/index.ts
# Se o diretório existir sem um entrypoint reconhecível, o container responde
#   HTTP 500  InvalidWorkerCreation: ... could not find an appropriate entrypoint
# que é exatamente o sintoma observado em https://sbnexuspro.nextsolutions.pt
#
# Uso (local):
#   DEPLOY_HOST=user@server DEPLOY_PATH=/opt/supabase bash scripts/deploy-edge-functions.sh
#   bash scripts/deploy-edge-functions.sh magento-order-details catalog-ai
#
# Variáveis de ambiente:
#   DEPLOY_HOST    (obrigatório) usuário@host do servidor
#   DEPLOY_PATH    caminho do docker-compose do Supabase (default: /opt/supabase)
#   FUNCTIONS_DIR  caminho local das funções  (default: supabase/functions)
#   DRY_RUN=1      apenas mostra o que seria enviado
# =============================================================================
set -euo pipefail

REPO_ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
FUNCTIONS_DIR="${FUNCTIONS_DIR:-$REPO_ROOT/supabase/functions}"
DEPLOY_PATH="${DEPLOY_PATH:-/opt/supabase}"

if [[ -z "${DEPLOY_HOST:-}" ]]; then
  echo "ERRO: defina DEPLOY_HOST=user@host" >&2
  exit 1
fi

# Funções compartilhadas (_shared) não são entrypoints — não devem ser enviadas.
is_deployable() {
  [[ -d "$1" ]] && [[ "$(basename "$1")" != "_shared" ]] && [[ -f "$1/index.ts" ]]
}

# Sem argumentos = todas as funções deployáveis.
if [[ $# -gt 0 ]]; then
  TARGETS=()
  for fn in "$@"; do
    if is_deployable "$FUNCTIONS_DIR/$fn"; then
      TARGETS+=("$fn")
    else
      echo "AVISO: ignorando '$fn' (sem index.ts ou inexistente)" >&2
    fi
  done
else
  TARGETS=()
  while IFS= read -r dir; do
    if is_deployable "$dir"; then TARGETS+=("$(basename "$dir")"); fi
  done < <(find "$FUNCTIONS_DIR" -mindepth 1 -maxdepth 1 -type d | sort)
fi

if [[ ${#TARGETS[@]} -eq 0 ]]; then
  echo "ERRO: nenhuma função deployável encontrada em $FUNCTIONS_DIR" >&2
  exit 1
fi

echo "==> Funções a publicar (${#TARGETS[@]}): ${TARGETS[*]}"

remote_prepare() {
  ssh "$DEPLOY_HOST" "mkdir -p '$DEPLOY_PATH/volumes/functions'"
}

sync_one() {
  local fn="$1"
  local src="$FUNCTIONS_DIR/$fn"
  local remote="$DEPLOY_PATH/volumes/functions/$fn"

  echo "  -> $fn"
  # --delete mantém o diretório remoto igual ao local (sem entrypoint órfão).
  rsync -az --delete \
    --exclude '.env' \
    "$src/" "$DEPLOY_HOST:$remote/"
}

restart_runtime() {
  echo "==> Reiniciando o edge-runtime"
  # Instalações self-hosted podem estar em Docker Compose OU em Docker Swarm.
  # `docker compose restart` não existe no Swarm, então detecta o modo.
  ssh "$DEPLOY_HOST" "cd '$DEPLOY_PATH' && {
    if docker info --format '{{.Swarm.LocalNodeState}}' 2>/dev/null | grep -q active; then
      echo 'modo: Docker Swarm'
      docker service update --force --detach=false edge-runtime
    else
      echo 'modo: Docker Compose'
      docker compose restart edge-runtime
    fi
  }"
}

verify() {
  local base="${SUPABASE_URL:-https://sbnexuspro.nextsolutions.pt}"
  local key="${SUPABASE_ANON_KEY:-}"
  local failed=0
  echo "==> Verificando Functions em $base"
  for fn in "${TARGETS[@]}]"; do
    local status body_file
    body_file="$(mktemp)"
    if ! status=$(curl -sS -o "$body_file" -w '%{http_code}' \
      --connect-timeout 10 --max-time 30 \
      -X POST "$base/functions/v1/$fn" \
      -H "apikey: ${key:-x}" \
      -H "Authorization: Bearer ${key:-x}" \
      -H 'Content-Type: application/json' \
      -d '{}'); then
      status="000"
    fi
    if [[ "$status" == "500" ]] && grep -q "appropriate entrypoint" "$body_file" 2>/dev/null; then
      printf '  [FALHA]  %-30s entrypoint não encontrado\n' "$fn"
      failed=1
    elif [[ "$status" =~ ^(2|4) ]]; then
      printf '  [OK]     %-30s HTTP %s (função respondeu)\n' "$fn" "$status"
    else
      printf '  [FALHA]  %-30s HTTP %s\n' "$fn" "$status"
      failed=1
    fi
    rm -f "$body_file"
  done
  if [[ "$failed" -ne 0 ]]; then
    echo "ERRO: uma ou mais Functions não passaram na verificação pós-deploy." >&2
    return 1
  fi
}

if [[ "${DRY_RUN:-0}" == "1" ]]; then
  echo "(DRY_RUN) Não será enviado nada ao servidor."
  exit 0
fi

echo "==> Preparando diretório remoto"
remote_prepare

# _shared não é função, mas as funções importam "../_shared/*.ts". Sem enviá-la, funções novas
# (auth.ts, phone.ts, ai-route.ts) quebram com erro de módulo e o painel mostra "non-2xx".
echo "  -> _shared"
rsync -az "$FUNCTIONS_DIR/_shared/" "$DEPLOY_HOST:$DEPLOY_PATH/volumes/functions/_shared/"

echo "==> Enviando funções"
for fn in "${TARGETS[@]}"; do
  sync_one "$fn"
done

restart_runtime
verify

echo "==> Concluído"
