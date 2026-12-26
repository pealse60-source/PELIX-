# Builds the per-user Windows installer: dist\installer\PELIX-Setup-<version>.exe
# Requires Inno Setup 6.3+/7 in .tools\InnoSetup (ISCC.exe) or ISCC.exe in PATH.
# Usage: powershell -NoProfile -ExecutionPolicy Bypass -File scripts\build-installer.ps1 [-SkipPackage]
param([switch]$SkipPackage)
$ErrorActionPreference = 'Stop'
$root = Split-Path -Parent $PSScriptRoot
$pkg = Get-Content -Raw -Encoding UTF8 (Join-Path $root 'package.json') | ConvertFrom-Json
$version = $pkg.version

$appDir = Join-Path $root 'dist\PELIX-win32-x64'
if (-not $SkipPackage -or -not (Test-Path -LiteralPath (Join-Path $appDir 'PELIX.exe'))) {
  & (Join-Path $PSScriptRoot 'package.ps1')
  if ($LASTEXITCODE -ne 0) { throw "packaging failed (exit $LASTEXITCODE)" }
}

$iscc = Join-Path $root '.tools\InnoSetup\ISCC.exe'
if (-not (Test-Path -LiteralPath $iscc)) {
  $cmd = Get-Command ISCC.exe -ErrorAction SilentlyContinue
  if ($cmd) { $iscc = $cmd.Source } else { throw 'ISCC.exe (Inno Setup) not found in .tools\InnoSetup or PATH.' }
}

$iss = Join-Path $root 'installer\pelix.iss'
& $iscc '/Qp' "/DAppVersion=$version" $iss
if ($LASTEXITCODE -ne 0) { throw "ISCC failed (exit $LASTEXITCODE)" }

$setup = Join-Path $root "dist\installer\PELIX-Setup-$version.exe"
if (-not (Test-Path -LiteralPath $setup)) { throw "Installer was not produced: $setup" }
$mb = [math]::Round((Get-Item -LiteralPath $setup).Length / 1MB, 1)
Write-Output "installer: $setup ($mb MB)"
