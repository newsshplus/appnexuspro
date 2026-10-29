# Publica as Edge Functions no Supabase SELF-HOSTED (PowerShell).
# Empacota supabase/functions (inclui _shared), envia UMA vez por scp e reinicia o serviço de funções.
#
# Uso:
#   .\scripts\deploy-functions.ps1                          # todas as funções (padrão)
#   .\scripts\deploy-functions.ps1 -Only magento-pdv,whatsapp-send
#   .\scripts\deploy-functions.ps1 -DeployHost root@vps.nextsolutions.pt
# Dica: configure chave SSH (ssh-keygen + ssh-copy-id) para não digitar a senha a cada comando.
param(
  [string]$DeployHost = "root@vps.nextsolutions.pt",
  [string]$FunctionsDir = "/root/supabase_spnexuspro/docker/volumes/functions",
  [string]$Service = "supabase_spnexuspro_supabase_spnexuspro_functions",
  [string[]]$Only = @()
)

$ErrorActionPreference = "Stop"
$root = Split-Path -Parent $PSScriptRoot
$src = Join-Path $root "supabase/functions"
if (-not (Get-Command tar -ErrorAction SilentlyContinue)) { throw "tar não encontrado (Windows 10/11 já inclui)." }

# Seleção: _shared sempre vai; funções = todas com index.ts ou as indicadas em -Only
$names = @("_shared")
if ($Only.Count -gt 0) {
  foreach ($f in $Only) {
    if (-not (Test-Path (Join-Path $src "$f/index.ts"))) { throw "Função não encontrada: $f" }
    $names += $f
  }
} else {
  $names += (Get-ChildItem $src -Directory | Where-Object { $_.Name -ne "_shared" -and (Test-Path (Join-Path $_.FullName "index.ts")) } | ForEach-Object { $_.Name })
}
Write-Host "==> Funções ($($names.Count - 1)): $($names[1..($names.Count-1)] -join ', ')" -ForegroundColor Cyan

$pkg = Join-Path ([System.IO.Path]::GetTempPath()) "functions-deploy.tar.gz"
if (Test-Path $pkg) { Remove-Item $pkg -Force }
tar -czf $pkg -C $src @names
if ($LASTEXITCODE -ne 0) { throw "Falha ao empacotar." }

Write-Host "==> Enviando pacote ($([math]::Round((Get-Item $pkg).Length/1KB)) KB)" -ForegroundColor Cyan
scp $pkg "${DeployHost}:/tmp/functions-deploy.tar.gz"
if ($LASTEXITCODE -ne 0) { throw "Falha no scp." }

Write-Host "==> Extraindo e reiniciando $Service" -ForegroundColor Cyan
# _shared é substituída por inteiro; as funções enviadas também (sem sobras de arquivos antigos).
$remote = "set -e; mkdir -p '$FunctionsDir'; cd '$FunctionsDir'; rm -rf _shared; tar -xzf /tmp/functions-deploy.tar.gz; rm -f /tmp/functions-deploy.tar.gz; docker service update --force --detach=false $Service"
ssh $DeployHost $remote
if ($LASTEXITCODE -ne 0) { throw "Falha ao extrair/reiniciar." }

Write-Host "Pronto. Valide com .\scripts\testar-seguranca.ps1 e .\scripts\testar-funcoes.ps1" -ForegroundColor Green
