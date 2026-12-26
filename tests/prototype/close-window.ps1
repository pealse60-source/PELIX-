param([int]$TargetPid)
# Polite close: posts WM_CLOSE to the prototype's own top-level window (what pressing the X does).
Add-Type @'
using System;
using System.Runtime.InteropServices;
public static class PelixCloseWin {
  [DllImport("user32.dll")] public static extern bool PostMessage(IntPtr h, uint msg, IntPtr w, IntPtr l);
}
'@
$p = Get-Process -Id $TargetPid -ErrorAction SilentlyContinue
if (-not $p) { exit 0 }
if ($p.MainWindowHandle -ne [IntPtr]::Zero) {
  [PelixCloseWin]::PostMessage($p.MainWindowHandle, 0x0010, [IntPtr]::Zero, [IntPtr]::Zero) | Out-Null
}
