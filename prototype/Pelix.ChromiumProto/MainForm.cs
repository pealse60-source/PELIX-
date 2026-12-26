using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.Drawing;
using System.Drawing.Drawing2D;
using System.IO;
using System.Linq;
using System.Runtime.InteropServices;
using System.Text;
using System.Windows.Forms;
using CefSharp;
using CefSharp.WinForms;

namespace Pelix.ChromiumProto
{
    public sealed class MainForm : Form, IMessageFilter
    {
        // ── Native ───────────────────────────────────────────────────────────────
        [DllImport("user32.dll")] private static extern bool ReleaseCapture();
        [DllImport("user32.dll")] private static extern IntPtr SendMessage(IntPtr hWnd, int msg, IntPtr wParam, IntPtr lParam);
        [DllImport("user32.dll", CharSet = CharSet.Unicode)] private static extern IntPtr SendMessage(IntPtr hWnd, int msg, IntPtr wParam, string lParam);
        [DllImport("user32.dll")] private static extern IntPtr GetForegroundWindow();
        [DllImport("user32.dll")] private static extern bool IsChild(IntPtr hWndParent, IntPtr hWnd);

        private const int WM_NCHITTEST = 0x0084;
        private const int WM_GETMINMAXINFO = 0x0024;
        private const int WM_NCLBUTTONDOWN = 0x00A1;
        private const int HTCAPTION = 2;
        private const int HTCLIENT = 1;
        private const int HTLEFT = 10, HTRIGHT = 11, HTTOP = 12, HTTOPLEFT = 13, HTTOPRIGHT = 14, HTBOTTOM = 15, HTBOTTOMLEFT = 16, HTBOTTOMRIGHT = 17;
        private const int EM_SETCUEBANNER = 0x1501;

        [StructLayout(LayoutKind.Sequential)] private struct POINT { public int X; public int Y; }
        [StructLayout(LayoutKind.Sequential)] private struct MINMAXINFO { public POINT ptReserved; public POINT ptMaxSize; public POINT ptMaxPosition; public POINT ptMinTrackSize; public POINT ptMaxTrackSize; }

        // ── Palette (same red/black identity as PELIX) ───────────────────────────
        private static readonly Color ColBg = Color.FromArgb(7, 7, 10);
        private static readonly Color ColStripTop = Color.FromArgb(12, 11, 16);
        private static readonly Color ColStripBottom = Color.FromArgb(19, 13, 18);
        private static readonly Color ColTool = Color.FromArgb(13, 11, 16);
        private static readonly Color ColBorder = Color.FromArgb(42, 28, 34);
        private static readonly Color ColAccent = Color.FromArgb(255, 42, 61);
        private static readonly Color ColAccentSoft = Color.FromArgb(255, 96, 112);
        private static readonly Color ColActiveTab = Color.FromArgb(27, 16, 21);
        private static readonly Color ColHover = Color.FromArgb(32, 22, 29);
        private static readonly Color ColText = Color.FromArgb(244, 238, 241);
        private static readonly Color ColTextDim = Color.FromArgb(172, 160, 168);
        private static readonly Color ColTextMute = Color.FromArgb(112, 100, 108);
        private static readonly Color ColOmniBg = Color.FromArgb(21, 16, 23);

        private const float StripH = 36f, ToolH = 44f, ChromeH = 80f;

        private sealed class TabEntry : IDisposable
        {
            public string Id = Guid.NewGuid().ToString("N").Substring(0, 10);
            public string Url;
            public string Title = "";
            public bool Pinned;
            public bool IsLoading;
            public ChromiumWebBrowser Browser;
            public void Dispose()
            {
                var b = Browser; Browser = null;
                if (b != null) { try { b.Dispose(); } catch { } }
            }
        }

        private sealed class ChromeMetrics
        {
            public List<RectangleF> TabRects = new List<RectangleF>();
            public List<RectangleF> TabCloseRects = new List<RectangleF>();
            public RectangleF NewRect, BackRect, FwdRect, ReloadRect, ProfileRect, MinRect, MaxRect, CloseRect, OmniRect, StripRect;
            public int ShownTabs;
        }

        private readonly ProfileStore _store;
        private readonly LaunchOptions _opts;
        private readonly ProfileInfo _profile;
        private readonly string _profileId;
        private readonly string _profileDir;
        private readonly bool _private;
        private readonly string _newTabUrl;
        private readonly float _scale;
        private readonly DoubleBufferedPanel _chrome = new DoubleBufferedPanel();
        private readonly Panel _contentHost = new Panel();
        private readonly TextBox _omni = new TextBox();
        private readonly List<TabEntry> _tabs = new List<TabEntry>();
        private readonly System.Windows.Forms.Timer _saveTimer = new System.Windows.Forms.Timer();
        private int _active = -1;
        private bool _closing;
        private bool _shown;
        private ChromeMetrics _metrics = new ChromeMetrics();
        private string _hover = "";
        private int _dragTab = -1;
        private bool _dragActive;
        private Point _dragStart;
        private int _dragTo = -1;
        private int _frame;

        private Font _fontTab, _fontTabActive, _fontUi, _fontSmall, _fontOmni, _fontGlyph;
        private SolidBrush _bText, _bTextDim, _bTextMute, _bAccent, _bAccentSoft;

        public MainForm(ProfileStore store, LaunchOptions opts, ProfileInfo profile, string profileId, string profileDir)
        {
            _store = store; _opts = opts; _profile = profile; _profileId = profileId; _profileDir = profileDir;
            _private = opts.Private;
            _newTabUrl = new Uri(Path.Combine(AppDomain.CurrentDomain.BaseDirectory, "resources", "newtab.html")).AbsoluteUri;

            using (var g = Graphics.FromHwnd(IntPtr.Zero)) { _scale = Math.Max(1f, g.DpiX / 96f); }

            Text = "PELIX";
            FormBorderStyle = FormBorderStyle.None;
            StartPosition = FormStartPosition.Manual;
            BackColor = Color.FromArgb(21, 17, 21);
            DoubleBuffered = true;
            KeyPreview = true;
            MinimumSize = new Size(S(900), S(600));
            var iconPath = Path.Combine(AppDomain.CurrentDomain.BaseDirectory, "resources", "pelix-icon.ico");
            if (File.Exists(iconPath)) { try { Icon = new Icon(iconPath); } catch { } }

            // Default window: 1280x800 logical px, centred in the working area (a restored session overrides it).
            var wa = Screen.PrimaryScreen.WorkingArea;
            var defaultSize = new Size(Math.Min(S(1280), wa.Width), Math.Min(S(800), wa.Height));
            Bounds = new Rectangle(wa.X + (wa.Width - defaultSize.Width) / 2, wa.Y + (wa.Height - defaultSize.Height) / 2, defaultSize.Width, defaultSize.Height);

            InitGdi();

            _contentHost.BackColor = ColBg;
            _chrome.BackColor = ColStripTop;
            _chrome.TabStop = false;

            _omni.BorderStyle = BorderStyle.None;
            _omni.BackColor = ColOmniBg;
            _omni.ForeColor = ColText;
            _omni.Font = _fontOmni;
            _omni.AutoSize = false;

            Controls.Add(_contentHost);
            Controls.Add(_chrome);
            _chrome.Controls.Add(_omni);

            // Debounced session persistence.
            _saveTimer.Interval = 700;
            _saveTimer.Tick += (s, e) => { _saveTimer.Stop(); SaveNow(); };

            _chrome.Paint += ChromePaint;
            _chrome.MouseMove += ChromeMouseMove;
            _chrome.MouseDown += ChromeMouseDown;
            _chrome.MouseUp += ChromeMouseUp;
            _chrome.MouseLeave += (s, e) => { if (_hover.Length > 0) { _hover = ""; _chrome.Invalidate(); } };
            _chrome.MouseDoubleClick += ChromeMouseDoubleClick;

            _omni.KeyDown += OmniKeyDown;
            _omni.Enter += (s, e) => _chrome.Invalidate();
            _omni.Leave += (s, e) => _chrome.Invalidate();

            Resize += (s, e) => { ApplyFormLayout(); ScheduleSave(); };
            Move += (s, e) => ScheduleSave();
            Shown += OnShownForm;
            FormClosing += OnFormClosing;
            Application.AddMessageFilter(this);

            ApplyFormLayout();
        }

