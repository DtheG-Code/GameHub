using System;
using System.Collections;
using System.Collections.Generic;
using System.Diagnostics;
using System.Drawing;
using System.IO;
using System.Linq;
using System.Net;
using System.Net.Http;
using System.Runtime.InteropServices;
using System.Text;
using System.Text.RegularExpressions;
using System.Threading;
using System.Threading.Tasks;
using System.Web.Script.Serialization;
using System.Windows.Forms;
using Microsoft.Web.WebView2.Core;

namespace GameHub
{
    using Dict = Dictionary<string, object>;

    static class Program
    {
        [DllImport("user32.dll", CharSet = CharSet.Unicode)] public static extern uint RegisterWindowMessage(string name);
        [DllImport("user32.dll")] public static extern bool PostMessage(IntPtr h, uint msg, IntPtr w, IntPtr l);

        [STAThread]
        static void Main(string[] args)
        {
            Application.EnableVisualStyles();
            Application.SetCompatibleTextRenderingDefault(false);

            var opt = Options.Parse(args);
            if (!string.IsNullOrEmpty(opt.DataDir)) Paths.Data = Path.GetFullPath(opt.DataDir);
            if (opt.ScanOnly)
            {
                // Nur Spieleliste ausgeben (fuer Tests, ohne Fenster).
                var sw = Stopwatch.StartNew();
                var fast = Scanner.ScanLaunchers(Paths.Art, null);
                long t1 = sw.ElapsedMilliseconds;
                var all = opt.Fast ? fast : Scanner.ScanDrives(fast, null, Paths.Art, null);
                File.WriteAllText(opt.ScanOutput, new JavaScriptSerializer { MaxJsonLength = int.MaxValue }
                    .Serialize(new Dict { { "launcherMs", t1 }, { "driveMs", sw.ElapsedMilliseconds - t1 }, { "games", all } }), new UTF8Encoding(false));
                return;
            }
            if (opt.WaitPid > 0) { try { Process.GetProcessById(opt.WaitPid).WaitForExit(15000); } catch (Exception) { } }
            // Nur einmal starten: ein zweiter Aufruf holt das laufende Fenster nach vorn.
            var key = Scanner.Hash(Paths.Data.ToLowerInvariant());
            bool first;
            using (var one = new Mutex(true, "GameHub-" + key, out first))
            {
                if (!first) { PostMessage(new IntPtr(0xFFFF), RegisterWindowMessage("GameHub.Show." + key), IntPtr.Zero, IntPtr.Zero); return; }
                Application.Run(new MainForm(opt, key));
            }
        }
    }

    class Options
    {
        public int DebugPort;
        public bool Windowed, TestPage, ScanOnly, Fast, Tray, OnlyManual, FakeMedia, FakeDevice;
        public int WaitPid;
        public string UpdateApi;
        public string ScanOutput, DataDir, SaveDir;

        public static Options Parse(string[] args)
        {
            var o = new Options();
            foreach (var a in args)
            {
                if (a.StartsWith("--debug-port=")) int.TryParse(a.Substring(13), out o.DebugPort);
                else if (a == "--windowed") o.Windowed = true;
                else if (a == "--test") o.TestPage = true;
                else if (a == "--tray") o.Tray = true;
                else if (a == "--fast") o.Fast = true;
                else if (a == "--only-manual") o.OnlyManual = true;   // fuer Tests: nichts auf dem PC suchen
            else if (a == "--fake-media") o.FakeMedia = true;     // fuer Tests: Pruefton statt Mikrofon
            else if (a == "--fake-device") o.FakeDevice = true;   // fuer Tests: Pruefton, aber mit der echten Abfrage der Freigabe
            else if (a.StartsWith("--wait-pid=")) int.TryParse(a.Substring(11), out o.WaitPid);   // nach einem Update: warten, bis die alte Sitzung beendet ist
            else if (a.StartsWith("--update-api=")) o.UpdateApi = a.Substring(13);                // fuer Tests: andere Adresse fuer die Update-Auskunft
                else if (a.StartsWith("--data=")) o.DataDir = a.Substring(7);
                else if (a.StartsWith("--save-dir=")) o.SaveDir = a.Substring(11);   // fuer Tests (nur mit --debug-port): Dateien aus dem Chat ohne Dialog in diesen Ordner speichern
                else if (a.StartsWith("--scan=")) { o.ScanOnly = true; o.ScanOutput = a.Substring(7); }
            }
            return o;
        }
    }

    static class Paths
    {
        public static readonly string App = AppDomain.CurrentDomain.BaseDirectory;
        public static string Web { get { return Path.Combine(App, "web"); } }
        // Daten liegen neben dem Programmordner, damit ein Neubau sie nicht anfasst.
        public static string Data = Path.GetFullPath(Path.Combine(App, "..", "data"));
        public static string Art { get { return Path.Combine(Data, "art"); } }
        public static string Settings { get { return Path.Combine(Data, "settings.json"); } }
        public static string Library { get { return Path.Combine(Data, "library.json"); } }
        public static string Cache { get { return Path.Combine(Data, "games.json"); } }
    }

    // Unsichtbares Fenster fuer Tastenkuerzel, die ueberall in Windows gelten, und fuer den Ruf "zeig dich".
    class MsgWindow : NativeWindow
    {
        [DllImport("user32.dll")] static extern bool RegisterHotKey(IntPtr h, int id, uint mods, uint vk);
        [DllImport("user32.dll")] static extern bool UnregisterHotKey(IntPtr h, int id);
        public Action<int> OnHotkey;
        public Action OnShow;
        readonly uint showMsg;

        public MsgWindow(string key) { showMsg = Program.RegisterWindowMessage("GameHub.Show." + key); CreateHandle(new CreateParams()); }

        // "Ctrl+Alt+G" -> Kuerzel anmelden; liefert false, wenn es schon vergeben oder ungueltig ist.
        public bool Register(int id, string combo)
        {
            UnregisterHotKey(Handle, id);
            if (string.IsNullOrWhiteSpace(combo)) return true;
            uint mods = 0x4000; Keys key = Keys.None;
            foreach (var part in combo.Split('+'))
            {
                var t = part.Trim();
                if (t.Equals("Ctrl", StringComparison.OrdinalIgnoreCase)) mods |= 2;
                else if (t.Equals("Alt", StringComparison.OrdinalIgnoreCase)) mods |= 1;
                else if (t.Equals("Shift", StringComparison.OrdinalIgnoreCase)) mods |= 4;
                else if (t.Equals("Win", StringComparison.OrdinalIgnoreCase)) mods |= 8;
                else if (!Enum.TryParse(t, true, out key)) return false;
            }
            // Funktionstasten duerfen allein stehen, alles andere braucht Strg, Alt oder Win
            bool alone = key >= Keys.F1 && key <= Keys.F24;
            return key != Keys.None && ((mods & 0xF) != 0 || alone) && RegisterHotKey(Handle, id, mods, (uint)key);
        }

        public void Unregister(int id) { UnregisterHotKey(Handle, id); }

        [DllImport("user32.dll")] static extern void keybd_event(byte vk, byte scan, uint flags, UIntPtr extra);

        // Drueckt eine Taste oder Kombination, als kaeme sie von der Tastatur. Sie geht an das Programm im Vordergrund.
        public static void SendCombo(string combo)
        {
            var mods = new List<byte>(); Keys key = Keys.None;
            foreach (var part in (combo ?? "").Split('+'))
            {
                var t = part.Trim();
                if (t.Equals("Ctrl", StringComparison.OrdinalIgnoreCase)) mods.Add(0x11);
                else if (t.Equals("Alt", StringComparison.OrdinalIgnoreCase)) mods.Add(0x12);
                else if (t.Equals("Shift", StringComparison.OrdinalIgnoreCase)) mods.Add(0x10);
                else if (t.Equals("Win", StringComparison.OrdinalIgnoreCase)) mods.Add(0x5B);
                else if (!Enum.TryParse(t, true, out key)) return;
            }
            if (key == Keys.None) return;
            foreach (var m in mods) keybd_event(m, 0, 0, UIntPtr.Zero);
            keybd_event((byte)key, 0, 0, UIntPtr.Zero);
            keybd_event((byte)key, 0, 2, UIntPtr.Zero);
            mods.Reverse();
            foreach (var m in mods) keybd_event(m, 0, 2, UIntPtr.Zero);
        }

        protected override void WndProc(ref Message m)
        {
            if (m.Msg == 0x0312 && OnHotkey != null) OnHotkey(m.WParam.ToInt32());
            else if (m.Msg == showMsg && showMsg != 0 && OnShow != null) OnShow();
            base.WndProc(ref m);
        }
    }

    class MainForm : Form
    {
        const string LauncherOrigin = "https://launcher.example/launcher/";
        const string LauncherHost = "launcher.example";
        // Anfragen nach Mikrofon oder Kamera, die auf die einmalige Zustimmung in der Oberflaeche warten
        class PermAsk { public string Kind; public CoreWebView2PermissionRequestedEventArgs Args; public CoreWebView2Deferral Deferral; }
        readonly List<PermAsk> permWait = new List<PermAsk>();
        const string TestOrigin = "https://test.example/";
        const string RemotePlayUrl = "https://www.xbox.com/de-DE/remoteplay";
        const string CloudUrl = "https://www.xbox.com/de-DE/play";

        readonly Options opt;
        readonly JavaScriptSerializer json = new JavaScriptSerializer { MaxJsonLength = int.MaxValue };
        readonly MsgWindow msg;
        readonly NotifyIcon tray = new NotifyIcon();
        readonly System.Windows.Forms.Timer track = new System.Windows.Forms.Timer { Interval = 4000 };
        CoreWebView2Environment env;
        CoreWebView2Controller launcher, stream;
        HotbarWindow hotbar;
        List<Game> games = new List<Game>(), owned = new List<Game>();
        Dict lib = new Dict(), steamNames;
        readonly System.Windows.Forms.Timer dlTimer = new System.Windows.Forms.Timer { Interval = 2500 };
        HashSet<string> dlActive = new HashSet<string>();
        bool dlBusy;
        bool fullscreen, pageAlive, quitting, scanning, tracking, hotbarBusy;
        string launchedId, steamArt;
        readonly Dictionary<string, DateTime[]> sessions = new Dictionary<string, DateTime[]>();   // Spiel -> [Beginn, zuletzt gesehen]
        List<KeyValuePair<string, string>> dirIndex = new List<KeyValuePair<string, string>>();
        readonly Dict hotkeyState = new Dict();
        int scanRun, itemKeys;
        NetClient net;
        readonly System.Windows.Forms.Timer syncTimer = new System.Windows.Forms.Timer { Interval = 3000 };
        bool syncBusy, updating;
        string lastPresence = "";
        Updater.Release pendingUpdate;
        readonly System.Windows.Forms.Timer updTimer = new System.Windows.Forms.Timer { Interval = 30000 };

        public int DebugPort { get { return opt.DebugPort; } }

        // Protokoll fuer die Fehlersuche: was im Stream-Fenster passiert. Nur Adresse ohne Parameter, keine Inhalte.
        void Log(string text)
        {
            try
            {
                var f = Path.Combine(Paths.Data, "diagnose.log");
                if (File.Exists(f) && new FileInfo(f).Length > 300000) File.Delete(f);
                File.AppendAllText(f, DateTime.Now.ToString("yyyy-MM-dd HH:mm:ss") + "  " + text.Replace("\r", " ").Replace("\n", " ") + Environment.NewLine, Encoding.UTF8);
            }
            catch (Exception) { }
        }

        static string Where(string uri)
        {
            Uri u;
            if (!Uri.TryCreate(uri, UriKind.Absolute, out u)) return "?";
            var p = u.Host + u.AbsolutePath;
            return p.Length > 90 ? p.Substring(0, 90) : p;
        }

        // F1 bis F3 gelten im Stream immer, egal wo auf der Seite gerade der Tastaturfokus liegt.
        void Hotkey(Keys key)
        {
            if (stream == null || !stream.IsVisible) return;
            Log("Taste " + key + ", Seite " + Where(stream.CoreWebView2.Source) + (pageAlive ? "" : ", eigenes Skript ist dort nicht aktiv"));
            Send(stream, "hotkey", key.ToString());
        }

