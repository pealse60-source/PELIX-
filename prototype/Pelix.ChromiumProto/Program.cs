using System;
using System.Diagnostics;
using System.IO;
using System.Windows.Forms;
using CefSharp;
using CefSharp.WinForms;

namespace Pelix.ChromiumProto
{
    public sealed class LaunchOptions
    {
        public bool Private;
        public string ProfileId = "";
        public string UserDataDir = "";
        public string Url = "";
        public int RemoteDebuggingPort;
        public bool NoRestore;

        public static LaunchOptions Parse(string[] args)
        {
            var o = new LaunchOptions();
            foreach (var raw in args)
            {
                var a = raw ?? "";
                if (a == "--private" || a == "--incognito") o.Private = true;
                else if (a == "--no-restore") o.NoRestore = true;
                else if (a.StartsWith("--profile=", StringComparison.Ordinal)) o.ProfileId = a.Substring("--profile=".Length);
                else if (a.StartsWith("--userdata=", StringComparison.Ordinal)) o.UserDataDir = a.Substring("--userdata=".Length).Trim('"');
                else if (a.StartsWith("--url=", StringComparison.Ordinal)) o.Url = a.Substring("--url=".Length);
                else if (a.StartsWith("--remote-debugging-port=", StringComparison.Ordinal))
                {
                    int port;
                    if (int.TryParse(a.Substring("--remote-debugging-port=".Length), out port) && port > 0 && port < 65536) o.RemoteDebuggingPort = port;
                }
            }
            if (string.IsNullOrEmpty(o.UserDataDir)) o.UserDataDir = ProfileStore.DefaultUserDataDir();
            o.UserDataDir = Path.GetFullPath(o.UserDataDir);
            if (o.Url.Length > 0 && !IsAllowedStartUrl(o.Url)) o.Url = "";
            return o;
        }

        public static bool IsAllowedStartUrl(string url)
        {
            return url.StartsWith("http://", StringComparison.OrdinalIgnoreCase)
                || url.StartsWith("https://", StringComparison.OrdinalIgnoreCase)
                || url.StartsWith("file:///", StringComparison.OrdinalIgnoreCase)
                || url.StartsWith("about:", StringComparison.OrdinalIgnoreCase);
        }
    }

    internal static class Program
    {
        public const string AppName = "PELIX";
        public const string ProtoVersion = "0.1.0";
        public const string ChromiumLine = "CEF 158 (CefSharp 158.0.70)";