        // ── Scale / fonts ────────────────────────────────────────────────────────
        private int S(float v) { return (int)Math.Round(v * _scale); }
        private float SF(float v) { return v * _scale; }

        private void InitGdi()
        {
            _fontTab = new Font("Segoe UI", SF(12.5f), FontStyle.Regular, GraphicsUnit.Pixel);
            _fontTabActive = new Font("Segoe UI", SF(12.5f), FontStyle.Bold, GraphicsUnit.Pixel);
            _fontUi = new Font("Segoe UI", SF(13f), FontStyle.Regular, GraphicsUnit.Pixel);
            _fontSmall = new Font("Segoe UI", SF(12f), FontStyle.Regular, GraphicsUnit.Pixel);
            _fontOmni = new Font("Segoe UI", SF(14f), FontStyle.Regular, GraphicsUnit.Pixel);
            _fontGlyph = new Font("Segoe UI", SF(15f), FontStyle.Regular, GraphicsUnit.Pixel);
            _bText = new SolidBrush(ColText);
            _bTextDim = new SolidBrush(ColTextDim);
            _bTextMute = new SolidBrush(ColTextMute);
            _bAccent = new SolidBrush(ColAccent);
            _bAccentSoft = new SolidBrush(ColAccentSoft);
        }

        protected override void Dispose(bool disposing)
        {
            if (disposing)
            {
                try { Application.RemoveMessageFilter(this); } catch { }
                try { _saveTimer.Dispose(); } catch { }
                foreach (var f in new[] { _fontTab, _fontTabActive, _fontUi, _fontSmall, _fontOmni, _fontGlyph }) { try { if (f != null) f.Dispose(); } catch { } }
                foreach (var b in new[] { _bText, _bTextDim, _bTextMute, _bAccent, _bAccentSoft }) { try { if (b != null) b.Dispose(); } catch { } }
            }
            base.Dispose(disposing);
        }

        // ── Startup / restore ─────────────────────────────────────────────────────
        private void OnShownForm(object sender, EventArgs e)
        {
            _shown = true;
            try { SendMessage(_omni.Handle, EM_SETCUEBANNER, (IntPtr)1, "Введите адрес или поисковый запрос  ·  поиск Google"); } catch { }
            var session = (!_private && !_opts.NoRestore) ? _store.LoadSession(_profileId) : null;
            if (session != null)
            {
                if (session.bounds != null && session.bounds.width >= 600 && session.bounds.height >= 400)
                {
                    var b = session.bounds;
                    var wa = Screen.FromPoint(new Point(b.x, b.y)).WorkingArea;
                    var r = new Rectangle(b.x, b.y, b.width, b.height);
                    r.Intersect(wa);
                    if (r.Width >= 600 && r.Height >= 400) Bounds = new Rectangle(b.x, b.y, b.width, b.height);
                }
                foreach (var t in session.tabs ?? new List<TabState>())
                {
                    if (t == null || string.IsNullOrEmpty(t.url)) continue;
                    if (!LaunchOptions.IsAllowedStartUrl(t.url)) continue;
                    _tabs.Add(new TabEntry { Url = t.url, Title = t.title ?? "", Pinned = t.pinned });
                }
                if (session.maximized) WindowState = FormWindowState.Maximized;
            }
            if (_tabs.Count == 0)
            {
                _tabs.Add(new TabEntry { Url = string.IsNullOrEmpty(_opts.Url) ? _newTabUrl : _opts.Url });
            }
            var start = session != null ? Math.Max(0, Math.Min(session.activeIndex, _tabs.Count - 1)) : 0;
            if (!string.IsNullOrEmpty(_opts.Url) && _opts.Url != _newTabUrl)
            {
                var existing = _tabs.FindIndex(t => t.Url == _opts.Url);
                if (existing >= 0) start = existing;
                else { _tabs.Add(new TabEntry { Url = _opts.Url }); start = _tabs.Count - 1; }
            }
            ApplyFormLayout();
            ActivateTab(start);
            _store.Log("window shown tabs=" + _tabs.Count + " active=" + _active + " private=" + _private + " bounds=" + Bounds);
        }

        private void ApplyFormLayout()
        {
            if (_chrome == null || _contentHost == null) return;
            var max = WindowState == FormWindowState.Maximized;
            _frame = max ? 0 : S(4);
            int w = ClientSize.Width - _frame * 2, h = ClientSize.Height - _frame * 2;
            if (w < 50 || h < 100) return;
            int chromeH = S(ChromeH);
            _chrome.Bounds = new Rectangle(_frame, _frame, w, chromeH);
            _contentHost.Bounds = new Rectangle(_frame, _frame + chromeH, w, Math.Max(0, h - chromeH));
            var m = ComputeMetrics();
            PlaceOmni(m);
        }

        // ── Window proc: resize edges + maximize within work area ────────────────
        protected override void WndProc(ref Message m)
        {
            if (m.Msg == WM_GETMINMAXINFO && WindowState == FormWindowState.Maximized)
            {
                base.WndProc(ref m);
                try
                {
                    var mmi = (MINMAXINFO)Marshal.PtrToStructure(m.LParam, typeof(MINMAXINFO));
                    var wa = Screen.FromHandle(Handle).WorkingArea;
                    mmi.ptMaxPosition.X = wa.Left - Screen.FromHandle(Handle).Bounds.Left;
                    mmi.ptMaxPosition.Y = wa.Top - Screen.FromHandle(Handle).Bounds.Top;
                    mmi.ptMaxSize.X = wa.Width;
                    mmi.ptMaxSize.Y = wa.Height;
                    Marshal.StructureToPtr(mmi, m.LParam, false);
                }
                catch { }
                return;
            }
            if (m.Msg == WM_NCHITTEST && WindowState == FormWindowState.Normal)
            {
                base.WndProc(ref m);
                if (m.Result.ToInt32() == HTCLIENT)
                {
                    long lp = m.LParam.ToInt64();
                    int sx = unchecked((short)(lp & 0xFFFF));
                    int sy = unchecked((short)((lp >> 16) & 0xFFFF));
                    var p = PointToClient(new Point(sx, sy));
                    int b = S(6);
                    bool l = p.X < b, r = p.X >= ClientSize.Width - b, t = p.Y < b, bo = p.Y >= ClientSize.Height - b;
                    if (l || r || t || bo)
                    {
                        int code = HTCLIENT;
                        if (t && l) code = HTTOPLEFT; else if (t && r) code = HTTOPRIGHT;
                        else if (bo && l) code = HTBOTTOMLEFT; else if (bo && r) code = HTBOTTOMRIGHT;
                        else if (l) code = HTLEFT; else if (r) code = HTRIGHT; else if (t) code = HTTOP; else if (bo) code = HTBOTTOM;
                        m.Result = (IntPtr)code;
                        return;
                    }
                }
                return;
            }
            base.WndProc(ref m);
        }

