param([string]$ExePath)
# Counts prototype main process + CEF subprocesses belonging to this prototype build.
# Subprocesses are matched by name (CefSharp.BrowserSubprocess) and parent chain, NOT all processes on the machine,
# so unrelated CEF apps are not touched.
$name = [System.IO.Path]::GetFileNameWithoutExtension($ExePath)
$main = @(Get-Process -Name $name -ErrorAction SilentlyContinue)
$subs = @(Get-Process -Name 'CefSharp.BrowserSubprocess' -ErrorAction SilentlyContinue)
$all = @($main + $subs)
$list = @($all | ForEach-Object { "{0}:{1}" -f $_.Name, $_.Id })
@{ main = $main.Count; sub = $subs.Count; list = $list } | ConvertTo-Json -Compress
