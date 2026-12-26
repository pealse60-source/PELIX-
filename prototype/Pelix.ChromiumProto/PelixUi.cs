using System;
using System.Drawing;
using System.Drawing.Drawing2D;
using System.Windows.Forms;
using CefSharp;
using CefSharp.Handler;
using CefSharp.WinForms;

namespace Pelix.ChromiumProto
{
    public sealed class DoubleBufferedPanel : Panel
    {
        public DoubleBufferedPanel()
        {
            DoubleBuffered = true;
            SetStyle(ControlStyles.OptimizedDoubleBuffer | ControlStyles.AllPaintingInWmPaint | ControlStyles.UserPaint | ControlStyles.ResizeRedraw, true);
        }
    }

    /// <summary>Dark menu renderer matching the PELIX red/black palette.</summary>
    public sealed class PelixColorTable : ProfessionalColorTable
    {
        public override Color MenuItemSelected { get { return Color.FromArgb(58, 24, 34); } }
        public override Color MenuItemSelectedGradientBegin { get { return Color.FromArgb(58, 24, 34); } }
        public override Color MenuItemSelectedGradientEnd { get { return Color.FromArgb(58, 24, 34); } }
        public override Color MenuItemBorder { get { return Color.FromArgb(255, 42, 61); } }
        public override Color MenuBorder { get { return Color.FromArgb(58, 36, 46); } }
        public override Color ToolStripDropDownBackground { get { return Color.FromArgb(20, 16, 23); } }
        public override Color ImageMarginGradientBegin { get { return Color.FromArgb(20, 16, 23); } }
        public override Color ImageMarginGradientMiddle { get { return Color.FromArgb(20, 16, 23); } }
        public override Color ImageMarginGradientEnd { get { return Color.FromArgb(20, 16, 23); } }
        public override Color SeparatorDark { get { return Color.FromArgb(48, 32, 40); } }
        public override Color SeparatorLight { get { return Color.FromArgb(48, 32, 40); } }
    }

    public static class PelixMenu
    {
        public static ContextMenuStrip Create()
        {
            var m = new ContextMenuStrip
            {
                Renderer = new ToolStripProfessionalRenderer(new PelixColorTable()),
                BackColor = Color.FromArgb(20, 16, 23),
                ForeColor = Color.FromArgb(240, 232, 236),
                ShowImageMargin = false,
                Font = new Font("Segoe UI", 9.5f),
                Padding = new Padding(2, 4, 2, 4)
            };
            m.Renderer = new ToolStripProfessionalRenderer(new PelixColorTable()) { RoundedEdges = false };
            return m;
        }
    }

    /// <summary>Minimal modal prompt used for "new profile" (no dependency on Microsoft.VisualBasic).</summary>
    public sealed class PromptForm : Form
    {
        private readonly TextBox _box;
        public string Value { get { return _box.Text; } }

        public PromptForm(string title, string initial)
        {
            Text = title;
            FormBorderStyle = FormBorderStyle.FixedDialog;
            StartPosition = FormStartPosition.CenterParent;
            MinimizeBox = false;
            MaximizeBox = false;
            ShowInTaskbar = false;
            BackColor = Color.FromArgb(14, 12, 17);
            ForeColor = Color.FromArgb(240, 232, 236);
            ClientSize = new Size(360, 132);
            Font = new Font("Segoe UI", 9.5f);

            var label = new Label { Text = "Название профиля", ForeColor = Color.FromArgb(178, 168, 174), AutoSize = true, Location = new Point(16, 14) };
            _box = new TextBox
            {
                Text = initial ?? "",
                Location = new Point(16, 40),
                Width = 328,
                BackColor = Color.FromArgb(24, 18, 26),
                ForeColor = Color.FromArgb(244, 238, 241),
                BorderStyle = BorderStyle.FixedSingle
            };
            var ok = new Button { Text = "Создать", DialogResult = DialogResult.OK, Location = new Point(164, 88), Size = new Size(86, 30), FlatStyle = FlatStyle.Flat, BackColor = Color.FromArgb(190, 28, 46), ForeColor = Color.White };
            ok.FlatAppearance.BorderColor = Color.FromArgb(255, 80, 100);
            var cancel = new Button { Text = "Отмена", DialogResult = DialogResult.Cancel, Location = new Point(258, 88), Size = new Size(86, 30), FlatStyle = FlatStyle.Flat, BackColor = Color.FromArgb(30, 24, 32), ForeColor = Color.FromArgb(220, 212, 217) };
            cancel.FlatAppearance.BorderColor = Color.FromArgb(66, 48, 58);
            Controls.AddRange(new Control[] { label, _box, ok, cancel });
            AcceptButton = ok;
            CancelButton = cancel;
            Shown += (s, e) => { _box.SelectAll(); _box.Focus(); };
        }
    }

