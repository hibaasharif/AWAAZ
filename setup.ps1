# Creates .env for a fresh copy of Awaaz Business, with new random secrets.
#   powershell -ExecutionPolicy Bypass -File setup.ps1                 # asks for an optional Groq key
#   powershell -ExecutionPolicy Bypass -File setup.ps1 -GroqKey gsk_.. # Groq mode, microphone works
# Without a Groq key the app runs in mock mode: everything works, but commands are typed, not spoken.
param([string]$GroqKey)
$ErrorActionPreference = 'Stop'
Set-Location $PSScriptRoot

if (Test-Path .env) { Write-Host '.env already exists; delete it first to start again.' -ForegroundColor Yellow; exit 1 }

function New-Secret {
    $bytes = New-Object byte[] 32
    [Security.Cryptography.RandomNumberGenerator]::Create().GetBytes($bytes)
    -join ($bytes | ForEach-Object { $_.ToString('x2') })
}

if (-not $PSBoundParameters.ContainsKey('GroqKey')) {
    $GroqKey = Read-Host 'Groq API key for the microphone (free at console.groq.com), or press Enter to use typed commands'
}
$GroqKey = $GroqKey.Trim()
$engine = if ($GroqKey) { 'groq' } else { 'mock' }

$lines = Get-Content .env.example | ForEach-Object {
    switch -Regex ($_) {
        '^JWT_SECRET='       { "JWT_SECRET=$(New-Secret)"; break }
        '^OTP_SECRET='       { "OTP_SECRET=$(New-Secret)"; break }
        '^AI_SERVICE_TOKEN=' { "AI_SERVICE_TOKEN=$(New-Secret)"; break }
        '^AI_ENGINE='        { "AI_ENGINE=$engine"; break }
        '^GROQ_API_KEY='     { "GROQ_API_KEY=$GroqKey"; break }
        default              { $_ }
    }
}
[IO.File]::WriteAllLines((Join-Path $PSScriptRoot '.env'), $lines)   # UTF-8 without BOM
Write-Host "Created .env (AI_ENGINE=$engine). Next: docker compose up -d --build --wait" -ForegroundColor Green
