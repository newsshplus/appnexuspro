# Diagnóstico: mostra o status REAL das funções (o painel só exibe "non-2xx").
# Uso:  .\scripts\testar-funcoes.ps1 -Url https://sbnexuspro.nextsolutions.pt -AnonKey SUA_ANON_KEY
param(
  [string]$Url = "https://sbnexuspro.nextsolutions.pt",
  [Parameter(Mandatory = $true)][string]$AnonKey
)

$headers = @{ "apikey" = $AnonKey; "Authorization" = "Bearer $AnonKey"; "Content-Type" = "application/json" }

foreach ($fn in @("check-product-links", "magento-sync", "magento-pdv", "whatsapp-send")) {
  Write-Host "`n=== $fn" -ForegroundColor Cyan
  try {
    $r = Invoke-WebRequest -Method Post -Uri "$Url/functions/v1/$fn" -Headers $headers -Body '{"action":"diagnose","urls":[]}' -UseBasicParsing
    Write-Host "HTTP $($r.StatusCode): $($r.Content.Substring(0, [Math]::Min(300, $r.Content.Length)))"
  } catch {
    $resp = $_.Exception.Response
    $code = if ($resp) { [int]$resp.StatusCode } else { "sem resposta" }
    $body = ""
    if ($resp) { $body = (New-Object System.IO.StreamReader($resp.GetResponseStream())).ReadToEnd() }
    Write-Host "HTTP ${code}: $($body.Substring(0, [Math]::Min(300, $body.Length)))" -ForegroundColor Yellow
  }
}

Write-Host @"

Como ler:
- 500 "could not find an appropriate entrypoint" ou erro de módulo -> a pasta _shared não foi enviada: rode o deploy-functions.ps1.
- 401 com 'Sessão inválida'      -> função NOVA publicada (correto: ela exige login de usuário).
- 401 com 'Invalid JWT'          -> função publicada COM verify_jwt ligado: use --no-verify-jwt no deploy.
- 404 / NOT_FOUND                -> função não publicada.
- 500/502/504/546                -> erro/tempo dentro da função: veja os logs em Supabase > Edge Functions > Logs.
"@
