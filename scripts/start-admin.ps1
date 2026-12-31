$ErrorActionPreference = "Stop"

$root = Split-Path -Parent $PSScriptRoot
$mgmtEnvPath = Join-Path $root ".env.management"
$mainEnvPath = Join-Path $root ".env"

function Read-EnvMap([string]$path) {
    $map = @{}
    if (-not (Test-Path $path)) { return $map }
    foreach ($line in Get-Content $path) {
        $trim = $line.Trim()
        if (-not $trim -or $trim.StartsWith("#")) { continue }
        $idx = $trim.IndexOf("=")
        if ($idx -le 0) { continue }
        $k = $trim.Substring(0, $idx).Trim()
        $v = $trim.Substring($idx + 1).Trim().Trim('"').Trim("'")
        $map[$k] = $v
    }
    return $map
}

function New-RandomHex([int]$bytes) {
    $buf = New-Object byte[] $bytes
    [System.Security.Cryptography.RandomNumberGenerator]::Create().GetBytes($buf)
    return ([System.BitConverter]::ToString($buf) -replace "-", "").ToLowerInvariant()
}

$mainEnv = Read-EnvMap $mainEnvPath
$mgmtEnv = Read-EnvMap $mgmtEnvPath

if (-not $mgmtEnv.ContainsKey("CHESSUZ_ADMIN_KEY") -or [string]::IsNullOrWhiteSpace($mgmtEnv["CHESSUZ_ADMIN_KEY"]) -or $mgmtEnv["CHESSUZ_ADMIN_KEY"] -like "replace-with*") {
    $generatedKey = New-RandomHex 32
    $lines = @(
        "CHESSUZ_ENV=management",
        "CHESSUZ_ADMIN_ENABLED=true",
        "CHESSUZ_LISTEN_ADDR=127.0.0.1:8090",
        "CHESSUZ_ALLOWED_ORIGINS=http://localhost:3001,http://127.0.0.1:3001",
        "CHESSUZ_ADMIN_KEY=$generatedKey",
        "CHESSUZ_ADMIN_TOTP_SECRET=",
        "NEXT_PUBLIC_ADMIN_MODE=management",
        "NEXT_PUBLIC_API_BASE=http://127.0.0.1:8090"
    )
    if ($mainEnv.ContainsKey("DATABASE_URL") -and $mainEnv["DATABASE_URL"]) {
        $lines += ("DATABASE_URL=" + $mainEnv["DATABASE_URL"])
    }
    Set-Content -Path $mgmtEnvPath -Value ($lines -join "`n") -Encoding UTF8
    $mgmtEnv = Read-EnvMap $mgmtEnvPath
    Write-Host "Yangi xavfsiz admin kaliti .env.management faylida yaratildi." -ForegroundColor Green
}

$adminKey = $mgmtEnv["CHESSUZ_ADMIN_KEY"]
$dbUrl = if ($mgmtEnv.ContainsKey("DATABASE_URL") -and $mgmtEnv["DATABASE_URL"]) { $mgmtEnv["DATABASE_URL"] } elseif ($mainEnv.ContainsKey("DATABASE_URL")) { $mainEnv["DATABASE_URL"] } else { "" }
$totpSecret = if ($mgmtEnv.ContainsKey("CHESSUZ_ADMIN_TOTP_SECRET")) { $mgmtEnv["CHESSUZ_ADMIN_TOTP_SECRET"] } else { "" }

$goExe = Join-Path $env:LOCALAPPDATA "Programs\go\bin\go.exe"
if (-not (Test-Path $goExe)) { $goExe = "go" }

$env:CHESSUZ_ENV = "management"
$env:CHESSUZ_ADMIN_ENABLED = "true"
$env:CHESSUZ_LISTEN_ADDR = "127.0.0.1:8090"
$env:CHESSUZ_ALLOWED_ORIGINS = "http://localhost:3001,http://127.0.0.1:3001"
$env:CHESSUZ_ADMIN_KEY = $adminKey
$env:CHESSUZ_ADMIN_TOTP_SECRET = $totpSecret
$env:TELEGRAM_BOT_TOKEN = " "
if ($dbUrl) {
    $env:DATABASE_URL = $dbUrl
}
$env:NEXT_PUBLIC_ADMIN_MODE = "management"
$env:NEXT_PUBLIC_API_BASE = "http://127.0.0.1:8090"
$env:PATH = "C:\Program Files\nodejs;" + $env:PATH

Write-Host ""
Write-Host "=== MiraChess Private Management Environment ===" -ForegroundColor Cyan
Write-Host "Admin URL : http://localhost:3001/admin" -ForegroundColor Green
Write-Host "Admin Key : $adminKey" -ForegroundColor Yellow
if ($totpSecret) {
    Write-Host "MFA TOTP  : YOQILGAN (6 xonali kod kerak)" -ForegroundColor Cyan
} else {
    Write-Host "MFA TOTP  : Ixtiyoriy (.env.management da CHESSUZ_ADMIN_TOTP_SECRET qo'shishingiz mumkin)" -ForegroundColor DarkGray
}
Write-Host "Public mirachess.online /admin esa 404 bo'lib yopiq qoladi." -ForegroundColor Gray
Write-Host ""

$backendReady = $false
try {
    $h = Invoke-WebRequest -Uri "http://127.0.0.1:8090/api/v1/health" -UseBasicParsing -TimeoutSec 2 -ErrorAction Stop
    if ($h.StatusCode -eq 200) { $backendReady = $true }
} catch {}

if (-not $backendReady) {
    Write-Host "Management backend (127.0.0.1:8090) ishga tushirilmoqda..." -ForegroundColor Cyan
    Start-Process -FilePath $goExe -ArgumentList "run", "./cmd/server" -WorkingDirectory (Join-Path $root "backend")
    for ($i = 0; $i -lt 30; $i++) {
        Start-Sleep -Seconds 1
        try {
            $h = Invoke-WebRequest -Uri "http://127.0.0.1:8090/api/v1/health" -UseBasicParsing -TimeoutSec 2 -ErrorAction Stop
            if ($h.StatusCode -eq 200) {
                $backendReady = $true
                break
            }
        } catch {}
    }
}

if ($backendReady) {
    Write-Host "Backend tayyor: http://127.0.0.1:8090" -ForegroundColor Green
} else {
    Write-Host "Ogohlantirish: backend 8090 portda hali javob bermadi, oynani tekshiring." -ForegroundColor Red
}

$frontendReady = $false
try {
    $f = Invoke-WebRequest -Uri "http://127.0.0.1:3001/admin" -UseBasicParsing -TimeoutSec 2 -ErrorAction Stop
    if ($f.StatusCode -eq 200) { $frontendReady = $true }
} catch {}

if (-not $frontendReady) {
    Write-Host "Management frontend (localhost:3001) ishga tushirilmoqda..." -ForegroundColor Cyan
    Start-Process -FilePath "powershell" -ArgumentList "-NoExit", "-Command", "npx next dev -p 3001" -WorkingDirectory (Join-Path $root "web")
}