        // ── Tabs ──────────────────────────────────────────────────────────────────
        private bool IsNewTab(TabEntry t) { return t != null && string.Equals(t.Url, _newTabUrl, StringComparison.OrdinalIgnoreCase); }
        private TabEntry ActiveTab { get { return _active >= 0 && _active < _tabs.Count ? _tabs[_active] : null; } }

        private string DisplayTitle(TabEntry t)
        {
            if (t == null) return "PELIX";
            if (IsNewTab(t)) return "Новая вкладка";
            if (!string.IsNullOrWhiteSpace(t.Title)) return t.Title.Trim();
            try { var u = new Uri(t.Url); return u.Host.Length > 0 ? u.Host : t.Url; } catch { return t.Url ?? "PELIX"; }
        }

        private void EnsureBrowser(TabEntry tab)
        {
            if (tab.Browser != null && !tab.Browser.IsDisposed) return;
            var browser = new ChromiumWebBrowser(tab.Url);
            browser.Dock = DockStyle.Fill;
            browser.LifeSpanHandler = new PelixLifeSpanHandler(url => OnUi(() => OpenNewTab(url, true)));
            browser.KeyboardHandler = new PelixKeyboardHandler((ctrl, shift, alt, vk) => OnUi(() => HandleShortcut(ctrl, shift, alt, vk)));
            browser.AddressChanged += (s, e) => OnUi(() => OnTabAddress(tab, e.Address));
            browser.TitleChanged += (s, e) => OnUi(() => OnTabTitle(tab, e.Title));
            browser.LoadingStateChanged += (s, e) => OnUi(() => OnTabLoading(tab, e.IsLoading));
            browser.FrameLoadEnd += (s, e) => OnUi(() =>
            {
                // CEF can deliver FrameLoadEnd for a frame that is already disposed during navigation; never touch it outside try.
                try { if (e.Frame == null || !e.Frame.IsMain) return; } catch { return; }
                UpdateOmni(false);
                UpdateWindowTitle();
                _chrome.Invalidate();
                ScheduleSave();
            });
            tab.Browser = browser;
            _contentHost.Controls.Add(browser);
            browser.Visible = false;
        }

        private void OnUi(Action action)
        {
            if (_closing || IsDisposed || !IsHandleCreated) return;
            try { BeginInvoke(action); } catch { }
        }

        private bool IsActive(TabEntry tab) { return ReferenceEquals(ActiveTab, tab); }

        private void OnTabAddress(TabEntry tab, string address)
        {
            if (string.IsNullOrEmpty(address)) return;
            // Internal new-tab file URLs are shown as an empty omnibox, like a real browser.
            tab.Url = address;
            if (IsActive(tab)) UpdateOmni(false);
            ScheduleSave();
        }

        private void OnTabTitle(TabEntry tab, string title)
        {
            tab.Title = title ?? "";
            if (IsActive(tab)) { UpdateWindowTitle(); _chrome.Invalidate(); }
            ScheduleSave();
        }

        private void OnTabLoading(TabEntry tab, bool loading)
        {
            tab.IsLoading = loading;
            if (IsActive(tab))
            {
                if (!loading) UpdateOmni(false);
                _chrome.Invalidate();
            }
        }

        private void UpdateWindowTitle()
        {
            if (_private) { Text = "PELIX — Приватное окно"; return; }
            var t = ActiveTab;
            Text = t == null ? "PELIX" : DisplayTitle(t) + " — PELIX";
        }

        private void UpdateOmni(bool force)
        {
            if (_omni == null || _omni.IsDisposed) return;
            if (!force && _omni.Focused) return;
            var t = ActiveTab;
            var text = (t == null || IsNewTab(t)) ? "" : t.Url;
            if (_omni.Text != text) _omni.Text = text;
            try { _omni.Select(_omni.TextLength, 0); } catch { }
        }

        private void AddTab(string url, string title, bool pinned, bool ensureBrowser)
        {
            if (string.IsNullOrEmpty(url) || !LaunchOptions.IsAllowedStartUrl(url)) url = _newTabUrl;
            var entry = new TabEntry { Url = url, Title = title ?? "", Pinned = pinned };
            _tabs.Add(entry);
            if (ensureBrowser) EnsureBrowser(entry);
        }

        public void OpenNewTab(string url, bool activate)
        {
            AddTab(url, null, false, false);
            if (activate) ActivateTab(_tabs.Count - 1);
            else { _chrome.Invalidate(); ScheduleSave(); }
        }

        public void ActivateTab(int index)
        {
            if (index < 0 || index >= _tabs.Count) return;
            var prev = ActiveTab;
            _active = index;
            var tab = _tabs[index];
            if (prev != null && !ReferenceEquals(prev, tab) && prev.Browser != null && !prev.Browser.IsDisposed)
            {
                // A pinned tab keeps running in the background; it is never destroyed here.
                prev.Browser.Visible = false;
            }
            EnsureBrowser(tab);
            if (tab.Browser != null && !tab.Browser.IsDisposed)
            {
                tab.Browser.Visible = true;
                tab.Browser.BringToFront();
                try { tab.Browser.Focus(); } catch { }
            }
            UpdateOmni(true);
            UpdateWindowTitle();
            _chrome.Invalidate();
            ScheduleSave();
        }

        public void CloseTab(int index)
        {
            if (index < 0 || index >= _tabs.Count) return;
            var tab = _tabs[index];
            // Last tab is replaced with a fresh start page, matching PELIX (the window stays alive).
            if (_tabs.Count == 1)
            {
                NavigateActive(_newTabUrl);
                return;
            }
            bool wasActive = index == _active;
            if (tab.Browser != null)
            {
                try { _contentHost.Controls.Remove(tab.Browser); } catch { }
                tab.Dispose();
            }
            _tabs.RemoveAt(index);
            if (wasActive)
            {
                _active = -1;
                ActivateTab(Math.Min(index, _tabs.Count - 1));
            }
            else if (index < _active) _active--;
            _chrome.Invalidate();
            ScheduleSave();
        }

        public void DuplicateTab(int index)
        {
            if (index < 0 || index >= _tabs.Count) return;
            var t = _tabs[index];
            AddTab(t.Url, t.Title, t.Pinned, false);
            ActivateTab(_tabs.Count - 1);
        }

        public void TogglePin(int index)
        {
            if (index < 0 || index >= _tabs.Count) return;
            var tab = _tabs[index];
            tab.Pinned = !tab.Pinned;
            // Pinned tabs move to the front, preserving relative order.
            var ordered = _tabs.Where(t => t.Pinned).Concat(_tabs.Where(t => !t.Pinned)).ToList();
            _tabs.Clear(); _tabs.AddRange(ordered);
            _active = _tabs.IndexOf(tab);
            ScheduleSave();
            _chrome.Invalidate();
        }

        public void MoveTab(int from, int insertAt)
        {
            if (from < 0 || from >= _tabs.Count) return;
            var active = ActiveTab;
            var tab = _tabs[from];
            _tabs.RemoveAt(from);
            insertAt = Math.Max(0, Math.Min(insertAt, _tabs.Count));
            _tabs.Insert(insertAt, tab);
            _active = active != null ? _tabs.IndexOf(active) : -1;
            ScheduleSave();
            _chrome.Invalidate();
        }

