# Define variáveis de ambiente (segredos) no serviço de funções do Supabase self-hosted.
# Os valores são pedidos no terminal (não ficam no histórico do PowerShell) e enviados por SSH.
# Deixe em branco o que NÃO quiser alterar. O serviço é reiniciado uma única vez.
#
# Uso:  .\scripts\set-function-secrets.ps1
param(
  [string]$DeployHost = "root@vps.nextsolutions.pt",
  [string]$Service = "supabase_spnexuspro_supabase_spnexuspro_functions"
)

$names = @(
  @{ n = "ALLOWED_ORIGIN";        d = "Domínio(s) oficial(is) do app, ex.: https://app.suaempresa.com (vários separados por vírgula)"; secret = $false },
  @{ n = "GROQ_API_KEY";          d = "Chave Groq";            secret = $true },
  @{ n = "GROK_API_KEY";          d = "Chave xAI/Grok";        secret = $true },
  @{ n = "OPENAI_API_KEY";        d = "Chave OpenAI";          secret = $true },
  @{ n = "GEMINI_API_KEY";        d = "Chave Gemini";          secret = $true },
  @{ n = "OPENROUTER_KEY";        d = "Chave OpenRouter";      secret = $true },
  @{ n = "NINEROUTER_KEY";        d = "Chave 9Router";         secret = $true },
  @{ n = "MAGENTO_ACCESS_TOKEN";  d = "Token de integração do Magento"; secret = $true },
  @{ n = "MAGENTO_USERNAME";      d = "Usuário admin do Magento";       secret = $false },
  @{ n = "MAGENTO_PASSWORD";      d = "Senha admin do Magento";         secret = $true },
  @{ n = "MAGENTO_CONSUMER_KEY";  d = "Consumer key do Magento";        secret = $true },
  @{ n = "MAGENTO_CONSUMER_SECRET"; d = "Consumer secret do Magento";   secret = $true },
  @{ n = "EVOLUTION_API_KEY";     d = "Chave global da Evolution API (alertas de câmbio)"; secret = $true }
)

$envArgs = @()
foreach ($item in $names) {
  if ($item.secret) {
    $sec = Read-Host -AsSecureString "$($item.n) - $($item.d)"
    $val = [System.Net.NetworkCredential]::new("", $sec).Password
  } else {
    $val = Read-Host "$($item.n) - $($item.d)"
  }
  if ($val) {
    $esc = $val.Replace("'", "'\''")
    $envArgs += "--env-add '$($item.n)=$esc'"
  }
}

if ($envArgs.Count -eq 0) { Write-Host "Nada a alterar."; exit 0 }
Write-Host "==> Aplicando $($envArgs.Count) variável(is) em $Service (o serviço reinicia)" -ForegroundColor Cyan
ssh $DeployHost "docker service update $($envArgs -join ' ') --detach=false $Service"
if ($LASTEXITCODE -ne 0) { throw "Falha ao aplicar as variáveis." }
Write-Host "Pronto. Confirme com: docker service inspect $Service --format '{{json .Spec.TaskTemplate.ContainerSpec.Env}}'" -ForegroundColor Green
