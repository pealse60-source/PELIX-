param([string]$Setup = '')
# Smoke test for the PROTOTYPE installer (prototype\dist\installer\PELIX-ChromiumPrototype-Setup-*.exe).
# Performs: silent per-user install -> files/registry check -> launch installed exe with an isolated
# --userdata dir -> visible window + CEF subprocess check -> graceful close -> silent uninstall ->
# install dir/registry cleanup check. It refuses to run if the prototype is already installed or if
# the target install directory exists, and it never touches %APPDATA%\PELIX (the real PELIX data).
$ErrorActionPreference = 'Stop'
[Console]::OutputEncoding = [System.Text.Encoding]::UTF8
$root = Split-Path -Parent (Split-Path -Parent $PSScriptRoot)
if (-not $Setup) {
  $found = Get-ChildItem (Join-Path $root 'prototype\dist\installer') -Filter 'PELIX-ChromiumPrototype-Setup-*.exe' -ErrorAction SilentlyContinue |
    Sort-Object LastWriteTime | Select-Object -Last 1
  if (-not $found) { throw 'Prototype installer not found. Build it: powershell -NoProfile -ExecutionPolicy Bypass -File prototype\build-installer.ps1' }
  $Setup = $found.FullName
}
$Setup = (Resolve-Path -LiteralPath $Setup).Path
$installDir = Join-Path $env:LOCALAPPDATA 'Programs\PELIX-ChromiumProto'
$dataDir = Join-Path $env:APPDATA 'PELIX-Chromium'
$realData = Join-Path $env:APPDATA 'PELIX'
$regRoot = 'HKCU:\Software\Microsoft\Windows\CurrentVersion\Uninstall'

function Get-PrototypeRegistryEntries {
  @(Get-ChildItem $regRoot -ErrorAction SilentlyContinue | ForEach-Object { Get-ItemProperty $_.PSPath } |
    Where-Object { $_.DisplayName -like 'PELIX Chromium Prototype*' })
}
function Get-DirFingerprint([string]$Path) {
  if (-not (Test-Path -LiteralPath $Path)) { return 'absent' }
  $lines = Get-ChildItem -LiteralPath $Path -Recurse -Force -ErrorAction SilentlyContinue |
    Sort-Object FullName | ForEach-Object { "{0}|{1}|{2}" -f $_.FullName, $(if ($_.PSIsContainer) { 'dir' } else { $_.Length }), $(if ($_.PSIsContainer) { '' } else { $_.LastWriteTimeUtc.Ticks }) }
  $sha = [System.Security.Cryptography.SHA256]::Create()
  try { return [BitConverter]::ToString($sha.ComputeHash([System.Text.Encoding]::UTF8.GetBytes(($lines -join "`n")))).Replace('-', '').ToLowerInvariant() }
  finally { $sha.Dispose() }
}
function Wait-Gone([string]$Path, [int]$Seconds) {
  $deadline = (Get-Date).AddSeconds($Seconds)
  while ((Test-Path -LiteralPath $Path) -and (Get-Date) -lt $deadline) { Start-Sleep -Milliseconds 400 }
  -not (Test-Path -LiteralPath $Path)
}

$passed = 0; $failed = 0
function Check([string]$Name, [bool]$Ok, [string]$Detail = '') {
  if ($Ok) { $script:passed++; Write-Output ("PASS  {0}{1}" -f $Name, $(if ($Detail) { "  [$Detail]" } else { '' })) }
  else { $script:failed++; Write-Output ("FAIL  {0}{1}" -f $Name, $(if ($Detail) { "  [$Detail]" } else { '' })) }
}

if ((Test-Path -LiteralPath $installDir) -or (Get-PrototypeRegistryEntries).Count -gt 0) {
  throw "PELIX Chromium Prototype is already installed ($installDir) or registered in HKCU. Refusing to overwrite/uninstall it. Remove it manually first."
}
if (-not (Test-Path -LiteralPath $realData)) {
  Write-Output 'WARN  real %APPDATA%\PELIX does not exist on this machine; real-data preservation is reported as absent.'
}
$realBefore = Get-DirFingerprint $realData
$realProgram = Join-Path $env:LOCALAPPDATA 'Programs\PELIX'
$realProgramBefore = if (Test-Path -LiteralPath $realProgram) { Get-DirFingerprint $realProgram } else { 'absent' }
$protoDataBefore = Get-DirFingerprint $dataDir

$logDir = Join-Path $root 'test-results\proto-installer'
New-Item -ItemType Directory -Force -Path $logDir | Out-Null
$installLog = Join-Path $logDir 'install.log'
$uninstallLog = Join-Path $logDir 'uninstall.log'
Remove-Item $installLog, $uninstallLog -Force -ErrorAction SilentlyContinue
$ud = Join-Path $env:TEMP ('pelix-inst-smoke-' + [guid]::NewGuid().ToString('N').Substring(0, 8))
$proc = $null