        public void NavigateActive(string url)
        {
            if (_tabs.Count == 0) { AddTab(url, null, false, false); ActivateTab(0); return; }
            var tab = ActiveTab;
            if (tab == null) return;
            if (!LaunchOptions.IsAllowedStartUrl(url)) return;
            tab.Url = url;
            tab.Title = "";
            if (tab.Browser != null && !tab.Browser.IsDisposed)
            {
                tab.Browser.Load(url);
                if (IsNewTab(tab)) UpdateOmni(true);
                try { tab.Browser.Focus(); } catch { }
            }
            else
            {
                EnsureBrowser(tab);
            }
            UpdateWindowTitle();
            _chrome.Invalidate();
            ScheduleSave();
        }

        public static string ResolveInput(string raw)
        {
            var input = (raw ?? "").Trim();
            if (input.Length == 0) return null;
            if (input.Equals("pelix://newtab", StringComparison.OrdinalIgnoreCase) || input.Equals("pelix://newtab/", StringComparison.OrdinalIgnoreCase)) return "pelix://newtab/";
            if (input.StartsWith("http://", StringComparison.OrdinalIgnoreCase) || input.StartsWith("https://", StringComparison.OrdinalIgnoreCase)) return input;
            if (input.Contains(" "))
            {
                return "https://www.google.com/search?q=" + Uri.EscapeDataString(input);
            }
            // host[:port][/path] without scheme
            var m = System.Text.RegularExpressions.Regex.Match(input, @"^([A-Za-z0-9\u00a1-\uffff][A-Za-z0-9\u00a1-\uffff\-\.]*\.[A-Za-z\u00a1-\uffff]{2,}|localhost|127\.0\.0\.1|\[::1\])(:\d+)?(/.*)?$");
            if (m.Success)
            {
                var host = m.Groups[1].Value;
                bool local = host.Equals("localhost", StringComparison.OrdinalIgnoreCase) || host == "127.0.0.1" || host == "[::1]";
                return (local ? "http://" : "https://") + input;
            }
            return "https://www.google.com/search?q=" + Uri.EscapeDataString(input);
        }

        private void NavigateFromOmni()
        {
            var target = ResolveInput(_omni.Text);
            if (target == null) return;
            if (target == "pelix://newtab/") target = _newTabUrl;
            NavigateActive(target);
        }

        // ── Session persistence ───────────────────────────────────────────────────
        private void ScheduleSave()
        {
            if (_private || _closing || !_shown) return;
            _saveTimer.Stop();
            _saveTimer.Start();
        }

        private SessionState BuildSession()
        {
            var b = WindowState == FormWindowState.Normal ? Bounds : RestoreBounds;
            return new SessionState
            {
                bounds = new WindowBounds { x = b.X, y = b.Y, width = b.Width, height = b.Height },
                maximized = WindowState == FormWindowState.Maximized,
                activeIndex = _active,
                tabs = _tabs.Select(t => new TabState { url = IsNewTab(t) ? "pelix://newtab/" : t.Url, title = t.Title, pinned = t.Pinned }).ToList()
            };
        }

        private void SaveNow()
        {
            if (_private || _closing) return;
            var s = BuildSession();
            _store.SaveSession(_profileId, s);
        }

        private void OnFormClosing(object sender, FormClosingEventArgs e)
        {
            if (_closing) return;
            try { _saveTimer.Stop(); } catch { }
            SaveNow();
            _closing = true;
            _store.Log("window closing; saving session");
            foreach (var t in _tabs) { try { t.Dispose(); } catch { } }
            _tabs.Clear();
            _active = -1;
        }

        // ── Profile / process actions ─────────────────────────────────────────────
        private string UserDataArg()
        {
            var def = ProfileStore.DefaultUserDataDir();
            return string.Equals(Path.GetFullPath(_opts.UserDataDir), Path.GetFullPath(def), StringComparison.OrdinalIgnoreCase)
                ? "" : " --userdata=\"" + _opts.UserDataDir + "\"";
        }

        private void StartChild(string args)
        {
            try
            {
                Process.Start(new ProcessStartInfo
                {
                    FileName = Application.ExecutablePath,
                    Arguments = args,
                    WorkingDirectory = AppDomain.CurrentDomain.BaseDirectory,
                    UseShellExecute = false
                });
            }
            catch (Exception ex) { _store.Log("spawn failed: " + ex.Message); }
        }

        private void SpawnPrivate() { StartChild("--private" + UserDataArg()); }

        private void SwitchProfile(string id)
        {
            if (!_private && id == _profileId) return;
            if (!_private) SaveNow();
            StartChild("--profile=" + id + UserDataArg());
            Close();
        }

        private void CreateAndSwitchProfile()
        {
            using (var dlg = new PromptForm("Новый профиль", "Профиль"))
            {
                if (dlg.ShowDialog(this) != DialogResult.OK) return;
                var p = _store.CreateProfile(dlg.Value);
                _store.Log("profile created id=" + p.id + " name=" + p.name);
                SwitchProfile(p.id);
            }
        }

        private void ShowAbout()
        {
            MessageBox.Show(this,
                "PELIX Chromium Prototype " + Program.ProtoVersion + "\n\n"
                + "Движок: Chromium (CEF) " + Cef.ChromiumVersion + "\nCefSharp: " + Cef.CefSharpVersion + "\n"
                + "Профиль: " + (_private ? "приватный (не сохраняется)" : (_profile != null ? _profile.name : "-")) + "\n"
                + "Каталог данных: " + _store.UserDataDir + "\n\n"
                + "Технический прототип Windows-оболочки PELIX с внедрённым Chromium.\n"
                + "Не является финальной сборкой Chromium из исходников.",
                "О прототипе", MessageBoxButtons.OK, MessageBoxIcon.Information);
        }

        private void ShowTabMenu(int index)
        {
            if (index < 0 || index >= _tabs.Count) return;
            var tab = _tabs[index];
            var menu = PelixMenu.Create();
            var close = new ToolStripMenuItem("Закрыть вкладку") { ForeColor = ColText };
            close.Click += (s, e) => CloseTab(index);
            var dup = new ToolStripMenuItem("Дублировать") { ForeColor = ColText };
            dup.Click += (s, e) => DuplicateTab(index);
            var pin = new ToolStripMenuItem(tab.Pinned ? "Открепить" : "Закрепить") { ForeColor = ColText };
            pin.Click += (s, e) => TogglePin(index);
            var closeOthers = new ToolStripMenuItem("Закрыть другие") { ForeColor = ColText };
            closeOthers.Click += (s, e) =>
            {
                var keep = tab;
                for (int i = _tabs.Count - 1; i >= 0; i--) if (!ReferenceEquals(_tabs[i], keep)) CloseTab(i);
                ActivateTab(_tabs.IndexOf(keep));
            };
            var add = new ToolStripMenuItem("Новая вкладка") { ForeColor = ColText };
            add.Click += (s, e) => OpenNewTab(_newTabUrl, true);
            menu.Items.AddRange(new ToolStripItem[] { close, dup, pin, closeOthers, new ToolStripSeparator(), add });
            menu.Show(_chrome, new Point(S(16), S(ChromeH)));
        }

