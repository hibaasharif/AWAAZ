# Starts the AI service on http://127.0.0.1:8000 with every cache on D:.
#   .\run.ps1            real models (about 6 GB RAM, CPU)
#   .\run.ps1 -Mock      no models, text input only
param([switch]$Mock, [switch]$Half, [int]$Port = 8000)
$ErrorActionPreference = 'Stop'
Set-Location $PSScriptRoot
$env:HF_HOME = 'D:\Awaaz\.cache\huggingface'
$env:HF_HUB_OFFLINE = '1'            # never download at run time; models are pinned in models_lock.json
$env:HF_HUB_DISABLE_TELEMETRY = '1'
$env:TEMP = 'D:\Awaaz\.cache\tmp'; $env:TMP = $env:TEMP
$env:PYTHONIOENCODING = 'utf-8'
if ($Half) { $env:AI_HALF_PRECISION = '1' }   # speech + translation in bfloat16 (about 6.5 GB instead of 10 GB)
if ($Mock) { $env:AI_ENGINE = 'mock' } elseif (-not $env:AI_ENGINE) { $env:AI_ENGINE = 'real' }
.\.venv\Scripts\python.exe -m uvicorn app.main:app --host 127.0.0.1 --port $Port
