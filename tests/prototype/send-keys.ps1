param([int]$TargetPid, [string]$Keys, [int]$DelayMs = 180)
# Brings the prototype window to the foreground and injects REAL keyboard input through SendInput
# (actual virtual-key codes for shortcuts, Unicode packets for text). Used only by the automated
# prototype smoke test to exercise the real UI shortcuts and the omnibox.
#
# Mini syntax (subset of SendKeys plus real shortcuts):
#   ^  Ctrl prefix      +  Shift prefix      %  Alt prefix
#   {ENTER} {TAB} {ESC} {F5} {BACKSPACE}    named keys
#   ^{TAB}  ^+{TAB}  ^l  ^t  ^w  ^+n  %{LEFT} %{RIGHT}
#   any other characters are typed as literal text
Add-Type -AssemblyName System.Windows.Forms
Add-Type @'
using System;
using System.Runtime.InteropServices;
public static class PelixKeyWin {
  [DllImport("user32.dll")] public static extern bool SetForegroundWindow(IntPtr h);
  [DllImport("user32.dll")] public static extern bool ShowWindow(IntPtr h, int n);
  [DllImport("user32.dll")] public static extern bool BringWindowToTop(IntPtr h);
  [DllImport("user32.dll")] public static extern IntPtr GetForegroundWindow();
  [DllImport("user32.dll")] public static extern uint GetWindowThreadProcessId(IntPtr h, out uint pid);
  [DllImport("user32.dll")] public static extern bool AttachThreadInput(uint a, uint b, bool attach);
  [DllImport("kernel32.dll")] public static extern uint GetCurrentThreadId();
}
public static class PelixInput {
  [StructLayout(LayoutKind.Sequential)] struct KEYBDINPUT { public ushort wVk; public ushort wScan; public uint dwFlags; public uint time; public IntPtr dwExtraInfo; }
  [StructLayout(LayoutKind.Explicit, Size = 40)] struct INPUT { [FieldOffset(0)] public uint type; [FieldOffset(8)] public KEYBDINPUT ki; }
  [DllImport("user32.dll", SetLastError = true)] static extern uint SendInput(uint n, INPUT[] inputs, int size);
  [DllImport("user32.dll")] static extern uint MapVirtualKey(uint code, uint mapType);
  const uint KEYUP = 2, UNICODE = 4;
  static void Send(uint flags, ushort vk, ushort scan) {
    var inp = new INPUT[1];
    inp[0].type = 1;
    inp[0].ki.wVk = vk; inp[0].ki.wScan = scan; inp[0].ki.dwFlags = flags;
    if (SendInput(1, inp, Marshal.SizeOf(typeof(INPUT))) != 1) throw new Exception("SendInput failed: " + Marshal.GetLastWin32Error());
  }
  static void KeyDown(ushort vk) { Send(0, vk, (ushort)MapVirtualKey(vk, 0)); }
  static void KeyUp(ushort vk) { Send(KEYUP, vk, (ushort)MapVirtualKey(vk, 0)); }
  public static void Shortcut(int mods, ushort vk) {
    if ((mods & 1) != 0) KeyDown(0x11);
    if ((mods & 2) != 0) KeyDown(0x10);
    if ((mods & 4) != 0) KeyDown(0x12);
    KeyDown(vk); KeyUp(vk);
    if ((mods & 4) != 0) KeyUp(0x12);
    if ((mods & 2) != 0) KeyUp(0x10);
    if ((mods & 1) != 0) KeyUp(0x11);
  }
  public static void AltTap() {
    KeyDown(0x12); KeyUp(0x12);
  }
  public static void TypeText(string text) {
    foreach (char c in text) {
      Send(UNICODE, 0, c);
      Send(UNICODE | KEYUP, 0, c);
    }
  }
}
'@
$p = Get-Process -Id $TargetPid -ErrorAction Stop
$h = $p.MainWindowHandle
if ($h -eq [IntPtr]::Zero) { throw "no main window for pid $TargetPid" }
[PelixKeyWin]::ShowWindow($h, 9) | Out-Null
$fg = [PelixKeyWin]::GetForegroundWindow()
$fgPid = [uint32]0
[PelixKeyWin]::GetWindowThreadProcessId($fg, [ref]$fgPid) | Out-Null
$cur = [PelixKeyWin]::GetCurrentThreadId()
if ($fgPid -ne 0) { [PelixKeyWin]::AttachThreadInput($cur, $fgPid, $true) | Out-Null }
[PelixKeyWin]::BringWindowToTop($h) | Out-Null
[PelixKeyWin]::SetForegroundWindow($h) | Out-Null
[PelixKeyWin]::AttachThreadInput($cur, $fgPid, $false) | Out-Null
Start-Sleep -Milliseconds $DelayMs
# Verify that the target window really owns the foreground; the shell's foreground lock may refuse the switch
# (e.g. while another app such as the IDE is in front). The documented workaround is a harmless Alt tap, which
# unlocks SetForegroundWindow for the next call. Retry a few times if needed.
for ($try = 0; $try -lt 5; $try++) {
  $curFg = [PelixKeyWin]::GetForegroundWindow()
  $curPid = [uint32]0
  [PelixKeyWin]::GetWindowThreadProcessId($curFg, [ref]$curPid) | Out-Null
  if ($curPid -eq $TargetPid) { break }
  if ($env:PELIX_DEBUG) { [Console]::Error.WriteLine("send-keys: foreground is pid $curPid (hwnd $curFg), expected pid $TargetPid; retry $try") }
  [PelixInput]::AltTap()
  $fg2 = [PelixKeyWin]::GetForegroundWindow()
  $fgPid2 = [uint32]0
  $fgThread2 = [PelixKeyWin]::GetWindowThreadProcessId($fg2, [ref]$fgPid2)
  $cur2 = [PelixKeyWin]::GetCurrentThreadId()
  if ($fgThread2 -ne 0) { [PelixKeyWin]::AttachThreadInput($cur2, $fgThread2, $true) | Out-Null }
  [PelixKeyWin]::BringWindowToTop($h) | Out-Null
  [PelixKeyWin]::SetForegroundWindow($h) | Out-Null
  if ($fgThread2 -ne 0) { [PelixKeyWin]::AttachThreadInput($cur2, $fgThread2, $false) | Out-Null }
  Start-Sleep -Milliseconds 250
}