        // ── Keyboard ──────────────────────────────────────────────────────────────
        // The page content is a native Chromium child window, so accelerators must be caught in the message
        // filter (all messages pumped by the UI thread) instead of relying on WinForms key routing.
        public bool PreFilterMessage(ref Message m)
        {
            if (m.Msg != 0x0100 && m.Msg != 0x0104) return false; // WM_KEYDOWN / WM_SYSKEYDOWN
            if (IsDisposed || !Visible) return false;
            try
            {
                // Works both for the WinForms omnibox and for the native Chromium child window.
                var fg = GetForegroundWindow();
                if (fg != Handle && !IsChild(Handle, fg)) return false;
                var key = (Keys)(int)m.WParam;
                bool ctrl = (Control.ModifierKeys & Keys.Control) == Keys.Control;
                bool shift = (Control.ModifierKeys & Keys.Shift) == Keys.Shift;
                bool alt = (Control.ModifierKeys & Keys.Alt) == Keys.Alt;
                return HandleShortcut(ctrl, shift, alt, (int)key);
            }
            catch (Exception ex) { _store.Log("shortcut error: " + ex.Message); }
            return false;
        }

        /// <summary>One shortcut table for both the WinForms chrome/omnibox and the Chromium page (via PelixKeyboardHandler).</summary>
        private bool HandleShortcut(bool ctrl, bool shift, bool alt, int vk)
        {
            if (IsDisposed || _closing) return false;
            const int VK_TAB = 0x09, VK_LEFT = 0x25, VK_RIGHT = 0x27, VK_F5 = 0x74;
            if (!PelixShortcuts.IsShortcut(ctrl, shift, alt, vk)) return false;
            int letter = (vk >= 0x41 && vk <= 0x5A) ? vk : 0; // A-Z virtual keys are ASCII
            if (ctrl && shift && !alt && letter == 0x4E) { SpawnPrivate(); return true; }                              // Ctrl+Shift+N
            if (ctrl && !shift && !alt && letter == 0x54) { OpenNewTab(_newTabUrl, true); FocusOmni(); return true; }  // Ctrl+T
            if (ctrl && !alt && letter == 0x57) { if (_active >= 0) CloseTab(_active); return true; }                 // Ctrl+W
            if (ctrl && !shift && !alt && letter == 0x4C) { FocusOmni(); return true; }                                // Ctrl+L
            if (ctrl && !alt && vk == VK_TAB) { if (_tabs.Count > 1) ActivateTab((_active + (shift ? _tabs.Count - 1 : 1)) % _tabs.Count); return true; }
            if (vk == VK_F5 || (ctrl && !alt && letter == 0x52)) { ReloadActive(); return true; }                      // F5 / Ctrl+R
            if (alt && !ctrl && !shift && vk == VK_LEFT) { GoBack(); return true; }                                    // Alt+Left
            if (alt && !ctrl && !shift && vk == VK_RIGHT) { GoForward(); return true; }                                // Alt+Right
            if (ctrl && !shift && !alt)
            {
                if (vk >= 0x31 && vk <= 0x38) { int idx = vk - 0x31; if (idx < _tabs.Count) ActivateTab(idx); return true; } // Ctrl+1..8
                if (vk == 0x39 && _tabs.Count > 0) { ActivateTab(_tabs.Count - 1); return true; }                             // Ctrl+9
            }
            return false;
        }

        protected override bool ProcessCmdKey(ref Message msg, Keys keyData)
        {
            // Still used while the WinForms omnibox has focus.
            if (keyData == (Keys.Control | Keys.W)) { if (_active >= 0) CloseTab(_active); return true; }
            if (keyData == (Keys.Control | Keys.L)) { FocusOmni(); return true; }
            if (keyData == (Keys.Control | Keys.Tab)) { if (_tabs.Count > 1) ActivateTab((_active + 1) % _tabs.Count); return true; }
            if (keyData == (Keys.Control | Keys.Oemplus) || keyData == (Keys.Control | Keys.Add)) return false;
            return base.ProcessCmdKey(ref msg, keyData);
        }

        private void FocusOmni()
        {
            try { _omni.Focus(); _omni.SelectAll(); } catch { }
            _chrome.Invalidate();
        }

        private void GoBack() { var t = ActiveTab; if (t != null && t.Browser != null && t.Browser.CanGoBack) t.Browser.Back(); }
        private void GoForward() { var t = ActiveTab; if (t != null && t.Browser != null && t.Browser.CanGoForward) t.Browser.Forward(); }
        private void ReloadActive() { var t = ActiveTab; if (t == null) return; if (t.Browser != null && !t.Browser.IsDisposed) { if (t.Browser.IsLoading) t.Browser.Stop(); else t.Browser.Reload(); } }

        private void OmniKeyDown(object sender, KeyEventArgs e)
        {
            if (e.KeyCode == Keys.Enter)
            {
                e.SuppressKeyPress = true; e.Handled = true;
                NavigateFromOmni();
            }
            else if (e.KeyCode == Keys.Escape)
            {
                e.SuppressKeyPress = true; e.Handled = true;
                UpdateOmni(true);
                var t = ActiveTab;
                if (t != null && t.Browser != null) { try { t.Browser.Focus(); } catch { } }
            }
        }

        // ── Layout metrics ────────────────────────────────────────────────────────
        private ChromeMetrics ComputeMetrics()
        {
            var m = new ChromeMetrics();
            int W = _chrome.Width;
            int stripH = S(StripH), chromeH = S(ChromeH);
            float winW = SF(46);
            m.CloseRect = new RectangleF(W - winW, 0, winW, stripH);
            m.MaxRect = new RectangleF(W - winW * 2, 0, winW, stripH);
            m.MinRect = new RectangleF(W - winW * 3, 0, winW, stripH);
            m.StripRect = new RectangleF(0, 0, W, stripH);

            float x = SF(8);
            float rightLimit = m.MinRect.X - SF(40);
            for (int i = 0; i < _tabs.Count; i++)
            {
                var t = _tabs[i];
                float width;
                if (t.Pinned) width = SF(44);
                else
                {
                    var title = DisplayTitle(t);
                    int tw = TextRenderer.MeasureText(title, i == _active ? _fontTabActive : _fontTab, new Size(4000, 40), TextFormatFlags.NoPrefix | TextFormatFlags.SingleLine).Width;
                    width = Math.Max(SF(112), Math.Min(SF(200), tw + SF(44)));
                    if (i == _tabs.Count - 1 && width > SF(160)) width = SF(160);
                }
                if (x + width > rightLimit) break;
                var r = new RectangleF(x, SF(4), width, stripH - SF(8));
                m.TabRects.Add(r);
                m.TabCloseRects.Add(t.Pinned ? RectangleF.Empty : new RectangleF(r.Right - SF(25), r.Y + (r.Height - SF(19)) / 2f, SF(19), SF(19)));
                x += width + SF(4);
                m.ShownTabs = i + 1;
            }
            m.NewRect = x + SF(1) <= rightLimit + SF(26) ? new RectangleF(x, SF(6), SF(26), SF(24)) : RectangleF.Empty;

            float rowY = stripH, rowH = chromeH - stripH, cy = rowY + rowH / 2f;
            float b = SF(32);
            m.BackRect = new RectangleF(SF(8), cy - b / 2f, b, b);
            m.FwdRect = new RectangleF(m.BackRect.Right + SF(2), cy - b / 2f, b, b);
            m.ReloadRect = new RectangleF(m.FwdRect.Right + SF(2), cy - b / 2f, b, b);
            float profileW = SF(160);
            m.ProfileRect = new RectangleF(W - SF(10) - profileW, cy - SF(15), profileW, SF(30));
            float omniX = m.ReloadRect.Right + SF(10);
            float omniW = Math.Max(SF(120), m.ProfileRect.X - SF(10) - omniX);
            m.OmniRect = new RectangleF(omniX, cy - SF(16), omniW, SF(32));
            return m;
        }

