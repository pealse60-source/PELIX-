# Builds the per-user installer for the PELIX Chromium PROTOTYPE (CEF 158) only.
# Output: prototype\dist\installer\PELIX-ChromiumPrototype-Setup-<version>.exe
# The production installer pipeline (scripts\build-installer.ps1 + installer\pelix.iss) is NOT touched.
# Requires Inno Setup 7.x in .tools\InnoSetup (ISCC.exe) or ISCC.exe in PATH.
# Usage: powershell -NoProfile -ExecutionPolicy Bypass -File prototype\build-installer.ps1 [-SkipBuild]
param([switch]$SkipBuild)
$ErrorActionPreference = 'Stop'
$protoDir = $PSScriptRoot
$root = Split-Path -Parent $protoDir
$version = '0.1.0'

$proj = Join-Path $protoDir 'Pelix.ChromiumProto'
$appDir = Join-Path $proj 'bin\Release\net462\win-x64'
if (-not $SkipBuild) {
  & 'C:\Program Files\dotnet\dotnet.exe' build (Join-Path $proj 'Pelix.ChromiumProto.csproj') -c Release -v:q
  if ($LASTEXITCODE -ne 0) { throw "dotnet build failed (exit $LASTEXITCODE)" }
}
if (-not (Test-Path -LiteralPath (Join-Path $appDir 'Pelix.ChromiumProto.exe'))) {
  throw "Prototype build not found: $appDir\Pelix.ChromiumProto.exe (build it first)"
}

$iscc = Join-Path $root '.tools\InnoSetup\ISCC.exe'
if (-not (Test-Path -LiteralPath $iscc)) {
  $cmd = Get-Command ISCC.exe -ErrorAction SilentlyContinue
  if ($cmd) { $iscc = $cmd.Source } else { throw 'ISCC.exe (Inno Setup) not found in .tools\InnoSetup or PATH.' }
}

$iss = Join-Path $protoDir 'installer\pelix-proto.iss'
& $iscc '/Qp' "/DAppVersion=$version" $iss
if ($LASTEXITCODE -ne 0) { throw "ISCC failed (exit $LASTEXITCODE)" }

$setup = Join-Path $protoDir "dist\installer\PELIX-ChromiumPrototype-Setup-$version.exe"
if (-not (Test-Path -LiteralPath $setup)) { throw "Installer was not produced: $setup" }
$mb = [math]::Round((Get-Item -LiteralPath $setup).Length / 1MB, 1)
$sha = (Get-FileHash -LiteralPath $setup -Algorithm SHA256).Hash.ToLower()
Write-Output "installer: $setup ($mb MB)"
Write-Output "sha256: $sha"
