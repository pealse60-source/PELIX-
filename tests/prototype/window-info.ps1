param([int]$TargetPid)
# Returns window geometry/title of the prototype window as JSON (for tests/prototype/proto-smoke.js).
[Console]::OutputEncoding = [System.Text.Encoding]::UTF8
Add-Type @'
using System;
using System.Runtime.InteropServices;
using System.Text;
public static class PelixWinInfo {
  [StructLayout(LayoutKind.Sequential)] public struct RECT { public int L, T, R, B; }
  [DllImport("user32.dll")] public static extern bool GetWindowRect(IntPtr h, out RECT r);
  [DllImport("user32.dll", CharSet = CharSet.Unicode)] public static extern int GetWindowText(IntPtr h, StringBuilder sb, int max);
}
'@
$p = Get-Process -Id $TargetPid -ErrorAction SilentlyContinue
if (-not $p) { '{"hwnd":0,"title":"","width":0,"height":0,"x":0,"y":0}'; exit 0 }
$h = $p.MainWindowHandle
if ($h -eq [IntPtr]::Zero) { '{"hwnd":0,"title":"","width":0,"height":0,"x":0,"y":0}'; exit 0 }
$r = New-Object PelixWinInfo+RECT
[PelixWinInfo]::GetWindowRect($h, [ref]$r) | Out-Null
$sb = New-Object System.Text.StringBuilder 512
[PelixWinInfo]::GetWindowText($h, $sb, 512) | Out-Null
$o = @{ hwnd = [int64]$h; title = $sb.ToString(); width = ($r.R - $r.L); height = ($r.B - $r.T); x = $r.L; y = $r.T }
$o | ConvertTo-Json -Compress
