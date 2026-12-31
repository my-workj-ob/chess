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
    $dbLine = if ($mainEnv.ContainsKey("DATABASE_URL")) { "DATABASE_URL=" + $mainEnv["DATABASE_URL"] } else { "" }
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
    if ($dbLine) { $lines += $dbLine }
    Set-Content -Path $mgmtEnvPath -Value ($lines -join "`n") -Encoding UTF8
    $mgmtEnv = Read-EnvMap $mgmtEnvPath
    Write-Host "Yangi xavfsiz admin kaliti .env.management faylida yaratildi." -ForegroundColor Green
}

$adminKey = $mgmtEnv["CHESSUZ_ADMIN_KEY"]
$dbUrl = if ($mgmtEnv.ContainsKey("DATABASE_URL") -and $mgmtEnv["DATABASE_URL"]) { $mgmtEnv["DATABASE_URL"] } elseif ($mainEnv.ContainsKey("DATABASE_URL")) { $mainEnv["DATABASE_URL"] } else { "" }
$totpSecret = if ($mgmtEnv.ContainsKey("CHESSUZ_ADMIN_TOTP_SECRET")) { $mgmtEnv["CHESSUZ_ADMIN_TOTP_SECRET"] } else { "" }

$goExe = Join-Path $env:LOCALAPPDATA "Programs\go\bin\go.exe"
if (-not (Test-Path $goExe)) { $goExe = "go" }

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

$backendCmd = @"
`$env:CHESSUZ_ENV='management'
`$env:CHESSUZ_ADMIN_ENABLED='true'
`$env:CHESSUZ_LISTEN_ADDR='127.0.0.1:8090'
`$env:CHESSUZ_ALLOWED_ORIGINS='http://localhost:3001,http://127.0.0.1:3001'
`$env:CHESSUZ_ADMIN_KEY='$adminKey'
`$env:CHESSUZ_ADMIN_TOTP_SECRET='$totpSecret'
`$env:TELEGRAM_BOT_TOKEN=' '
`$env:DATABASE_URL='$dbUrl'
Set-Location '$root\backend'
& '$goExe' run ./cmd/server
"@

$frontendCmd = @"
`$env:PATH='C:\Program Files\nodejs;' + `$env:PATH
`$env:NEXT_PUBLIC_ADMIN_MODE='management'
`$env:NEXT_PUBLIC_API_BASE='http://127.0.0.1:8090'
Set-Location '$root\web'
npx next dev -p 3001
"@

Start-Process powershell -ArgumentList "-NoExit", "-Command", $backendCmd
Start-Sleep -Seconds 2
Start-Process powershell -ArgumentList "-NoExit", "-Command", $frontendCmd
