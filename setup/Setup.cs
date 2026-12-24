using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.Drawing;
using System.Drawing.Drawing2D;
using System.IO;
using System.IO.Compression;
using System.Linq;
using System.Reflection;
using System.Runtime.InteropServices;
using System.Security.Cryptography;
using System.Text;
using System.Text.RegularExpressions;
using System.Threading;
using System.Threading.Tasks;
using System.Windows.Forms;
using Microsoft.Win32;

// Installationsprogramm fuer Game Hub: eine einzelne Datei zum Weitergeben.
// Installiert nur fuer den angemeldeten Benutzer (kein Administrator noetig), legt Verknuepfungen und den Eintrag
// unter "Installierte Apps" an und kann alles wieder entfernen. Das Programmpaket steckt in dieser Datei; es ist
// dasselbe unterschriebene Paket, das auch die Updates bringen, und wird vor dem Auspacken geprueft.
//
//   GameHub-Setup.exe                    Fenster zum Installieren
//   GameHub-Setup.exe /S [/D=Ordner]     ohne Fenster installieren (--desktop, --autostart fuer die Verknuepfungen)
//   Uninstall.exe --uninstall [/S]       entfernen (--purge loescht auch die Daten)
namespace GameHubSetup
{
    class Options
    {
        public bool Silent, Uninstall, Purge, Desktop, Autostart;
        public string Dir, TestRoot, Log, From, Shot;
        public int WaitPid;

        public static Options Parse(string[] args)
        {
            var o = new Options();
            foreach (var a in args)
            {
                if (a.Equals("/S", StringComparison.OrdinalIgnoreCase)) o.Silent = true;
                else if (a.StartsWith("/D=", StringComparison.OrdinalIgnoreCase)) o.Dir = a.Substring(3);
                else if (a == "--uninstall") o.Uninstall = true;
                else if (a == "--purge") o.Purge = true;
                else if (a == "--desktop") o.Desktop = true;
                else if (a == "--autostart") o.Autostart = true;
                else if (a.StartsWith("--from=")) o.From = a.Substring(7);
                else if (a.StartsWith("--log=")) o.Log = a.Substring(6);
                else if (a.StartsWith("--wait-pid=")) int.TryParse(a.Substring(11), out o.WaitPid);
                else if (a.StartsWith("--test-root=")) o.TestRoot = a.Substring(12);   // fuer Tests: Verknuepfungen und Windows-Eintrag in einen Probeordner umleiten
                else if (a.StartsWith("--shot=")) o.Shot = a.Substring(7);
            }
            return o;
        }
    }

    class RunningException : Exception
    {
        public RunningException() : base("Game Hub läuft noch. Beende es zuerst, auch das Symbol unten rechts neben der Uhr, und versuch es dann noch einmal.") { }
    }

    static class Core
    {
        public const string Name = "Game Hub";
        public const string Link = "Game Hub.lnk";
        public const string WebView2Url = "https://go.microsoft.com/fwlink/p/?LinkId=2124703";
        public static string TestRoot, LogFile;

        public static void Log(string text)
        {
            if (LogFile == null) return;
            try { File.AppendAllText(LogFile, DateTime.Now.ToString("HH:mm:ss") + " " + text + Environment.NewLine, Encoding.UTF8); } catch (Exception) { }
        }

        // ---- Was in dieser Datei steckt ----

        public static byte[] Res(string name)
        {
            using (var s = Assembly.GetExecutingAssembly().GetManifestResourceStream(name))
            {
                if (s == null) throw new Exception("In dieser Setup-Datei fehlt ein Teil (" + name + "). Lade sie bitte neu herunter.");
                var b = new byte[s.Length]; int got = 0;
                while (got < b.Length) { int n = s.Read(b, got, b.Length - got); if (n <= 0) break; got += n; }
                return b;
            }
        }

        static string version;
        public static string Version
        {
            get
            {
                if (version != null) return version;
                using (var z = new ZipArchive(new MemoryStream(Res("pkg.zip")), ZipArchiveMode.Read))
                {
                    var e = z.Entries.FirstOrDefault(x => x.FullName == "version.txt");
                    if (e == null) return version = "";
                    using (var r = new StreamReader(e.Open())) return version = r.ReadToEnd().Trim();
                }
            }
        }

        // Dieselbe Pruefung wie beim Update: Unterschrift (ECDSA P-256) ueber die SHA-256-Pruefsumme des Pakets.
        // Sie zeigt, dass das Paket unterwegs nicht beschaedigt oder ausgetauscht wurde.
        static bool Verify(byte[] package)
        {
            try
            {
                var der = Convert.FromBase64String(Encoding.ASCII.GetString(Res("pkg.key")).Trim());
                var sig = Convert.FromBase64String(Encoding.ASCII.GetString(Res("pkg.sig")).Trim());
                var blob = new byte[72];
                Buffer.BlockCopy(BitConverter.GetBytes(0x31534345), 0, blob, 0, 4);   // "ECS1"
                Buffer.BlockCopy(BitConverter.GetBytes(32), 0, blob, 4, 4);
                Buffer.BlockCopy(der, der.Length - 64, blob, 8, 64);
                byte[] hash; using (var sha = SHA256.Create()) hash = sha.ComputeHash(package);
                using (var key = CngKey.Import(blob, CngKeyBlobFormat.EccPublicBlob))
                using (var ec = new ECDsaCng(key)) return ec.VerifyHash(hash, sig);
            }
            catch (Exception e) { Log("Pruefung: " + e.Message); return false; }
        }

