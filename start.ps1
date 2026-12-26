# Starts the database and the site, then opens the browser.
#   .\start.ps1            only this computer can open it
#   .\start.ps1 -Share     phones on the same Wi-Fi can open it too (they need a login, like everyone)
param([switch]$Share)
$ErrorActionPreference = 'Stop'
$home_ = Join-Path $env:USERPROFILE '.dharti'
$pg = Join-Path $home_ 'pgsql\bin'
$data = Join-Path $home_ 'pgdata'

function Test-Port($port) {
    $c = New-Object Net.Sockets.TcpClient
    try { $c.Connect('127.0.0.1', $port); $true } catch { $false } finally { $c.Dispose() }
}

if (-not (Test-Port 5544)) {
    if (-not (Test-Path "$pg\pg_ctl.exe")) { throw 'The database is not running. Start Docker Desktop and run: docker compose up -d' }
    Write-Host 'Starting the database...'
    # A separate window-less process, so the database keeps running after this window closes
    Start-Process "$pg\pg_ctl.exe" -ArgumentList "-D `"$data`" -o `"-p 5544 -c listen_addresses=127.0.0.1`" -l `"$home_\pg.log`" start" -WindowStyle Hidden
    foreach ($i in 1..40) { if (Test-Port 5544) { break }; Start-Sleep -Milliseconds 500 }
    if (-not (Test-Port 5544)) { throw "The database did not start. See $home_\pg.log" }
}
if (Test-Port 8000) { Write-Host 'Dharti OS is already running.'; Start-Process 'http://127.0.0.1:8000'; return }

$python = Join-Path $home_ 'venv\Scripts\python.exe'
if (-not (Test-Path $python)) { throw 'Run .\setup.ps1 first.' }
if (-not (Test-Path "$PSScriptRoot\web\dist\index.html")) { throw 'The web app is not built. Run .\setup.ps1 first.' }
$address = '127.0.0.1'
if ($Share) {
    $address = '0.0.0.0'
    $ip = (Get-NetIPConfiguration | Where-Object { $_.IPv4DefaultGateway } | Select-Object -First 1).IPv4Address.IPAddress
    $env:PUBLIC_URL = "http://${ip}:8000"          # the site shows this address as a QR code
    Write-Host "On a phone, open  http://${ip}:8000/phone  to get the app" -ForegroundColor Yellow
}
Write-Host 'Dharti OS:  http://127.0.0.1:8000     API list:  http://127.0.0.1:8000/docs     Stop: Ctrl+C' -ForegroundColor Green
Start-Job { Start-Sleep 3; Start-Process 'http://127.0.0.1:8000' } | Out-Null
Set-Location "$PSScriptRoot\backend"
& $python -m uvicorn app.main:app --host $address --port 8000
