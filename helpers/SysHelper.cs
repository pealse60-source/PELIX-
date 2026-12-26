// PELIX system monitor helper. Real CPU / RAM / network / GPU (NVIDIA via nvidia-smi) sampling.
// Built with the .NET Framework 4 csc.exe shipped with Windows 10; no installer or SDK required.
using System;
using System.Diagnostics;
using System.Globalization;
using System.IO;
using System.Net.NetworkInformation;
using System.Runtime.InteropServices;
using System.Text;
using System.Threading;

namespace Pelix {
  static class SysHelper {
    [StructLayout(LayoutKind.Sequential)]
    struct FILETIME { public uint Low; public uint High; }
    [StructLayout(LayoutKind.Sequential, CharSet = CharSet.Auto)]
    class MEMORYSTATUSEX {
      public uint dwLength = (uint)Marshal.SizeOf(typeof(MEMORYSTATUSEX));
      public uint dwMemoryLoad;
      public ulong ullTotalPhys, ullAvailPhys, ullTotalPageFile, ullAvailPageFile, ullTotalVirtual, ullAvailVirtual, ullAvailExtendedVirtual;
    }
    [DllImport("kernel32.dll", SetLastError = true)] static extern bool GetSystemTimes(out FILETIME idle, out FILETIME kernel, out FILETIME user);
    [DllImport("kernel32.dll", SetLastError = true)] static extern bool GlobalMemoryStatusEx([In, Out] MEMORYSTATUSEX lpBuffer);

    static ulong ToU64(FILETIME ft) { return ((ulong)ft.High << 32) | ft.Low; }
    static string Inv(double v) { return v.ToString("0.##", CultureInfo.InvariantCulture); }
    static string Esc(string s) {
      if (s == null) return "";
      return s.Replace("\\", "\\\\").Replace("\"", "\\\"").Replace("\r", " ").Replace("\n", " ");
    }

    static string nvidiaSmi = null;
    static string gpuName = null;
    static double gpuUtil = -1, gpuMemUsed = -1, gpuTemp = -1;
    static DateTime lastGpu = DateTime.MinValue;

    static string FindSmi() {
      string[] candidates = {
        Path.Combine(Environment.SystemDirectory, "nvidia-smi.exe"),
        @"C:\Program Files\NVIDIA Corporation\NVSMI\nvidia-smi.exe"
      };
      foreach (var c in candidates) if (File.Exists(c)) return c;
      string path = Environment.GetEnvironmentVariable("PATH") ?? "";
      foreach (var dir in path.Split(';')) {
        try { var p = Path.Combine(dir.Trim(), "nvidia-smi.exe"); if (File.Exists(p)) return p; } catch {}
      }
      return null;
    }

    static void RefreshGpu() {
      if (nvidiaSmi == null) nvidiaSmi = FindSmi() ?? "";
      if (nvidiaSmi.Length == 0) return;
      try {
        var psi = new ProcessStartInfo(nvidiaSmi, "--query-gpu=name,utilization.gpu,memory.used,memory.total,temperature.gpu --format=csv,noheader,nounits");
        psi.UseShellExecute = false; psi.RedirectStandardOutput = true; psi.RedirectStandardError = true; psi.CreateNoWindow = true;
        using (var p = Process.Start(psi)) {
          string line = p.StandardOutput.ReadLine();
          if (!p.WaitForExit(1800)) { try { p.Kill(); } catch {} return; }
          if (line == null) return;
          var parts = line.Split(',');
          if (parts.Length >= 5) {
            gpuName = parts[0].Trim();
            double.TryParse(parts[1].Trim(), NumberStyles.Float, CultureInfo.InvariantCulture, out gpuUtil);
            double.TryParse(parts[2].Trim(), NumberStyles.Float, CultureInfo.InvariantCulture, out gpuMemUsed);
            double.TryParse(parts[4].Trim(), NumberStyles.Float, CultureInfo.InvariantCulture, out gpuTemp);
          }
        }
      } catch {}
    }

    static string GpuJson() {
      if (gpuName == null) {
        if (nvidiaSmi == null) nvidiaSmi = FindSmi() ?? "";
        if (nvidiaSmi.Length == 0) return "null";
        return "{\"name\":null,\"utilPercent\":null,\"memUsedMb\":null,\"memTotalMb\":null,\"tempC\":null,\"source\":\"nvidia-smi (ожидание)\"}";
      }
      return "{\"name\":\"" + Esc(gpuName) + "\",\"utilPercent\":" + Inv(gpuUtil) + ",\"memUsedMb\":" + Inv(gpuMemUsed) + ",\"tempC\":" + Inv(gpuTemp) + ",\"source\":\"nvidia-smi\"}";
    }

