// PELIX foreground game watcher. Uses documented Win32 APIs only (no injection, no anti-cheat interaction).
using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.IO;
using System.Runtime.InteropServices;
using System.Text;
using System.Threading;

namespace Pelix {
  static class GameWatcher {
    [StructLayout(LayoutKind.Sequential)] struct RECT { public int Left, Top, Right, Bottom; }
    [StructLayout(LayoutKind.Sequential)] struct MONITORINFO { public int cbSize; public RECT rcMonitor; public RECT rcWork; public uint dwFlags; }
    [StructLayout(LayoutKind.Sequential, CharSet = CharSet.Unicode)] struct PROCESSENTRY32W {
      public uint dwSize; public uint cntUsage; public uint th32ProcessID; public IntPtr th32DefaultHeapID; public uint th32ModuleID;
      public uint cntThreads; public uint th32ParentProcessID; public int pcPriClassBase; public uint dwFlags;
      [MarshalAs(UnmanagedType.ByValTStr, SizeConst = 260)] public string szExeFile;
    }
    [DllImport("user32.dll")] static extern IntPtr GetForegroundWindow();
    [DllImport("user32.dll")] static extern uint GetWindowThreadProcessId(IntPtr hWnd, out uint pid);
    [DllImport("user32.dll")] static extern bool GetWindowRect(IntPtr hWnd, out RECT rect);
    [DllImport("user32.dll")] static extern bool IsWindowVisible(IntPtr hWnd);
    [DllImport("user32.dll", CharSet = CharSet.Unicode)] static extern int GetWindowText(IntPtr hWnd, StringBuilder sb, int max);
    [DllImport("user32.dll")] static extern IntPtr MonitorFromWindow(IntPtr hwnd, uint flags);
    [DllImport("user32.dll", CharSet = CharSet.Unicode)] static extern bool GetMonitorInfo(IntPtr hmon, ref MONITORINFO mi);
    [DllImport("user32.dll", EntryPoint = "GetWindowLongPtrW")] static extern IntPtr GetWindowLongPtr(IntPtr hWnd, int index);
    [DllImport("kernel32.dll", SetLastError = true)] static extern IntPtr CreateToolhelp32Snapshot(uint flags, uint pid);
    [DllImport("kernel32.dll", CharSet = CharSet.Unicode)] static extern bool Process32FirstW(IntPtr snap, ref PROCESSENTRY32W pe);
    [DllImport("kernel32.dll", CharSet = CharSet.Unicode)] static extern bool Process32NextW(IntPtr snap, ref PROCESSENTRY32W pe);
    [DllImport("kernel32.dll")] static extern bool CloseHandle(IntPtr h);
    [DllImport("kernel32.dll")] static extern IntPtr OpenProcess(uint access, bool inherit, uint pid);
    [DllImport("kernel32.dll", CharSet = CharSet.Unicode)] static extern bool QueryFullProcessImageNameW(IntPtr h, uint flags, StringBuilder sb, ref uint size);

    // Processes that are fullscreen for non-gaming reasons. Compared case-insensitively without ".exe".
    static readonly HashSet<string> Excluded = new HashSet<string>(StringComparer.OrdinalIgnoreCase) {
      "explorer","applicationframehost","searchapp","searchhost","shellexperiencehost","startmenuexperiencehost",
      "textinputhost","lockapp","dwm","systemsettings","taskmgr","pelix","electron","chrome","msedge","firefox",
      "opera","launcher","brave","vivaldi","iexplore","vlc","mpv","wmplayer","potplayer","mediaplayer","music.ui",
      "video.ui","microsoft.media.player","photos","notepad","code","windowsterminal","cmd","powershell","pwsh",
      "winword","excel","powerpnt","outlook","acrord32","acrobat","obs64","obs32","discord","telegram","slack",
      "zoomit","snippingtool","screenclippinghost","magnify","narrator","osk","tabtip","securityhealthsystray"
    };

    static string GetProcessName(uint pid) {
      IntPtr snap = CreateToolhelp32Snapshot(0x00000002, 0);
      string found = null;
      if (snap != new IntPtr(-1)) {
        var pe = new PROCESSENTRY32W(); pe.dwSize = (uint)Marshal.SizeOf(typeof(PROCESSENTRY32W));
        if (Process32FirstW(snap, ref pe)) {
          do { if (pe.th32ProcessID == pid) { found = pe.szExeFile; break; } } while (Process32NextW(snap, ref pe));
        }
        CloseHandle(snap);
      }
      if (found == null) { try { found = Process.GetProcessById((int)pid).ProcessName + ".exe"; } catch { found = "unknown.exe"; } }
      return found;
    }

    static string GetExePath(uint pid) {
      IntPtr h = OpenProcess(0x1000, false, pid);
      if (h == IntPtr.Zero) return null;
      try {
        var sb = new StringBuilder(1024); uint size = (uint)sb.Capacity;
        if (QueryFullProcessImageNameW(h, 0, sb, ref size)) return sb.ToString();
      } finally { CloseHandle(h); }
      return null;
    }

