# Publica as Edge Functions alteradas no Supabase SELF-HOSTED (PowerShell).
# O servidor lê as funções de <DeployPath>/volumes/functions/<nome>/ e a pasta _shared também precisa ir.
#
# Uso:
#   .\scripts\deploy-functions.ps1                      (usa root@vps.nextsolutions.pt)
#   .\scripts\deploy-functions.ps1 -DeployHost usuario@IP -DeployPath /opt/supabase
# Requer ssh/scp (já vêm no Windows 10/11) e acesso por chave ou senha ao servidor.
param(
  [string]$DeployHost = "root@vps.nextsolutions.pt",
  [string]$DeployPath = "/opt/supabase",
  [string[]]$Functions = @("check-product-links", "magento-sync", "magento-pdv", "whatsapp-send", "whatsapp-webhook", "whatsapp-suggest-reply", "analyze-credit-score")
)

$ErrorActionPreference = "Stop"
$root = Split-Path -Parent $PSScriptRoot
$src = Join-Path $root "supabase/functions"
$remoteFns = "$DeployPath/volumes/functions"

ssh $DeployHost "mkdir -p '$remoteFns'"

Write-Host "==> _shared" -ForegroundColor Cyan
ssh $DeployHost "rm -rf '$remoteFns/_shared'"
scp -r (Join-Path $src "_shared") "${DeployHost}:$remoteFns/"

foreach ($fn in $Functions) {
  $dir = Join-Path $src $fn
  if (-not (Test-Path (Join-Path $dir "index.ts"))) { Write-Host "Ignorando $fn (sem index.ts)" -ForegroundColor Yellow; continue }
  Write-Host "==> $fn" -ForegroundColor Cyan
  ssh $DeployHost "rm -rf '$remoteFns/$fn'"
  scp -r $dir "${DeployHost}:$remoteFns/"
}

Write-Host "==> Reiniciando o edge-runtime" -ForegroundColor Cyan
ssh $DeployHost "cd '$DeployPath' && if docker info --format '{{.Swarm.LocalNodeState}}' 2>/dev/null | grep -q active; then docker service update --force --detach=false edge-runtime; else docker compose restart edge-runtime; fi"

Write-Host "Pronto. Confira com .\scripts\testar-funcoes.ps1" -ForegroundColor Green