        private void PlaceOmni(ChromeMetrics m)
        {
            if (_omni == null || _omni.IsDisposed) return;
            int h = S(22);
            _omni.Bounds = new Rectangle((int)Math.Round(m.OmniRect.X + SF(22)), (int)Math.Round(m.OmniRect.Y + (m.OmniRect.Height - h) / 2f), Math.Max(20, (int)Math.Round(m.OmniRect.Width - SF(34))), h);
        }

        private RectangleF ProfileColorDot(ChromeMetrics m) { return new RectangleF(m.ProfileRect.X + SF(11), m.ProfileRect.Y + (m.ProfileRect.Height - SF(8)) / 2f, SF(8), SF(8)); }

        private string HitTest(Point p)
        {
            var m = _metrics;
            for (int i = 0; i < m.TabRects.Count; i++)
            {
                if (!m.TabCloseRects[i].IsEmpty && m.TabCloseRects[i].Contains(p)) return "tabclose:" + i;
            }
            for (int i = 0; i < m.TabRects.Count; i++) if (m.TabRects[i].Contains(p)) return "tab:" + i;
            if (!m.NewRect.IsEmpty && m.NewRect.Contains(p)) return "new";
            if (m.CloseRect.Contains(p)) return "winclose";
            if (m.MaxRect.Contains(p)) return "winmax";
            if (m.MinRect.Contains(p)) return "winmin";
            if (m.BackRect.Contains(p)) return "back";
            if (m.FwdRect.Contains(p)) return "fwd";
            if (m.ReloadRect.Contains(p)) return "reload";
            if (m.ProfileRect.Contains(p)) return "profile";
            if (m.OmniRect.Contains(p)) return "omni";
            if (p.Y < S(StripH)) return "strip";
            return "none";
        }

        // ── Mouse ─────────────────────────────────────────────────────────────────
        private void ChromeMouseMove(object sender, MouseEventArgs e)
        {
            string h = HitTest(e.Location);
            if (_dragTab >= 0 && (e.Button & MouseButtons.Left) == MouseButtons.Left && _dragTab < _metrics.TabRects.Count)
            {
                if (!_dragActive && Math.Abs(e.X - _dragStart.X) > S(6)) _dragActive = true;
                if (_dragActive)
                {
                    var from = _dragTab;
                    var list = Enumerable.Range(0, _metrics.ShownTabs).Where(i => i != from).OrderBy(i => i).ToList();
                    int to = 0;
                    foreach (var i in list) { if (e.X > _metrics.TabRects[i].X + _metrics.TabRects[i].Width / 2f) to++; }
                    _dragTo = to;
                    _chrome.Invalidate();
                    return;
                }
            }
            if (h != _hover)
            {
                _hover = h;
                _chrome.Cursor = (h == "strip" || h == "none") ? Cursors.Default : Cursors.Hand;
                _chrome.Invalidate();
            }
        }

        private void ChromeMouseDown(object sender, MouseEventArgs e)
        {
            if (e.Button == MouseButtons.Right)
            {
                var h = HitTest(e.Location);
                if (h.StartsWith("tab:", StringComparison.Ordinal) || h.StartsWith("tabclose:", StringComparison.Ordinal))
                {
                    int idx; if (int.TryParse(h.Substring(h.IndexOf(':') + 1), out idx)) ShowTabMenu(idx);
                }
                return;
            }
            if (e.Button != MouseButtons.Left) return;
            var hit = HitTest(e.Location);
            if (hit == "strip") { DragWindow(); return; }
            if (hit.StartsWith("tabclose:", StringComparison.Ordinal)) { CloseTab(int.Parse(hit.Substring(9))); return; }
            if (hit.StartsWith("tab:", StringComparison.Ordinal))
            {
                int idx = int.Parse(hit.Substring(4));
                if (_dragTab < 0) { _dragTab = idx; _dragStart = e.Location; _dragActive = false; _dragTo = -1; }
                if (idx != _active) ActivateTab(idx);
                return;
            }
            _dragTab = -1;
            switch (hit)
            {
                case "new": OpenNewTab(_newTabUrl, true); FocusOmni(); break;
                case "winclose": Close(); break;
                case "winmax": WindowState = WindowState == FormWindowState.Maximized ? FormWindowState.Normal : FormWindowState.Maximized; break;
                case "winmin": WindowState = FormWindowState.Minimized; break;
                case "back": GoBack(); break;
                case "fwd": GoForward(); break;
                case "reload": ReloadActive(); break;
                case "profile": ShowProfileMenuAt(); break;
            }
        }

        private void ChromeMouseUp(object sender, MouseEventArgs e)
        {
            if (e.Button != MouseButtons.Left) return;
            if (_dragActive && _dragTab >= 0)
            {
                int from = _dragTab; int to = _dragTo;
                _dragTab = -1; _dragActive = false; _dragTo = -1;
                if (to >= 0 && to != from) MoveTab(from, to);
                else _chrome.Invalidate();
                return;
            }
            _dragTab = -1; _dragActive = false; _dragTo = -1;
        }

        private void ChromeMouseDoubleClick(object sender, MouseEventArgs e)
        {
            if (e.Button != MouseButtons.Left) return;
            if (HitTest(e.Location) == "strip") ToggleMaximize();
        }

        private void DragWindow()
        {
            ReleaseCapture();
            SendMessage(Handle, WM_NCLBUTTONDOWN, (IntPtr)HTCAPTION, IntPtr.Zero);
        }

        private void ToggleMaximize()
        {
            WindowState = WindowState == FormWindowState.Maximized ? FormWindowState.Normal : FormWindowState.Maximized;
        }

        private void ShowProfileMenuAt()
        {
            var m = _metrics;
            var menu = BuildProfileMenu();
            menu.Show(_chrome, new Point((int)m.ProfileRect.X, (int)m.ProfileRect.Bottom + S(4)));
        }

        private ContextMenuStrip BuildProfileMenu()
        {
            var menu = PelixMenu.Create();
            menu.Items.Add(new ToolStripMenuItem("Профили") { Enabled = false, ForeColor = ColTextMute });
            foreach (var p in _store.Registry.profiles)
            {
                var id = p.id;
                bool current = !_private && id == _profileId;
                var item = new ToolStripMenuItem((current ? "●  " : "○  ") + p.name + (current ? "  (текущий)" : "")) { ForeColor = current ? ColAccentSoft : ColText };
                item.Click += (s, e) => SwitchProfile(id);
                menu.Items.Add(item);
            }
            menu.Items.Add(new ToolStripSeparator());
            var add = new ToolStripMenuItem("Новый профиль…") { ForeColor = ColText };
            add.Click += (s, e) => CreateAndSwitchProfile();
            menu.Items.Add(add);
            var priv = new ToolStripMenuItem("Приватное окно (без сохранения данных)") { ForeColor = ColText };
            priv.Click += (s, e) => SpawnPrivate();
            menu.Items.Add(priv);
            menu.Items.Add(new ToolStripSeparator());
            var about = new ToolStripMenuItem("О прототипе PELIX Chromium…") { ForeColor = ColTextDim };
            about.Click += (s, e) => ShowAbout();
            menu.Items.Add(about);
            return menu;
        }

