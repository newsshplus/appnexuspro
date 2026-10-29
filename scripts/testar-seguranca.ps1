# Testes de segurança pós-implantação (somente leitura; não altera dados).
# Uso:  .\scripts\testar-seguranca.ps1 -AnonKey SUA_ANON_KEY -AllowedOrigin https://app.suaempresa.com
param(
  [string]$Url = "https://sbnexuspro.nextsolutions.pt",
  [Parameter(Mandatory = $true)][string]$AnonKey,
  [string]$AllowedOrigin = ""
)

$ok = 0; $fail = 0
function Result($name, $pass, $detail) {
  if ($pass) { $script:ok++; Write-Host "[OK]    $name" -ForegroundColor Green }
  else { $script:fail++; Write-Host "[FALHA] $name -> $detail" -ForegroundColor Red }
}
function Call($method, $uri, $headers, $body = $null) {
  try {
    $r = Invoke-WebRequest -Method $method -Uri $uri -Headers $headers -Body $body -UseBasicParsing -ContentType "application/json"
    return @{ status = [int]$r.StatusCode; body = $r.Content; headers = $r.Headers }
  } catch {
    $resp = $_.Exception.Response
    $b = ""
    if ($resp) { try { $b = (New-Object System.IO.StreamReader($resp.GetResponseStream())).ReadToEnd() } catch {} }
    return @{ status = $(if ($resp) { [int]$resp.StatusCode } else { 0 }); body = $b; headers = $(if ($resp) { $resp.Headers } else { @{} }) }
  }
}

$anon = @{ apikey = $AnonKey; Authorization = "Bearer $AnonKey" }

Write-Host "`n== 1. Funções exigem login (chave anônima NÃO pode executar)" -ForegroundColor Cyan
foreach ($fn in @("magento-sync", "magento-pdv", "whatsapp-send", "analyze-credit-score", "create-user", "validate-admin-pin", "magento-proxy")) {
  $r = Call "POST" "$Url/functions/v1/$fn" $anon "{}"
  Result "$fn recusa anon" (@(401, 403) -contains $r.status) "HTTP $($r.status): $($r.body.Substring(0, [Math]::Min(120, $r.body.Length)))"
}

Write-Host "`n== 2. CORS não libera origem estranha" -ForegroundColor Cyan
$evil = @{ apikey = $AnonKey; Origin = "https://site-malicioso.example"; "Access-Control-Request-Method" = "POST" }
$r = Call "OPTIONS" "$Url/functions/v1/magento-sync" $evil
$acao = "$($r.headers['Access-Control-Allow-Origin'])"
Result "preflight de origem estranha não recebe '*' nem a própria origem" ($acao -ne "*" -and $acao -ne "https://site-malicioso.example") "ACAO=$acao"
if ($AllowedOrigin) {
  $good = @{ apikey = $AnonKey; Origin = $AllowedOrigin; "Access-Control-Request-Method" = "POST" }
  $r2 = Call "OPTIONS" "$Url/functions/v1/magento-sync" $good
  Result "preflight da origem oficial é aceito" ("$($r2.headers['Access-Control-Allow-Origin'])" -eq $AllowedOrigin) "ACAO=$($r2.headers['Access-Control-Allow-Origin'])"
}

Write-Host "`n== 3. Banco: chave anônima não lê nem escreve dados" -ForegroundColor Cyan
foreach ($t in @("system_settings", "sales_orders", "user_roles", "seller_goals", "whatsapp_messages", "whatsapp_inboxes", "whatsapp_inbox_secrets", "pdv_admin_pin", "pdv_release_tokens", "ai_tokens", "profiles")) {
  $r = Call "GET" "$Url/rest/v1/$t`?select=*&limit=1" $anon
  $empty = ($r.body.Trim() -eq "[]")
  Result "$t sem leitura anônima" ((@(401, 403, 404) -contains $r.status) -or ($r.status -eq 200 -and $empty)) "HTTP $($r.status): $($r.body.Substring(0, [Math]::Min(100, $r.body.Length)))"
}
$w = Call "POST" "$Url/rest/v1/system_settings" ($anon + @{ Prefer = "return=minimal" }) '{"key":"__teste_anon__","value":"x"}'
Result "system_settings sem escrita anônima" (@(401, 403) -contains $w.status) "HTTP $($w.status)"

Write-Host "`nResumo: $ok OK, $fail falha(s)." -ForegroundColor $(if ($fail -eq 0) { "Green" } else { "Yellow" })
Write-Host "Obs.: os testes com usuário logado (vendedor não lê chaves; admin sim) são manuais - veja docs-planos/SEGURANCA_FASE1.md." 