        [DllImport("dwmapi.dll")]
        static extern int DwmSetWindowAttribute(IntPtr hwnd, int attribute, ref int value, int size);

        protected override void OnHandleCreated(EventArgs e)
        {
            base.OnHandleCreated(e);
            int dark = 1; // dunkle Titelleiste im Fenstermodus
            try { DwmSetWindowAttribute(Handle, 20, ref dark, sizeof(int)); } catch (Exception) { }
        }

        public MainForm(Options o, string key)
        {
            opt = o;
            Text = opt.DebugPort > 0 ? "Game Hub (Testfenster)" : "Game Hub";
            if (opt.DebugPort > 0) ShowInTaskbar = false;   // ein Testfenster soll sich nicht an die Taskleiste heften lassen
            BackColor = Color.FromArgb(10, 12, 16);
            KeyPreview = true;
            try { Icon = Icon.ExtractAssociatedIcon(Application.ExecutablePath); } catch (Exception) { }
            StartPosition = FormStartPosition.CenterScreen;
            ClientSize = new Size(1600, 900);
            MinimumSize = new Size(1040, 640);
            SetFullscreen(!o.Windowed && Str(ReadSettings() as Dict, "startMode") != "window");
            if (o.Tray) { WindowState = FormWindowState.Minimized; Shown += (s, e) => HideToTray(); }
            Load += async (s, e) =>
            {
                try { await InitAsync(); }
                catch (Exception ex)
                {
                    MessageBox.Show(this, "Die Oberfläche konnte nicht starten:\n\n" + ex.Message, "Game Hub");
                    quitting = true; Close();
                }
            };
            Resize += (s, e) => LayoutViews();
            Activated += (s, e) => FocusActive();
            // Liegt der Fokus auf dem Fenster selbst statt auf der Seite, kommen die Tasten hier an
            KeyDown += (s, e) =>
            {
                if (e.KeyCode == Keys.F11) { e.Handled = true; SetFullscreen(!fullscreen); }
                else if (e.KeyCode == Keys.F1 || e.KeyCode == Keys.F2 || e.KeyCode == Keys.F3) { e.Handled = true; Hotkey(e.KeyCode); }
            };

            msg = new MsgWindow(key) { OnShow = ShowMain, OnHotkey = id => { if (id == 1) ToggleMain(); else if (id == 3) Send(launcher, "net", new Dict { { "t", "hotkey" }, { "d", "mute" } }); else if (id == 2 && hotbar != null) hotbar.Toggle(); else if (id >= 100 && hotbar != null) RunHotbarItem(id - 100); } };
            tray.Icon = Icon; tray.Text = "Game Hub";
            tray.DoubleClick += (s, e) => ShowMain();
            tray.MouseUp += (s, e) => { if (e.Button == MouseButtons.Left) ShowMain(); };
            track.Tick += (s, e) => TrackTick();
            dlTimer.Tick += (s, e) => DownloadTick();
            syncTimer.Tick += (s, e) => { syncTimer.Stop(); SyncNow(); };
            FormClosing += (s, e) =>
            {
                // Schliessen legt die App in den Infobereich, wenn das gewuenscht ist oder die Hotbar laeuft
                var set = ReadSettings() as Dict;
                if (!quitting && e.CloseReason == CloseReason.UserClosing && launcher != null && (Flag(set, "closeToTray", false) || hotbar != null)) { e.Cancel = true; HideToTray(); return; }
                EndSessions(true);
                SaveCleanup();
                if (net != null) net.Stop();
                tray.Visible = false;
                if (hotbar != null) hotbar.Close();
            };
        }

        void SetFullscreen(bool on)
        {
            fullscreen = on;
            if (on)
            {
                FormBorderStyle = FormBorderStyle.None;
                WindowState = FormWindowState.Normal;
                Bounds = Screen.FromControl(this).Bounds;
            }
            else
            {
                FormBorderStyle = FormBorderStyle.Sizable;
                var a = Screen.FromControl(this).WorkingArea;
                var size = new Size(Math.Min(1680, a.Width), Math.Min(980, a.Height));
                Bounds = new Rectangle(a.X + (a.Width - size.Width) / 2, a.Y + (a.Height - size.Height) / 2, size.Width, size.Height);
            }
            LayoutViews();
            if (launcher != null) SendSystem();
        }

        // ---- Fenster zeigen und verstecken ----

        void ShowMain()
        {
            Show();
            if (WindowState == FormWindowState.Minimized) WindowState = FormWindowState.Normal;
            if (fullscreen) Bounds = Screen.FromControl(this).Bounds;
            if (launcher != null && (stream == null || !stream.IsVisible)) launcher.IsVisible = true;
            Activate();
            FocusActive();
        }

        void HideToTray()
        {
            tray.Visible = true;
            Hide();
            if (launcher != null) launcher.IsVisible = false;   // unsichtbar braucht die Oberflaeche keine Grafikleistung
        }

        void ToggleMain() { if (Visible && WindowState != FormWindowState.Minimized && ContainsFocus) HideToTray(); else ShowMain(); }

        void BuildTrayMenu()
        {
            var m = new ContextMenuStrip();
            m.Items.Add("Game Hub öffnen", null, (s, e) => ShowMain());
            var set = ReadSettings() as Dict;
            var bar = Sub(set, "hotbar");
            var item = new ToolStripMenuItem("Hotbar") { Checked = Flag(bar, "on", false) };
            item.Click += (s, e) => { bar["on"] = !Flag(bar, "on", false); SaveSettings(new Dict { { "hotbar", bar } }); };
            m.Items.Add(item);
            var recent = games.Select(g => new { g, last = Num(Meta(g.id, false), "last") }).Where(x => x.last > 0).OrderByDescending(x => x.last).Take(6).ToList();
            if (recent.Count > 0) m.Items.Add(new ToolStripSeparator());
            foreach (var r in recent) { var id = r.g.id; m.Items.Add(r.g.name, null, (s, e) => Launch(id)); }
            m.Items.Add(new ToolStripSeparator());
            m.Items.Add("Beenden", null, (s, e) => { quitting = true; Close(); });
            var old = tray.ContextMenuStrip; tray.ContextMenuStrip = m;
            if (old != null) old.Dispose();
        }

        // ---- Start ----

        async Task InitAsync()
        {
            Directory.CreateDirectory(Paths.Data);
            Directory.CreateDirectory(Paths.Art);
            LoadLib();

            // Zwei Grafikchips im System: Browser-Engine und Bildglaettung sollen beide auf der RTX laufen.
            var browserArgs = "--force-high-performance-gpu --autoplay-policy=no-user-gesture-required";
            if (opt.FakeMedia) browserArgs += " --use-fake-device-for-media-stream --use-fake-ui-for-media-stream";
            else if (opt.FakeDevice) browserArgs += " --use-fake-device-for-media-stream";
            if (opt.DebugPort > 0) browserArgs += " --remote-debugging-port=" + opt.DebugPort + " --remote-debugging-address=127.0.0.1";
            env = await CoreWebView2Environment.CreateAsync(null, Path.Combine(Paths.Data, "browser"),
                new CoreWebView2EnvironmentOptions(browserArgs));

            if (opt.TestPage) { await ShowStreamAsync(TestOrigin + "index.html"); return; }

            launcher = await env.CreateCoreWebView2ControllerAsync(Handle);
            Setup(launcher);
            var w = launcher.CoreWebView2;
            w.Settings.AreDefaultContextMenusEnabled = false;
            w.SetVirtualHostNameToFolderMapping("launcher.example", Paths.Web, CoreWebView2HostResourceAccessKind.Deny);
            w.SetVirtualHostNameToFolderMapping("art.example", Paths.Art, CoreWebView2HostResourceAccessKind.DenyCors);
            steamArt = Scanner.SteamArtFolder();
            if (steamArt != null) w.SetVirtualHostNameToFolderMapping("steamart.example", steamArt, CoreWebView2HostResourceAccessKind.DenyCors);
            w.NavigationStarting += (s, e) => { if (!e.Uri.StartsWith(LauncherOrigin)) e.Cancel = true; };
            w.WebMessageReceived += OnLauncherMessage;
            // Mikrofon und Kamera darf nur die eigene Oberflaeche nutzen (Sprachraeume), und jedes erst nach einer einmaligen Zustimmung dort.
            // Die Anfrage nennt nur die Herkunft (https://launcher.example/), nicht die Seite: deshalb nach dem Rechnernamen vergleichen.
            w.PermissionRequested += (s, e) =>
            {
                e.SavesInProfile = false;   // nichts im Browser-Profil merken: eine dort gespeicherte Ablehnung liesse sich in der Oberflaeche nicht aufheben
                Uri u;
                var own = Uri.TryCreate(e.Uri, UriKind.Absolute, out u) && u.Scheme == "https" && u.Host == LauncherHost;
                var kind = e.PermissionKind == CoreWebView2PermissionKind.Microphone ? "mic" : e.PermissionKind == CoreWebView2PermissionKind.Camera ? "cam" : null;
                if (!own || kind == null) { e.State = CoreWebView2PermissionState.Deny; return; }
                if (Flag(ReadSettings() as Dict, kind + "Allowed", false)) { e.State = CoreWebView2PermissionState.Allow; return; }
                var first = !permWait.Any(x => x.Kind == kind);
                permWait.Add(new PermAsk { Kind = kind, Args = e, Deferral = e.GetDeferral() });
                if (first) Send(launcher, "permAsk", kind);
            };
            // Aeltere Fassungen haben das Mikrofon wegen eines falschen Adressvergleichs abgelehnt und das im Profil gespeichert: zuruecksetzen.
            try
            {
                await w.Profile.SetPermissionStateAsync(CoreWebView2PermissionKind.Microphone, "https://" + LauncherHost, CoreWebView2PermissionState.Default);
                await w.Profile.SetPermissionStateAsync(CoreWebView2PermissionKind.Camera, "https://" + LauncherHost, CoreWebView2PermissionState.Default);
            }
            catch (Exception ex) { Log("Mikrofon-Freigabe zuruecksetzen: " + ex.Message); }
            // Dateien vom eigenen Server (verschluesselte Anhaenge, Profilbilder) laufen ueber das Programm und dessen gesicherte Verbindung
            w.AddWebResourceRequestedFilter(NetOrigin + "*", CoreWebView2WebResourceContext.All);
            w.WebResourceRequested += OnNetResource;
            LayoutViews();
            if (!Visible) launcher.IsVisible = false;
            w.Navigate(LauncherOrigin + "index.html");

            tray.Visible = true;
            BuildTrayMenu();
            RegisterHotkeys();
            track.Start();
            dlTimer.Start();
            net = new NetClient(Paths.Data) { OnEvent = OnNet };
            net.Start();
            // Updates: Reste wegraeumen, kurz nach dem Start und dann alle sechs Stunden nachsehen (abschaltbar)
            if (opt.UpdateApi != null) Updater.Api = opt.UpdateApi;
            var cleanup = Task.Run(() => Updater.Cleanup());
            updTimer.Tick += (s, e) => { updTimer.Interval = 6 * 3600 * 1000; if (Flag(ReadSettings() as Dict, "autoUpdate", true)) CheckUpdate(false); };
            if (opt.DebugPort == 0 || opt.UpdateApi != null) updTimer.Start();
            await ApplyHotbar();
        }

        void Setup(CoreWebView2Controller c)
        {
            c.DefaultBackgroundColor = Color.FromArgb(10, 12, 16);
            c.CoreWebView2.Settings.AreBrowserAcceleratorKeysEnabled = false;
            c.CoreWebView2.Settings.IsStatusBarEnabled = false;
            c.CoreWebView2.Settings.IsZoomControlEnabled = false;
            c.CoreWebView2.Settings.AreDevToolsEnabled = opt.DebugPort > 0;
            c.AcceleratorKeyPressed += (s, e) =>
            {
                // Funktionstasten meldet der Browser hier, bevor die Seite sie sieht.
                if (e.KeyEventKind != CoreWebView2KeyEventKind.KeyDown) return;
                var key = (Keys)e.VirtualKey;
                if (key == Keys.F11) { e.Handled = true; BeginInvoke((Action)(() => SetFullscreen(!fullscreen))); }
                else if ((key == Keys.F1 || key == Keys.F2 || key == Keys.F3) && c == stream)
                {
                    e.Handled = true;
                    if (e.PhysicalKeyStatus.WasKeyDown == 0) BeginInvoke((Action)(() => Hotkey(key))); // gehaltene Taste nicht wiederholen
                }
            };
        }

