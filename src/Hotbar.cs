using System;
using System.Collections.Generic;
using System.Drawing;
using System.IO;
using System.Runtime.InteropServices;
using System.Threading.Tasks;
using System.Windows.Forms;
using Microsoft.Web.WebView2.Core;

namespace GameHub
{
    // Die Hotbar: eine schmale Leiste ueber allen Fenstern mit Spielen, Programmen und Ordnern.
    // Sie nimmt anderen Fenstern nie den Tastaturfokus weg.
    class HotbarWindow : Form
    {
        readonly MainForm owner;
        CoreWebView2Controller view;
        readonly Timer watch = new Timer { Interval = 60 };
        string edge = "top", mode = "auto";
        bool inGames, shown, ready, wanted;
        Size content = new Size(320, 64);
        int atEdgeMs, awayMs;
        public bool Pinned;   // per Tastenkuerzel geoeffnet: bleibt, bis es wieder gedrueckt wird

        [DllImport("dwmapi.dll")] static extern int DwmSetWindowAttribute(IntPtr hwnd, int attribute, ref int value, int size);
        [DllImport("user32.dll")] static extern bool SetWindowPos(IntPtr h, IntPtr after, int x, int y, int w, int hh, uint flags);

        public HotbarWindow(MainForm owner)
        {
            this.owner = owner;
            FormBorderStyle = FormBorderStyle.None;
            ShowInTaskbar = false;
            StartPosition = FormStartPosition.Manual;
            BackColor = Color.FromArgb(19, 22, 29);
            Text = "Game Hub Hotbar";
            watch.Tick += (s, e) => Tick();
        }

        protected override bool ShowWithoutActivation { get { return true; } }
        protected override CreateParams CreateParams
        {
            get
            {
                var p = base.CreateParams;
                p.ExStyle |= 0x80 | 0x08000000 | 0x8;   // kein Eintrag in der Taskleiste, nimmt keinen Fokus, immer vorn
                return p;
            }
        }

        protected override void OnHandleCreated(EventArgs e)
        {
            base.OnHandleCreated(e);
            int round = 2, border = 0x00423A34;   // abgerundete Ecken und duenner Rand (Windows 11)
            try { DwmSetWindowAttribute(Handle, 33, ref round, sizeof(int)); DwmSetWindowAttribute(Handle, 34, ref border, sizeof(int)); } catch (Exception) { }
        }

        public async Task InitAsync(CoreWebView2Environment env, string steamArt)
        {
            var h = Handle;
            view = await env.CreateCoreWebView2ControllerAsync(h);
            view.DefaultBackgroundColor = BackColor;
            var w = view.CoreWebView2;
            w.Settings.AreDefaultContextMenusEnabled = false;
            w.Settings.AreBrowserAcceleratorKeysEnabled = false;
            w.Settings.IsStatusBarEnabled = false;
            w.Settings.IsZoomControlEnabled = false;
            w.Settings.AreDevToolsEnabled = owner.DebugPort > 0;
            w.SetVirtualHostNameToFolderMapping("launcher.example", Paths.Web, CoreWebView2HostResourceAccessKind.Deny);
            w.SetVirtualHostNameToFolderMapping("art.example", Paths.Art, CoreWebView2HostResourceAccessKind.DenyCors);
            if (steamArt != null) w.SetVirtualHostNameToFolderMapping("steamart.example", steamArt, CoreWebView2HostResourceAccessKind.DenyCors);
            w.NavigationStarting += (s, e) => { if (!e.Uri.StartsWith("https://launcher.example/hotbar/")) e.Cancel = true; };
            w.WebMessageReceived += (s, e) => { if (e.Source.StartsWith("https://launcher.example/hotbar/")) owner.OnHotbarMessage(e.WebMessageAsJson); };
            view.Bounds = new Rectangle(Point.Empty, ClientSize);
            w.Navigate("https://launcher.example/hotbar/index.html");
        }

        public void Post(string json) { if (view != null) view.CoreWebView2.PostWebMessageAsJson(json); }

        // Einstellungen uebernehmen: Rand, Verhalten, ob sie in Vollbildspielen erscheinen darf.
        public void Apply(string edge, string mode, bool inGames)
        {
            this.edge = edge; this.mode = mode; this.inGames = inGames;
            Pinned = false;
            Place();
            if (mode == "always") Reveal(); else Conceal();
            watch.Enabled = true;
        }