$vv = @{ 'ENTER' = 0x0D; 'TAB' = 0x09; 'ESC' = 0x1B; 'F5' = 0x74; 'BACKSPACE' = 0x08; 'LEFT' = 0x25; 'RIGHT' = 0x27 }
$i = 0
$text = New-Object System.Text.StringBuilder
function FlushText {
  if ($text.Length -gt 0) { [PelixInput]::TypeText($text.ToString()); $text.Clear() | Out-Null; Start-Sleep -Milliseconds 15 }
}
while ($i -lt $Keys.Length) {
  $c = $Keys[$i]
  if ($c -eq '^' -or $c -eq '+' -or $c -eq '%') {
    $mods = 0
    while ($i -lt $Keys.Length -and ($Keys[$i] -eq '^' -or $Keys[$i] -eq '+' -or $Keys[$i] -eq '%')) {
      if ($Keys[$i] -eq '^') { $mods = $mods -bor 1 } elseif ($Keys[$i] -eq '+') { $mods = $mods -bor 2 } else { $mods = $mods -bor 4 }
      $i++
    }
    if ($i -ge $Keys.Length) { break }
    FlushText
    if ($Keys[$i] -eq '{') {
      $end = $Keys.IndexOf('}', $i)
      $name = $Keys.Substring($i + 1, $end - $i - 1).ToUpperInvariant()
      $vk = [int]$vv[$name]
      if ($vk -eq 0) { throw "unknown key {$name}" }
      [PelixInput]::Shortcut($mods, [uint16]$vk)
      $i = $end + 1
    } else {
      $ch = [char]([string]$Keys[$i]).ToUpperInvariant()[0]
      [PelixInput]::Shortcut($mods, [uint16][int]$ch)
      $i++
    }
    Start-Sleep -Milliseconds 40
    continue
  }
  if ($c -eq '{') {
    $end = $Keys.IndexOf('}', $i)
    $name = $Keys.Substring($i + 1, $end - $i - 1).ToUpperInvariant()
    $vk = [int]$vv[$name]
    if ($vk -eq 0) { throw "unknown key {$name}" }
    FlushText
    [PelixInput]::Shortcut(0, [uint16]$vk)
    $i = $end + 1
    Start-Sleep -Milliseconds 30
    continue
  }
  [void]$text.Append($c)
  $i++
}
FlushText
Start-Sleep -Milliseconds 60
