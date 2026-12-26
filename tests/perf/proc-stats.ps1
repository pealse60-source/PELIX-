param([int]$RootPid)
# Returns resource usage for a process tree (root + all descendants) as JSON.
# Used by tests/perf/bench.js against the old Electron PELIX, the Chromium prototype and Google Chrome.
[Console]::OutputEncoding = [System.Text.Encoding]::UTF8
$procs = @(Get-CimInstance Win32_Process -Property ProcessId, ParentProcessId | Select-Object ProcessId, ParentProcessId)
$children = @{}
foreach ($p in $procs) {
  $pp = [int]$p.ParentProcessId
  if (-not $children.ContainsKey($pp)) { $children[$pp] = New-Object System.Collections.Generic.List[int] }
  $children[$pp].Add([int]$p.ProcessId)
}
$ids = New-Object System.Collections.Generic.List[int]
$queue = New-Object System.Collections.Generic.Queue[int]
$queue.Enqueue($RootPid)
while ($queue.Count -gt 0) {
  $id = $queue.Dequeue()
  if ($ids.Contains($id)) { continue }
  $ids.Add($id)
  if ($children.ContainsKey($id)) { foreach ($c in $children[$id]) { $queue.Enqueue($c) } }
}
$ws = 0.0; $priv = 0.0; $cpu = 0.0; $count = 0
$list = @()
foreach ($id in $ids) {
  $gp = Get-Process -Id $id -ErrorAction SilentlyContinue
  if (-not $gp) { continue }
  $count++
  $ws += $gp.WorkingSet64
  $priv += $gp.PrivateMemorySize64
  try { $cpu += $gp.CPU } catch { }
  $list += @{ name = $gp.ProcessName; pid = $id; wsMB = [math]::Round($gp.WorkingSet64 / 1MB, 1); privMB = [math]::Round($gp.PrivateMemorySize64 / 1MB, 1) }
}
@{ rootPid = $RootPid; count = $count; wsMB = [math]::Round($ws / 1MB, 1); privMB = [math]::Round($priv / 1MB, 1); cpuSec = [math]::Round($cpu, 2); procs = $list } | ConvertTo-Json -Compress -Depth 4