    static string Esc(string s) {
      if (s == null) return "";
      var sb = new StringBuilder();
      foreach (char c in s) {
        if (c == '\\') sb.Append("\\\\"); else if (c == '"') sb.Append("\\\""); else if (c == '\r' || c == '\n' || c == '\t') sb.Append(' '); else if (c >= 32) sb.Append(c);
      }
      return sb.ToString();
    }

    static bool IsFullscreen(IntPtr hWnd) {
      RECT r; if (!GetWindowRect(hWnd, out r)) return false;
      IntPtr mon = MonitorFromWindow(hWnd, 2); var mi = new MONITORINFO(); mi.cbSize = Marshal.SizeOf(typeof(MONITORINFO));
      if (!GetMonitorInfo(mon, ref mi)) return false;
      int w = r.Right - r.Left, h = r.Bottom - r.Top;
      int mw = mi.rcMonitor.Right - mi.rcMonitor.Left, mh = mi.rcMonitor.Bottom - mi.rcMonitor.Top;
      return r.Left <= mi.rcMonitor.Left + 2 && r.Top <= mi.rcMonitor.Top + 2 && r.Right >= mi.rcMonitor.Right - 2 && r.Bottom >= mi.rcMonitor.Bottom - 2 && w >= mw - 4 && h >= mh - 4;
    }

    static void Main(string[] args) {
      // Built as a GUI-subsystem helper (no conhost.exe window): stdout/stdin are pipes, not a console.
      // Console.OutputEncoding throws without a console, so force UTF-8 on the redirected stream directly.
      try { Console.OutputEncoding = new UTF8Encoding(false); } catch { }
      try { Console.SetOut(new StreamWriter(Console.OpenStandardOutput(), new UTF8Encoding(false)) { AutoFlush = true }); } catch { }
      int interval = 1500; var watch = new HashSet<string>(StringComparer.OrdinalIgnoreCase);
      for (int i = 0; i < args.Length; i++) {
        if (args[i] == "--interval" && i + 1 < args.Length) int.TryParse(args[i + 1], out interval);
        if (args[i] == "--watchlist" && i + 1 < args.Length) {
          foreach (var p in args[i + 1].Split(';')) if (p.Trim().Length > 0) watch.Add(Normalize(p.Trim()));
        }
      }
      if (interval < 500) interval = 500;
      if (Array.IndexOf(args, "--stdin") >= 0) {
        var stdinThread = new Thread(() => { try { while (Console.In.ReadLine() != null) { } } catch {} Environment.Exit(0); });
        stdinThread.IsBackground = true; stdinThread.Start();
      }

      bool lastGame = false; string lastProc = ""; string lastTitle = ""; uint lastPid = 0; string lastPath = null;
      while (true) {
        bool game = false; string proc = ""; string title = ""; uint pid = 0; string path = null; bool fullscreen = false;
        try {
          IntPtr hWnd = GetForegroundWindow();
          if (hWnd != IntPtr.Zero && IsWindowVisible(hWnd)) {
            GetWindowThreadProcessId(hWnd, out pid);
            proc = GetProcessName(pid);
            var sb = new StringBuilder(512); GetWindowText(hWnd, sb, sb.Capacity); title = sb.ToString();
            string key = Normalize(proc);
            fullscreen = IsFullscreen(hWnd);
            bool excluded = Excluded.Contains(key) || key.StartsWith("pelix");
            bool watched = watch.Contains(key);
            if (!excluded && (fullscreen || watched)) { game = true; path = GetExePath(pid); }
          }
        } catch {}
        if (game != lastGame || proc != lastProc || pid != lastPid || title != lastTitle) {
          lastGame = game; lastProc = proc; lastPid = pid; lastTitle = title; lastPath = path;
          if (game) {
            Console.WriteLine("{\"game\":true,\"process\":\"" + Esc(proc) + "\",\"processKey\":\"" + Esc(Normalize(proc)) + "\",\"pid\":" + pid +
              ",\"title\":\"" + Esc(title) + "\",\"path\":\"" + Esc(path ?? "") + "\",\"fullscreen\":" + (fullscreen ? "true" : "false") +
              ",\"timestamp\":" + DateTimeOffset.UtcNow.ToUnixTimeMilliseconds() + "}");
          } else {
            Console.WriteLine("{\"game\":false,\"timestamp\":" + DateTimeOffset.UtcNow.ToUnixTimeMilliseconds() + "}");
          }
          Console.Out.Flush();
        }
        Thread.Sleep(interval);
      }
    }

    static string Normalize(string name) {
      string n = name.Trim().ToLowerInvariant();
      if (n.EndsWith(".exe")) n = n.Substring(0, n.Length - 4);
      return n;
    }
  }
}