        // ── Painting ──────────────────────────────────────────────────────────────
        private static GraphicsPath RoundRect(RectangleF r, float rad)
        {
            var p = new GraphicsPath();
            float d = Math.Max(1f, rad * 2f);
            if (d > r.Width) d = r.Width;
            if (d > r.Height) d = r.Height;
            p.AddArc(r.X, r.Y, d, d, 180, 90);
            p.AddArc(r.Right - d, r.Y, d, d, 270, 90);
            p.AddArc(r.Right - d, r.Bottom - d, d, d, 0, 90);
            p.AddArc(r.X, r.Bottom - d, d, d, 90, 90);
            p.CloseFigure();
            return p;
        }

        private void ChromePaint(object sender, PaintEventArgs e)
        {
            var g = e.Graphics;
            int W = _chrome.Width, stripH = S(StripH), chromeH = S(ChromeH);
            g.SmoothingMode = SmoothingMode.AntiAlias;
            g.TextRenderingHint = System.Drawing.Text.TextRenderingHint.ClearTypeGridFit;

            var m = ComputeMetrics();
            _metrics = m;
            _chrome.BackColor = ColStripTop;

            using (var bg = new LinearGradientBrush(new Rectangle(0, 0, Math.Max(1, W), stripH), ColStripTop, ColStripBottom, LinearGradientMode.Vertical))
                g.FillRectangle(bg, 0, 0, W, stripH);
            using (var tb = new SolidBrush(ColTool)) g.FillRectangle(tb, 0, stripH, W, chromeH - stripH);
            using (var bp = new Pen(ColBorder, Math.Max(1f, SF(1)))) g.DrawLine(bp, 0, chromeH - 1, W, chromeH - 1);

            DrawTabs(g, m, stripH);
            DrawWindowButtons(g, m);
            DrawToolbar(g, m);

            if (_dragActive)
            {
                float ix = m.TabRects.Count > 0 ? m.TabRects[Math.Min(m.TabRects.Count - 1, _dragTo)].X - SF(2) : SF(8);
                if (_dragTo >= m.ShownTabs) ix = m.TabRects[m.ShownTabs - 1].Right + SF(1);
                using (var ap = new Pen(ColAccent, SF(2))) g.DrawLine(ap, ix, SF(6), ix, stripH - SF(6));
            }
        }

        private void DrawTabs(Graphics g, ChromeMetrics m, int stripH)
        {
            for (int i = 0; i < m.TabRects.Count; i++)
            {
                var t = _tabs[i];
                var r = m.TabRects[i];
                bool active = i == _active;
                bool hoverTab = _hover == "tab:" + i || _hover == "tabclose:" + i;
                float rad = SF(9);

                using (var path = RoundRect(r, rad))
                {
                    if (active)
                    {
                        using (var fill = new SolidBrush(ColActiveTab)) g.FillPath(fill, path);
                        // subtle glow + red frame of the active tab (PELIX identity)
                        using (var glow = new Pen(Color.FromArgb(70, ColAccent), SF(2.5f))) g.DrawPath(glow, path);
                        using (var frame = new Pen(Color.FromArgb(235, ColAccentSoft), Math.Max(1.2f, SF(1.3f)))) g.DrawPath(frame, path);
                        using (var bar = new Pen(ColAccent, Math.Max(2f, SF(2.2f)))) g.DrawLine(bar, r.X + SF(10), r.Bottom - SF(1.2f), r.Right - SF(10), r.Bottom - SF(1.2f));
                    }
                    else if (hoverTab)
                    {
                        using (var fill = new SolidBrush(ColHover)) g.FillPath(fill, path);
                        using (var frame = new Pen(Color.FromArgb(70, ColBorder))) g.DrawPath(frame, path);
                    }
                }

                if (t.Pinned)
                {
                    var dot = new RectangleF(r.X + (r.Width - SF(8)) / 2f, r.Y + (r.Height - SF(8)) / 2f, SF(8), SF(8));
                    using (var b = new SolidBrush(ColAccent)) g.FillEllipse(b, dot);
                    continue;
                }

                var closeR = m.TabCloseRects[i];
                var textRect = new Rectangle((int)(r.X + SF(11)), (int)r.Y, (int)Math.Max(10, closeR.X - r.X - SF(14)), (int)r.Height);
                TextRenderer.DrawText(g, DisplayTitle(t), active ? _fontTabActive : _fontTab, textRect, active ? ColText : ColTextDim,
                    TextFormatFlags.Left | TextFormatFlags.VerticalCenter | TextFormatFlags.EndEllipsis | TextFormatFlags.NoPrefix | TextFormatFlags.SingleLine);

                bool closeHover = _hover == "tabclose:" + i;
                if (closeHover)
                {
                    using (var cb = new SolidBrush(Color.FromArgb(120, 200, 40, 62)))
                    using (var cp = RoundRect(closeR, SF(5))) g.FillPath(cb, cp);
                }
                var crossColor = closeHover ? Color.White : (active ? ColTextDim : ColTextMute);
                using (var pen = new Pen(crossColor, Math.Max(1.2f, SF(1.4f))))
                {
                    float cx = closeR.X + closeR.Width / 2f, cy = closeR.Y + closeR.Height / 2f, q = SF(4.2f);
                    g.DrawLine(pen, cx - q, cy - q, cx + q, cy + q);
                    g.DrawLine(pen, cx - q, cy + q, cx + q, cy - q);
                }
                if (t.IsLoading)
                {
                    using (var lp = new Pen(ColAccent, Math.Max(1.5f, SF(2)))) g.DrawLine(lp, r.X + SF(8), r.Bottom - SF(2), r.X + r.Width * 0.45f, r.Bottom - SF(2));
                }
            }

            // "+" new tab button
            if (!m.NewRect.IsEmpty)
            {
                bool hoverNew = _hover == "new";
                if (hoverNew)
                {
                    using (var nb = new SolidBrush(ColHover))
                    using (var np = RoundRect(m.NewRect, SF(7)))
                        g.FillPath(nb, np);
                }
                var c = new PointF(m.NewRect.X + m.NewRect.Width / 2f, m.NewRect.Y + m.NewRect.Height / 2f);
                using (var pen = new Pen(hoverNew ? ColText : ColTextDim, Math.Max(1.4f, SF(1.6f))))
                {
                    float q = SF(5.2f);
                    g.DrawLine(pen, c.X - q, c.Y, c.X + q, c.Y);
                    g.DrawLine(pen, c.X, c.Y - q, c.X, c.Y + q);
                }
            }
            if (_tabs.Count > m.ShownTabs)
            {
                // overflow indicator (tabs still reachable with Ctrl+Tab / Ctrl+1..8)
                using (var b = new SolidBrush(ColAccentSoft))
                {
                    var o = new PointF(m.NewRect.IsEmpty ? (m.MinRect.X - SF(24)) : m.NewRect.Right + SF(8), stripH / 2f);
                    g.FillEllipse(b, o.X - SF(2f), o.Y - SF(2f), SF(4), SF(4));
                    g.FillEllipse(b, o.X + SF(2f), o.Y - SF(2f), SF(4), SF(4));
                    g.FillEllipse(b, o.X + SF(6f), o.Y - SF(2f), SF(4), SF(4));
                }
            }
        }

