# Script para iniciar ambiente local completo
Write-Host "=== Iniciando NexusPro Local ===" -ForegroundColor Green

# 1. Verificar PostgreSQL
Write-Host "Verificando PostgreSQL..." -ForegroundColor Yellow
$pgStatus = & "C:\Users\Nivaldo\pg16\pgsql\bin\pg_ctl.exe" -D "C:\Users\Nivaldo\pg16\pgsql\data" status 2>&1
if ($LASTEXITCODE -ne 0) {
    Write-Host "Iniciando PostgreSQL..." -ForegroundColor Yellow
    & "C:\Users\Nivaldo\pg16\pgsql\bin\pg_ctl.exe" -D "C:\Users\Nivaldo\pg16\pgsql\data" -l logfile start
    Start-Sleep -Seconds 3
}

# 2. Verificar/criar banco
Write-Host "Verificando banco de dados..." -ForegroundColor Yellow
$dbExists = & "C:\Users\Nivaldo\pg16\pgsql\bin\psql.exe" -U postgres -h localhost -p 5433 -d postgres -tAc "SELECT 1 FROM pg_database WHERE datname='nexuspro_local'" 2>&1
if ($dbExists -ne "1") {
    Write-Host "Criando banco nexuspro_local..." -ForegroundColor Yellow
    & "C:\Users\Nivaldo\pg16\pgsql\bin\psql.exe" -U postgres -h localhost -p 5433 -d postgres -c "CREATE DATABASE nexuspro_local ENCODING 'UTF8';"
}

# 3. Instalar dependências do servidor API local
Write-Host "Verificando dependências do servidor local..." -ForegroundColor Yellow
$localServerPath = "C:\Users\Nivaldo\appnexuspro_clean\local-server"
if (!(Test-Path "$localServerPath\node_modules")) {
    Write-Host "Instalando dependências..." -ForegroundColor Yellow
    Push-Location $localServerPath
    npm install
    Pop-Location
}

# 4. Rodar setup do schema
Write-Host "Configurando schema do banco..." -ForegroundColor Yellow
Push-Location $localServerPath
node setup.mjs
Pop-Location

# 5. Matar processos anteriores na porta 54321
$existingApi = Get-NetTCPConnection -LocalPort 54321 -ErrorAction SilentlyContinue | Select-Object -ExpandProperty OwningProcess -Unique
if ($existingApi) {
    foreach ($p in $existingApi) { Stop-Process -Id $p -Force -ErrorAction SilentlyContinue }
    Start-Sleep -Seconds 1
}

# 6. Iniciar servidor API local (background)
Write-Host "Iniciando servidor API local na porta 54321..." -ForegroundColor Yellow
Start-Process -FilePath "node" -ArgumentList "server.mjs" -WorkingDirectory $localServerPath -WindowStyle Hidden
Start-Sleep -Seconds 2

# 7. Verificar API
try {
    $health = Invoke-RestMethod -Uri "http://localhost:54321/" -Method GET -TimeoutSec 5
    Write-Host "API local OK: $($health.message)" -ForegroundColor Green
} catch {
    Write-Host "ERRO: API local não respondeu" -ForegroundColor Red
}

# 8. Matar processos anteriores nas portas Vite
foreach ($port in @(8080, 8081, 8082, 8083)) {
    $existing = Get-NetTCPConnection -LocalPort $port -ErrorAction SilentlyContinue | Select-Object -ExpandProperty OwningProcess -Unique
    if ($existing) { foreach ($p in $existing) { Stop-Process -Id $p -Force -ErrorAction SilentlyContinue } }
}
Start-Sleep -Seconds 1

# 9. Iniciar Vite dev server
Write-Host "Iniciando Vite dev server..." -ForegroundColor Yellow
Set-Location "C:\Users\Nivaldo\appnexuspro_clean"
npm run dev

Write-Host ""
Write-Host "=== NexusPro Local rodando ===" -ForegroundColor Green
Write-Host "Frontend: http://localhost:8080" -ForegroundColor Cyan
Write-Host "API Local: http://localhost:54321" -ForegroundColor Cyan
Write-Host "PostgreSQL: localhost:5433" -ForegroundColor Cyan
