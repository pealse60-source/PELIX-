param([int]$RootPid)
# Closes the root window of a process politely (WM_CLOSE), same as pressing the window's X button.
Add-Type @'
using System;
using System.Runtime.InteropServices;
public static class PelixCloseWindow {
  [DllImport("user32.dll")] public static extern bool PostMessage(IntPtr h, uint msg, IntPtr w, IntPtr l);
}
'@
$p = Get-Process -Id $RootPid -ErrorAction SilentlyContinue
if ($p -and $p.MainWindowHandle -ne [IntPtr]::Zero) { [PelixCloseWindow]::PostMessage($p.MainWindowHandle, 0x0010, [IntPtr]::Zero, [IntPtr]::Zero) | Out-Null }
