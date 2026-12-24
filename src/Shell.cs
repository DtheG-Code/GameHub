using System;
using System.Collections.Generic;
using System.Drawing;
using System.Drawing.Imaging;
using System.IO;
using System.Runtime.InteropServices;
using System.Text;
using System.Threading;

namespace GameHub
{
    // Zugriffe auf Windows: Programmsymbole, Verknuepfungen, laufende Programme, Ordnergroessen.
    static class Shell
    {
        // ---- Symbol einer Datei als PNG ----

        [StructLayout(LayoutKind.Sequential)] struct SIZE { public int cx, cy; }
        [StructLayout(LayoutKind.Sequential)]
        struct BITMAP { public int bmType, bmWidth, bmHeight, bmWidthBytes; public short bmPlanes, bmBitsPixel; public IntPtr bmBits; }

        [ComImport, Guid("bcc18b79-ba16-442f-80c4-8a59c30c463b"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
        interface IShellItemImageFactory { [PreserveSig] int GetImage(SIZE size, int flags, out IntPtr phbm); }

        [DllImport("shell32.dll", CharSet = CharSet.Unicode, PreserveSig = false)]
        static extern void SHCreateItemFromParsingName(string path, IntPtr pbc, [MarshalAs(UnmanagedType.LPStruct)] Guid riid, [MarshalAs(UnmanagedType.Interface)] out IShellItemImageFactory item);
        [DllImport("gdi32.dll")] static extern int GetObject(IntPtr h, int size, out BITMAP bm);
        [DllImport("gdi32.dll")] static extern bool DeleteObject(IntPtr h);

        // Die Shell braucht dafuer einen eigenen Thread im Einzelmodus.
        static T Sta<T>(Func<T> f)
        {
            T res = default(T);
            var t = new Thread(() => { try { res = f(); } catch (Exception) { } });
            t.SetApartmentState(ApartmentState.STA);
            t.Start();
            if (!t.Join(8000)) return default(T);
            return res;
        }

        // Speichert das groesste Symbol der Datei (Programm, Verknuepfung, Ordner) als PNG. Leerer Rand wird abgeschnitten.
        public static bool SaveIconPng(string path, string outFile, int size)
        {
            if (File.Exists(outFile) && new FileInfo(outFile).Length > 0) return true;
            return Sta(() =>
            {
                IShellItemImageFactory f;
                SHCreateItemFromParsingName(path, IntPtr.Zero, typeof(IShellItemImageFactory).GUID, out f);
                IntPtr hbm;
                if (f.GetImage(new SIZE { cx = size, cy = size }, 0x4 | 0x1, out hbm) != 0 || hbm == IntPtr.Zero) return false; // nur Symbol, groesser erlaubt
                try
                {
                    BITMAP bm;
                    GetObject(hbm, Marshal.SizeOf(typeof(BITMAP)), out bm);
                    if (bm.bmBits == IntPtr.Zero || bm.bmBitsPixel != 32) return false;
                    using (var raw = new Bitmap(bm.bmWidth, bm.bmHeight, bm.bmWidthBytes, PixelFormat.Format32bppPArgb, bm.bmBits))
                    using (var copy = new Bitmap(raw))
                    {
                        copy.RotateFlip(RotateFlipType.RotateNoneFlipY); // die Shell liefert die Zeilen von unten nach oben
                        var box = Opaque(copy);
                        if (box.Width < 8 || box.Height < 8) return false;
                        using (var cut = copy.Clone(box, PixelFormat.Format32bppArgb)) cut.Save(outFile, ImageFormat.Png);
                    }
                    return true;
                }
                finally { DeleteObject(hbm); }
            });
        }

        static Rectangle Opaque(Bitmap b)
        {
            var d = b.LockBits(new Rectangle(0, 0, b.Width, b.Height), ImageLockMode.ReadOnly, PixelFormat.Format32bppArgb);
            int x0 = b.Width, y0 = b.Height, x1 = -1, y1 = -1;
            var row = new byte[d.Stride];
            for (int y = 0; y < b.Height; y++)
            {
                Marshal.Copy(d.Scan0 + y * d.Stride, row, 0, d.Stride);
                for (int x = 0; x < b.Width; x++)
                    if (row[x * 4 + 3] > 16) { if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; }
            }
            b.UnlockBits(d);
            if (x1 < 0) return Rectangle.Empty;
            // quadratisch um die Mitte, damit Symbole gleich gross wirken
            int side = Math.Max(x1 - x0 + 1, y1 - y0 + 1), cx = (x0 + x1 + 1) / 2, cy = (y0 + y1 + 1) / 2;
            var r = new Rectangle(cx - side / 2, cy - side / 2, side, side);
            r.Intersect(new Rectangle(0, 0, b.Width, b.Height));
            return r;
        }

        // ---- Verknuepfungen ----

        public static void CreateShortcut(string lnk, string target, string args, string workDir, string icon, string text)
        {
            Sta(() =>
            {
                dynamic sh = Activator.CreateInstance(Type.GetTypeFromProgID("WScript.Shell"));
                dynamic s = sh.CreateShortcut(lnk);
                s.TargetPath = target;
                if (!string.IsNullOrEmpty(args)) s.Arguments = args;
                if (!string.IsNullOrEmpty(workDir)) s.WorkingDirectory = workDir;
                if (!string.IsNullOrEmpty(icon)) s.IconLocation = icon;
                if (!string.IsNullOrEmpty(text)) s.Description = text;
                s.Save();
                return true;
            });
        }

        // Ziel einer Verknuepfung; null, wenn sie sich nicht lesen laesst.
        public static string[] ReadShortcut(string lnk)
        {
            return Sta(() =>
            {
                dynamic sh = Activator.CreateInstance(Type.GetTypeFromProgID("WScript.Shell"));
                dynamic s = sh.CreateShortcut(lnk);
                return new[] { (string)s.TargetPath, (string)s.Arguments, (string)s.WorkingDirectory };
            });
        }

        // ---- Laufende Programme ----

        [DllImport("kernel32.dll")] static extern IntPtr OpenProcess(int access, bool inherit, int pid);
        [DllImport("kernel32.dll")] static extern bool CloseHandle(IntPtr h);
        [DllImport("kernel32.dll", CharSet = CharSet.Unicode)] static extern bool QueryFullProcessImageName(IntPtr h, int flags, StringBuilder name, ref int size);

        // Pfade aller laufenden Programme, die sich abfragen lassen (ohne erhoehte Rechte nicht alle).
        public static List<string> RunningPaths()
        {
            var res = new List<string>();
            var sb = new StringBuilder(1024);
            foreach (var p in System.Diagnostics.Process.GetProcesses())
            {
                try
                {
                    var h = OpenProcess(0x1000, false, p.Id);
                    if (h == IntPtr.Zero) continue;
                    int n = sb.Capacity;
                    if (QueryFullProcessImageName(h, 0, sb, ref n)) res.Add(sb.ToString(0, n));
                    CloseHandle(h);
                }
                catch (Exception) { }
                finally { p.Dispose(); }
            }
            return res;
        }

        // ---- Fenster ----

        [StructLayout(LayoutKind.Sequential)] public struct RECT { public int L, T, R, B; }
        [DllImport("user32.dll")] static extern IntPtr GetForegroundWindow();
        [DllImport("user32.dll")] static extern bool GetWindowRect(IntPtr h, out RECT r);
        [DllImport("user32.dll", CharSet = CharSet.Unicode)] static extern int GetClassName(IntPtr h, StringBuilder s, int n);
        [DllImport("user32.dll")] static extern IntPtr GetShellWindow();
        [DllImport("user32.dll")] static extern IntPtr GetDesktopWindow();

        // Belegt das vordere Fenster einen ganzen Bildschirm (Spiel im Vollbild)? Der Desktop selbst zaehlt nicht.
        public static bool ForegroundIsFullscreen(IntPtr own)
        {
            var h = GetForegroundWindow();
            if (h == IntPtr.Zero || h == own || h == GetShellWindow() || h == GetDesktopWindow()) return false;
            var sb = new StringBuilder(64);
            GetClassName(h, sb, 64);
            var cls = sb.ToString();
            if (cls == "WorkerW" || cls == "Progman" || cls == "Shell_TrayWnd") return false;
            RECT r;
            if (!GetWindowRect(h, out r)) return false;
            var b = System.Windows.Forms.Screen.FromHandle(h).Bounds;
            return r.L <= b.Left && r.T <= b.Top && r.R >= b.Right && r.B >= b.Bottom;
        }

        // ---- Ordnergroesse ----

        public static long DirSize(string dir, Func<bool> stop)
        {
            long sum = 0;
            var todo = new Stack<string>();
            todo.Push(dir);
            while (todo.Count > 0)
            {
                if (stop != null && stop()) return -1;
                var d = todo.Pop();
                try
                {
                    var di = new DirectoryInfo(d);
                    foreach (var f in di.EnumerateFiles()) sum += f.Length;
                    foreach (var s in di.EnumerateDirectories())
                        if ((s.Attributes & FileAttributes.ReparsePoint) == 0) todo.Push(s.FullName);
                }
                catch (Exception) { }
            }
            return sum;
        }
    }
}
