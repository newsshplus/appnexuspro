# Publica as Edge Functions alteradas no Supabase SELF-HOSTED (PowerShell).
# O servidor lê as funções de <DeployPath>/volumes/functions/<nome>/ e a pasta _shared também precisa ir.
#
# Uso:
#   .\scripts\deploy-functions.ps1                      (usa root@vps.nextsolutions.pt)
#   .\scripts\deploy-functions.ps1 -DeployHost usuario@IP -FunctionsDir /caminho/volumes/functions -Service nome_do_servico
# Requer ssh/scp (já vêm no Windows 10/11) e acesso por chave ou senha ao servidor.
param(
  [string]$DeployHost = "root@vps.nextsolutions.pt",
  [string]$FunctionsDir = "/root/supabase_spnexuspro/docker/volumes/functions",
  [string]$Service = "supabase_spnexuspro_supabase_spnexuspro_functions",
  [string[]]$Functions = @("check-product-links", "magento-sync", "magento-pdv", "whatsapp-send", "whatsapp-webhook", "whatsapp-suggest-reply", "analyze-credit-score", "magento-products", "system-auto-sync")
)

$ErrorActionPreference = "Stop"
$root = Split-Path -Parent $PSScriptRoot
$src = Join-Path $root "supabase/functions"
$remoteFns = $FunctionsDir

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

Write-Host "==> Reiniciando o servico de funcoes ($Service)" -ForegroundColor Cyan
ssh $DeployHost "docker service update --force --detach=false $Service"

Write-Host "Pronto. Confira com .\scripts\testar-funcoes.ps1" -ForegroundColor Green
