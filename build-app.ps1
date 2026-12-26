# Builds the Android app and puts it in download\Dharti.apk, where the site offers it at /phone.
# Needs: Java 21 or newer, and the Android SDK (platform 37, build-tools 37) in ANDROID_HOME or in %USERPROFILE%\.dharti\android\sdk
#   .\build-app.ps1 -Store   also makes download\Dharti.aab, the file Google Play asks for
param([switch]$Store)
$ErrorActionPreference = 'Stop'
$work = Join-Path $env:USERPROFILE '.dharti\android'
New-Item -ItemType Directory -Force $work | Out-Null
if (-not $env:ANDROID_HOME) { $env:ANDROID_HOME = Join-Path $work 'sdk' }
if (-not (Test-Path (Join-Path $env:ANDROID_HOME 'platforms'))) { throw "No Android SDK in $env:ANDROID_HOME" }
if (-not $env:JAVA_HOME) {
    $jdk = Get-ChildItem "$env:ProgramFiles\Java", "$env:ProgramFiles\Eclipse Adoptium", "$env:ProgramFiles\Microsoft" -Filter 'jdk*' -Directory -ErrorAction SilentlyContinue | Where-Object { [int]($_.Name -replace '\D*(\d+).*', '$1') -ge 21 } | Select-Object -Last 1
    if (-not $jdk) { throw 'Install Java 21 or newer first.' }
    $env:JAVA_HOME = $jdk.FullName
}
function Invoke-Step($name, [scriptblock]$run) { Write-Host $name -ForegroundColor Green; & $run; if ($LASTEXITCODE) { throw "$name failed" } }

# A signing key made once on this computer. It never goes into the project folder.
$signing = Join-Path $work 'signing.properties'
if (-not (Test-Path $signing)) {
    $bytes = New-Object byte[] 24
    [Security.Cryptography.RandomNumberGenerator]::Create().GetBytes($bytes)
    $secret = [BitConverter]::ToString($bytes).Replace('-', '')
    $key = Join-Path $work 'dharti.jks'
    Invoke-Step 'Making the signing key' { & "$env:JAVA_HOME\bin\keytool.exe" -genkeypair -keystore $key -storetype PKCS12 -storepass $secret -keypass $secret -alias dharti -keyalg RSA -keysize 3072 -validity 10000 -dname 'CN=Dharti OS' }
    [IO.File]::WriteAllText($signing, "file=$($key.Replace('\', '/'))`npassword=$secret`n")
}

$env:CAPACITOR_TELEMETRY = '0'
Push-Location "$PSScriptRoot\web"
try {
    Invoke-Step 'Packing the screens' { npx vite build --mode app }
    Invoke-Step 'Copying them into the Android project' { npx -y node@24 node_modules/@capacitor/cli/bin/capacitor sync android }
    Set-Location android
    $out = (Join-Path $work 'build').Replace('\', '/')
    $make = if ($Store) { 'assembleRelease', 'bundleRelease' } else { 'assembleRelease' }          # together, because OneDrive can lock files between two runs
    Invoke-Step 'Building the app' { .\gradlew.bat @make "-PoutDir=$out" "-Psigning=$($signing.Replace('\', '/'))" --console=plain -q }
    New-Item -ItemType Directory -Force "$PSScriptRoot\download" | Out-Null
    Copy-Item "$out/app/outputs/apk/release/app-release.apk" "$PSScriptRoot\download\Dharti.apk" -Force
    if ($Store) { Copy-Item "$out/app/outputs/bundle/release/app-release.aab" "$PSScriptRoot\download\Dharti.aab" -Force }
    Write-Host ('Ready: download\Dharti.apk, {0:N1} MB' -f ((Get-Item "$PSScriptRoot\download\Dharti.apk").Length / 1MB)) -ForegroundColor Green
} finally { Pop-Location }