        private void DrawWindowButtons(Graphics g, ChromeMetrics m)
        {
            float cy = m.CloseRect.Height / 2f;
            for (int k = 0; k < 3; k++)
            {
                var r = k == 0 ? m.MinRect : (k == 1 ? m.MaxRect : m.CloseRect);
                string id = k == 0 ? "winmin" : (k == 1 ? "winmax" : "winclose");
                bool hover = _hover == id;
                float cx = r.X + r.Width / 2f, y = cy;
                if (hover)
                {
                    using (var hb = new SolidBrush(k == 2 ? Color.FromArgb(232, 20, 44) : ColHover)) g.FillRectangle(hb, r);
                }
                Color c = hover ? Color.White : ColTextDim;
                using (var pen = new Pen(c, Math.Max(1.2f, SF(1.3f))))
                {
                    if (k == 0) g.DrawLine(pen, cx - SF(5), y, cx + SF(5), y);
                    else if (k == 1)
                    {
                        float q = SF(4.6f);
                        g.DrawRectangle(pen, cx - q, y - q, q * 2, q * 2);
                        if (WindowState == FormWindowState.Maximized)
                        {
                            g.DrawRectangle(pen, cx - q + SF(2.4f), y - q - SF(2.4f), q * 2, q * 2);
                        }
                    }
                    else
                    {
                        float q = SF(4.8f);
                        g.DrawLine(pen, cx - q, y - q, cx + q, y + q);
                        g.DrawLine(pen, cx - q, y + q, cx + q, y - q);
                    }
                }
            }
        }

        private void DrawToolbar(Graphics g, ChromeMetrics m)
        {
            var t = ActiveTab;
            bool loading = t != null && t.IsLoading;
            // nav buttons: chevrons + reload ring
            DrawNavArrow(g, m.BackRect, false, t != null && t.Browser != null && t.Browser.CanGoBack, _hover == "back");
            DrawNavArrow(g, m.FwdRect, true, t != null && t.Browser != null && t.Browser.CanGoForward, _hover == "fwd");
            DrawReload(g, m.ReloadRect, loading, _hover == "reload");

            // omnibox frame (the actual text is a native TextBox child positioned by PlaceOmni)
            using (var path = RoundRect(m.OmniRect, m.OmniRect.Height / 2f))
            {
                using (var fill = new SolidBrush(ColOmniBg)) g.FillPath(fill, path);
                bool focused = _omni.Focused;
                using (var frame = new Pen(focused ? Color.FromArgb(225, ColAccentSoft) : Color.FromArgb(64, 46, 56), focused ? Math.Max(1.5f, SF(1.5f)) : Math.Max(1f, SF(1f)))) g.DrawPath(frame, path);
            }
            // small red security dot left inside the omnibox area is skipped when the text is long; the TextBox starts at +14px, dot sits left of it.
            Color secDot = ColTextMute;
            if (t != null && t.Browser != null && !IsNewTab(t)) secDot = t.Url.StartsWith("https://", StringComparison.OrdinalIgnoreCase) ? Color.FromArgb(120, 220, 150) : ColAccentSoft;
            using (var dot = new SolidBrush(secDot))
                g.FillEllipse(dot, m.OmniRect.X + SF(12), m.OmniRect.Y + (m.OmniRect.Height - SF(6)) / 2f, SF(6), SF(6));

            // profile chip
            using (var path = RoundRect(m.ProfileRect, m.ProfileRect.Height / 2f))
            {
                bool hoverP = _hover == "profile";
                using (var fill = new SolidBrush(hoverP ? ColHover : Color.FromArgb(20, 15, 22))) g.FillPath(fill, path);
                using (var frame = new Pen(hoverP ? Color.FromArgb(150, ColAccentSoft) : ColBorder, Math.Max(1f, SF(1f)))) g.DrawPath(frame, path);
            }
            Color dotColor;
            try { dotColor = ColorTranslator.FromHtml(_private ? "#a855f7" : (_profile != null ? _profile.color : "#ff2a3d")); } catch { dotColor = ColAccent; }
            var dd = ProfileColorDot(m);
            using (var db = new SolidBrush(dotColor)) g.FillEllipse(db, dd);
            var name = _private ? "Приватно" : (_profile != null ? _profile.name : "Профиль");
            var nameRect = new Rectangle((int)(dd.Right + SF(7)), (int)m.ProfileRect.Y, (int)(m.ProfileRect.Width - SF(48)), (int)m.ProfileRect.Height);
            TextRenderer.DrawText(g, name, _fontUi, nameRect, ColText, TextFormatFlags.Left | TextFormatFlags.VerticalCenter | TextFormatFlags.EndEllipsis | TextFormatFlags.NoPrefix | TextFormatFlags.SingleLine);
            // chevron
            using (var pen = new Pen(ColTextDim, Math.Max(1.2f, SF(1.4f))))
            {
                float cx = m.ProfileRect.Right - SF(14), cy = m.ProfileRect.Y + m.ProfileRect.Height / 2f;
                g.DrawLines(pen, new[] { new PointF(cx - SF(3.5f), cy - SF(1.5f)), new PointF(cx, cy + SF(2f)), new PointF(cx + SF(3.5f), cy - SF(1.5f)) });
            }

            if (loading)
            {
                // thin red progress accent along the bottom edge of the toolbar
                using (var ap = new Pen(ColAccent, Math.Max(1.5f, SF(1.8f))))
                    g.DrawLine(ap, SF(8), m.OmniRect.Bottom + SF(5), m.OmniRect.Width * 0.3f, m.OmniRect.Bottom + SF(5));
            }
        }

        private void DrawNavArrow(Graphics g, RectangleF r, bool right, bool enabled, bool hover)
        {
            if (hover && enabled)
            {
                using (var hb = new SolidBrush(ColHover))
                using (var hp = RoundRect(r, SF(8)))
                    g.FillPath(hb, hp);
            }
            var c = new PointF(r.X + r.Width / 2f, r.Y + r.Height / 2f);
            float s = right ? 1f : -1f, q = SF(4.6f);
            using (var pen = new Pen(enabled ? ColText : ColTextMute, Math.Max(1.5f, SF(1.8f))) { StartCap = LineCap.Round, EndCap = LineCap.Round, LineJoin = LineJoin.Round })
                g.DrawLines(pen, new[] { new PointF(c.X - s * q * 0.55f, c.Y - q), new PointF(c.X + s * q * 0.55f, c.Y), new PointF(c.X - s * q * 0.55f, c.Y + q) });
        }

        private void DrawReload(Graphics g, RectangleF r, bool loading, bool hover)
        {
            if (hover)
            {
                using (var hb = new SolidBrush(ColHover))
                using (var hp = RoundRect(r, SF(8)))
                    g.FillPath(hb, hp);
            }
            var c = new PointF(r.X + r.Width / 2f, r.Y + r.Height / 2f);
            float radius = SF(5.4f);
            using (var pen = new Pen(hover ? ColText : ColTextDim, Math.Max(1.4f, SF(1.6f))) { StartCap = LineCap.Round, EndCap = LineCap.Round })
            {
                if (loading)
                {
                    float q = SF(4.4f);
                    g.DrawLine(pen, c.X - q, c.Y - q, c.X + q, c.Y + q);
                    g.DrawLine(pen, c.X - q, c.Y + q, c.X + q, c.Y - q);
                }
                else
                {
                    g.DrawArc(pen, c.X - radius, c.Y - radius, radius * 2, radius * 2, -60, 290);
                    // arrow head at the arc start (top-right)
                    double ang = -60 * Math.PI / 180.0;
                    float ax = c.X + (float)(Math.Cos(ang) * radius), ay = c.Y + (float)(Math.Sin(ang) * radius);
                    g.DrawLine(pen, ax, ay, ax - SF(3.6f), ay + SF(0.6f));
                    g.DrawLine(pen, ax, ay, ax + SF(0.4f), ay - SF(3.6f));
                }
            }
        }
    }
}
