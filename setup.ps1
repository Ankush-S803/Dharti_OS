# First-time setup. Needs Python 3.13, Node 22 and a PostgreSQL 18 database with PostGIS on port 5544 (see README).
#   .\setup.ps1            install, make the tables, add sample data if the database is empty, build the web app
#   .\setup.ps1 -Fresh     the same, but delete all data and start again with new sample data
#   .\setup.ps1 -Empty     for a real business: no sample data, only the owner account written in backend\.env
param([switch]$Fresh, [switch]$Empty)
$ErrorActionPreference = 'Stop'
function Invoke-Step($text, [scriptblock]$do) { Write-Host "`n$text" -ForegroundColor Green; & $do; if ($LASTEXITCODE) { throw "$text failed." } }

$venv = Join-Path $env:USERPROFILE '.dharti\venv'          # outside OneDrive, which would try to sync thousands of files
$python = "$venv\Scripts\python.exe"
if (-not (Test-Path $python)) { Invoke-Step 'Making the Python environment' { python -m venv $venv } }
Invoke-Step 'Installing Python packages' { & $python -m pip install -q --disable-pip-version-check -r "$PSScriptRoot\backend\requirements.txt" }
if (-not (Test-Path "$PSScriptRoot\backend\.env")) { Copy-Item "$PSScriptRoot\backend\.env.example" "$PSScriptRoot\backend\.env" }

# The Hindi speech model (42 MB, Apache 2.0). Without it voice notes still arrive and play, only the words are missing.
$speech = Join-Path $env:USERPROFILE '.dharti\speech'
if (-not (Test-Path "$speech\hi\am\final.mdl")) {
    Write-Host "`nGetting the Hindi speech model" -ForegroundColor Green
    $got = Join-Path $speech ('get-' + [guid]::NewGuid())
    New-Item -ItemType Directory -Force $got | Out-Null
    try {
        & curl.exe -fsSL -o "$got\hi.zip" 'https://alphacephei.com/vosk/models/vosk-model-small-hi-0.22.zip'
        if ($LASTEXITCODE) { throw 'The download did not finish' }
        if ((Get-FileHash "$got\hi.zip" -Algorithm SHA256).Hash -ne '7C50A10866889F0AC21D912C20537A055A597ED09FC1D3E5BCD798F9F0017E48') { throw 'The file is not the one we expect' }
        Expand-Archive "$got\hi.zip" "$got\out"
        Move-Item "$got\out\vosk-model-small-hi-0.22" "$speech\hi"
    } catch { Write-Host "No speech model: $_. Run setup again later to get it." -ForegroundColor Yellow }
    finally { Remove-Item $got -Recurse -Force -Confirm:$false }
}

Push-Location "$PSScriptRoot\backend"
try {
    Invoke-Step 'Making the tables' { & $python -m alembic upgrade head }
    $has = & $python -c "from sqlalchemy import text; from app.db import engine; print(engine.connect().scalar(text('SELECT count(*) FROM village')))"
    if ($Empty) { Invoke-Step 'Preparing an empty business' { & $python -c 'from app.start import prepare; prepare()' } }
    elseif ($Fresh) { Invoke-Step 'Deleting old data and adding sample data' { & $python -m app.seed --reset } }
    elseif ($has -eq '0') { Invoke-Step 'Adding sample data' { & $python -m app.seed } }
} finally { Pop-Location }

Push-Location "$PSScriptRoot\web"
try {
    if (-not (Test-Path node_modules)) { Invoke-Step 'Installing web packages' { npm ci --no-audit --no-fund } }
    Invoke-Step 'Building the web app' { npm run build }
} finally { Pop-Location }
Write-Host "`nReady. Run .\start.ps1" -ForegroundColor Green