        async Task ShowStreamAsync(string url)
        {
            if (stream == null)
            {
                stream = await env.CreateCoreWebView2ControllerAsync(Handle);
                Setup(stream);
                var w = stream.CoreWebView2;
                w.SetVirtualHostNameToFolderMapping("test.example", Path.Combine(Paths.Web, "test"), CoreWebView2HostResourceAccessKind.Deny);
                w.WebMessageReceived += OnStreamMessage;
                w.NavigationStarting += (s, e) => { pageAlive = false; };
                w.NavigationCompleted += (s, e) => Log("Seite geladen: " + Where(w.Source) + (e.IsSuccess ? "" : ", Fehler " + e.WebErrorStatus));
                w.SourceChanged += (s, e) => Log("Adresse: " + Where(w.Source));
                w.NewWindowRequested += (s, e) => Log("Seite öffnet ein neues Fenster: " + Where(e.Uri));
                w.ContainsFullScreenElementChanged += (s, e) => Log("Vollbild der Seite: " + (w.ContainsFullScreenElement ? "an" : "aus"));
                Log("Stream-Fenster angelegt, Programm vom " + File.GetLastWriteTime(Application.ExecutablePath).ToString("yyyy-MM-dd HH:mm"));
                var sb = new StringBuilder();
                // Welche Skripte in welcher Reihenfolge geladen werden, steht im web-Ordner selbst. So passen Programm und
                // Skripte auch dann zusammen, wenn der Ordner erneuert wurde, waehrend noch eine aeltere Fassung lief.
                var files = new List<string> { "shared/defaults.js", "stream/smooth.js", "stream/input.js", "stream/hints.js", "stream/auto.js", "stream/teach.js", "stream/drive.js", "stream/quick.js", "stream/overlay.js" };
                var listFile = Path.Combine(Paths.Web, "stream", "reihenfolge.txt");
                if (File.Exists(listFile))
                {
                    files.Clear();
                    foreach (var line in File.ReadAllLines(listFile, Encoding.UTF8))
                    {
                        var name = line.Trim();
                        if (name.Length > 0 && !name.StartsWith("#") && !name.Contains("..") && name.EndsWith(".js")) files.Add(name);
                    }
                }
                foreach (var f in files)
                    sb.AppendLine(File.ReadAllText(Path.Combine(Paths.Web, f), Encoding.UTF8));
                // Nur auf der Xbox-Seite und der Testseite aktiv, niemals auf Anmeldeseiten.
                var guard = "(()=>{if(window.top!==window)return;const h=location.hostname;" +
                            "if(h!=='test.example'&&h!=='xbox.com'&&!h.endsWith('.xbox.com'))return;\n" + sb + "\n})();";
                await w.AddScriptToExecuteOnDocumentCreatedAsync(guard);
            }
            stream.IsVisible = true;
            if (launcher != null) launcher.IsVisible = false;
            LayoutViews();
            stream.CoreWebView2.Navigate(url);
            FocusActive();
        }

        void ShowLauncher()
        {
            if (launcher == null) { quitting = true; Close(); return; }
            launcher.IsVisible = true;
            if (stream != null)
            {
                stream.IsVisible = false;
                stream.CoreWebView2.Navigate("about:blank"); // beendet die Verbindung zur Konsole
            }
            LayoutViews();
            FocusActive();
            Send(launcher, "settings", ReadSettings());
        }

        void LayoutViews()
        {
            var r = new Rectangle(Point.Empty, ClientSize);
            if (r.Width == 0 || r.Height == 0) return;
            if (launcher != null) launcher.Bounds = r;
            if (stream != null) stream.Bounds = r;
        }

        void FocusActive()
        {
            var c = stream != null && stream.IsVisible ? stream : launcher;
            if (c == null || !c.IsVisible) return;
            try { c.MoveFocus(CoreWebView2MoveFocusReason.Programmatic); } catch (Exception) { }
        }

        // ---- Nachrichten --------------------------------------------------

        void Send(CoreWebView2Controller c, string type, object data)
        {
            if (c == null) return;
            c.CoreWebView2.PostWebMessageAsJson(json.Serialize(new Dict { { "type", type }, { "data", data } }));
        }

        Dict ParseMessage(CoreWebView2WebMessageReceivedEventArgs e)
        {
            try { return json.DeserializeObject(e.WebMessageAsJson) as Dict; }
            catch (Exception) { return null; }
        }

        static string Str(Dict m, string key) { object v; return m != null && m.TryGetValue(key, out v) ? v as string : null; }
        static bool Flag(Dict m, string key, bool def) { object v; return m != null && m.TryGetValue(key, out v) && v is bool ? (bool)v : def; }
        static long Num(Dict m, string key) { object v; if (m == null || !m.TryGetValue(key, out v) || v == null) return 0; try { return Convert.ToInt64(v); } catch (Exception) { return 0; } }
        static Dict Sub(Dict m, string key)
        {
            object v;
            if (m != null && m.TryGetValue(key, out v) && v is Dict) return (Dict)v;
            var d = new Dict();
            if (m != null) m[key] = d;
            return d;
        }
        static List<object> Items(Dict m, string key)
        {
            object v;
            if (m == null || !m.TryGetValue(key, out v) || v == null || v is string || !(v is IEnumerable)) return new List<object>();
            return ((IEnumerable)v).Cast<object>().ToList();
        }

        async void OnLauncherMessage(object sender, CoreWebView2WebMessageReceivedEventArgs e)
        {
            if (!e.Source.StartsWith(LauncherOrigin)) return;
            var m = ParseMessage(e);
            var id = Str(m, "id");
            try
            {
                switch (Str(m, "type"))
                {
                    case "ready":
                        Send(launcher, "settings", ReadSettings());
                        SendLibrary();
                        SendSystem();
                        if (net != null) Send(launcher, "net", new Dict { { "t", "state" }, { "d", net.State() } });
                        Scan(true);
                        break;
                    case "netState": Send(launcher, "net", new Dict { { "t", "state" }, { "d", net.State() } }); break;
                    case "netJoin":
                        try { await net.Join(Str(m, "invite"), Str(m, "name"), Environment.MachineName); }
                        catch (Exception ex) { Send(launcher, "net", new Dict { { "t", "joinError" }, { "d", ex.Message } }); }
                        Send(launcher, "net", new Dict { { "t", "state" }, { "d", net.State() } });
                        break;
                    case "netLeave": await net.Leave(); Send(launcher, "net", new Dict { { "t", "state" }, { "d", net.State() } }); break;
                    case "netSync": SyncNow(); break;
                    case "updateCheck": CheckUpdate(true); break;
                    case "updateApply": ApplyUpdate(); break;
                    case "netShare": lastPresence = null; PushPresence(); break;   // Einstellung "Zuletzt gespielt teilen" geaendert
                    case "netSign":
                    case "netEcdh":
                        {
                            // Unterschreiben und Schluesselvereinbarung geschehen hier, damit die geheimen Schluessel Windows nie verlassen
                            var tag = Str(m, "tag");
                            try
                            {
                                var v = Str(m, "type") == "netSign" ? net.Sign(Str(m, "data") ?? "") : net.Ecdh(Str(m, "e") ?? "", Str(m, "ctx") ?? "");
                                Send(launcher, "net", new Dict { { "t", "reply" }, { "d", new Dict { { "tag", tag }, { "ok", true }, { "data", v } } } });
                            }
                            catch (Exception ex) { Send(launcher, "net", new Dict { { "t", "reply" }, { "d", new Dict { { "tag", tag }, { "ok", false }, { "error", ex.Message } } } }); }
                            break;
                        }
                    case "voiceActive":
                        // Das Kuerzel zum Stummschalten gilt nur, solange man im Sprachraum ist
                        msg.Unregister(3);
                        if (m.ContainsKey("on") && m["on"] is bool && (bool)m["on"]) hotkeyState["mute"] = msg.Register(3, Str(ReadSettings() as Dict, "hotkeyMute") ?? "Ctrl+Alt+M");
                        break;
                    case "fileSave":
                    case "fileSaveEnd":
                        {
                            var tag = Str(m, "tag");
                            try
                            {
                                var v = Str(m, "type") == "fileSave" ? SaveStart(Str(m, "name"), Num(m, "size")) : SaveEnd(Str(m, "token"), Flag(m, "ok", false));
                                Send(launcher, "net", new Dict { { "t", "reply" }, { "d", new Dict { { "tag", tag }, { "ok", true }, { "data", v } } } });
                            }
                            catch (Exception ex) { Send(launcher, "net", new Dict { { "t", "reply" }, { "d", new Dict { { "tag", tag }, { "ok", false }, { "error", ex.Message } } } }); }
                            break;
                        }
                    case "fileReveal":
                        {
                            // Zeigt nur Dateien, die in dieser Sitzung ueber den Speichern-Dialog entstanden sind
                            SaveJob job;
                            var token = Str(m, "token");
                            if (token != null && saves.TryGetValue(token, out job) && job.Out == null && File.Exists(job.Path)) Process.Start("explorer.exe", "/select,\"" + job.Path + "\"");
                            break;
                        }
                    case "netCall":
                        {
                            var path = Str(m, "path");
                            var tag = Str(m, "tag");
                            if (path == null || !NetPaths.Contains(path)) break;   // nur die vorgesehenen Aufrufe
                            try { var r = await net.Call(path, m.ContainsKey("body") ? m["body"] : new Dict()); Send(launcher, "net", new Dict { { "t", "reply" }, { "d", new Dict { { "tag", tag }, { "ok", true }, { "data", r } } } }); }
                            catch (Exception ex) { Send(launcher, "net", new Dict { { "t", "reply" }, { "d", new Dict { { "tag", tag }, { "ok", false }, { "error", ex.Message } } } }); }
                            break;
                        }
                    case "launch": Launch(id); break;
                    case "install": Install(id); break;
                    case "owned": LoadOwned(scanRun); break;
                    case "remoteplay": await ShowStreamAsync(RemotePlayUrl); break;
                    case "cloud": await ShowStreamAsync(CloudUrl); break;
                    case "test": await ShowStreamAsync(TestOrigin + "index.html"); break;
                    case "saveSettings": WriteSettings(m); break;
                    case "quit": quitting = true; Close(); break;
                    case "hide": HideToTray(); break;
                    case "fullscreen": SetFullscreen(!fullscreen); break;
                    case "rescan": Scan(false); break;
                    case "meta": SetMeta(id, m["patch"] as Dict); break;
                    case "pick": Pick(Str(m, "what"), id); break;
                    case "removeGame": RemoveManual(id); break;
                    case "removeFolder": lib["folders"] = Items(lib, "folders").Where(x => !string.Equals(x as string, Str(m, "path"), StringComparison.OrdinalIgnoreCase)).ToList(); SaveLib(); SendLibrary(); Scan(false); break;
                    case "openFolder":
                        {
                            var g = games.Find(x => x.id == id);
                            var dir = g == null ? null : g.dir ?? (File.Exists(g.target) ? Path.GetDirectoryName(g.target) : null);
                            if (dir != null && Directory.Exists(dir)) Process.Start("explorer.exe", "\"" + dir + "\"");
                            break;
                        }
                    case "openStore": { var g = games.Find(x => x.id == id) ?? owned.Find(x => x.id == id); if (g != null && g.store != null && (g.store.StartsWith("https://") || g.store.StartsWith("ms-windows-store://"))) Process.Start(new ProcessStartInfo(g.store) { UseShellExecute = true }); break; }
                    case "shortcut": DesktopShortcut(id); break;
                    case "openData": Process.Start("explorer.exe", "\"" + Paths.Data + "\""); break;
                    case "openPrivacy": Process.Start(new ProcessStartInfo(Str(m, "what") == "cam" ? "ms-settings:privacy-webcam" : "ms-settings:privacy-microphone") { UseShellExecute = true }); break;
                    case "permAnswer":
                        {
                            var ok = Flag(m, "ok", false); var kind = Str(m, "kind");
                            if (kind != "mic" && kind != "cam") break;
                            if (ok) SaveSettings(new Dict { { kind + "Allowed", true } });
                            foreach (var a in permWait.Where(x => x.Kind == kind).ToList())
                            {
                                try { a.Args.State = ok ? CoreWebView2PermissionState.Allow : CoreWebView2PermissionState.Deny; a.Deferral.Complete(); } catch (Exception) { }
                                permWait.Remove(a);
                            }
                            break;
                        }
                    case "autostart": SetAutostart(Flag(m, "on", false)); SendSystem(); break;
                    case "covers": await FetchCovers(false); break;
                    case "power": Power(Str(m, "what")); break;
                }
            }
            catch (Exception ex) { Send(launcher, "error", ex.Message); }
        }