    /// <summary>
    /// Keyboard accelerators pressed while the Chromium page has focus arrive on CEF's UI thread, so they are
    /// forwarded to the WinForms shell for the same shortcut table used by the chrome/omnibox (see MainForm.HandleShortcut).
    /// </summary>
    /// <summary>Pure shortcut table shared by the keyboard handler (CEF thread) and the shell (UI thread).</summary>
    public static class PelixShortcuts
    {
        public static bool IsShortcut(bool ctrl, bool shift, bool alt, int vk)
        {
            int letter = (vk >= 0x41 && vk <= 0x5A) ? vk : 0; // A-Z
            if (ctrl && shift && !alt && letter == 0x4E) return true;                 // Ctrl+Shift+N
            if (ctrl && !shift && !alt && letter == 0x54) return true;               // Ctrl+T
            if (ctrl && !alt && letter == 0x57) return true;                         // Ctrl+W
            if (ctrl && !shift && !alt && letter == 0x4C) return true;               // Ctrl+L
            if (ctrl && !alt && vk == 0x09) return true;                             // Ctrl(+Shift)+Tab
            if (vk == 0x74 || (ctrl && !alt && letter == 0x52)) return true;         // F5 / Ctrl+R
            if (alt && !ctrl && !shift && (vk == 0x25 || vk == 0x27)) return true;   // Alt+Left/Right
            if (ctrl && !shift && !alt && vk >= 0x31 && vk <= 0x39) return true;     // Ctrl+1..9
            return false;
        }
    }

    public sealed class PelixKeyboardHandler : KeyboardHandler
    {
        private readonly Action<bool, bool, bool, int> _onShortcut;

        public PelixKeyboardHandler(Action<bool, bool, bool, int> onShortcut) { _onShortcut = onShortcut; }

        protected override bool OnPreKeyEvent(IWebBrowser chromiumWebBrowser, IBrowser browser, KeyType type, int windowsKeyCode, int nativeKeyCode,
            CefEventFlags modifiers, bool isSystemKey, ref bool isKeyboardShortcut)
        {
            if (type != KeyType.RawKeyDown && type != KeyType.KeyDown) return false;
            bool ctrl = (modifiers & CefEventFlags.ControlDown) == CefEventFlags.ControlDown;
            bool shift = (modifiers & CefEventFlags.ShiftDown) == CefEventFlags.ShiftDown;
            bool alt = (modifiers & CefEventFlags.AltDown) == CefEventFlags.AltDown;
            if (!ctrl && !alt) return false;
            if (!PelixShortcuts.IsShortcut(ctrl, shift, alt, windowsKeyCode)) return false;
            try { _onShortcut(ctrl, shift, alt, windowsKeyCode); } catch { return false; }
            isKeyboardShortcut = true;
            return true;
        }
    }

    /// <summary>Redirects window.open / target=_blank into a new PELIX tab instead of a bare popup window.</summary>
    public sealed class PelixLifeSpanHandler : LifeSpanHandler
    {
        private readonly Action<string> _openTab;

        public PelixLifeSpanHandler(Action<string> openTab) { _openTab = openTab; }

        protected override bool OnBeforePopup(IWebBrowser chromiumWebBrowser, IBrowser browser, IFrame frame, string targetUrl, string targetFrameName,
            WindowOpenDisposition targetDisposition, bool userGesture, IPopupFeatures popupFeatures, IWindowInfo windowInfo, IBrowserSettings browserSettings,
            ref bool noJavascriptAccess, out IWebBrowser newBrowser)
        {
            newBrowser = null;
            var url = targetUrl;
            if (string.IsNullOrEmpty(url) || url == "about:blank")
            {
                try { url = frame != null ? frame.Url : ""; } catch { url = ""; }
            }
            if (!string.IsNullOrEmpty(url) && (url.StartsWith("http://", StringComparison.OrdinalIgnoreCase) || url.StartsWith("https://", StringComparison.OrdinalIgnoreCase)))
            {
                try { _openTab(url); } catch { /* UI thread may be gone during shutdown */ }
            }
            return true; // never create an unmanaged popup window
        }
    }
}
