# Starts Awaaz with REAL speech recognition.
# The AI models run directly on Windows (about 6-7 GB of memory) on port 8100, and the Docker containers
# reach them at host.docker.internal:8100. The small mock "ai" container is not needed and is stopped.
#   powershell -ExecutionPolicy Bypass -File D:\Awaaz\scripts\start-speech.ps1
# Close heavy programs first (extra browser windows, other editors). Loading takes 2-5 minutes.
# Safe to run again: if the models are already running, it does not start a second copy.
$root = Split-Path $PSScriptRoot -Parent
Set-Location $root
$env:Path = [Environment]::GetEnvironmentVariable('Path','Machine') + ';' + [Environment]::GetEnvironmentVariable('Path','User')

function Test-Ai { try { (Invoke-WebRequest http://127.0.0.1:8100/health -UseBasicParsing -TimeoutSec 5).Content -match '"ready":true' } catch { $false } }
function Stop-OnError($what) { if ($LASTEXITCODE -ne 0) { Write-Host "FAILED: $what. If the message mentions memory, close other programs and run this again." -ForegroundColor Red; exit 1 } }

# 1. Databases and Kafka first (they need little memory).
Write-Host "Starting MongoDB, Redis and Kafka..."
docker compose up -d --wait mongo redis kafka; Stop-OnError "starting MongoDB/Redis/Kafka"
docker compose stop ai 2>$null | Out-Null   # the mock AI container is not used in speech mode

# 2. The real AI models, unless they are already running.
if (Test-Ai) {
    Write-Host "AI models are already running on port 8100."
} else {
    $busy = Get-CimInstance Win32_Process -Filter "Name='python.exe'" | Where-Object CommandLine -match 'port 8100'
    if ($busy) {
        Write-Host "AI models are still loading in their window; waiting..."
    } else {
        Write-Host "Starting the AI models in a new window (keep it open)..."
        Start-Process powershell -ArgumentList '-NoExit', '-ExecutionPolicy', 'Bypass', '-File', "$root\ai\run.ps1", '-Half', '-Port', '8100'
    }
    $deadline = (Get-Date).AddMinutes(10)
    do {
        Start-Sleep 10
        Write-Host "  loading models..."
        $alive = Get-CimInstance Win32_Process -Filter "Name='python.exe'" | Where-Object CommandLine -match 'port 8100'
    } until ((Test-Ai) -or -not $alive -or (Get-Date) -gt $deadline)
    if (-not (Test-Ai)) { Write-Host "FAILED: the AI models did not start. Its window shows why (usually not enough memory)." -ForegroundColor Red; exit 1 }
}

# 3. API and website, pointed at the real AI.
Write-Host "Starting the API and website..."
$env:DOCKER_AI_URL = 'http://host.docker.internal:8100'   # not AI_SERVICE_URL: .env sets that one for running without Docker
docker compose up -d --wait --no-deps api web; Stop-OnError "starting the API/website"
Write-Host "Ready: open http://localhost:3000 (the first voice command is slow while the models warm up)." -ForegroundColor Green