        void OnStreamMessage(object sender, CoreWebView2WebMessageReceivedEventArgs e)
        {
            Uri u;
            if (!Uri.TryCreate(e.Source, UriKind.Absolute, out u) || u.Scheme != "https") return;
            if (u.Host != "test.example" && u.Host != "xbox.com" && !u.Host.EndsWith(".xbox.com")) return;
            var m = ParseMessage(e);
            // Bewusst klein gehalten: eine Webseite darf hier keine Programme starten.
            switch (Str(m, "type"))
            {
                case "ready":
                    pageAlive = true;
                    Log("Eigenes Skript bereit auf " + Where(e.Source));
                    Send(stream, "settings", ReadSettings());
                    break;
                case "status":
                    var text = Str(m, "data") ?? "";
                    Log("Zustand: " + (text.Length > 700 ? text.Substring(0, 700) : text));
                    break;
                case "saveSettings": WriteSettings(m); break;
                case "back": ShowLauncher(); break;
            }
        }

        // ---- Bibliothek: eigene Angaben zu den Spielen ----------------------

        void LoadLib()
        {
            try { if (File.Exists(Paths.Library)) lib = json.DeserializeObject(File.ReadAllText(Paths.Library, Encoding.UTF8)) as Dict ?? new Dict(); }
            catch (Exception) { lib = new Dict(); }
            // Erste Verwendung: die bisherige Liste "zuletzt gestartet" uebernehmen
            if (!lib.ContainsKey("meta"))
            {
                var recent = Items(ReadSettings() as Dict, "recent");
                long now = NowMs();
                for (int i = 0; i < recent.Count; i++) if (recent[i] is string) Meta((string)recent[i], true)["last"] = now - i * 60000L;
            }
        }

        void SaveLib() { WriteJson(Paths.Library, lib); }

        void WriteJson(string file, object data)
        {
            try
            {
                var tmp = file + ".tmp";
                File.WriteAllText(tmp, json.Serialize(data), new UTF8Encoding(false));
                if (File.Exists(file)) File.Replace(tmp, file, null); else File.Move(tmp, file);
            }
            catch (Exception) { }
        }

        static long NowMs() { return (long)(DateTime.UtcNow - new DateTime(1970, 1, 1)).TotalMilliseconds; }

        Dict Meta(string id, bool create)
        {
            var all = Sub(lib, "meta");
            object v;
            if (all.TryGetValue(id, out v) && v is Dict) return (Dict)v;
            if (!create) return null;
            var d = new Dict(); all[id] = d; return d;
        }

        void SendLibrary()
        {
            Send(launcher, "library", new Dict { { "meta", Sub(lib, "meta") }, { "folders", Items(lib, "folders") }, { "running", sessions.Keys.ToList() } });
            BuildTrayMenu();
            SendHotbar();
        }

        static readonly HashSet<string> MetaKeys = new HashSet<string> { "fav", "hidden", "name", "args", "admin", "tags", "art", "hero" };

        void SetMeta(string id, Dict patch)
        {
            if (id == null || patch == null) return;
            var m = Meta(id, true);
            foreach (var kv in patch)
            {
                if (!MetaKeys.Contains(kv.Key)) continue;
                if (kv.Value == null || (kv.Value is string && ((string)kv.Value).Length == 0) || (kv.Value is bool && !(bool)kv.Value)) m.Remove(kv.Key); else m[kv.Key] = kv.Value;
            }
            m["mt"] = NowMs();
            syncTimer.Stop(); syncTimer.Start();
            SaveLib();
            SendLibrary();
        }

        List<Game> ManualGames()
        {
            var res = new List<Game>();
            foreach (var o in Items(lib, "manual").OfType<Dict>())
            {
                var exe = Str(o, "exe");
                if (exe == null || !File.Exists(exe)) continue;
                res.Add(new Game { id = Str(o, "id"), name = Str(o, "name"), source = "Manuell", target = exe, args = Str(o, "args"), exe = Str(o, "icon") ?? exe, dir = Str(o, "dir") });
            }
            return res;
        }

        void RemoveManual(string id)
        {
            lib["manual"] = Items(lib, "manual").Where(o => !(o is Dict) || Str((Dict)o, "id") != id).ToList();
            Sub(lib, "meta").Remove(id);
            SaveLib();
            games.RemoveAll(g => g.id == id);
            SendGames();
            SendLibrary();
        }

        // ---- Spiele suchen ------------------------------------------------

        async void Scan(bool first)
        {
            int run = ++scanRun;
            scanning = true;
            if (first)
            {
                // Sofort zeigen, was beim letzten Mal gefunden wurde; die Suche laeuft danach im Hintergrund
                try { if (File.Exists(Paths.Cache)) games = json.Deserialize<List<Game>>(File.ReadAllText(Paths.Cache, Encoding.UTF8)) ?? games; } catch (Exception) { }
            }
            SendGames();
            var manual = ManualGames();
            var folders = Items(lib, "folders").OfType<string>().ToList();
            var deep = Flag(ReadSettings() as Dict, "deepScan", true);
            var only = opt.OnlyManual;
            var found = await Task.Run(() => only ? Scanner.ScanManual(Paths.Art, manual) : Scanner.ScanLaunchers(Paths.Art, manual));
            if (run != scanRun) return;
            if (only) deep = false;
            if (games.Count == 0 || !deep) { games = found; SendGames(); }
            if (deep)
            {
                found = await Task.Run(() => Scanner.ScanDrives(found, folders, Paths.Art, () => run != scanRun || quitting));
                if (run != scanRun) return;
                games = found;
            }
            scanning = false;
            ApplySizes();
            SendGames();
            WriteJson(Paths.Cache, games);
            BuildTrayMenu();
            SendHotbar();
            ComputeSizes(run);
            LoadOwned(run);
        }

        // ---- Updates ueber GitHub ----

        async void CheckUpdate(bool asked)
        {
            try
            {
                var r = await Updater.Latest();
                if (r != null && Updater.Compare(r.Version, Updater.Current) > 0)
                {
                    pendingUpdate = r;
                    Send(launcher, "update", new Dict { { "t", "found" }, { "d", new Dict { { "version", r.Version }, { "notes", r.Notes }, { "size", r.Size }, { "quiet", !asked } } } });
                }
                else Send(launcher, "update", new Dict { { "t", "none" }, { "d", new Dict { { "asked", asked } } } });
            }
            catch (Exception ex) { if (asked) Send(launcher, "update", new Dict { { "t", "error" }, { "d", "Die Suche nach Updates hat nicht geklappt: " + ex.GetBaseException().Message } }); }
        }

        async void ApplyUpdate()
        {
            if (updating || pendingUpdate == null) return;
            updating = true;
            try
            {
                await Updater.Apply(pendingUpdate, (state, pct) => BeginInvoke((Action)(() => Send(launcher, "update", new Dict { { "t", "progress" }, { "d", new Dict { { "state", state }, { "pct", pct } } } }))));
                await Task.Delay(1100);
                // Mit denselben Angaben neu starten; die neue Sitzung wartet, bis diese beendet ist
                var args = string.Join(" ", Environment.GetCommandLineArgs().Skip(1).Where(a => !a.StartsWith("--wait-pid=")).Select(a => "\"" + a.Replace("\"", "") + "\"")) + " --wait-pid=" + Process.GetCurrentProcess().Id;
                Process.Start(new ProcessStartInfo(Application.ExecutablePath, args) { UseShellExecute = false, WorkingDirectory = Paths.App });
                quitting = true; Close();
            }
            catch (Exception ex) { updating = false; Send(launcher, "update", new Dict { { "t", "error" }, { "d", ex.GetBaseException().Message } }); }
        }

        // ---- Eigener Server: Freunde, Raeume, Sprache, Lobbys, Abgleich ----

        const string NetOrigin = "https://net.example/";
        static readonly HashSet<string> NetPaths = new HashSet<string> { "/v1/invite", "/v1/link", "/v1/members/remove", "/v1/members/roles", "/v1/roles/save", "/v1/roles/remove", "/v1/me", "/v1/profile", "/v1/avatar/remove", "/v1/banner/remove", "/v1/device/endorse", "/v1/device/remove",
            "/v1/lobby/create", "/v1/lobby/join", "/v1/lobby/leave", "/v1/lobby/invite", "/v1/lobby/ready", "/v1/lobby/start",
            "/v1/room/create", "/v1/room/update", "/v1/room/remove", "/v1/room/leave", "/v1/room/keys/get", "/v1/room/keys/put", "/v1/room/send", "/v1/room/history", "/v1/room/delete", "/v1/room/typing",
            "/v1/voice/join", "/v1/voice/leave", "/v1/voice/state", "/v1/voice/signal", "/v1/file/start", "/v1/file/abort" };
        static readonly string[] NetFiles = { "GET /blob", "GET /avatar", "GET /banner", "PUT /blob", "PUT /avatar", "PUT /banner", "GET /file", "PUT /file" };

        // ---- Grosse Dateien aus dem Chat speichern ----
        // Das Fenster holt und entschluesselt Stueck fuer Stueck und reicht jedes Stueck hierher; geschrieben wird nur in die Datei,
        // die der Nutzer im Speichern-Dialog selbst gewaehlt hat. Das Fenster erfaehrt den Pfad nicht und kann keinen anderen nennen.
        class SaveJob { public string Path, Temp; public FileStream Out; public long Size, Written; public int Next; }
        readonly Dictionary<string, SaveJob> saves = new Dictionary<string, SaveJob>();
        [DllImport("kernel32.dll", CharSet = CharSet.Unicode, SetLastError = true)]
        static extern Microsoft.Win32.SafeHandles.SafeFileHandle CreateFileW(string name, uint access, uint share, IntPtr security, uint disposition, uint flags, IntPtr template);