        // ---- Orte ----

        public static string DefaultRoot { get { return Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData), "Programs", Name); } }
        static string Place(string test, Environment.SpecialFolder real) { return TestRoot != null ? Path.Combine(TestRoot, test) : Environment.GetFolderPath(real); }
        public static string StartMenu { get { return Place("startmenu", Environment.SpecialFolder.Programs); } }
        public static string Desktop { get { return Place("desktop", Environment.SpecialFolder.DesktopDirectory); } }
        public static string Startup { get { return Place("startup", Environment.SpecialFolder.Startup); } }
        static string RegPath { get { return TestRoot != null ? @"Software\GameHub-Setup-Test" : @"Software\Microsoft\Windows\CurrentVersion\Uninstall\GameHub"; } }

        public static string AppDir(string root) { return Path.Combine(root, "app"); }
        public static string Exe(string root) { return Path.Combine(root, "app", "GameHub.exe"); }
        public static string DataDir(string root) { return Path.Combine(root, "data"); }
        public static string Clean(string path) { return Path.GetFullPath(path).TrimEnd('\\'); }

        // Ordner einer vorhandenen Installation, sonst null
        public static string InstalledRoot()
        {
            try
            {
                using (var k = Registry.CurrentUser.OpenSubKey(RegPath))
                {
                    var p = k == null ? null : k.GetValue("InstallLocation") as string;
                    if (!string.IsNullOrEmpty(p) && File.Exists(Exe(p))) return Clean(p);
                }
            }
            catch (Exception) { }
            return TestRoot == null && File.Exists(Exe(DefaultRoot)) ? DefaultRoot : null;
        }

        public static string InstalledVersion(string root)
        {
            try { return File.ReadAllText(Path.Combine(AppDir(root), "version.txt")).Trim(); } catch (Exception) { return ""; }
        }

        public static bool Running(string root)
        {
            var dir = AppDir(Clean(root)) + "\\";
            foreach (var p in Process.GetProcessesByName("GameHub"))
            {
                try { if (p.MainModule.FileName.StartsWith(dir, StringComparison.OrdinalIgnoreCase)) return true; }
                catch (Exception) { }
                finally { p.Dispose(); }
            }
            return false;
        }

        public static bool HasWebView2()
        {
            const string id = @"\Microsoft\EdgeUpdate\Clients\{F3017226-FE2A-4295-8BDF-00C3A9A7E4C5}";
            foreach (var hive in new[] { Registry.LocalMachine, Registry.CurrentUser })
                foreach (var path in new[] { @"SOFTWARE\WOW6432Node" + id, @"SOFTWARE" + id })
                {
                    try
                    {
                        using (var k = hive.OpenSubKey(path))
                        {
                            var v = k == null ? null : k.GetValue("pv") as string;
                            if (!string.IsNullOrEmpty(v) && v != "0.0.0.0") return true;
                        }
                    }
                    catch (Exception) { }
                }
            return false;
        }

        // ---- Verknuepfungen (brauchen einen eigenen Faden im Einzelmodus) ----

        static T Sta<T>(Func<T> f)
        {
            T r = default(T); Exception err = null;
            var t = new Thread(() => { try { r = f(); } catch (Exception e) { err = e; } });
            t.SetApartmentState(ApartmentState.STA); t.Start(); t.Join();
            if (err != null) throw err;
            return r;
        }

        static void Shortcut(string lnk, string target, string args, string workDir, string text)
        {
            Directory.CreateDirectory(Path.GetDirectoryName(lnk));
            Sta(() =>
            {
                dynamic sh = Activator.CreateInstance(Type.GetTypeFromProgID("WScript.Shell"));
                dynamic s = sh.CreateShortcut(lnk);
                s.TargetPath = target;
                if (!string.IsNullOrEmpty(args)) s.Arguments = args;
                s.WorkingDirectory = workDir; s.IconLocation = target + ",0"; s.Description = text;
                s.Save();
                return true;
            });
        }

        static string ShortcutTarget(string lnk)
        {
            try
            {
                return Sta(() =>
                {
                    dynamic sh = Activator.CreateInstance(Type.GetTypeFromProgID("WScript.Shell"));
                    dynamic s = sh.CreateShortcut(lnk);
                    return (string)s.TargetPath;
                });
            }
            catch (Exception) { return null; }
        }

        // ---- Installieren ----

        public static void Install(string root, bool desktop, bool autostart, Action<string, int> progress)
        {
            root = Clean(root);
            Log("Installieren nach " + root);
            progress("Paket wird geprüft …", 3);
            var pkg = Res("pkg.zip");
            if (!Verify(pkg)) throw new Exception("Das Paket in dieser Setup-Datei ist beschädigt oder verändert. Lade sie bitte neu herunter.");

            string app = AppDir(root), inside = app + "\\", stamp = ".alt-" + DateTime.Now.ToString("HHmmss");
            Directory.CreateDirectory(app);
            using (var z = new ZipArchive(new MemoryStream(pkg), ZipArchiveMode.Read))
            {
                var files = z.Entries.Where(e => !e.FullName.EndsWith("/") && !e.FullName.EndsWith("\\")).ToList();
                for (int i = 0; i < files.Count; i++)
                {
                    var target = Path.GetFullPath(Path.Combine(app, files[i].FullName.Replace('/', '\\')));
                    if (!target.StartsWith(inside, StringComparison.OrdinalIgnoreCase)) throw new Exception("Das Paket enthält einen unzulässigen Pfad.");   // nichts ausserhalb des Ordners schreiben
                    Directory.CreateDirectory(Path.GetDirectoryName(target));
                    try { Write(files[i], target); }
                    catch (Exception e)
                    {
                        // Laeuft Game Hub gerade, laesst sich die Datei nicht ueberschreiben, aber umbenennen. Game Hub raeumt die Reste beim naechsten Start weg.
                        if (!(e is IOException || e is UnauthorizedAccessException) || !File.Exists(target)) throw;
                        File.Move(target, target + stamp);
                        Write(files[i], target);
                    }
                    progress("Dateien werden kopiert …", 8 + 77 * (i + 1) / files.Count);
                }
            }
            if (!File.Exists(Exe(root))) throw new Exception("Nach dem Kopieren fehlt das Programm. Ist der Ordner schreibgeschützt?");

            progress("Verknüpfungen werden angelegt …", 88);
            string self = Assembly.GetExecutingAssembly().Location, un = Path.Combine(root, "Uninstall.exe");
            if (!string.Equals(Clean(self), un, StringComparison.OrdinalIgnoreCase)) File.Copy(self, un, true);
            Shortcut(Path.Combine(StartMenu, Link), Exe(root), null, app, "Game Hub starten");
            if (desktop) Shortcut(Path.Combine(Desktop, Link), Exe(root), null, app, "Game Hub starten");
            if (autostart) Shortcut(Path.Combine(Startup, Link), Exe(root), "--tray", app, "Game Hub im Infobereich starten");

            progress("Eintrag in Windows wird angelegt …", 95);
            long bytes = 0; try { bytes = Directory.GetFiles(app, "*", SearchOption.AllDirectories).Sum(f => new FileInfo(f).Length) + new FileInfo(un).Length; } catch (Exception) { }
            using (var k = Registry.CurrentUser.CreateSubKey(RegPath))
            {
                k.SetValue("DisplayName", Name);
                k.SetValue("DisplayVersion", Version);
                k.SetValue("Publisher", "DtheG-Code");
                k.SetValue("DisplayIcon", Exe(root) + ",0");
                k.SetValue("InstallLocation", root);
                k.SetValue("UninstallString", "\"" + un + "\" --uninstall");
                k.SetValue("QuietUninstallString", "\"" + un + "\" --uninstall /S");
                k.SetValue("URLInfoAbout", "https://github.com/DtheG-Code/GameHub");
                k.SetValue("InstallDate", DateTime.Now.ToString("yyyyMMdd"));
                k.SetValue("EstimatedSize", (int)(bytes / 1024), RegistryValueKind.DWord);
                k.SetValue("NoModify", 1, RegistryValueKind.DWord);
                k.SetValue("NoRepair", 1, RegistryValueKind.DWord);
            }
            progress("Fertig", 100);
            Log("Installiert: Fassung " + Version);
        }

        static void Write(ZipArchiveEntry e, string target)
        {
            using (var src = e.Open()) using (var dst = File.Create(target)) src.CopyTo(dst);
        }

        // ---- Entfernen ----

        public static void Uninstall(string root, bool purge, Action<string, int> progress)
        {
            root = Clean(root);
            Log("Entfernen aus " + root + (purge ? " mit Daten" : ""));
            // Nur einen Ordner anfassen, der wirklich eine Installation von Game Hub ist, und darin nur die eigenen Teile.
            if (!File.Exists(Exe(root)) && !File.Exists(Path.Combine(root, "Uninstall.exe"))) throw new Exception("In diesem Ordner liegt kein Game Hub: " + root);
            if (Running(root)) throw new RunningException();

            progress("Verknüpfungen werden entfernt …", 10);
            var inside = AppDir(root) + "\\";
            foreach (var dir in new[] { StartMenu, Desktop, Startup })
            {
                var lnk = Path.Combine(dir, Link);
                if (!File.Exists(lnk)) continue;
                var t = ShortcutTarget(lnk);
                if (t != null && t.StartsWith(inside, StringComparison.OrdinalIgnoreCase)) { try { File.Delete(lnk); } catch (Exception) { } }   // fremde Verknuepfungen gleichen Namens bleiben
            }

            progress("Programm wird entfernt …", 35);
            Remove(AppDir(root));
            if (purge)
            {
                progress("Daten werden gelöscht …", 60);
                // Der Schluessel dieses Geraets fuer den Freunde-Server liegt im Schluesselspeicher von Windows
                try
                {
                    var net = Path.Combine(DataDir(root), "net.json");
                    var m = File.Exists(net) ? Regex.Match(File.ReadAllText(net), "\"key\"\\s*:\\s*\"([A-Za-z0-9._-]{1,120})\"") : Match.Empty;
                    if (m.Success) foreach (var name in new[] { m.Groups[1].Value, m.Groups[1].Value + "-e" })
                            if (name.StartsWith("GameHub-Geraet-", StringComparison.Ordinal) && CngKey.Exists(name)) CngKey.Open(name).Delete();   // nur Geraeteschluessel, nie einen anderen
                }
                catch (Exception e) { Log("Schluessel: " + e.Message); }
                Remove(DataDir(root));
            }
            try { File.Delete(Path.Combine(root, "Uninstall.exe")); } catch (Exception e) { Log("Uninstall.exe: " + e.Message); }
            try { if (Directory.Exists(root) && !Directory.EnumerateFileSystemEntries(root).Any()) Directory.Delete(root); } catch (Exception) { }

            progress("Eintrag in Windows wird entfernt …", 90);
            try { Registry.CurrentUser.DeleteSubKeyTree(RegPath, false); } catch (Exception e) { Log("Eintrag: " + e.Message); }
            progress("Fertig", 100);
            Log("Entfernt");
        }

        static void Remove(string dir)
        {
            for (int i = 0; i < 6 && Directory.Exists(dir); i++)
            {
                try { Directory.Delete(dir, true); }
                catch (Exception) { Thread.Sleep(400); }   // der Browser-Teil gibt seine Dateien manchmal erst kurz nach dem Beenden frei
            }
            if (Directory.Exists(dir)) throw new Exception("Der Ordner ließ sich nicht löschen, weil noch etwas darauf zugreift: " + dir);
        }

        // Zum Entfernen startet das Programm eine Kopie von sich aus dem Temp-Ordner, weil sich eine laufende Datei nicht selbst loeschen kann.
        public static bool IsTempCopy { get { return Path.GetFileName(Assembly.GetExecutingAssembly().Location).StartsWith("GameHub-Uninstall-", StringComparison.OrdinalIgnoreCase); } }

        public static void RemoveTempCopy()
        {
            if (!IsTempCopy) return;
            try
            {
                Process.Start(new ProcessStartInfo("cmd.exe", "/c ping 127.0.0.1 -n 3 >nul & del /q \"" + Assembly.GetExecutingAssembly().Location + "\"") { CreateNoWindow = true, UseShellExecute = false });
            }
            catch (Exception) { }
        }
    }

    static class Program
    {
        [STAThread]
        static int Main(string[] args)
        {
            var o = Options.Parse(args);
            Core.TestRoot = o.TestRoot; Core.LogFile = o.Log;
            try
            {
                if (o.WaitPid > 0) { try { Process.GetProcessById(o.WaitPid).WaitForExit(15000); } catch (Exception) { } }
                if (o.Uninstall && o.From == null) return Relaunch(o);
                if (o.Silent)
                {
                    if (o.Uninstall) Core.Uninstall(o.From, o.Purge, (t, p) => { });
                    else Core.Install(o.Dir ?? Core.InstalledRoot() ?? Core.DefaultRoot, o.Desktop, o.Autostart, (t, p) => { });
                    return 0;
                }
                Application.EnableVisualStyles();
                Application.SetCompatibleTextRenderingDefault(false);
                var f = new SetupForm(o);
#if SHOT
                if (o.Shot != null) { f.Shoot(o.Shot); return o.Shot.EndsWith("|auto") ? f.Result : 0; }
#endif
                Application.Run(f);
                return f.Result;
            }
            catch (RunningException e) { Core.Log(e.Message); if (!o.Silent) MessageBox.Show(e.Message, Core.Name, MessageBoxButtons.OK, MessageBoxIcon.Information); return 2; }
            catch (Exception e) { Core.Log("Fehler: " + e); if (!o.Silent) MessageBox.Show(e.Message, Core.Name, MessageBoxButtons.OK, MessageBoxIcon.Warning); return 1; }
            finally { Core.RemoveTempCopy(); }
        }

        static int Relaunch(Options o)
        {
            string self = Assembly.GetExecutingAssembly().Location, root = Core.Clean(Path.GetDirectoryName(self));
            var copy = Path.Combine(Path.GetTempPath(), "GameHub-Uninstall-" + Guid.NewGuid().ToString("N").Substring(0, 8) + ".exe");
            File.Copy(self, copy, true);
            var a = new StringBuilder("--uninstall \"--from=" + root + "\" --wait-pid=" + Process.GetCurrentProcess().Id);
            if (o.Silent) a.Append(" /S");
            if (o.Purge) a.Append(" --purge");
            if (o.TestRoot != null) a.Append(" \"--test-root=" + Core.Clean(o.TestRoot) + "\"");
            if (o.Log != null) a.Append(" \"--log=" + o.Log + "\"");
            Process.Start(new ProcessStartInfo(copy, a.ToString()) { UseShellExecute = false });
            return 0;
        }
    }

    // ---- Fenster ----

    static class Ui
    {
        public static readonly Color Back = Color.FromArgb(12, 14, 19), Panel = Color.FromArgb(28, 32, 42), PanelHot = Color.FromArgb(38, 43, 56), Line = Color.FromArgb(58, 64, 80),
            Text = Color.FromArgb(238, 240, 244), Muted = Color.FromArgb(154, 163, 178), Accent = Color.FromArgb(255, 180, 84), AccentHot = Color.FromArgb(255, 196, 118), OnAccent = Color.FromArgb(28, 18, 6);

        public static GraphicsPath Round(RectangleF r, float d)
        {
            var p = new GraphicsPath();
            d = Math.Min(d * 2, Math.Min(r.Width, r.Height));
            p.AddArc(r.X, r.Y, d, d, 180, 90); p.AddArc(r.Right - d, r.Y, d, d, 270, 90);
            p.AddArc(r.Right - d, r.Bottom - d, d, d, 0, 90); p.AddArc(r.X, r.Bottom - d, d, d, 90, 90);
            p.CloseFigure();
            return p;
        }

        // Das groesste Bild aus dem Programmsymbol
        public static Image Logo()
        {
            var b = Core.Res("app.ico");
            int n = BitConverter.ToUInt16(b, 4), best = 0, width = 0;
            for (int i = 0; i < n; i++) { int w = b[6 + 16 * i] == 0 ? 256 : b[6 + 16 * i]; if (w > width) { width = w; best = i; } }
            int size = BitConverter.ToInt32(b, 6 + 16 * best + 8), off = BitConverter.ToInt32(b, 6 + 16 * best + 12);
            if (b[off] == 0x89 && b[off + 1] == 0x50) return Image.FromStream(new MemoryStream(b, off, size));
            using (var ico = new Icon(new MemoryStream(b), 256, 256)) return ico.ToBitmap();
        }
    }

    class Btn : Control, IButtonControl
    {
        public bool Primary; bool hot, down;
        public Btn() { SetStyle(ControlStyles.UserPaint | ControlStyles.AllPaintingInWmPaint | ControlStyles.OptimizedDoubleBuffer | ControlStyles.ResizeRedraw | ControlStyles.Selectable, true); Cursor = Cursors.Hand; TabStop = true; }
        public DialogResult DialogResult { get; set; }
        public void NotifyDefault(bool value) { }
        public void PerformClick() { if (Enabled && Visible) OnClick(EventArgs.Empty); }
        protected override void OnMouseEnter(EventArgs e) { hot = true; Invalidate(); base.OnMouseEnter(e); }
        protected override void OnMouseLeave(EventArgs e) { hot = down = false; Invalidate(); base.OnMouseLeave(e); }
        protected override void OnMouseDown(MouseEventArgs e) { down = true; Focus(); Invalidate(); base.OnMouseDown(e); }
        protected override void OnMouseUp(MouseEventArgs e) { down = false; Invalidate(); base.OnMouseUp(e); }
        protected override void OnGotFocus(EventArgs e) { Invalidate(); base.OnGotFocus(e); }
        protected override void OnLostFocus(EventArgs e) { Invalidate(); base.OnLostFocus(e); }
        protected override void OnTextChanged(EventArgs e) { Invalidate(); base.OnTextChanged(e); }
        protected override void OnEnabledChanged(EventArgs e) { Invalidate(); base.OnEnabledChanged(e); }
        protected override void OnKeyDown(KeyEventArgs e) { if (e.KeyCode == Keys.Space || e.KeyCode == Keys.Enter) { e.Handled = true; PerformClick(); } base.OnKeyDown(e); }
        protected override void OnPaint(PaintEventArgs e)
        {
            var g = e.Graphics; float s = DeviceDpi / 96f;
            g.SmoothingMode = SmoothingMode.AntiAlias; g.Clear(Ui.Back);
            var r = new RectangleF(0.5f, 0.5f + (down ? s : 0), Width - 1, Height - 1 - (down ? s : 0));
            var fill = !Enabled ? Ui.Panel : Primary ? (hot ? Ui.AccentHot : Ui.Accent) : (hot ? Ui.PanelHot : Ui.Panel);
            using (var p = Ui.Round(r, 10 * s))
            {
                using (var b = new SolidBrush(fill)) g.FillPath(b, p);
                if (!Primary) using (var pen = new Pen(Ui.Line, s)) g.DrawPath(pen, p);
                if (Focused && ShowFocusCues) using (var pen = new Pen(Primary ? Ui.Text : Ui.Accent, 2 * s)) g.DrawPath(pen, p);
            }
            TextRenderer.DrawText(g, Text, Font, Rectangle.Round(r), !Enabled ? Ui.Muted : Primary ? Ui.OnAccent : Ui.Text, TextFormatFlags.HorizontalCenter | TextFormatFlags.VerticalCenter | TextFormatFlags.SingleLine);
        }
    }

    class Chk : Control
    {
        public bool Checked; bool hot;
        public Chk() { SetStyle(ControlStyles.UserPaint | ControlStyles.AllPaintingInWmPaint | ControlStyles.OptimizedDoubleBuffer | ControlStyles.ResizeRedraw | ControlStyles.Selectable, true); Cursor = Cursors.Hand; TabStop = true; }
        protected override void OnClick(EventArgs e) { Checked = !Checked; Focus(); Invalidate(); base.OnClick(e); }
        protected override void OnMouseEnter(EventArgs e) { hot = true; Invalidate(); base.OnMouseEnter(e); }
        protected override void OnMouseLeave(EventArgs e) { hot = false; Invalidate(); base.OnMouseLeave(e); }
        protected override void OnGotFocus(EventArgs e) { Invalidate(); base.OnGotFocus(e); }
        protected override void OnLostFocus(EventArgs e) { Invalidate(); base.OnLostFocus(e); }
        protected override void OnKeyDown(KeyEventArgs e) { if (e.KeyCode == Keys.Space) { e.Handled = true; OnClick(EventArgs.Empty); } base.OnKeyDown(e); }
        protected override void OnPaint(PaintEventArgs e)
        {
            var g = e.Graphics; float s = DeviceDpi / 96f, box = 18 * s, y = (Height - box) / 2;
            g.SmoothingMode = SmoothingMode.AntiAlias; g.Clear(Ui.Back);
            using (var p = Ui.Round(new RectangleF(0.5f, y, box, box), 5 * s))
            {
                using (var b = new SolidBrush(Checked ? Ui.Accent : hot ? Ui.PanelHot : Ui.Panel)) g.FillPath(b, p);
                if (!Checked || (Focused && ShowFocusCues)) using (var pen = new Pen(Focused && ShowFocusCues ? Ui.Text : Ui.Line, s)) g.DrawPath(pen, p);
            }
            if (Checked) using (var pen = new Pen(Ui.OnAccent, 2.2f * s) { StartCap = LineCap.Round, EndCap = LineCap.Round, LineJoin = LineJoin.Round })
                    g.DrawLines(pen, new[] { new PointF(box * .26f, y + box * .52f), new PointF(box * .43f, y + box * .69f), new PointF(box * .76f, y + box * .32f) });
            TextRenderer.DrawText(g, Text, Font, new Rectangle((int)(box + 10 * s), 0, Width - (int)(box + 10 * s), Height), Ui.Text, TextFormatFlags.Left | TextFormatFlags.VerticalCenter | TextFormatFlags.EndEllipsis | TextFormatFlags.SingleLine);
        }
    }

    class Bar : Control
    {
        int value;
        public int Value { get { return value; } set { this.value = Math.Max(0, Math.Min(100, value)); Invalidate(); } }
        public Bar() { SetStyle(ControlStyles.UserPaint | ControlStyles.AllPaintingInWmPaint | ControlStyles.OptimizedDoubleBuffer | ControlStyles.ResizeRedraw, true); }
        protected override void OnPaint(PaintEventArgs e)
        {
            var g = e.Graphics; g.SmoothingMode = SmoothingMode.AntiAlias; g.Clear(Ui.Back);
            using (var p = Ui.Round(new RectangleF(0, 0, Width, Height), Height / 2f)) using (var b = new SolidBrush(Ui.Panel)) g.FillPath(b, p);
            float w = Math.Max(Height, Width * value / 100f);
            if (value > 0) using (var p = Ui.Round(new RectangleF(0, 0, w, Height), Height / 2f)) using (var b = new LinearGradientBrush(new RectangleF(0, 0, Width, Height), Ui.Accent, Color.FromArgb(255, 122, 84), 0f)) g.FillPath(b, p);
        }
    }

    class SetupForm : Form
    {
        [DllImport("dwmapi.dll")] static extern int DwmSetWindowAttribute(IntPtr h, int attr, ref int value, int size);

        public int Result = 1;
        readonly Options opt;
        readonly float s;
        readonly Image logo;
        readonly Label title, sub, body, pathCap, path, step;
        readonly LinkLabel change;
        readonly Chk chkDesktop, chkAuto, chkPurge;
        readonly Bar bar;
        readonly Btn primary, second;
        string root, page = "";
        bool busy, update;
        Action onPrimary, onSecond;

        int S(int v) { return (int)Math.Round(v * s); }

        public SetupForm(Options o)
        {
            opt = o;
            using (var g = CreateGraphics()) s = g.DpiX / 96f;
            Text = o.Uninstall ? "Game Hub entfernen" : "Game Hub installieren";
            AutoScaleMode = AutoScaleMode.None;
            FormBorderStyle = FormBorderStyle.FixedSingle; MaximizeBox = false; MinimizeBox = false; StartPosition = FormStartPosition.CenterScreen;
            BackColor = Ui.Back; ForeColor = Ui.Text; Font = new Font("Segoe UI", 10f);
            ClientSize = new Size(S(580), S(400));
            DoubleBuffered = true;
            try { Icon = new Icon(new MemoryStream(Core.Res("app.ico"))); logo = Ui.Logo(); } catch (Exception) { }

            Func<string, float, FontStyle, Color, Rectangle, Label> label = (font, size, style, color, r) =>
            {
                var l = new Label { Font = new Font(font, size, style), ForeColor = color, BackColor = Ui.Back, AutoSize = false, Bounds = r, UseMnemonic = false };
                Controls.Add(l); return l;
            };
            title = label("Segoe UI Semibold", 17f, FontStyle.Regular, Ui.Text, new Rectangle(S(116), S(30), S(432), S(38)));
            sub = label("Segoe UI", 10f, FontStyle.Regular, Ui.Muted, new Rectangle(S(118), S(70), S(430), S(24)));
            body = label("Segoe UI", 10.5f, FontStyle.Regular, Ui.Text, new Rectangle(S(32), S(124), S(516), S(84)));
            pathCap = label("Segoe UI", 9f, FontStyle.Regular, Ui.Muted, new Rectangle(S(32), S(212), S(60), S(22)));
            pathCap.Text = "Ordner";
            path = label("Segoe UI", 9f, FontStyle.Regular, Ui.Muted, new Rectangle(S(92), S(212), S(376), S(22)));
            path.AutoEllipsis = true;
            change = new LinkLabel { Text = "Ändern …", Font = new Font("Segoe UI", 9f), LinkColor = Ui.Accent, ActiveLinkColor = Ui.AccentHot, VisitedLinkColor = Ui.Accent, LinkBehavior = LinkBehavior.HoverUnderline, BackColor = Ui.Back, AutoSize = false, TextAlign = ContentAlignment.TopRight, Bounds = new Rectangle(S(468), S(212), S(80), S(22)) };
            change.LinkClicked += (a, b) => PickFolder();
            Controls.Add(change);
            chkDesktop = new Chk { Text = "Verknüpfung auf dem Desktop anlegen", Checked = true, Bounds = new Rectangle(S(32), S(246), S(516), S(28)) };
            chkAuto = new Chk { Text = "Mit Windows starten (unauffällig neben der Uhr)", Bounds = new Rectangle(S(32), S(278), S(516), S(28)) };
            chkPurge = new Chk { Text = "Auch meine Daten löschen: Einstellungen, Bibliothek, Anmeldungen", Bounds = new Rectangle(S(32), S(246), S(516), S(28)) };
            step = label("Segoe UI", 10f, FontStyle.Regular, Ui.Muted, new Rectangle(S(32), S(160), S(516), S(24)));
            bar = new Bar { Bounds = new Rectangle(S(32), S(192), S(516), S(8)) };
            primary = new Btn { Primary = true, Font = new Font("Segoe UI Semibold", 10.5f), Bounds = new Rectangle(S(580 - 32 - 190), S(332), S(190), S(42)) };
            second = new Btn { Font = new Font("Segoe UI", 10.5f), Bounds = new Rectangle(S(580 - 32 - 190 - 12 - 130), S(332), S(130), S(42)) };
            primary.Click += (a, b) => { if (onPrimary != null) onPrimary(); };
            second.Click += (a, b) => { if (onSecond != null) onSecond(); };
            Controls.AddRange(new Control[] { chkDesktop, chkAuto, chkPurge, bar, second, primary });
            AcceptButton = primary; CancelButton = second;

            if (o.Uninstall) { root = Core.Clean(o.From); ShowUninstall(); }
            else
            {
                var have = Core.InstalledRoot();
                root = Core.Clean(o.Dir ?? have ?? Core.DefaultRoot);
                update = File.Exists(Core.Exe(root));
                ShowWelcome();
            }
        }

        protected override void OnHandleCreated(EventArgs e)
        {
            base.OnHandleCreated(e);
            int dark = 1; try { DwmSetWindowAttribute(Handle, 20, ref dark, sizeof(int)); } catch (Exception) { }
        }

        protected override void OnPaint(PaintEventArgs e)
        {
            base.OnPaint(e);
            var g = e.Graphics;
            if (logo != null) { g.InterpolationMode = InterpolationMode.HighQualityBicubic; g.PixelOffsetMode = PixelOffsetMode.HighQuality; g.DrawImage(logo, new Rectangle(S(32), S(26), S(68), S(68))); }
            using (var pen = new Pen(Color.FromArgb(30, 34, 44), 1)) g.DrawLine(pen, S(32), S(108), ClientSize.Width - S(32), S(108));
        }

        protected override void OnFormClosing(FormClosingEventArgs e) { if (busy) e.Cancel = true; base.OnFormClosing(e); }

        void ShowPage(string name, string head, string under, string text, string first, Action onFirst, string other, Action onOther)
        {
            page = name;
            title.Text = head; sub.Text = under; body.Text = text;
            bool start = name == "welcome", un = name == "uninstall", work = name == "work";
            pathCap.Visible = path.Visible = start; change.Visible = start && !update;
            chkDesktop.Visible = chkAuto.Visible = start; chkPurge.Visible = un;
            step.Visible = bar.Visible = work;
            primary.Visible = first != null; primary.Text = first ?? ""; onPrimary = onFirst;
            second.Visible = other != null; second.Text = other ?? ""; onSecond = onOther;
            if (first == null && other != null) second.Left = ClientSize.Width - S(32) - second.Width; else second.Left = primary.Left - S(12) - second.Width;
            path.Text = root;
            if (primary.Visible) primary.Focus(); else if (second.Visible) second.Focus();
        }

        void ShowWelcome()
        {
            var old = update ? Core.InstalledVersion(root) : "";
            if (update)
                ShowPage("welcome", "Game Hub aktualisieren", old.Length > 0 && old != Core.Version ? "Fassung " + old + "  →  " + Core.Version : "Fassung " + Core.Version,
                    "Game Hub ist auf diesem PC schon installiert. Deine Einstellungen, deine Bibliothek und deine Anmeldungen bleiben erhalten.",
                    "Aktualisieren", RunInstall, "Abbrechen", Close);
            else
                ShowPage("welcome", "Game Hub installieren", "Fassung " + Core.Version,
                    "Eine Oberfläche für alle deine PC-Spiele und deine Xbox. Game Hub wird nur für dich installiert, ohne Administratorrechte, und hält sich danach selbst aktuell.",
                    "Installieren", RunInstall, "Abbrechen", Close);
            if (update) { chkDesktop.Checked = File.Exists(Path.Combine(Core.Desktop, Core.Link)); chkAuto.Checked = File.Exists(Path.Combine(Core.Startup, Core.Link)); }
        }

        void PickFolder()
        {
            using (var d = new FolderBrowserDialog { Description = "Wohin soll Game Hub? Es wird ein eigener Unterordner angelegt.", SelectedPath = Directory.Exists(root) ? root : Path.GetDirectoryName(root) })
            {
                if (d.ShowDialog(this) != DialogResult.OK) return;
                var p = Core.Clean(d.SelectedPath);
                // Nie lose in einen fremden Ordner schreiben: Game Hub bekommt immer einen eigenen
                root = File.Exists(Core.Exe(p)) || string.Equals(Path.GetFileName(p), Core.Name, StringComparison.OrdinalIgnoreCase) ? p : Path.Combine(p, Core.Name);
                update = File.Exists(Core.Exe(root));
                ShowWelcome();
            }
        }

        void Work(string head, Action<Action<string, int>> job, Action done)
        {
            ShowPage("work", head, sub.Text, "", null, null, null, null);
            step.Text = ""; bar.Value = 0; busy = true;
            Task.Run(() =>
            {
                Exception err = null;
                try { job((t, p) => BeginInvoke((Action)(() => { step.Text = t; bar.Value = p; }))); }
                catch (Exception e) { err = e; Core.Log("Fehler: " + e); }
                BeginInvoke((Action)(() =>
                {
                    busy = false;
                    if (err == null) { Result = 0; done(); }
                    else if (err is RunningException) ShowPage("error", "Game Hub läuft noch", sub.Text, err.Message, "Erneut versuchen", opt.Uninstall ? (Action)RunUninstall : RunInstall, "Schließen", Close);
                    else ShowPage("error", "Das hat nicht geklappt", sub.Text, err.Message + "\n\nEs wurde nichts Weiteres verändert.", null, null, "Schließen", Close);
                }));
            });
        }

        void RunInstall()
        {
            bool desktop = chkDesktop.Checked, auto = chkAuto.Checked, running = Core.Running(root);
            Work(update ? "Game Hub wird aktualisiert" : "Game Hub wird installiert", p => Core.Install(root, desktop, auto, p), () =>
            {
                var head = update ? "Game Hub ist aktualisiert" : "Game Hub ist installiert";
                if (!Core.HasWebView2())
                    ShowPage("done", head, sub.Text, "Auf diesem PC fehlt noch die WebView2-Laufzeit von Microsoft. Game Hub braucht sie für seine Oberfläche; ohne sie bleibt das Fenster leer. Hol sie bei Microsoft, installier sie und starte Game Hub dann über das Startmenü.",
                        "Bei Microsoft holen", () => Open(Core.WebView2Url), "Schließen", Close);
                else if (running)
                    ShowPage("done", head, sub.Text, "Game Hub läuft gerade noch mit der alten Fassung. Beende es einmal ganz, auch das Symbol neben der Uhr, und starte es neu: Dann gilt die neue.", null, null, "Schließen", Close);
                else
                    ShowPage("done", head, sub.Text, "Du findest Game Hub im Startmenü" + (desktop ? " und auf dem Desktop" : "") + ". Beim ersten Start führt dich eine kurze Einführung durch die wichtigsten Einstellungen.",
                        "Game Hub starten", () => { Open(Core.Exe(root)); Close(); }, "Schließen", Close);
            });
        }

        void ShowUninstall()
        {
            var v = Core.InstalledVersion(root);
            ShowPage("uninstall", "Game Hub entfernen", v.Length > 0 ? "Fassung " + v : "", "Das Programm, seine Verknüpfungen und der Eintrag in Windows werden entfernt. Deine Daten bleiben liegen, wenn du unten nichts ankreuzt; nach einer neuen Installation ist dann alles wieder da.",
                "Entfernen", RunUninstall, "Abbrechen", Close);
        }

        void RunUninstall()
        {
            bool purge = chkPurge.Checked; var data = Core.DataDir(root);
            Work("Game Hub wird entfernt", p => Core.Uninstall(root, purge, p), () =>
                ShowPage("done", "Game Hub wurde entfernt", "", purge || !Directory.Exists(data) ? "Auch deine Daten sind gelöscht." : "Deine Daten liegen noch hier:\n" + data, null, null, "Schließen", Close));
        }

        void Open(string what)
        {
            try { Process.Start(new ProcessStartInfo(what) { UseShellExecute = true, WorkingDirectory = File.Exists(what) ? Path.GetDirectoryName(what) : "" }); }
            catch (Exception e) { MessageBox.Show(this, e.Message, Core.Name); }
        }

#if SHOT
        // Nur in der Pruef-Fassung: zeichnet eine Seite des Fensters in eine Bilddatei. Aufruf --shot=<Datei>|<Seite>
        public void Shoot(string spec)
        {
            var parts = spec.Split('|'); var which = parts.Length > 1 ? parts[1] : "welcome";
            Opacity = 0; ShowInTaskbar = false; StartPosition = FormStartPosition.Manual; Location = new Point(-4000, -4000); Show();
            if (which == "update") { update = true; ShowWelcome(); }
            else if (which == "work") { ShowPage("work", "Game Hub wird installiert", sub.Text, "", null, null, null, null); step.Text = "Dateien werden kopiert …"; bar.Value = 62; }
            else if (which == "done") ShowPage("done", "Game Hub ist installiert", sub.Text, "Du findest Game Hub im Startmenü und auf dem Desktop. Beim ersten Start führt dich eine kurze Einführung durch die wichtigsten Einstellungen.", "Game Hub starten", null, "Schließen", null);
            else if (which == "uninstall") { Text = "Game Hub entfernen"; ShowUninstall(); }
            else if (which == "auto")
            {
                // Drueckt den Hauptknopf wie ein Klick und wartet, bis die Arbeit fertig ist: prueft den Weg ueber das Fenster
                primary.PerformClick();
                while (busy) { Application.DoEvents(); Thread.Sleep(20); }
            }
            else if (which == "error") ShowPage("error", "Game Hub läuft noch", sub.Text, new RunningException().Message, "Erneut versuchen", null, "Schließen", null);
            Application.DoEvents();
            using (var bmp = new Bitmap(Width, Height))
            {
                DrawToBitmap(bmp, new Rectangle(Point.Empty, Size));
                bmp.Save(parts[0], System.Drawing.Imaging.ImageFormat.Png);
            }
            Close();
        }
#endif
    }
}
