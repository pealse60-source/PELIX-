# Builds the small native Windows helper executables with the .NET Framework csc.exe bundled with Windows 10/11.
$ErrorActionPreference = 'Stop'
$root = Split-Path -Parent $PSScriptRoot
$csc = Join-Path $env:WINDIR 'Microsoft.NET\Framework64\v4.0.30319\csc.exe'
if (-not (Test-Path $csc)) { $csc = Join-Path $env:WINDIR 'Microsoft.NET\Framework\v4.0.30319\csc.exe' }
if (-not (Test-Path $csc)) { throw 'csc.exe (.NET Framework 4) not found.' }
$out = Join-Path $root 'helpers\bin'
New-Item -ItemType Directory -Force -Path $out | Out-Null
& $csc /nologo /optimize+ /target:exe /platform:x64 /out:"$out\Pelix.SysHelper.exe" /r:System.dll "$root\helpers\SysHelper.cs"
if ($LASTEXITCODE -ne 0) { throw 'SysHelper build failed' }
& $csc /nologo /optimize+ /target:exe /platform:x64 /out:"$out\Pelix.GameWatcher.exe" /r:System.dll "$root\helpers\GameWatcher.cs"
if ($LASTEXITCODE -ne 0) { throw 'GameWatcher build failed' }
Get-ChildItem $out | Select-Object Name, Length | Format-Table -AutoSize