        // Die Seite meldet, wie gross die Leiste mit ihrem Inhalt ist.
        public void SetContent(int w, int h)
        {
            ready = true;
            content = new Size(Math.Max(60, Math.Min(w, 3000)), Math.Max(40, Math.Min(h, 2000)));
            Place();
            if (wanted) Reveal();
        }

        Rectangle Target()
        {
            var a = Screen.PrimaryScreen.WorkingArea;
            const int gap = 10;
            int w = Math.Min(content.Width, a.Width - 2 * gap), h = Math.Min(content.Height, a.Height - 2 * gap);
            switch (edge)
            {
                case "bottom": return new Rectangle(a.Left + (a.Width - w) / 2, a.Bottom - h - gap, w, h);
                case "left": return new Rectangle(a.Left + gap, a.Top + (a.Height - h) / 2, w, h);
                case "right": return new Rectangle(a.Right - w - gap, a.Top + (a.Height - h) / 2, w, h);
                default: return new Rectangle(a.Left + (a.Width - w) / 2, a.Top + gap, w, h);
            }
        }

        void Place()
        {
            var r = Target();
            if (Bounds != r) Bounds = r;
            if (view != null) view.Bounds = new Rectangle(Point.Empty, ClientSize);
        }

        public void Reveal()
        {
            wanted = true;
            if (!ready || shown) return;
            shown = true;
            Place();
            Show();
            SetWindowPos(Handle, new IntPtr(-1), 0, 0, 0, 0, 0x1 | 0x2 | 0x10);   // nach vorn, ohne Fokus
            if (view != null) view.IsVisible = true;
        }

        public void Conceal()
        {
            wanted = false; atEdgeMs = 0; awayMs = 0;
            if (!shown) return;
            shown = false;
            Hide();
            if (view != null) view.IsVisible = false;
        }

        public void Toggle() { if (shown) { Pinned = false; Conceal(); } else { Pinned = true; Reveal(); } }
        public bool IsShown { get { return shown; } }

        // Zeiger am Bildschirmrand: einblenden. Zeiger weg: ausblenden.
        void Tick()
        {
            if (mode == "always") { if (!shown) Reveal(); return; }
            var p = Cursor.Position;
            var r = Target();
            var a = Screen.PrimaryScreen.Bounds;
            if (shown)
            {
                if (Pinned) return;
                var near = Rectangle.Inflate(r, 28, 28);
                // bis zum Bildschirmrand zaehlt alles als "auf der Leiste", sonst flackert sie beim Hinfahren
                if (edge == "top") near = Rectangle.FromLTRB(near.Left, a.Top, near.Right, near.Bottom);
                else if (edge == "bottom") near = Rectangle.FromLTRB(near.Left, near.Top, near.Right, a.Bottom);
                else if (edge == "left") near = Rectangle.FromLTRB(a.Left, near.Top, near.Right, near.Bottom);
                else near = Rectangle.FromLTRB(near.Left, near.Top, a.Right, near.Bottom);
                awayMs = near.Contains(p) ? 0 : awayMs + watch.Interval;
                if (awayMs >= 650) Conceal();
                return;
            }
            if (mode != "auto") return;
            bool at = edge == "top" ? p.Y <= a.Top + 1 && p.X >= r.Left && p.X <= r.Right
                    : edge == "bottom" ? p.Y >= a.Bottom - 2 && p.X >= r.Left && p.X <= r.Right
                    : edge == "left" ? p.X <= a.Left + 1 && p.Y >= r.Top && p.Y <= r.Bottom
                    : p.X >= a.Right - 2 && p.Y >= r.Top && p.Y <= r.Bottom;
            atEdgeMs = at ? atEdgeMs + watch.Interval : 0;
            if (atEdgeMs >= 240 && (inGames || !Shell.ForegroundIsFullscreen(Handle))) { atEdgeMs = 0; Reveal(); }
        }

        protected override void OnFormClosing(FormClosingEventArgs e)
        {
            watch.Enabled = false;
            base.OnFormClosing(e);
        }
    }
}
