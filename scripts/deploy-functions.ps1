# Publica no Supabase as Edge Functions alteradas (PowerShell).
# Uso:  .\scripts\deploy-functions.ps1 -ProjectRef SEU_PROJECT_REF
# O project-ref está em Supabase > Project Settings > General (ex.: abcdefghijklmno).
param(
  [Parameter(Mandatory = $true)][string]$ProjectRef
)

$ErrorActionPreference = "Stop"

if (-not (Get-Command supabase -ErrorAction SilentlyContinue)) {
  Write-Host "Supabase CLI não encontrado. Instale com:  npm i -g supabase   (ou: scoop install supabase)" -ForegroundColor Yellow
  exit 1
}

# Faça login uma vez:  supabase login
# Estas funções precisam de --no-verify-jwt (o painel e a Evolution as chamam; elas validam o acesso por dentro).
$functions = @(
  "check-product-links",
  "magento-sync",
  "magento-pdv",
  "whatsapp-send",
  "whatsapp-webhook"
)

foreach ($fn in $functions) {
  Write-Host "==> Publicando $fn" -ForegroundColor Cyan
  supabase functions deploy $fn --project-ref $ProjectRef --no-verify-jwt
  if ($LASTEXITCODE -ne 0) { Write-Host "Falhou: $fn" -ForegroundColor Red; exit $LASTEXITCODE }
}

Write-Host "Pronto. Teste com .\scripts\testar-funcoes.ps1" -ForegroundColor Green
