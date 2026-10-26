#!/usr/bin/env bash
# Publica a função analyze-credit-score no servidor, pedindo a senha SSH uma única vez.
# Uso (Git Bash, na raiz do projeto):  bash scripts/deploy-score.sh
set -euo pipefail

HOST="${DEPLOY_HOST:-root@vps.nextsolutions.pt}"
DIR="${DEPLOY_FUNCTIONS_DIR:-/root/supabase_spnexuspro/docker/volumes/functions}"
SERVICE="${DEPLOY_SERVICE:-supabase_spnexuspro_supabase_spnexuspro_functions}"

cd "$(dirname "$0")/../supabase/functions"

tar czf - analyze-credit-score _shared | ssh "$HOST" "
  set -e
  mkdir -p '$DIR'
  tar xzf - -C '$DIR'
  chmod -R u+rwX,go+rX '$DIR/analyze-credit-score' '$DIR/_shared'
  echo -n 'Versão nova no servidor (deve ser maior que 0): '
  grep -c buildMandatoryRules '$DIR/analyze-credit-score/index.ts' || true
  docker service update --force --detach=false '$SERVICE' > /dev/null
  echo 'Função publicada e serviço reiniciado.'
"
