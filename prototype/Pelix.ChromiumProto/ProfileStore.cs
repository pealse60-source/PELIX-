using System;
using System.Collections.Generic;
using System.IO;
using System.Text;
using System.Web.Script.Serialization;

namespace Pelix.ChromiumProto
{
    public sealed class ProfileInfo
    {
        public string id { get; set; }
        public string name { get; set; }
        public string color { get; set; }
        public long createdAt { get; set; }
    }

    public sealed class ProfileRegistry
    {
        public string activeProfileId { get; set; }
        public List<ProfileInfo> profiles { get; set; } = new List<ProfileInfo>();
    }

    public sealed class TabState
    {
        public string url { get; set; }
        public string title { get; set; }
        public bool pinned { get; set; }
    }

    public sealed class WindowBounds
    {
        public int x { get; set; }
        public int y { get; set; }
        public int width { get; set; }
        public int height { get; set; }
    }

    public sealed class SessionState
    {
        public WindowBounds bounds { get; set; }
        public bool maximized { get; set; }
        public int activeIndex { get; set; }
        public List<TabState> tabs { get; set; } = new List<TabState>();
    }

    /// <summary>
    /// Atomic JSON storage for the prototype. Layout is intentionally close to the old PELIX data
    /// (%APPDATA%\PELIX-Chromium\profiles.json + profiles\&lt;id&gt;\session.json), so the data migration tool
    /// (tools/migrate) can map old %APPDATA%\PELIX profile data into this layout.
    /// </summary>
    public sealed class ProfileStore
    {
        private static readonly JavaScriptSerializer Json = new JavaScriptSerializer { MaxJsonLength = 32 * 1024 * 1024 };
        private static readonly object LogLock = new object();

        public string UserDataDir { get; }
        public ProfileRegistry Registry { get; private set; }

        public ProfileStore(string userDataDir)
        {
            UserDataDir = Path.GetFullPath(userDataDir);
            Directory.CreateDirectory(UserDataDir);
            Directory.CreateDirectory(Path.Combine(UserDataDir, "logs"));
            Registry = LoadRegistry();
        }

        public static string DefaultUserDataDir()
        {
            return Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.ApplicationData), "PELIX-Chromium");
        }

        public static string DefaultProfileDir()
        {
            return Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.ApplicationData), "PELIX");
        }

        public void Log(string message)
        {
            try
            {
                lock (LogLock)
                {
                    var path = Path.Combine(UserDataDir, "logs", "proto.log");
                    File.AppendAllText(path, DateTime.Now.ToString("yyyy-MM-dd HH:mm:ss.fff") + " " + message + Environment.NewLine, new UTF8Encoding(false));
                }
            }
            catch { /* logging must never break the browser */ }
        }

        private ProfileRegistry LoadRegistry()
        {
            var path = Path.Combine(UserDataDir, "profiles.json");
            try
            {
                if (File.Exists(path))
                {
                    var reg = Json.Deserialize<ProfileRegistry>(File.ReadAllText(path, Encoding.UTF8));
                    if (reg != null && reg.profiles != null && reg.profiles.Count > 0) return reg;
                }
            }
            catch (Exception ex) { Log("profiles.json read failed: " + ex.Message); }
            var fresh = new ProfileRegistry
            {
                activeProfileId = "p-main",
                profiles = new List<ProfileInfo>
                {
                    new ProfileInfo { id = "p-main", name = "Основной", color = "#ff2a3d", createdAt = UnixNow() }
                }
            };
            Registry = fresh;
            SaveRegistry();
            return fresh;
        }

        public void SaveRegistry()
        {
            WriteAtomic(Path.Combine(UserDataDir, "profiles.json"), Json.Serialize(Registry));
        }

        public ProfileInfo Find(string id)
        {
            return Registry.profiles.Find(p => string.Equals(p.id, id, StringComparison.Ordinal));
        }

        public ProfileInfo EnsureProfile(string id)
        {
            var p = Find(id);
            if (p == null)
            {
                p = new ProfileInfo { id = id, name = id, color = "#ff2a3d", createdAt = UnixNow() };
                Registry.profiles.Add(p);
                SaveRegistry();
            }
            Directory.CreateDirectory(ProfileDir(id));
            return p;
        }

        public ProfileInfo CreateProfile(string name)
        {
            var clean = (name ?? "").Trim();
            if (clean.Length == 0) clean = "Профиль";
            if (clean.Length > 32) clean = clean.Substring(0, 32);
            var colors = new[] { "#ff2a3d", "#38bdf8", "#a855f7", "#4ade80", "#f59e0b", "#f472b6" };
            var p = new ProfileInfo
            {
                id = "p-" + Guid.NewGuid().ToString("N").Substring(0, 10),
                name = clean,
                color = colors[Registry.profiles.Count % colors.Length],
                createdAt = UnixNow()
            };
            Registry.profiles.Add(p);
            SaveRegistry();
            Directory.CreateDirectory(ProfileDir(p.id));
            return p;
        }

        public string ProfileDir(string id)
        {
            return Path.Combine(UserDataDir, "profiles", id);
        }

        public SessionState LoadSession(string id)
        {
            var path = Path.Combine(ProfileDir(id), "session.json");
            try
            {
                if (File.Exists(path))
                {
                    var s = Json.Deserialize<SessionState>(File.ReadAllText(path, Encoding.UTF8));
                    if (s != null)
                    {
                        if (s.tabs == null) s.tabs = new List<TabState>();
                        return s;
                    }
                }
            }
            catch (Exception ex) { Log("session.json read failed: " + ex.Message); }
            return null;
        }

        public bool SaveSession(string id, SessionState state)
        {
            try
            {
                Directory.CreateDirectory(ProfileDir(id));
                WriteAtomic(Path.Combine(ProfileDir(id), "session.json"), Json.Serialize(state));
                return true;
            }
            catch (Exception ex)
            {
                Log("session save failed: " + ex.Message);
                return false;
            }
        }

        /// <summary>Atomic write: temp file in the same directory + replace (survives a crash without truncation).</summary>
        public static void WriteAtomic(string path, string content)
        {
            var dir = Path.GetDirectoryName(path);
            if (!string.IsNullOrEmpty(dir)) Directory.CreateDirectory(dir);
            var tmp = path + ".tmp-" + System.Diagnostics.Process.GetCurrentProcess().Id;
            File.WriteAllText(tmp, content, new UTF8Encoding(false));
            if (File.Exists(path)) File.Replace(tmp, path, null);
            else File.Move(tmp, path);
        }

        private static long UnixNow()
        {
            return (long)(DateTime.UtcNow - new DateTime(1970, 1, 1, 0, 0, 0, DateTimeKind.Utc)).TotalMilliseconds;
        }
    }
}