    static void Main(string[] args) {
      // Built as a GUI-subsystem helper (no conhost.exe window): stdout/stdin are pipes, not a console.
      // Console.OutputEncoding throws without a console, so force UTF-8 on the redirected stream directly.
      try { Console.OutputEncoding = new UTF8Encoding(false); } catch { }
      try { Console.SetOut(new StreamWriter(Console.OpenStandardOutput(), new UTF8Encoding(false)) { AutoFlush = true }); } catch { }
      int interval = 1500;
      for (int i = 0; i < args.Length - 1; i++) if (args[i] == "--interval") int.TryParse(args[i + 1], out interval);
      if (interval < 500) interval = 500;
      // Exit when the parent closes stdin (prevents orphan helper processes).
      bool watchStdin = Array.IndexOf(args, "--stdin") >= 0;
      if (watchStdin) {
        var stdinThread = new Thread(() => { try { while (Console.In.ReadLine() != null) { } } catch {} Environment.Exit(0); });
        stdinThread.IsBackground = true; stdinThread.Start();
      }

      FILETIME i0, k0, u0; GetSystemTimes(out i0, out k0, out u0);
      ulong lastIdle = ToU64(i0), lastKernel = ToU64(k0), lastUser = ToU64(u0);
      long lastRx = 0, lastTx = 0; bool first = true;
      var sw = Stopwatch.StartNew(); long lastMs = sw.ElapsedMilliseconds;
      while (true) {
        Thread.Sleep(interval);
        FILETIME i1, k1, u1; GetSystemTimes(out i1, out k1, out u1);
        ulong idle = ToU64(i1), kernel = ToU64(k1), user = ToU64(u1);
        ulong dIdle = idle - lastIdle, dKernel = kernel - lastKernel, dUser = user - lastUser;
        double cpu = 0; ulong total = dKernel + dUser;
        if (total > 0) cpu = Math.Round(100.0 * (double)(total - dIdle) / total, 1);
        if (cpu < 0) cpu = 0; if (cpu > 100) cpu = 100;
        lastIdle = idle; lastKernel = kernel; lastUser = user;

        var mem = new MEMORYSTATUSEX(); GlobalMemoryStatusEx(mem);
        double totalMb = mem.ullTotalPhys / 1048576.0, usedMb = (mem.ullTotalPhys - mem.ullAvailPhys) / 1048576.0;
        double ramPct = totalMb > 0 ? Math.Round(usedMb * 100.0 / totalMb, 1) : 0;

        long rx = 0, tx = 0;
        try {
          foreach (var ni in NetworkInterface.GetAllNetworkInterfaces()) {
            if (ni.OperationalStatus != OperationalStatus.Up || ni.NetworkInterfaceType == NetworkInterfaceType.Loopback) continue;
            var st = ni.GetIPv4Statistics(); rx += st.BytesReceived; tx += st.BytesSent;
          }
        } catch {}
        long nowMs = sw.ElapsedMilliseconds; double dt = Math.Max(0.2, (nowMs - lastMs) / 1000.0);
        double rxBps = first ? 0 : Math.Max(0, (rx - lastRx) / dt), txBps = first ? 0 : Math.Max(0, (tx - lastTx) / dt);
        lastRx = rx; lastTx = tx; lastMs = nowMs; first = false;

        if ((DateTime.UtcNow - lastGpu).TotalSeconds >= 3) { RefreshGpu(); lastGpu = DateTime.UtcNow; }

        Console.WriteLine("{\"t\":" + DateTimeOffset.UtcNow.ToUnixTimeMilliseconds() +
          ",\"cpuPercent\":" + Inv(cpu) +
          ",\"ramUsedMb\":" + Inv(usedMb) + ",\"ramTotalMb\":" + Inv(totalMb) + ",\"ramPercent\":" + Inv(ramPct) +
          ",\"netRxBps\":" + Inv(rxBps) + ",\"netTxBps\":" + Inv(txBps) +
          ",\"gpu\":" + GpuJson() + "}");
        Console.Out.Flush();
      }
    }
  }
}