        [STAThread]
        private static int Main(string[] args)
        {
            var opts = LaunchOptions.Parse(args);
            Application.EnableVisualStyles();
            Application.SetCompatibleTextRenderingDefault(false);

            var store = new ProfileStore(opts.UserDataDir);
            Application.SetUnhandledExceptionMode(UnhandledExceptionMode.CatchException);
            Application.ThreadException += (s, e) =>
            {
                try { store.Log("UI thread exception: " + e.Exception); } catch { }
            };
            AppDomain.CurrentDomain.UnhandledException += (s, e) =>
            {
                try { store.Log("AppDomain unhandled exception: " + e.ExceptionObject); } catch { }
            };
            ProfileInfo profile = null;
            string profileId = "private";
            if (!opts.Private)
            {
                var id = string.IsNullOrEmpty(opts.ProfileId) ? (store.Registry.activeProfileId ?? "p-main") : opts.ProfileId;
                profile = store.EnsureProfile(id);
                profileId = profile.id;
                store.Registry.activeProfileId = profile.id;
                store.SaveRegistry();
            }

            var baseDir = AppDomain.CurrentDomain.BaseDirectory;
            var profileDir = opts.Private ? Path.Combine(store.UserDataDir, "private-sessions", Guid.NewGuid().ToString("N")) : store.ProfileDir(profileId);
            Directory.CreateDirectory(profileDir);

            var settings = new CefSettings
            {
                BrowserSubprocessPath = Path.Combine(baseDir, "CefSharp.BrowserSubprocess.exe"),
                Locale = "ru",
                AcceptLanguageList = "ru-RU,ru,en-US,en",
                LogSeverity = LogSeverity.Warning,
                LogFile = Path.Combine(store.UserDataDir, "logs", "cef.log"),
                ResourcesDirPath = baseDir,
                LocalesDirPath = Path.Combine(baseDir, "locales"),
                PersistSessionCookies = !opts.Private,
                RemoteDebuggingPort = opts.RemoteDebuggingPort,
                WindowlessRenderingEnabled = false,
                MultiThreadedMessageLoop = true,
            };
            var cefUserData = Path.Combine(profileDir, "cef", "userdata");
            // Crashed private runs must not leave throwaway partitions behind: sweep stale ones (older than 1 h, so a
            // concurrently open private window of another process is never touched).
            if (!opts.Private)
            {
                try
                {
                    var privRoot = Path.Combine(store.UserDataDir, "private-sessions");
                    if (Directory.Exists(privRoot))
                        foreach (var d in Directory.GetDirectories(privRoot))
                        {
                            try { if (Directory.GetLastWriteTimeUtc(d) < DateTime.UtcNow.AddHours(-1)) Directory.Delete(d, true); } catch { }
                        }
                }
                catch { }
            }
            settings.CefCommandLineArgs.Add("autoplay-policy", "no-user-gesture-required");
            if (opts.Private)
            {
                // CachePath empty = in-memory (incognito) request context. Anything CEF still keeps on disk (e.g. the
                // Chromium root cache) is pinned to this process's throwaway directory, which is deleted on exit.
                settings.CachePath = "";
                settings.RootCachePath = Path.Combine(profileDir, "cef", "rootcache");
            }
            else
            {
                // Per-profile on-disk partition: cookies, localStorage, caches are isolated between profiles.
                settings.CachePath = Path.Combine(profileDir, "cef", "cache");
                settings.RootCachePath = Path.Combine(profileDir, "cef", "cache");
            }
            Directory.CreateDirectory(cefUserData);
            Directory.CreateDirectory(settings.RootCachePath);

            store.Log("PELIX Chromium prototype " + ProtoVersion + " starting; profile=" + profileId + " private=" + opts.Private
                + " cef=" + Cef.CefVersion + " chromium=" + Cef.ChromiumVersion + " remoteDebug=" + opts.RemoteDebuggingPort);

            if (!Cef.Initialize(settings, performDependencyCheck: true, browserProcessHandler: null))
            {
                store.Log("Cef.Initialize failed (check libcef.dll / CefSharp.BrowserSubprocess.exe next to the exe)");
                MessageBox.Show("Не удалось инициализировать Chromium (CEF). Подробности в logs\\cef.log.", AppName, MessageBoxButtons.OK, MessageBoxIcon.Error);
                return 2;
            }

            var exitCode = 0;
            try
            {
                using (var form = new MainForm(store, opts, profile, profileId, profileDir))
                {
                    Application.Run(form);
                }
            }
            catch (Exception ex)
            {
                store.Log("fatal UI error: " + ex);
                exitCode = 1;
            }
            finally
            {
                Cef.Shutdown();
                if (opts.Private)
                {
                    // Burn the throwaway private partition. CEF's child processes may keep files locked until this
                    // process has fully exited, so try in-process first and otherwise schedule a short post-exit clean.
                    for (int attempt = 0; attempt < 4; attempt++)
                    {
                        try { if (Directory.Exists(profileDir)) Directory.Delete(profileDir, true); } catch { }
                        if (!Directory.Exists(profileDir)) break;
                        System.Threading.Thread.Sleep(120);
                    }
                    if (Directory.Exists(profileDir))
                    {
                        try
                        {
                            // Child of this process, hidden console, waits ~2 s for our exit and removes the folder.
                            var psi = new ProcessStartInfo("cmd.exe", "/c ping -n 3 127.0.0.1 >nul & rmdir /s /q \"" + profileDir + "\"")
                            {
                                CreateNoWindow = true,
                                UseShellExecute = false,
                                WindowStyle = ProcessWindowStyle.Hidden
                            };
                            Process.Start(psi);
                            store.Log("private partition cleanup scheduled after exit");
                        }
                        catch (Exception ex) { store.Log("private cleanup schedule failed: " + ex.Message); }
                    }
                    else store.Log("private partition removed in-process");
                }
            }
            store.Log("PELIX prototype exited cleanly code=" + exitCode);
            return exitCode;
        }
    }
}