try {
  $ip = Start-Process -FilePath $Setup -ArgumentList '/VERYSILENT', '/SUPPRESSMSGBOXES', '/NORESTART', '/CURRENTUSER', "/LOG=$installLog" -PassThru -Wait
  Check 'silent per-user installation exit code 0' ($ip.ExitCode -eq 0) "exit=$($ip.ExitCode)"
  $exe = Join-Path $installDir 'Pelix.ChromiumProto.exe'
  $unins = Join-Path $installDir 'unins000.exe'
  Check 'installed to %LOCALAPPDATA%\Programs\PELIX-ChromiumProto' ((Test-Path -LiteralPath $exe) -and (Test-Path -LiteralPath $unins)) $installDir
  $files = Get-ChildItem -LiteralPath $installDir -Recurse -File -ErrorAction SilentlyContinue | Measure-Object Length -Sum
  Check 'installed payload includes CEF runtime' ((Test-Path -LiteralPath (Join-Path $installDir 'CefSharp.BrowserSubprocess.exe')) -and ($files.Sum -gt 400MB)) ("{0:N1} MB, {1} files" -f ($files.Sum / 1MB), $files.Count)
  $entry = Get-PrototypeRegistryEntries | Select-Object -First 1
  Check 'per-user uninstall entry registered (HKCU)' ([bool]$entry -and ($entry.InstallLocation.TrimEnd('\') -eq $installDir)) ("DisplayName=$($entry.DisplayName); InstallLocation=$($entry.InstallLocation)")
  $runKeys = @('HKCU:\Software\Microsoft\Windows\CurrentVersion\Run', 'HKLM:\Software\Microsoft\Windows\CurrentVersion\Run')
  $autoStart = @($runKeys | ForEach-Object { (Get-ItemProperty $_ -ErrorAction SilentlyContinue).PSObject.Properties } | Where-Object { $_.Value -like '*PELIX-ChromiumProto*' })
  Check 'no autostart entries created' ($autoStart.Count -eq 0)

  $p = Start-Process -FilePath $exe -ArgumentList "--userdata=`"$ud`"", '--no-restore' -PassThru
  $proc = $p
  $win = $null
  $deadline = (Get-Date).AddSeconds(20)
  while ((Get-Date) -lt $deadline -and -not $p.HasExited) {
    $info = & powershell -NoProfile -ExecutionPolicy Bypass -File (Join-Path $PSScriptRoot 'window-info.ps1') -TargetPid $p.Id | ConvertFrom-Json
    if ($info.hwnd -ne 0 -and $info.width -gt 200) { $win = $info; break }
    Start-Sleep -Milliseconds 500
  }
  Check 'installed prototype starts and shows a visible window' ([bool]$win -and $win.width -ge 600 -and $win.height -ge 400) $(if ($win) { "title='$($win.title)' $($win.width)x$($win.height)" } else { 'no window' })
  $subs = @(Get-CimInstance Win32_Process | Where-Object { $_.Name -eq 'CefSharp.BrowserSubprocess.exe' -and $_.CommandLine -like "*$ud*" })
  Check 'installed prototype launches CEF subprocesses with isolated userdata' ($subs.Count -ge 3) "subprocesses=$($subs.Count)"
  Check 'real %APPDATA%\PELIX unchanged after prototype launch' ((Get-DirFingerprint $realData) -eq $realBefore)

  if ($p -and -not $p.HasExited) {
    & powershell -NoProfile -ExecutionPolicy Bypass -File (Join-Path $PSScriptRoot 'close-window.ps1') -TargetPid $p.Id | Out-Null
    $p.WaitForExit(15000) | Out-Null
    Check 'graceful window close exits installed prototype (exit 0)' ($p.HasExited -and $p.ExitCode -eq 0) "exited=$($p.HasExited) exit=$(if ($p.HasExited) { $p.ExitCode } else { 'n/a' })"
    if (-not $p.HasExited) { Stop-Process -Id $p.Id -Force -ErrorAction SilentlyContinue }
  }
  Start-Sleep -Milliseconds 800
  $left = @(Get-CimInstance Win32_Process | Where-Object { ($_.Name -eq 'CefSharp.BrowserSubprocess.exe' -and $_.CommandLine -like "*$ud*") -or $_.Name -eq 'Pelix.ChromiumProto.exe' })
  Check 'no leftover prototype processes after exit' ($left.Count -eq 0) "leftover=$($left.Count)"
  Remove-Item -LiteralPath $ud -Recurse -Force -ErrorAction SilentlyContinue

  $up = Start-Process -FilePath $unins -ArgumentList '/VERYSILENT', '/SUPPRESSMSGBOXES', '/NORESTART', "/LOG=$uninstallLog" -PassThru
  $gone = Wait-Gone $installDir 60
  $up.WaitForExit(30000) | Out-Null
  Check 'silent uninstall removes the install directory' $gone $installDir
  $regLeft = (Get-PrototypeRegistryEntries).Count
  Check 'silent uninstall removes HKCU uninstall entry' ($regLeft -eq 0) "remaining=$regLeft"
  Check 'real %APPDATA%\PELIX unchanged after silent uninstall' ((Get-DirFingerprint $realData) -eq $realBefore)
  Check 'prototype data dir not deleted by silent uninstall (no prompt)' ((Get-DirFingerprint $dataDir) -eq $protoDataBefore)
  $realProgramAfter = if (Test-Path -LiteralPath $realProgram) { Get-DirFingerprint $realProgram } else { 'absent' }
  Check 'real PELIX program dir untouched' ($realProgramAfter -eq $realProgramBefore)
}
finally {
  if ($proc -and -not $proc.HasExited) { Stop-Process -Id $proc.Id -Force -ErrorAction SilentlyContinue }
  $stray = @(Get-CimInstance Win32_Process | Where-Object { ($_.Name -eq 'CefSharp.BrowserSubprocess.exe' -and $_.CommandLine -like "*$ud*") -or ($_.Name -eq 'Pelix.ChromiumProto.exe' -and $_.ExecutablePath -like '*\PELIX-ChromiumProto\*') })
  foreach ($s in $stray) { Stop-Process -Id $s.ProcessId -Force -ErrorAction SilentlyContinue }
  Remove-Item -LiteralPath $ud -Recurse -Force -ErrorAction SilentlyContinue
}

Write-Output ("installer smoke: {0} passed, {1} failed" -f $passed, $failed)
if ($failed -gt 0) { exit 1 }
