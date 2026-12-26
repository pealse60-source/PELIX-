param([string]$ExePath)
# Emergency cleanup used only by the test's finally-block (after the app failed to close by itself).
$name = [System.IO.Path]::GetFileNameWithoutExtension($ExePath)
Get-Process -Name $name -ErrorAction SilentlyContinue | Stop-Process -Force -ErrorAction SilentlyContinue
Get-Process -Name 'CefSharp.BrowserSubprocess' -ErrorAction SilentlyContinue | Stop-Process -Force -ErrorAction SilentlyContinue
