# Packages PELIX with @electron/packager into dist\PELIX-win32-x64 (no asar; node_modules, docs and tests are excluded).
# Usage: powershell -NoProfile -ExecutionPolicy Bypass -File scripts\package.ps1
$ErrorActionPreference = 'Stop'
$root = Split-Path -Parent $PSScriptRoot
$localNode = Join-Path $root '.tools\node\node-v26.15.1-win-x64\node.exe'
if (Test-Path -LiteralPath $localNode) { $node = $localNode } else { $node = 'node' }

Push-Location $root
try {
  & $node (Join-Path $PSScriptRoot 'package.js')
  if ($LASTEXITCODE -ne 0) { throw "electron-packager failed (exit $LASTEXITCODE)" }
} finally {
  Pop-Location
}