        static string QueryValue(Uri uri, string key)
        {
            foreach (var p in uri.Query.TrimStart('?').Split('&')) { var i = p.IndexOf('='); if (i > 0 && p.Substring(0, i) == key) return Uri.UnescapeDataString(p.Substring(i + 1)); }
            return null;
        }
        static string SafeFileName(string name)
        {
            name = new string((name ?? "").Select(c => c < 32 || Path.GetInvalidFileNameChars().Contains(c) ? '_' : c).ToArray()).Trim().TrimEnd('.', ' ');
            if (name.Length > 120) { var ext = Path.GetExtension(name); if (ext.Length > 16) ext = ""; name = name.Substring(0, 120 - ext.Length) + ext; }
            // Namen, die Windows fuer Geraete reserviert, lassen sich nicht anlegen
            if (name.Length == 0 || Regex.IsMatch(Path.GetFileNameWithoutExtension(name), "^(CON|PRN|AUX|NUL|COM[1-9]|LPT[1-9])$", RegexOptions.IgnoreCase)) name = "Datei" + (name.Length == 0 ? "" : "-" + name);
            return name;
        }
        // Wie ein Browser: Die Datei traegt den Vermerk "aus dem Internet", damit Windows vor dem Ausfuehren prueft und warnt.
        static void MarkFromInternet(string path)
        {
            try
            {
                using (var h = CreateFileW(path + ":Zone.Identifier", 0x40000000, 0, IntPtr.Zero, 2, 0x80, IntPtr.Zero))
                {
                    if (h.IsInvalid) return;
                    using (var fs = new FileStream(h, FileAccess.Write)) { var b = Encoding.ASCII.GetBytes("[ZoneTransfer]\r\nZoneId=3\r\n"); fs.Write(b, 0, b.Length); }
                }
            }
            catch (Exception) { }
        }
        Dict SaveStart(string name, double size)
        {
            if (!(size > 0) || size > 6L * 1024 * 1024 * 1024) throw new Exception("Die Datei hat keine gültige Größe.");
            string path;
            var test = opt.DebugPort > 0 && !string.IsNullOrEmpty(opt.SaveDir) && Directory.Exists(opt.SaveDir);
            if (test) path = Path.Combine(Path.GetFullPath(opt.SaveDir), SafeFileName(name));
            else using (var d = new SaveFileDialog { Title = "Datei speichern", FileName = SafeFileName(name), OverwritePrompt = true, AddExtension = false, Filter = "Alle Dateien|*.*" })
            {
                var last = Str(ReadSettings() as Dict, "saveDir");
                var downloads = Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.UserProfile), "Downloads");
                d.InitialDirectory = !string.IsNullOrEmpty(last) && Directory.Exists(last) ? last : Directory.Exists(downloads) ? downloads : Environment.GetFolderPath(Environment.SpecialFolder.MyDocuments);
                if (d.ShowDialog(this) != DialogResult.OK) return new Dict { { "token", "" } };
                path = Path.GetFullPath(d.FileName);
            }
            try { var drive = new DriveInfo(Path.GetPathRoot(path)); if (drive.AvailableFreeSpace < (long)size + 64L * 1024 * 1024) throw new IOException("platz"); }
            catch (IOException ex) { if (ex.Message == "platz") throw new Exception("Auf dem Laufwerk ist nicht genug Platz für diese Datei."); }
            catch (Exception) { }   // Netzlaufwerk ohne Auskunft: dann zeigt es sich beim Schreiben
            if (!test) SaveSettings(new Dict { { "saveDir", Path.GetDirectoryName(path) } });
            var job = new SaveJob { Path = path, Temp = path + ".gh-teil", Size = (long)size };
            try { job.Out = new FileStream(job.Temp, FileMode.Create, FileAccess.Write, FileShare.None, 1 << 16, true); }
            catch (Exception) { throw new Exception("In diesen Ordner lässt sich nicht schreiben."); }
            var token = Guid.NewGuid().ToString("N");
            saves[token] = job;
            return new Dict { { "token", token }, { "name", Path.GetFileName(path) } };
        }
        Dict SaveEnd(string token, bool ok)
        {
            SaveJob job;
            if (token == null || !saves.TryGetValue(token, out job)) throw new Exception("Diese Übertragung gibt es nicht mehr.");
            if (job.Out == null) return new Dict { { "name", Path.GetFileName(job.Path) } };
            var whole = ok && job.Written == job.Size;
            try { job.Out.Dispose(); } catch (Exception) { whole = false; }
            job.Out = null;
            if (!whole)
            {
                try { File.Delete(job.Temp); } catch (Exception) { }
                saves.Remove(token);
                if (ok) throw new Exception("Die Datei ist nicht vollständig angekommen.");
                return new Dict();
            }
            try { if (File.Exists(job.Path)) File.Delete(job.Path); File.Move(job.Temp, job.Path); }
            catch (Exception) { try { File.Delete(job.Temp); } catch (Exception) { } saves.Remove(token); throw new Exception("Die Datei ließ sich nicht an ihren Platz legen. Ist sie in einem anderen Programm geöffnet?"); }
            MarkFromInternet(job.Path);
            return new Dict { { "name", Path.GetFileName(job.Path) } };
        }
        void SaveCleanup()
        {
            foreach (var job in saves.Values.Where(j => j.Out != null)) { try { job.Out.Dispose(); } catch (Exception) { } try { File.Delete(job.Temp); } catch (Exception) { } job.Out = null; }
        }

        async void OnNetResource(object sender, CoreWebView2WebResourceRequestedEventArgs e)
        {
            if (!e.Request.Uri.StartsWith(NetOrigin)) return;
            var done = e.GetDeferral();
            var head = "Access-Control-Allow-Origin: https://launcher.example\r\nAccess-Control-Allow-Methods: GET, PUT\r\nAccess-Control-Allow-Headers: Content-Type\r\nCache-Control: no-store\r\nX-Content-Type-Options: nosniff";
            try
            {
                var uri = new Uri(e.Request.Uri);
                if (e.Request.Method == "OPTIONS") { e.Response = env.CreateWebResourceResponse(null, 204, "No Content", head); return; }
                if (e.Request.Method == "PUT" && uri.AbsolutePath == "/local/part")
                {
                    // Ein entschluesseltes Stueck einer grossen Datei: der Reihe nach an die gewaehlte Datei anhaengen
                    SaveJob job; int n;
                    var token = QueryValue(uri, "t");
                    if (token == null || !saves.TryGetValue(token, out job) || job.Out == null || !int.TryParse(QueryValue(uri, "n"), out n)) { e.Response = env.CreateWebResourceResponse(null, 404, "Not Found", head); return; }
                    byte[] part;
                    using (var ms = new MemoryStream()) { if (e.Request.Content != null) e.Request.Content.CopyTo(ms); part = ms.ToArray(); }
                    if (n != job.Next || part.Length == 0 || part.Length > 9 * 1024 * 1024 || job.Written + part.Length > job.Size) { e.Response = env.CreateWebResourceResponse(null, 409, "Conflict", head); return; }
                    job.Next++;   // vor dem Schreiben: Ein zweites Stueck mit derselben Nummer kommt so nie dazwischen
                    try { await job.Out.WriteAsync(part, 0, part.Length); job.Written += part.Length; }
                    catch (Exception) { e.Response = env.CreateWebResourceResponse(null, 507, "Insufficient Storage", head); return; }
                    e.Response = env.CreateWebResourceResponse(null, 204, "No Content", head);
                    return;
                }
                if (net == null || !NetFiles.Contains(e.Request.Method + " " + uri.AbsolutePath)) { e.Response = env.CreateWebResourceResponse(null, 404, "Not Found", head); return; }
                byte[] body = null;
                if (e.Request.Method == "PUT")
                {
                    using (var ms = new MemoryStream()) { if (e.Request.Content != null) e.Request.Content.CopyTo(ms); body = ms.ToArray(); }
                    if (body.Length > 11 * 1024 * 1024) { e.Response = env.CreateWebResourceResponse(null, 413, "Too Large", head); return; }
                }
                var r = await net.Raw(new HttpMethod(e.Request.Method), "/v1" + uri.AbsolutePath + uri.Query, body, e.Request.Headers.Contains("Content-Type") ? e.Request.Headers.GetHeader("Content-Type") : null, uri.AbsolutePath == "/file");
                // Profilbilder und Banner tragen ihre Fassung in der Adresse: Sie duerfen im Speicher des Fensters bleiben
                var keep = e.Request.Method == "GET" && r.Item1 == 200 && (uri.AbsolutePath == "/avatar" || uri.AbsolutePath == "/banner");
                if (keep) head = head.Replace("Cache-Control: no-store", "Cache-Control: private, max-age=31536000, immutable");
                e.Response = env.CreateWebResourceResponse(new MemoryStream(r.Item2), r.Item1, r.Item1 == 200 ? "OK" : "Fehler", head + (r.Item3.Length > 0 ? "\r\nContent-Type: " + r.Item3 : ""));
            }
            catch (Exception) { e.Response = env.CreateWebResourceResponse(null, 502, "Bad Gateway", head); }
            finally { done.Complete(); }
        }
        static readonly string[] SyncKeys = { "fav", "tags", "hidden", "name" };

        void OnNet(string type, object data)
        {
            Send(launcher, "net", new Dict { { "t", type }, { "d", data } });
            if (type == "hello") { lastPresence = ""; PushPresence(); SyncNow(); }
            else if (type == "sync") SyncNow();
        }

        // Den Freunden zeigen, was gerade laeuft
        async void PushPresence()
        {
            if (net == null || !net.Connected) return;
            var g = sessions.Keys.Select(id => games.Find(x => x.id == id)).FirstOrDefault(x => x != null);
            var name = g == null ? "" : (Str(Meta(g.id, false), "name") ?? g.name);
            if (name == lastPresence) return;
            lastPresence = name;
            // Zuletzt gespielt geht nur mit, wenn es in den Einstellungen nicht abgeschaltet ist; sonst wird es zurueckgezogen
            var soc = Sub(ReadSettings() as Dict, "social");
            object recent = null;
            if (Flag(soc, "shareRecent", true))
                recent = games.Select(x => new { x, last = Math.Max(Num(Meta(x.id, false), "last"), x.last) }).Where(x => x.last > 0).OrderByDescending(x => x.last).Take(5)
                    .Select(x => new Dict { { "name", Str(Meta(x.x.id, false), "name") ?? x.x.name }, { "at", x.last } }).ToList();
            try { await net.Call("/v1/presence", new Dict { { "game", name }, { "recent", recent } }); } catch (Exception) { lastPresence = null; }
        }

        // Abgleich zwischen den eigenen Geraeten: Favoriten, Sammlungen, Ausgeblendetes, Namen, Spielzeit.
        // Je Spiel gilt die juengere Aenderung; Spielzeit und letzter Start nehmen den groesseren Wert.
        Dict BuildSync()
        {
            var meta = new Dict();
            foreach (var kv in Sub(lib, "meta"))
            {
                var m = kv.Value as Dict;
                if (m == null) continue;
                var o = new Dict();
                foreach (var k in SyncKeys) if (m.ContainsKey(k)) o[k] = m[k];
                foreach (var k in new[] { "play", "last", "count", "mt" }) if (Num(m, k) > 0) o[k] = Num(m, k);
                if (o.Count > 0) meta[kv.Key] = o;
            }
            return new Dict { { "v", 1 }, { "meta", meta } };
        }

        // Fremden Stand einarbeiten. Liefert [hat sich hier etwas geaendert, hat dieses Geraet Neueres].
        bool[] MergeSync(Dict remote)
        {
            bool changed = false, ahead = false;
            var rm = remote == null ? new Dict() : Sub(remote, "meta");
            foreach (var kv in rm)
            {
                var r = kv.Value as Dict;
                if (r == null || kv.Key.Length > 200) continue;
                var l = Meta(kv.Key, true);
                if (Num(r, "mt") > Num(l, "mt"))
                {
                    foreach (var k in SyncKeys) { if (r.ContainsKey(k)) l[k] = r[k]; else l.Remove(k); }
                    l["mt"] = Num(r, "mt"); changed = true;
                }
                else if (Num(l, "mt") > Num(r, "mt")) ahead = true;
                foreach (var k in new[] { "play", "last", "count" })
                {
                    if (Num(r, k) > Num(l, k)) { l[k] = Num(r, k); changed = true; }
                    else if (Num(l, k) > Num(r, k)) ahead = true;
                }
            }
            foreach (var kv in Sub(lib, "meta")) if (!rm.ContainsKey(kv.Key) && kv.Value is Dict && ((Dict)kv.Value).Count > 0) ahead = true;
            return new[] { changed, ahead };
        }

        async void SyncNow()
        {
            if (net == null || !net.Connected || syncBusy) return;
            syncBusy = true;
            try
            {
                var r = await net.Call("/v1/sync", null, HttpMethod.Get);
                long rev = Num(r, "rev");
                var res = MergeSync(r.ContainsKey("data") ? r["data"] as Dict : null);
                bool changed = res[0];
                for (int attempt = 0; res[1] && attempt < 3; attempt++)
                {
                    var p = await net.Call("/v1/sync", new Dict { { "baseRev", rev }, { "data", BuildSync() } }, HttpMethod.Put);
                    if (!p.ContainsKey("conflict")) break;
                    // Ein anderes Geraet war schneller: dessen Stand einarbeiten, dann erneut senden
                    rev = Num(p, "rev");
                    res = MergeSync(p["data"] as Dict);
                    changed |= res[0];
                }
                if (changed) { SaveLib(); SendLibrary(); }
                Send(launcher, "net", new Dict { { "t", "synced" }, { "d", NowMs() } });
            }
            catch (Exception) { }
            finally { syncBusy = false; }
        }

        // ---- Spiele, die dir gehoeren, aber nicht installiert sind ----

        static string NamesFile { get { return Path.Combine(Paths.Data, "steam-names.json"); } }

        async void LoadOwned(int run)
        {
            var set = ReadSettings() as Dict;
            if (opt.OnlyManual || !Flag(set, "ownedOn", true)) { owned = new List<Game>(); Send(launcher, "owned", owned); if (Flag(set, "autoCovers", true)) { var quiet = FetchCovers(true); } return; }
            try
            {
                if (steamNames == null)
                {
                    try { steamNames = File.Exists(NamesFile) ? json.DeserializeObject(File.ReadAllText(NamesFile, Encoding.UTF8)) as Dict : null; } catch (Exception) { }
                    if (steamNames == null) steamNames = new Dict();
                }
                var installed = new HashSet<string>(games.Select(g => g.id));
                var play = await Task.Run(() => Owned.SteamPlaytime());
                // Steam zaehlt die Spielzeit selbst: auch fuer installierte Spiele uebernehmen
                bool touched = false;
                foreach (var g in games)
                {
                    long[] p;
                    if (g.id.StartsWith("steam-") && play.TryGetValue(g.id.Substring(6), out p) && (g.play != p[0] || g.last != p[1])) { g.play = p[0]; g.last = p[1]; touched = true; }
                }
                if (run != scanRun) return;
                if (touched) { SendGames(); BuildTrayMenu(); }
                var snapshot = games.ToList();
                Func<List<Game>> local = () =>
                {
                    var l = Owned.Steam(installed, steamNames, play);
                    l.AddRange(Owned.Epic(installed, Path.Combine(Paths.Data, "epic-owned.json")));
                    l.AddRange(Owned.Ubisoft(installed, Path.Combine(Paths.Web, "shared", "ubisoft-ids.txt")));
                    l.AddRange(Owned.BattleNet(snapshot));
                    return l;
                };
                var list = await Task.Run(local);
                if (Owned.LastError != null) { Log("Besitzliste: " + Owned.LastError); Owned.LastError = null; }
                if (run != scanRun) return;
                List<Game> pass = new List<Game>();
                owned = list; Send(launcher, "owned", owned);
                using (var http = new HttpClient { Timeout = TimeSpan.FromSeconds(15) })
                {
                    ServicePointManager.SecurityProtocol |= SecurityProtocolType.Tls12;
                    var ids = Owned.SteamLibraryIds();
                    int before = steamNames.Count;
                    if (ids.Any(i => !steamNames.ContainsKey(i)))
                    {
                        await Owned.FetchSteamNames(ids, steamNames, http, null);
                        if (run != scanRun) return;
                        list = await Task.Run(local);
                    }
                    if (Flag(set, "gamePass", false)) pass = await Owned.GamePass(http, Path.Combine(Paths.Data, "gamepass.json"), games);
                    if (run != scanRun) return;
                    list.AddRange(pass);
                    owned = list; Send(launcher, "owned", owned);
                    WriteJson(NamesFile, steamNames);   // samt der gefundenen Bildzuordnung
                    if (Flag(set, "autoCovers", true)) { var quiet = FetchCovers(true); }
                }
            }
            catch (Exception ex) { Log("Besitzliste: " + ex.Message); }
        }

        void Install(string id)
        {
            var g = owned.Find(x => x.id == id);
            if (g == null) return;
            // nur die Installationsadressen der drei Launcher
            if (!g.target.StartsWith("steam://install/") && !g.target.StartsWith("com.epicgames.launcher://apps/") && !g.target.StartsWith("msxbox://game/") && !g.target.StartsWith("uplay://launch/") && !g.target.StartsWith("battlenet://")) return;
            try { Process.Start(new ProcessStartInfo(g.target) { UseShellExecute = true }); }
            catch (Exception ex) { Send(launcher, "error", g.name + " ließ sich nicht zur Installation öffnen: " + ex.Message); }
        }

        async void DownloadTick()
        {
            if (dlBusy || launcher == null) return;
            dlBusy = true;
            try
            {
                var list = await Task.Run(() => Owned.Downloads());
                var now = new HashSet<string>(list.Select(d => d.id));
                if (list.Count > 0 || dlActive.Count > 0) Send(launcher, "downloads", list);
                // Ein Download ist fertig oder neu: Bibliothek auffrischen
                bool finished = dlActive.Any(i => !now.Contains(i)), started = now.Any(i => !dlActive.Contains(i) && !games.Any(g => g.id == i));
                dlActive = now;
                if ((finished || started) && !scanning) Scan(false);
            }
            catch (Exception) { }
            finally { dlBusy = false; }
        }

        void SendGames()
        {
            var idx = new List<KeyValuePair<string, string>>();
            foreach (var g in games)
            {
                // Selbst hinzugefuegte Programme zaehlen nur ueber ihre eigene Datei: Ihr Ordner kann vieles andere enthalten
                if (g.source == "Manuell") { if (File.Exists(g.target)) idx.Add(new KeyValuePair<string, string>(Path.GetFullPath(g.target).ToLowerInvariant(), g.id)); continue; }
                foreach (var dir in new[] { g.dir, g.alt }) { var d = Scanner.Norm(dir); if (d != null) idx.Add(new KeyValuePair<string, string>(d + "\\", g.id)); }
            }
            dirIndex = idx.OrderByDescending(k => k.Key.Length).ToList();
            var drives = new List<Dict>();
            foreach (var d in DriveInfo.GetDrives())
                try { if (d.DriveType == DriveType.Fixed && d.IsReady) drives.Add(new Dict { { "name", d.Name.TrimEnd('\\') }, { "label", d.VolumeLabel }, { "total", d.TotalSize }, { "free", d.AvailableFreeSpace } }); } catch (Exception) { }
            Send(launcher, "games", new Dict { { "list", games }, { "drives", drives }, { "scanning", scanning } });
        }

        // Ordnergroessen: was die Launcher nicht melden, wird im Hintergrund gezaehlt und gemerkt.
        void ApplySizes()
        {
            var sizes = Sub(lib, "sizes");
            foreach (var g in games) if (g.size == 0) g.size = Num(Sub(sizes, g.id), "b");
        }

        async void ComputeSizes(int run)
        {
            var sizes = Sub(lib, "sizes");
            bool changed = false;
            foreach (var g in games.ToList())
            {
                if (run != scanRun || quitting) return;
                if (g.dir == null || !Directory.Exists(g.dir) || (g.size > 0 && !sizes.ContainsKey(g.id))) continue;
                long stamp = Directory.GetLastWriteTimeUtc(g.dir).Ticks;
                var s = Sub(sizes, g.id);
                if (Num(s, "t") == stamp && Num(s, "b") > 0) continue;
                var dir = g.dir;
                long b = await Task.Run(() => Shell.DirSize(dir, () => run != scanRun || quitting));
                if (b < 0) return;
                s["b"] = b; s["t"] = stamp; g.size = b; changed = true;
                Send(launcher, "size", new Dict { { "id", g.id }, { "size", b } });
            }
            if (changed) { SaveLib(); WriteJson(Paths.Cache, games); }
        }

        // ---- Starten und Spielzeit ----------------------------------------

        void Launch(string id)
        {
            var g = games.Find(x => x.id == id);   // nur selbst gefundene Spiele
            if (g == null) return;
            var meta = Meta(id, false);
            try
            {
                if (g.source == "Xbox") Process.Start("explorer.exe", "shell:AppsFolder\\" + g.target);
                else
                {
                    var psi = new ProcessStartInfo(g.target) { UseShellExecute = true };
                    if (File.Exists(g.target))
                    {
                        psi.WorkingDirectory = Path.GetDirectoryName(g.target);
                        psi.Arguments = Str(meta, "args") ?? g.args ?? "";
                        if (Flag(meta, "admin", false)) psi.Verb = "runas";
                    }
                    Process.Start(psi);
                }
                launchedId = id;
                Meta(id, true)["last"] = NowMs();
                SaveLib();
                SendLibrary();
                var mode = Str(ReadSettings() as Dict, "onLaunch") ?? "minimize";
                if (Visible && mode == "tray") HideToTray();
                else if (Visible && mode != "stay") WindowState = FormWindowState.Minimized;
            }
            catch (Exception ex) { Send(launcher, "error", g.name + " ließ sich nicht starten: " + ex.Message); }
        }

        static readonly Regex Helper = new Regex(@"crash|report|unins|setup|install|redist|launcher\.exe$|helper|updater", RegexOptions.IgnoreCase);

        // Laeuft ein Programm aus dem Ordner eines Spiels, zaehlt das als Spielzeit, egal von wo es gestartet wurde.
        async void TrackTick()
        {
            if (tracking || dirIndex.Count == 0) return;
            tracking = true;
            try
            {
                var index = dirIndex;
                var live = await Task.Run(() =>
                {
                    var set = new HashSet<string>();
                    foreach (var p in Shell.RunningPaths())
                    {
                        var lp = p.ToLowerInvariant();
                        if (Helper.IsMatch(Path.GetFileName(lp))) continue;
                        foreach (var kv in index) if (lp.StartsWith(kv.Key)) { set.Add(kv.Value); break; }
                    }
                    return set;
                });
                var now = DateTime.UtcNow;
                bool changed = false;
                foreach (var id in live)
                {
                    DateTime[] s;
                    if (!sessions.TryGetValue(id, out s)) { sessions[id] = s = new[] { now, now }; Meta(id, true)["last"] = NowMs(); changed = true; }
                    s[1] = now;
                }
                if (EndSessions(false) || changed) { SaveLib(); SendLibrary(); PushPresence(); syncTimer.Stop(); syncTimer.Start(); }
            }
            catch (Exception) { }
            finally { tracking = false; }
        }

        bool EndSessions(bool all)
        {
            bool changed = false;
            foreach (var id in sessions.Keys.ToList())
            {
                var s = sessions[id];
                if (!all && (DateTime.UtcNow - s[1]).TotalSeconds < 11) continue;
                sessions.Remove(id);
                var secs = (long)(s[1] - s[0]).TotalSeconds + 4;
                var m = Meta(id, true);
                if (secs >= 30) { m["play"] = Num(m, "play") + secs; m["count"] = Num(m, "count") + 1; }
                m["last"] = NowMs();
                changed = true;
                if (!all && id == launchedId)
                {
                    launchedId = null;
                    if (Flag(ReadSettings() as Dict, "restoreAfter", true)) ShowMain();
                }
            }
            if (all && changed) SaveLib();
            return changed;
        }

        // ---- Dialoge: Programm, Ordner oder Bild waehlen --------------------

        void Pick(string what, string id)
        {
            if (what == "game" || what == "app")
            {
                using (var d = new OpenFileDialog { Title = what == "game" ? "Spiel hinzufügen" : "Programm oder Datei wählen", Filter = what == "game" ? "Programme und Verknüpfungen|*.exe;*.lnk;*.bat;*.url" : "Alle Dateien|*.*", DereferenceLinks = false })
                {
                    if (d.ShowDialog(this) != DialogResult.OK) return;
                    string path = d.FileName, args = "", name = Path.GetFileNameWithoutExtension(path), iconFrom = path, dir = null;
                    if (path.EndsWith(".lnk", StringComparison.OrdinalIgnoreCase))
                    {
                        var l = Shell.ReadShortcut(path);
                        if (l != null && !string.IsNullOrEmpty(l[0]) && File.Exists(l[0])) { path = l[0]; args = l[1] ?? ""; }
                    }
                    if (what == "app") { Send(launcher, "picked", new Dict { { "what", "app" }, { "path", path }, { "args", args }, { "name", name }, { "icon", IconUrl(iconFrom) } }); return; }
                    if (path.EndsWith(".exe", StringComparison.OrdinalIgnoreCase)) dir = Path.GetDirectoryName(path);
                    var gid = "manual-" + Scanner.Hash(path.ToLowerInvariant() + "|" + args);
                    var list = Items(lib, "manual").Where(o => !(o is Dict) || Str((Dict)o, "id") != gid).ToList();
                    list.Add(new Dict { { "id", gid }, { "name", name }, { "exe", path }, { "args", args }, { "icon", iconFrom }, { "dir", null } });
                    lib["manual"] = list;
                    SaveLib();
                    Scan(false);
                    Send(launcher, "picked", new Dict { { "what", "game" }, { "id", gid }, { "name", name } });
                }
            }
            else if (what == "folder" || what == "scanFolder")
            {
                using (var d = new FolderBrowserDialog { Description = what == "folder" ? "Ordner für die Hotbar wählen" : "Ordner wählen, in dem Spiele liegen", ShowNewFolderButton = false })
                {
                    if (d.ShowDialog(this) != DialogResult.OK) return;
                    if (what == "folder") { Send(launcher, "picked", new Dict { { "what", "folder" }, { "path", d.SelectedPath }, { "name", new DirectoryInfo(d.SelectedPath).Name }, { "icon", IconUrl(d.SelectedPath) } }); return; }
                    var list = Items(lib, "folders");
                    if (!list.Any(x => string.Equals(x as string, d.SelectedPath, StringComparison.OrdinalIgnoreCase))) list.Add(d.SelectedPath);
                    lib["folders"] = list;
                    SaveLib(); SendLibrary(); Scan(false);
                }
            }
            else if (what == "art" || what == "hero")
            {
                using (var d = new OpenFileDialog { Title = what == "art" ? "Titelbild wählen" : "Hintergrundbild wählen", Filter = "Bilder|*.jpg;*.jpeg;*.png;*.webp;*.bmp" })
                {
                    if (id == null || d.ShowDialog(this) != DialogResult.OK) return;
                    var url = Scanner.CopyArt(d.FileName, Paths.Art, "own-" + Scanner.Hash(id) + "-" + what + "-" + (NowMs() % 100000));
                    if (url != null) SetMeta(id, new Dict { { what, url } });
                }
            }
        }

        string IconUrl(string path)
        {
            var file = "ico-" + Scanner.Hash(path.ToLowerInvariant()) + ".png";
            return Shell.SaveIconPng(path, Path.Combine(Paths.Art, file), 256) ? "https://art.example/" + file : null;
        }

        void DesktopShortcut(string id)
        {
            var g = games.Find(x => x.id == id);
            if (g == null) return;
            var name = Regex.Replace(Str(Meta(id, false), "name") ?? g.name, "[\\\\/:*?\"<>|]", " ").Trim();
            var desk = Environment.GetFolderPath(Environment.SpecialFolder.DesktopDirectory);
            if (g.source == "Xbox") Shell.CreateShortcut(Path.Combine(desk, name + ".lnk"), "explorer.exe", "shell:AppsFolder\\" + g.target, null, g.exe, g.name);
            else if (File.Exists(g.target)) Shell.CreateShortcut(Path.Combine(desk, name + ".lnk"), g.target, Str(Meta(id, false), "args") ?? g.args, Path.GetDirectoryName(g.target), g.exe ?? g.target, g.name);
            else File.WriteAllText(Path.Combine(desk, name + ".url"), "[InternetShortcut]\r\nURL=" + g.target + "\r\n" + (g.exe != null ? "IconFile=" + g.exe + "\r\nIconIndex=0\r\n" : ""), Encoding.Default);
            Send(launcher, "toast", "Verknüpfung für " + g.name + " liegt auf dem Desktop.");
        }

        // ---- Titelbilder aus dem Netz ------
        // Fuer Spiele ohne Hochkant-Bild: zuerst der Steam-Shop, sonst das Bild aus dem Wikipedia-Artikel.
        // Dabei gehen nur die Namen dieser Spiele hinaus. Von selbst laeuft die Suche nur, wenn sie eingeschaltet ist;
        // was nicht zu finden war, wird zwei Wochen lang nicht erneut gefragt.

        bool coversBusy;
        string MissFile { get { return Path.Combine(Paths.Data, "cover-miss.json"); } }

        // Namen angleichen: Markenzeichen, Regions- und Ausgabenzusaetze weg
        static string CoverName(string name)
        {
            var s = Regex.Replace(name ?? "", @"[™®©]", "").Replace('\u2019', '\'');
            s = Regex.Replace(s, @"\s+\(.*?\)|\s+-\s+PC Edition", "");
            s = Regex.Replace(s, @"\s+(Asia|RU|JPN|CZ|PL|ROW|EMEA|ANZ|Uplay|PC)$", "", RegexOptions.IgnoreCase);
            s = Regex.Replace(s, @"\s+by Ubisoft$", "", RegexOptions.IgnoreCase);
            return s.Trim();
        }
        // Vergleichsschluessel: klein, ohne Sonderzeichen, roemische Zahlen wie Ziffern ("II" gleich "2")
        static string CoverKey(string s)
        {
            s = Regex.Replace((s ?? "").ToLowerInvariant(), @"\b(viii|vii|vi|iv|ix|iii|ii)\b", m =>
            {
                switch (m.Value) { case "ii": return "2"; case "iii": return "3"; case "iv": return "4"; case "vi": return "6"; case "vii": return "7"; case "viii": return "8"; default: return "9"; }
            });
            return Regex.Replace(s, "[^a-z0-9]", "");
        }
        static readonly Regex NotAGame = new Regex(@"\b(paket|pack|dlc|soundtrack|season pass|bundle|skin|credits|punkte|points|demo|playtest|upgrade|artbook)\b", RegexOptions.IgnoreCase);
        static readonly string[] CoverSuffixes = { "remastered", "definitiveedition", "enhancededition", "completeedition", "gameoftheyearedition", "goty", "standardedition", "deluxeedition", "goldedition", "ultimateedition", "hd", "directorscut", "anniversaryedition", "legendaryedition", "specialedition", "royaledition", "pc" };
        // Artikel bei Wikipedia, wo der Name im Katalog anders lautet oder die Suche danebengreift
        static readonly Dictionary<string, string> WikiHints = new Dictionary<string, string>(StringComparer.OrdinalIgnoreCase) {
            { "StarCraft II", "StarCraft II: Wings of Liberty" }, { "Call of Duty: Modern Warfare 2 Campaign Remastered", "Call of Duty: Modern Warfare 2" },
            { "Call of Duty: Modern Warfare", "Call of Duty: Modern Warfare (2019 video game)" }, { "Call of Duty", "Call of Duty: Warzone" } };

        // Passendes Spiel im Steam-Shop: gleicher Name, oder gleicher Name mit einem Ausgabenzusatz
        async Task<Dict> SteamMatch(HttpClient http, string clean)
        {
            var want = CoverKey(clean);
            if (want.Length < 2) return null;
            foreach (var term in new[] { clean, Regex.Replace(clean, @"\s*[-\u2013:]\s*", " ") }.Distinct())
            {
                Dict res;
                using (var r = await Polite(http, "https://store.steampowered.com/api/storesearch/?l=german&cc=DE&term=" + Uri.EscapeDataString(term), false))
                {
                    if (!r.IsSuccessStatusCode) throw new HttpRequestException("Steam-Shop antwortet mit " + (int)r.StatusCode);
                    res = json.DeserializeObject(await r.Content.ReadAsStringAsync()) as Dict;
                }
                var items = Items(res, "items").OfType<Dict>().Where(i => !NotAGame.IsMatch(Str(i, "name") ?? "")).ToList();
                var hit = items.FirstOrDefault(i => CoverKey(Str(i, "name")) == want)
                    ?? items.FirstOrDefault(i => { var k = CoverKey(Str(i, "name")); return k.StartsWith(want) && CoverSuffixes.Contains(k.Substring(want.Length)); })
                    ?? items.FirstOrDefault(i => { var k = CoverKey(Str(i, "name")); return k.Length > 3 && want.StartsWith(k) && CoverSuffixes.Contains(want.Substring(k.Length)); });
                if (hit != null) return hit;
            }
            return null;
        }

        const string CoverAgent = "GameHub/1.0 (Windows-Programm; sucht Titelbilder)";
        // Holt eine Adresse; bremst der Dienst (429 oder 503), wird nach kurzer Pause noch zweimal versucht
        static async Task<HttpResponseMessage> Polite(HttpClient http, string url, bool plain)
        {
            for (int attempt = 0; ; attempt++)
            {
                var req = new HttpRequestMessage(HttpMethod.Get, url);
                if (plain) { req.Headers.UserAgent.Clear(); req.Headers.TryAddWithoutValidation("User-Agent", CoverAgent); }
                var r = await http.SendAsync(req);
                if (((int)r.StatusCode != 429 && (int)r.StatusCode != 503) || attempt >= 2) return r;
                r.Dispose();
                await Task.Delay(2500 * (attempt + 1));
            }
        }
        async Task<Dict> WikiPages(HttpClient http, string query)
        {
            using (var r = await Polite(http, "https://en.wikipedia.org/w/api.php?action=query&format=json&redirects=1&prop=pageimages&piprop=thumbnail&pithumbsize=600&pilicense=any&pilimit=10&" + query, true))
            {
                if (!r.IsSuccessStatusCode) throw new HttpRequestException("Wikipedia antwortet mit " + (int)r.StatusCode);
                var res = json.DeserializeObject(await r.Content.ReadAsStringAsync()) as Dict;
                object q, pg;
                return res != null && res.TryGetValue("query", out q) && q is Dict && ((Dict)q).TryGetValue("pages", out pg) ? pg as Dict : null;
            }
        }
        static string WikiThumb(Dict page)
        {
            object th;
            var src = page != null && page.TryGetValue("thumbnail", out th) && th is Dict ? Str((Dict)th, "source") : null;
            return src != null && src.StartsWith("https://upload.wikimedia.org/") ? src : null;
        }
        async Task<bool> WikiCover(HttpClient http, string clean, string file)
        {
            var want = CoverKey(clean);
            if (want.Length < 3) return false;
            // 1. Artikel mit genau diesem Titel (oder dem hinterlegten)
            string hint;
            var titles = new List<string> { WikiHints.TryGetValue(clean, out hint) ? hint : clean, clean + " (video game)" };
            var exact = await WikiPages(http, "titles=" + Uri.EscapeDataString(string.Join("|", titles.Distinct())));
            if (exact != null) foreach (var p in exact.Values.OfType<Dict>()) { var src = WikiThumb(p); if (src != null && !p.ContainsKey("missing")) return await Download(http, src, file); }
            // 2. Suche; nur Artikel, deren Titel zum Namen des Spiels passt (Zusaetze wie "(video game)" zaehlen nicht)
            var found = await WikiPages(http, "generator=search&gsrlimit=5&gsrsearch=" + Uri.EscapeDataString(clean + " video game"));
            if (found == null) return false;
            foreach (var p in found.Values.OfType<Dict>().OrderBy(x => Num(x, "index")))
            {
                var title = CoverKey(Regex.Replace(Str(p, "title") ?? "", @"\s*\(.*?\)", ""));
                var src = WikiThumb(p);
                bool fits = title == want || title.StartsWith(want) || (want.StartsWith(title) && title.Length >= want.Length * 0.6);
                if (src != null && fits) return await Download(http, src, file);
            }
            return false;
        }

        async Task FetchCovers(bool auto)
        {
            if (coversBusy) return;
            coversBusy = true;
            try { await FetchCoversNow(auto); } finally { coversBusy = false; }
        }

        async Task FetchCoversNow(bool auto)
        {
            ServicePointManager.SecurityProtocol |= SecurityProtocolType.Tls12;
            int done = 0, hit = 0;
            Dict missed = null;
            try { if (File.Exists(MissFile)) missed = json.DeserializeObject(File.ReadAllText(MissFile, Encoding.UTF8)) as Dict; } catch (Exception) { }
            missed = missed ?? new Dict();
            long fresh = NowMs() - 14L * 24 * 3600 * 1000;
            var seen = new Dictionary<string, Dict>();
            var todo = games.Concat(owned.Where(g => g.source == "Ubisoft" || g.source == "Battle.net")).Where(g => (g.art == null || g.wide) && Str(Meta(g.id, false), "art") == null)
                .Where(g => !auto || Num(missed, g.id) < fresh).GroupBy(g => g.id).Select(x => x.First()).Take(auto ? 60 : 500).ToList();
            if (todo.Count == 0) { if (!auto) Send(launcher, "covers", new Dict { { "done", 0 }, { "total", 0 }, { "hit", 0 }, { "end", true } }); return; }
            using (var http = new HttpClient { Timeout = TimeSpan.FromSeconds(12) })
            {
                http.DefaultRequestHeaders.UserAgent.ParseAdd("Mozilla/5.0 (Windows NT 10.0; Win64; x64)");
                foreach (var g in todo)
                {
                    if (quitting) return;
                    if (!auto) Send(launcher, "covers", new Dict { { "done", done }, { "total", todo.Count }, { "hit", hit }, { "name", g.name } });
                    done++;
                    bool found = false;
                    try
                    {
                        var clean = CoverName(g.name);
                        Dict known;
                        if (seen.TryGetValue(CoverKey(clean), out known))
                        {
                            if (known.Count > 0) { var mk = Meta(g.id, true); foreach (var kv in known) mk[kv.Key] = kv.Value; hit++; missed.Remove(g.id); } else missed[g.id] = NowMs();
                            continue;
                        }
                        var match = await SteamMatch(http, clean);
                        var stem = "net-" + Scanner.Hash(g.id);
                        var patch = new Dict();
                        if (match != null)
                        {
                            var app = Num(match, "id").ToString();
                            var baseUrl = "https://shared.cloudflare.steamstatic.com/store_item_assets/steam/apps/" + app + "/";
                            if (await Download(http, baseUrl + "library_600x900.jpg", stem + "-art.jpg")) patch["art"] = "https://art.example/" + stem + "-art.jpg";
                            if (await Download(http, baseUrl + "library_hero.jpg", stem + "-hero.jpg") || await Download(http, baseUrl + "header.jpg", stem + "-hero.jpg")) patch["hero"] = "https://art.example/" + stem + "-hero.jpg";
                        }
                        // Nicht im Steam-Shop (viele Spiele von Battle.net): das Bild aus dem Wikipedia-Artikel nehmen
                        if (!patch.ContainsKey("art")) { if (await WikiCover(http, clean, stem + "-art.jpg")) patch["art"] = "https://art.example/" + stem + "-art.jpg"; await Task.Delay(450); }
                        seen[CoverKey(clean)] = patch;
                        if (patch.Count > 0)
                        {
                            var m = Meta(g.id, true);
                            foreach (var kv in patch) m[kv.Key] = kv.Value;
                            hit++; found = patch.ContainsKey("art");
                        }
                    }
                    catch (Exception ex) { Log("Titelbild " + g.name + ": " + ex.GetBaseException().Message); continue; }   // Netzfehler: beim naechsten Mal wieder versuchen
                    if (found) missed.Remove(g.id); else missed[g.id] = NowMs();
                    await Task.Delay(auto ? 350 : 180);   // gemaechlich: Die Dienste bremsen sonst
                }
            }
            try { WriteJson(MissFile, missed); } catch (Exception) { }
            if (hit > 0 || !auto) { SaveLib(); SendLibrary(); }
            if (!auto) Send(launcher, "covers", new Dict { { "done", todo.Count }, { "total", todo.Count }, { "hit", hit }, { "end", true } });
        }

        static async Task<bool> Download(HttpClient http, string url, string file)
        {
            try
            {
                using (var r = await Polite(http, url, url.Contains("wikimedia.org")))
                {
                    if ((int)r.StatusCode == 429 || (int)r.StatusCode == 503) throw new HttpRequestException("gebremst");
                    if (!r.IsSuccessStatusCode) return false;
                    var b = await r.Content.ReadAsByteArrayAsync();
                    if (b.Length < 2000 || b.Length > 8000000) return false;
                    File.WriteAllBytes(Path.Combine(Paths.Art, file), b);
                    return true;
                }
            }
            catch (HttpRequestException) { throw; }
            catch (Exception) { return false; }
        }

        // ---- Windows: Autostart, Tastenkuerzel, Energie ---------------------

        static string AutostartLink { get { return Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.Startup), "Game Hub.lnk"); } }

        void SetAutostart(bool on)
        {
            if (on) Shell.CreateShortcut(AutostartLink, Application.ExecutablePath, "--tray", Paths.App, Application.ExecutablePath, "Game Hub im Infobereich starten");
            else if (File.Exists(AutostartLink)) File.Delete(AutostartLink);
        }

        void RegisterHotkeys()
        {
            var set = ReadSettings() as Dict;
            var hub = Str(set, "hotkeyHub") ?? "Ctrl+Alt+G";
            var bar = Str(set, "hotkeyBar") ?? "Ctrl+Alt+H";
            hotkeyState["hub"] = msg.Register(1, hub);
            hotkeyState["bar"] = msg.Register(2, hotbar != null ? bar : "");
            // Eigenes Kuerzel je Hotbar-Eintrag
            for (int i = 0; i < itemKeys; i++) msg.Unregister(100 + i);
            var items = Items(Sub(set, "hotbar"), "items").OfType<Dict>().ToList();
            var bad = new List<object>();
            itemKeys = hotbar != null ? items.Count : 0;
            for (int i = 0; i < itemKeys; i++) { var k = Str(items[i], "key"); if (!string.IsNullOrEmpty(k) && !msg.Register(100 + i, k)) bad.Add(i); }
            hotkeyState["items"] = bad;
        }

        void SendSystem()
        {
            Send(launcher, "system", new Dict {
                { "autostart", File.Exists(AutostartLink) }, { "hotkeys", hotkeyState }, { "fullscreen", fullscreen }, { "data", Paths.Data },
                { "version", File.GetLastWriteTime(Application.ExecutablePath).ToString("dd.MM.yyyy HH:mm") }, { "ver", Updater.Current } });
        }

        void Power(string what)
        {
            if (what == "sleep") Application.SetSuspendState(PowerState.Suspend, false, false);
            else if (what == "shutdown") Process.Start(new ProcessStartInfo("shutdown.exe", "/s /t 0") { CreateNoWindow = true, UseShellExecute = false });
            else if (what == "restart") Process.Start(new ProcessStartInfo("shutdown.exe", "/r /t 0") { CreateNoWindow = true, UseShellExecute = false });
        }

        // ---- Hotbar -------------------------------------------------------

        async Task ApplyHotbar()
        {
            if (env == null || launcher == null || hotbarBusy) return;
            hotbarBusy = true;
            try
            {
                var cfg = Sub(ReadSettings() as Dict, "hotbar");
                if (!Flag(cfg, "on", false))
                {
                    if (hotbar != null) { hotbar.Close(); hotbar.Dispose(); hotbar = null; }
                }
                else
                {
                    if (hotbar == null) { var h = new HotbarWindow(this); await h.InitAsync(env, steamArt); hotbar = h; }
                    hotbar.Apply(Str(cfg, "edge") ?? "top", Str(cfg, "mode") ?? "auto", Flag(cfg, "inGames", false));
                    SendHotbar();
                }
                RegisterHotkeys();
                BuildTrayMenu();
                if (launcher != null) SendSystem();
            }
            finally { hotbarBusy = false; }
        }

        static readonly Dictionary<string, string[]> Actions = new Dictionary<string, string[]> {
            { "screenshot", new[] { "ms-screenclip:", "" } }, { "explorer", new[] { "explorer.exe", "" } }, { "taskmgr", new[] { "taskmgr.exe", "" } },
            { "settings", new[] { "ms-settings:", "" } }, { "sound", new[] { "ms-settings:sound", "" } }, { "gamebar", new[] { "ms-gamebar:", "" } } };

        void SendHotbar()
        {
            if (hotbar == null) return;
            var cfg = Sub(ReadSettings() as Dict, "hotbar");
            var list = new List<Dict>();
            foreach (var it in Items(cfg, "items").OfType<Dict>())
            {
                var t = Str(it, "t");
                var d = new Dict { { "t", t }, { "name", Str(it, "name") }, { "img", Str(it, "icon") }, { "a", Str(it, "a") }, { "combo", Str(it, "combo") } };
                if (t == "game")
                {
                    var g = games.Find(x => x.id == Str(it, "id"));
                    var meta = g == null ? null : Meta(g.id, false);
                    if (g == null) { d["missing"] = true; d["name"] = Str(it, "name") ?? "Nicht gefunden"; }
                    else { d["name"] = Str(meta, "name") ?? g.name; d["img"] = Str(meta, "art") ?? g.art ?? g.icon; d["wide"] = g.wide && Str(meta, "art") == null; d["run"] = sessions.ContainsKey(g.id); }
                }
                list.Add(d);
            }
            hotbar.Post(json.Serialize(new Dict { { "type", "hotbar" }, { "data", new Dict { { "items", list }, { "edge", Str(cfg, "edge") ?? "top" }, { "size", Num(cfg, "size") == 0 ? 48 : Num(cfg, "size") }, { "labels", Flag(cfg, "labels", false) }, { "clock", Flag(cfg, "clock", true) } } } }));
        }

        public void OnHotbarMessage(string text)
        {
            Dict m;
            try { m = json.DeserializeObject(text) as Dict; } catch (Exception) { return; }
            if (hotbar == null || m == null) return;
            switch (Str(m, "type"))
            {
                case "ready": SendHotbar(); break;
                case "size": hotbar.SetContent((int)Num(m, "w"), (int)Num(m, "h")); break;
                case "edit": ShowMain(); Send(launcher, "goto", "hotbar"); break;
                case "hide": hotbar.Pinned = false; hotbar.Conceal(); break;
                case "run": RunHotbarItem((int)Num(m, "i")); break;
            }
        }

        // Gestartet wird nur, was in den eigenen Einstellungen steht; die Leiste nennt nur die Stelle.
        void RunHotbarItem(int i)
        {
            var items = Items(Sub(ReadSettings() as Dict, "hotbar"), "items").OfType<Dict>().ToList();
            if (i < 0 || i >= items.Count) return;
            var it = items[i];
            try
            {
                switch (Str(it, "t"))
                {
                    case "game": Launch(Str(it, "id")); break;
                    case "app":
                        var path = Str(it, "path");
                        if (path != null && File.Exists(path)) Process.Start(new ProcessStartInfo(path) { UseShellExecute = true, Arguments = Str(it, "args") ?? "", WorkingDirectory = Path.GetDirectoryName(path) });
                        break;
                    case "folder": if (Directory.Exists(Str(it, "path") ?? "")) Process.Start("explorer.exe", "\"" + Str(it, "path") + "\""); break;
                    case "key": MsgWindow.SendCombo(Str(it, "combo")); break;
                    case "url":
                        Uri u;
                        if (Uri.TryCreate(Str(it, "url"), UriKind.Absolute, out u) && (u.Scheme == "https" || u.Scheme == "http")) Process.Start(new ProcessStartInfo(u.AbsoluteUri) { UseShellExecute = true });
                        break;
                    case "act":
                        var a = Str(it, "a");
                        if (a == "hub") ShowMain();
                        else if (a == "remoteplay") { ShowMain(); var _ = ShowStreamAsync(RemotePlayUrl); }
                        else if (a != null && Actions.ContainsKey(a)) Process.Start(new ProcessStartInfo(Actions[a][0]) { UseShellExecute = true, Arguments = Actions[a][1] });
                        break;
                }
            }
            catch (Exception ex) { Send(launcher, "error", "Das ließ sich nicht öffnen: " + ex.Message); }
            if (hotbar.Pinned) { hotbar.Pinned = false; hotbar.Conceal(); }
        }

        // ---- Einstellungen ------------------------------------------------

        object ReadSettings()
        {
            try { if (File.Exists(Paths.Settings)) return json.DeserializeObject(File.ReadAllText(Paths.Settings, Encoding.UTF8)); }
            catch (Exception) { }
            return new Dict();
        }

        void SaveSettings(Dict patch)
        {
            WriteSettings(new Dict { { "data", patch } });
            Send(launcher, "settings", ReadSettings());
        }

        async void WriteSettings(Dict m)
        {
            object d;
            if (m == null || !m.TryGetValue("data", out d) || !(d is Dict)) return;
            // Teilweise Aenderungen in den vorhandenen Stand einfuegen.
            var merged = ReadSettings() as Dict ?? new Dict();
            foreach (var kv in (Dict)d) merged[kv.Key] = kv.Value;
            var text = json.Serialize(merged);
            if (text.Length > 4000000) return; // gelernte Tastensymbole brauchen Platz
            var tmp = Paths.Settings + ".tmp";
            File.WriteAllText(tmp, text, new UTF8Encoding(false));
            if (File.Exists(Paths.Settings)) File.Replace(tmp, Paths.Settings, null);
            else File.Move(tmp, Paths.Settings);
            var keys = (Dict)d;
            if (keys.ContainsKey("hotbar")) await ApplyHotbar();
            else if (keys.ContainsKey("hotkeyHub") || keys.ContainsKey("hotkeyBar")) { RegisterHotkeys(); SendSystem(); }
        }
    }
}
